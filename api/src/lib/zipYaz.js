// ════════════════════════════════════════════════════════════════════════════
//  Kleiner ZIP-Schreiber (Fix 22, „İlanlarımı indir“) – ohne Fremdpaket.
//
//  Warum selbst: Auf dem Server gibt es weder `zip` noch ein ZIP-Paket in node_modules, und Node 20 hat
//  noch kein zlib.crc32. Der Export braucht nur das Nötigste:
//    - Einträge nacheinander in eine Datei schreiben (kein ganzes Archiv im Speicher),
//    - Text (JSON/CSV) mit Deflate, Bilder (JPEG) gespeichert (Methode 0, JPEG ist schon komprimiert),
//    - Dateinamen in UTF-8 (Flag-Bit 11), damit „İlan“, „ş“, „ğ“ in Windows/macOS/Android richtig erscheinen.
//  Kein ZIP64: ein Archiv darf höchstens ~4 GB und 65 535 Einträge haben (der Export bleibt weit darunter,
//  lib/ilanDisaAktarim.js prüft die Grenzen).
// ════════════════════════════════════════════════════════════════════════════
const fs = require('fs');
const zlib = require('zlib');

const CRC_TABELLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

/** CRC-32 (IEEE) eines Puffers. */
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABELLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Datum → DOS-Zeit/-Datum (Ortszeit des Servers, Auflösung 2 s). */
function dosZeit(d = new Date()) {
  const jahr = Math.max(1980, d.getFullYear());
  return {
    zeit: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    datum: ((jahr - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

const MAX_EINTRAEGE = 65000;
const MAX_GROESSE = 0xfff00000;   // knapp unter 4 GB (ohne ZIP64)

class ZipYazici {
  /** @param {string} dateiPfad Zieldatei (wird angelegt, Rechte 0600) */
  constructor(dateiPfad) {
    this.fd = fs.openSync(dateiPfad, 'w', 0o600);
    this.pos = 0;
    this.eintraege = [];
    this.zeit = dosZeit();
  }

  _schreib(buf) {
    let off = 0;
    while (off < buf.length) off += fs.writeSync(this.fd, buf, off, buf.length - off);
    this.pos += buf.length;
  }

  /**
   * Eintrag hinzufügen.
   * @param {string} name Pfad im Archiv mit „/“ (z. B. „ilanlar/123-Kahve/foto-01.jpg“)
   * @param {Buffer|string} inhalt
   * @param {{ sikistir?: boolean }} opt sikistir=true → Deflate (für Text), sonst gespeichert
   */
  ekle(name, inhalt, { sikistir = false } = {}) {
    if (this.eintraege.length >= MAX_EINTRAEGE) throw new Error('zip: zu viele Einträge');
    const veri = Buffer.isBuffer(inhalt) ? inhalt : Buffer.from(String(inhalt), 'utf8');
    const ad = Buffer.from(String(name).split(String.fromCharCode(92)).join('/').replace(/^\/+/, ''), 'utf8');
    if (!ad.length || ad.length > 0xffff) throw new Error('zip: ungültiger Name');
    const crc = crc32(veri);
    let yontem = 0; let govde = veri;
    if (sikistir && veri.length > 64) {
      const d = zlib.deflateRawSync(veri, { level: 6 });
      if (d.length < veri.length) { yontem = 8; govde = d; }
    }
    if (this.pos + 30 + ad.length + govde.length > MAX_GROESSE) throw new Error('zip: Archiv zu groß');
    const kopf = Buffer.alloc(30);
    kopf.writeUInt32LE(0x04034b50, 0);
    kopf.writeUInt16LE(20, 4);              // benötigte Version 2.0
    kopf.writeUInt16LE(0x0800, 6);          // Bit 11: Namen in UTF-8
    kopf.writeUInt16LE(yontem, 8);
    kopf.writeUInt16LE(this.zeit.zeit, 10);
    kopf.writeUInt16LE(this.zeit.datum, 12);
    kopf.writeUInt32LE(crc, 14);
    kopf.writeUInt32LE(govde.length, 18);
    kopf.writeUInt32LE(veri.length, 22);
    kopf.writeUInt16LE(ad.length, 26);
    kopf.writeUInt16LE(0, 28);
    const offset = this.pos;
    this._schreib(kopf); this._schreib(ad); this._schreib(govde);
    this.eintraege.push({ ad, crc, yontem, gLen: govde.length, vLen: veri.length, offset });
  }

  /** Zentralverzeichnis schreiben und Datei schließen. Rückgabe: Dateigröße in Byte. */
  bitir() {
    const cdBasla = this.pos;
    for (const e of this.eintraege) {
      const k = Buffer.alloc(46);
      k.writeUInt32LE(0x02014b50, 0);
      k.writeUInt16LE(20, 4);               // erstellt mit 2.0
      k.writeUInt16LE(20, 6);
      k.writeUInt16LE(0x0800, 8);
      k.writeUInt16LE(e.yontem, 10);
      k.writeUInt16LE(this.zeit.zeit, 12);
      k.writeUInt16LE(this.zeit.datum, 14);
      k.writeUInt32LE(e.crc, 16);
      k.writeUInt32LE(e.gLen, 20);
      k.writeUInt32LE(e.vLen, 24);
      k.writeUInt16LE(e.ad.length, 28);
      // Extra 0, Kommentar 0, Disk 0, interne Attribute 0, externe Attribute 0
      k.writeUInt32LE(e.offset, 42);
      this._schreib(k); this._schreib(e.ad);
    }
    const cdGroesse = this.pos - cdBasla;
    const ende = Buffer.alloc(22);
    ende.writeUInt32LE(0x06054b50, 0);
    ende.writeUInt16LE(this.eintraege.length, 8);
    ende.writeUInt16LE(this.eintraege.length, 10);
    ende.writeUInt32LE(cdGroesse, 12);
    ende.writeUInt32LE(cdBasla, 16);
    this._schreib(ende);
    fs.closeSync(this.fd); this.fd = null;
    return this.pos;
  }

  /** Bei Fehlern: Datei schließen (der Aufrufer löscht sie). */
  iptal() { if (this.fd != null) { try { fs.closeSync(this.fd); } catch { /* egal */ } this.fd = null; } }
}

/** Minimaler Leser für Tests: Liste der Einträge { ad, veri } (prüft CRC). */
function zipOku(buf) {
  const ende = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (ende < 0) throw new Error('zip: kein Endsatz');
  const anz = buf.readUInt16LE(ende + 10); let p = buf.readUInt32LE(ende + 16);
  const liste = [];
  for (let i = 0; i < anz; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('zip: Zentralverzeichnis defekt');
    const yontem = buf.readUInt16LE(p + 10); const crc = buf.readUInt32LE(p + 16);
    const gLen = buf.readUInt32LE(p + 20); const nLen = buf.readUInt16LE(p + 28);
    const eLen = buf.readUInt16LE(p + 30); const cLen = buf.readUInt16LE(p + 32);
    const flags = buf.readUInt16LE(p + 8); const off = buf.readUInt32LE(p + 42);
    const ad = buf.slice(p + 46, p + 46 + nLen).toString('utf8');
    const lnLen = buf.readUInt16LE(off + 26); const leLen = buf.readUInt16LE(off + 28);
    const roh = buf.slice(off + 30 + lnLen + leLen, off + 30 + lnLen + leLen + gLen);
    const veri = yontem === 8 ? zlib.inflateRawSync(roh) : roh;
    if (crc32(veri) !== crc) throw new Error('zip: CRC falsch bei ' + ad);
    liste.push({ ad, veri, yontem, utf8: !!(flags & 0x0800) });
    p += 46 + nLen + eLen + cLen;
  }
  return liste;
}

module.exports = { ZipYazici, crc32, zipOku };
