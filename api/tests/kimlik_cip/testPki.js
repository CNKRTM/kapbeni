// ════════════════════════════════════════════════════════════════════════════
//  Test-PKI für die Kimlik-Kontrolle: erzeugt zur Laufzeit (nur im Speicher bzw. in einem
//  Temp-Ordner) CSCA → DSC → SOD über ein Test-DG1, dazu DG14/DG15 und AA-Signaturen.
//  Alles Musterdaten: Test-TCKN aus testTc(), Name „TESTOGLU AYSE“. Nie ins produktive
//  csca-Verzeichnis schreiben.
// ════════════════════════════════════════════════════════════════════════════
const crypto = require('crypto');
const A = require('../../src/lib/kimlikCip/asn1');

const O = {
  sha1: '1.3.14.3.2.26', sha256: '2.16.840.1.101.3.4.2.1',
  rsaSha256: '1.2.840.113549.1.1.11', rsaPss: '1.2.840.113549.1.1.10', mgf1: '1.2.840.113549.1.1.8',
  ecdsaSha256: '1.2.840.10045.4.3.2', lds: '2.23.136.1.1.1', signedData: '1.2.840.113549.1.7.2',
  contentType: '1.2.840.113549.1.9.3', messageDigest: '1.2.840.113549.1.9.4', aaInfo: '2.23.136.1.1.5',
  caInfo: '0.4.0.127.0.7.2.2.3.2.4',
};

const name = (cn, land = 'TR') => A.seq(A.set(A.seq(A.oid('2.5.4.6'), A.druckbar(land))), A.set(A.seq(A.oid('2.5.4.3'), A.utf8(cn))));
const spkiDer = (pub) => pub.export({ format: 'der', type: 'spki' });
const skiVon = (pub) => crypto.createHash('sha1').update(spkiDer(pub)).digest();

/** Signaturverfahren je Schlüsselart: rsa (PKCS#1 v1.5), pss (RSASSA-PSS SHA-256), ec (ECDSA SHA-256) */
function algDer(art) {
  if (art === 'pss') {
    return A.seq(A.oid(O.rsaPss), A.seq(
      A.ctx(0, A.seq(A.oid(O.sha256), A.nul())),
      A.ctx(1, A.seq(A.oid(O.mgf1), A.seq(A.oid(O.sha256), A.nul()))),
      A.ctx(2, A.int(32))));
  }
  if (art === 'ec') return A.seq(A.oid(O.ecdsaSha256));
  return A.seq(A.oid(O.rsaSha256), A.nul());
}
function imzala(art, priv, daten) {
  if (art === 'pss') return crypto.sign('sha256', daten, { key: priv, padding: crypto.constants.RSA_PKCS1_PSS_PADDING, saltLength: 32 });
  return crypto.sign('sha256', daten, priv);
}

let seri = 1000;
/** X.509 v3 erzeugen. */
function zertifikat({ cn, land = 'TR', ausstellerName, ausstellerPriv, ausstellerPub, art, pub, ca = false, nb, na }) {
  const subject = name(cn, land);
  const issuer = ausstellerName || subject;
  const exts = [
    A.seq(A.oid('2.5.29.14'), A.oktet(A.oktet(skiVon(pub)))),
    A.seq(A.oid('2.5.29.35'), A.oktet(A.seq(A.tlv(0x80, skiVon(ausstellerPub || pub))))),
  ];
  if (ca) exts.push(A.seq(A.oid('2.5.29.19'), A.tlv(0x01, Buffer.from([0xff])), A.oktet(A.seq(A.tlv(0x01, Buffer.from([0xff]))))));
  const tbs = A.seq(A.ctx(0, A.int(2)), A.int(seri++), algDer(art), issuer, A.seq(A.utcZeit(nb), A.utcZeit(na)), subject, spkiDer(pub), A.ctx(3, A.seq(...exts)));
  const sig = imzala(art, ausstellerPriv, tbs);
  return { der: A.seq(tbs, algDer(art), A.bit(sig)), subject, serial: seri - 1 };
}

/** CRL des CSCA mit gesperrten Seriennummern. */
function crl({ ausstellerName, ausstellerPriv, art, gesperrt = [] }) {
  const jetzt = new Date();
  const liste = gesperrt.length ? [A.seq(...gesperrt.map((s) => A.seq(A.int(s), A.utcZeit(jetzt))))] : [];
  const tbs = A.seq(A.int(1), algDer(art), ausstellerName, A.utcZeit(new Date(jetzt - 86400000)), A.utcZeit(new Date(+jetzt + 30 * 86400000)), ...liste);
  return A.seq(tbs, algDer(art), A.bit(imzala(art, ausstellerPriv, tbs)));
}

/** TD1-MRZ (3×30) mit der TCKN im optionalen Feld Zeile 1. */
function mrzTd1(tc, soyad = 'TESTOGLU', ad = 'AYSE') {
  const pad = (s, n) => (s + '<'.repeat(n)).slice(0, n);
  const z1 = pad('I<TUR' + 'A12B34567' + '0' + tc, 30);
  const z2 = '9001011F3501012TUR<<<<<<<<<<<0';
  const z3 = pad(`${soyad}<<${ad}`, 30);
  return z1 + z2 + z3;
}
const dg1Von = (mrz) => A.tlv(0x61, A.tlv(0x5f1f, Buffer.from(mrz, 'latin1')));
const dg15Von = (pub) => A.tlv(0x6f, spkiDer(pub));
const dg14Von = ({ aaSig = null, ca = false } = {}) => {
  const infos = [];
  if (ca) infos.push(A.seq(A.oid(O.caInfo), A.int(1)));
  if (aaSig) infos.push(A.seq(A.oid(O.aaInfo), A.int(1), A.oid(aaSig)));
  return A.tlv(0x6e, A.set(...infos));
};

/** SOD (Tag 77 → ContentInfo → SignedData mit signedAttrs) über die DGs. */
function sod({ dgs, dscDer, dscName, dscSerial, dscPriv, art, lds = {} }) {
  const hashListe = Object.entries(dgs).map(([nr, d]) => A.seq(A.int(Number(nr)), A.oktet(lds[nr] || crypto.createHash('sha256').update(d).digest())));
  const ldsDer = A.seq(A.int(0), A.seq(A.oid(O.sha256), A.nul()), A.seq(...hashListe));
  const a1 = A.seq(A.oid(O.contentType), A.set(A.oid(O.lds)));
  const a2 = A.seq(A.oid(O.messageDigest), A.set(A.oktet(crypto.createHash('sha256').update(ldsDer).digest())));
  const sig = imzala(art, dscPriv, A.set(a1, a2));
  const si = A.seq(A.int(1), A.seq(dscName, A.int(dscSerial)), A.seq(A.oid(O.sha256), A.nul()), A.ctx(0, [a1, a2]), algDer(art), A.oktet(sig));
  const sd = A.seq(A.int(3), A.set(A.seq(A.oid(O.sha256), A.nul())), A.seq(A.oid(O.lds), A.ctx(0, A.oktet(ldsDer))), A.ctx(0, [dscDer]), A.set(si));
  return A.tlv(0x77, A.seq(A.oid(O.signedData), A.ctx(0, sd)));
}

/** RSA-AA nach ISO/IEC 9796-2 Schema 1 (teilweise Rückgewinnung, SHA-1, Trailer BC). */
function aaRsaImza(priv, pub, nonce) {
  const k = Buffer.from(pub.export({ format: 'jwk' }).n, 'base64url').length;
  const hLen = 20;
  const m1 = crypto.randomBytes(k - 2 - hLen);
  const h = crypto.createHash('sha1').update(Buffer.concat([m1, nonce])).digest();
  const blk = Buffer.concat([Buffer.from([0x6a]), m1, h, Buffer.from([0xbc])]);
  return crypto.privateEncrypt({ key: priv, padding: crypto.constants.RSA_NO_PADDING }, blk);
}
const aaEcImza = (priv, nonce) => crypto.sign('sha256', nonce, { key: priv, dsaEncoding: 'ieee-p1363' });

const schluessel = (art) => (art === 'ec'
  ? crypto.generateKeyPairSync('ec', { namedCurve: 'brainpoolP256r1' })
  : crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }));

/**
 * Komplettes Testszenario: CSCA + DSC (art 'rsa' | 'pss' | 'ec'), AA-Schlüssel (aaArt 'rsa'|'ec'|null).
 */
function szenario({ art = 'rsa', aaArt = 'rsa', tc, dscAbgelaufen = false, soyad, ad, ca = false, land = 'TR', mrz = null } = {}) {
  const tag = 86400000, jetzt = Date.now();
  const kArt = art === 'pss' ? 'rsa' : art;
  const csca = schluessel(kArt), dsc = schluessel(kArt);
  const cscaZ = zertifikat({ cn: `Test CSCA ${land} (MUSTER)`, land, art, pub: csca.publicKey, ausstellerPriv: csca.privateKey, ca: true,
    nb: new Date(jetzt - 3000 * tag), na: new Date(jetzt + 5000 * tag) });
  const dscZ = zertifikat({ cn: `Test DSC ${land} (MUSTER)`, land, art, pub: dsc.publicKey, ausstellerName: cscaZ.subject, ausstellerPriv: csca.privateKey,
    ausstellerPub: csca.publicKey,
    nb: new Date(jetzt - (dscAbgelaufen ? 2000 : 100) * tag), na: new Date(jetzt + (dscAbgelaufen ? -10 : 3000) * tag) });
  const aa = aaArt ? schluessel(aaArt) : null;
  const dg1 = dg1Von(mrz || mrzTd1(tc, soyad, ad));
  const dg14 = aaArt === 'ec' || ca ? dg14Von({ aaSig: aaArt === 'ec' ? O.ecdsaSha256 : null, ca }) : null;
  const dg15 = aa ? dg15Von(aa.publicKey) : null;
  const dgs = { 1: dg1 };
  if (dg14) dgs[14] = dg14;
  if (dg15) dgs[15] = dg15;
  const sodDer = sod({ dgs, dscDer: dscZ.der, dscName: cscaZ.subject, dscSerial: dscZ.serial, dscPriv: dsc.privateKey, art });
  const aaImza = (nonce) => (!aa ? null : aaArt === 'ec' ? aaEcImza(aa.privateKey, nonce) : aaRsaImza(aa.privateKey, aa.publicKey, nonce));
  return { csca, cscaZ, dsc, dscZ, art, sod: sodDer, dg1, dg14, dg15, aaImza,
    crl: (gesperrt) => crl({ ausstellerName: cscaZ.subject, ausstellerPriv: csca.privateKey, art, gesperrt }) };
}

/**
 * Sitzung 26: Test-CSCA-Masterliste (ICAO 9303 Teil 12) – CMS SignedData mit eContentType
 * id-icao-cscaMasterList über CscaMasterList { version 0, certList }, signiert von einem
 * Master-List-Signer, den eine Test-CSCA des Herausgebers ausgestellt hat. Alles Musterdaten.
 */
function masterliste({ zertifikate, herausgeber = 'DE', art = 'ec' } = {}) {
  const tag = 86400000, jetzt = Date.now();
  const kArt = art === 'pss' ? 'rsa' : art;
  const csca = schluessel(kArt), signer = schluessel(kArt);
  const cscaZ = zertifikat({ cn: 'Test CSCA Herausgeber (MUSTER)', land: herausgeber, art, pub: csca.publicKey, ausstellerPriv: csca.privateKey, ca: true,
    nb: new Date(jetzt - 1000 * tag), na: new Date(jetzt + 3000 * tag) });
  const sigZ = zertifikat({ cn: 'Test Master List Signer (MUSTER)', land: herausgeber, art, pub: signer.publicKey, ausstellerName: cscaZ.subject,
    ausstellerPriv: csca.privateKey, ausstellerPub: csca.publicKey, nb: new Date(jetzt - 10 * tag), na: new Date(jetzt + 1000 * tag) });
  const OML = '2.23.136.1.1.2';
  const inhalt = A.seq(A.int(0), A.set(cscaZ.der, ...zertifikate));
  const a1 = A.seq(A.oid(O.contentType), A.set(A.oid(OML)));
  const a2 = A.seq(A.oid(O.messageDigest), A.set(A.oktet(crypto.createHash('sha256').update(inhalt).digest())));
  const sig = imzala(art, signer.privateKey, A.set(a1, a2));
  const si = A.seq(A.int(1), A.seq(cscaZ.subject, A.int(sigZ.serial)), A.seq(A.oid(O.sha256), A.nul()), A.ctx(0, [a1, a2]), algDer(art), A.oktet(sig));
  const sd = A.seq(A.int(3), A.set(A.seq(A.oid(O.sha256), A.nul())), A.seq(A.oid(OML), A.ctx(0, A.oktet(inhalt))), A.ctx(0, [sigZ.der]), A.set(si));
  const der = A.seq(A.oid(O.signedData), A.ctx(0, sd));
  return { der, cscaZ, sigZ, cscaFp: crypto.createHash('sha256').update(cscaZ.der).digest('hex') };
}

module.exports = { masterliste, szenario, zertifikat, sod, dg1Von, dg14Von, dg15Von, mrzTd1, aaRsaImza, aaEcImza, crl, name, O };
