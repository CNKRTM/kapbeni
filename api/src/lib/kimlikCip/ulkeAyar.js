// ════════════════════════════════════════════════════════════════════════════
//  Sitzung 27: Staaten für die NFC-Kimlik ein-/ausschalten (Admin › Kimlik › Desteklenen ülkeler).
//  Tabelle kimlik_ulke_ayarlari (Migration 20261224_01): eine Zeile je abweichendem Staat
//  (ISO-3166 alpha-2 wie im CSCA-Zertifikat, z. B. „DE“, „TR“, „KS“). Fehlt die Zeile, ist der Staat aktiv.
//  Die API liest die abgeschalteten Staaten mit 60 s Cache; Admin und API sind getrennte Prozesse,
//  eine Änderung wirkt also spätestens nach einer Minute.
// ════════════════════════════════════════════════════════════════════════════
const KOD_RE = /^[A-Z]{2}$/;
const TTL_MS = 60 * 1000;
let _cache = null;

/** Menge der abgeschalteten Staaten. Bei DB-Fehlern leere Menge (lieber prüfen als alles sperren). */
async function kapaliUlkeler(q) {
  if (_cache && Date.now() - _cache.t < TTL_MS) return _cache.set;
  let set = new Set();
  try {
    const r = await q('SELECT kod FROM kimlik_ulke_ayarlari WHERE aktif = false');
    set = new Set(r.rows.map((x) => String(x.kod).toUpperCase()));
  } catch (e) {
    console.warn('[kimlik/ulke-ayar] nicht lesbar:', e.message);
  }
  _cache = { t: Date.now(), set };
  return set;
}

function cacheLeeren() { _cache = null; }

module.exports = { kapaliUlkeler, cacheLeeren, KOD_RE };
