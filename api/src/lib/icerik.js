// ════════════════════════════════════════════════════════════════════════════
//  P10 (08.12.2026): pflegbare Inhalte – Duyurular (Hinweisband), Laufband und
//  „Nasıl çalışır?“ der Startseite, FAQ (yardim_makaleleri). Gemeinsam für
//  Admin (admin/icerik.js) und öffentliche Route (routes/duyurular.js).
//
//  - Alle Texte je Sprache als Objekt {tr, de, en, ar, ru, uk, az}; tr ist Pflicht
//    und Rückfall, leere Sprachen zeigen auf der Website den türkischen Text.
//  - Verbotene Begriffe: Duyurular und Laufband mit der vollen Liste
//    (lib/yasakliIfadeler.js, wie Vitrin). FAQ und „Nasıl çalışır?“ dürfen erklären,
//    dass Kap Beni an Zahlung und Übergabe NICHT beteiligt ist – dort gilt die enge
//    Liste (güvence, güvenli ödeme, Treuhand, Kargo takibi, „incelenir“ …).
//  - Startseiten-Texte liegen als JSON in site_ayarlari (icerik_laufband,
//    icerik_nasil_calisir); fehlt der Schlüssel, nutzt die Website ihre festen Texte.
// ════════════════════════════════════════════════════════════════════════════
const { yasakliBul } = require('./yasakliIfadeler');

const DILLER = ['tr', 'de', 'en', 'ar', 'ru', 'uk', 'az'];
const YABANCI = DILLER.slice(1);
const ANAHTAR_LAUFBAND = 'icerik_laufband';
const ANAHTAR_NASIL = 'icerik_nasil_calisir';
const TURLER = ['bilgi', 'uyari', 'kampanya'];   // kampanya = werblich → Bildirim nur mit bildirim_promosyon
const HEDEFLER = ['hepsi', 'web', 'app'];

// Enge Liste für erklärende Texte (FAQ, Nasıl çalışır) – auch in den Fremdsprachen
const DAR = [
  ['güvence', /g[üu]vence/i],
  ['güvenli ödeme', /g[üu]venli\s+[öo]deme/i],
  ['Treuhand / emanet', /treuhand|emanet\s+hesab|escrow/i],
  ['kargo takibi', /kargo\s+takib/i],
  ['incelenir', /incelen/i],
  ['Sattım Gitti', /satt[ıi]m\s*gitti/i],
  ['Käuferschutz / buyer protection', /k[äa]uferschutz|buyer\s+protection|secure\s+payment|sichere\s+zahlung/i],
];
const darBul = (...m) => { const t = m.filter(Boolean).join(' '); return DAR.filter(([, re]) => re.test(t)).map(([ad]) => ad); };
// Volle Liste (Vitrin) + die fremdsprachigen Muster der engen Liste
const katiBul = (...m) => [...new Set([...yasakliBul(...m), ...darBul(...m)])];

class IcerikHata extends Error { constructor(msg, alan) { super(msg); this.alan = alan; this.status = 400; } }
const temiz = (s) => String(s ?? '').replace(/\r\n/g, '\n').trim();

/** Prüft ein Sprachobjekt. max = Höchstlänge je Sprache; zorunlu = TR Pflicht. Liefert {tr, …} ohne leere Sprachen. */
function cokDilli(o, { ad, alan, max, zorunlu = false, satir = false }) {
  const src = o && typeof o === 'object' && !Array.isArray(o) ? o : {};
  const out = {};
  for (const d of DILLER) {
    const v = temiz(src[d]);
    if (!v) continue;
    if (v.length > max) throw new IcerikHata(`${ad} (${d.toUpperCase()}) en fazla ${max} karakter olabilir`, `${alan}-${d}`);
    if (/[<>]/.test(v)) throw new IcerikHata(`${ad} (${d.toUpperCase()}): < ve > kullanılamaz`, `${alan}-${d}`);
    if (!satir && /\n/.test(v)) throw new IcerikHata(`${ad} (${d.toUpperCase()}) tek satır olmalı`, `${alan}-${d}`);
    out[d] = v;
  }
  if (zorunlu && !out.tr) throw new IcerikHata(`${ad} (TR) zorunlu`, `${alan}-tr`);
  return out;
}
const tumMetin = (...objs) => objs.flatMap((o) => Object.values(o || {}));
function yasakKontrol(bul, alan, ...objs) {
  const y = bul(...tumMetin(...objs));
  if (y.length) throw new IcerikHata(`Bu ifadeler kullanılamaz: ${y.join(', ')}`, alan);
}

const IKON = /^ti-[a-z0-9-]{1,40}$/;
// Link: interne Adresse (#/… oder /…) oder https
const LINK = /^(#?\/[A-Za-z0-9/_\-?=&%.~]{0,200}|https:\/\/[^\s<>"'`]{4,280})$/;

/** Duyuru aus dem Admin-Formular prüfen. */
function duyuruDogrula(b) {
  const tur = TURLER.includes(b?.tur) ? b.tur : null;
  if (!tur) throw new IcerikHata('Geçersiz tür', 'tur');
  const hedef = HEDEFLER.includes(b?.hedef) ? b.hedef : null;
  if (!hedef) throw new IcerikHata('Geçersiz hedef', 'hedef');
  const baslik = cokDilli(b.baslik, { ad: 'Başlık', alan: 'baslik', max: 80 });
  const metin = cokDilli(b.metin, { ad: 'Metin', alan: 'metin', max: 240, zorunlu: true });
  const link = temiz(b.link) || null;
  if (link && !LINK.test(link)) throw new IcerikHata('Bağlantı #/… , /… veya https://… olmalı', 'link');
  const link_metin = link ? cokDilli(b.link_metin, { ad: 'Bağlantı metni', alan: 'link_metin', max: 40 }) : {};
  if (link && !link_metin.tr) throw new IcerikHata('Bağlantı metni (TR) zorunlu', 'link_metin-tr');
  const zaman = (v, alan) => {
    if (!v) return null;
    const t = new Date(String(v));
    if (isNaN(t.getTime())) throw new IcerikHata('Geçersiz tarih', alan);
    return t.toISOString();
  };
  const baslangic = zaman(b.baslangic, 'baslangic'), bitis = zaman(b.bitis, 'bitis');
  if (baslangic && bitis && bitis <= baslangic) throw new IcerikHata('Bitiş başlangıçtan sonra olmalı', 'bitis');
  yasakKontrol(katiBul, 'metin-tr', baslik, metin, link_metin);
  return { tur, hedef, baslik, metin, link, link_metin, baslangic, bitis, kapatilabilir: b.kapatilabilir !== false };
}
/** Beim Wieder-Einschalten alter Duyurular dieselbe Prüfung (Liste kann sich geändert haben). */
const duyuruYasak = (d) => katiBul(...tumMetin(d.baslik, d.metin, d.link_metin));

function laufbandDogrula(arr) {
  if (!Array.isArray(arr) || arr.length > 12) throw new IcerikHata('Kayan bant en fazla 12 öğe olabilir', 'laufband');
  const out = arr.map((x, i) => {
    const ikon = String(x?.ikon || '').trim();
    if (!IKON.test(ikon)) throw new IcerikHata(`Öğe ${i + 1}: simge ti-… biçiminde olmalı`, `lb-${i}-ikon`);
    const metin = cokDilli(x.metin, { ad: `Öğe ${i + 1}`, alan: `lb-${i}-metin`, max: 60, zorunlu: true });
    yasakKontrol(katiBul, `lb-${i}-metin-tr`, metin);
    return { ikon, metin, aktif: x.aktif !== false };
  });
  if (!out.some((x) => x.aktif)) throw new IcerikHata('En az bir öğe açık olmalı', 'laufband');
  return out;
}
function nasilDogrula(arr) {
  if (!Array.isArray(arr) || arr.length < 2 || arr.length > 6) throw new IcerikHata('“Nasıl çalışır?” 2–6 adım olmalı', 'nasil');
  return arr.map((x, i) => {
    const ikon = String(x?.ikon || '').trim();
    if (!IKON.test(ikon)) throw new IcerikHata(`Adım ${i + 1}: simge ti-… biçiminde olmalı`, `ns-${i}-ikon`);
    const baslik = cokDilli(x.baslik, { ad: `Adım ${i + 1} başlık`, alan: `ns-${i}-baslik`, max: 50, zorunlu: true });
    const metin = cokDilli(x.metin, { ad: `Adım ${i + 1} metin`, alan: `ns-${i}-metin`, max: 160, zorunlu: true });
    yasakKontrol(darBul, `ns-${i}-metin-tr`, baslik, metin);
    return { ikon, baslik, metin };
  });
}

const SLUG = /^[a-z0-9-]{2,100}$/;
function slugYap(s) {
  const m = { ç: 'c', ğ: 'g', ı: 'i', İ: 'i', ö: 'o', ş: 's', ü: 'u', Ç: 'c', Ğ: 'g', Ö: 'o', Ş: 's', Ü: 'u' };
  return String(s || '').replace(/[çğıİöşüÇĞÖŞÜ]/g, (c) => m[c]).toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
}
/** FAQ-Eintrag: je Sprache {kategori, baslik, icerik}; TR vollständig Pflicht. */
function sssDogrula(b) {
  const diller = {};
  for (const d of DILLER) {
    const x = b?.diller?.[d] || {};
    const kategori = temiz(x.kategori), baslik = temiz(x.baslik), icerik = temiz(x.icerik);
    if (!kategori && !baslik && !icerik) continue;
    if (!kategori || !baslik || !icerik) throw new IcerikHata(`${d.toUpperCase()}: kategori, soru ve cevap birlikte doldurulmalı`, `sss-${d}-baslik`);
    if (kategori.length > 100) throw new IcerikHata(`${d.toUpperCase()}: kategori en fazla 100 karakter`, `sss-${d}-kategori`);
    if (baslik.length > 255) throw new IcerikHata(`${d.toUpperCase()}: soru en fazla 255 karakter`, `sss-${d}-baslik`);
    if (icerik.length > 4000) throw new IcerikHata(`${d.toUpperCase()}: cevap en fazla 4000 karakter`, `sss-${d}-icerik`);
    if (/[<>]/.test(kategori + baslik + icerik)) throw new IcerikHata(`${d.toUpperCase()}: < ve > kullanılamaz`, `sss-${d}-icerik`);
    diller[d] = { kategori, baslik, icerik };
  }
  if (!diller.tr) throw new IcerikHata('Türkçe kategori, soru ve cevap zorunlu', 'sss-tr-baslik');
  const y = darBul(...Object.values(diller).flatMap((x) => [x.kategori, x.baslik, x.icerik]));
  if (y.length) throw new IcerikHata(`Bu ifadeler kullanılamaz: ${y.join(', ')}`, 'sss-tr-icerik');
  const sira = Number.isFinite(Number(b?.sira)) ? Math.max(0, Math.min(9999, Math.round(Number(b.sira)))) : null;
  return { diller, sira };
}

const jsonOku = (s, std) => { try { const v = JSON.parse(s); return v ?? std; } catch { return std; } };

// ── Öffentliche Sicht (Website/App) mit 30-s-Zwischenspeicher je Prozess ──
let _cache = null;
async function oeffentlich(query) {
  if (_cache && Date.now() - _cache.at < 30_000) return _cache.v;
  const [{ rows: ayar }, { rows: duy }] = await Promise.all([
    query('SELECT anahtar, deger FROM site_ayarlari WHERE anahtar = ANY($1)', [[ANAHTAR_LAUFBAND, ANAHTAR_NASIL]]),
    query(`SELECT id, tur, hedef, baslik, metin, link, link_metin, kapatilabilir, ornek, extract(epoch FROM guncelleme)::bigint AS v
             FROM duyurular WHERE aktif AND (baslangic IS NULL OR baslangic <= now()) AND (bitis IS NULL OR bitis > now())
            ORDER BY sira, id LIMIT 5`),
  ]);
  const a = Object.fromEntries(ayar.map((r) => [r.anahtar, r.deger]));
  const laufband = a[ANAHTAR_LAUFBAND] ? jsonOku(a[ANAHTAR_LAUFBAND], null) : null;
  const nasil = a[ANAHTAR_NASIL] ? jsonOku(a[ANAHTAR_NASIL], null) : null;
  const v = {
    duyurular: duy,
    laufband: Array.isArray(laufband) ? laufband.filter((x) => x && x.aktif !== false).map(({ ikon, metin }) => ({ ikon, metin })) : null,
    nasil: Array.isArray(nasil) ? nasil : null,
  };
  _cache = { at: Date.now(), v };
  return v;
}
const onbellekSil = () => { _cache = null; };

module.exports = {
  DILLER, YABANCI, TURLER, HEDEFLER, ANAHTAR_LAUFBAND, ANAHTAR_NASIL, SLUG,
  IcerikHata, cokDilli, duyuruDogrula, duyuruYasak, laufbandDogrula, nasilDogrula, sssDogrula, slugYap,
  katiBul, darBul, jsonOku, oeffentlich, onbellekSil,
};
