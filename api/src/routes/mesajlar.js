const router = require('express').Router();
const { query, auditLog } = require('../db/pool');
const { authMiddleware } = require('../middleware/auth');
const ai = require('../services/ai.service');
const bildirim = require('../lib/bildirim');
const dl = require('../lib/dolandiricilik');
const moderasyon = require('../lib/moderasyon');

// Paket B (P5/P4): „abgeschlossener Deal“ zwischen Verkäufer und Käufer der Konversation k zu İlan i:
// angenommener Teklif, Satıldı mit diesem Käufer oder bestätigter Satış kaydı.
const ANLASMA_SQL = `(NOT EXISTS (SELECT 1 FROM satis_kayitlari v WHERE v.ilan_id=k.ilan_id AND v.alici_id=k.alici_id AND v.iptal_at IS NOT NULL)
   AND (EXISTS (SELECT 1 FROM teklifler t WHERE t.ilan_id=k.ilan_id AND t.alici_id=k.alici_id AND t.status='kabul')
   OR i.alici_id=k.alici_id
   OR EXISTS (SELECT 1 FROM satis_kayitlari s WHERE s.ilan_id=k.ilan_id AND s.alici_id=k.alici_id AND s.durum='onaylandi')))`;

// Konuşma başlat / getir
router.post('/konusma', authMiddleware, async (req, res) => {
  try {
    const { ilan_uuid } = req.body;
    const { rows: ilan } = await query('SELECT * FROM ilanlar WHERE uuid=$1', [ilan_uuid]);
    if (!ilan[0]) return res.status(404).json({ hata: 'İlan bulunamadı' });
    if (ilan[0].user_id === req.user.id) return res.status(400).json({ hata: 'Kendi ilanınıza mesaj atamazsınız' });
    // Fix 29: Örnek-İlan → nie anschreiben (403 ornek_ilan)
    const ov = require('../lib/ornekVitrin');
    if (ov.sperreYanit(res, ilan[0], { satildiPruefen: false })) return;
    // G3: Blockade in einer der beiden Richtungen
    if (await dl.engelliMi({ query }, req.user.id, ilan[0].user_id)) return res.status(403).json({ hata: dl.ENGEL_HATA, engelli: true });
    let { rows } = await query(
      'SELECT * FROM konusmalar WHERE ilan_id=$1 AND alici_id=$2', [ilan[0].id, req.user.id]
    );
    if (!rows[0]) {
      // Fix 29: verkauftes İlan → keine neue Konversation (bestehende bleiben unberührt, 403 ilan_satildi)
      if (ov.sperreYanit(res, ilan[0])) return;
      // G3: neue Konten höchstens 10 neue Konversationen je Stunde
      const lim = await dl.limit({ query }, req.user.id, 'konusma');
      if (lim) return res.status(429).json({ hata: lim.hata, limit: lim.limit });
      const ins = await query(
        'INSERT INTO konusmalar(ilan_id,alici_id,satici_id) VALUES($1,$2,$3) RETURNING *',
        [ilan[0].id, req.user.id, ilan[0].user_id]
      );
      rows = ins.rows;
    }
    res.json(rows[0]);
  } catch(e) { console.error('[mesajlar/konusma]', e.message); res.status(500).json({ hata: 'Konuşma başlatılamadı.' }); }
});

// Konuşmalarımı listele
router.get('/konusmalar', authMiddleware, async (req, res) => {
  try {
    const { rows } = await query(
      `SELECT k.*, i.baslik, i.uuid as ilan_uuid, i.fiyat as ilan_fiyat, i.ilan_durum, i.ilan_numarasi, i.ilan_no,   -- E2 (Fix 8a): SPA zeigt ilan_no
              i.elden_teslim, i.kargo_var,
              -- Paket B: Deal, Bankdaten, „Bu ürünü aldım“, eigene Bewertung
              ${ANLASMA_SQL} AS anlasma,
              -- E2E-1 F13: vereinbarter Preis (angenommenes Teklif bzw. angenommener Karşı teklif) für den Chat-Kopf
              (SELECT COALESCE(t.karsi_fiyat, t.teklif_fiyat) FROM teklifler t WHERE t.ilan_id=k.ilan_id AND t.alici_id=k.alici_id
                 AND t.status='kabul' ORDER BY t.guncellendi_at DESC LIMIT 1) AS anlasma_fiyat,
              (k.satici_id=$1 AND EXISTS (SELECT 1 FROM banka_bilgileri b WHERE b.user_id=$1)) AS banka_var,
              (SELECT row_to_json(x) FROM (SELECT s.durum, s.kaynak, s.teslim_sekli FROM satis_kayitlari s
                 WHERE s.ilan_id=k.ilan_id AND s.alici_id=k.alici_id LIMIT 1) x) AS satis,
              EXISTS (SELECT 1 FROM degerlendirmeler d WHERE d.ilan_id=k.ilan_id AND d.degerlendiren=$1
                 AND d.degerlendirilen=(CASE WHEN k.alici_id=$1 THEN k.satici_id ELSE k.alici_id END)) AS dg_yapildi,
              (SELECT url FROM ilan_fotograflar WHERE ilan_id=i.id ORDER BY ana_foto DESC, sira, id LIMIT 1) as ilan_foto,
              -- E2E 1: bei Kurumsal-Konten den Firmennamen zeigen (vorher stand der Yetkili-Vorname im Chat)
              -- Paket A (P3): zentrale Namensregel (Firma › Takma ad › voller Name nur mit Zustimmung › maskiert)
              kb_gorunen_ad(ua) as alici_ad,
              kb_gorunen_ad(us) as satici_ad,
              (CASE WHEN k.alici_id=$1 THEN us.uuid ELSE ua.uuid END) as karsi_uuid,
              (CASE WHEN k.alici_id=$1 THEN us.created_at ELSE ua.created_at END) as karsi_kayit,
              EXISTS (SELECT 1 FROM kullanici_engeller e WHERE e.engelleyen=$1 AND e.engellenen=(CASE WHEN k.alici_id=$1 THEN k.satici_id ELSE k.alici_id END)) as engelledim,
              EXISTS (SELECT 1 FROM kullanici_engeller e WHERE e.engellenen=$1 AND e.engelleyen=(CASE WHEN k.alici_id=$1 THEN k.satici_id ELSE k.alici_id END)) as engellendim,
              (SELECT metin FROM mesajlar WHERE konusma_id=k.id ORDER BY id DESC LIMIT 1) as son_mesaj,
              (SELECT created_at FROM mesajlar WHERE konusma_id=k.id ORDER BY id DESC LIMIT 1) as son_mesaj_zaman,
              (SELECT count(*)::int FROM mesajlar WHERE konusma_id=k.id AND gonderen_id<>$1 AND okundu=false) as okunmamis
       FROM konusmalar k
       JOIN ilanlar i ON i.id=k.ilan_id
       JOIN users ua ON ua.id=k.alici_id
       JOIN users us ON us.id=k.satici_id
       -- E2E-1 F12: Konversationen ohne Nachricht (Käufer hat nur geöffnet) sieht nur der Käufer selbst
       WHERE (k.alici_id=$1 OR (k.satici_id=$1 AND EXISTS (SELECT 1 FROM mesajlar m0 WHERE m0.konusma_id=k.id)))
       ORDER BY son_mesaj_zaman DESC NULLS LAST`, [req.user.id]
    );
    res.json(rows);
  } catch(e) { console.error('[mesajlar]', e.message); res.status(500).json({ hata: 'Mesajlar yüklenemedi.' }); }
});

// Mesajları getir
router.get('/konusma/:id', authMiddleware, async (req, res) => {
  try {
    if (!/^\d+$/.test(String(req.params.id))) return res.status(404).json({ hata: 'Konuşma bulunamadı' });
    const { rows: k } = await query('SELECT * FROM konusmalar WHERE id=$1', [req.params.id]);
    if (!k[0] || (k[0].alici_id !== req.user.id && k[0].satici_id !== req.user.id))
      return res.status(403).json({ hata: 'Yetkisiz' });
    await query('UPDATE mesajlar SET okundu=true WHERE konusma_id=$1 AND gonderen_id!=$2', [req.params.id, req.user.id]);
    await bildirim.okunduYap(req.user.id, 'konusma', Number(req.params.id));
    const { rows } = await query('SELECT * FROM mesajlar WHERE konusma_id=$1 ORDER BY id', [req.params.id]);
    res.json(rows);
  } catch(e) { console.error('[mesajlar]', e.message); res.status(500).json({ hata: 'Mesajlar yüklenemedi.' }); }
});

// Mesaj gönder — AI dolandırıcı kontrolü
router.post('/konusma/:id/mesaj', authMiddleware, async (req, res) => {
  try {
    if (!/^\d+$/.test(String(req.params.id))) return res.status(404).json({ hata: 'Konuşma bulunamadı' });
    const metin = String(req.body?.metin || '').trim();
    if (!metin) return res.status(400).json({ hata: 'Mesaj boş olamaz.' });
    if (metin.length > 2000) return res.status(400).json({ hata: 'Mesaj en fazla 2000 karakter olabilir.' });
    const { rows: k } = await query('SELECT * FROM konusmalar WHERE id=$1', [req.params.id]);
    if (!k[0] || (k[0].alici_id !== req.user.id && k[0].satici_id !== req.user.id))
      return res.status(403).json({ hata: 'Yetkisiz' });
    const karsi = k[0].alici_id === req.user.id ? k[0].satici_id : k[0].alici_id;
    // Fix 29: Konversation zu einem Örnek-İlan → gesperrt (bestehende zu verkauften İlanlar laufen weiter)
    if (k[0].ilan_id) {
      const { rows: [ki] } = await query('SELECT ornek_vitrin FROM ilanlar WHERE id=$1', [k[0].ilan_id]);
      if (require('../lib/ornekVitrin').sperreYanit(res, ki, { satildiPruefen: false })) return;
    }
    // G3: Blockade + Stundenbremse für neue Konten
    if (await dl.engelliMi({ query }, req.user.id, karsi)) return res.status(403).json({ hata: dl.ENGEL_HATA, engelli: true });
    const lim = await dl.limit({ query }, req.user.id, 'mesaj');
    if (lim) return res.status(429).json({ hata: lim.hata, limit: lim.limit });
    // Moderasyon (07.12.2026): Küfür/Hakaret → Nachricht wird nicht zugestellt (422, kod 'kufur'),
    // der Text bleibt beim Absender im Eingabefeld; Verstoß wird gezählt (lib/moderasyon.js).
    if (await moderasyon.mesajEngelle(req, res, { query, metin, kaynak: 'mesaj', konusmaId: k[0].id, ilanId: k[0].ilan_id, karsiId: karsi })) return;
    // G3: feste Muster zuerst (IBAN, Link, Telefon, Kapora, Kargo-Kodu …); nur ohne Treffer fragt die KI
    const desen = dl.tara(metin);
    // Paket D1 (P26): Die KI-Prüfung dauert ~1 s (gemessen). Deshalb erst speichern (Musterergebnis), sofort
    // Push + Live-Ereignis an den Empfänger, dann die KI abwarten und das Ergebnis nachtragen. Die Antwort an
    // den Absender enthält wie bisher die Warnung; der Empfänger lädt nach dem Zähler-Ereignis neu und sieht sie.
    const kiPromise = desen.tehlikeli ? null : ai.mesajKontrol(metin).catch(() => ({ tehlikeli: false, tur: null }));
    const { rows } = await query(
      'INSERT INTO mesajlar(konusma_id,gonderen_id,metin,tehlikeli,tehlike_turu) VALUES($1,$2,$3,$4,$5) RETURNING *',
      [req.params.id, req.user.id, metin, !!desen.tehlikeli, desen.tehlikeli ? desen.tur : null]
    );
    const alan = k[0].alici_id === req.user.id ? k[0].satici_id : k[0].alici_id;
    const { rows: bilgi } = await query(
      'SELECT kb_gorunen_ad(u) AS ad, i.baslik FROM users u, ilanlar i WHERE u.id=$1 AND i.id=$2', [req.user.id, k[0].ilan_id]);
    const kimden = (bilgi[0] && bilgi[0].ad) || 'Bir kullanıcı';
    const ilanKisa = bilgi[0] ? bildirim.kisalt(bilgi[0].baslik, 50) : '';
    // Push und Live-Ereignis SOFORT nach dem Speichern (wartet nicht). Dedupe je Nachricht und Gerät
    // (olay mesaj:<id>), Text in der Gerätesprache (lib/pushMetin.js). Der Nachrichtentext steht im
    // Live-Ereignis nur, wenn die Musterprüfung sauber ist und keine KI-Prüfung mehr aussteht.
    if (bilgi[0]) require('../lib/push').gonder(alan, {
      tur: 'mesajlar', olay: `mesaj:${rows[0].id}`, ilanId: k[0].ilan_id,
      metin: { anahtar: alan === k[0].satici_id ? 'mesaj_satici' : 'mesaj_alici', p: { ad: kimden, ilan: ilanKisa } },
      baslik: `${kimden} size mesaj gönderdi`,
      icerik: alan === k[0].satici_id
        ? `"${ilanKisa}" ilanınız hakkında yeni mesajınız var. Lütfen yanıtlayın.`
        : `"${ilanKisa}" ilanı hakkında yeni mesajınız var.`,
      link: `/#/mesajlar/${k[0].id}` }).catch(() => {});
    require('../lib/canli').olay(alan, { tip: 'mesaj', konusma_id: k[0].id, mesaj_id: rows[0].id, ts: Date.now(),
      baslik: `${kimden}`, icerik: ilanKisa ? `"${ilanKisa}"` : '', ilan: ilanKisa, link: `/#/mesajlar/${k[0].id}` });
    const kontrol = kiPromise ? await kiPromise : desen;
    if (kiPromise && kontrol.tehlikeli) {
      await query('UPDATE mesajlar SET tehlikeli=true, tehlike_turu=$2 WHERE id=$1', [rows[0].id, kontrol.tur || null]);
      rows[0].tehlikeli = true; rows[0].tehlike_turu = kontrol.tur || null;
    }
    require('../lib/olay').kaydet(req, { userId: req.user.id, olay: 'mesaj', hedefTip: 'mesaj', hedefId: rows[0].id,
      detay: { konusma_id: Number(req.params.id), tehlikeli: !!kontrol.tehlikeli, tur: kontrol.tur || null, isaretler: desen.isaretler.length ? desen.isaretler : undefined } });
    if (kontrol.tehlikeli) {
      await auditLog('mesaj.tehlikeli', 'api', { userId: req.user.id, hedefTip:'mesaj', hedefId: rows[0].id, detay: kontrol });
    }
    // Empfaenger benachrichtigen (je Konversation eine ungelesene Meldung, lib/bildirim.js)
    await bildirim.gonder({ userId: alan, tip: 'mesaj', kaynakTip: 'konusma', kaynakId: k[0].id,
      baslik: `${kimden} size mesaj gönderdi`,
      icerik: (bilgi[0] ? `${bildirim.kisalt(bilgi[0].baslik, 60)}: ` : '') + (kontrol.tehlikeli ? 'Yeni mesaj (dikkat: şüpheli içerik)' : String(metin || '')),
      link: `/#/mesajlar/${k[0].id}` });
    res.json({ mesaj: rows[0], uyari: kontrol.tehlikeli ? { var: true, tur: kontrol.tur } : null });
  } catch(e) { console.error('[mesajlar/mesaj]', e.message); res.status(500).json({ hata: 'Mesaj gönderilemedi.' }); }
});

// ── Sammelliste 3, Punkt 2: Kargo-Nummer teilen (nur Verkäufer der Konversation) ──
// Kap Beni verfolgt keine Sendung. Gespeichert werden nur Firma + Nummer; der Link führt auf
// die Takip-Seite der Kargo-Firma (lib/kargo.js). Kein Musterscan: die Nachricht ist strukturiert,
// der Text stammt nicht vom Nutzer.
const kargo = require('../lib/kargo');
router.get('/kargo-firmalari', (req, res) => res.json(kargo.liste()));

router.post('/konusma/:id/kargo', authMiddleware, async (req, res) => {
  try {
    if (!/^\d+$/.test(String(req.params.id))) return res.status(404).json({ hata: 'Konuşma bulunamadı' });
    const firma = kargo.bul(req.body?.firma);
    if (!firma) return res.status(400).json({ hata: 'Lütfen kargo firmasını seçin.', alan: 'firma' });
    const no = kargo.noTemizle(req.body?.takip_no);
    if (!no) return res.status(400).json({ hata: 'Takip numarası 6–40 karakter olmalı (harf, rakam, tire).', alan: 'takip_no' });
    const { rows: k } = await query('SELECT * FROM konusmalar WHERE id=$1', [req.params.id]);
    if (!k[0] || (k[0].alici_id !== req.user.id && k[0].satici_id !== req.user.id))
      return res.status(403).json({ hata: 'Yetkisiz' });
    if (k[0].satici_id !== req.user.id) return res.status(403).json({ hata: 'Kargo bilgisini yalnızca satıcı paylaşabilir.' });
    if (await dl.engelliMi({ query }, req.user.id, k[0].alici_id)) return res.status(403).json({ hata: dl.ENGEL_HATA, engelli: true });
    const lim = await dl.limit({ query }, req.user.id, 'mesaj');
    if (lim) return res.status(429).json({ hata: lim.hata, limit: lim.limit });
    const { rows: bilgi } = await query(
      `SELECT kb_gorunen_ad(u) AS ad, i.baslik
         FROM users u, ilanlar i WHERE u.id=$1 AND i.id=$2`, [req.user.id, k[0].ilan_id]);
    const satici = (bilgi[0] && bilgi[0].ad) || 'Satıcı';
    const metin = kargo.metin(satici, firma, no);
    const ek = { firma: firma.kod, takip_no: no };
    const { rows } = await query(
      `INSERT INTO mesajlar(konusma_id,gonderen_id,metin,tip,ek) VALUES($1,$2,$3,'kargo',$4) RETURNING *`,
      [req.params.id, req.user.id, metin, JSON.stringify(ek)]);
    require('../lib/olay').kaydet(req, { userId: req.user.id, olay: 'kargo_paylas', hedefTip: 'mesaj', hedefId: rows[0].id,
      detay: { konusma_id: Number(req.params.id), firma: firma.kod } });
    const baslik = `${satici}, kargonuzu ${firma.ad} ile gönderdi`;
    await bildirim.gonder({ userId: k[0].alici_id, tip: 'mesaj', kaynakTip: 'konusma', kaynakId: k[0].id,
      baslik, icerik: `Takip numarası: ${no}. Gönderi takibini ${firma.ad} yapar; Kap Beni gönderi takibi yapmaz.`,
      link: `/#/mesajlar/${k[0].id}` });
    require('../lib/push').gonder(k[0].alici_id, { tur: 'mesajlar', olay: `mesaj:${rows[0].id}`, ilanId: k[0].ilan_id, baslik, icerik: `Takip numarası: ${no}`, link: `/#/mesajlar/${k[0].id}` }).catch(() => {});
    require('../lib/canli').olay(k[0].alici_id, { tip: 'mesaj', konusma_id: k[0].id, mesaj_id: rows[0].id, ts: Date.now(), baslik, icerik: '', link: `/#/mesajlar/${k[0].id}` });
    // Paket B (P4): Kargo-Zeit für die Bewertungs-Erinnerung (3 Tage nach der Kargo-Nummer)
    await query(`UPDATE satis_kayitlari SET kargo_at=COALESCE(kargo_at, NOW()), teslim_sekli='kargo'
      WHERE ilan_id=$1 AND alici_id=$2`, [k[0].ilan_id, k[0].alici_id]).catch((e) => console.warn('[mesajlar/kargo] satis:', e.message));
    res.json({ mesaj: rows[0] });
  } catch (e) { console.error('[mesajlar/kargo]', e.message); res.status(500).json({ hata: 'Kargo bilgisi gönderilemedi.' }); }
});

// ── Paket B (P5): Bankdaten-Karte (nur Verkäufer, nur nach abgeschlossenem Deal) ──
// Inhalt kommt aus Hesabım › Banka bilgilerim (lib/banka.js); Hesap sahibi = Name aus der Kimlik bzw. Firma.
// Die Karte trägt ihren eigenen roten Hinweis und löst die IBAN-Warnung nicht aus (kein Musterscan).
const banka = require('../lib/banka');
async function konusmaYukle(req, res) {
  if (!/^\d+$/.test(String(req.params.id))) { res.status(404).json({ hata: 'Konuşma bulunamadı' }); return null; }
  const { rows } = await query(`SELECT k.*, i.baslik, i.ilan_durum, i.user_id AS ilan_sahibi, ${ANLASMA_SQL} AS anlasma
    FROM konusmalar k JOIN ilanlar i ON i.id=k.ilan_id WHERE k.id=$1`, [req.params.id]);
  const k = rows[0];
  if (!k || (k.alici_id !== req.user.id && k.satici_id !== req.user.id)) { res.status(403).json({ hata: 'Yetkisiz' }); return null; }
  const karsi = k.alici_id === req.user.id ? k.satici_id : k.alici_id;
  if (await dl.engelliMi({ query }, req.user.id, karsi)) { res.status(403).json({ hata: dl.ENGEL_HATA, engelli: true }); return null; }
  return k;
}
async function sistemMesaji(k, gonderenId, metin, ek) {
  const { rows } = await query(`INSERT INTO mesajlar(konusma_id,gonderen_id,metin,tip,ek) VALUES($1,$2,$3,'sistem',$4) RETURNING *`,
    [k.id, gonderenId, metin, ek ? JSON.stringify(ek) : null]);
  return rows[0];
}

router.post('/konusma/:id/banka', authMiddleware, async (req, res) => {
  try {
    const k = await konusmaYukle(req, res); if (!k) return;
    if (k.satici_id !== req.user.id) return res.status(403).json({ hata: 'Banka bilgilerini yalnızca satıcı gönderebilir.' });
    if (!k.anlasma) return res.status(409).json({ hata: 'Banka bilgileri yalnızca anlaşma sağlandıktan sonra (kabul edilen teklif veya satıldı) gönderilebilir.', anlasma_yok: true });
    const { rows: [u] } = await query('SELECT id, ad, soyad, hesap_tipi, firma_adi, tc_dogrulama_durumu FROM users WHERE id=$1', [req.user.id]);
    if (!banka.uygunMu(u)) return res.status(403).json({ hata: 'Banka bilgileri yalnızca kimliği doğrulanmış satıcılar için kullanılabilir.', kimlik_gerekli: true });
    const b = await banka.oku(req.user.id);
    if (!b || !b.iban) return res.status(404).json({ hata: 'Önce Hesabım › Banka bilgilerim bölümünde IBAN bilgini kaydet.', banka_yok: true });
    const lim = await dl.limit({ query }, req.user.id, 'mesaj');
    if (lim) return res.status(429).json({ hata: lim.hata, limit: lim.limit });
    const ek = { iban: b.iban, hesap_sahibi: banka.hesapSahibi(u), aciklama: banka.aciklamaDoldur(b.aciklama, k.baslik), kurumsal: u.hesap_tipi === 'kurumsal' };
    const { rows } = await query(`INSERT INTO mesajlar(konusma_id,gonderen_id,metin,tip,ek) VALUES($1,$2,$3,'banka',$4) RETURNING *`,
      [k.id, req.user.id, 'Banka bilgileri paylaşıldı', JSON.stringify(ek)]);
    require('../lib/olay').kaydet(req, { userId: req.user.id, olay: 'banka_paylas', hedefTip: 'mesaj', hedefId: rows[0].id, detay: { konusma_id: k.id } });
    const { rows: bilgi } = await query('SELECT kb_gorunen_ad(u) AS ad FROM users u WHERE u.id=$1', [req.user.id]);
    const baslik = `${(bilgi[0] && bilgi[0].ad) || 'Satıcı'} banka bilgilerini paylaştı`;
    await bildirim.gonder({ userId: k.alici_id, tip: 'mesaj', kaynakTip: 'konusma', kaynakId: k.id, baslik,
      icerik: `"${bildirim.kisalt(k.baslik, 60)}": Ödemeyi kendi bankandan yaparsın. Kap Beni bu ödemeye aracılık etmez.`, link: `/#/mesajlar/${k.id}` });
    require('../lib/push').gonder(k.alici_id, { tur: 'mesajlar', olay: `mesaj:${rows[0].id}`, ilanId: k.ilan_id, baslik, icerik: `"${bildirim.kisalt(k.baslik, 50)}"`, link: `/#/mesajlar/${k.id}` }).catch(() => {});
    require('../lib/canli').olay(k.alici_id, { tip: 'mesaj', konusma_id: k.id, mesaj_id: rows[0].id, ts: Date.now(), baslik, icerik: '', link: `/#/mesajlar/${k.id}` });
    res.json({ mesaj: rows[0] });
  } catch (e) { console.error('[mesajlar/banka]', e.message); res.status(500).json({ hata: 'Banka bilgileri gönderilemedi.' }); }
});

// ── Paket B (P4): Käufer meldet „Bu ürünü aldım“, Verkäufer bestätigt ──
router.post('/konusma/:id/aldim', authMiddleware, async (req, res) => {
  try {
    const k = await konusmaYukle(req, res); if (!k) return;
    if (k.alici_id !== req.user.id) return res.status(403).json({ hata: 'Bunu yalnızca alıcı bildirebilir.' });
    const teslim = req.body && req.body.teslim_sekli === 'kargo' ? 'kargo' : 'elden';
    const { rows: vor } = await query('SELECT durum FROM satis_kayitlari WHERE ilan_id=$1 AND alici_id=$2', [k.ilan_id, k.alici_id]);
    if (vor[0] && vor[0].durum === 'onaylandi') return res.status(409).json({ hata: 'Bu satış zaten onaylandı.' });
    const dg = require('../lib/degerlendirme');
    await dg.satisKaydet({ ilanId: k.ilan_id, saticiId: k.satici_id, aliciId: k.alici_id, teslim, kaynak: 'aldim', durum: 'bekliyor', konusmaId: k.id });
    const metin = teslim === 'kargo' ? 'Alıcı ürünü kargoyla aldığını bildirdi. Satıcının onayı bekleniyor.' : 'Alıcı ürünü elden aldığını bildirdi. Satıcının onayı bekleniyor.';
    const m = await sistemMesaji(k, req.user.id, metin, { olay: 'aldim', teslim_sekli: teslim });
    await bildirim.gonder({ userId: k.satici_id, tip: 'satis', kaynakTip: 'konusma', kaynakId: k.id,
      baslik: 'Alıcı ürünü aldığını bildirdi', icerik: `"${bildirim.kisalt(k.baslik, 60)}": Onaylarsan iki taraf da birbirini değerlendirebilir.`,
      link: `/#/mesajlar/${k.id}` });
    res.json({ ok: true, mesaj: m });
  } catch (e) { console.error('[mesajlar/aldim]', e.message); res.status(500).json({ hata: 'İşlem yapılamadı.' }); }
});

router.post('/konusma/:id/aldim/onay', authMiddleware, async (req, res) => {
  try {
    const k = await konusmaYukle(req, res); if (!k) return;
    if (k.satici_id !== req.user.id) return res.status(403).json({ hata: 'Bunu yalnızca satıcı onaylayabilir.' });
    const { rows: vor } = await query(`SELECT * FROM satis_kayitlari WHERE ilan_id=$1 AND alici_id=$2 AND durum='bekliyor'`, [k.ilan_id, k.alici_id]);
    if (!vor[0]) return res.status(404).json({ hata: 'Onay bekleyen bir bildirim yok.' });
    const onay = !!(req.body && req.body.onay);
    const dg = require('../lib/degerlendirme');
    if (!onay) {
      await query(`UPDATE satis_kayitlari SET durum='reddedildi' WHERE id=$1`, [vor[0].id]);
      const m = await sistemMesaji(k, req.user.id, 'Satıcı bu satışı onaylamadı.', { olay: 'aldim_red' });
      await bildirim.gonder({ userId: k.alici_id, tip: 'satis', kaynakTip: 'konusma', kaynakId: k.id,
        baslik: 'Satıcı satışı onaylamadı', icerik: `"${bildirim.kisalt(k.baslik, 60)}"`, link: `/#/mesajlar/${k.id}` });
      return res.json({ ok: true, mesaj: m });
    }
    const teslim = ['elden', 'kargo'].includes(req.body.teslim_sekli) ? req.body.teslim_sekli : vor[0].teslim_sekli;
    await dg.satisKaydet({ ilanId: k.ilan_id, saticiId: k.satici_id, aliciId: k.alici_id, teslim, kaynak: 'aldim', durum: 'onaylandi', konusmaId: k.id });
    // Falls der Verkäufer „Satıldı“ vergessen hat: İlan mit diesem Käufer als verkauft markieren
    if (k.ilan_durum === 'aktif') {
      // Fix 35: ein Käufer = ein Stück; erst das letzte Stück schließt das İlan
      const satis = await require('../lib/satis').satisDus(query, { ilanId: k.ilan_id, aliciId: k.alici_id, adet: 1 });
      const up = satis ? [satis] : [];
      // Fix 29: verkaufte İlanlar bleiben mit Schild „Satıldı“ im Index (syncListing entscheidet)
      if (up[0]) { try { await require('../lib/meiliSync').syncListing(String(up[0].uuid)); } catch (e) { console.warn('[aldim] meili:', e.message); } }
      if (up[0]) require('../lib/satildiSoru').ilanKapat(k.ilan_id).catch(() => {});
      await auditLog('ilan.satildi', 'api', { userId: req.user.id, hedefTip: 'ilan', hedefId: k.ilan_id, detay: { alici_id: k.alici_id, kaynak: 'aldim' } });
    }
    const m = await sistemMesaji(k, req.user.id, 'Satıcı satışı onayladı. Artık birbirinizi değerlendirebilirsiniz.', { olay: 'aldim_onay', teslim_sekli: teslim });
    await bildirim.gonder({ userId: k.alici_id, tip: 'satis', kaynakTip: 'konusma', kaynakId: k.id,
      baslik: 'Satış onaylandı', icerik: `"${bildirim.kisalt(k.baslik, 60)}": Satıcıyı değerlendirebilirsin.`, link: `/#/mesajlar/${k.id}` });
    res.json({ ok: true, mesaj: m });
  } catch (e) { console.error('[mesajlar/aldim/onay]', e.message); res.status(500).json({ hata: 'İşlem yapılamadı.' }); }
});

module.exports = router;
