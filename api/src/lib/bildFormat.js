// ════════════════════════════════════════════════════════════════════════════
//  Bildformate erkennen und lesbar machen (YZ-Test Y3, 07.12.2026).
//  - Erkennung über die ersten Bytes, nicht über den mitgeschickten MIME-Typ
//    (Android liefert bei Inhalten aus der Systemauswahl teils keinen oder einen falschen Typ).
//  - AVIF liest sharp selbst (libheif mit aom).
//  - HEIC/HEIF (iPhone, manche Android-Kameras) kann das sharp-Bundle nicht lesen (kein HEVC-Decoder).
//    Dafür ImageMagick `convert` (System-libheif mit libde265) als eigener Prozess mit Zeitgrenze.
//  Nichts wird gespeichert; Ein- und Ausgabe nur im Speicher (stdin/stdout).
// ════════════════════════════════════════════════════════════════════════════
const { spawn } = require('child_process');
const sharp = require('sharp');

const HEIC_MARKEN = new Set(['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'hevm', 'hevs', 'mif1', 'msf1']);
const AVIF_MARKEN = new Set(['avif', 'avis']);
const MIME = { jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif', heic: 'image/heic' };
// Typen, die die İlan-Route annimmt (der Inhalt wird trotzdem über die Bytes geprüft)
const ERLAUBTE_TYPEN = new Set([...Object.values(MIME), 'image/jpg', 'image/heif', 'image/heic-sequence', 'image/heif-sequence', 'application/octet-stream', '']);

/** Format aus den ersten Bytes: 'jpeg' | 'png' | 'webp' | 'gif' | 'avif' | 'heic' | null */
function formatErkennen(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpeg';
  if (buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  if (buf.toString('ascii', 0, 4) === 'GIF8') return 'gif';
  if (buf.toString('ascii', 4, 8) === 'ftyp') {
    // Hauptmarke + kompatible Marken der ftyp-Box lesen; AVIF hat Vorrang (mif1 steht in beiden)
    const len = Math.min(buf.readUInt32BE(0), buf.length, 64);
    const marken = [buf.toString('ascii', 8, 12)];
    for (let i = 16; i + 4 <= len; i += 4) marken.push(buf.toString('ascii', i, i + 4));
    if (marken.some((m) => AVIF_MARKEN.has(m))) return 'avif';
    if (marken.some((m) => HEIC_MARKEN.has(m))) return 'heic';
  }
  return null;
}

/** HEIC → JPEG über ImageMagick (stdin → stdout), höchstens 4000 px, ohne Metadaten, mit Zeitgrenze. */
function heicZuJpeg(buf, { zeitMs = 20000, kante = 4000 } = {}) {
  return new Promise((ok, fehler) => {
    const p = spawn('convert', ['heic:-', '-auto-orient', '-resize', `${kante}x${kante}>`, '-strip', '-quality', '90', 'jpeg:-'], { stdio: ['pipe', 'pipe', 'pipe'] });
    const teile = []; let fehlerText = ''; let fertig = false;
    const zeit = setTimeout(() => { if (!fertig) { fertig = true; p.kill('SIGKILL'); fehler(new Error('heic: Zeitgrenze')); } }, zeitMs);
    p.stdout.on('data', (d) => teile.push(d));
    p.stderr.on('data', (d) => { if (fehlerText.length < 500) fehlerText += d; });
    p.on('error', (e) => { if (!fertig) { fertig = true; clearTimeout(zeit); fehler(e); } });
    p.on('close', (code) => {
      if (fertig) return;
      fertig = true; clearTimeout(zeit);
      const aus = Buffer.concat(teile);
      if (code !== 0 || formatErkennen(aus) !== 'jpeg') return fehler(new Error(`heic: convert ${code} ${fehlerText.trim().slice(0, 200)}`));
      ok(aus);
    });
    p.stdin.on('error', () => {});   // convert kann stdin früh schließen; Fehler kommt dann über close
    p.stdin.end(buf);
  });
}

/**
 * Puffer so umformen, dass sharp ihn lesen kann. HEIC → JPEG, alles andere unverändert.
 * Rückgabe { buffer, format, mime, umgewandelt }. Wirft bei unbekanntem Format oder Umwandlungsfehler.
 */
async function lesbarMachen(buf) {
  const format = formatErkennen(buf);
  if (!format) throw Object.assign(new Error('unbekanntes Bildformat'), { kod: 'format' });
  if (format !== 'heic') return { buffer: buf, format, mime: MIME[format], umgewandelt: false };
  const jpeg = await heicZuJpeg(buf);
  return { buffer: jpeg, format: 'jpeg', mime: MIME.jpeg, umgewandelt: true, quelle: 'heic' };
}

/**
 * Für Geräte, die ein Format nicht selbst öffnen können (HEIC in Android-WebView, AVIF in alten WebViews):
 * beliebiges unterstütztes Bild → JPEG (EXIF-Drehung angewendet, Metadaten weg, längste Kante ≤ kante).
 */
async function alsJpeg(buf, { kante = 2560, qualitaet = 88 } = {}) {
  const l = await lesbarMachen(buf);
  return sharp(l.buffer, { failOn: 'error' }).rotate()
    .resize(kante, kante, { fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: qualitaet, mozjpeg: true }).toBuffer();
}

module.exports = { formatErkennen, lesbarMachen, heicZuJpeg, alsJpeg, ERLAUBTE_TYPEN, MIME };
