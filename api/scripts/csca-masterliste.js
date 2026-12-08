#!/usr/bin/env node
// ════════════════════════════════════════════════════════════════════════════
//  CSCA-Masterliste des BSI (German Master List) laden, prüfen und für die Kimlik-Kontrolle
//  bereitstellen (Sitzung 26, NFC für alle eMRTD nach ICAO 9303).
//
//  Aufruf (auf dem Server, als root):
//    node api/scripts/csca-masterliste.js --indir            # von bsi.bund.de laden, prüfen, Bericht (Trockenlauf)
//    node api/scripts/csca-masterliste.js --indir --uygula   # dazu aktivieren + API/Admin neu laden lassen
//    node api/scripts/csca-masterliste.js --dosya <x.zip|x.ml> [--uygula]
//
//  Quelle nur die offizielle BSI-Seite. Die .ml-Datei ist eine signierte CMS-Datei (kein Programm);
//  sie wird nur gelesen. Ablage: /var/lib/kapbeni/csca-ml/indir/<JJJJMMTT>/ (Rohdateien),
//  aktiv: /var/lib/kapbeni/csca-ml/aktiv/ (je CSCA eine DER-Datei <Land>_<fp16>.der + masterliste.json).
//  Geprüft wird: CMS-Signatur → Master-List-Signer → deutsche CSCA, deren SHA-256-Fingerprint auf
//  bsi.bund.de veröffentlicht ist (PINS unten bzw. --pin). Ohne gültige Prüfung wird nichts aktiviert.
//  Nach --uygula: `pm2 reload kapbeni-api kapbeni-admin` einzeln (lädt den CSCA-Speicher neu).
// ════════════════════════════════════════════════════════════════════════════
const fs = require('fs');
const path = require('path');
const https = require('https');
const zlib = require('zlib');
const crypto = require('crypto');
const P = require('../src/lib/kimlikCip/pki');
const U = require('../src/lib/kimlikCip/ulkeler');

const BSI_URL = 'https://www.bsi.bund.de/SharedDocs/Downloads/DE/BSI/ElekAusweise/CSCA/GermanMasterList.zip?__blob=publicationFile';
// SHA-256 der deutschen CSCA, veröffentlicht auf bsi.bund.de (CSCA › Root Certificate Germany, Stand 08.12.2026):
// Zertifikat 10/2024 selbst signiert und Link-Zertifikat 10/2024. Bei einem CSCA-Wechsel hier ergänzen.
const PINS = [
  '2084aed7a991b3158e63ad750d3dc38bc6c9dcf5958f28d1162f49884e91ada8',
  '5f28cb692fb346ba2d23674c8778f2810c24a35869e5b517de3abd67d5db20bd',
];
const BASIS = process.env.KIMLIK_ML_BASIS || '/var/lib/kapbeni/csca-ml';
const AKTIV = process.env.KIMLIK_ML_DIZIN || path.join(BASIS, 'aktiv');

const arg = process.argv.slice(2);
const hat = (n) => arg.includes(n);
const wert = (n) => { const i = arg.indexOf(n); return i >= 0 ? arg[i + 1] : null; };

function laden(url, ziel, tiefe = 0) {
  return new Promise((ok, fehler) => {
    if (tiefe > 5) return fehler(new Error('zu viele Weiterleitungen'));
    const u = new URL(url);
    if (u.protocol !== 'https:' || !/(^|\.)bsi\.bund\.de$/.test(u.hostname)) return fehler(new Error(`nur bsi.bund.de erlaubt: ${u.hostname}`));
    https.get(u, { headers: { 'User-Agent': 'KapBeni-CSCA/1.0' }, timeout: 60000 }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
        res.resume();
        return laden(new URL(res.headers.location, u).toString(), ziel, tiefe + 1).then(ok, fehler);
      }
      if (res.statusCode !== 200) { res.resume(); return fehler(new Error(`HTTP ${res.statusCode}`)); }
      const teile = []; let n = 0;
      res.on('data', (c) => { n += c.length; if (n > 20 * 1024 * 1024) { res.destroy(); fehler(new Error('Datei zu groß')); } else teile.push(c); });
      res.on('end', () => { const b = Buffer.concat(teile); fs.writeFileSync(ziel, b); ok(b); });
    }).on('error', fehler).on('timeout', function () { this.destroy(new Error('Zeitüberschreitung')); });
  });
}

/** Einfache ZIP-Lesung (zentrales Verzeichnis, deflate/stored) – nur *.ml-Einträge, ohne Pfade. */
function zipMl(buf) {
  let e = buf.length - 22;
  while (e >= 0 && buf.readUInt32LE(e) !== 0x06054b50) e--;
  if (e < 0) throw new Error('ZIP: Ende nicht gefunden');
  const anzahl = buf.readUInt16LE(e + 10);
  let p = buf.readUInt32LE(e + 16);
  const out = [];
  for (let i = 0; i < anzahl; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('ZIP: Verzeichnis kaputt');
    const meth = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20), usize = buf.readUInt32LE(p + 24);
    const nl = buf.readUInt16LE(p + 28), xl = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32);
    const lho = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nl).toString('utf8');
    p += 46 + nl + xl + cl;
    if (!/\.ml$/i.test(name) || usize > 20 * 1024 * 1024) continue;
    const lnl = buf.readUInt16LE(lho + 26), lxl = buf.readUInt16LE(lho + 28);
    const daten = buf.subarray(lho + 30 + lnl + lxl, lho + 30 + lnl + lxl + csize);
    const roh = meth === 0 ? Buffer.from(daten) : meth === 8 ? zlib.inflateRawSync(daten) : null;
    if (!roh) throw new Error(`ZIP: Verfahren ${meth} nicht unterstützt`);
    out.push({ name: path.basename(name), daten: roh });
  }
  return out;
}

(async () => {
  const heute = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  let roh, quelle, rohName;
  if (hat('--indir')) {
    const dir = path.join(BASIS, 'indir', heute);
    fs.mkdirSync(dir, { recursive: true });
    rohName = path.join(dir, 'GermanMasterList.zip');
    roh = await laden(BSI_URL, rohName);
    quelle = BSI_URL;
  } else if (wert('--dosya')) {
    rohName = path.resolve(wert('--dosya'));
    roh = fs.readFileSync(rohName);
    quelle = `datei:${rohName}`;
  } else {
    console.error('Aufruf: --indir | --dosya <zip|ml> [--uygula] [--pin <sha256>]');
    process.exit(2);
  }
  let ml, mlName;
  if (roh[0] === 0x50 && roh[1] === 0x4b) {
    const e = zipMl(roh);
    if (e.length !== 1) throw new Error(`ZIP enthält ${e.length} .ml-Dateien (erwartet 1)`);
    ml = e[0].daten; mlName = e[0].name;
    fs.writeFileSync(path.join(path.dirname(rohName), mlName), ml);
  } else { ml = roh; mlName = path.basename(rohName); }

  const pinler = [...PINS, ...(wert('--pin') ? [wert('--pin')] : [])];
  const r = P.masterlisteLies(ml, { pinler, herausgeber: 'DE' });
  const ulkeler = Object.entries(r.ulkeler).sort(([a], [b]) => a.localeCompare(b));
  const bericht = {
    kaynak: quelle,
    indirme: new Date().toISOString(),
    dosya: mlName,
    dosya_sha256: crypto.createHash('sha256').update(roh).digest('hex'),
    ml_sha256: crypto.createHash('sha256').update(ml).digest('hex'),
    imza_gecerli: r.ok,
    imza_neden: r.grund || null,
    imzaci: r.imzaci ? { konu: r.imzaci.subject.teile.join(', '), seri: r.imzaci.serial.toString('hex'), gecerlilik: [r.imzaci.notBefore, r.imzaci.notAfter] } : null,
    imzaci_csca_sha256: r.imzaciCsca ? r.imzaciCsca.fingerprint : null,
    sertifika_adedi: r.zertifikate.length,
    ulke_adedi: ulkeler.length,
    ulkeler: ulkeler.map(([l, n]) => ({ kod: l, ad: U.ulkeAdi(l), adet: n })),
    hatalar: r.hatalar,
  };
  console.log(JSON.stringify({ ...bericht, ulkeler: ulkeler.map(([l, n]) => `${l}:${n}`).join(' ') }, null, 2));
  if (!r.ok) { console.error('NICHT aktiviert: Prüfung fehlgeschlagen.'); process.exit(1); }
  if (!hat('--uygula')) { console.log('Trockenlauf – zum Aktivieren --uygula anhängen.'); return; }

  // Aktivieren: neuen Ordner vollständig schreiben, dann tauschen (alter Stand bleibt als aktiv.alt)
  const neu = `${AKTIV}.neu`, alt = `${AKTIV}.alt`;
  fs.rmSync(neu, { recursive: true, force: true });
  fs.mkdirSync(neu, { recursive: true });
  for (const z of r.zertifikate) {
    const land = (z.subject.land || 'XX').replace(/[^A-Z]/g, '') || 'XX';
    fs.writeFileSync(path.join(neu, `${land}_${z.fingerprint.slice(0, 16)}.der`), z.der);
  }
  fs.writeFileSync(path.join(neu, 'masterliste.json'), JSON.stringify(bericht, null, 2));
  fs.rmSync(alt, { recursive: true, force: true });
  if (fs.existsSync(AKTIV)) fs.renameSync(AKTIV, alt);
  fs.renameSync(neu, AKTIV);
  console.log(`Aktiviert: ${AKTIV} (${r.zertifikate.length} CSCA, ${ulkeler.length} Länder). Jetzt kapbeni-api und kapbeni-admin neu laden.`);
})().catch((e) => { console.error('Fehler:', e.message); process.exit(1); });
