// ════════════════════════════════════════════════════════════════════════════
//  S3-Signatur (AWS SigV4, path-style) ohne SDK — gemeinsam für den Medien-
//  speicher (medyaDepo.js, Bucket kapbeni-medya) und die Sicherung
//  (yedekDepo.js, Bucket kapbeni-yedek). Aus medyaDepo.js herausgezogen (Y2).
//  Gegen das offizielle AWS-Beispiel geprüft (Test zzzz_medya_r2).
// ════════════════════════════════════════════════════════════════════════════
const crypto = require('crypto');

const sha = (d) => crypto.createHash('sha256').update(d).digest('hex');
const hmac = (k, d) => crypto.createHmac('sha256', k).update(d).digest();

/** Kanonische Query (RFC 3986, nach Schlüssel sortiert) aus einem Objekt. */
function kanonikSorgu(obj = {}) {
  const enc = (s) => encodeURIComponent(String(s)).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
  return Object.keys(obj).sort().map((k) => `${enc(k)}=${enc(obj[k])}`).join('&');
}

/** SigV4-Kopfzeilen. sorgu = bereits kanonische Query ('' ohne). */
function imzala({ method, host, yol, region = 'auto', erisim, gizli, zaman = new Date(), basliklar = {}, govdeHash, sorgu = '' }) {
  const amzDate = zaman.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const gun = amzDate.slice(0, 8);
  const h = { host, 'x-amz-content-sha256': govdeHash, 'x-amz-date': amzDate };
  for (const [k, v] of Object.entries(basliklar)) h[k.toLowerCase()] = String(v).trim();
  const isimler = Object.keys(h).sort();
  const kanonik = [method, yol, sorgu, isimler.map((k) => `${k}:${h[k]}\n`).join(''), isimler.join(';'), govdeHash].join('\n');
  const kapsam = `${gun}/${region}/s3/aws4_request`;
  const imzalanacak = ['AWS4-HMAC-SHA256', amzDate, kapsam, sha(kanonik)].join('\n');
  const anahtarImza = hmac(hmac(hmac(hmac('AWS4' + gizli, gun), region), 's3'), 'aws4_request');
  const imza = crypto.createHmac('sha256', anahtarImza).update(imzalanacak).digest('hex');
  delete h.host;
  h.authorization = `AWS4-HMAC-SHA256 Credential=${erisim}/${kapsam}, SignedHeaders=${isimler.join(';')}, Signature=${imza}`;
  return h;
}

module.exports = { imzala, kanonikSorgu, sha };
