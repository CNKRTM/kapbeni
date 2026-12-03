// ════════════════════════════════════════════════════════════════════════════
//  Medienspeicher: lokale Platte + Cloudflare R2 (v1.64, 03.12.2026)
//
//  - Öffentliche Medien (ilanlar, avatars, slider, site) liegen weiter unter
//    /uploads/<ordner>/<datei>; die URL in der DB ändert sich nie. Ist R2 im
//    Admin („Cloudflare R2“, Mod live) eingerichtet, geht jede neue Datei
//    zusätzlich nach R2 (Key = <ordner>/<datei>), und /uploads liefert eine
//    Datei, die lokal fehlt, aus R2 aus (Fallback). Cloudflare cacht am Rand.
//  - Private Ordner (archiv, belgeler, kyc_temp, tmp) gehen NIE nach R2.
//  - Löschen löscht lokal UND in R2. Scheitert R2, bleibt der Key in
//    medya_r2 als 'silinecek' stehen und esitle() versucht es erneut.
//  - esitle() (Cron) lädt fehlende Dateien nach (auch den Altbestand) und
//    wiederholt offene Löschungen.
//  - S3-Signatur (SigV4) selbst gebaut, ohne SDK.
// ════════════════════════════════════════════════════════════════════════════
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const UPLOAD = () => process.env.UPLOAD_DIR || '/var/www/kapbeni/uploads';
const OEFFENTLICH = ['ilanlar', 'avatars', 'slider', 'site'];
const TIPLER = { '.webp': 'image/webp', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif',
  '.svg': 'image/svg+xml', '.mp4': 'video/mp4', '.webm': 'video/webm' };
// Browser 1 Jahr (Dateinamen sind eindeutig), Cloudflare-Rand 1 Tag: eine gelöschte Datei
// verschwindet so spätestens nach 24 h auch aus dem Cache (KVKK), ohne Purge-Token.
const CACHE = 'public, max-age=31536000, s-maxage=86400, immutable';

const sha = (d) => crypto.createHash('sha256').update(d).digest('hex');
const hmac = (k, d) => crypto.createHmac('sha256', k).update(d).digest();

/** '/uploads/ilanlar/x.webp?v=1' | 'ilanlar/x.webp' → 'ilanlar/x.webp' oder null (privat/fremd). */
function anahtar(urlOderKey) {
  if (!urlOderKey || typeof urlOderKey !== 'string') return null;
  let k = urlOderKey.split('?')[0].replace(/^https?:\/\/[^/]+/, '').replace(/^\/?uploads\//, '').replace(/^\/+/, '');
  k = path.posix.normalize(k);
  if (k.startsWith('..') || k.includes('/../')) return null;
  const teile = k.split('/');
  if (teile.length < 2 || !OEFFENTLICH.includes(teile[0]) || !teile[teile.length - 1]) return null;
  return k;
}
const yerelYol = (key) => path.join(UPLOAD(), key);

// ── Konfiguration aus dem Admin (entegrasyon 'r2') ──────────────────────────
async function ayar() {
  // Nur für den E2E-Test (eigener API-Prozess auf Testport, Fake-S3): nie in /etc/kapbeni.env setzen.
  if (process.env.MEDYA_R2_TEST) { try { return JSON.parse(process.env.MEDYA_R2_TEST); } catch { return null; } }
  try {
    const a = await require('./entegrasyon').ayar('r2');
    const d = a.degerler;
    if (a.mod !== 'live' || !d.accountId || !d.accessKeyId || !d.secretAccessKey || !d.bucket) return null;
    return d;
  } catch { return null; }
}

/** SigV4-Kopfzeilen (S3, path-style). Exportiert für den Test gegen das AWS-Beispiel. */
function imzala({ method, host, yol, region = 'auto', erisim, gizli, zaman = new Date(), basliklar = {}, govdeHash }) {
  const amzDate = zaman.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const gun = amzDate.slice(0, 8);
  const h = { host, 'x-amz-content-sha256': govdeHash, 'x-amz-date': amzDate };
  for (const [k, v] of Object.entries(basliklar)) h[k.toLowerCase()] = String(v).trim();
  const isimler = Object.keys(h).sort();
  const kanonik = [method, yol, '', isimler.map((k) => `${k}:${h[k]}\n`).join(''), isimler.join(';'), govdeHash].join('\n');
  const kapsam = `${gun}/${region}/s3/aws4_request`;
  const imzalanacak = ['AWS4-HMAC-SHA256', amzDate, kapsam, sha(kanonik)].join('\n');
  const anahtarImza = hmac(hmac(hmac(hmac('AWS4' + gizli, gun), region), 's3'), 'aws4_request');
  const imza = crypto.createHmac('sha256', anahtarImza).update(imzalanacak).digest('hex');
  delete h.host;
  h.authorization = `AWS4-HMAC-SHA256 Credential=${erisim}/${kapsam}, SignedHeaders=${isimler.join(';')}, Signature=${imza}`;
  return h;
}

async function r2Istek(cfg, method, key, { govde = null, basliklar = {} } = {}) {
  const taban = (cfg.endpoint || `https://${cfg.accountId}.r2.cloudflarestorage.com`).replace(/\/$/, '');
  const u = new URL(taban);
  const yol = `/${encodeURIComponent(cfg.bucket)}/${key.split('/').map(encodeURIComponent).join('/')}`;
  const h = imzala({ method, host: u.host, yol, erisim: cfg.accessKeyId, gizli: cfg.secretAccessKey, basliklar,
    govdeHash: sha(govde || '') });
  return fetch(taban + yol, { method, headers: h, body: govde || undefined, signal: AbortSignal.timeout(20000) });
}

// ── Buchführung (welcher Key liegt in R2) ───────────────────────────────────
const db = () => require('../db/pool').pool;
async function merk(key, durum, boyut = null) {
  await db().query(`INSERT INTO medya_r2(key,durum,boyut,guncellendi) VALUES($1,$2,$3,NOW())
    ON CONFLICT(key) DO UPDATE SET durum=EXCLUDED.durum, boyut=COALESCE(EXCLUDED.boyut,medya_r2.boyut), guncellendi=NOW()`, [key, durum, boyut]);
}

/** Eine lokale Datei nach R2 hochladen. true = hochgeladen, false = R2 aus/Datei fehlt. */
async function yukle(urlOderKey, cfg = null) {
  const key = anahtar(urlOderKey); if (!key) return false;
  cfg = cfg || await ayar(); if (!cfg) return false;
  const p = yerelYol(key); if (!fs.existsSync(p)) return false;
  const govde = await fs.promises.readFile(p);
  const r = await r2Istek(cfg, 'PUT', key, { govde, basliklar: {
    'content-type': TIPLER[path.extname(key).toLowerCase()] || 'application/octet-stream', 'cache-control': CACHE } });
  if (!r.ok) throw new Error(`R2 PUT ${r.status}`);
  await merk(key, 'yuklendi', govde.length);
  return true;
}

/** Nach dem Schreiben aufrufen: lädt im Hintergrund hoch, blockiert die Anfrage nie. */
function spiegle(...urls) {
  setImmediate(async () => {
    const cfg = await ayar(); if (!cfg) return;
    for (const u of urls.flat()) {
      try { await yukle(u, cfg); } catch (e) { console.error('[medya] R2-Upload', anahtar(u), e.message); }   // esitle() holt nach
    }
  });
}

/** Löschen: lokal (falls yerel=true) und in R2. Liefert die Zahl der entfernten Keys. */
async function sil(urls, { yerel = true } = {}) {
  const liste = [...new Set([urls].flat().map(anahtar).filter(Boolean))];
  if (!liste.length) return 0;
  const cfg = await ayar();
  let n = 0;
  for (const key of liste) {
    if (yerel) { try { await fs.promises.unlink(yerelYol(key)); n++; } catch { /* schon weg */ } }
    let inR2 = false;
    try { inR2 = (await db().query('SELECT 1 FROM medya_r2 WHERE key=$1', [key])).rows.length > 0; } catch { inR2 = !!cfg; }
    if (!inR2 && !cfg) continue;
    try {
      if (!cfg) throw new Error('R2 kapalı');
      const r = await r2Istek(cfg, 'DELETE', key);
      if (!r.ok && r.status !== 404) throw new Error(`R2 DELETE ${r.status}`);
      await db().query('DELETE FROM medya_r2 WHERE key=$1', [key]).catch(() => {});
      if (!yerel) n++;
    } catch (e) {
      console.error('[medya] R2-Löschen', key, e.message);
      await merk(key, 'silinecek').catch(() => {});
    }
  }
  return n;
}

/** Express-Middleware hinter express.static: lokal fehlende Datei aus R2 liefern. */
function r2Yedek() {
  return async (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    const key = anahtar(req.path); if (!key) return next();
    const cfg = await ayar(); if (!cfg) return next();
    try {
      const r = await r2Istek(cfg, 'GET', key);
      if (!r.ok) return next();
      res.set('Content-Type', r.headers.get('content-type') || TIPLER[path.extname(key).toLowerCase()] || 'application/octet-stream');
      res.set('Cache-Control', CACHE);
      res.set('X-Medya', 'r2');
      res.send(Buffer.from(await r.arrayBuffer()));
    } catch { next(); }
  };
}

/** Cron: offene Löschungen wiederholen, fehlende Uploads nachholen (begrenzt je Lauf). */
async function esitle({ limit = 500 } = {}) {
  const cfg = await ayar(); if (!cfg) return { aktif: false };
  const { rows: offen } = await db().query("SELECT key FROM medya_r2 WHERE durum='silinecek' LIMIT $1", [limit]);
  let silindi = 0, yuklendi = 0, hata = 0;
  for (const { key } of offen) {
    try { const r = await r2Istek(cfg, 'DELETE', key); if (r.ok || r.status === 404) { await db().query('DELETE FROM medya_r2 WHERE key=$1', [key]); silindi++; } else hata++; }
    catch { hata++; }
  }
  const { rows: bekannt } = await db().query('SELECT key FROM medya_r2');
  const var_ = new Set(bekannt.map((r) => r.key));
  outer: for (const ordner of OEFFENTLICH) {
    let dateien = [];
    try { dateien = fs.readdirSync(path.join(UPLOAD(), ordner), { withFileTypes: true }).filter((d) => d.isFile()).map((d) => d.name); } catch { continue; }
    for (const ad of dateien) {
      if (yuklendi >= limit) break outer;
      const key = `${ordner}/${ad}`;
      if (var_.has(key)) continue;
      try { if (await yukle(key, cfg)) yuklendi++; } catch { hata++; }
    }
  }
  return { aktif: true, silindi, yuklendi, hata };
}

/** Admin-Test: schreiben, lesen, löschen. */
async function baglantiTesti(d) {
  const key = `site/_kapbeni_test_${Date.now()}.txt`;
  const icerik = 'kapbeni r2 test ' + new Date().toISOString();
  let r = await r2Istek(d, 'PUT', key, { govde: Buffer.from(icerik), basliklar: { 'content-type': 'text/plain' } });
  if (r.status === 403 || r.status === 401) throw new Error('Anahtar reddedildi (' + r.status + ')');
  if (r.status === 404) throw new Error('Bucket bulunamadı (' + d.bucket + ')');
  if (!r.ok) throw new Error('Yazma başarısız (' + r.status + ')');
  r = await r2Istek(d, 'GET', key);
  if (!r.ok || (await r.text()) !== icerik) throw new Error('Okuma başarısız (' + r.status + ')');
  r = await r2Istek(d, 'DELETE', key);
  if (!r.ok) throw new Error('Silme başarısız (' + r.status + ')');
  return `Yazma, okuma ve silme başarılı (bucket ${d.bucket})`;
}

module.exports = { anahtar, ayar, imzala, yukle, spiegle, sil, r2Yedek, esitle, baglantiTesti, CACHE, OEFFENTLICH };
