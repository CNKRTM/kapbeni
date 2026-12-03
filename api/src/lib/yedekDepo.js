// ════════════════════════════════════════════════════════════════════════════
//  Sicherungsziel Cloudflare R2 (Bucket kapbeni-yedek, Anbieter r2_yedek) — Y2.
//
//  - Getrennt vom Medien-Bucket (kapbeni-medya) und mit eigenem Token.
//  - Dateien werden gestreamt (nie ganz im Speicher): erst sha256 der Datei,
//    dann PUT mit genau diesem x-amz-content-sha256 (R2 prüft den Inhalt).
//  - „Doğrulandı“ heißt nur: die Datei wurde aus R2 zurückgelesen und ihr
//    sha256 ist gleich. Ein 200 auf PUT allein reicht nicht.
//  - Einzel-PUT bis 4,5 GB (R2-Grenze 5 GB). Größeres wird abgelehnt statt
//    halb hochgeladen (Kap Beni: DB 15 MB, Uploads 13 MB).
// ════════════════════════════════════════════════════════════════════════════
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');
const { imzala, kanonikSorgu, sha } = require('./s3Imza');

const BOS_HASH = sha('');
const MAX_BYTE = 4.5 * 1024 ** 3;

/** Konfiguration aus Admin → Entegrasyonlar → „R2 Yedek“ (nur live + vollständig). */
async function ayar() {
  // Nur für Tests (Fake-S3 auf Testport). Nie in /etc/kapbeni.env setzen.
  if (process.env.YEDEK_R2_TEST) { try { return JSON.parse(process.env.YEDEK_R2_TEST); } catch { return null; } }
  try {
    const a = await require('./entegrasyon').ayar('r2_yedek');
    const d = a.degerler;
    if (a.mod !== 'live' || !d.accountId || !d.accessKeyId || !d.secretAccessKey || !d.bucket) return null;
    return d;
  } catch { return null; }
}

/** Key prüfen: relativ, keine .., nur erlaubte Zeichen. */
function keyGuvenli(key) {
  const k = path.posix.normalize(String(key || '')).replace(/^\/+/, '');
  if (!k || k.startsWith('..') || k.includes('/../') || !/^[A-Za-z0-9._\-/]+$/.test(k)) throw new Error('Geçersiz anahtar: ' + key);
  return k;
}

function adres(cfg, key, sorgu = {}) {
  const taban = (cfg.endpoint || `https://${cfg.accountId}.r2.cloudflarestorage.com`).replace(/\/$/, '');
  const u = new URL(taban);
  const yol = `/${encodeURIComponent(cfg.bucket)}` + (key ? '/' + key.split('/').map(encodeURIComponent).join('/') : '');
  const q = kanonikSorgu(sorgu);
  return { url: taban + yol + (q ? '?' + q : ''), host: u.host, yol, q };
}

async function istek(cfg, method, key, { govde, govdeHash = BOS_HASH, basliklar = {}, sorgu = {}, zaman = 20000 } = {}) {
  const a = adres(cfg, key, sorgu);
  const h = imzala({ method, host: a.host, yol: a.yol, sorgu: a.q, erisim: cfg.accessKeyId, gizli: cfg.secretAccessKey, basliklar, govdeHash });
  const opt = { method, headers: h, signal: AbortSignal.timeout(zaman) };
  if (govde !== undefined) { opt.body = govde; if (govde instanceof Readable || typeof govde?.getReader === 'function') opt.duplex = 'half'; }
  return fetch(a.url, opt);
}

function dosyaSha(yol) {
  return new Promise((ok, red) => {
    const h = crypto.createHash('sha256');
    fs.createReadStream(yol).on('error', red).on('data', (d) => h.update(d)).on('end', () => ok(h.digest('hex')));
  });
}
/** Größenabhängige Frist: 60 s + 1 s je 2 MB (Lehre: Fristen wachsen mit der Dateigröße). */
const frist = (bayt) => 60000 + Math.ceil(bayt / (2 * 1024 * 1024)) * 1000;

/** Datei hochladen. Liefert { key, boyut, sha256 }. */
async function yukle(cfg, yerel, key) {
  key = keyGuvenli(key);
  const st = fs.statSync(yerel);
  if (st.size > MAX_BYTE) throw new Error('Dosya R2 tek parça sınırını aşıyor');
  const h = await dosyaSha(yerel);
  const r = await istek(cfg, 'PUT', key, { govde: Readable.toWeb(fs.createReadStream(yerel)), govdeHash: h,
    basliklar: { 'content-length': st.size, 'content-type': 'application/octet-stream', 'x-amz-meta-sha256': h }, zaman: frist(st.size) });
  if (!r.ok) throw new Error(`R2 PUT ${r.status}`);
  return { key, boyut: st.size, sha256: h };
}

/** Rücklese: Objekt lesen und sha256 bilden (gestreamt). */
async function uzakSha(cfg, key, boyutTahmin = 0) {
  key = keyGuvenli(key);
  const r = await istek(cfg, 'GET', key, { zaman: frist(boyutTahmin) });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`R2 GET ${r.status}`);
  const h = crypto.createHash('sha256'); let n = 0;
  for await (const parca of r.body) { h.update(parca); n += parca.length; }
  return { sha256: h.digest('hex'), boyut: n };
}

/** Hochladen + zurücklesen. dogrulandi nur bei gleichem sha256 und gleicher Größe. */
async function yukleVeDogrula(cfg, yerel, key) {
  const y = await yukle(cfg, yerel, key);
  const u = await uzakSha(cfg, y.key, y.boyut);
  const dogrulandi = !!u && u.sha256 === y.sha256 && u.boyut === y.boyut;
  return { ...y, sha256_uzak: u ? u.sha256 : null, dogrulandi };
}

async function indir(cfg, key, hedefDosya) {
  key = keyGuvenli(key);
  const r = await istek(cfg, 'GET', key, { zaman: 3600000 });
  if (!r.ok) throw new Error(`R2 GET ${r.status}`);
  const tmp = hedefDosya + '.teil';
  await pipeline(Readable.fromWeb(r.body), fs.createWriteStream(tmp, { mode: 0o600 }));
  fs.renameSync(tmp, hedefDosya);
  return { boyut: fs.statSync(hedefDosya).size, sha256: await dosyaSha(hedefDosya) };
}

async function bilgi(cfg, key) {
  const r = await istek(cfg, 'HEAD', keyGuvenli(key));
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`R2 HEAD ${r.status}`);
  return { boyut: Number(r.headers.get('content-length') || 0), sha256: r.headers.get('x-amz-meta-sha256') || null };
}

/** ListObjectsV2 (alle Seiten). Liefert [{ key, boyut, mtime }]. */
async function listele(cfg, onek = '') {
  const liste = []; let devam = null;
  do {
    const sorgu = { 'list-type': '2', prefix: onek, 'max-keys': '1000' };
    if (devam) sorgu['continuation-token'] = devam;
    const r = await istek(cfg, 'GET', '', { sorgu });
    if (!r.ok) throw new Error(`R2 LIST ${r.status}`);
    const xml = await r.text();
    for (const m of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
      const g = (t) => (m[1].match(new RegExp(`<${t}>([\\s\\S]*?)</${t}>`)) || [])[1];
      liste.push({ key: (g('Key') || '').replace(/&amp;/g, '&'), boyut: Number(g('Size') || 0), mtime: g('LastModified') || null });
    }
    devam = /<IsTruncated>true<\/IsTruncated>/.test(xml) ? (xml.match(/<NextContinuationToken>([^<]+)</) || [])[1] : null;
  } while (devam);
  return liste;
}

async function sil(cfg, key) {
  const r = await istek(cfg, 'DELETE', keyGuvenli(key));
  if (!r.ok && r.status !== 404) throw new Error(`R2 DELETE ${r.status}`);
  return true;
}

/** Admin-Test („Bağlantıyı test et“): schreiben, zurücklesen (sha256), löschen. */
async function baglantiTesti(d) {
  const key = `_test/kapbeni-yedek-probe-${Date.now()}.txt`;
  const govde = Buffer.from('kapbeni yedek probe ' + new Date().toISOString());
  let r = await istek(d, 'PUT', key, { govde, govdeHash: sha(govde), basliklar: { 'content-type': 'text/plain' } });
  if (r.status === 403 || r.status === 401) throw new Error('Anahtar reddedildi (' + r.status + ')');
  if (r.status === 404) throw new Error('Bucket bulunamadı (' + d.bucket + ')');
  if (!r.ok) throw new Error('Yazma başarısız (' + r.status + ')');
  r = await istek(d, 'GET', key);
  const geri = r.ok ? Buffer.from(await r.arrayBuffer()) : null;
  if (!geri || sha(geri) !== sha(govde)) throw new Error('Geri okuma başarısız (sha256 eşleşmedi)');
  r = await istek(d, 'DELETE', key);
  if (!r.ok) throw new Error('Silme başarısız (' + r.status + ')');
  return `Yazma, sha256 geri okuma ve silme başarılı (bucket ${d.bucket})`;
}

module.exports = { ayar, yukle, uzakSha, yukleVeDogrula, indir, bilgi, listele, sil, baglantiTesti, dosyaSha, keyGuvenli, MAX_BYTE };
