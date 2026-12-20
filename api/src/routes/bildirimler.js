// Benachrichtigungen im Konto. Erzeugt werden sie in lib/bildirim.js (v1.35).
const router = require('express').Router();
const { query } = require('../db/pool');
const { authMiddleware } = require('../middleware/auth');
const { oeffentlichSql } = require('../lib/oeffentlich');
const { kleinUrl } = require('../lib/bild');

// Sammelliste 4 (P7): Zähler zentral in lib/canli.js (Glocke ohne Chat-Meldungen, Mesajlar = ungelesene Nachrichten)
const canli = require('../lib/canli');
const sayilar = canli.sayilar;

// Fix-Paket 7 (09.12.2026): Typen mit Produktvorschau in der Glocke („Favorilerime benzer Süper İlanlar“).
// Für sie geht über kaynak_id das Titelbild des İlan mit (kleine Variante _sm), aber nur solange das
// İlan öffentlich ist (lib/oeffentlich.js). Sonst kein Bild und ilan_kapali=true: die Glocke zeigt dann
// beim Klick eine freundliche Meldung statt eines toten Links.
// Fix 16 (E2E3): auch Teklif, Nachricht, Verkauf, Bewertung und Süper-Meldungen zeigen das Produktbild
// (İlan über kaynak_tip/kaynak_id, lib/bild.kaynakIlanSql). Diese Typen betreffen den Empfänger selbst
// (eigene oder angefragte Anzeige) → Bild, solange das İlan existiert, ohne ilan_kapali-Sperre.
// Bild = ilan_fotograflar.url (nach „Arka planı kaldır“ die freigestellte Fassung, lib/bild.anaFotoSql).
const RESIMLI_TIPLER = ['benzer_super', 'oneri'];
// Fix 27 (Punkt 1): Süper-Ablauf führt zum İlan (/#/ilan/<uuid>?super=uzat). Ist das İlan nicht mehr
// öffentlich (gelöscht, pasif, satıldı), zeigt die Glocke wie bei RESIMLI_TIPLER den Hinweis statt einer toten
// Seite; das Bild bleibt (eigene Anzeige) wie bei ILAN_KAYNAKLI.
const SUPER_TIPLER = ['super_yarin', 'super_bitti'];
const ILAN_KAYNAKLI = ['ilan', 'teklif', 'konusma', 'degerlendirme', 'satis'];
const { anaFotoSql, kaynakIlanSql } = require('../lib/bild');
/** Vorschau-URL zum gespeicherten Foto: _sm-Variante, sonst das Foto selbst (nur eigene/HTTPS-Adressen). */
function vorschauUrl(url) {
  if (!url) return null;
  const k = kleinUrl(url);
  if (k) return k;
  return /^(\/uploads\/|https:\/\/)[^\s"'<>]+$/.test(url) ? url : null;
}

// Liste (neueste zuerst) + ungelesen-Zaehler
router.get('/', authMiddleware, async (req, res) => {
  try {
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 20, 1), 50);
    const { rows } = await query(
      `SELECT b.id, b.tip, b.baslik, b.icerik, b.link, b.okundu, b.olusturma_tarihi,
              (b.tip = ANY($3::text[]) AND b.kaynak_tip='ilan' AND b.kaynak_id IS NOT NULL) AS _resimli,
              (b.tip = ANY($5::text[]) AND b.kaynak_tip='ilan' AND b.kaynak_id IS NOT NULL) AS _super,
              il.acik AS _acik, il.foto AS _foto
         FROM bildirimler b
         LEFT JOIN LATERAL (
           SELECT ${oeffentlichSql('i')} AS acik, ${anaFotoSql('i')} AS foto
             FROM ilanlar i
            WHERE b.kaynak_tip = ANY($4::text[]) AND b.kaynak_id IS NOT NULL
              AND i.id = ${kaynakIlanSql('b.kaynak_tip', 'b.kaynak_id')}
         ) il ON true
        WHERE b.user_id=$1 ORDER BY b.olusturma_tarihi DESC, b.id DESC LIMIT $2`, [req.user.id, limit, RESIMLI_TIPLER, ILAN_KAYNAKLI, SUPER_TIPLER]);
    const liste = rows.map(({ _resimli, _super, _acik, _foto, ...b }) => {
      if (_super) return { ...b, ...(_foto ? { resim: vorschauUrl(_foto) } : {}), ilan_kapali: _acik !== true };
      if (!_resimli) return _foto ? { ...b, resim: vorschauUrl(_foto) } : b;
      const acik = _acik === true;   // gelöschtes İlan → keine Zeile → nicht öffentlich
      return { ...b, resim: acik ? vorschauUrl(_foto) : null, ilan_kapali: !acik };
    });
    const s = await sayilar(req.user.id);
    res.json({ bildirimler: liste, okunmamis: s.bildirim, mesaj_okunmamis: s.mesaj });
  } catch (e) { res.status(500).json({ hata: e.message }); }
});

// Nur die Zaehler — fuer Glocke und Mesajlar-Abzeichen (alle 30 s)
router.get('/ozet', authMiddleware, async (req, res) => {
  try { res.json(await sayilar(req.user.id)); }
  catch (e) { res.status(500).json({ hata: e.message }); }
});

router.put('/tumu-oku', authMiddleware, async (req, res) => {
  await query('UPDATE bildirimler SET okundu=true WHERE user_id=$1 AND okundu=false', [req.user.id]);
  canli.bildir(req.user.id);
  res.json({ ok: true });
});
// Paket D1: keine Zahl → nächste Route (DELETE /push-cihaz kam vorher nie an, sonst weiter 400)
const idGecerli = (req, res, next) => (/^\d+$/.test(req.params.id) ? next() : ['push-cihaz', 'web-push'].includes(req.params.id) ? next('route') : res.status(400).json({ hata: 'Geçersiz id' }));
router.put('/:id/oku', authMiddleware, idGecerli, async (req, res) => {
  await query('UPDATE bildirimler SET okundu=true WHERE id=$1 AND user_id=$2', [req.params.id, req.user.id]);
  canli.bildir(req.user.id);
  res.json({ ok: true });
});
router.delete('/:id', authMiddleware, idGecerli, async (req, res) => {
  await query('DELETE FROM bildirimler WHERE id=$1 AND user_id=$2', [req.params.id, req.user.id]);
  canli.bildir(req.user.id);
  res.json({ ok: true });
});
// Sammelliste 2, Punkt 19: FCM-Token der App (ein Token gehört immer genau einem Konto).
// Paket D1: Registrierung bei Login, Konto- und Sprachwechsel; mit Gerätesprache (Push-Texte), Installations-ID,
// App-Version, Marke/Modell und Erlaubnis-Zustand (Diagnose im Admin). Keine IP, keine Inhalte.
const kurz = (v, n) => (v == null || v === '' ? null : String(v).slice(0, n));
router.post('/push-cihaz', authMiddleware, async (req, res) => {
  const b = req.body || {};
  const token = String(b.token || '').trim();
  const platform = ['android', 'ios'].includes(b.platform) ? b.platform : 'android';
  if (token.length < 20 || token.length > 4096) return res.status(400).json({ hata: 'Geçersiz cihaz anahtarı.' });
  const dil = require('../lib/pushMetin').dilNorm(b.dil);
  const kod = Number.isInteger(Number(b.surum_kodu)) && Number(b.surum_kodu) > 0 ? Number(b.surum_kodu) : null;
  const izin = ['granted', 'denied', 'prompt'].includes(b.bildirim_izni) ? b.bildirim_izni : null;
  await query(`INSERT INTO push_cihazlari(user_id, token, platform, dil, install_id, app_surum, surum_kodu, marka, model, os_surum, bildirim_izni)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
    ON CONFLICT(token) DO UPDATE SET user_id=EXCLUDED.user_id, platform=EXCLUDED.platform, dil=EXCLUDED.dil,
      install_id=COALESCE(EXCLUDED.install_id, push_cihazlari.install_id), app_surum=COALESCE(EXCLUDED.app_surum, push_cihazlari.app_surum),
      surum_kodu=COALESCE(EXCLUDED.surum_kodu, push_cihazlari.surum_kodu), marka=COALESCE(EXCLUDED.marka, push_cihazlari.marka),
      model=COALESCE(EXCLUDED.model, push_cihazlari.model), os_surum=COALESCE(EXCLUDED.os_surum, push_cihazlari.os_surum),
      bildirim_izni=COALESCE(EXCLUDED.bildirim_izni, push_cihazlari.bildirim_izni), son_gorulme=now()`,
    [req.user.id, token, platform, dil, kurz(b.install_id, 64), kurz(b.app_surum, 20), kod, kurz(b.marka, 40), kurz(b.model, 60), kurz(b.os_surum, 20), izin]);
  // Gleiche Installation mit altem Token (Token erneuert) → alten Eintrag entfernen, sonst doppelte Push
  if (b.install_id) await query('DELETE FROM push_cihazlari WHERE install_id=$1 AND token<>$2', [kurz(b.install_id, 64), token]).catch(() => {});
  res.json({ ok: true });
});
// Abmelden meldet das Gerät ab (SPA ruft das VOR dem Löschen des Tokens auf)
router.delete('/push-cihaz', authMiddleware, async (req, res) => {
  const token = String(req.body?.token || '').trim();
  if (token) await query('DELETE FROM push_cihazlari WHERE token=$1 AND user_id=$2', [token, req.user.id]);
  res.json({ ok: true });
});

// ── Paket D1: Hesabım › Bildirimler – Schalter je Art + Ton ──────────────────────────────
const push = require('../lib/push');
const TERCIH_ALANLARI = { mesajlar: 'push_mesaj', teklifler: 'push_teklif', fiyat: 'push_fiyat', hesap: 'push_hesap', degerlendirme: 'push_degerlendirme' };
async function tercihOku(userId) {
  const { rows } = await query(`SELECT push_mesaj, push_teklif, push_fiyat, push_hesap, push_degerlendirme, push_ses,
      (SELECT count(*)::int FROM push_cihazlari WHERE user_id=$1) AS cihaz FROM users WHERE id=$1`, [userId]);
  const u = rows[0] || {};
  const turler = {};
  for (const [k, kol] of Object.entries(TERCIH_ALANLARI)) turler[k] = u[kol] !== false;
  const d = await push.durum();
  // Fix 6: Zustimmung „Favorilerime benzer Süper İlanlar“ (Standard aus) mit Zeitpunkt der letzten Änderung
  const bs = require('../lib/benzerSuper');
  const benzer_super = await bs.izinOku(userId);
  // E5 (Fix-Paket 8a): Tageshöchstzahl und Ruhezeit aus den Admin-Ayarlar, damit der Hinweistext stimmt
  try { const a = await bs.ayarlar(); Object.assign(benzer_super, { gunluk_max: a.gunluk_max, sessiz_bas: a.sessiz_bas, sessiz_bit: a.sessiz_bit }); }
  catch { /* Text fällt auf die allgemeine Form zurück */ }
  // Fix 16: Web-Push (Browser-Abos dieses Kontos, Server bereit?)
  const wp = require('../lib/webPush');
  const { rows: [w] } = await query('SELECT count(*)::int AS n FROM web_push_abonelik WHERE user_id=$1', [userId]);
  return { turler, ses: u.push_ses || 'kapbeni', cihaz: u.cihaz || 0, sunucu: d.durum, benzer_super,
    web: { aktif: wp.aktifMi(), abonelik: w?.n || 0 } };
}
router.get('/push-tercih', authMiddleware, async (req, res) => {
  try { res.json(await tercihOku(req.user.id)); }
  catch (e) { console.error('[bildirimler/push-tercih]', e.message); res.status(500).json({ hata: 'Bildirim ayarları yüklenemedi.' }); }
});
router.put('/push-tercih', authMiddleware, async (req, res) => {
  try {
    const b = req.body || {};
    const set = [], val = [];
    for (const [k, kol] of Object.entries(TERCIH_ALANLARI)) {
      if (b.turler && typeof b.turler[k] === 'boolean') { val.push(b.turler[k]); set.push(`${kol}=$${val.length}`); }
    }
    if (b.ses !== undefined) {
      if (!push.SESLER.has(b.ses)) return res.status(400).json({ hata: 'Geçersiz bildirim sesi.' });
      val.push(b.ses); set.push(`push_ses=$${val.length}`);
    }
    if (b.benzer_super !== undefined && typeof b.benzer_super !== 'boolean') return res.status(400).json({ hata: 'Geçersiz değer.' });
    if (set.length) { val.push(req.user.id); await query(`UPDATE users SET ${set.join(', ')} WHERE id=$${val.length}`, val); }
    // Fix 6: nur ein ausdrückliches true/false des Nutzers ändert die Zustimmung; Nachweis in bildirim_izin_log
    if (typeof b.benzer_super === 'boolean') {
      await require('../lib/benzerSuper').izinYaz(req.user.id, b.benzer_super,
        { kaynak: b.kaynak, dil: require('../lib/pushMetin').dilNorm(b.dil || req.headers['x-kb-dil']) });
    }
    res.json(await tercihOku(req.user.id));
  } catch (e) { console.error('[bildirimler/push-tercih PUT]', e.message); res.status(500).json({ hata: 'Bildirim ayarları kaydedilemedi.' }); }
});

// Testknopf „Deneme bildirimi gönder“ – an alle Geräte des Kontos, Schalter egal, höchstens 1× je 15 s
const sonDeneme = new Map();
router.post('/push-deneme', authMiddleware, async (req, res) => {
  const simdi = Date.now();
  if (simdi - (sonDeneme.get(req.user.id) || 0) < 15000) return res.status(429).json({ hata: 'Lütfen birkaç saniye bekleyip tekrar deneyin.' });
  sonDeneme.set(req.user.id, simdi);
  const s = await push.gonderDetay(req.user.id, { tur: 'mesajlar', zorla: true, olay: `deneme:${req.user.id}:${simdi}`,
    metin: { anahtar: 'deneme', p: {} }, baslik: 'Kap Beni deneme bildirimi', icerik: 'Bu bildirimi görüyor ve duyuyorsanız her şey hazır.', link: '/#/panel/bildirimler' });
  res.json({ durum: s.durum, gonderildi: s.gonderildi, hata: s.hata, cihaz: s.cihaz, hatalar: s.hatalar.slice(0, 5),
    web: s.web ? { durum: s.web.durum, gonderildi: s.web.gonderildi, abonelik: s.web.abonelik } : null });
});
// Fix-Paket 8a (E1/E3, E12): Die App meldet, dass die Push-Registrierung (Token) fehlgeschlagen ist.
// Schreibt push_log mit durum 'kayit_hatasi' (Admin › Push tanılama zählt es getrennt), höchstens 1× je 10 min
// je Nutzer (weitere Meldungen in der Zeit: ok ohne Eintrag). Sendet nichts an Geräte.
const sonKayitHatasi = new Map();
router.post('/push-kayit-hatasi', authMiddleware, async (req, res) => {
  try {
    const simdi = Date.now();
    if (simdi - (sonKayitHatasi.get(req.user.id) || 0) < 10 * 60 * 1000) return res.json({ ok: true, kaydedildi: false });
    sonKayitHatasi.set(req.user.id, simdi);
    if (sonKayitHatasi.size > 5000) sonKayitHatasi.clear();
    const b = req.body || {};
    // Steuerzeichen raus, auf 200 Zeichen kürzen (Spalte push_log.hata varchar(200))
    const temiz = (v, n) => String(v ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, n);
    const surum = temiz(b.app_surum, 20);
    const hata = (temiz(b.hata, 200) || 'bilinmiyor');
    const platform = ['android', 'ios', 'web'].includes(b.platform) ? b.platform : null;
    await query(`INSERT INTO push_log(user_id, platform, olay, durum, hata) VALUES($1,$2,$3,'kayit_hatasi',$4)`,
      [req.user.id, platform, surum ? `kayit-hatasi:${surum}`.slice(0, 80) : 'kayit-hatasi', hata]);
    res.json({ ok: true, kaydedildi: true });
  } catch (e) { console.error('[bildirimler/push-kayit-hatasi]', e.message); res.status(500).json({ hata: 'Kaydedilemedi.' }); }
});
// ── Fix 16: Web-Push (Browser-Benachrichtigungen der Website, lib/webPush.js) ─────────────────────────
// Öffentlicher VAPID-Schlüssel (für PushManager.subscribe); ohne Schlüssel aktif=false.
router.get('/web-push/anahtar', (req, res) => {
  const k = require('../lib/webPush').anahtar();
  res.set('Cache-Control', 'no-cache');
  res.json(k ? { aktif: true, anahtar: k.pub } : { aktif: false, anahtar: null });
});
// Abo speichern (nach ausdrücklicher Erlaubnis im Browser). Ein Abo gehört immer genau einem Konto.
router.post('/web-push', authMiddleware, async (req, res) => {
  try {
    const wp = require('../lib/webPush');
    if (!wp.aktifMi()) return res.status(503).json({ hata: 'Tarayıcı bildirimleri şu anda kullanılamıyor.' });
    const r = await wp.kaydet(req.user.id, req.body || {}, req.headers['user-agent']);
    if (r.hata) return res.status(r.status || 400).json({ hata: r.hata });
    res.json({ ok: true });
  } catch (e) { console.error('[bildirimler/web-push]', e.message); res.status(500).json({ hata: 'Bildirim aboneliği kaydedilemedi.' }); }
});
// Abo löschen (Abmelden im Browser, Abmelden vom Konto). Ohne endpoint: alle Browser-Abos des Kontos.
router.delete('/web-push', authMiddleware, async (req, res) => {
  try {
    await require('../lib/webPush').sil(req.user.id, req.body?.endpoint ? String(req.body.endpoint) : null);
    res.json({ ok: true });
  } catch (e) { console.error('[bildirimler/web-push DELETE]', e.message); res.status(500).json({ hata: 'Bildirim aboneliği silinemedi.' }); }
});
module.exports = router;
