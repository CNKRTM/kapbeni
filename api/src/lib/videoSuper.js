// ════════════════════════════════════════════════════════════════════════════
//  Fix-Paket 8a (K6, 10.12.2026): Video nur für Süper İlan.
//
//  - Hochladen (POST/PUT /ilanlar) nur, wenn das İlan gerade ein aktives Süper hat
//    (EINZIGE Wahrheit wie in lib/superIlan.js: boost_type='super' UND boost_bitis > now()).
//  - Öffentlich (Listen, Suche, Detail für Fremde) erscheint das Video nur bei aktivem Süper.
//    Ohne Süper wird es AUSGEBLENDET, nicht gelöscht: die Sichtbarkeit wird bei jeder Abfrage aus
//    dem Süper-Zustand berechnet. Läuft Süper ab oder wird storniert → weg; Nachkauf → wieder da.
//  - Löschung: ilanlar.video_gizli_at = seit wann das Video ohne Süper ist (pflegt der Tagesjob,
//    lib/cron.js „video_super“). Nach VIDEO_SURE_GUN (90) Tagen ohne Süper löscht der Job das
//    Video (Datei lokal + R2, Spalten leer) und protokolliert es in video_silme_log.
//  - Schalter medya_ayarlari.video_yalniz_super (Admin › Medya Motoru › Ayarlar, Standard 1 = an).
//    0 = altes Verhalten (Video für alle, kein Ausblenden, keine Löschung).
//  - Fix 8b (offener Punkt 8a): Auch die DATEIEN sind geschützt. nginx leitet /uploads/ an die API
//    (Express-Static); dosyaKoruma() steht davor und prüft Video- und Posterdateien
//    (/uploads/ilanlar/<uuid>_video_*.mp4 | _poster_*.webp): ohne aktives Süper → 404, außer mit
//    gültigem, kurzlebigem Signatur-Parameter ?vs=<ablauf>.<hmac> (6 h), den nur der Eigentümer über
//    eigentuemerFelder() bekommt (Vorschau seines ausgeblendeten Videos). Range/206 macht weiter
//    express.static. Cache-Control für diese Dateien „private“ → Cloudflare speichert sie nicht am Rand
//    (sonst bliebe ein ausgeblendetes Video bis zu 1 Tag aus dem CDN abrufbar).
// ════════════════════════════════════════════════════════════════════════════
const path = require('path');
const crypto = require('crypto');
const { query } = require('../db/pool');
const medyaAyar = require('./medyaAyar');

const VIDEO_SURE_GUN = 90;
const superSql = (a = 'i') => require('./superIlan').superSql(a);   // spät laden (Ring superIlan → oeffentlich → hier)

// ── Schalter (Cache 10 s, synchron lesbar für Feld-Filter in lib/oeffentlich.js) ──
let _yalniz = true;
let _zeit = 0;
function yalnizSuper() {
  if (Date.now() - _zeit > 10000) {
    _zeit = Date.now();
    medyaAyar.ayarlar().then((a) => { _yalniz = Number(a.video_yalniz_super) !== 0; }).catch(() => {});
  }
  return _yalniz;
}
async function yalnizSuperFrisch() {
  try { const a = await medyaAyar.ayarlar(); _yalniz = Number(a.video_yalniz_super) !== 0; _zeit = Date.now(); }
  catch { /* Standard bleibt an */ }
  return _yalniz;
}

/** Süper gerade aktiv? Zeile mit Feld super (SQL superSql) oder boost_type/boost_bitis. */
function superAktif(row) {
  if (!row) return false;
  if (row.super === true || row.super_aktif === true) return true;
  if (row.super === false || row.super_aktif === false) return false;
  return row.boost_type === 'super' && !!row.boost_bitis && new Date(row.boost_bitis).getTime() > Date.now();
}

/** SQL-Ausdruck „Video öffentlich sichtbar“ für den Alias a (Karte: has_video, Filter videolu). */
function videoSql(a = 'i') {
  return yalnizSuper() ? `(COALESCE(${a}.has_video,false) AND ${superSql(a)})` : `COALESCE(${a}.has_video,false)`;
}

/** Öffentliche Zeile: Video-Felder leeren, wenn kein aktives Süper (Zeile wird verändert und zurückgegeben). */
function ausblenden(row) {
  if (!row || !yalnizSuper() || superAktif(row)) return row;
  if ('has_video' in row) row.has_video = false;
  for (const k of ['video_url', 'video_poster_url', 'video_durum']) if (k in row) row[k] = null;
  return row;
}

/** Zusatzfelder für den Eigentümer (Detail mit eigenem Token, İlanlarım, İlanı düzenle). */
function eigentuemerFelder(row) {
  const s = superAktif(row);
  const yalniz = yalnizSuper();
  const videoVar = !!(row && (row.video_url || row.has_video));
  const gizli = yalniz && videoVar && !s;
  let silinme = null;
  if (gizli) {
    const ab = row.video_gizli_at ? new Date(row.video_gizli_at) : new Date();
    silinme = new Date(ab.getTime() + VIDEO_SURE_GUN * 86400000).toISOString();
  }
  const f = { super_aktif: s, video_yukleme_izni: !yalniz || s, video_gizli: gizli, video_silinme_tarihi: silinme, video_sure_gun: VIDEO_SURE_GUN };
  // Fix 8b: ausgeblendetes Video bleibt für den Eigentümer abspielbar (signierter, kurzlebiger Link)
  if (gizli) {
    if (row.video_url) f.video_url = imzala(row.video_url);
    if (row.video_poster_url) f.video_poster_url = imzala(row.video_poster_url);
  }
  return f;
}

// ── Dateischutz (Fix 8b) ────────────────────────────────────────────────────
const IMZA_SURE_MS = 6 * 3600 * 1000;
const DOSYA_RE = /^\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})_(video|poster)_[^/]+$/i;
const imzaAnahtar = () => crypto.createHash('sha256').update(`kapbeni-video-dosya:${process.env.JWT_SECRET || ''}`).digest();
const imzaHesapla = (dosya, ablauf) => crypto.createHmac('sha256', imzaAnahtar()).update(`${dosya}|${ablauf}`).digest('base64url').slice(0, 32);
const dosyaAdi = (url) => path.posix.basename(String(url).split('?')[0]);

/** '/uploads/ilanlar/<uuid>_video_1.mp4' → dieselbe URL mit ?vs=<ablauf>.<hmac> (nur lokale Uploads). */
function imzala(url, simdi = Date.now()) {
  if (typeof url !== 'string' || !/^\/uploads\/ilanlar\/[^?]+$/.test(url)) return url;
  const ablauf = Math.floor((simdi + IMZA_SURE_MS) / 1000);
  return `${url}?vs=${ablauf}.${imzaHesapla(dosyaAdi(url), ablauf)}`;
}

/** Signatur für Dateiname prüfen (Ablauf in Sekunden, nicht abgelaufen, HMAC gleich). */
function imzaGecerli(dosya, vs, simdi = Date.now()) {
  const m = /^(\d{9,11})\.([A-Za-z0-9_-]{32})$/.exec(String(vs || ''));
  if (!m || Number(m[1]) * 1000 < simdi) return false;
  const soll = Buffer.from(imzaHesapla(dosya, Number(m[1])));
  const ist = Buffer.from(m[2]);
  return soll.length === ist.length && crypto.timingSafeEqual(soll, ist);
}

/** Middleware für app.use('/uploads/ilanlar', …) vor express.static: Video-/Posterdateien nur bei aktivem Süper
 *  (oder Schalter aus, oder gültige Signatur). Unbekanntes İlan → 404. Andere Dateien (Fotos) unverändert. */
function dosyaKoruma({ db = { query } } = {}) {
  return async (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    const m = DOSYA_RE.exec(req.path);
    if (!m) return next();
    const dosya = m[0].slice(1);
    try {
      // Kein Caching am CDN-Rand für Videodateien (Sichtbarkeit kann sich jederzeit ändern)
      res.set('X-Kb-Video-Koruma', '1');
      const yalniz = await yalnizSuperFrisch();
      if (yalniz && !imzaGecerli(dosya, req.query.vs)) {
        const { rows } = await db.query(`SELECT i.boost_type, i.boost_bitis FROM ilanlar i WHERE i.uuid::text = $1`, [m[1].toLowerCase()]);
        if (!rows[0] || !superAktif(rows[0])) return res.status(404).json({ hata: 'Bulunamadı' });
      }
      // express.static setzt Cache-Control selbst → nach dem Static überschreiben geht nicht; deshalb setHeaders-Ersatz:
      const setHeader = res.setHeader.bind(res);
      res.setHeader = (k, v) => setHeader(k, String(k).toLowerCase() === 'cache-control' ? 'private, max-age=600' : v);
      res.setHeader('Cache-Control', 'private, max-age=600');
      return next();
    } catch (e) {
      console.error('[videoSuper] dosyaKoruma', e.message);
      return res.status(503).json({ hata: 'Geçici olarak kullanılamıyor' });
    }
  };
}

/** Darf an dieses İlan (Zeile aus ilanlar) gerade ein Video hochgeladen werden? */
async function yuklemeIzni(ilan) {
  if (!(await yalnizSuperFrisch())) return true;
  return superAktif({ boost_type: ilan && ilan.boost_type, boost_bitis: ilan && ilan.boost_bitis });
}
const YUKLEME_RED = {
  hata: 'Video yalnız Süper İlanlarda yayınlanabilir. Önce ilanınızı Süper yapın, ardından videoyu ekleyin.',
  kod: 'video_super_gerekli',
};

// ── Tagesjob ────────────────────────────────────────────────────────────────
/** video_gizli_at pflegen: bei aktivem Süper leeren, sonst (erstmals) setzen. nurIds = nur diese İlanlar (Tests). */
async function gizliZeitPflegen({ nurIds = null, db = { query } } = {}) {
  const ek = nurIds ? ' AND id = ANY($1::int[])' : '';
  const p = nurIds ? [nurIds.map(Number)] : [];
  const a = await db.query(`UPDATE ilanlar i SET video_gizli_at=NULL WHERE i.video_gizli_at IS NOT NULL AND ${superSql('i')}${ek}`, p);
  // Start der Frist: Ende des letzten Süper (falls es in der Vergangenheit liegt), sonst jetzt
  const b = await db.query(`UPDATE ilanlar i SET video_gizli_at = LEAST(now(), COALESCE(CASE WHEN i.boost_type='super' THEN i.boost_bitis END, now()))
     WHERE i.video_gizli_at IS NULL AND (i.video_url IS NOT NULL OR COALESCE(i.has_video,false)) AND NOT ${superSql('i')}${ek}`, p);
  return { temizlenen: a.rowCount, isaretlenen: b.rowCount };
}

/** Videos löschen, die seit über `gun` Tagen ohne Süper sind. Protokoll in video_silme_log. */
async function eskiVideolariSil({ gun = VIDEO_SURE_GUN, nurIds = null, db = { query }, meili = true } = {}) {
  const ek = nurIds ? ' AND i.id = ANY($2::int[])' : '';
  const p = nurIds ? [Number(gun), nurIds.map(Number)] : [Number(gun)];
  const { rows } = await db.query(`SELECT i.id, i.uuid, i.user_id, i.video_url, i.video_poster_url, i.video_gizli_at FROM ilanlar i
     WHERE i.video_gizli_at IS NOT NULL AND i.video_gizli_at < now() - make_interval(days => $1)
       AND (i.video_url IS NOT NULL OR COALESCE(i.has_video,false)) AND NOT ${superSql('i')}${ek}
     ORDER BY i.id LIMIT 500`, p);
  const sonuc = { silinen: 0, dosya: 0 };
  for (const r of rows) {
    // Erneut mit Bedingung: zwischenzeitlich gekauftes Süper rettet das Video
    const u = await db.query(`UPDATE ilanlar i SET video_url=NULL, video_poster_url=NULL, has_video=false, video_durum=NULL,
        video_hata=NULL, video_is_id=NULL, video_gizli_at=NULL
      WHERE i.id=$1 AND i.video_gizli_at IS NOT NULL AND NOT ${superSql('i')} RETURNING i.id`, [r.id]);
    if (!u.rowCount) continue;
    const uuid = String(r.uuid);
    // Nur Dateien dieses İlan (Name beginnt mit seiner uuid), sonst nichts anfassen
    const keys = [r.video_url, r.video_poster_url].filter((x) => typeof x === 'string' && path.basename(x.split('?')[0]).startsWith(`${uuid}_`))
      .map((x) => `ilanlar/${path.basename(x.split('?')[0])}`);
    let n = 0;
    try { n = await require('./medyaDepo').sil(keys); } catch (e) { console.error('[video_super] Dateien:', e.message); }
    sonuc.dosya += n;
    await db.query(`INSERT INTO video_silme_log(ilan_id, user_id, video_url, poster_url, gizli_at, sebep)
       VALUES($1,$2,$3,$4,$5,'super_yok_90_gun')`, [r.id, r.user_id, r.video_url, r.video_poster_url, r.video_gizli_at]);
    sonuc.silinen++;
    if (meili) { try { await require('./meiliSync').syncListing(uuid); } catch { /* nie stören */ } }
  }
  return sonuc;
}

/** Ein Lauf des Tagesjobs (lib/cron.js). Schalter aus → nichts tun. */
async function gunlukLauf() {
  if (!(await yalnizSuperFrisch())) return { atlandi: 'kapali' };
  const z = await gizliZeitPflegen();
  const s = await eskiVideolariSil();
  return { ...z, ...s };
}

module.exports = { VIDEO_SURE_GUN, yalnizSuper, yalnizSuperFrisch, superAktif, videoSql, ausblenden, eigentuemerFelder,
  yuklemeIzni, YUKLEME_RED, gizliZeitPflegen, eskiVideolariSil, gunlukLauf, imzala, imzaGecerli, dosyaKoruma };
