// ════════════════════════════════════════════════════════════════════════════
//  Händler-Import: Spalten erkennen (Alias-Tabelle, Recherche 24.12.2026) und Zeilen in Artikel umrechnen.
//  Fremde Plattformen werden in der Oberfläche nie beim Namen genannt; hier stehen nur Spaltennamen.
// ════════════════════════════════════════════════════════════════════════════
const TR = { ı: 'i', ğ: 'g', ü: 'u', ş: 's', ö: 'o', ç: 'c', â: 'a', î: 'i', û: 'u' };
/** Kopf vergleichbar machen (İ/I/ı beachten): nur a–z0–9 */
const kopf = (s) => String(s || '').replace(/[İI]/g, 'i').toLowerCase().normalize('NFC').replace(/[ığüşöçâîû]/g, (c) => TR[c]).normalize('NFKD').replace(/[^a-z0-9]/g, '');

// Reihenfolge = Vorrang. Einträge laufen durch kopf().
const ALIAS = {
  sku: ['sku', 'Variant SKU', 'stockCode', 'Stok Kodu', 'StokKodu', 'Stok kodu (SKU)', 'merchantSku', 'ProductCode', 'Ürün Kodu', 'Artikelnummer', 'g:id', 'id'],
  grup: ['Handle', 'URL handle', 'productMainId', 'item_group_id', 'rootProductStockCode', 'Model Kodu', 'Parent', 'Ebeveyn'],
  baslik: ['baslik', 'title', 'Ürün Adı', 'UrunAdi', 'ProductName', 'product name', 'name', 'İsim', 'label', 'İlan Başlığı', 'Artikelname'],
  aciklama: ['aciklama', 'description', 'Body (HTML)', 'Ürün Açıklaması', 'UrunAciklamasi', 'details', 'detay', 'İlan Açıklaması', 'Short description', 'Kısa açıklama', 'OnYazi'],
  indirimli: ['sale_price', 'İndirimli satış fiyatı', 'INDIRIMLIFIYAT', 'İndirimli Fiyat'],
  fiyat: ['fiyat', 'salePrice', 'price', 'Regular price', 'Normal fiyat', 'Satış Fiyatı', 'SatisFiyati', 'SellingPrice', 'salesPrice', 'price1', 'Variant Price', 'Satılacak Fiyat (KDV Dahil)', "Trendyol'da Satılacak Fiyat (KDV Dahil)", 'Preis'],
  para: ['currency', 'currencyType', 'currencyAbbr', 'PARABIRIMI', 'Para Birimi'],
  adet: ['adet', 'stok_adet', 'quantity', 'stock', 'Stok', 'Ürün Stok Adedi', 'StokAdedi', 'Stok Adedi', 'Stok Miktarı', 'Inventory quantity', 'Variant Inventory Qty', 'stockAmount', 'stockQuantity', 'inventory', 'quantity_to_sell_on_facebook', 'Bestand'],
  durum: ['durum', 'condition', 'Google Shopping / Condition', 'Ürün Durumu', 'Zustand'],
  marka: ['marka', 'brand', 'Vendor', 'Markalar', 'Brands'],
  model: ['model'],
  kategori: ['kategori', 'category.name', 'Categories', 'Kategoriler', 'Product Category', 'product_type', 'KATEGORILER', 'Kategori Adı', 'Kategori İsmi', 'DefaultCategoryPath', 'categoryName', 'google_product_category', 'category', 'Kategorie'],
  gorsel: ['gorseller', 'gorsel', 'images', 'imageUrls', 'Resimler', 'image_link', 'image', 'Image Src', 'Product image URL', 'Görsel Linki', 'Resim', 'Fotoğraflar', 'photos', 'Bilder'],
  gorsel_ek: ['additional_image_link', 'additional_image_links', 'Variant Image'],
  sehir: ['sehir', 'il', 'city'], ilce: ['ilce', 'district'],
  tur: ['Type', 'Tür'],
};
const ZIEL = Object.keys(ALIAS);
const IDX = Object.fromEntries(ZIEL.map((z) => [z, ALIAS[z].map(kopf)]));
const GORSEL_NR = /^(gorsel|resim|image|picture|foto|fotograf|gorsellinki|picturepath|imageurl)(url|path|linki)?\d{1,2}(path|url|linki)?$/;

/** Kopfzeile → { Zielfeld: [Spalten] } */
function erkenne(basliklar) {
  const k = basliklar.map((h) => ({ h, n: kopf(h) })); const out = {}; const weg = new Set();
  for (const z of ZIEL) for (const a of IDX[z]) {
    const t = k.find((x) => x.n === a && !weg.has(x.h));
    if (t) { out[z] = [t.h]; if (z !== 'tur') weg.add(t.h); break; }
  }
  const ek = k.filter((x) => !weg.has(x.h) && GORSEL_NR.test(x.n)).map((x) => x.h);
  if (ek.length) out.gorsel = [...(out.gorsel || []), ...ek].slice(0, 12);
  const n = new Set(k.map((x) => x.n));
  // Ebenen in getrennten Spalten
  const eb = ['maincategory', 'category', 'subcategory'].map((a) => k.find((x) => x.n === a)?.h).filter(Boolean);
  if (eb.length > 1) out.kategori = eb;
  if (n.has('handle') && n.has('type') && !out.kategori) out.kategori = [k.find((x) => x.n === 'type').h];
  if (out.grup && kopf(out.grup[0]) === 'handle') delete out.tur;   // Type ist nur bei WooCommerce die Produktart
  if (out.tur && !(n.has('parent') || n.has('ebeveyn'))) delete out.tur;
  return out;
}

const HTML_ENT = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", uuml: 'ü', ouml: 'ö', ccedil: 'ç', Uuml: 'Ü', Ouml: 'Ö', Ccedil: 'Ç', ndash: '–', mdash: '—', hellip: '…', bull: '•', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“' };
function htmlWeg(s) {
  return String(s || '').replace(/<(script|style|iframe)[\s\S]*?<\/\1>/gi, ' ').replace(/<li[^>]*>/gi, '\n• ').replace(/<(br|\/p|\/div|\/h\d|\/tr|\/ul)[^>]*>/gi, '\n').replace(/<[^>]{0,2000}>/g, ' ')
    .replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) => { if (e[0] === '#') { const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return n > 31 && n < 0x110000 ? String.fromCodePoint(n) : ' '; } return HTML_ENT[e] ?? m; })
    .replace(/[ \t\u00a0]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
/** Preistext → { wert, para } ; 1.299 = tausend (türkisch), 1.299,90 und 1,299.90 beide erkannt */
function preis(s) {
  const roh = String(s ?? '').trim(); if (!roh) return null;
  const para = /(USD|EUR|GBP|\$|€|£)/i.exec(roh)?.[1] || null;
  let z = roh.replace(/[^\d.,]/g, ''); if (!/\d/.test(z) || /^-/.test(roh)) return null;
  const p = z.lastIndexOf('.'), k = z.lastIndexOf(',');
  if (p >= 0 && k >= 0) z = p > k ? z.replace(/,/g, '') : z.replace(/\./g, '').replace(',', '.');
  else { const i = Math.max(p, k); if (i >= 0) { const c = z[i], mehr = z.split(c).length > 2, nach = z.length - i - 1; z = mehr || nach === 3 ? z.split(c).join('') : z.replace(',', '.'); } }
  const w = Math.round(Number(z) * 100) / 100; return Number.isFinite(w) ? { wert: w, para } : null;
}
function durumKod(s) {
  const n = kopf(s); if (!n) return null;
  if (['sifir', 'yeni', 'new', 'neu', 'sifirurun', 'yeniurun', 'acilmamis'].includes(n)) return 'sifir';
  if (/^(yenigibi|likenew|usedlikenew|refurbished|yenilenmis|wieneu)$/.test(n)) return 'yeni_gibi';
  if (/^(azkullanilmis|usedgood|good|iyi|cokiyi)$/.test(n)) return 'az_kullanilmis';
  if (/^(kullanilmis|ikinciel|2el|used|usedfair|fair|gebraucht)$/.test(n)) return 'kullanilmis';
  return undefined;   // unbekannt
}
const teile = (s) => String(s || '').split(/\s*(?:\||\n|;|,(?=\s*(?:https?:|data:|kb-gorsel:|[^,/]+\.(?:jpe?g|png|webp)\b)))\s*/i).map((x) => x.trim()).filter(Boolean);
/** „A > B > C, D“ → tiefster Pfad */
function kategoriPfad(w) {
  const alt = String(w || '').split(/\s*(?:;|\|)\s*|,\s*(?=[^>]*>)/).map((x) => x.split(/\s*(?:>|›|»|\/\/| \/ |->)\s*/).map((y) => y.trim()).filter(Boolean)).filter((x) => x.length);
  const p = alt.sort((a, b) => b.length - a.length)[0] || [];
  return p.filter((x) => !/^\d+$/.test(x)).slice(0, 6);
}

/** Eine Rohzeile → Artikel (ohne Prüfung) */
function artikel(ham, esl) {
  const w = (z) => { for (const h of esl[z] || []) if (ham[h]) return String(ham[h]).trim(); return ''; };
  const alle = (z) => (esl[z] || []).map((h) => ham[h]).filter(Boolean);
  const a = { sku: w('sku').replace(/^'/, '').slice(0, 120), baslik: htmlWeg(w('baslik')).replace(/\s+/g, ' ').slice(0, 100).trim(), aciklama: htmlWeg(w('aciklama')).slice(0, 2000),
    marka: w('marka').slice(0, 60), model: w('model').slice(0, 60), sehir: w('sehir').slice(0, 60), ilce: w('ilce').slice(0, 60), para: w('para').toUpperCase() };
  const p = preis(w('fiyat')), ind = preis(w('indirimli'));
  a.fiyat = ind && ind.wert > 0 && (!p || ind.wert < p.wert) ? ind.wert : p ? p.wert : null;
  a.paraFiyat = (ind || p)?.para || null;
  const ad = w('adet'); a.adet = ad === '' ? null : Math.max(0, Math.floor(preis(ad)?.wert ?? NaN));
  if (Number.isNaN(a.adet)) a.adet = null;
  const d = w('durum'); a.durum = d ? durumKod(d) : null; if (a.durum === undefined) { a.durum = null; a.durumUnbekannt = d.slice(0, 40); }
  a.kategori = (esl.kategori || []).length > 1 ? alle('kategori').map((x) => String(x).trim()).filter((x) => !/^\d+$/.test(x)) : kategoriPfad(w('kategori'));
  a.gorseller = [...new Set([...alle('gorsel'), ...alle('gorsel_ek')].flatMap(teile))].slice(0, 8);
  return a;
}

/** Varianten zusammenlegen: gleiche Gruppe (Handle, productMainId …) = eine Anzeige, Bestand addiert. */
function gruppiere(satirlar, esl) {
  const g = esl.grup?.[0]; if (!g) return satirlar.map((s) => ({ ham: s, n: 1 }));
  const sk = esl.sku?.[0], ad = esl.adet?.[0], gz = [...(esl.gorsel || []), ...(esl.gorsel_ek || [])], ergeb = []; const m = new Map();
  for (const s of satirlar) {
    const key = s[g] || (sk && s[sk]) || '';
    const da = key && m.get(key);
    if (!da) { const e = { ham: { ...s }, n: 1 }; if (key) m.set(key, e); ergeb.push(e); continue; }
    da.n++;
    if (ad && s[ad]) { const x = preis(s[ad])?.wert ?? 0, y = preis(da.ham[ad])?.wert ?? 0; da.ham[ad] = String(x + y); }
    const bild = gz.map((h) => s[h]).filter(Boolean);
    if (bild.length && gz[0]) da.ham[gz[0]] = [...new Set([...teile(da.ham[gz[0]]), ...bild.flatMap(teile)])].join('|');
    for (const [h, v] of Object.entries(s)) if (!da.ham[h]) da.ham[h] = v;
  }
  return ergeb;
}
module.exports = { erkenne, artikel, gruppiere, preis, durumKod, kategoriPfad, htmlWeg, kopf, ZIEL };
