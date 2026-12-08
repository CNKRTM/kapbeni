// ════════════════════════════════════════════════════════════════════════════
//  PKI-Bausteine für die Kimlik-Kontrolle (ICAO 9303 Teil 11/12):
//  X.509 lesen, öffentliche Schlüssel (RSA, RSA-PSS, ECDSA inkl. Brainpool und
//  expliziter Kurvenparameter), Signaturen prüfen, CMS SignedData (SOD), CRL,
//  CSCA-Speicher (Verzeichnis api/data/csca = TR, dazu die geprüfte BSI-CSCA-Masterliste
//  unter KIMLIK_ML_DIZIN für alle übrigen Staaten, Sitzung 26).
// ════════════════════════════════════════════════════════════════════════════
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const A = require('./asn1');
const U = require('./ulkeler');

const OID = {
  rsa: '1.2.840.113549.1.1.1',
  rsaPss: '1.2.840.113549.1.1.10',
  mgf1: '1.2.840.113549.1.1.8',
  ec: '1.2.840.10045.2.1',
  primeField: '1.2.840.10045.1.1',
  signedData: '1.2.840.113549.1.7.2',
  contentType: '1.2.840.113549.1.9.3',
  messageDigest: '1.2.840.113549.1.9.4',
  ldsSecurityObject: '2.23.136.1.1.1',
  cscaMasterList: '2.23.136.1.1.2',
  land: '2.5.4.6',
  cn: '2.5.4.3',
  ski: '2.5.29.14',
  aki: '2.5.29.35',
  basicConstraints: '2.5.29.19',
  keyUsage: '2.5.29.15',
};

const HASH = {
  '1.3.14.3.2.26': 'sha1',
  '2.16.840.1.101.3.4.2.4': 'sha224',
  '2.16.840.1.101.3.4.2.1': 'sha256',
  '2.16.840.1.101.3.4.2.2': 'sha384',
  '2.16.840.1.101.3.4.2.3': 'sha512',
};
const HASH_OID = Object.fromEntries(Object.entries(HASH).map(([o, h]) => [h, o]));

// Signaturverfahren → { art, hash, kodierung }
const SIG = {
  '1.2.840.113549.1.1.5': { art: 'rsa', hash: 'sha1' },
  '1.2.840.113549.1.1.14': { art: 'rsa', hash: 'sha224' },
  '1.2.840.113549.1.1.11': { art: 'rsa', hash: 'sha256' },
  '1.2.840.113549.1.1.12': { art: 'rsa', hash: 'sha384' },
  '1.2.840.113549.1.1.13': { art: 'rsa', hash: 'sha512' },
  '1.2.840.10045.4.1': { art: 'ecdsa', hash: 'sha1' },
  '1.2.840.10045.4.3.1': { art: 'ecdsa', hash: 'sha224' },
  '1.2.840.10045.4.3.2': { art: 'ecdsa', hash: 'sha256' },
  '1.2.840.10045.4.3.3': { art: 'ecdsa', hash: 'sha384' },
  '1.2.840.10045.4.3.4': { art: 'ecdsa', hash: 'sha512' },
  // BSI TR-03111 ecdsa-plain-SHA* (r||s statt DER)
  '0.4.0.127.0.7.1.1.4.1.1': { art: 'ecdsa', hash: 'sha1', kodierung: 'ieee-p1363' },
  '0.4.0.127.0.7.1.1.4.1.2': { art: 'ecdsa', hash: 'sha224', kodierung: 'ieee-p1363' },
  '0.4.0.127.0.7.1.1.4.1.3': { art: 'ecdsa', hash: 'sha256', kodierung: 'ieee-p1363' },
  '0.4.0.127.0.7.1.1.4.1.4': { art: 'ecdsa', hash: 'sha384', kodierung: 'ieee-p1363' },
  '0.4.0.127.0.7.1.1.4.1.5': { art: 'ecdsa', hash: 'sha512', kodierung: 'ieee-p1363' },
};

// Benannte Kurven für Schlüssel mit expliziten Parametern (p und a, hex ohne führende Nullen).
// Erzeugt mit `openssl ecparam -name … -param_enc explicit`.
const KURVEN = [
  ['1.3.36.3.3.2.8.1.1.5', 'd7c134aa264366862a18302575d1d787b09f075797da89f57ec8c0ff', '68a5e62ca9ce6c1c299803a6c1530b514e182ad8b0042a59cad29f43'],
  ['1.3.36.3.3.2.8.1.1.7', 'a9fb57dba1eea9bc3e660a909d838d726e3bf623d52620282013481d1f6e5377', '7d5a0975fc2c3057eef67530417affe7fb8055c126dc5c6ce94a4b44f330b5d9'],
  ['1.3.36.3.3.2.8.1.1.9', 'd35e472036bc4fb7e13c785ed201e065f98fcfa6f6f40def4f92b9ec7893ec28fcd412b1f1b32e27', '3ee30b568fbab0f883ccebd46d3f3bb8a2a73513f5eb79da66190eb085ffa9f492f375a97d860eb4'],
  ['1.3.36.3.3.2.8.1.1.11', '8cb91e82a3386d280f5d6f7e50e641df152f7109ed5456b412b1da197fb71123acd3a729901d1a71874700133107ec53', '7bc382c63d8c150c3c72080ace05afa0c2bea28e4fb22787139165efba91f90f8aa5814a503ad4eb04a8c7dd22ce2826'],
  ['1.3.36.3.3.2.8.1.1.13', 'aadd9db8dbe9c48b3fd4e6ae33c9fc07cb308db3b3c9d20ed6639cca703308717d4d9b009bc66842aecda12ae6a380e62881ff2f2d82c68528aa6056583a48f3', '7830a3318b603b89e2327145ac234cc594cbdd8d3df91610a83441caea9863bc2ded5d5aa8253aa10a2ef1c98b9ac8b57f1117a72bf2c7b9e7c1ac4d77fc94ca'],
  ['1.2.840.10045.3.1.7', 'ffffffff00000001000000000000000000000000ffffffffffffffffffffffff', 'ffffffff00000001000000000000000000000000fffffffffffffffffffffffc'],
  ['1.3.132.0.34', 'fffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffeffffffff0000000000000000ffffffff', 'fffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffeffffffff0000000000000000fffffffc'],
  ['1.3.132.0.35', '1ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff', '1fffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffc'],
  ['1.3.132.0.33', 'ffffffffffffffffffffffffffffffff000000000000000000000001', 'fffffffffffffffffffffffffffffffefffffffffffffffffffffffe'],
];
const ohneNull = (h) => h.replace(/^0+/, '');

const sha256Hex = (b) => crypto.createHash('sha256').update(b).digest('hex');

/** AlgorithmIdentifier → { oid, params (Knoten oder null) } */
function algId(n) {
  const k = n.kinder();
  return { oid: A.oidLies(k[0]), params: k[1] || null };
}

/** Name (RDNSequence) → { land, cn, text } (nur zur Anzeige/Zuordnung) */
function nameLies(n) {
  const out = { land: null, cn: null, teile: [] };
  for (const rdn of n.kinder()) {
    for (const atv of rdn.kinder()) {
      const [o, v] = atv.kinder();
      const oidS = A.oidLies(o);
      const wert = v.value.toString(v.tag === 0x1e ? 'utf16le' : 'utf8');
      out.teile.push(`${oidS}=${wert}`);
      if (oidS === OID.land) out.land = wert.trim().toUpperCase();
      if (oidS === OID.cn) out.cn = wert;
    }
  }
  return out;
}
/** Vergleichsschlüssel für Namen: Attribute ohne Groß/Klein und Leerraum-Unterschiede. */
const nameSchluessel = (n) => n.teile.map((t) => t.toLowerCase().replace(/\s+/g, ' ').trim()).sort().join('|');

/** X.509-Zertifikat lesen. */
function zertifikatLies(der) {
  const buf = Buffer.from(der);
  const z = A.liesGanz(buf);
  const [tbsN, sigAlgN, sigN] = z.kinder();
  const tk = tbsN.kinder();
  let i = 0;
  let version = 1;
  if (tk[0].tag === 0xa0) { version = A.intZahl(tk[0].kinder()[0]) + 1; i = 1; }
  const serial = A.intBytes(tk[i]);
  const issuerN = tk[i + 2], validN = tk[i + 3], subjectN = tk[i + 4], spkiN = tk[i + 5];
  const [nb, na] = validN.kinder();
  const zert = {
    der: buf,
    fingerprint: sha256Hex(buf),
    version,
    serial,
    tbs: tbsN.raw,
    sigAlg: algId(sigAlgN),
    signatur: A.bitBytes(sigN),
    issuerRaw: issuerN.raw, subjectRaw: subjectN.raw,
    issuer: nameLies(issuerN), subject: nameLies(subjectN),
    notBefore: A.zeit(nb), notAfter: A.zeit(na),
    spki: spkiN.raw,
    ski: null, aki: null, ca: null,
  };
  for (const e of tk.slice(i + 6)) {
    if (e.tag !== 0xa3) continue;
    for (const ext of e.kinder()[0].kinder()) {
      const ek = ext.kinder();
      const eo = A.oidLies(ek[0]);
      const inhalt = A.oktette(ek[ek.length - 1]);
      try {
        if (eo === OID.ski) zert.ski = A.oktette(A.liesGanz(inhalt)).toString('hex');
        else if (eo === OID.aki) {
          const kid = A.liesGanz(inhalt).kinder().find((c) => c.tag === 0x80);
          if (kid) zert.aki = Buffer.from(kid.value).toString('hex');
        } else if (eo === OID.basicConstraints) {
          const bc = A.liesGanz(inhalt).kinder();
          zert.ca = !!(bc[0] && bc[0].tag === 0x01 && bc[0].value[0]);
        }
      } catch { /* einzelne kaputte Erweiterung ignorieren */ }
    }
  }
  return zert;
}

/** PEM/DER-Datei → Liste von DER-Puffern (Zertifikate oder CRLs). */
function pemOderDer(buf, art = 'CERTIFICATE') {
  const s = buf.toString('latin1');
  if (s.includes('-----BEGIN')) {
    const re = new RegExp(`-----BEGIN ${art}-----([\\s\\S]*?)-----END ${art}-----`, 'g');
    const out = [];
    let m;
    while ((m = re.exec(s))) out.push(Buffer.from(m[1].replace(/[^A-Za-z0-9+/=]/g, ''), 'base64'));
    return out;
  }
  return [buf];
}

/**
 * SubjectPublicKeyInfo → KeyObject. Schlüssel mit expliziten EC-Parametern werden auf die
 * benannte Kurve abgebildet (ICAO-Zertifikate nutzen das oft), damit OpenSSL sie annimmt.
 */
function oeffentlicherSchluessel(spkiDer) {
  try {
    return crypto.createPublicKey({ key: Buffer.from(spkiDer), format: 'der', type: 'spki' });
  } catch (e1) {
    const n = A.liesGanz(Buffer.from(spkiDer));
    const [alg, bits] = n.kinder();
    const ak = alg.kinder();
    if (A.oidLies(ak[0]) !== OID.ec || !ak[1] || ak[1].tag !== 0x30) throw e1;
    const pk = ak[1].kinder();
    const feld = pk[1].kinder();
    if (A.oidLies(feld[0]) !== OID.primeField) throw e1;
    const p = ohneNull(A.intBytes(feld[1]).toString('hex'));
    const kurve = pk[2].kinder();
    const a = ohneNull(A.oktette(kurve[0]).toString('hex'));
    const treffer = KURVEN.find(([, kp, ka]) => kp === p && ohneNull(ka) === a);
    if (!treffer) throw new Error('Unbekannte EC-Kurve (explizite Parameter)');
    const neu = A.seq(A.seq(A.oid(OID.ec), A.oid(treffer[0])), bits.raw);
    return crypto.createPublicKey({ key: neu, format: 'der', type: 'spki' });
  }
}

/** RSASSA-PSS-Parameter → { hash, saltLength } */
function pssParameter(params) {
  let hash = 'sha1', mgfHash = 'sha1', salt = 20;
  if (params && params.tag === 0x30) {
    for (const c of params.kinder()) {
      const inner = c.kinder()[0];
      if (c.tag === 0xa0) hash = HASH[algId(inner).oid];
      else if (c.tag === 0xa1) {
        const mgf = algId(inner);
        if (mgf.oid !== OID.mgf1) throw new Error('PSS: nur MGF1');
        mgfHash = HASH[algId(mgf.params).oid];
      } else if (c.tag === 0xa2) salt = A.intZahl(inner);
    }
  }
  if (!hash || hash !== mgfHash) throw new Error('PSS: Hash/MGF1-Hash nicht unterstützt');
  return { hash, saltLength: salt };
}

/**
 * Signatur prüfen. alg = { oid, params }, digestHash = Hash aus dem SignerInfo (für
 * rsaEncryption/ecPublicKey als Signaturverfahren, wie in vielen SODs).
 */
function signaturPruefen(alg, daten, signatur, schluessel, digestHash = null) {
  let opt = { key: schluessel };
  let hash;
  if (alg.oid === OID.rsaPss) {
    const p = pssParameter(alg.params);
    hash = p.hash;
    opt = { key: schluessel, padding: crypto.constants.RSA_PKCS1_PSS_PADDING, saltLength: p.saltLength };
  } else if (SIG[alg.oid]) {
    hash = SIG[alg.oid].hash;
    if (SIG[alg.oid].art === 'rsa' && schluessel.asymmetricKeyType === 'rsa') opt.padding = crypto.constants.RSA_PKCS1_PADDING;
    if (SIG[alg.oid].kodierung) opt.dsaEncoding = SIG[alg.oid].kodierung;
  } else if (alg.oid === OID.rsa || alg.oid === OID.ec) {
    if (!digestHash) throw new Error('Signaturverfahren ohne Hash');
    hash = digestHash;
    if (alg.oid === OID.rsa) opt.padding = crypto.constants.RSA_PKCS1_PADDING;
  } else {
    throw new Error(`Signaturverfahren nicht unterstützt (${alg.oid})`);
  }
  try {
    return crypto.verify(hash, daten, opt, signatur);
  } catch {
    return false;
  }
}

/** Hat `aussteller` das Zertifikat `zert` signiert? (Name, Schlüsselkennung, Signatur) */
function signiertVon(zert, aussteller) {
  if (nameSchluessel(zert.issuer) !== nameSchluessel(aussteller.subject)) return false;
  if (zert.aki && aussteller.ski && zert.aki !== aussteller.ski) return false;
  try {
    return signaturPruefen(zert.sigAlg, zert.tbs, zert.signatur, oeffentlicherSchluessel(aussteller.spki));
  } catch {
    return false;
  }
}

/** CRL lesen. */
function crlLies(der) {
  const n = A.liesGanz(Buffer.from(der));
  const [tbsN, algN, sigN] = n.kinder();
  const tk = tbsN.kinder();
  let i = 0;
  if (tk[0].tag === 0x02) i = 1; // version
  const issuerN = tk[i + 1];
  const thisUpdate = A.zeit(tk[i + 2]);
  let j = i + 3;
  let nextUpdate = null;
  if (tk[j] && (tk[j].tag === 0x17 || tk[j].tag === 0x18)) { nextUpdate = A.zeit(tk[j]); j++; }
  const gesperrt = new Set();
  if (tk[j] && tk[j].tag === 0x30) for (const r of tk[j].kinder()) gesperrt.add(A.intBytes(r.kinder()[0]).toString('hex'));
  return { tbs: tbsN.raw, sigAlg: algId(algN), signatur: A.bitBytes(sigN), issuer: nameLies(issuerN), thisUpdate, nextUpdate, gesperrt };
}

// ── CMS SignedData (SOD, Masterliste) ─────────────────────────────────────────
/**
 * Liest ContentInfo/SignedData. Rückgabe { eContentType, eContent, digestAlgs, zertifikate[], crls[], signer }.
 */
function signedDataLies(der) {
  let wurzel = A.liesGanz(Buffer.from(der));
  if (wurzel.tag === 0x77) wurzel = wurzel.kinder()[0]; // EF.SOD-Hülle
  const ci = wurzel.kinder();
  if (A.oidLies(ci[0]) !== OID.signedData) throw new Error('Kein CMS SignedData');
  const sd = ci[1].kinder()[0].kinder();
  let i = 1;
  const digestAlgs = sd[i++].kinder().map((a) => HASH[algId(a).oid]).filter(Boolean);
  const eci = sd[i++].kinder();
  const eContentType = A.oidLies(eci[0]);
  if (!eci[1]) throw new Error('SignedData ohne Inhalt');
  const eContent = A.oktette(eci[1].kinder()[0]);
  const zertifikate = [], crls = [];
  while (sd[i] && (sd[i].tag === 0xa0 || sd[i].tag === 0xa1)) {
    if (sd[i].tag === 0xa0) for (const c of sd[i].kinder()) if (c.tag === 0x30) zertifikate.push(zertifikatLies(c.raw));
    if (sd[i].tag === 0xa1) for (const c of sd[i].kinder()) if (c.tag === 0x30) crls.push(Buffer.from(c.raw));
    i++;
  }
  const signerInfos = sd[i].kinder();
  if (signerInfos.length !== 1) throw new Error('Genau ein SignerInfo erwartet');
  const si = signerInfos[0].kinder();
  let j = 1;
  const sidN = si[j++];
  const sid = sidN.tag === 0x80
    ? { ski: Buffer.from(sidN.value).toString('hex') }
    : { issuer: nameLies(sidN.kinder()[0]), serial: A.intBytes(sidN.kinder()[1]).toString('hex') };
  const digestHash = HASH[algId(si[j++]).oid];
  let signedAttrs = null, attrs = {};
  if (si[j].tag === 0xa0) {
    // Signatur läuft über die DER-Kodierung als SET (Tag 0x31 statt [0])
    signedAttrs = Buffer.concat([Buffer.from([0x31]), si[j].raw.subarray(1)]);
    for (const a of si[j].kinder()) {
      const [o, vals] = a.kinder();
      attrs[A.oidLies(o)] = vals.kinder()[0];
    }
    j++;
  }
  const sigAlg = algId(si[j++]);
  const signatur = A.oktette(si[j++]);
  return { eContentType, eContent, digestAlgs, zertifikate, crls, signer: { sid, digestHash, signedAttrs, attrs, sigAlg, signatur } };
}

/** Passt ein Zertifikat zur SignerIdentifier? */
function passtZuSid(zert, sid) {
  if (sid.ski) return zert.ski === sid.ski;
  return zert.serial.toString('hex') === sid.serial && nameSchluessel(zert.issuer) === nameSchluessel(sid.issuer);
}

/**
 * Prüft die CMS-Signatur. Rückgabe { ok, grund, dsc }.
 * DSC = Zertifikat aus dem SignedData (oder aus `weitere`), das zur SignerIdentifier passt.
 */
function signedDataPruefen(sd, weitere = []) {
  const s = sd.signer;
  const dsc = [...sd.zertifikate, ...weitere].find((z) => passtZuSid(z, s.sid));
  if (!dsc) return { ok: false, grund: 'İmzalayan sertifika (DSC) bulunamadı' };
  if (!s.digestHash) return { ok: false, grund: 'Özet algoritması desteklenmiyor', dsc };
  let zuPruefen = sd.eContent;
  if (s.signedAttrs) {
    const md = s.attrs[OID.messageDigest];
    const ct = s.attrs[OID.contentType];
    if (!md) return { ok: false, grund: 'messageDigest özniteliği yok', dsc };
    const ist = crypto.createHash(s.digestHash).update(sd.eContent).digest();
    if (!ist.equals(A.oktette(md))) return { ok: false, grund: 'İçerik özeti imzalı öznitelikle eşleşmiyor', dsc };
    if (ct && A.oidLies(ct) !== sd.eContentType) return { ok: false, grund: 'contentType özniteliği eşleşmiyor', dsc };
    zuPruefen = s.signedAttrs;
  }
  let schluessel;
  try { schluessel = oeffentlicherSchluessel(dsc.spki); } catch (e) { return { ok: false, grund: 'DSC anahtarı okunamadı', dsc }; }
  let ok = false;
  try { ok = signaturPruefen(s.sigAlg, zuPruefen, s.signatur, schluessel, s.digestHash); } catch (e) { return { ok: false, grund: 'İmza algoritması desteklenmiyor', dsc }; }
  return ok ? { ok: true, dsc } : { ok: false, grund: 'İmza geçersiz', dsc };
}

// ── CSCA-Speicher ─────────────────────────────────────────────────────────────
const CSCA_DIZIN = process.env.KIMLIK_CSCA_DIZIN || path.join(__dirname, '..', '..', '..', 'data', 'csca');
// Sitzung 26: aus der BSI-Masterliste extrahierte CSCA aller Staaten (außerhalb des Repos, Skript
// api/scripts/csca-masterliste.js). Leerer/fehlender Ordner = nur TR wie bisher.
const ML_DIZIN = process.env.KIMLIK_ML_DIZIN || '/var/lib/kapbeni/csca-ml/aktiv';

/**
 * Lädt alle Zertifikate (DER/PEM/CER/CRT) und CRLs (*.crl) aus dem Verzeichnis.
 * Nur Zertifikate mit Land `land` im Subject werden übernommen (null = alle Länder, für die Masterliste).
 */
function cscaYukle(dizin = CSCA_DIZIN, { land = 'TR' } = {}) {
  const depo = { dizin, zertifikate: [], crls: [], hatalar: [] };
  let dateien = [];
  try { dateien = fs.readdirSync(dizin); } catch { return depo; }
  // Sperrlisten dürfen auch im Unterordner crl/ liegen
  try { dateien.push(...fs.readdirSync(path.join(dizin, 'crl')).map((f) => path.join('crl', f))); } catch { /* kein crl/ */ }
  for (const f of dateien.sort()) {
    const p = path.join(dizin, f);
    let buf;
    try { if (!fs.statSync(p).isFile()) continue; buf = fs.readFileSync(p); } catch { continue; }
    const ext = path.extname(f).toLowerCase();
    try {
      if (ext === '.crl') {
        for (const d of pemOderDer(buf, 'X509 CRL')) depo.crls.push(crlLies(d));
      } else if (['.der', '.pem', '.cer', '.crt'].includes(ext)) {
        for (const d of pemOderDer(buf)) {
          const z = zertifikatLies(d);
          if (land && z.subject.land !== land) continue;
          if (!depo.zertifikate.some((x) => x.fingerprint === z.fingerprint)) depo.zertifikate.push(z);
        }
      }
    } catch (e) {
      depo.hatalar.push(`${f}: ${e.message}`);
    }
  }
  return depo;
}

/** TR-Ordner (nur TR) + Masterliste (alle Länder) zu einem Speicher zusammenführen. */
function depoBirlestir(tr = CSCA_DIZIN, ml = ML_DIZIN) {
  const d = cscaYukle(tr, { land: 'TR' });
  const m = cscaYukle(ml, { land: null });
  for (const z of m.zertifikate) if (!d.zertifikate.some((x) => x.fingerprint === z.fingerprint)) d.zertifikate.push(z);
  d.crls.push(...m.crls);
  d.hatalar.push(...m.hatalar.map((h) => `masterliste/${h}`));
  d.mlDizin = ml;
  d.mlAdet = m.zertifikate.length;
  d.ulkeler = [...new Set(d.zertifikate.map((z) => z.subject.land).filter(Boolean))].sort();
  return d;
}

let _depo = null;
function depo() { if (!_depo) _depo = depoBirlestir(); return _depo; }
function depoYenile() { _depo = depoBirlestir(); return _depo; }

/**
 * DSC gegen den CSCA-Speicher prüfen: Aussteller-Signatur, Gültigkeit (DSC heute gültig,
 * CSCA zum Ausstellungszeitpunkt des DSC gültig), Land, CRL wenn vorhanden.
 * Rückgabe { ok, grund, csca, crl: 'yok'|'temiz'|'iptal' }.
 */
function zincirPruefen(dsc, d = depo(), simdi = new Date(), { ulke = null, kapali = null } = {}) {
  if (!d.zertifikate.length) return { ok: false, grund: 'Ülke kök sertifikası yüklü değil' };
  // Sitzung 26: jeder Staat, dessen CSCA im Speicher liegt. Der DSC-Staat muss zum Ausstellerstaat
  // der MRZ passen (sonst könnte ein fremder Staat ein Dokument „für“ einen anderen signieren).
  const land = dsc.issuer.land;
  if (!land) return { ok: false, grund: 'Belge sertifikasında ülke bilgisi yok' };
  const mrzLand = ulke ? U.a2(ulke) : null;
  if (mrzLand && mrzLand !== land) return { ok: false, grund: `Belge sertifikasının ülkesi (${land}) belgedeki ülkeyle (${ulke}) uyuşmuyor` };
  if (!d.zertifikate.some((c) => c.subject.land === land)) return { ok: false, grund: `Bu ülkenin kök sertifikası (CSCA ${land}) listede yok`, desteklenmiyor: true, land };
  // Sitzung 27: Staat im Admin (Kimlik › Desteklenen ülkeler) abgeschaltet → wie „nicht unterstützt“
  if (kapali && kapali.has && kapali.has(land)) return { ok: false, grund: `Bu ülkenin kimlikleri yönetici tarafından kapatıldı (CSCA ${land})`, desteklenmiyor: true, kapali: true, land };
  const adaylar = d.zertifikate.filter((c) => signiertVon(dsc, c));
  if (!adaylar.length) return { ok: false, grund: 'Belge sertifikası yüklü kök sertifikalarından birine bağlanamadı' };
  const csca = adaylar.find((c) => (c.ca !== false) && c.notBefore <= dsc.notBefore && dsc.notBefore <= c.notAfter) || null;
  if (!csca) return { ok: false, grund: 'Kök sertifikası, belge sertifikasının verildiği tarihte geçerli değil', csca: adaylar[0] };
  if (simdi < dsc.notBefore || simdi > dsc.notAfter) return { ok: false, grund: 'Belge sertifikasının (DSC) geçerlilik süresi dışında', csca };
  // CRL des Ausstellers (nur wenn signiert vom gefundenen CSCA)
  let crl = 'yok';
  for (const c of d.crls) {
    if (nameSchluessel(c.issuer) !== nameSchluessel(csca.subject)) continue;
    let gueltig = false;
    try { gueltig = signaturPruefen(c.sigAlg, c.tbs, c.signatur, oeffentlicherSchluessel(csca.spki)); } catch { gueltig = false; }
    if (!gueltig) continue;
    if (c.gesperrt.has(dsc.serial.toString('hex'))) return { ok: false, grund: 'Belge sertifikası iptal listesinde (CRL)', csca, crl: 'iptal' };
    crl = 'temiz';
  }
  return { ok: true, csca, crl, land };
}

// ── CSCA-Masterliste (ICAO 9303 Teil 12, z. B. BSI „German Master List“) ─────────
/**
 * Masterliste lesen und prüfen. Die Datei ist CMS SignedData mit eContentType id-icao-cscaMasterList
 * und Inhalt CscaMasterList ::= SEQUENCE { version INTEGER, certList SET OF Certificate }.
 * Prüfung: (1) CMS-Signatur durch das Master-List-Signer-Zertifikat, (2) dieses ist von einer CSCA
 * des Herausgeberstaats signiert, (3) diese CSCA ist per SHA-256-Fingerprint gepinnt (vom
 * Herausgeber veröffentlicht, z. B. bsi.bund.de). Ohne Pin-Treffer gilt die Liste als ungeprüft.
 * Rückgabe { ok, grund, imzaci, imzaciCsca, zertifikate[], ulkeler{land: anzahl}, hatalar[] }.
 */
function masterlisteLies(der, { pinler = [], herausgeber = 'DE', simdi = new Date() } = {}) {
  const out = { ok: false, grund: '', imzaci: null, imzaciCsca: null, zertifikate: [], ulkeler: {}, hatalar: [] };
  let sd;
  try { sd = signedDataLies(der); } catch (e) { out.grund = `CMS okunamadı: ${e.message}`; return out; }
  if (sd.eContentType !== OID.cscaMasterList) { out.grund = `Masterliste değil (${sd.eContentType})`; return out; }
  // Inhalt zerlegen (auch wenn die Signatur scheitert, für die Diagnose)
  try {
    const k = A.liesGanz(sd.eContent).kinder();
    for (const c of k[1].kinder()) {
      try {
        const z = zertifikatLies(c.raw);
        if (out.zertifikate.some((x) => x.fingerprint === z.fingerprint)) continue;
        out.zertifikate.push(z);
        const l = z.subject.land || '??';
        out.ulkeler[l] = (out.ulkeler[l] || 0) + 1;
      } catch (e) { out.hatalar.push(`Zertifikat: ${e.message}`); }
    }
  } catch (e) { out.grund = `Liste okunamadı: ${e.message}`; return out; }
  const s = signedDataPruefen(sd);
  out.imzaci = s.dsc || null;
  if (!s.ok) { out.grund = `İmza geçersiz: ${s.grund}`; return out; }
  if (s.dsc.issuer.land !== herausgeber) { out.grund = `İmzacı ${herausgeber} tarafından verilmemiş`; return out; }
  // Aussteller des Signers: aus der Liste selbst oder aus den Zertifikaten des CMS
  const kandidaten = [...out.zertifikate, ...sd.zertifikate].filter((c) => c.subject.land === herausgeber && signiertVon(s.dsc, c));
  if (!kandidaten.length) { out.grund = 'İmzacı sertifikası bir kök sertifikasına bağlanamadı'; return out; }
  const pin = pinler.map((p) => String(p).replace(/[^0-9a-f]/gi, '').toLowerCase());
  const csca = kandidaten.find((c) => pin.includes(c.fingerprint));
  if (!csca) { out.grund = 'İmzacının kök sertifikası yayımlanan parmak izleriyle eşleşmiyor'; out.imzaciCsca = kandidaten[0]; return out; }
  out.imzaciCsca = csca;
  if (simdi < s.dsc.notBefore || simdi > s.dsc.notAfter) { out.grund = 'İmzacı sertifikasının süresi geçerli değil'; return out; }
  out.ok = true;
  return out;
}

module.exports = {
  OID, HASH, HASH_OID, SIG, sha256Hex, algId, nameLies, nameSchluessel,
  zertifikatLies, pemOderDer, oeffentlicherSchluessel, signaturPruefen, signiertVon, crlLies,
  signedDataLies, signedDataPruefen, cscaYukle, depoBirlestir, depo, depoYenile, zincirPruefen, masterlisteLies,
  CSCA_DIZIN, ML_DIZIN,
};
