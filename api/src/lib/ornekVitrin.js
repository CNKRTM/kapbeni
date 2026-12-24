// ════════════════════════════════════════════════════════════════════════════
//  Fix 29 (Burak 20.12.2026): Örnek-Vitrin mit Austausch-Automatik und Satıldı-Sichtbarkeit.
//
//  Örnek-Vitrin (ilanlar.ornek_vitrin):
//   - Muster-İlanlar bleiben zum Start sichtbar, damit das Portal nicht leer wirkt. Sie tragen immer das
//     Schild „Örnek“, zeigen kein Kimlik-Häkchen und keinen Puan. Mesaj, Teklif, Kauf, Değerlendirme und
//     Takip sind in UI UND API gesperrt (403, kod 'ornek_ilan', siehe sperre()).
//   - Die Kimlik-Regel (lib/oeffentlich.js kimlikSql) gilt für sie nicht; echte İlanlar ohne Kimlik bleiben unsichtbar.
//   - Austausch (degisimLauf, Cron): Jede neue echte öffentliche İlan (test_verisi=false, Konto kein Testkonto)
//     wird genau einmal gezählt (vitrin_ausgleich_at) und nimmt die älteste sichtbare Örnek-Anzeige heraus
//     (ilan_durum='pasif', Vermerk ornek_vitrin_ende_at; umkehrbar, nichts gelöscht). Ein echtes Süper İlan
//     (vitrin_super_ausgleich_at) nimmt einer Örnek-Anzeige ihr Süper. Schalter ornek_vitrin_degisim.
//   - Örnek-Süper (ornek_super, Nachtrag Punkt 17): Süper ohne zeitliches Ende (boost_bitis weit in der Zukunft),
//     endet nur durch die Ablösung. Ablauf-Bildirimler gibt es dafür nie (lib/superIlan.js cronLauf).
//  Satıldı (Nachtrag Punkt 9):
//   - Verkaufte İlanlar bleiben mit Schild „Satıldı“ in Listen (hinter den verfügbaren), solange der Schalter
//     satildi_ilanlari_goster an ist und weniger als satildi_gizle_esik echte verfügbare İlanlar öffentlich sind.
//   - Neue Gespräche, Teklif und Kauf sind gesperrt (kod 'ilan_satildi'); bestehende Gespräche bleiben.
// ════════════════════════════════════════════════════════════════════════════
const { query, pool } = require('../db/pool');

const ORNEK_SUPER_BITIS = '2099-12-31T00:00:00Z';   // „kein Ablauf“ für Örnek-Süper (superSql bleibt die einzige Wahrheit)

// ── „Echt“: keine Muster-/Testdaten, kein Testkonto ─────────────────────────────
function echtSql(a = 'i') {
  return `(COALESCE(${a}.test_verisi,false)=false AND COALESCE(${a}.ornek_vitrin,false)=false
    AND NOT EXISTS (SELECT 1 FROM users etu WHERE etu.id=${a}.user_id AND COALESCE(etu.test_verisi,false)))`;
}

// ── Einstellungen + Zähler (synchron lesbar, weil oeffentlich.js synchron ist) ───
const STANDART = { degisim: true, satildiGoster: true, esik: 1000 };
let _st = { ...STANDART, echt: 0, geladen: false };
let _laeuft = null;

async function yenile() {
  if (_laeuft) return _laeuft;
  _laeuft = (async () => {
    try {
      const { rows } = await query(`SELECT anahtar, deger FROM site_ayarlari WHERE anahtar = ANY($1)`,
        [['ornek_vitrin_degisim', 'satildi_ilanlari_goster', 'satildi_gizle_esik']]);
      const w = Object.fromEntries(rows.map((r) => [r.anahtar, String(r.deger || '').trim()]));
      const esik = parseInt(w.satildi_gizle_esik, 10);
      const { oeffentlichSql } = require('./oeffentlich');
      const { rows: [c] } = await query(`SELECT count(*)::int n FROM ilanlar i WHERE ${oeffentlichSql('i', { bereich: false })} AND ${echtSql('i')}`);
      _st = {
        degisim: w.ornek_vitrin_degisim !== '0',
        satildiGoster: w.satildi_ilanlari_goster !== '0',
        esik: Number.isFinite(esik) && esik >= 1 ? esik : STANDART.esik,
        echt: c ? c.n : 0,
        geladen: true,
      };
    } catch (e) { console.warn('[ornekVitrin] yenile:', e.message); }
    finally { _laeuft = null; }
    return _st;
  })();
  return _laeuft;
}

const SERVER_DATEI = /(?:[\/]src[\/](?:index|aktarimMotoru)|[\/]admin[\/]server)\.js$/;
const SERVER = SERVER_DATEI.test((require.main && require.main.filename) || '') || SERVER_DATEI.test(process.env.pm_exec_path || '');
if (SERVER) {
  setTimeout(() => yenile(), 1000).unref();
  const iv = setInterval(yenile, 15000); if (iv.unref) iv.unref();
}

// ── Testsicht (wie lib/bereich.js testGorunum): nur Testinstanz, nur 127.0.0.1, nie über Cloudflare ──
const { AsyncLocalStorage, AsyncResource } = require('async_hooks');
const _ctx = new AsyncLocalStorage();
const TEST_KOPF = 'x-kb-test-satildi';
const LOOPBACK = /^(127\.0\.0\.1|::1|::ffff:127\.0\.0\.1)$/;
let _lokal = null;   // nur Testprozess: 'goster' | 'gizle' | null
function testGorunum(req, res, next) {
  if (process.env.KAPBENI_TEST_INSTANZ !== '1') return next();
  const v = String(req.headers[TEST_KOPF] || '');
  if (!['goster', 'gizle'].includes(v) || req.headers['cf-connecting-ip'] || !LOOPBACK.test((req.socket && req.socket.remoteAddress) || '')) return next();
  _ctx.run(v, () => {
    try { req.emit = AsyncResource.bind(req.emit, 'kbTestSatildi', req); } catch { /* alt */ }
    next();
  });
}

/** Erscheinen Satıldı-İlanlar gerade in Listen? (Schalter an und Grenze echter İlanlar nicht erreicht) */
function satildiSichtbar() {
  const o = _ctx.getStore() || _lokal;
  if (o) return o === 'goster';
  return _st.satildiGoster && _st.echt < _st.esik;
}
const durum = () => ({ ..._st, satildiSichtbar: satildiSichtbar() });

// ── Sperre für Mesaj/Teklif/Kauf/Değerlendirme/Takip ─────────────────────────────
/** ilan: Zeile mit ornek_vitrin, ilan_durum. Liefert null oder { status, kod, hata }. */
function sperre(ilan, { satildiPruefen = true } = {}) {
  if (!ilan) return null;
  if (ilan.ornek_vitrin) return { status: 403, kod: 'ornek_ilan', hata: 'Bu bir örnek ilandır. Mesaj, teklif ve satın alma yapılamaz. Sen de ilan verebilirsin!' };
  if (satildiPruefen && ilan.ilan_durum === 'satildi') return { status: 403, kod: 'ilan_satildi', hata: 'Bu ürün satıldı. Satıcıya bu ilan için yeni mesaj veya teklif gönderilemez.' };
  return null;
}
/** Sperre als Express-Antwort; true = beantwortet. */
function sperreYanit(res, ilan, opts) {
  const s = sperre(ilan, opts);
  if (!s) return false;
  res.status(s.status).json({ hata: s.hata, kod: s.kod });
  return true;
}

// ── Austausch ─────────────────────────────────────────────────────────────────
/**
 * Neue echte öffentliche İlanlar zählen und je eine Örnek-Anzeige herausnehmen.
 * opts.ilanIds / opts.ornekIds (nur Tests): Kandidaten auf diese İlanlar beschränken – dann zählen die
 * genannten İlanlar unabhängig von test_verisi als „echt“, und nur die genannten Örnek-Anzeigen werden
 * herausgenommen. So verbraucht kein Testlauf die Muster-İlanlar auf Staging.
 */
async function degisimLauf(opts = {}) {
  const o = { gezaehlt: 0, ausgeblendet: 0, super_gezaehlt: 0, super_beendet: 0, uuids: [] };
  const test = Array.isArray(opts.ilanIds);
  if (!test) { await yenile(); if (!_st.degisim) return { ...o, atlandi: 'kapali' }; }
  const { oeffentlichSql } = require('./oeffentlich');
  const { superSql } = require('./superIlan');
  const kandidat = test ? `i.id = ANY($1::int[])` : echtSql('i');
  // Örnek-Kandidaten: im Test nur die genannten (eigene Abfrage, Parameter $1)
  const ornekFilter = test ? `AND x.id = ANY($1::int[])` : '';
  const ilanP = test ? [opts.ilanIds.map(Number)] : [];
  const ornekP = test ? [(opts.ornekIds || []).map(Number)] : [];
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    // Normale Ablösung: jede neue echte öffentliche İlan genau einmal (Satıldı zählt nicht: oeffentlichSql = aktif)
    const { rows: neu } = await c.query(`UPDATE ilanlar i SET vitrin_ausgleich_at=now()
       WHERE i.vitrin_ausgleich_at IS NULL AND ${oeffentlichSql('i', { bereich: false })} AND ${kandidat}
       RETURNING i.id`, ilanP);
    for (const _ of neu) {
      o.gezaehlt++;
      const { rows: [x] } = await c.query(`UPDATE ilanlar SET ilan_durum='pasif', ornek_vitrin_ende_at=now(),
           ornek_super=false, boost_type=CASE WHEN ornek_super THEN NULL ELSE boost_type END,
           boost_bitis=CASE WHEN ornek_super THEN now() ELSE boost_bitis END
         WHERE id = (SELECT x.id FROM ilanlar x WHERE x.ornek_vitrin AND x.ilan_durum='aktif' ${ornekFilter}
                      ORDER BY x.ornek_super ASC, x.created_at ASC, x.id ASC LIMIT 1 FOR UPDATE SKIP LOCKED)
         RETURNING uuid`, ornekP);
      if (x) { o.ausgeblendet++; o.uuids.push(String(x.uuid)); }
    }
    // Süper-Ablösung: echtes Süper İlan → eine Örnek-Anzeige verliert ihr Süper (bleibt sichtbar)
    const { rows: neuSuper } = await c.query(`UPDATE ilanlar i SET vitrin_super_ausgleich_at=now()
       WHERE i.vitrin_super_ausgleich_at IS NULL AND ${superSql('i')} AND ${oeffentlichSql('i', { bereich: false })} AND ${kandidat}
       RETURNING i.id`, ilanP);
    for (const _ of neuSuper) {
      o.super_gezaehlt++;
      const { rows: [x] } = await c.query(`UPDATE ilanlar SET ornek_super=false, boost_type=NULL, boost_bitis=now(), boost_kalan_gun=0, super_uyari_at=NULL
         WHERE id = (SELECT x.id FROM ilanlar x WHERE x.ornek_vitrin AND x.ornek_super AND x.ilan_durum='aktif' ${ornekFilter}
                      ORDER BY x.created_at ASC, x.id ASC LIMIT 1 FOR UPDATE SKIP LOCKED)
         RETURNING uuid`, ornekP);
      if (x) { o.super_beendet++; o.uuids.push(String(x.uuid)); }
    }
    await c.query('COMMIT');
  } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; }
  finally { c.release(); }
  // Suchindex nachziehen (außerhalb der Transaktion)
  if (o.uuids.length) {
    const { syncListing } = require('./meiliSync');
    for (const u of [...new Set(o.uuids)]) await syncListing(u);
  }
  if (!test && (o.gezaehlt || o.super_gezaehlt)) yenile().catch(() => {});
  return o;
}

const _test = {
  lokal(v) { if (SERVER) throw new Error('nur außerhalb der Server-Prozesse'); _lokal = v || null; },
  setze(werte) { if (SERVER) throw new Error('nur außerhalb der Server-Prozesse'); _st = { ..._st, ...werte }; },
  TEST_KOPF,
};

module.exports = { ORNEK_SUPER_BITIS, echtSql, yenile, durum, satildiSichtbar, testGorunum, sperre, sperreYanit, degisimLauf, _test };
