// ════════════════════════════════════════════════════════════════════════════
//  Händler-Import: Dateien lesen (CSV/TSV, XLSX, XML-Feed, ZIP mit Tabelle + Bildern). Ohne Fremdpaket.
//  Ergebnis: { bicim, basliklar:[…], satirlar:[{Spalte: Text}], bilder: Map(name → Buffer) }.
//  Schutz: Größen-/Zeilengrenzen, ZIP-Bombe (maxOutputLength), XML ohne DTD/externe Entities (eigener Leser
//  kennt nur die fünf Standard-Entities und Zeichennummern).
// ════════════════════════════════════════════════════════════════════════════
const zlib = require('zlib');
const MAX_ZEILEN = 5000, MAX_SPALTEN = 200, MAX_ZELLE = 20000;
const MAX_TEXT = 40 * 1024 * 1024, MAX_BILD = 10 * 1024 * 1024, MAX_ZIP = 200 * 1024 * 1024;

class OkuHatasi extends Error { constructor(kod) { super(kod); this.kod = kod; } }

/** Kodierung: BOM → UTF-16 ohne BOM → UTF-8 → Windows-1254 (türkisches Excel) */
function metinCoz(b) {
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b.subarray(2));
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b.subarray(2));
  if (b.length > 4 && b[1] === 0 && b[3] === 0) return new TextDecoder('utf-16le').decode(b);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b).replace(/^\uFEFF/, ''); }
  catch { return new TextDecoder('windows-1254').decode(b); }
}

function trennerBul(text) {
  const kopf = text.slice(0, 20000); const z = { ',': 0, ';': 0, '\t': 0, '|': 0 };
  let inQ = false;
  for (const c of kopf) { if (c === '"') inQ = !inQ; else if (!inQ) { if (c === '\n') break; if (c in z) z[c]++; } }
  return Object.entries(z).sort((a, b) => b[1] - a[1])[0][1] ? Object.entries(z).sort((a, b) => b[1] - a[1])[0][0] : ',';
}
function csvOku(text) {
  let tr = null;
  const sep = /^sep=(.)\r?\n/i.exec(text); if (sep) { tr = sep[1]; text = text.slice(sep[0].length); }
  tr = tr || trennerBul(text);
  const out = []; let zeile = [], feld = '', q = false;
  const fertig = () => { zeile.push(feld); feld = ''; if (zeile.some((x) => x.trim() !== '')) out.push(zeile); zeile = []; };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { feld += '"'; i++; } else q = false; } else feld += c; continue; }
    if (c === '"' && feld.trim() === '') { q = true; feld = ''; }
    else if (c === tr) { zeile.push(feld); feld = ''; }
    else if (c === '\n') { fertig(); if (out.length > MAX_ZEILEN + 1) throw new OkuHatasi('COK_SATIR'); }
    else if (c !== '\r') feld += c;
  }
  if (feld || zeile.length) fertig();
  return out;
}

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const xmlText = (s) => String(s).replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) => {
  if (e[0] === '#') { const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ''; }
  return ENT[e.toLowerCase()] ?? m;
});

/** ZIP lesen: Map(name → () => Buffer), Verzeichnis am Ende der Datei. */
function zipOku(b) {
  let e = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) if (b.readUInt32LE(i) === 0x06054b50) { e = i; break; }
  if (e < 0) throw new OkuHatasi('ZIP_BOZUK');
  const n = b.readUInt16LE(e + 10); let p = b.readUInt32LE(e + 16); const m = new Map(); let summe = 0;
  for (let i = 0; i < n; i++) {
    if (p + 46 > b.length || b.readUInt32LE(p) !== 0x02014b50) throw new OkuHatasi('ZIP_BOZUK');
    const flag = b.readUInt16LE(p + 8), art = b.readUInt16LE(p + 10), klein = b.readUInt32LE(p + 20), gross = b.readUInt32LE(p + 24);
    const nl = b.readUInt16LE(p + 28), xl = b.readUInt16LE(p + 30), cl = b.readUInt16LE(p + 32), lo = b.readUInt32LE(p + 42);
    const name = b.toString('utf8', p + 46, p + 46 + nl); p += 46 + nl + xl + cl;
    if (name.endsWith('/') || name.startsWith('__MACOSX')) continue;
    if (flag & 1) throw new OkuHatasi('ZIP_SIFRELI');
    summe += gross; if (summe > MAX_ZIP * 2) throw new OkuHatasi('ZIP_BUYUK');
    m.set(name, (max = MAX_TEXT) => {
      if (gross > max || lo + 30 > b.length) throw new OkuHatasi('ZIP_BUYUK');
      const s = lo + 30 + b.readUInt16LE(lo + 26) + b.readUInt16LE(lo + 28); const d = b.subarray(s, s + klein);
      if (art === 0) return Buffer.from(d);
      if (art !== 8) throw new OkuHatasi('ZIP_BOZUK');
      try { return zlib.inflateRawSync(d, { maxOutputLength: max }); } catch { throw new OkuHatasi('ZIP_BOZUK'); }
    });
  }
  return m;
}

const spalteNr = (ref) => { let n = 0; for (const c of ref.replace(/\d/g, '')) n = n * 26 + c.charCodeAt(0) - 64; return n - 1; };
function xlsxOku(z) {
  const lies = (n) => (z.has(n) ? z.get(n)().toString('utf8') : '');
  const tTexte = (s) => [...s.replace(/<(?:\w+:)?rPh[\s\S]*?<\/(?:\w+:)?rPh>/g, '').matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g)].map((m) => xmlText(m[1])).join('');
  const shared = [...lies('xl/sharedStrings.xml').matchAll(/<(?:\w+:)?si>([\s\S]*?)<\/(?:\w+:)?si>/g)].map((m) => tTexte(m[1]));
  // erstes Blatt laut workbook, sonst das erste vorhandene
  let blatt = null;
  const rid = /<(?:\w+:)?sheet\s[^>]*r:id="([^"]+)"/.exec(lies('xl/workbook.xml'));
  if (rid) { const rel = [...lies('xl/_rels/workbook.xml.rels').matchAll(/<Relationship\s[^>]*>/g)].map((m) => m[0]).find((r) => r.includes(`Id="${rid[1]}"`));
    const t = rel && /Target="([^"]+)"/.exec(rel); if (t) blatt = t[1].startsWith('/') ? t[1].slice(1) : 'xl/' + t[1]; }
  if (!blatt || !z.has(blatt)) blatt = [...z.keys()].filter((k) => /^xl\/worksheets\/[^/]+\.xml$/.test(k)).sort()[0];
  if (!blatt) throw new OkuHatasi('XLSX_BOZUK');
  const out = [];
  for (const r of lies(blatt).matchAll(/<(?:\w+:)?row[\s>][\s\S]*?<\/(?:\w+:)?row>/g)) {
    const zeile = []; let naechste = 0;
    for (const c of r[0].matchAll(/<(?:\w+:)?c(\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
      const at = c[1] || '', ref = /\br="([A-Z]+\d+)"/.exec(at), i = ref ? spalteNr(ref[1]) : naechste; naechste = i + 1;
      if (i >= MAX_SPALTEN) continue;
      const typ = (/\bt="(\w+)"/.exec(at) || [])[1], v = /<(?:\w+:)?v[^>]*>([\s\S]*?)<\/(?:\w+:)?v>/.exec(c[2] || '');
      let w = typ === 's' ? shared[Number(v?.[1])] ?? '' : typ === 'inlineStr' ? tTexte(c[2] || '') : typ === 'e' ? '' : xmlText(v?.[1] ?? '');
      if (!typ && /^-?\d+(\.\d+)?E[+-]?\d+$/i.test(w)) w = String(Number(w));   // Barcodes: 8.69E+12
      else if (!typ && /^\d+\.\d{6,}$/.test(w)) w = String(Math.round(Number(w) * 100) / 100);   // 129.90000000000001
      zeile[i] = w;
    }
    const voll = Array.from(zeile, (x) => x ?? '');
    if (voll.some((x) => String(x).trim())) out.push(voll);
    if (out.length > MAX_ZEILEN + 1) throw new OkuHatasi('COK_SATIR');
  }
  return out;
}

/** Feed: wiederholtes Produkt-Element (item, entry, product, urun …) → flache Felder; gleiche Namen mit „|“ verbunden. */
function xmlOku(text) {
  if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw new OkuHatasi('XML_DTD');
  const kand = ['item', 'entry', 'product', 'urun', 'Product', 'Urun', 'URUN', 'Item', 'PRODUCT'];
  const tag = kand.find((k) => new RegExp(`<${k}[\\s>]`).test(text));
  if (!tag) throw new OkuHatasi('XML_URUN_YOK');
  const satirlar = []; const auf = new RegExp(`<${tag}[\\s>]`, 'g'), zu = `</${tag}>`; let m;
  while ((m = auf.exec(text))) {
    const ende = text.indexOf(zu, m.index); if (ende < 0) break;
    const start = text.indexOf('>', m.index) + 1; auf.lastIndex = ende + zu.length;
    const s = {};
    // nur Blätter: <a>Text</a> oder CDATA
    for (const f of text.slice(start, ende).matchAll(/<([\w:.-]+)(?:\s[^>]*)?>\s*(?:<!\[CDATA\[([\s\S]*?)\]\]>|([^<]*))\s*<\/\1>/g)) {
      const n = f[1].replace(/^\w+:/, ''), w = (f[2] !== undefined ? f[2] : xmlText(f[3])).trim(); if (!w) continue;
      s[n] = s[n] ? s[n] + '|' + w : w;
    }
    if (Object.keys(s).length) satirlar.push(s);
    if (satirlar.length > MAX_ZEILEN) throw new OkuHatasi('COK_SATIR');
  }
  return satirlar;
}

function tabelle(zeilen) {
  if (zeilen.length < 2) throw new OkuHatasi('BOS');
  // Kopfzeile: erste der ersten 10 Zeilen mit den meisten gefüllten Textzellen (manche Exporte haben Titelzeilen davor)
  let k = 0, best = -1;
  zeilen.slice(0, 10).forEach((z, i) => { const n = z.filter((x) => /\p{L}/u.test(x) && String(x).length < 80).length; if (n > best * 1.5 && n > best) { best = n; k = i; } });
  const gesehen = new Map();
  const basliklar = zeilen[k].slice(0, MAX_SPALTEN).map((x, i) => { let n = String(x || '').replace(/\s+/g, ' ').trim().slice(0, 100) || `Sütun ${i + 1}`;
    const c = (gesehen.get(n) || 0) + 1; gesehen.set(n, c); if (c > 1) n += ` (${c})`; return n; });
  const satirlar = zeilen.slice(k + 1).map((z) => Object.fromEntries(basliklar.map((h, i) => [h, String(z[i] ?? '').slice(0, MAX_ZELLE).trim()]).filter(([, w]) => w)));
  return { basliklar, satirlar: satirlar.filter((s) => Object.keys(s).length) };
}

function oku(puffer, name = '') {
  const bilder = new Map();
  const einzel = (b, n) => {
    if (b.length > 4 && b.readUInt32BE(0) === 0xd0cf11e0) throw new OkuHatasi('XLS_ESKI');
    if (b.length > 4 && b.readUInt32LE(0) === 0x04034b50) {
      const z = zipOku(b);
      if ([...z.keys()].some((k) => k.startsWith('xl/'))) return { bicim: 'xlsx', ...tabelle(xlsxOku(z)) };
      // ZIP mit Tabelle + Bildern
      const tab = [...z.keys()].filter((k) => /\.(csv|tsv|txt|xlsx|xml)$/i.test(k)).sort((a, c) => a.split('/').length - c.split('/').length || (/\.txt$/i.test(a) ? 1 : 0) - (/\.txt$/i.test(c) ? 1 : 0))[0];
      if (!tab || n === '(iç)') throw new OkuHatasi('ZIP_TABLO_YOK');
      for (const [k, f] of z) if (/\.(jpe?g|png|webp)$/i.test(k) && bilder.size < 3000) bilder.set(k, () => f(MAX_BILD));
      return einzel(z.get(tab)(), '(iç)');
    }
    if (b.length > MAX_TEXT) throw new OkuHatasi('BUYUK');
    if (b.subarray(0, 4).toString() === '%PDF') throw new OkuHatasi('BICIM');
    const text = metinCoz(b);
    if (text.includes('\0')) throw new OkuHatasi('BICIM');
    if (/^\s*<(\?xml|rss|feed|[A-Za-z]+)/.test(text)) {
      const s = xmlOku(text); if (!s.length) throw new OkuHatasi('BOS');
      return { bicim: 'xml', basliklar: [...new Set(s.flatMap((x) => Object.keys(x)))].slice(0, MAX_SPALTEN), satirlar: s };
    }
    return { bicim: 'csv', ...tabelle(csvOku(text)) };
  };
  const r = einzel(puffer, name);
  if (!r.satirlar.length) throw new OkuHatasi('BOS');
  if (r.satirlar.length > MAX_ZEILEN) throw new OkuHatasi('COK_SATIR');
  return { ...r, bilder };
}
module.exports = { oku, OkuHatasi, MAX_ZEILEN, MAX_BILD, csvOku, metinCoz };
