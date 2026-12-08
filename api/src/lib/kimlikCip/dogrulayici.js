// ════════════════════════════════════════════════════════════════════════════
//  Prüfer für die Kimlik-Kontrolle aus der Android-App (Vertrag Sitzung 17, 04.12.2026).
//  Eingang: SOD, DG1, DG14, DG15, AA-Signatur, CA-Ergebnis der App, Gesichtsergebnis.
//  Prüft: DG-Hashes gegen das LDSSecurityObject, CMS-Signatur (DSC), Kette DSC → CSCA des
//  Ausstellerstaats (seit Sitzung 26 alle Staaten der BSI-Masterliste, TR aus api/data/csca),
//  Active Authentication über den Server-Nonce (RSA ISO 9796-2 Schema 1 / ECDSA plain).
//  Der T.C.-Abgleich mit dem Konto passiert in der Route (braucht die DB).
//  Hier wird nichts gespeichert; Name/Geburtsdatum aus DG1 verlassen diese Datei nur als
//  Rückgabewert für den Namensabgleich und werden nicht geloggt.
// ════════════════════════════════════════════════════════════════════════════
const crypto = require('crypto');
const A = require('./asn1');
const P = require('./pki');
const { tcknGecerli } = require('../dogrula');

const OID_AA_INFO = '2.23.136.1.1.5';
const OID_CA_PREFIX = '0.4.0.127.0.7.2.2.3.'; // id-CA (ChipAuthenticationInfo/PublicKeyInfo)

// ── DG1 / MRZ ─────────────────────────────────────────────────────────────────
/** EF.DG1 (Tag 61 → 5F1F) → MRZ-Text. */
function mrzLies(dg1) {
  const n = A.liesGanz(Buffer.from(dg1));
  if (n.tag !== 0x61) throw new Error('DG1: Tag 61 erwartet');
  const m = n.kinder().find((c) => c.tag === 0x5f1f);
  if (!m) throw new Error('DG1: MRZ (5F1F) fehlt');
  return m.value.toString('latin1');
}

/** Sucht eine gültige TCKN (11 Ziffern mit Prüfziffern) in einem Feld. */
function tcknSuche(feld) {
  const kandidaten = String(feld || '').match(/\d{11}/g) || [];
  // auch überlappende Treffer prüfen
  const s = String(feld || '');
  for (let i = 0; i + 11 <= s.length; i++) {
    const t = s.slice(i, i + 11);
    if (/^\d{11}$/.test(t) && !kandidaten.includes(t)) kandidaten.push(t);
  }
  return kandidaten.find((k) => tcknGecerli(k)) || null;
}

/**
 * MRZ zerlegen (ICAO 9303 Teil 4–6). TD1 (Karte, 3×30): TCKN im optionalen Feld Zeile 1 (Stellen 16–30),
 * Rückfall optionales Feld Zeile 2. TD3 (Pass, 2×44): Personennummer Zeile 2 (29–42). TD2 (2×36).
 * Sitzung 26: zusätzlich Dokumentart (kod), Dokumentnummer (TD1 auch verlängert über das optionale
 * Feld), Geburtsdatum/Ablauf (JJMMTT) und Staatsangehörigkeit. TCKN/YKN nur bei türkischen Dokumenten.
 */
function mrzZerlege(mrz) {
  const s = mrz.replace(/[\r\n]/g, '');
  let tc = null, soyad = '', adlar = '', ulke = null, tur = null;
  let kod = null, belgeNo = null, dogum = null, son = null, uyruk = null;
  const temiz = (x) => String(x || '').replace(/</g, '');
  const isim = (z) => {
    const [sy, ad] = z.split('<<');
    return { soyad: (sy || '').replace(/</g, ' ').trim(), adlar: (ad || '').replace(/</g, ' ').trim() };
  };
  if (s.length === 90) {
    tur = 'TD1';
    const z1 = s.slice(0, 30), z2 = s.slice(30, 60), z3 = s.slice(60, 90);
    ulke = z1.slice(2, 5).replace(/</g, '');
    tc = tcknSuche(z1.slice(15, 30)) || tcknSuche(z2.slice(18, 29));
    ({ soyad, adlar } = isim(z3));
    kod = temiz(z1.slice(0, 2));
    belgeNo = temiz(z1.slice(5, 14));
    // verlängerte Dokumentnummer: Prüfziffer „<“, Rest im optionalen Feld bis zum ersten „<“ (letztes Zeichen = Prüfziffer)
    if (z1[14] === '<') { const ek = z1.slice(15, 30).split('<')[0]; if (ek.length > 1) belgeNo += ek.slice(0, -1); }
    dogum = z2.slice(0, 6); son = z2.slice(8, 14); uyruk = temiz(z2.slice(15, 18));
  } else if (s.length === 88) {
    tur = 'TD3';
    const z1 = s.slice(0, 44), z2 = s.slice(44, 88);
    ulke = z1.slice(2, 5).replace(/</g, '');
    tc = tcknSuche(z2.slice(28, 42));
    ({ soyad, adlar } = isim(z1.slice(5)));
    kod = temiz(z1.slice(0, 2)); belgeNo = temiz(z2.slice(0, 9));
    uyruk = temiz(z2.slice(10, 13)); dogum = z2.slice(13, 19); son = z2.slice(21, 27);
  } else if (s.length === 72) {
    tur = 'TD2';
    const z1 = s.slice(0, 36), z2 = s.slice(36, 72);
    ulke = z1.slice(2, 5).replace(/</g, '');
    tc = tcknSuche(z2.slice(28, 35));
    ({ soyad, adlar } = isim(z1.slice(5)));
    kod = temiz(z1.slice(0, 2)); belgeNo = temiz(z2.slice(0, 9));
    uyruk = temiz(z2.slice(10, 13)); dogum = z2.slice(13, 19); son = z2.slice(21, 27);
  } else {
    throw new Error('DG1: MRZ-Länge unbekannt');
  }
  // TCKN/YKN nur aus türkischen Dokumenten (fremde Personennummern können zufällig die Prüfziffern treffen)
  if (ulke !== 'TUR') tc = null;
  return { tur, ulke, tc, soyad, adlar, kod, belgeNo, dogum, son, uyruk };
}

// ── LDSSecurityObject ─────────────────────────────────────────────────────────
function ldsLies(eContent) {
  const k = A.liesGanz(eContent).kinder();
  const hash = P.HASH[P.algId(k[1]).oid];
  if (!hash) throw new Error('LDS: Hash-Verfahren nicht unterstützt');
  const dgs = new Map();
  for (const e of k[2].kinder()) {
    const [nr, h] = e.kinder();
    dgs.set(A.intZahl(nr), Buffer.from(h.value));
  }
  return { hash, dgs };
}

// ── DG14 / DG15 ───────────────────────────────────────────────────────────────
/** DG14 (Tag 6E) → { aaHash (aus ActiveAuthenticationInfo), caVar } */
function dg14Lies(dg14) {
  const n = A.liesGanz(Buffer.from(dg14));
  if (n.tag !== 0x6e) throw new Error('DG14: Tag 6E erwartet');
  const set = n.kinder()[0];
  let aaHash = null, aaSig = null, caVar = false;
  for (const si of set.kinder()) {
    const k = si.kinder();
    const o = A.oidLies(k[0]);
    if (o.startsWith(OID_CA_PREFIX)) caVar = true;
    if (o === OID_AA_INFO && k[2]) {
      aaSig = A.oidLies(k[2]);
      aaHash = P.SIG[aaSig] ? P.SIG[aaSig].hash : null;
    }
  }
  return { aaHash, aaSig, caVar };
}

/** DG15 (Tag 6F) → KeyObject */
function dg15Schluessel(dg15) {
  const n = A.liesGanz(Buffer.from(dg15));
  if (n.tag !== 0x6f) throw new Error('DG15: Tag 6F erwartet');
  return P.oeffentlicherSchluessel(n.kinder()[0].raw);
}

// ISO/IEC 9796-2 Trailer (zweites Byte vor 0xCC) → Hash
const ISO_TRAILER = { 0x33: 'sha1', 0x34: 'sha256', 0x35: 'sha512', 0x36: 'sha384', 0x38: 'sha224' };

/** RSA-AA: ISO/IEC 9796-2 Signaturschema 1 mit Nachrichtenrückgewinnung, M2 = Nonce. */
function aaRsa(schluessel, imza, nonce) {
  const jwk = schluessel.export({ format: 'jwk' });
  const n = BigInt('0x' + Buffer.from(jwk.n, 'base64url').toString('hex'));
  const kLen = Buffer.from(jwk.n, 'base64url').length;
  if (imza.length !== kLen) return false;
  let m;
  try { m = crypto.publicDecrypt({ key: schluessel, padding: crypto.constants.RSA_NO_PADDING }, imza); } catch { return false; }
  const versuch = (blk) => {
    if ((blk[0] & 0xc0) !== 0x40) return false;
    const letzt = blk[blk.length - 1];
    let hash, t;
    if (letzt === 0xbc) { hash = 'sha1'; t = 1; }
    else if (letzt === 0xcc) { hash = ISO_TRAILER[blk[blk.length - 2]]; t = 2; }
    else return false;
    if (!hash) return false;
    const hLen = crypto.createHash(hash).digest().length;
    // Nachricht beginnt nach dem ersten Byte mit Nibble 0xA (Ende der Auffüllung)
    let start = 0;
    while (start < blk.length && (blk[start] & 0x0f) !== 0x0a) start++;
    start++;
    const hStart = blk.length - t - hLen;
    if (start > hStart) return false;
    const m1 = blk.subarray(start, hStart);
    const h = blk.subarray(hStart, blk.length - t);
    const teilweise = !!(blk[0] & 0x20);
    const ist = crypto.createHash(hash).update(teilweise ? Buffer.concat([m1, nonce]) : m1).digest();
    if (!crypto.timingSafeEqual(ist, h)) return false;
    return teilweise || m1.equals(nonce);
  };
  if (versuch(m)) return true;
  // Variante min(s, n−s): Block = n − m
  const alt = n - BigInt('0x' + m.toString('hex'));
  if (alt <= 0n) return false;
  const h = alt.toString(16).padStart(kLen * 2, '0');
  return versuch(Buffer.from(h, 'hex'));
}

/** ECDSA-AA: Signatur plain r||s (BSI TR-03111) über den Nonce. */
function aaEcdsa(schluessel, imza, nonce, hash) {
  const hashes = hash ? [hash] : ['sha1', 'sha224', 'sha256', 'sha384', 'sha512'];
  for (const h of hashes) {
    try {
      if (crypto.verify(h, nonce, { key: schluessel, dsaEncoding: 'ieee-p1363' }, imza)) return true;
    } catch { /* nächster Hash */ }
  }
  return false;
}

const b64 = (s, ad, max) => {
  if (s === null || s === undefined || s === '') return null;
  if (typeof s !== 'string' || !/^[A-Za-z0-9+/=_-]+$/.test(s.replace(/\s/g, ''))) throw new Error(`${ad}: Base64 ungültig`);
  const b = Buffer.from(s.replace(/\s/g, '').replace(/-/g, '+').replace(/_/g, '/'), 'base64');
  if (!b.length) return null;
  if (b.length > max) throw new Error(`${ad}: zu groß`);
  return b;
};
const GRENZEN = { sod: 64 * 1024, dg1: 2048, dg14: 16 * 1024, dg15: 8 * 1024, aa_imza: 2048 };

/** Base64-Felder des Vertrags dekodieren (wirft bei kaputten/zu großen Feldern). */
function girdiCoz(govde) {
  const g = govde || {};
  return {
    sod: b64(g.sod, 'sod', GRENZEN.sod),
    dg1: b64(g.dg1, 'dg1', GRENZEN.dg1),
    dg14: b64(g.dg14, 'dg14', GRENZEN.dg14),
    dg15: b64(g.dg15, 'dg15', GRENZEN.dg15),
    aa_imza: b64(g.aa_imza, 'aa_imza', GRENZEN.aa_imza),
  };
}

/**
 * Chipdaten prüfen (ohne Konto-Abgleich).
 * @param {object} g  { sod, dg1, dg14, dg15, aa_imza } als Buffer (dg14/dg15/aa_imza optional)
 * @param {object} o  { nonce: Buffer, ca_sonuc, depo (CSCA-Speicher), simdi }
 * @returns {object}  { kontroller: { hash, sod, csca, klon }, mrz, dsc, csca, aaTuru, klonZorunlu }
 *                    jede Kontrolle { ok, aciklama }
 */
function cipPruefen(g, o = {}) {
  const k = {
    hash: { ok: false, aciklama: '' },
    sod: { ok: false, aciklama: '' },
    csca: { ok: false, aciklama: '' },
    klon: { ok: null, aciklama: '' },
  };
  const sonuc = { kontroller: k, mrz: null, dsc: null, csca: null, aaTuru: null, klonZorunlu: false };

  // DG1 lesen
  try {
    sonuc.mrz = mrzZerlege(mrzLies(g.dg1));
  } catch (e) {
    k.hash.aciklama = 'Kimlik verisi (DG1) okunamadı';
  }

  // SOD lesen
  let sd = null, lds = null;
  try {
    sd = P.signedDataLies(g.sod);
    if (sd.eContentType !== P.OID.ldsSecurityObject) throw new Error('kein LDSSecurityObject');
    lds = ldsLies(sd.eContent);
  } catch (e) {
    k.sod.aciklama = 'Çip imza verisi (SOD) okunamadı';
    k.hash.aciklama = k.hash.aciklama || 'Çip imza verisi (SOD) okunamadı';
    k.csca.aciklama = 'Belge sertifikası okunamadı';
    return sonuc;
  }

  // 1) DG-Hashes
  if (sonuc.mrz) {
    const fehler = [];
    const dgPruef = (nr, daten) => {
      const soll = lds.dgs.get(nr);
      if (!soll) { fehler.push(`DG${nr} çip özet listesinde yok`); return; }
      const ist = crypto.createHash(lds.hash).update(daten).digest();
      if (!ist.equals(soll)) fehler.push(`DG${nr} özeti eşleşmiyor`);
    };
    dgPruef(1, g.dg1);
    if (g.dg14) dgPruef(14, g.dg14);
    if (g.dg15) dgPruef(15, g.dg15);
    k.hash = fehler.length
      ? { ok: false, aciklama: fehler.join('; ') }
      : { ok: true, aciklama: `DG1${g.dg14 ? ', DG14' : ''}${g.dg15 ? ', DG15' : ''} özetleri çipteki imzalı listeyle aynı (${lds.hash.toUpperCase()})` };
  }

  // 2) SOD-Signatur
  const s = P.signedDataPruefen(sd);
  sonuc.dsc = s.dsc || null;
  k.sod = s.ok ? { ok: true, aciklama: 'Çip verisi belge sertifikasıyla (DSC) imzalanmış' } : { ok: false, aciklama: s.grund };

  // 3) Kette zum CSCA
  if (!s.dsc) {
    k.csca = { ok: false, aciklama: 'Belge sertifikası (DSC) bulunamadı' };
  } else {
    const z = P.zincirPruefen(s.dsc, o.depo || P.depo(), o.simdi || new Date(), { ulke: sonuc.mrz && sonuc.mrz.ulke, kapali: o.kapali || null });
    sonuc.csca = z.csca || null;
    sonuc.land = z.land || (s.dsc.issuer && s.dsc.issuer.land) || null;
    sonuc.desteklenmiyor = !!z.desteklenmiyor;
    // Diagnose (04.12.2026): öffentliche DSC-Daten loggen und DSC ablegen, wenn die Kette scheitert (keine Personendaten)
    if (!z.ok) {
      try {
        const d = s.dsc;
        console.warn('[kimlik-app] Kette fehlgeschlagen', JSON.stringify({ issuer: d.issuer && d.issuer.teile, subject: d.subject && d.subject.teile, aki: d.aki, serial: d.serial && d.serial.toString('hex'), nb: d.notBefore, na: d.notAfter, alg: d.sigAlg && (d.sigAlg.oid || d.sigAlg), grund: z.grund }));
        const roh = d.der || d.raw;
        if (roh) { const fs = require('fs'); fs.mkdirSync('/var/lib/kapbeni/dsc-diag', { recursive: true }); fs.writeFileSync('/var/lib/kapbeni/dsc-diag/' + P.sha256Hex(roh) + '.der', roh); }
      } catch (e) { console.warn('[kimlik-app] Diagnose fehlgeschlagen', e.message); }
    }
    const crlMetin = z.crl === 'temiz' ? ' · iptal listesinde (CRL) değil' : z.crl === 'yok' ? ' · iptal listesi (CRL) yüklü değil' : '';
    k.csca = z.ok ? { ok: true, aciklama: `${z.land} kök sertifikasına (CSCA) bağlı, süresi geçerli${crlMetin}` } : { ok: false, aciklama: z.grund };
  }

  // 4) Klonschutz: AA mit Server-Nonce, sonst CA-Ergebnis der App („cihazda“)
  let dg14 = null;
  if (g.dg14) { try { dg14 = dg14Lies(g.dg14); } catch { dg14 = null; } }
  const chipHatAA = lds.dgs.has(15);
  const chipHatCA = !!(dg14 && dg14.caVar);
  sonuc.klonZorunlu = chipHatAA || chipHatCA || (lds.dgs.has(14) && !g.dg14);
  if (g.aa_imza && g.dg15 && o.nonce) {
    let ok = false, tur = null;
    try {
      const anahtar = dg15Schluessel(g.dg15);
      if (anahtar.asymmetricKeyType === 'rsa') { tur = 'aa_rsa'; ok = aaRsa(anahtar, g.aa_imza, o.nonce); }
      else if (anahtar.asymmetricKeyType === 'ec') { tur = 'aa_ecdsa'; ok = aaEcdsa(anahtar, g.aa_imza, o.nonce, dg14 && dg14.aaHash); }
    } catch { ok = false; }
    // AA zählt nur, wenn DG15 durch die SOD-Hashes gedeckt ist
    if (ok && k.hash.ok) { sonuc.aaTuru = tur; k.klon = { ok: true, aciklama: 'Aktif kimlik doğrulama (AA) sunucunun tek seferlik koduyla başarılı' }; }
    else k.klon = { ok: false, aciklama: 'Aktif kimlik doğrulama (AA) imzası geçersiz' };
  } else if (o.ca_sonuc === true) {
    sonuc.aaTuru = 'ca_cihazda';
    k.klon = chipHatCA
      ? { ok: true, aciklama: 'Çip kimlik doğrulaması (CA) cihazda yapıldı' }
      : { ok: null, aciklama: 'Çip kimlik doğrulaması (CA) cihazda bildirildi; çipte CA bilgisi bulunamadı' };
  } else if (o.ca_sonuc === false) {
    k.klon = { ok: false, aciklama: 'Çip kimlik doğrulaması (CA) cihazda başarısız' };
  } else {
    k.klon = { ok: null, aciklama: sonuc.klonZorunlu ? 'Çip klon korumasını destekliyor ama kontrol yapılmadı' : 'Çip klon korumasını desteklemiyor' };
  }
  return sonuc;
}

module.exports = { mrzLies, mrzZerlege, tcknSuche, ldsLies, dg14Lies, dg15Schluessel, aaRsa, aaEcdsa, girdiCoz, cipPruefen, GRENZEN };
