#!/usr/bin/env node
// ════════════════════════════════════════════════════════════════════════════
//  CSCA-Import für die Kimlik-Kontrolle (App, Sitzung 17).
//  Liest eine lokal vorliegende ICAO/BSI-Masterliste (.ml = CMS SignedData mit CscaMasterList),
//  prüft die Masterlisten-Signatur (soweit möglich: CMS-Signatur des Master List Signers und
//  dessen Kette zu einem CSCA desselben Landes aus der Liste) und schreibt die Zertifikate des
//  gewünschten Landes (Standard TR) als DER nach api/data/csca/.
//  Optional: Sperrlisten (--crl) gegen die importierten CSCA prüfen und nach csca/crl/ kopieren.
//
//  Lädt NICHTS herunter. Aufruf (auf dem Server):
//    node ops/csca/masterlist-import.js /pfad/liste.ml [--crl a.crl --crl b.crl] [--ziel DIR] [--land TR] [--probe]
//  --probe: nur anzeigen, nichts schreiben. Danach `pm2 reload kapbeni-api`, damit die API neu lädt.
// ════════════════════════════════════════════════════════════════════════════
const fs = require('fs');
const path = require('path');
const A = require('../../api/src/lib/kimlikCip/asn1');
const P = require('../../api/src/lib/kimlikCip/pki');

function argumente(argv) {
  const o = { ml: null, crl: [], ziel: P.CSCA_DIZIN, land: 'TR', probe: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--crl') o.crl.push(argv[++i]);
    else if (a === '--ziel') o.ziel = argv[++i];
    else if (a === '--land') o.land = String(argv[++i]).toUpperCase();
    else if (a === '--probe') o.probe = true;
    else if (!o.ml) o.ml = a;
    else throw new Error(`Unbekanntes Argument: ${a}`);
  }
  if (!o.ml) throw new Error('Pfad zur Masterliste fehlt');
  return o;
}

const fmt = (d) => d.toISOString().slice(0, 10);
const subj = (z) => z.subject.teile.map((t) => t.replace(/^2\.5\.4\.6=/, 'C=').replace(/^2\.5\.4\.3=/, 'CN=')
  .replace(/^2\.5\.4\.10=/, 'O=').replace(/^2\.5\.4\.11=/, 'OU=').replace(/^2\.5\.4\.5=/, 'SERIALNUMBER=')).join(', ');

function main() {
  const o = argumente(process.argv.slice(2));
  const sd = P.signedDataLies(fs.readFileSync(o.ml));
  if (sd.eContentType !== P.OID.cscaMasterList) throw new Error('Keine CscaMasterList (eContentType ' + sd.eContentType + ')');
  const ml = A.liesGanz(sd.eContent).kinder();
  const alle = [];
  for (const c of ml[1].kinder()) {
    try { alle.push(P.zertifikatLies(c.raw)); } catch (e) { console.warn('  Zertifikat nicht lesbar:', e.message); }
  }
  console.log(`Masterliste: ${alle.length} Zertifikate`);

  // Signatur der Masterliste
  const sig = P.signedDataPruefen(sd);
  if (!sig.ok) {
    console.error(`Masterlisten-Signatur UNGÜLTIG: ${sig.grund}`);
    process.exitCode = 2;
    return;
  }
  const signer = sig.dsc;
  const signerLand = signer.issuer.land;
  const kette = alle.find((c) => c.subject.land === signerLand && P.signiertVon(signer, c));
  console.log(`CMS-Signatur gültig · Signer: ${subj(signer)} (gültig ${fmt(signer.notBefore)} – ${fmt(signer.notAfter)})`);
  if (kette) console.log(`Signer-Kette: von CSCA ${subj(kette)} (aus der Liste) signiert`);
  else console.warn('WARNUNG: Signer-Zertifikat ließ sich keinem CSCA seines Landes aus der Liste zuordnen');
  const jetzt = new Date();
  if (jetzt > signer.notAfter) console.warn('WARNUNG: Signer-Zertifikat abgelaufen (Masterliste veraltet?)');

  const land = alle.filter((z) => z.subject.land === o.land);
  console.log(`\n${o.land}-Zertifikate: ${land.length}`);
  for (const z of land) {
    const selbst = P.signiertVon(z, z);
    console.log(`  ${z.fingerprint.slice(0, 16)}  ${subj(z)}  ${fmt(z.notBefore)} – ${fmt(z.notAfter)}  ${selbst ? 'selbstsigniert' : 'Link-Zertifikat'}${z.ski ? '  SKI ' + z.ski.slice(0, 12) : ''}`);
  }

  // Sperrlisten gegen die importierten CSCA abgleichen
  const crlOk = [];
  for (const f of o.crl) {
    const buf = fs.readFileSync(f);
    for (const d of P.pemOderDer(buf, 'X509 CRL')) {
      const c = P.crlLies(d);
      const aussteller = land.filter((z) => P.nameSchluessel(z.subject) === P.nameSchluessel(c.issuer)
        && P.signaturPruefen(c.sigAlg, c.tbs, c.signatur, P.oeffentlicherSchluessel(z.spki)));
      const naechste = c.nextUpdate ? fmt(c.nextUpdate) : '—';
      if (aussteller.length) {
        console.log(`  CRL ${path.basename(f)}: signiert von ${aussteller.map((z) => z.fingerprint.slice(0, 16)).join(', ')} · ${c.gesperrt.size} gesperrt · nextUpdate ${naechste}`);
        crlOk.push([f, buf]);
      } else {
        console.warn(`  CRL ${path.basename(f)}: KEIN passender ${o.land}-CSCA (Aussteller ${c.issuer.teile.join(', ')}) – nicht übernommen`);
      }
    }
  }

  if (o.probe) { console.log('\n--probe: nichts geschrieben'); return; }
  fs.mkdirSync(o.ziel, { recursive: true });
  let neu = 0;
  for (const z of land) {
    const ziel = path.join(o.ziel, `${o.land}_${z.fingerprint.slice(0, 16)}.der`);
    if (!fs.existsSync(ziel)) { fs.writeFileSync(ziel, z.der, { mode: 0o644 }); neu++; }
  }
  if (crlOk.length) {
    fs.mkdirSync(path.join(o.ziel, 'crl'), { recursive: true });
    for (const [f, buf] of crlOk) fs.writeFileSync(path.join(o.ziel, 'crl', path.basename(f)), buf, { mode: 0o644 });
  }
  console.log(`\nGeschrieben: ${neu} neue Zertifikat(e), ${crlOk.length} CRL(s) nach ${o.ziel}`);
  const d = P.cscaYukle(o.ziel, { land: o.land });
  console.log(`Kontrolle Loader: ${d.zertifikate.length} Zertifikat(e), ${d.crls.length} CRL(s)${d.hatalar.length ? ', Fehler: ' + d.hatalar.join(' | ') : ''}`);
  console.log('Jetzt `pm2 reload kapbeni-api`, damit die API den Speicher neu lädt.');
}

try { main(); } catch (e) { console.error('Fehler:', e.message); process.exitCode = 1; }
