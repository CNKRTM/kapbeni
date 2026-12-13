// ════════════════════════════════════════════════════════════════════════════
//  Eigene „ÖRNEK“-Bilder für Muster-İlanlar (Fix 23, ausgelagert in Fix 25, 13.12.2026)
//
//  Alle Seed-Skripte, die Muster-İlanlar mit Fotos anlegen (seed-testkunden.js, testilan-fotolar.js,
//  ornek-ilanlar.js) und das Austausch-Skript ornek-gorsel-yenile.js erzeugen ihre Bilder hier.
//  Keine fremden Fotos, kein Download: ruhige Fläche, Pille „ÖRNEK“, Titel der İlan,
//  Hinweis „Örnek görsel · gerçek ürün fotoğrafı değildir“. Das Kap-Beni-Zeichen setzt danach
//  bild.bildVarianten() auf die _lg-Variante.
//
//  Dateinamen-Regel: /uploads/ilanlar/<uuid>_ornek<n>_lg.webp (+ _sm.webp). Daran erkennt der
//  Fix-23-Test die eigenen Musterbilder.
// ════════════════════════════════════════════════════════════════════════════
const sharp = require('sharp');

// Diese Konten werden von Muster-Skripten nie angefasst (feste Regel), auch wenn ein Merker falsch stünde
const KORUNAN = Object.freeze([1, 547, 548]);

// Ruhige Flächen aus der Kap-Beni-Welt (hell, kein Markenrot als Fläche)
const FARBEN = [['#F4F1EC', '#1F2937'], ['#EEF2F6', '#1F2937'], ['#F3EFF5', '#1F2937'], ['#EEF5F0', '#1F2937'], ['#F7F2E8', '#1F2937']];

// Fester Wortlaut auf dem Bild (Türkisch, Bildinhalt wird nicht übersetzt)
const HINWEIS = 'Örnek görsel · gerçek ürün fotoğrafı değildir';
// Satz für die Beschreibung von Seed-İlanlar (ersetzt den früheren Quellenhinweis auf Fremdfotos)
const ACIKLAMA_GORSEL = 'Görsel örnek görseldir, gerçek ürün fotoğrafı değildir.';

const xml = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Titel in höchstens zwei Zeilen à ~26 Zeichen umbrechen. */
function zeilen(text) {
  const w = String(text || '').trim().split(/\s+/).filter(Boolean);
  const out = [''];
  for (const x of w) {
    const z = out[out.length - 1];
    if ((z + ' ' + x).trim().length <= 26) out[out.length - 1] = (z + ' ' + x).trim();
    else if (out.length < 2) out.push(x.slice(0, 26));
    else { out[1] = (out[1].slice(0, 23) + '…'); break; }
  }
  return out.filter(Boolean);
}

/** SVG des Musterbilds 1200×900. tohum (z. B. İlan-Id) wählt die Fläche, nr = Fotoplatz ab 0. */
function musterSvg(baslik, nr = 0, tohum = 0) {
  const [bg, ink] = FARBEN[Math.abs((Number(tohum) || 0) + nr) % FARBEN.length];
  const z = zeilen(baslik);
  const y0 = z.length > 1 ? 400 : 440;
  const titel = z.map((t, i) => `<text x="600" y="${y0 + i * 78}" text-anchor="middle" font-family="DejaVu Sans, sans-serif" font-size="62" font-weight="700" fill="${ink}">${xml(t)}</text>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="900" viewBox="0 0 1200 900">
  <rect width="1200" height="900" fill="${bg}"/>
  <rect x="90" y="120" width="1020" height="660" rx="44" fill="#ffffff" stroke="#E5E7EB" stroke-width="4"/>
  <rect x="470" y="200" width="260" height="70" rx="35" fill="#1F2937"/>
  <text x="600" y="247" text-anchor="middle" font-family="DejaVu Sans, sans-serif" font-size="34" font-weight="700" fill="#ffffff">ÖRNEK</text>
  ${titel}
  <text x="600" y="640" text-anchor="middle" font-family="DejaVu Sans, sans-serif" font-size="34" fill="#6B7280">${HINWEIS}</text>
  <text x="600" y="700" text-anchor="middle" font-family="DejaVu Sans, sans-serif" font-size="30" fill="#9CA3AF">Fotoğraf ${nr + 1}</text>
</svg>`;
}

/** Musterbild als PNG-Puffer (Eingang für bild.bildVarianten oder den normalen Upload). */
async function musterbild(baslik, nr = 0, tohum = 0) {
  return sharp(Buffer.from(musterSvg(baslik, nr, tohum))).png().toBuffer();
}

/** Dateiname der _lg-Variante nach der Örnek-Regel. */
const dosyaAdi = (uuid, nr) => `${uuid}_ornek${nr}_lg.webp`;

module.exports = { KORUNAN, FARBEN, HINWEIS, ACIKLAMA_GORSEL, zeilen, musterSvg, musterbild, dosyaAdi };
