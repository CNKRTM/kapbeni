// ════════════════════════════════════════════════════════════════════════════
//  App-Endpunkte (Paket D1, Sammelliste 4 P20/P21/P23, 07.12.2026, Muster Cankartım).
//  Öffentlich (die App meldet sich auch ohne Konto), deshalb eng begrenzt (index.js).
//
//  GET  /api/mobile/surum?platform=android&kanal=test  → neueste + Mindestversion, APK, „Yeni neler var“
//  POST /api/mobile/crash  { raporlar: [...] }         → Absturzmeldungen, gruppiert nach sig (max. 30 je Aufruf)
//  POST /api/mobile/ping   { installId, platform, … }  → Installation + Tageszählung, 204
//
//  KVKK: keine IP, kein Name, keine Telefonnummer, keine T.C. In Meldungen werden E-Mail-Adressen und
//  lange Ziffernfolgen maskiert. Ping darf ein Konto zuordnen (Bearer optional), sonst nur Technik.
// ════════════════════════════════════════════════════════════════════════════
const router = require('express').Router();
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { query } = require('../db/pool');

const PLATFORMLAR = new Set(['android', 'ios']);
const KANALLAR = new Set(['store', 'test']);
const KINDS = new Set(['render', 'js', 'js_fatal', 'abbruch']);
const KAYNAKLAR = new Set(['launch', 'resume', 'app_link', 'push']);
const kurz = (v, n) => (v == null || v === '' ? null : String(v).slice(0, n));
const tamsayi = (v) => { const n = Number(v); return Number.isInteger(n) && n > 0 && n < 1e9 ? n : null; };
const ID_RE = /^[A-Za-z0-9._:-]{8,64}$/;
/** „0.4.10“ vs „0.4.4“ → 1 / 0 / -1 (nur Ziffernteile) */
function surumKarsilastir(a, b) {
  const x = String(a).split('.').map((n) => parseInt(n, 10) || 0), y = String(b).split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d > 0 ? 1 : -1; }
  return 0;
}

/** E-Mail → [e-posta], lange Ziffern (Telefon, T.C., IBAN-Teile) → [numara] */
function maskele(s, n) {
  if (s == null) return null;
  return String(s)
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[e-posta]')
    .replace(/\d[\d\s-]{6,}\d/g, '[numara]')
    .slice(0, n);
}
/** Gruppenschlüssel wie Cankartım: sha1(kind | Meldung ohne Zahlen/Hex | erste Stack-Zeile | Bildschirm) */
function imza(kind, mesaj, stack, ekran) {
  const m = String(mesaj || '').replace(/0x[0-9a-f]+/gi, '#').replace(/[0-9a-f]{8,}/gi, '#').replace(/\d+/g, '#');
  const ilk = String(stack || '').split('\n').map((x) => x.trim()).find((x) => x && x !== String(mesaj || '').trim()) || '';
  const ilkTemiz = ilk.replace(/\?[^\s):]*/g, '').replace(/:\d+:\d+/g, '').replace(/\d+/g, '#');
  return { sig: crypto.createHash('sha1').update([kind, m, ilkTemiz, ekran || ''].join('|')).digest('hex'), ilk: ilk.slice(0, 300) };
}

// ── Versiyon (Update-Hinweis in der App, Ein-Klick-Download der Test-APK) ─────────────
router.get('/surum', async (req, res) => {
  try {
    const platform = PLATFORMLAR.has(req.query.platform) ? req.query.platform : 'android';
    const kanal = KANALLAR.has(req.query.kanal) ? req.query.kanal : 'test';
    const { rows } = await query(`SELECT platform, kanal, son_surum, son_kod, min_surum, min_kod, apk_url, sha256, yenilikler, guncelleme
      FROM app_surum WHERE platform=$1 AND kanal=$2`, [platform, kanal]);
    res.set('Cache-Control', 'no-store');
    if (!rows[0]) return res.json({ platform, kanal, son_surum: null });
    res.json(rows[0]);
  } catch (e) { console.error('[mobile/surum]', e.message); res.status(500).json({ hata: 'Sürüm bilgisi alınamadı.' }); }
});

// ── Absturzmeldungen ──────────────────────────────────────────────────────────────────
router.post('/crash', async (req, res) => {
  try {
    const liste = Array.isArray(req.body?.raporlar) ? req.body.raporlar.slice(0, 30) : [];
    let alindi = 0;
    const enAlt = Date.now() - 30 * 864e5;
    for (const r of liste) {
      if (!r || typeof r !== 'object') continue;
      const kind = KINDS.has(r.kind) ? r.kind : 'js';
      const mesaj = maskele(r.message, 1000) || '(boş)';
      const stack = maskele(r.stack, 8000);
      const ekran = kurz(maskele(r.screen, 120), 120);
      let ts = Number(new Date(r.ts || Date.now())); if (!Number.isFinite(ts) || ts < enAlt || ts > Date.now() + 864e5) ts = Date.now();
      const platform = PLATFORMLAR.has(r.platform) ? r.platform : 'android';
      const { sig, ilk } = imza(kind, mesaj, stack, ekran);
      const appSurum = kurz(r.appVersion, 20);
      const adet = Math.min(tamsayi(r.count) || 1, 1000);
      const raporId = typeof r.id === 'string' && ID_RE.test(r.id) ? r.id : null;
      // Gruppe anlegen/fortschreiben; „duzeltildi“ und Meldung aus fix_surum oder neuer → wieder offen (tekrar_at)
      const { rows: alt } = await query('SELECT durum, fix_surum FROM app_hata_grup WHERE sig=$1', [sig]);
      const tekrar = !!(alt[0] && alt[0].durum === 'duzeltildi' && alt[0].fix_surum && appSurum && surumKarsilastir(appSurum, alt[0].fix_surum) >= 0);
      await query(`INSERT INTO app_hata_grup(sig, kind, mesaj, ilk_satir, ekran, platform, n, ilk_gorulme, son_gorulme, son_surum)
        VALUES($1,$2,$3,$4,$5,$6,$7,to_timestamp($8/1000.0),to_timestamp($8/1000.0),$9)
        ON CONFLICT(sig) DO UPDATE SET n=app_hata_grup.n+EXCLUDED.n, son_gorulme=GREATEST(app_hata_grup.son_gorulme, EXCLUDED.son_gorulme),
          son_surum=COALESCE(EXCLUDED.son_surum, app_hata_grup.son_surum),
          tekrar_at=CASE WHEN $10 THEN now() ELSE app_hata_grup.tekrar_at END,
          durum=CASE WHEN $10 THEN 'yeni' ELSE app_hata_grup.durum END`,
        [sig, kind, mesaj.slice(0, 500), ilk, ekran, platform, adet, ts, appSurum, tekrar]);
      const ins = await query(`INSERT INTO app_hata(rapor_id, sig, ts, kind, fatal, mesaj, stack, component_stack, ekran, app_surum, surum_kodu, build,
          platform, os_surum, marka, uretici, model, dil, install_id, adet)
        VALUES($1,$2,to_timestamp($3/1000.0),$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20) ON CONFLICT(rapor_id) DO NOTHING RETURNING id`,
        [raporId, sig, ts, kind, r.fatal === true || kind === 'js_fatal', mesaj, stack, maskele(r.componentStack, 4000), ekran, appSurum,
          tamsayi(r.versionCode), r.build === 'prod' ? 'prod' : 'staging', platform, kurz(r.osVersion, 20), kurz(r.brand, 40),
          kurz(r.manufacturer, 40), kurz(r.model, 60), kurz(r.lang, 5), kurz(r.installId, 64), adet]);
      // Doppelt gesendete Meldung (gleiche id): Gruppenzähler zurücknehmen
      if (!ins.rows[0]) await query('UPDATE app_hata_grup SET n=GREATEST(n-$2,0) WHERE sig=$1', [sig, adet]);
      else alindi++;
    }
    res.json({ ok: true, alindi });
  } catch (e) { console.error('[mobile/crash]', e.message); res.status(500).json({ hata: 'Rapor alınamadı.' }); }
});

// ── Nutzung (Start/Resume) ───────────────────────────────────────────────────────────
function istegeBagliKullanici(req) {
  try {
    const h = String(req.headers.authorization || '');
    if (!h.startsWith('Bearer ')) return null;
    const d = jwt.verify(h.slice(7), process.env.JWT_SECRET);
    return d && d.kaynak === 'api' && Number.isInteger(d.id) ? d.id : null;
  } catch { return null; }
}
router.post('/ping', async (req, res) => {
  try {
    const b = req.body || {};
    const installId = typeof b.installId === 'string' && ID_RE.test(b.installId) ? b.installId : null;
    if (!installId) return res.status(400).json({ hata: 'installId eksik.' });
    const platform = PLATFORMLAR.has(b.platform) ? b.platform : 'android';
    const kaynak = KAYNAKLAR.has(b.source) ? b.source : 'launch';
    const uid = istegeBagliKullanici(req);
    await query(`INSERT INTO app_kurulum(install_id, platform, app_surum, surum_kodu, os_surum, dil, marka, model, user_id, son_kaynak)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
      ON CONFLICT(install_id) DO UPDATE SET platform=EXCLUDED.platform, app_surum=COALESCE(EXCLUDED.app_surum, app_kurulum.app_surum),
        surum_kodu=COALESCE(EXCLUDED.surum_kodu, app_kurulum.surum_kodu), os_surum=COALESCE(EXCLUDED.os_surum, app_kurulum.os_surum),
        dil=COALESCE(EXCLUDED.dil, app_kurulum.dil), marka=COALESCE(EXCLUDED.marka, app_kurulum.marka), model=COALESCE(EXCLUDED.model, app_kurulum.model),
        user_id=COALESCE(EXCLUDED.user_id, app_kurulum.user_id), son_gorulme=now(), acilis=app_kurulum.acilis+1, son_kaynak=EXCLUDED.son_kaynak`,
      [installId, platform, kurz(b.appVersion, 20), tamsayi(b.versionCode), kurz(b.osVersion, 20), kurz(b.lang, 5),
        kurz(b.brand, 40), kurz(b.model, 60), uid, kaynak]);
    await query(`INSERT INTO app_gunluk(gun, platform, kaynak, sayi) VALUES((now() AT TIME ZONE 'Europe/Istanbul')::date, $1, $2, 1)
      ON CONFLICT(gun, platform, kaynak) DO UPDATE SET sayi=app_gunluk.sayi+1`, [platform, kaynak]);
    res.status(204).end();
  } catch (e) { console.error('[mobile/ping]', e.message); res.status(500).json({ hata: 'Kaydedilemedi.' }); }
});

module.exports = router;
module.exports.imza = imza;
module.exports.maskele = maskele;
module.exports.surumKarsilastir = surumKarsilastir;
