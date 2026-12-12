// ════════════════════════════════════════════════════════════════════════════
//  YZ-Taxonomie (Paket E, Sammelliste 4 P17/P18, 07.12.2026)
//
//  Die Referenz-Taxonomie (Tabelle yz_taksonomi, 619 Knoten aus letgo/sahibinden/kleinanzeigen-
//  Kategorienamen, neu gegliedert) ist die „lebende Liste“ für die KI. Sie ist vom Live-Baum
//  `kategoriler` getrennt; jeder Knoten kann über canli_kategori_id auf eine Live-Kategorie zeigen.
//
//  Stufenplan (P17, „kostenlos zuerst“):
//   1. Handy (ML Kit): Bildbegriffe (englisch), Fototext (OCR), Barcode → kommen als Wörter hierher.
//   2. Server, gratis: lernende Zuordnung (yz_ogrenme: Marke/Modell → Kategorie aus bestätigten Anzeigen)
//      + Abgleich der Wörter mit Namen/Synonymen (es_anlamlar) der Taxonomie → Live-Kategorie.
//   6. Cloud (lib/yzBulut.js) nur auf Knopf, mit Einwilligung, Tageslimit, Admin-Schalter.
//
//  Selbsterweiterung: fehlt zur erkannten Taxonomie-Stelle die Live-Unterkategorie, wird sie unter der
//  nächsten vorhandenen Live-Kategorie angelegt (normalisiert, Duplikat-Abgleich, Tageslimit, Übersetzung
//  über Claude falls verfügbar, sonst TR + Markierung). Neue Hauptkategorien nur als Vorschlag.
//  Verbotene Produkte (yz_yasakli + lib/yasakliIfadeler) bekommen nie eine Kategorie.
//  Alles wird in yz_kategori_onerileri und audit_log protokolliert.
// ════════════════════════════════════════════════════════════════════════════
const { query, auditLog } = require('../db/pool');

// ── Normalisierung ──────────────────────────────────────────────────────────
// Türkisch-sicher klein, Akzente weg, nur Buchstaben/Ziffern. „MULTIMETER“ und „Multimetre“ landen beide bei
// „multimeter“/„multimetre“; „İ/I/ı“ → „i“.
const FALT = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u', â: 'a', î: 'i', û: 'u', é: 'e', è: 'e', ä: 'a', ß: 'ss' };
function norm(s) {
  return String(s || '').toLocaleLowerCase('tr-TR').replace(/[çğıöşüâîûéèäß]/g, (c) => FALT[c] || c)
    .replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');
}
// Anzeigename einer neuen Kategorie: Wortanfänge groß (türkisch), höchstens 60 Zeichen
function adHuebsch(s) {
  return String(s || '').replace(/\s+/g, ' ').trim().slice(0, 60)
    .split(' ').map((w) => (w.length > 2 && w === w.toLocaleLowerCase('tr-TR')) ? w.charAt(0).toLocaleUpperCase('tr-TR') + w.slice(1) : w).join(' ');
}
function slugify(s) { return norm(s).replace(/ /g, '-').slice(0, 80) || 'kategori'; }

// Zu allgemeine Wörter: allein kein Hinweis auf eine Kategorie
const STOPP = new Set(['aksesuar', 'aksesuarlari', 'aksesuari', 'diger', 'urunleri', 'urunler', 'urun', 'malzemesi', 'malzemeleri',
  'malzeme', 'giyim', 'ekipman', 'ekipmani', 'ekipmanlari', 'parca', 'parcalari', 'parcasi', 'yedek parca', 'kiralama', 'toptan',
  'satilik', 'kiralik', 'set', 'takim', 'takimi', 'hizmeti', 'hizmetleri', 'yasam', 'ev', 'bakim', 'gerecleri', 'gerecler',
  'aletleri', 'aleti', 'sistemi', 'sistemleri', 'new', 'yeni', 'made in', 'model', 'type', 'digital', 'dijital', 'pro', 'max', 'mini',
  'plus', 'power', 'black', 'white', 'siyah', 'beyaz', 'kadin', 'erkek', 'cocuk', 'bebek', 'kucuk', 'buyuk', 'elektrikli']);

// ML-Kit-Bildbegriffe (englisch) → Taxonomie-Slug. `s` = spezifisch: nur bei ≥ 0,9 und ohne Gegenhinweis,
// sonst gilt `e` (allgemeinere Stelle). Ersetzt die alte Liste ETIKET_KATEGORI in der SPA (lib/ilanAsistan.ts),
// die weiter als Rückfall ohne Netz dient.
const ETIKET = {
  'mobile phone': { s: 'cep-telefonu', e: 'elektronik' }, 'cell phone': { s: 'cep-telefonu', e: 'elektronik' },
  'smartphone': { s: 'cep-telefonu', e: 'elektronik' }, 'telephone': { s: 'sabit-telsiz-telefon', e: 'elektronik' },
  'computer': { s: 'bilgisayar', e: 'elektronik' }, 'laptop': { s: 'dizustu-bilgisayar', e: 'bilgisayar' },
  'computer keyboard': 'bilgisayar-aksesuarlari', 'keyboard': 'bilgisayar-aksesuarlari', 'mouse': 'bilgisayar-aksesuarlari',
  'monitor': 'monitor', 'television': 'televizyon', 'tablet computer': { s: 'tablet', e: 'elektronik' },
  'headphones': 'kulaklik', 'loudspeaker': 'hoparlor-ev-sinema', 'speaker': 'hoparlor-ev-sinema', 'microphone': 'studyo-dj-ekipmani',
  'camera': 'fotograf-kamera', 'lens': 'objektif-filtre', 'drone': 'drone', 'binoculars': 'durbun-teleskop',
  'watch': { s: 'akilli-saat', e: 'kol-saati' }, 'wristwatch': 'kol-saati', 'clock': 'duvar-saati',
  'video game console': 'oyun-konsolu', 'joystick': 'konsol-aksesuarlari', 'printer': 'yazici-tarayici',
  // Fix 19: Gamepad/Controller direkt zu Konsol-Zubehör (E2E4: Gamepad wurde als „Bag“ erkannt)
  'game controller': 'konsol-aksesuarlari', 'gamepad': 'konsol-aksesuarlari', 'video game controller': 'konsol-aksesuarlari',
  'remote control': 'tv-aksesuarlari', 'router': 'ag-modem',
  // E2E-1 F9: Webcam landete ohne Vorschlag, Musik-Keyboard getrennt von der Computertastatur
  'webcam': 'bilgisayar-aksesuarlari', 'web camera': 'bilgisayar-aksesuarlari', 'musical keyboard': 'tuslu-calgilar', 'piano': 'tuslu-calgilar',
  'chair': 'mobilya', 'couch': 'oturma-odasi-koltuk-takimi', 'sofa': 'oturma-odasi-koltuk-takimi', 'table': 'mobilya',
  'desk': 'ofis-masasi', 'bed': 'yatak-odasi', 'shelf': 'mobilya', 'cabinetry': 'mobilya', 'furniture': 'mobilya',
  'wardrobe': 'yatak-odasi', 'lamp': 'aydinlatma', 'chandelier': 'avize', 'curtain': 'perde', 'cushion': 'salon-tekstili',
  'pillow': 'nevresim-yatak-ortusu', 'carpet': 'hali-kilim', 'rug': 'hali-kilim', 'mirror': 'ayna', 'vase': 'vazo-biblo',
  'tableware': 'mutfak-gerecleri-sofra', 'cutlery': 'catal-bicak-takimi', 'cookware': 'tencere-tava', 'cup': 'bardak-cay-takimi',
  'mug': 'bardak-cay-takimi', 'plate': 'yemek-kahvalti-takimi', 'kettle': 'cay-makinesi-su-isitici', 'teapot': 'bardak-cay-takimi',
  'refrigerator': 'buzdolabi', 'washing machine': 'camasir-makinesi', 'microwave oven': 'mikrodalga-firin', 'oven': 'firin',
  'vacuum cleaner': 'elektrikli-supurge', 'coffee maker': 'kahve-makinesi', 'blender': 'mutfak-robotu-blender', 'iron': 'utu-buhar-utusu',
  'sewing machine': 'dikis-makinesi', 'fan': 'vantilator', 'air conditioner': 'klima', 'heater': 'isitici-soba',
  'shoe': 'ayakkabi', 'sneakers': 'spor-ayakkabi', 'boot': 'bot-cizme', 'high heels': 'kadin-ayakkabi', 'sandal': 'ayakkabi',
  'jacket': 'dis-giyim', 'coat': 'dis-giyim', 'jeans': 'alt-giyim', 'dress': 'elbise', 'shirt': 'ust-giyim', 't shirt': 'ust-giyim',
  'sweater': 'ust-giyim', 'suit': 'takim-elbise', 'handbag': 'kadin-canta', 'bag': 'canta-aksesuar', 'backpack': 'sirt-cantasi-valiz',
  'suitcase': 'sirt-cantasi-valiz', 'luggage': 'sirt-cantasi-valiz', 'wallet': 'cuzdan-kartlik', 'sunglasses': 'gunes-gozlugu',
  'hat': 'kemer-sapka-atki', 'jewellery': 'taki-bijuteri', 'jewelry': 'taki-bijuteri', 'necklace': 'taki-bijuteri', 'ring': 'taki-bijuteri',
  'car': 'otomobil', 'wheel': 'jant-lastik', 'tire': 'lastik', 'rim': 'jant', 'motorcycle': 'motosiklet', 'scooter': 'scooter',
  'helmet': 'kask', 'bicycle': 'bisiklet', 'boat': 'deniz-araclari', 'truck': 'kamyon-kamyonet', 'van': 'panelvan-minivan',
  'skateboard': 'paten-kaykay-scooter', 'roller skates': 'paten-kaykay-scooter', 'tent': 'cadir-uyku-tulumu',
  'treadmill': 'kosu-bandi', 'dumbbell': 'dambil-agirlik', 'ball': 'takim-sporlari', 'football': 'futbol', 'basketball': 'basketbol',
  'racket': 'raket-sporlari', 'fishing rod': 'balikcilik', 'ski': 'kis-sporlari',
  'book': 'kitap', 'comics': 'cizgi-roman-manga', 'guitar': 'telli-calgilar', 'piano': 'tuslu-calgilar', 'violin': 'yayli-calgilar',
  'drum': 'vurmali-calgilar', 'saxophone': 'uflemeli-calgilar',
  'toy': 'oyuncak', 'stuffed toy': 'pelus-oyuncak', 'teddy bear': 'pelus-oyuncak', 'doll': 'oyuncak-bebek', 'lego': 'yapi-lego-oyuncak',
  'stroller': 'bebek-arabasi-puset', 'baby carriage': 'bebek-arabasi-puset', 'crib': 'park-yatak', 'baby': 'anne-bebek-oyuncak',
  'dog': 'kopek-urunleri', 'cat': 'kedi-urunleri', 'aquarium': 'akvaryum', 'bird': 'kus-urunleri', 'cage': 'kus-kafesi',
  'flower': 'bitki-bahce-bakimi', 'plant': 'bitki-bahce-bakimi', 'flowerpot': 'bitki-bahce-bakimi', 'lawn mower': 'bahce-makinesi',
  'barbecue grill': 'mangal-barbeku',
  'cosmetics': 'makyaj', 'lipstick': 'makyaj', 'perfume': 'parfum-deodorant', 'hair dryer': 'sac-kurutma-makinesi',
  'tool': 'el-aletleri', 'drill': 'elektrikli-el-aletleri', 'hammer': 'manuel-el-aletleri', 'screwdriver': 'manuel-el-aletleri',
  'wrench': 'manuel-el-aletleri', 'saw': 'el-aletleri', 'ladder': 'hirdavat', 'generator': 'jenerator',
  'tractor': 'traktor', 'forklift': 'forklift', 'excavator': 'ekskavator',
  'painting': 'tablo-duvar-dekoru', 'sculpture': 'vazo-biblo', 'coin': 'madeni-para-kagit-para', 'stamp': 'pul',
  'board game': 'kutu-masa-oyunu', 'puzzle': 'puzzle', 'chess': 'satranc-tavla', 'hookah': 'nargile-aksesuar',
};
// Allgemeine Elektronik-Begriffe: führen auf „Elektronik“, sperren spezifische Zuordnungen (Multimeter→Telefon, P9)
const ALLGEMEIN = new Set(['gadget', 'electronics', 'electronic device', 'electronic instrument', 'measuring instrument',
  'electrical supply', 'cable', 'circuit', 'calculator', 'multimeter']);
const SPEZIFISCH_SCHWELLE = 0.9;
// E2E3: Formbegriffe, die nur zusammen mit einem Fahrzeug-Begriff auf Fahrzeugteile deuten
const FORM = new Set(['wheel', 'tire', 'rim']);
const FAHRZEUG = new Set(['car', 'vehicle', 'motor vehicle', 'land vehicle', 'motorcycle', 'bicycle', 'truck', 'automotive tire',
  'automotive wheel system', 'alloy wheel', 'spoke', 'tread', 'synthetic rubber']);

// Zusätzliche Synonyme (TR + EN, für Fototext/OCR und Titel), werden beim Import in es_anlamlar gemischt.
const EK_ES_ANLAM = {
  'olcum-aletleri': ['multimetre', 'multimeter', 'avometre', 'pens ampermetre', 'clamp meter', 'voltmetre', 'ampermetre',
    'olcu aleti', 'lazer metre', 'laser distance', 'su terazisi', 'termometre', 'osiloskop', 'oscilloscope', 'tester'],
  'elektrikli-el-aletleri': ['matkap', 'drill', 'sarjli matkap', 'cordless', 'darbeli', 'avuc taslama', 'spiral', 'angle grinder',
    'dekupaj', 'jigsaw', 'testere', 'circular saw', 'zimpara makinesi', 'sander', 'kirici delici', 'hilti', 'rotary hammer'],
  'manuel-el-aletleri': ['tornavida', 'pense', 'anahtar takimi', 'cekic', 'lokma takimi', 'socket set', 'wrench', 'pliers'],
  'cep-telefonu': ['smartphone', 'cep telefonu', 'akilli telefon', 'mobile phone'],
  'akilli-telefon-iphone': ['iphone'],
  'akilli-telefon-android': ['android', 'galaxy', 'redmi', 'xiaomi', 'huawei', 'oppo', 'realme', 'poco'],
  'dizustu-bilgisayar': ['laptop', 'notebook', 'macbook', 'thinkpad', 'dizustu'],
  'masaustu-bilgisayar': ['desktop pc', 'masaustu bilgisayar', 'kasa'],
  'monitor': ['monitor', 'lcd monitor'],
  'tablet': ['ipad', 'tablet', 'galaxy tab'],
  'televizyon': ['televizyon', 'smart tv', 'led tv', 'oled'],
  'kulaklik': ['kulaklik', 'headphone', 'headset', 'earbuds', 'airpods', 'bluetooth kulaklik'],
  'hoparlor-ev-sinema': ['hoparlor', 'speaker', 'soundbar', 'bluetooth speaker', 'ev sinema'],
  'oyun-konsolu': ['playstation', 'ps4', 'ps5', 'xbox', 'nintendo', 'nintendo switch'],
  'akilli-saat': ['smartwatch', 'akilli saat', 'apple watch', 'galaxy watch'],
  'dijital-fotograf-makinesi': ['fotograf makinesi', 'dslr', 'mirrorless', 'canon eos', 'nikon'],
  'drone': ['drone', 'dji', 'quadcopter'],
  'yazici-tarayici': ['yazici', 'printer', 'tarayici', 'scanner'],
  // E2E-1 F9: „switch“ allein traf Tastatur-Schalter (Tastatur → Modem) und Nintendo Switch → nur eindeutige Begriffe
  'ag-modem': ['modem', 'router', 'access point', 'network switch', 'ethernet switch', 'ag anahtari'],
  'bilgisayar-aksesuarlari': ['keyboard', 'mekanik klavye', 'mechanical keyboard', 'gaming keyboard', 'oyuncu klavyesi', 'kablosuz klavye',
    'webcam', 'web kamera', 'web kamerasi', 'mousepad', 'mouse pad', 'oyuncu mouse', 'kablosuz mouse', 'usb hub'],
  'elektrikli-supurge': ['supurge', 'vacuum', 'dyson', 'robot supurge'],
  'kahve-makinesi': ['kahve makinesi', 'espresso', 'coffee machine', 'nespresso', 'turk kahvesi makinesi'],
  'airfryer-fritoz': ['airfryer', 'air fryer', 'fritoz'],
  'utu-buhar-utusu': ['utu', 'buharli utu', 'steam iron'],
  'mutfak-robotu-blender': ['blender', 'mutfak robotu', 'mikser', 'food processor'],
  'klima': ['klima', 'air conditioner', 'split klima'],
  'kombi-sofben': ['kombi', 'sofben', 'boiler'],
  'buzdolabi': ['buzdolabi', 'refrigerator', 'fridge'],
  'camasir-makinesi': ['camasir makinesi', 'washing machine'],
  'bulasik-makinesi': ['bulasik makinesi', 'dishwasher'],
  'sac-kurutma-makinesi': ['sac kurutma', 'hair dryer', 'fon makinesi'],
  'tiras-makinesi': ['tiras makinesi', 'shaver', 'trimmer'],
  'bebek-arabasi-puset': ['bebek arabasi', 'puset', 'stroller'],
  'oto-koltugu-ana-kucagi': ['oto koltugu', 'ana kucagi', 'car seat', 'isofix'],
  'kask': ['kask', 'helmet'],
  'lastik': ['lastik', 'tyre', 'tire', 'michelin', 'pirelli', 'continental'],
  'jant': ['jant', 'alloy wheel'],
  'kitap': ['kitap', 'roman', 'isbn'],
  'telli-calgilar': ['gitar', 'guitar', 'baglama', 'saz', 'ud'],
  'tuslu-calgilar': ['piyano', 'piano', 'org', 'dijital piyano', 'synthesizer', 'sintisayzer', 'elektronik org', 'musical keyboard'],
  'dambil-agirlik': ['dambil', 'dumbbell', 'agirlik'],
  'kosu-bandi': ['kosu bandi', 'treadmill'],
  'jenerator': ['jenerator', 'generator'],
  'kompresor': ['kompresor', 'compressor'],
  'kaynak-makinesi': ['kaynak makinesi', 'welding'],
  'parfum-deodorant': ['parfum', 'perfume', 'eau de parfum', 'edp', 'edt', 'deodorant'],
};

// ── Einstellungen (site_ayarlari), 30 s zwischengespeichert ─────────────────
let _ayar = { t: 0, v: {} };
async function ayarlar() {
  if (Date.now() - _ayar.t < 30_000) return _ayar.v;
  const { rows } = await query("SELECT anahtar, deger FROM site_ayarlari WHERE anahtar LIKE 'yz\\_%'");
  _ayar = { t: Date.now(), v: Object.fromEntries(rows.map((r) => [r.anahtar, r.deger])) };
  return _ayar.v;
}
function ayarSifirla() { _ayar.t = 0; }

// ── Taxonomie + Live-Baum im Speicher (5 min oder bis invalidate) ──────────
let _cache = null;
let _cacheZeit = 0;
async function yukle() {
  // Fix 20: auch neu laden, wenn sich die ausgeblendeten Bereiche (lib/bereich.js) geändert haben
  const bereich = require('./bereich');
  const imza = bereich.gizliKokler().sort().join(',');
  if (_cache && Date.now() - _cacheZeit < 60_000 && _cache.imza === imza) return _cache;   // 60 s: Admin-Änderungen (eigener Prozess) kommen schnell an
  const [tx, kat, yas] = await Promise.all([
    query(`SELECT id, yol, ad, slug, ebene, ust_id, es_anlamlar, ozellikler, canli_kategori_id, kaynak
             FROM yz_taksonomi WHERE aktif ORDER BY yol`),
    query(`SELECT id, ad, slug, COALESCE(parent_id, ust_id) AS ust_id,
                  COALESCE(level, CASE WHEN ust_id IS NULL THEN 1 ELSE 2 END) AS level, aktif
             FROM kategoriler`),
    query('SELECT grup, ornekler, dayanak FROM yz_yasakli ORDER BY sira, id'),
  ]);
  // Fix 20: Kategorien ausgeblendeter Bereiche (Araç, Emlak, Kiralama) gelten hier als inaktiv (keine Zuordnung, keine Elternstelle)
  for (const k of kat.rows) if (bereich.gizliId(k.id)) { k.aktif = false; k.bereich_gizli = true; }
  const kById = new Map(kat.rows.map((k) => [k.id, k]));
  const kYol = (id) => { const p = []; let k = kById.get(id); let n = 0; while (k && n++ < 5) { p.unshift(k.ad); k = kById.get(k.ust_id); } return p.join(' › '); };
  const nById = new Map(tx.rows.map((n) => [n.id, n]));
  const nBySlug = new Map(tx.rows.map((n) => [n.slug, n]));
  // Phrasen-Index: Name (ganz + Teile an & , /), Synonyme
  const phrasen = [];
  for (const n of tx.rows) {
    const set = new Set();
    const ad = norm(n.ad);
    if (ad.length >= 3 && !STOPP.has(ad)) set.add(ad);
    for (const teil of String(n.ad).split(/[&,/]| ve /)) { const p = norm(teil); if (p.length >= 3 && !STOPP.has(p)) set.add(p); }
    for (const e of n.es_anlamlar || []) { const p = norm(e); if (p.length >= 3 && !STOPP.has(p)) set.add(p); }
    for (const p of set) phrasen.push({ p, n });
  }
  // Live-Zuordnung eines Knotens: eigene ID, sonst nächster Vorfahr mit ID
  const canliVon = (n) => { let x = n; let tiefe = 0; while (x && tiefe++ < 5) { if (x.canli_kategori_id && kById.get(x.canli_kategori_id)?.aktif !== false) return { knoten: x, kat: kById.get(x.canli_kategori_id) }; x = nById.get(x.ust_id); } return null; };
  _cache = { imza, tx: tx.rows, nById, nBySlug, kById, kYol, phrasen, canliVon, yasakli: yas.rows };
  _cacheZeit = Date.now();
  return _cache;
}
function invalidate() { _cache = null; _exportCache = null; }

// ── Export („lebende Liste“ für KI und alle Geräte) ─────────────────────────
let _exportCache = null;
async function exportListe() {
  const c = await yukle();
  if (_exportCache && Date.now() - _exportCache.t < 60_000 && _exportCache.imza === c.imza) return _exportCache;
  const dugumler = c.tx.map((n) => {
    // Fix 20: keine Live-Zuordnung in ausgeblendete Bereiche (Gerät wählt dort nichts vor)
    const k0 = n.canli_kategori_id ? c.kById.get(n.canli_kategori_id) : null;
    const k = k0 && !k0.bereich_gizli ? k0 : null;
    return { y: n.yol, s: n.slug, e: n.ebene, k: k ? k.id : null, ks: k ? k.slug : null, o: n.ozellikler || [], a: n.es_anlamlar || [], ...(n.kaynak === 'yz' ? { yz: 1 } : {}) };
  });
  const govde = { surum: 1, olusturma: new Date().toISOString(), adet: dugumler.length, dugumler, yasakli: c.yasakli.map((y) => ({ g: y.grup, o: y.ornekler })) };
  const json = JSON.stringify(govde);
  const etag = '"' + require('crypto').createHash('sha1').update(json).digest('hex').slice(0, 20) + '"';
  _exportCache = { t: Date.now(), imza: c.imza, json, etag };
  return _exportCache;
}

// ── Verbotene Produkte ──────────────────────────────────────────────────────
// Wörter, die an einem Verbotsbegriff nichts ändern („satılık yavru kedi“ bleibt verboten)
const YASAK_NEUTRAL = new Set(['yavru', 'yavrusu', 'yavrulari', 'cins', 'satilik', 'sahibinden', 'erkek', 'disi', 'aylik', 'haftalik', 'yasinda',
  'adet', 'acil', 'temiz', 'orijinal', 'sifir', 'yeni', 'ikinci', 'el', 'ucuz', 'uygun', 'fiyat', 'fiyatli', 'tane', 'cift']);
/**
 * Verbotsprüfung gegen die Beispiele aus yz_yasakli.
 * Mehrwortbeispiele („ateşli silah“, „havai fişek“) greifen überall im Text.
 * Einwortbeispiele („kedi“, „bira“, „sigara“) greifen nur, wenn der kurze Text (Titel/Name) außer neutralen
 * Wörtern nur aus diesem Wort besteht – sonst wären „Kedi Maması“, „Bira Bardağı“ oder Fototext-Fetzen verboten.
 */
function yasakliKontrol(c, metin, kurz = metin) {
  const t = ' ' + norm(metin) + ' ';
  if (t.trim().length < 3) return null;
  const kt = norm(kurz || '').split(' ').filter((w) => w && !YASAK_NEUTRAL.has(w) && !/^\d+$/.test(w));
  for (const y of c.yasakli) {
    for (const o of y.ornekler || []) {
      // Beispiele wie „ruhsatlı/ruhsatsız tabanca“ oder „kedi, köpek“ → einzelne Teile prüfen; Klammern weg
      for (const teil of String(o).replace(/\([^)]*\)/g, ' ').split(/[/,]| ve /)) {
        const p = norm(teil);
        if (p.length < 4) continue;
        if (p.includes(' ')) { if (t.includes(' ' + p + ' ')) return y.grup; }
        else if (kt.length === 1 && (kt[0] === p || kt[0] === p + 'ler' || kt[0] === p + 'lar')) return y.grup;
      }
    }
  }
  // lib/yasakliIfadeler gilt nur für Plattform-Werbetexte (güven, ödeme …), nicht für Produkte → hier bewusst nicht
  return null;
}

// ── Lernende Zuordnung (Stufe 2) ────────────────────────────────────────────
function lernSchluessel(marka, model) {
  const m = norm(marka); const mo = norm(model);
  const out = [];
  if (m && mo) out.push('mm:' + m + '|' + mo);
  if (m) out.push('m:' + m);
  return out;
}
async function ogrenmeBul(marka, model) {
  const keys = lernSchluessel(marka, model);
  if (!keys.length) return null;
  const { rows } = await query('SELECT anahtar, kategori_id, sayac FROM yz_ogrenme WHERE anahtar = ANY($1) ORDER BY sayac DESC', [keys]);
  const mm = rows.filter((r) => r.anahtar.startsWith('mm:'));
  if (mm.length) return { kategori_id: mm[0].kategori_id, grund: 'öğrenilmiş marka/model', guven: Math.min(0.97, 0.8 + mm[0].sayac * 0.03) };
  // Marke allein nur, wenn eindeutig (≥ 3 Bestätigungen, ≥ 80 % Anteil) – Samsung kann Telefon oder TV sein
  const m = rows.filter((r) => r.anahtar.startsWith('m:'));
  const summe = m.reduce((s, r) => s + r.sayac, 0);
  if (m.length && m[0].sayac >= 3 && m[0].sayac / summe >= 0.8) return { kategori_id: m[0].kategori_id, grund: 'öğrenilmiş marka', guven: 0.75 };
  return null;
}
async function ogren({ kategoriId, marka, model }) {
  const keys = lernSchluessel(marka, model);
  for (const k of keys) {
    await query(`INSERT INTO yz_ogrenme(anahtar, kategori_id) VALUES($1,$2)
                 ON CONFLICT (anahtar, kategori_id) DO UPDATE SET sayac = yz_ogrenme.sayac + 1, son = now()`, [k.slice(0, 200), kategoriId]);
  }
  return keys.length;
}

// ── Zuordnung Handy-Ergebnis → Taxonomie → Live-Kategorie ───────────────────
const EBENE_GEWICHT = { 1: 0.35, 2: 0.75, 3: 1.0, 4: 1.0 };
function punkte(c, { etiketler = [], metin = '', baslik = '', marka = '', model = '' }) {
  const score = new Map();   // knoten.id → { s, grund }
  const add = (n, w, grund) => { if (!n) return; const v = score.get(n.id) || { n, s: 0, grund: [] }; v.s += w; v.grund.push(grund); score.set(n.id, v); };
  const et = (etiketler || []).filter((e) => e && e.ad).map((e) => ({ ad: String(e.ad).toLowerCase().trim(), guven: Math.max(0, Math.min(1, Number(e.guven) || 0)) }))
    .sort((a, b) => b.guven - a.guven).slice(0, 10);
  const allgemeinDa = et.some((e) => e.guven >= 0.5 && ALLGEMEIN.has(e.ad));
  const fahrzeugDa = et.some((e) => e.guven >= 0.5 && FAHRZEUG.has(e.ad));
  let allgemeinGezaehlt = false;
  for (const e of et) {
    if (e.guven < 0.6) continue;
    const grund = `${e.ad} %${Math.round(e.guven * 100)}`;
    // Allgemeine Begriffe („Electronic device“, „Gadget“) nur einmal und schwach: ein Treffer im Fototext
    // („multimeter“) soll sie überstimmen (sonst Multimeter → Elektronik/Telefon)
    if (ALLGEMEIN.has(e.ad)) { if (!allgemeinGezaehlt) add(c.nBySlug.get('elektronik'), e.guven * 0.6, grund); allgemeinGezaehlt = true; continue; }
    const z = ETIKET[e.ad];
    if (!z) continue;
    // E2E3 (10.12.2026): „Wheel“/„Tire“ kommen bei jedem runden Gegenstand (Saugroboter, Lautsprecher) –
    // ohne Fahrzeug-Begriff daneben nur schwach zählen (bleibt unter der Zuordnungsschwelle)
    if (FORM.has(e.ad) && !fahrzeugDa && e.guven < 0.95) { add(c.nBySlug.get(typeof z === 'string' ? z : z.e), e.guven * 0.5, grund); continue; }
    if (typeof z === 'string') add(c.nBySlug.get(z), e.guven * 1.1, grund);
    else if (e.guven >= SPEZIFISCH_SCHWELLE && !allgemeinDa) add(c.nBySlug.get(z.s), e.guven * 1.1, grund);
    else add(c.nBySlug.get(z.e), e.guven * 0.8, grund);
  }
  // Fototext, Titel (Nano/Nutzer), Marke/Modell: Phrasen der Taxonomie als ganze Wörter suchen
  const text = ' ' + norm([baslik, metin, marka, model].filter(Boolean).join(' ')).slice(0, 3000) + ' ';
  if (text.trim()) {
    const gesehen = new Set();
    for (const { p, n } of c.phrasen) {
      if (gesehen.has(n.id)) continue;
      if (text.includes(' ' + p + ' ')) { gesehen.add(n.id); add(n, (EBENE_GEWICHT[n.ebene] || 0.5) * (p.includes(' ') ? 1.15 : 1), `„${p}“`); }
    }
  }
  return [...score.values()];
}

/**
 * Hauptfunktion für Stufe 1/2. Liefert die beste Live-Kategorie (oder null) mit Begründung.
 * @param {object} o  etiketler, metin, baslik, marka, model, userId (für Selbsterweiterung), kaynak
 */
async function eslestir(o) {
  const c = await yukle();
  const gesamt = [o.baslik, o.metin, (o.etiketler || []).map((e) => e && e.ad).join(' ')].filter(Boolean).join(' ');
  const yasak = yasakliKontrol(c, gesamt, [o.baslik, o.marka, o.model].filter(Boolean).join(' ') || gesamt);
  if (yasak) return { yasakli: true, yasakli_grup: yasak, kategori: null };

  // Stufe 2a: gelernte Marke/Modell
  const gel = await ogrenmeBul(o.marka, o.model).catch(() => null);
  if (gel && c.kById.get(gel.kategori_id)?.aktif !== false && c.kById.get(gel.kategori_id)) {
    const k = c.kById.get(gel.kategori_id);
    return { kategori: katAus(c, k), guven: gel.guven, grund: gel.grund, kaynak: 'ogrenme' };
  }
  // Stufe 2b: Bildbegriffe + Text über die Taxonomie
  const liste = punkte(c, o).sort((a, b) => b.s - a.s || b.n.ebene - a.n.ebene);
  if (!liste.length) return { kategori: null };
  let best = liste[0];
  // Mehrere schwache Treffer unter demselben Elternknoten → Elternknoten
  if (best.s < 0.7) {
    const eltern = new Map();
    for (const v of liste) { const u = c.nById.get(v.n.ust_id); if (!u) continue; const e = eltern.get(u.id) || { n: u, s: 0, grund: [] }; e.s += v.s; e.grund.push(...v.grund); eltern.set(u.id, e); }
    const e = [...eltern.values()].sort((a, b) => b.s - a.s)[0];
    if (e && e.s >= 0.9) best = e; else if (best.s < 0.55) return { kategori: null, taksonomi: { yol: best.n.yol, slug: best.n.slug }, guven: best.s };
  }
  let guven = Math.min(0.97, best.s / 1.3);
  const grund = [...new Set(best.grund)].slice(0, 3).join(', ');
  // E2E5: Bildbegriffe des Geräts allein (ohne Titel/Fototext/Marke) wählen nie automatisch – ML Kit nennt ein
  // Gamepad „Bag 95 %, Handbag 89 %“. Unter 0,75 zeigt die App die Kategorie nur als Vorschlag.
  if (!best.grund.some((g) => String(g).startsWith('„'))) guven = Math.min(guven, 0.74);
  const cz = c.canliVon(best.n);
  const tax = { yol: best.n.yol, slug: best.n.slug, ozellikler: best.n.ozellikler || [] };
  let kategori = cz ? katAus(c, cz.kat) : null;
  let yeni = false;
  // Selbsterweiterung: Knoten ohne eigene Live-Kategorie, sichere Erkennung, angemeldeter Nutzer.
  // Fix 19: vorher im bestehenden Baum suchen (Name + Synonyme des Taxonomie-Knotens, Google-Zuordnung);
  // anlegen nur mit Textbeleg (Titel, Fototext, Marke) – ein Bildbegriff allein („Bag“ für ein Gamepad)
  // bestimmt das Produkt nicht und legt nie eine Kategorie an.
  if (cz && cz.knoten.id !== best.n.id && best.s >= 1.0 && o.userId) {
    const ziel = erweiterungsZiel(c, best.n, cz);
    const vorh = ziel ? await vorhandeneFuerKnoten(c, ziel.knoten, ziel.ustKat).catch(() => null) : null;
    const textBeleg = best.grund.some((g) => String(g).startsWith('„'));
    if (vorh) {
      await query('UPDATE yz_taksonomi SET canli_kategori_id=$1, guncelleme=now() WHERE id=$2 AND canli_kategori_id IS NULL', [vorh.id, ziel.knoten.id]).catch(() => {});
      invalidate();
      kategori = katAus(await yukle(), vorh);
    } else if (ziel && textBeleg) {
      const r = await altKategoriOlustur({ ad: ziel.knoten.ad, ustKategoriId: ziel.ustKat.id, taksonomiId: ziel.knoten.id,
        kaynak: o.kaynak || 'cihaz', userId: o.userId, ipuclari: { grund, etiketler: (o.etiketler || []).slice(0, 5) } }).catch((e) => { console.warn('[yz] alt kategori:', e.message); return null; });
      if (r && r.kategori) { kategori = katAus(await yukle(), r.kategori); yeni = !!r.yeni; }
    }
  }
  if (!cz) {
    // ganze Kette ohne Live-Gegenstück → Vorschlag Hauptkategorie (nur Protokoll/Prüfliste)
    let top = best.n; while (top.ust_id && c.nById.get(top.ust_id)) top = c.nById.get(top.ust_id);
    await anaOneri({ ad: top.ad, yol: best.n.yol, taksonomiId: top.id, kaynak: o.kaynak || 'cihaz', userId: o.userId || null, ipuclari: { grund } }).catch(() => {});
    return { kategori: null, taksonomi: tax, guven, grund, ana_oneri: top.ad, kaynak: 'taksonomi' };
  }
  return { kategori, taksonomi: tax, guven, grund, kaynak: 'taksonomi', yeni_kategori: yeni };
}

function katAus(c, k) {
  const ust = c.kById.get(k.ust_id);
  return { id: k.id, slug: k.slug, ad: k.ad, level: k.level, ust_slug: ust ? ust.slug : null, yol: c.kYol(k.id) };
}

// Welche Ebene wird angelegt? Der Knoten selbst, wenn sein direkter Taxonomie-Elternknoten live ist;
// sonst der oberste fehlende Knoten unter der Live-Stelle. Live-Ebene höchstens 3.
function erweiterungsZiel(c, knoten, cz) {
  let x = knoten;
  while (x && x.ust_id && c.nById.get(x.ust_id) && c.nById.get(x.ust_id).id !== cz.knoten.id) x = c.nById.get(x.ust_id);
  if (!x || x.canli_kategori_id) return null;
  const ustKat = cz.kat;
  if ((ustKat.level || 1) >= 3) return null;
  return { knoten: x, ustKat };
}

// Fix 19: vorhandene Live-Kategorie für einen Taxonomie-Knoten (Name + Synonyme, dann Google-Zuordnung),
// zuerst unter der Live-Elternstelle, dann im ganzen Baum. Liefert den Eintrag aus kById oder null.
async function vorhandeneFuerKnoten(c, knoten, ustKat) {
  const yk = require('./yzKategori');
  const a = await ayarlar();
  const esik = Number(a.yz_kategori_benzerlik_esik) || 0.85;
  const begriffe = [knoten.ad, ...(knoten.es_anlamlar || []).slice(0, 8)];
  const v = (ustKat ? await yk.vorhandeneSuche(begriffe, { esik, unter: ustKat.id }) : null) || await yk.vorhandeneSuche(begriffe, { esik });
  return v ? (c.kById.get(v.kat.id) || null) : null;
}

// ── Selbsterweiterung: Unterkategorie anlegen ───────────────────────────────
async function altKategoriOlustur({ ad, ustKategoriId, taksonomiId = null, kaynak = 'cihaz', userId = null, ipuclari = null, admin = false, oneriId = null }) {
  const a = await ayarlar();
  const c = await yukle();
  const ust = c.kById.get(Number(ustKategoriId));
  if (!ust) throw new Error('Üst kategori yok');
  if ((ust.level || 1) >= 3) throw new Error('Üst kategori en alt seviyede');
  const name = adHuebsch(ad);
  const n = norm(name);
  if (n.length < 3 || STOPP.has(n)) throw new Error('Ad çok genel');
  if (yasakliKontrol(c, name)) throw new Error('Yasaklı ürün grubu');
  // Fix 20: nie unter oder für einen ausgeblendeten Bereich anlegen (Sperrliste; Admin darf weiter)
  if (!admin && (ust.bereich_gizli || require('./bereich').sperrBegriff(name))) throw new Error('Ausgeblendeter Bereich');
  // Duplikat: gleicher Name unter demselben Elternteil, oder gleicher Name/Slug irgendwo im Live-Baum
  const geschw = [...c.kById.values()].filter((k) => k.ust_id === ust.id);
  const dup = geschw.find((k) => norm(k.ad) === n || norm(k.slug) === n)
    || [...c.kById.values()].find((k) => k.aktif !== false && (norm(k.ad) === n || k.slug === slugify(name)) && (k.level || 1) > 1);
  if (dup) {
    if (taksonomiId) await query('UPDATE yz_taksonomi SET canli_kategori_id=$1, guncelleme=now() WHERE id=$2 AND canli_kategori_id IS NULL', [dup.id, taksonomiId]);
    invalidate();
    return { kategori: dup, yeni: false };
  }
  if (!admin) {
    // Fix 19: Synonyme/Übersetzungen/Google-Zuordnung im ganzen Baum – vorhandene Kategorie statt Dublette
    const yk = require('./yzKategori');
    const esik = Number(a.yz_kategori_benzerlik_esik) || 0.85;
    const txK = taksonomiId ? c.nById.get(Number(taksonomiId)) : null;
    const begriffe = [name, ...((txK && txK.es_anlamlar) || []).slice(0, 8)];
    const vorh = (await yk.vorhandeneSuche(begriffe, { esik, unter: ust.id })) || (await yk.vorhandeneSuche(begriffe, { esik }));
    if (vorh && c.kById.get(vorh.kat.id)) {
      if (taksonomiId) await query('UPDATE yz_taksonomi SET canli_kategori_id=$1, guncelleme=now() WHERE id=$2 AND canli_kategori_id IS NULL', [vorh.kat.id, taksonomiId]);
      invalidate();
      return { kategori: c.kById.get(vorh.kat.id), yeni: false };
    }
    // Fix 19: nie in ausgeschlossenen Bereichen (Google 'haric'/'pruefen', Prüffälle)
    const kK = (await yk.katYukle()).byId.get(ust.id);
    const sperre = await yk.sperrPruefung(begriffe.slice(0, 3), kK);
    if (sperre) throw new Error('Ausgeschlossener Bereich: ' + sperre);
    if (a.yz_otomatik_alt_aktif === '0') { await altOneri({ name, ust, taksonomiId, kaynak, userId, ipuclari }); return { kategori: null, yeni: false, oneri: true }; }
    const lim = Math.max(0, parseInt(a.yz_otomatik_alt_gunluk || '20', 10) || 0);
    const { rows: [z] } = await query("SELECT count(*)::int n FROM yz_kategori_onerileri WHERE tur='alt_otomatik' AND olusturma >= CURRENT_DATE");
    if (z.n >= lim) { await altOneri({ name, ust, taksonomiId, kaynak, userId, ipuclari }); return { kategori: null, yeni: false, oneri: true }; }
  }
  // Slug eindeutig machen
  let slug = slugify(name);
  if (c.kById.size && [...c.kById.values()].some((k) => k.slug === slug)) slug = slugify(ust.slug + '-' + name);
  for (let i = 2; [...c.kById.values()].some((k) => k.slug === slug) && i < 20; i++) slug = slugify(ust.slug + '-' + name) + '-' + i;
  const level = (ust.level || 1) + 1;
  // Fix 19: Herkunft 'yz', Suchwörter (Name, ASCII-Variante, Taxonomie-Synonyme), interne Google-Zuordnung.
  // Die 6 Übersetzungen kommen über cevirBaslat (Claude) und werden dann auch als Suchwörter ergänzt.
  const yk = require('./yzKategori');
  const kUst = (await yk.katYukle()).byId.get(ust.id);
  const txN = taksonomiId ? c.nById.get(Number(taksonomiId)) : null;
  const gz = await yk.googleFuerNeu([name, ...((txN && txN.es_anlamlar) || []).slice(0, 4)], kUst);
  const es = yk.esAnlamlarFuer(name, null, ((txN && txN.es_anlamlar) || []).slice(0, 6));
  const { rows: [neu] } = await query(
    `INSERT INTO kategoriler(slug, ad, ust_id, parent_id, level, aktif, sira, sort_order, yz_olusturdu, kaynak, es_anlamlar, google_id, google_eslesme)
     VALUES($1,$2,$3,$3,$4,true,999,999,true,'yz',$5,$6,$7) RETURNING id, ad, slug, COALESCE(parent_id, ust_id) AS ust_id, level, aktif`,
    [slug, name, ust.id, level, es, gz.google_id, gz.google_eslesme]);
  let txId = taksonomiId;
  if (txId) await query('UPDATE yz_taksonomi SET canli_kategori_id=$1, guncelleme=now() WHERE id=$2', [neu.id, txId]);
  else {
    // Knoten kaynak='yz' unter dem Taxonomie-Knoten der Elternkategorie (falls vorhanden)
    const ustTx = c.tx.find((x) => x.canli_kategori_id === ust.id);
    const yol = (ustTx ? ustTx.yol : c.kYol(ust.id).replace(/ › /g, ' > ')) + ' > ' + name;
    const r = await query(`INSERT INTO yz_taksonomi(yol, ad, slug, ebene, ust_id, canli_kategori_id, kaynak)
       VALUES($1,$2,$3,$4,$5,$6,'yz') ON CONFLICT (yol) DO UPDATE SET canli_kategori_id=EXCLUDED.canli_kategori_id RETURNING id`,
      [yol, name, 'yz-' + slug, Math.min(4, (ustTx ? ustTx.ebene : level - 1) + 1), ustTx ? ustTx.id : null, neu.id]).catch(() => ({ rows: [] }));
    txId = r.rows[0]?.id || null;
  }
  // Admin übernimmt einen vorhandenen Vorschlag → diesen Eintrag weiterführen statt einen zweiten anzulegen
  const { rows: [kayit] } = oneriId
    ? await query("UPDATE yz_kategori_onerileri SET kategori_id=$2, taksonomi_id=COALESCE(taksonomi_id,$3), ad=$4, ceviri='yok' WHERE id=$1 RETURNING id", [oneriId, neu.id, txId, name])
    : await query(
    `INSERT INTO yz_kategori_onerileri(tur, ad, yol, ust_kategori_id, kategori_id, taksonomi_id, durum, kaynak, ipuclari, user_id, ceviri)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'yok') RETURNING id`,
    [admin ? 'alt_oneri' : 'alt_otomatik', name, c.kYol(ust.id) + ' › ' + name, ust.id, neu.id, txId, admin ? 'kabul' : 'otomatik', admin ? 'admin' : kaynak,
      ipuclari ? JSON.stringify(ipuclari) : null, userId]);
  await auditLog('yz.alt_kategori_olustur', admin ? 'admin' : 'api', { userId, hedefTip: 'kategori', hedefId: neu.id, detay: { ad: name, ust: ust.ad, kaynak, oneri_id: kayit.id, google_id: gz.google_id } });
  // Fix 19: jede YZ-Anlage auch im admin_log (wie der Cloud-Weg in yzKategori.kategoriEkle)
  if (!admin) await require('./sistemLog').yaz({ olay: 'yz.kategori_olustur', modul: 'kategoriler', aksiyon: 'olustur', hedefTip: 'kategori', hedefId: neu.id,
    hedefOzet: c.kYol(ust.id) + ' › ' + name, sonraki: { ad: name, yol: c.kYol(ust.id) + ' › ' + name, tur: 'alt_otomatik', es_anlamlar: es, google_id: gz.google_id,
      google_eslesme: gz.google_eslesme, user_id: userId, oneri_id: kayit.id, ipuclari }, kaynak: 'yz-' + kaynak }).catch(() => {});
  invalidate();
  // Übersetzung im Hintergrund (Claude, falls aktiv); sonst bleibt TR + Markierung „eksik“
  cevirBaslat(neu.id, name, c.kYol(ust.id), kayit.id);
  return { kategori: neu, yeni: true, oneri_id: kayit.id };
}

async function altOneri({ name, ust, taksonomiId, kaynak, userId, ipuclari }) {
  const { rows } = await query("SELECT id FROM yz_kategori_onerileri WHERE tur='alt_oneri' AND durum='bekliyor' AND ust_kategori_id=$1 AND lower(ad)=lower($2)", [ust.id, name]);
  if (rows[0]) { await query('UPDATE yz_kategori_onerileri SET adet=adet+1 WHERE id=$1', [rows[0].id]); return rows[0].id; }
  const c = await yukle();
  const r = await query(`INSERT INTO yz_kategori_onerileri(tur, ad, yol, ust_kategori_id, taksonomi_id, durum, kaynak, ipuclari, user_id)
     VALUES('alt_oneri',$1,$2,$3,$4,'bekliyor',$5,$6,$7) RETURNING id`, [name, c.kYol(ust.id) + ' › ' + name, ust.id, taksonomiId, kaynak, ipuclari ? JSON.stringify(ipuclari) : null, userId]);
  await auditLog('yz.alt_kategori_oneri', 'api', { userId, hedefTip: 'yz_oneri', hedefId: r.rows[0].id, detay: { ad: name, ust: ust.ad } });
  return r.rows[0].id;
}

async function anaOneri({ ad, yol = null, taksonomiId = null, kaynak = 'cihaz', userId = null, ipuclari = null }) {
  const name = adHuebsch(ad);
  if (norm(name).length < 3) return null;
  const { rows } = await query("SELECT id FROM yz_kategori_onerileri WHERE tur='ana_oneri' AND durum='bekliyor' AND lower(ad)=lower($1)", [name]);
  if (rows[0]) { await query('UPDATE yz_kategori_onerileri SET adet=adet+1 WHERE id=$1', [rows[0].id]); return rows[0].id; }
  const r = await query(`INSERT INTO yz_kategori_onerileri(tur, ad, yol, taksonomi_id, durum, kaynak, ipuclari, user_id)
     VALUES('ana_oneri',$1,$2,$3,'bekliyor',$4,$5,$6) RETURNING id`, [name, yol, taksonomiId, kaynak, ipuclari ? JSON.stringify(ipuclari) : null, userId]);
  await auditLog('yz.ana_kategori_oneri', 'api', { userId, hedefTip: 'yz_oneri', hedefId: r.rows[0].id, detay: { ad: name, yol } });
  return r.rows[0].id;
}

// Übersetzung eines Kategorienamens in 6 Sprachen (TR ist der Name selbst)
function cevirBaslat(kategoriId, ad, yol, oneriId) {
  setImmediate(async () => {
    try {
      const ai = require('../services/ai.service');
      const c = ai.kategoriCevir ? await ai.kategoriCevir(ad, yol) : null;
      const ok = c && ['de', 'en', 'ar', 'ru', 'uk', 'az'].every((k) => typeof c[k] === 'string' && c[k].trim());
      if (c) await query('UPDATE kategoriler SET ceviriler=$1 WHERE id=$2', [JSON.stringify(c), kategoriId]);
      // Fix 19: Übersetzungen auch als Suchwörter (Dublettenprüfung und Suche in allen Sprachen)
      if (c) await query(`UPDATE kategoriler SET es_anlamlar = (SELECT array_agg(DISTINCT x) FROM unnest(es_anlamlar || $1::text[]) x) WHERE id=$2`,
        [['de', 'en', 'ar', 'ru', 'uk', 'az'].map((d) => typeof c[d] === 'string' ? c[d].trim().toLocaleLowerCase('tr-TR').slice(0, 60) : '').filter(Boolean), kategoriId]);
      if (oneriId) await query('UPDATE yz_kategori_onerileri SET ceviri=$1 WHERE id=$2', [ok ? 'tam' : 'eksik', oneriId]);
    } catch (e) {
      console.warn('[yz] çeviri:', e.message);
      if (oneriId) await query("UPDATE yz_kategori_onerileri SET ceviri='eksik' WHERE id=$1", [oneriId]).catch(() => {});
    }
  });
}

module.exports = {
  norm, slugify, adHuebsch, yukle, invalidate, exportListe, eslestir, ogren, altKategoriOlustur, anaOneri,
  ayarlar, ayarSifirla, yasakliKontrol, cevirBaslat, EK_ES_ANLAM, ETIKET,
};
