// ════════════════════════════════════════════════════════════════════════════
//  Kleiner ASN.1-Leser/-Schreiber (DER, beim Lesen auch BER mit unbestimmter Länge)
//  für die Chipdaten der Kimlik-Kontrolle (SOD/CMS, X.509, DG1/DG14/DG15).
//  Bewusst ohne Fremdpaket: Node-crypto übernimmt die Kryptografie (auch Brainpool),
//  hier wird nur zerlegt und zusammengesetzt.
// ════════════════════════════════════════════════════════════════════════════

class Asn1Fehler extends Error {}

/**
 * Liest ein TLV-Element ab `off`.
 * Rückgabe: { tag (alle Tag-Bytes als Zahl, z. B. 0x5F1F), cls, cons, num, start, hdr, len, end,
 *             raw (ganzes Element), value (Inhalt), kinder() }
 */
function lies(buf, off = 0, ende = buf.length) {
  if (off >= ende) throw new Asn1Fehler('ASN.1: unerwartetes Ende');
  const start = off;
  let b = buf[off++];
  const cls = b >> 6, cons = !!(b & 0x20);
  let tag = b, num = b & 0x1f;
  if (num === 0x1f) {
    // Tag mit mehreren Bytes (z. B. 5F1F, 7F21)
    num = 0;
    let n = 0;
    do {
      if (off >= ende || ++n > 4) throw new Asn1Fehler('ASN.1: Tag zu lang');
      b = buf[off++];
      tag = tag * 256 + b;
      num = num * 128 + (b & 0x7f);
    } while (b & 0x80);
  }
  if (off >= ende) throw new Asn1Fehler('ASN.1: Länge fehlt');
  let len = buf[off++];
  let unbestimmt = false;
  if (len === 0x80) {
    if (!cons) throw new Asn1Fehler('ASN.1: unbestimmte Länge bei einfachem Typ');
    unbestimmt = true;
  } else if (len & 0x80) {
    const n = len & 0x7f;
    if (n > 4 || off + n > ende) throw new Asn1Fehler('ASN.1: Länge ungültig');
    len = 0;
    for (let i = 0; i < n; i++) len = len * 256 + buf[off++];
  }
  const hdr = off - start;
  let end;
  if (unbestimmt) {
    // Kinder lesen bis 00 00
    let p = off;
    for (;;) {
      if (p + 2 > ende) throw new Asn1Fehler('ASN.1: Ende-Kennung fehlt');
      if (buf[p] === 0 && buf[p + 1] === 0) { end = p + 2; break; }
      p = lies(buf, p, ende).end;
    }
    len = end - 2 - off;
  } else {
    end = off + len;
    if (end > ende) throw new Asn1Fehler('ASN.1: Länge über Datenende');
  }
  const value = buf.subarray(off, off + len);
  const knoten = {
    tag, cls, cons, num, start, hdr, len, end, unbestimmt,
    raw: buf.subarray(start, end),
    value,
    _kinder: null,
    kinder() {
      if (!this.cons) throw new Asn1Fehler('ASN.1: einfacher Typ hat keine Kinder');
      if (!this._kinder) {
        const k = [];
        let p = 0;
        while (p < value.length) {
          const c = lies(value, p);
          k.push(c);
          p = c.end;
        }
        this._kinder = k;
      }
      return this._kinder;
    },
  };
  return knoten;
}

/** Liest genau ein Element, das den ganzen Puffer füllt (Rest = Fehler). */
function liesGanz(buf) {
  const n = lies(buf, 0);
  if (n.end !== buf.length) throw new Asn1Fehler('ASN.1: Daten nach dem Element');
  return n;
}

/** Inhalt eines OCTET STRING (auch BER-zusammengesetzt). */
function oktette(n) {
  if (!n.cons) return Buffer.from(n.value);
  return Buffer.concat(n.kinder().map(oktette));
}

function oidLies(n) {
  if (n.tag !== 0x06) throw new Asn1Fehler('ASN.1: OID erwartet');
  const v = n.value;
  if (!v.length) throw new Asn1Fehler('ASN.1: OID leer');
  const teile = [];
  let x = 0;
  for (let i = 0; i < v.length; i++) {
    x = x * 128 + (v[i] & 0x7f);
    if (!(v[i] & 0x80)) { teile.push(x); x = 0; }
  }
  const erst = teile.shift();
  const a = erst < 40 ? 0 : erst < 80 ? 1 : 2;
  return [a, erst - a * 40, ...teile].join('.');
}

/** INTEGER als Buffer ohne führende Null (Vorzeichen-Byte). */
function intBytes(n) {
  let v = n.value;
  while (v.length > 1 && v[0] === 0) v = v.subarray(1);
  return Buffer.from(v);
}
function intZahl(n) {
  const v = n.value;
  let x = 0;
  for (const b of v) x = x * 256 + b;
  return x;
}

/** BIT STRING-Inhalt ohne das Byte für ungenutzte Bits. */
function bitBytes(n) {
  if (n.tag !== 0x03) throw new Asn1Fehler('ASN.1: BIT STRING erwartet');
  return Buffer.from(n.value.subarray(1));
}

/** UTCTime / GeneralizedTime → Date */
function zeit(n) {
  const s = n.value.toString('latin1');
  let m;
  if (n.tag === 0x17) {
    m = /^(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?Z$/.exec(s);
    if (!m) throw new Asn1Fehler('ASN.1: UTCTime ungültig');
    const yy = Number(m[1]);
    return new Date(Date.UTC(yy < 50 ? 2000 + yy : 1900 + yy, m[2] - 1, m[3], m[4], m[5], m[6] || 0));
  }
  if (n.tag === 0x18) {
    m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?(?:\.\d+)?Z$/.exec(s);
    if (!m) throw new Asn1Fehler('ASN.1: GeneralizedTime ungültig');
    return new Date(Date.UTC(m[1], m[2] - 1, m[3], m[4], m[5], m[6] || 0));
  }
  throw new Asn1Fehler('ASN.1: Zeit erwartet');
}

// ── Schreiben (DER) ─────────────────────────────────────────────────────────
function laenge(n) {
  if (n < 0x80) return Buffer.from([n]);
  const b = [];
  while (n > 0) { b.unshift(n & 0xff); n = Math.floor(n / 256); }
  return Buffer.from([0x80 | b.length, ...b]);
}
/** Element mit Tag (Zahl, ggf. mehrere Bytes) und Inhalt (Buffer oder Liste von Buffern). */
function tlv(tag, inhalt) {
  const v = Array.isArray(inhalt) ? Buffer.concat(inhalt) : Buffer.from(inhalt);
  const t = [];
  let x = tag;
  do { t.unshift(x & 0xff); x = Math.floor(x / 256); } while (x > 0);
  return Buffer.concat([Buffer.from(t), laenge(v.length), v]);
}
const seq = (...k) => tlv(0x30, k);
const set = (...k) => tlv(0x31, k);
const oktet = (b) => tlv(0x04, b);
const nul = () => Buffer.from([0x05, 0x00]);
const bit = (b) => tlv(0x03, [Buffer.from([0]), b]);
const ctx = (nr, inhalt, cons = true) => tlv((cons ? 0xa0 : 0x80) | nr, Array.isArray(inhalt) ? inhalt : [inhalt]);
function int(x) {
  let b;
  if (Buffer.isBuffer(x)) b = Buffer.from(x);
  else {
    const h = BigInt(x).toString(16);
    b = Buffer.from(h.length % 2 ? '0' + h : h, 'hex');
  }
  while (b.length > 1 && b[0] === 0 && !(b[1] & 0x80)) b = b.subarray(1);
  if (b[0] & 0x80) b = Buffer.concat([Buffer.from([0]), b]);
  return tlv(0x02, b);
}
function oid(s) {
  const p = s.split('.').map(Number);
  const teile = [p[0] * 40 + p[1], ...p.slice(2)];
  const out = [];
  for (const x of teile) {
    const g = [];
    let v = x;
    do { g.unshift(v & 0x7f); v = Math.floor(v / 128); } while (v > 0);
    for (let i = 0; i < g.length - 1; i++) g[i] |= 0x80;
    out.push(...g);
  }
  return tlv(0x06, Buffer.from(out));
}
const druckbar = (s) => tlv(0x13, Buffer.from(s, 'latin1'));
const utf8 = (s) => tlv(0x0c, Buffer.from(s, 'utf8'));
function utcZeit(d) {
  const p = (n) => String(n).padStart(2, '0');
  const y = d.getUTCFullYear();
  const s = `${p(y % 100)}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`;
  if (y >= 2050) return tlv(0x18, Buffer.from(String(y) + s.slice(2), 'latin1'));
  return tlv(0x17, Buffer.from(s, 'latin1'));
}

module.exports = {
  Asn1Fehler, lies, liesGanz, oktette, oidLies, intBytes, intZahl, bitBytes, zeit,
  tlv, seq, set, oktet, nul, bit, ctx, int, oid, druckbar, utf8, utcZeit,
};
