// ════════════════════════════════════════════════════════════════════════════
//  YZ-Produkterkennung + fehlende Kategorien anlegen (Fix-Paket 8b, Phase 2, K5 – 10.12.2026)
//
//  Zweistufig, höchstens ZWEI Claude-Aufrufe (kleines Modell, effort low, Zeitlimit, kein Wiederholen):
//   Aufruf 1 (immer): Produkt genau bestimmen (Bild und/oder Aufschrift, Marke, Text; Beispiel ARKO-Tiegel →
//            „El kremi“), danach bis zu 3 Kategorien aus dem LIVE-Baum mit Konfidenz. Fehlt eine passende
//            Haupt-/Unterkategorie, nennt die YZ den fehlenden Namen und die Stelle.
//   Aufruf 2 (nur bei Neuanlage): Modellurteil gegen die Liste vorhandener Kategorien (gleiche Bedeutung,
//            andere Sprache/Schreibweise?), Plausibilität des Namens und die Übersetzungen in 6 Sprachen.
//  Vor Aufruf 2 läuft die eigene Dublettenprüfung (türkische Faltung, Wortstamm, Edit-Distanz, Synonyme,
//  Übersetzungen aus kategoriler.ceviriler, Synonyme der Referenz-Taxonomie). Schwelle: site_ayarlari
//  yz_kategori_benzerlik_esik (Admin). Neuanlage nur mit Mindest-Konfidenz (yz_kategori_min_guven), nach
//  Namensregeln, ohne Sperrbegriffe (lib/yasakliIfadeler + yz_yasakli), nicht aus einem einzelnen Fotowort,
//  mit Ratenbremse je Nutzer/Tag und gesamt. Neue Kategorien sind sofort für alle sichtbar (aktif=true),
//  Namen in 7 Sprachen über kategoriler.ceviriler (SPA: tk()/tkYol über /api/kategoriler/katalog-ceviri).
//  Jede Neuanlage: yz_kategori_onerileri (Admin-Liste), audit_log und admin_log.
//  Unsicher (keine klare Wahl, keine zulässige Neuanlage) → 2–3 Vorschläge, der Nutzer wählt.
//  Websuche: bewusst NICHT (siehe Bericht 27-fix8b-ergebnis.md, Phase 2) – nur Modellwissen.
//  Fix 18 (12.12.2026): Der Baum hat jetzt ~2100 Kategorien (Google-Taxonomie, bis Ebene 4). Deshalb
//  zweistufig: Aufruf 1 sieht nur Ebene 1–2 (Produkt + Hauptkategorie/Gruppe), Aufruf 1b (asama 3, nur Text,
//  ohne Bild) wählt im Teilbaum der besten Gruppe die feinste Kategorie (Ebene 3–4). Fällt 1b aus, gilt
//  das Ergebnis von Aufruf 1. Prüffälle (kontrol) sind inaktiv und daher nie Kandidat.
// ════════════════════════════════════════════════════════════════════════════
const { query, auditLog } = require('../db/pool');
const yz = require('./yzTaksonomi');
const sistemLog = require('./sistemLog');
const { yasakliBul } = require('./yasakliIfadeler');

const DILLER = ['de', 'en', 'ar', 'ru', 'uk', 'az'];
const zahl = (v, d) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
const kurz = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);
const guvenW = (v) => Math.max(0, Math.min(1, Number(v) || 0));

// ── Live-Baum mit Übersetzungen (60 s oder bis invalidate) ──────────────────
let _kat = null;
const bereich = require('./bereich');   // Fix 20: ausgeblendete Bereiche (Araç, Emlak, Kiralama)
const bereichImza = () => bereich.gizliKokler().sort().join(',');
async function katYukle() {
  if (_kat && Date.now() - _kat.t < 60_000 && _kat.imza === bereichImza()) return _kat;
  const { rows } = await query(`SELECT id, ad, slug, COALESCE(parent_id, ust_id) AS ust_id,
      COALESCE(level, CASE WHEN COALESCE(parent_id, ust_id) IS NULL THEN 1 ELSE 2 END) AS level, aktif, ceviriler, es_anlamlar,
      google_id, kontrol
    FROM kategoriler`);
  // Fix 20: Kategorien ausgeblendeter Bereiche gelten für die YZ als inaktiv: nie Kandidat (Aufruf 1/1b, Baumsuche),
  // nie Elternstelle einer Neuanlage (sperrPruefung → 'kontrol'), Namensgleichheit → 'pasif_benzer'. In der DB bleibt alles.
  for (const k of rows) if (bereich.gizliId(k.id)) { k.aktif = false; k.bereich_gizli = true; }
  const byId = new Map(rows.map((k) => [k.id, k]));
  const yol = (id) => { const p = []; let k = byId.get(id); let n = 0; while (k && n++ < 5) { p.unshift(k.ad); k = byId.get(k.ust_id); } return p.join(' › '); };
  const aktivKette = (k) => { let x = k; let n = 0; while (x && n++ < 5) { if (x.aktif === false) return false; x = byId.get(x.ust_id); } return true; };
  _kat = { t: Date.now(), imza: bereichImza(), rows, byId, yol, aktivKette };
  return _kat;
}
function invalidate() { _kat = null; _prompt = null; yz.invalidate(); }
const katAus = (K, k, guven) => ({ id: k.id, slug: k.slug, ad: k.ad, level: k.level, yol: K.yol(k.id), ...(guven != null ? { guven: Math.round(guven * 100) / 100 } : {}) });

// ── Ähnlichkeit ─────────────────────────────────────────────────────────────
// Synonymgruppen (gefaltet, TR/DE/EN): gleiche Gruppe = gleiche Kategorie (Kozmetik/Kosmetik/Güzellik …)
const ES_GRUPPEN = [
  ['kozmetik', 'kosmetik', 'cosmetics', 'cosmetic', 'guzellik', 'beauty', 'guzellik bakim', 'kozmetik bakim', 'kisisel bakim', 'personal care', 'korperpflege', 'koerperpflege'],
  ['makyaj', 'makeup', 'make up', 'schminke'],
  ['krem', 'creme', 'cream', 'kremler', 'cremes', 'creams'],
  ['el kremi', 'handcreme', 'hand cream', 'el kremleri'],
  ['parfum', 'perfume', 'parfuem', 'parfumler', 'koku', 'kokular', 'fragrance', 'duft'],
  ['elektronik', 'electronics', 'elektronika'],
  ['giyim', 'kiyafet', 'clothing', 'kleidung', 'moda', 'fashion', 'giyim aksesuar'],
  ['ayakkabi', 'shoes', 'schuhe'], ['oyuncak', 'toys', 'spielzeug'], ['kitap', 'books', 'bucher', 'buecher'],
  ['mobilya', 'furniture', 'mobel', 'moebel'], ['bahce', 'garden', 'garten'], ['evcil hayvan', 'pet', 'haustier', 'pet shop'],
  ['canta', 'bag', 'tasche', 'cantalar'], ['saat', 'watch', 'uhr', 'saatler'], ['taki', 'jewelry', 'jewellery', 'schmuck', 'bijuteri'],
];
const ES_INDEX = new Map();
ES_GRUPPEN.forEach((g, i) => g.forEach((w) => ES_INDEX.set(w, i)));
// Wortstamm grob: Mehrzahl/Possessiv weg (kremler/kremi → krem, parfümler → parfum, cosmetics → cosmetic)
const kok = (w) => (w.length > 4 ? w.replace(/(leri|lari|ler|lar|si|i|s)$/, '') : w);
const kokPhrase = (n) => n.split(' ').map(kok).join(' ');
function levenshtein(a, b) {
  if (a === b) return 0;
  const m = a.length; const n = b.length;
  if (!m || !n) return m || n;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}
/** Ähnlichkeit zweier Namen 0–1 (1 = gleich). Liefert { skor, neden }. */
function benzerlik(a, b) {
  const na = yz.norm(a); const nb = yz.norm(b);
  if (!na || !nb) return { skor: 0, neden: '' };
  if (na === nb) return { skor: 1, neden: 'aynı ad' };
  const ka = kokPhrase(na); const kb = kokPhrase(nb);
  if (ka === kb) return { skor: 0.97, neden: 'aynı kök' };
  const ga = ES_INDEX.get(na) ?? ES_INDEX.get(ka); const gb = ES_INDEX.get(nb) ?? ES_INDEX.get(kb);
  if (ga != null && ga === gb) return { skor: 0.95, neden: 'eş anlam' };
  const d = levenshtein(ka, kb);
  const ed = 1 - d / Math.max(ka.length, kb.length);
  const ta = new Set(ka.split(' ')); const tb = new Set(kb.split(' '));
  const ortak = [...ta].filter((x) => tb.has(x)).length;
  const jac = ortak / new Set([...ta, ...tb]).size;
  return ed >= jac ? { skor: ed, neden: 'yazım benzer' } : { skor: jac * 0.9, neden: 'ortak kelime' };
}
// Vergleichsnamen einer Kategorie: Name, Übersetzungen, Synonyme der verknüpften Taxonomie-Knoten
function namenVon(k, txSyn) {
  const out = [k.ad];
  if (k.ceviriler && typeof k.ceviriler === 'object') for (const d of DILLER) if (typeof k.ceviriler[d] === 'string') out.push(k.ceviriler[d]);
  for (const s of txSyn.get(k.id) || []) out.push(s);
  for (const s of k.es_anlamlar || []) out.push(s);   // Fix 18: Suchwörter der Kategorie
  return out;
}
async function txSynonyme() {
  const c = await yz.yukle();
  const m = new Map();
  for (const n of c.tx) if (n.canli_kategori_id) m.set(n.canli_kategori_id, [...(m.get(n.canli_kategori_id) || []), n.ad, ...(n.es_anlamlar || []).slice(0, 12)]);
  return m;
}
/** Beste Übereinstimmung für `ad` unter den Kategorien, die `filter(k)` erfüllen (auch inaktive). */
async function benzerBul(ad, filter) {
  const K = await katYukle(); const syn = await txSynonyme();
  let best = null;
  for (const k of K.rows) {
    if (!filter(k)) continue;
    for (const n of namenVon(k, syn)) {
      const b = benzerlik(ad, n);
      if (!best || b.skor > best.skor) best = { kat: k, skor: b.skor, neden: b.neden, ueber: n };
    }
  }
  return best;
}
const istUnter = (K, k, ustId) => { let x = K.byId.get(k.ust_id); let n = 0; while (x && n++ < 4) { if (x.id === ustId) return true; x = K.byId.get(x.ust_id); } return false; };

// ── Fix 19 (12.12.2026): erst im bestehenden Baum suchen, dann erst anlegen ─────
// Burak: „Çanta & Aksesuar“ für ein Gamepad darf nicht wieder passieren. Vor jeder Neuanlage (Haupt- und
// Unterkategorie, Handy- und Cloud-Weg) werden Produkt- und Kategoriename (TR + Übersetzungen) gegen den
// ganzen Live-Baum (Namen, Übersetzungen, Suchwörter es_anlamlar, Taxonomie-Synonyme) und über die interne
// Google-Zuordnung (google_taksonomi → kategoriler.google_id) gesucht. Google-Namen bleiben intern.
let _g = null;
async function googleYukle() {
  if (_g && Date.now() - _g.t < 600_000) return _g;
  const { rows } = await query('SELECT id, ust_id, ebene, ad, durum FROM google_taksonomi');
  const byId = new Map(rows.map((r) => [r.id, r]));
  const idx = new Map();
  for (const r of rows) {
    for (const d of ['tr', 'en', 'de']) {
      const v = r.ad && r.ad[d];
      if (typeof v !== 'string') continue;
      const key = kokPhrase(yz.norm(v));
      if (key.length < 3) continue;
      if (!idx.has(key)) idx.set(key, []);
      if (!idx.get(key).includes(r)) idx.get(key).push(r);
    }
  }
  _g = { t: Date.now(), byId, idx };
  return _g;
}
const googleKette = (G, n) => { const out = []; let x = n; let i = 0; while (x && i++ < 8) { out.push(x); x = G.byId.get(x.ust_id); } return out; };
/** Google-Knoten mit gleichem Namen/Wortstamm (TR, EN oder DE) zu einem der Begriffe; der tiefste gewinnt. */
async function googleBul(begriffe) {
  const G = await googleYukle();
  for (const b of begriffe) {
    const key = kokPhrase(yz.norm(b));
    if (key.length < 3) continue;
    const l = G.idx.get(key);
    if (l && l.length) return [...l].sort((a, c) => c.ebene - a.ebene)[0];
  }
  return null;
}
/** Ausgeschlossener Bereich? Knoten oder Vorfahr 'haric' (Waffen, Tabak, Alkohol, Erotik, Medikamente …) oder 'pruefen'. */
function googleSperre(G, n) {
  for (const x of googleKette(G, n)) { if (x.durum === 'haric') return 'haric'; if (x.durum === 'pruefen') return 'pruefen'; }
  return null;
}
/**
 * Passendste vorhandene Kategorie für die Begriffe. `unter` = nur in diesem Teilbaum (Schwelle esik),
 * sonst im ganzen Baum (strengere Schwelle). Nur aktive Kategorien ab Ebene 2, keine Prüffälle.
 * Rückgabe { kat, skor, neden, ueber, weg: 'ad'|'google' } oder null.
 */
async function vorhandeneSuche(begriffe, { esik = 0.85, unter = null } = {}) {
  const K = await katYukle();
  const liste = [...new Set((begriffe || []).map((b) => kurz(b, 80)).filter((b) => yz.norm(b).length >= 3))];
  if (!liste.length) return null;
  const ok = (k) => k.aktif !== false && K.aktivKette(k) && (k.level || 1) > 1 && !k.kontrol
    && (!unter || k.id === unter || istUnter(K, k, unter));
  let best = null;
  for (const b of liste) {
    const m = await benzerBul(b, ok);
    if (m && (!best || m.skor > best.skor)) best = m;
  }
  const schwelle = unter ? esik : Math.min(0.99, esik + 0.08);
  if (best && best.skor >= schwelle) return { kat: best.kat, skor: best.skor, neden: best.neden, ueber: best.ueber, weg: 'ad' };
  const G = await googleYukle();
  const g = await googleBul(liste);
  if (g && !googleSperre(G, g)) {
    const t = K.rows.filter((k) => k.google_id === g.id && ok(k)).sort((a, c) => (c.level || 1) - (a.level || 1));
    if (t[0]) return { kat: t[0], skor: 0.9, neden: 'google', ueber: String(g.id), weg: 'google' };
  }
  return null;
}
/**
 * Darf hier angelegt werden? Nein, wenn die Elternkette einen Prüffall/inaktive Kategorie enthält oder der
 * Name (bzw. das Produkt) einem ausgeschlossenen/zu prüfenden Google-Bereich entspricht.
 * Rückgabe null = erlaubt, sonst Grund ('kontrol', 'haric', 'pruefen').
 */
async function sperrPruefung(begriffe, ust) {
  const K = await katYukle();
  let x = ust; let n = 0;
  while (x && n++ < 5) { if (x.kontrol || x.aktif === false) return 'kontrol'; x = K.byId.get(x.ust_id); }
  const G = await googleYukle();
  const g = await googleBul((begriffe || []).filter(Boolean));
  if (g) { const s = googleSperre(G, g); if (s) return s; }
  if (ust && ust.google_id && G.byId.get(ust.google_id)) { const s = googleSperre(G, G.byId.get(ust.google_id)); if (s === 'haric') return s; }
  return null;
}
/** Google-ID für eine neue Kategorie: eigener Treffer (exakt), sonst die der Elternkategorie (ust). */
async function googleFuerNeu(begriffe, ust) {
  const G = await googleYukle();
  const g = await googleBul((begriffe || []).filter(Boolean));
  if (g && !googleSperre(G, g)) return { google_id: g.id, google_eslesme: 'exakt' };
  if (ust && ust.google_id) return { google_id: ust.google_id, google_eslesme: 'ust' };
  return { google_id: null, google_eslesme: 'yok' };
}
/** Suchwörter einer neuen Kategorie: Name, ASCII-Variante, Übersetzungen (klein), Produktname – ohne Dubletten. */
function esAnlamlarFuer(name, ceviri, ekler = []) {
  const out = [];
  const add = (s) => { const v = String(s || '').replace(/\s+/g, ' ').trim().toLocaleLowerCase('tr-TR').slice(0, 60); if (v.length >= 2 && !out.includes(v)) out.push(v); };
  add(name); add(yz.norm(name));
  for (const e of ekler) { add(e); add(yz.norm(e)); }
  if (ceviri && typeof ceviri === 'object') for (const d of DILLER) add(ceviri[d]);
  return out.slice(0, 16);
}

// ── Namensregeln ────────────────────────────────────────────────────────────
const GENEL = new Set(['diger', 'digerleri', 'urun', 'urunler', 'cesitli', 'genel', 'test', 'deneme', 'kategori', 'other', 'misc', 'yeni', 'satilik', 'ikinci el', 'sifir', 'esya', 'esyalar']);
/** Prüft einen vorgeschlagenen Kategorienamen. Rückgabe null = zulässig, sonst Fehlercode. */
async function adKontrol(ad, { marka = '', model = '', metin = '', urun = '' } = {}) {
  const name = yz.adHuebsch(ad);
  const n = yz.norm(name);
  if (n.length < 3 || name.length > 40) return 'uzunluk';
  if (!/^[\p{L}][\p{L} &,\-]*$/u.test(name)) return 'karakter';
  const woerter = n.split(' ');
  if (woerter.length > 4) return 'kelime';
  if (GENEL.has(n) || GENEL.has(kokPhrase(n))) return 'genel';
  if (yasakliBul(name).length) return 'yasakli_ifade';
  if (yz.yasakliKontrol(await yz.yukle(), name)) return 'yasakli_urun';
  if ((marka && n === yz.norm(marka)) || (model && n === yz.norm(model))) return 'marka';
  // Kein Anlegen aus einem Einzelwort auf dem Foto: ein Wort, das wörtlich im Fototext steht,
  // aber nicht zum erkannten Produkttyp gehört (z. B. Slogan „Fresh“, Ortsname)
  if (woerter.length === 1 && metin) {
    const im = ' ' + yz.norm(metin) + ' ';
    const u = ' ' + kokPhrase(yz.norm(urun)) + ' ';
    if (im.includes(' ' + n + ' ') && !u.includes(' ' + kok(n) + ' ') && !u.includes(kok(n))) return 'foto_kelime';
  }
  return null;
}

// ── Claude-Anbindung (bzw. Attrappe für Tests) ──────────────────────────────
let _attrappe = null;
/** Nur Tests: fn({ asama: 1|2, system, content }) → JSON. null = echte Anbindung. */
function attrappeSetzen(fn) { _attrappe = fn; }
// Testinstanz (API :3911 aus dem Arbeitsbaum, beide Variablen gesetzt): Antwort steht im Eingabetext
// als „ATTRAPPE1:{…}“ bzw. „ATTRAPPE2:{…}“. Auf dem Staging-Dienst nie gesetzt.
function umgebungsAttrappe({ asama, content }) {
  const text = (Array.isArray(content) ? content : []).filter((b) => b.type === 'text').map((b) => b.text).join('\n');
  const m = text.match(new RegExp(`ATTRAPPE${asama}:(\\{[^\\n]*\\})`));
  if (!m) { const e = new Error('attrappe: keine Antwort'); e.kod = 'hata'; throw e; }
  return JSON.parse(m[1]);
}
async function cagir(asama, opt) {
  if (_attrappe) return _attrappe({ asama, ...opt });
  if (process.env.YZ_TEST_ATTRAPPE === '1' && process.env.KAPBENI_TEST_INSTANZ === '1') return umgebungsAttrappe({ asama, ...opt });
  const ai = require('../services/ai.service');
  return ai.claudeYapi(opt);
}

// ── Aufruf 1: Produkt bestimmen, dann Kategorie ─────────────────────────────
const CEV = { type: 'object', properties: Object.fromEntries(DILLER.map((d) => [d, { type: 'string' }])), required: DILLER, additionalProperties: false };
const SCHEMA1 = {
  type: 'object',
  properties: {
    urun_turu: { type: 'string' }, urun_ceviri: CEV, kanit: { type: 'string' }, urun_guven: { type: 'number' },
    baslik: { type: 'string' }, marka: { type: 'string' }, model: { type: 'string' },
    adaylar: { type: 'array', items: { type: 'object', properties: { kategori_id: { type: 'integer' }, guven: { type: 'number' } }, required: ['kategori_id', 'guven'], additionalProperties: false } },
    eksik_ust_id: { type: 'integer' }, eksik_ana_ad: { type: 'string' }, eksik_alt_ad: { type: 'string' }, eksik_guven: { type: 'number' },
    yasakli: { type: 'boolean' }, yasakli_grup: { type: 'string' },
  },
  required: ['urun_turu', 'urun_ceviri', 'kanit', 'urun_guven', 'baslik', 'marka', 'model', 'adaylar', 'eksik_ust_id', 'eksik_ana_ad', 'eksik_alt_ad', 'eksik_guven', 'yasakli', 'yasakli_grup'],
  additionalProperties: false,
};
let _prompt = null;
async function system1() {
  const K = await katYukle(); const c = await yz.yukle();
  if (_prompt && _prompt.t === K.t) return _prompt.text;
  // Fix 18: Stufe 1 nur Ebene 1–2; die feinere Wahl macht teilbaumWahl() (asama 3)
  const satir = K.rows.filter((k) => k.aktif !== false && K.aktivKette(k) && (k.level || 1) <= 2)
    .map((k) => `${k.id} | ${K.yol(k.id)}`).sort((a, b) => a.split(' | ')[1].localeCompare(b.split(' | ')[1], 'tr')).join('\n');
  const yas = c.yasakli.map((y) => `- ${y.grup}: ${(y.ornekler || []).join(', ')}`).join('\n');
  const text = `Sen kapbeni.com (Türkiye, ikinci el ve sıfır ürün ilan sitesi) için ürün tanıma asistanısın. İki adımda çalış.

ADIM 1 – Ürünü kesin belirle. Fotoğraftaki/metindeki yazıyı, markayı, ambalajı, şekli ve bildiğin marka/ürün bilgisini kullan.
- urun_turu: ürünün NE olduğu; Türkçe, genel ürün türü (marka değil), 1–4 kelime. Örnek: üzerinde ARKO yazan krem kutusu → "El kremi".
- urun_ceviri: urun_turu'nun de, en, ar, ru, uk, az çevirisi (ar Arap, ru/uk Kiril, az Latin alfabesi).
- kanit: buna nasıl vardığın, tek kısa cümle (okunan yazı, marka bilgisi, şekil).
- urun_guven: 0–1, ürün türünden ne kadar eminsin.

ADIM 2 – Kategori. Aşağıdaki canlı kategori listesinden (ana kategori ve grup) bu ürün türüne uyan en ayrıntılı kategorileri seç. Daha ayrıntılı alt kategoriler sonraki adımda seçilecek.
- adaylar: en çok 3, en iyisi önce, guven 0–1. Ürün türüyle gerçekten örtüşmeyen kategoriyi önerme (krem → mutfak gereçleri YANLIŞ). Emin değilsen düşük guven ver.
- Listede ürün türüne uyan kategori YOKSA: eksik_ust_id = ürünün girmesi gereken mevcut ana veya ara kategorinin id'si, eksik_alt_ad = eksik alt kategorinin kısa genel Türkçe adı (ör. "Kremler", "Parfümler").
  Hiçbir ana kategori uymuyorsa eksik_ust_id = 0, eksik_ana_ad = yeni ana kategorinin genel adı (ör. "Kozmetik") ve eksik_alt_ad.
  Ad asla marka, model, fotoğraftaki tek bir kelime veya cümle olmasın; 1–3 kelime, genel ürün grubu. eksik_guven: 0–1.
  Uygun kategori varsa eksik_ust_id = 0 ve eksik_ana_ad / eksik_alt_ad boş.
- baslik: Türkçe, en çok 70 karakter, "Marka Model Ürün türü"; fiyat, telefon, iletişim yazma. Emin olmadığın marka/modeli boş bırak, uydurma.
- yasakli: ürün aşağıdaki yasaklı gruplardan birindeyse true ve yasakli_grup = grup adı; o zaman adaylar boş ve eksik alanlar boş.

Yasaklı ürün grupları:
${yas}

Kategori listesi (id | yol):
${satir}`;
  _prompt = { t: K.t, text };
  return text;
}

// ── Aufruf 1b (Fix 18): feinste Kategorie im Teilbaum der besten Gruppe ─────
const SCHEMA_TEIL = {
  type: 'object',
  properties: {
    adaylar: SCHEMA1.properties.adaylar,
    eksik_ust_id: { type: 'integer' }, eksik_alt_ad: { type: 'string' }, eksik_guven: { type: 'number' },
  },
  required: ['adaylar', 'eksik_ust_id', 'eksik_alt_ad', 'eksik_guven'],
  additionalProperties: false,
};
const SYSTEM_TEIL = `Sen kapbeni.com (Türkiye, ilan sitesi) için kategori seçicisisin. Ürün önceden belirlendi.
Aşağıdaki listeden (yalnızca bu alt ağaç) ürüne uyan EN AYRINTILI kategorileri seç.
- adaylar: en çok 3, en iyisi önce, guven 0–1. Ürünle gerçekten örtüşmeyen kategoriyi önerme. Hiçbir alt kategori uymuyorsa listenin ilk satırını (üst kategori) ver.
- Listede uygun alt kategori yoksa: eksik_ust_id = ürünün girmesi gereken listedeki kategorinin id'si, eksik_alt_ad = kısa genel Türkçe ad (marka/model değil, 1–3 kelime), eksik_guven 0–1. Varsa eksik_ust_id = 0, eksik_alt_ad boş, eksik_guven 0.`;

async function teilbaumWahl(r, { model, ipucu = '' } = {}) {
  if (!r || r.yasakli) return r;
  const K = await katYukle();
  const top = (Array.isArray(r.adaylar) ? r.adaylar : [])
    .map((x) => ({ k: K.byId.get(Number(x && x.kategori_id)), g: guvenW(x && x.guven) }))
    .filter((x) => x.k && x.k.aktif !== false && K.aktivKette(x.k)).sort((a, b) => b.g - a.g)[0];
  if (!top) return r;
  const wurzel = top.k;
  const teil = K.rows.filter((k) => k.aktif !== false && K.aktivKette(k) && istUnter(K, k, wurzel.id));
  if (!teil.length) return r;
  const liste = [wurzel, ...teil].map((k) => `${k.id} | ${K.yol(k.id)}`).join('\n');
  const text = [`Ürün türü: ${kurz(r.urun_turu, 80)}`, r.baslik ? `Başlık: ${kurz(r.baslik, 70)}` : '', r.kanit ? `Kanıt: ${kurz(r.kanit, 200)}` : '',
    ipucu ? `\n${ipucu}` : '', `\nKategori listesi (id | yol):\n${liste}`].filter(Boolean).join('\n');
  let t;
  try { t = await cagir(3, { model, system: SYSTEM_TEIL, content: [{ type: 'text', text }], schema: SCHEMA_TEIL, timeout: 15_000, maxTokens: 600 }); }
  catch (e) { console.warn('[yzKategori] teilbaum:', e.kod || '', e.message); return r; }
  if (!t || typeof t !== 'object') return r;
  const imAst = (id) => { const k = K.byId.get(Number(id)); return k && (k.id === wurzel.id || istUnter(K, k, wurzel.id)) ? k : null; };
  const out = { ...r, asama_teil: wurzel.id };
  const gueltig = (Array.isArray(t.adaylar) ? t.adaylar : []).filter((x) => x && imAst(x.kategori_id));
  if (gueltig.length) out.adaylar = gueltig;
  if (t.eksik_alt_ad && Number(t.eksik_ust_id) && imAst(t.eksik_ust_id)) {
    out.eksik_ust_id = Number(t.eksik_ust_id); out.eksik_alt_ad = t.eksik_alt_ad; out.eksik_ana_ad = ''; out.eksik_guven = t.eksik_guven;
  }
  return out;
}

// ── Aufruf 2: Modellurteil gegen vorhandene Kategorien + Übersetzungen ──────
const SCHEMA2 = {
  type: 'object',
  properties: { ana_ayni_id: { type: 'integer' }, alt_ayni_id: { type: 'integer' }, ana_uygun: { type: 'boolean' }, alt_uygun: { type: 'boolean' }, yer_uygun: { type: 'boolean' }, ana_ceviri: CEV, alt_ceviri: CEV },
  required: ['ana_ayni_id', 'alt_ayni_id', 'ana_uygun', 'alt_uygun', 'yer_uygun', 'ana_ceviri', 'alt_ceviri'],
  additionalProperties: false,
};
const SYSTEM2 = `Bir Türk ilan sitesinde (Kap Beni) yapay zekâ eksik bir kategori açmak istiyor. Karar ver ve çevir.
- ana_ayni_id / alt_ayni_id: Listedeki mevcut kategorilerden biri önerilen adla AYNI anlama geliyorsa (eş anlam, yazım farkı, başka dil, neredeyse aynı kapsam; ör. Kozmetik = Kosmetik = Güzellik) onun id'si, yoksa 0. Yalnızca kapsamı gerçekten aynıysa eşle.
- ana_uygun / alt_uygun: ad genel ve anlamlı bir ürün grubu adı mı? Marka, model, rastgele kelime, cümle, reklam, hakaret, yasaklı ürün veya tek bir ürünün adı ise false. Önerilmeyen ad için true yaz.
- yer_uygun: alt kategorinin yeri (üst kategori yolu) ürün için mantıklı mı? Ürün o dalda aranır mı? (ör. oyun kumandası → Giyim & Aksesuar YANLIŞ, Elektronik › Oyun YANLIŞ DEĞİL). Alt kategori önerilmiyorsa true.
- ana_ceviri / alt_ceviri: adın de, en, ar, ru, uk, az çevirisi; kısa mağaza menüsü adı, marka ekleme. ar Arap alfabesi, ru ve uk Kiril, az Latin alfabesi. Önerilmeyen ad için boş metinler.`;

async function urteil({ urun, anaAd, altAd, anaKat, model }) {
  const K = await katYukle(); const syn = await txSynonyme();
  const anaListe = K.rows.filter((k) => (k.level || 1) === 1).map((k) => `${k.id} | ${k.ad}${k.aktif === false ? ' (pasif)' : ''}`).join('\n');
  // Kandidaten für die Unterkategorie: Geschwister unter der Zielstelle + die ähnlichsten im ganzen Baum
  let altListe = '';
  if (altAd) {
    const kand = K.rows.filter((k) => (k.level || 1) > 1).map((k) => ({ k, s: Math.max(...namenVon(k, syn).map((n) => benzerlik(altAd, n).skor)) + (anaKat && (k.ust_id === anaKat.id || istUnter(K, k, anaKat.id)) ? 0.5 : 0) }))
      .sort((a, b) => b.s - a.s).slice(0, 25);
    altListe = kand.map(({ k }) => `${k.id} | ${K.yol(k.id)}${k.aktif === false ? ' (pasif)' : ''}`).join('\n');
  }
  const text = `Ürün: ${urun}
Önerilen ana kategori: ${anaAd ? anaAd + ' (yeni)' : (anaKat ? K.yol(anaKat.id) + ' (mevcut, değerlendirme gerekmez)' : '-')}
Önerilen alt kategori: ${altAd || '-'}${anaKat && altAd ? ` (yeri: ${K.yol(anaKat.id)})` : ''}

Mevcut ana kategoriler (id | ad):
${anaListe}
${altAd ? `\nAlt kategori için en yakın mevcut kategoriler (id | yol):\n${altListe}` : ''}`;
  return cagir(2, { model, system: SYSTEM2, content: [{ type: 'text', text }], schema: SCHEMA2, timeout: 15_000, maxTokens: 800 });
}

// ── Anlegen ─────────────────────────────────────────────────────────────────
async function kategoriEkle({ ad, ust, ceviri, userId, kaynak, urun }) {
  const K = await katYukle();
  const name = yz.adHuebsch(ad);
  // Gleichzeitige Anlage desselben Namens: frisch aus der DB prüfen
  const { rows: dup } = await query(`SELECT id FROM kategoriler WHERE lower(ad)=lower($1) AND COALESCE(parent_id, ust_id) IS NOT DISTINCT FROM $2 LIMIT 1`, [name, ust ? ust.id : null]);
  if (dup[0]) { invalidate(); const K2 = await katYukle(); return { kat: K2.byId.get(dup[0].id), yeni: false }; }
  let slug = yz.slugify(name);
  const belegt = async (s) => (await query('SELECT 1 FROM kategoriler WHERE slug=$1', [s])).rows.length > 0;
  if (await belegt(slug) && ust) slug = yz.slugify(ust.slug + '-' + name);
  for (let i = 2; await belegt(slug) && i < 30; i++) slug = yz.slugify((ust ? ust.slug + '-' : '') + name) + '-' + i;
  const cev = {};
  for (const d of DILLER) if (ceviri && typeof ceviri[d] === 'string' && ceviri[d].trim()) cev[d] = kurz(ceviri[d], 80);
  const tam = DILLER.every((d) => cev[d]);
  const level = ust ? (ust.level || 1) + 1 : 1;
  let sira = 999;
  if (!ust) sira = (await query('SELECT COALESCE(max(COALESCE(sort_order, sira)),0)+1 s FROM kategoriler WHERE COALESCE(parent_id, ust_id) IS NULL')).rows[0].s;
  // Fix 19: Herkunft 'yz', Suchwörter (inkl. ASCII-Variante und Übersetzungen), interne Google-Zuordnung
  const gz = await googleFuerNeu([name, cev.en, urun], ust);
  const es = esAnlamlarFuer(name, cev, urun && yz.norm(urun) !== yz.norm(name) ? [urun] : []);
  const { rows: [neu] } = await query(
    `INSERT INTO kategoriler(slug, ad, ust_id, parent_id, level, aktif, sira, sort_order, yz_olusturdu, ceviriler, kaynak, es_anlamlar, google_id, google_eslesme${ust ? '' : ', icon'})
     VALUES($1,$2,$3,$3,$4,true,$5,$5,true,$6,'yz',$7,$8,$9${ust ? '' : ",'ti-package'"}) RETURNING id`,
    [slug, name, ust ? ust.id : null, level, sira, Object.keys(cev).length ? JSON.stringify(cev) : null, es, gz.google_id, gz.google_eslesme]);
  const yol = (ust ? K.yol(ust.id) + ' › ' : '') + name;
  // Referenz-Taxonomie: Knoten kaynak='yz', damit die kostenlose Stufe (/eslestir) den Namen künftig findet
  const c = await yz.yukle();
  const ustTx = ust ? c.tx.find((x) => x.canli_kategori_id === ust.id) : null;
  await query(`INSERT INTO yz_taksonomi(yol, ad, slug, ebene, ust_id, canli_kategori_id, kaynak, es_anlamlar)
     VALUES($1,$2,$3,$4,$5,$6,'yz',$7) ON CONFLICT (yol) DO UPDATE SET canli_kategori_id=EXCLUDED.canli_kategori_id`,
  [ustTx ? `${ustTx.yol} > ${name}` : yol.replace(/ › /g, ' > '),
    name, 'yz-' + slug, Math.min(4, ustTx ? ustTx.ebene + 1 : level), ustTx ? ustTx.id : null, neu.id, Object.values(cev).slice(0, 6)]).catch((e) => console.warn('[yzKategori] taksonomi:', e.message));
  const tur = ust ? 'alt_otomatik' : 'ana_otomatik';
  const { rows: [kayit] } = await query(
    `INSERT INTO yz_kategori_onerileri(tur, ad, yol, ust_kategori_id, kategori_id, durum, kaynak, ipuclari, user_id, ceviri)
     VALUES($1,$2,$3,$4,$5,'otomatik',$6,$7,$8,$9) RETURNING id`,
    [tur, name, yol, ust ? ust.id : null, neu.id, kaynak, JSON.stringify({ urun: kurz(urun, 80) }), userId, tam ? 'tam' : (Object.keys(cev).length ? 'eksik' : 'yok')]);
  await auditLog('yz.kategori_olustur', 'api', { userId, hedefTip: 'kategori', hedefId: neu.id, detay: { ad: name, yol, tur, kaynak, urun: kurz(urun, 80), oneri_id: kayit.id, google_id: gz.google_id } });
  await sistemLog.yaz({ olay: 'yz.kategori_olustur', modul: 'kategoriler', aksiyon: 'olustur', hedefTip: 'kategori', hedefId: neu.id, hedefOzet: yol,
    sonraki: { ad: name, yol, tur, ceviriler: cev, es_anlamlar: es, google_id: gz.google_id, google_eslesme: gz.google_eslesme, urun: kurz(urun, 80), user_id: userId, oneri_id: kayit.id }, kaynak: 'yz-' + kaynak });
  invalidate();
  const K2 = await katYukle();
  return { kat: K2.byId.get(neu.id), yeni: true };
}

/**
 * Fehlende Kategorie prüfen und ggf. anlegen. Rückgabe { kategori, yeni, yeni_ana } oder { sebep }.
 */
async function eksikIsle(r, { userId, kaynak, metin, model }) {
  const a = await yz.ayarlar();
  const K = await katYukle();
  const minG = zahl(a.yz_kategori_min_guven, 0.8);
  const esik = zahl(a.yz_kategori_benzerlik_esik, 0.85);
  const urun = kurz(r.urun_turu, 80);
  // E2E5: Das Modell gibt für echte Lücken (Cezve, Nazar boncuğu) eksik_guven 0,70–0,75 an, nie 0,8 – damit wurde nie angelegt.
  // Das Produkt muss weiter sicher erkannt sein (minG); für die Lücke reichen minG − 0,10, weil danach Baumsuche,
  // Sperrbereiche und das Modellurteil (Aufruf 2) jede Neuanlage zusätzlich prüfen.
  const minEksik = Math.max(0.5, Math.round((minG - 0.1) * 100) / 100);
  if (!urun || guvenW(r.eksik_guven) < minEksik || guvenW(r.urun_guven) < minG) return { sebep: 'dusuk_guven' };
  if (!userId) return { sebep: 'giris' };
  let ust = r.eksik_ust_id ? K.byId.get(Number(r.eksik_ust_id)) : null;
  if (ust && (ust.aktif === false || !K.aktivKette(ust))) ust = null;
  if (ust && (ust.level || 1) >= 3) return { sebep: 'seviye' };
  let anaAd = !ust ? yz.adHuebsch(kurz(r.eksik_ana_ad, 60)) : '';
  let altAd = yz.adHuebsch(kurz(r.eksik_alt_ad, 60));
  if (!ust && !anaAd) return { sebep: 'ust_yok' };
  for (const ad of [anaAd, altAd].filter(Boolean)) {
    const f = await adKontrol(ad, { marka: r.marka, model: r.model, metin, urun });
    if (f) return { sebep: 'ad_' + f };
  }
  // Fix 19: erst den bestehenden Baum durchsuchen (Produkt TR + Übersetzungen, vorgeschlagener Name;
  // Namen, Übersetzungen, Suchwörter, Google-Zuordnung). Zuerst unter der vorgeschlagenen Stelle, dann überall.
  const urunCev = r.urun_ceviri && typeof r.urun_ceviri === 'object' ? DILLER.map((d) => r.urun_ceviri[d]).filter((x) => typeof x === 'string') : [];
  const begriffe = [altAd, urun, ...urunCev];
  // 1. Das Produkt selbst (was es IST) im ganzen Baum – geht vor der vorgeschlagenen Stelle
  {
    const v = await vorhandeneSuche([urun, ...urunCev], { esik });
    if (v) return { kategori: katAus(K, v.kat), yeni: false, benzer: 'mevcut_' + v.neden };
  }
  // 2. Vorgeschlagener Name unter der vorgeschlagenen Stelle, 3. überall
  if (ust) {
    const v = await vorhandeneSuche(begriffe, { esik, unter: ust.id });
    if (v) return { kategori: katAus(K, v.kat), yeni: false, benzer: 'mevcut_' + v.neden };
  }
  {
    const v = await vorhandeneSuche(anaAd ? [...begriffe, anaAd] : begriffe, { esik });
    if (v) return { kategori: katAus(K, v.kat), yeni: false, benzer: 'mevcut_' + v.neden };
  }
  // Fix 20: ausgeblendeter Bereich (Araç, Emlak, Kiralama) = Sperrliste. Gehört das Produkt dorthin (Name passt zu einer
  // Kategorie des Bereichs oder Sperrbegriff wie „Gayrimenkul“, „Otomobil“, „Günlük kiralık“), wird nirgends neu angelegt.
  {
    const gb = bereich.sperrBegriff(urun, altAd, anaAd, ...urunCev);
    if (gb) return { sebep: 'bereich_gizli_' + gb };
    const m = await (async () => { let best = null; for (const b of [urun, altAd, anaAd, ...urunCev].filter((x) => yz.norm(x || '').length >= 3)) {
      const x = await benzerBul(b, (k) => !!k.bereich_gizli); if (x && (!best || x.skor > best.skor)) best = x; } return best; })();
    if (m && m.skor >= esik) return { sebep: 'bereich_gizli' };
  }
  // Fix 19: keine Anlage in ausgeschlossenen Bereichen (Google 'haric'/'pruefen', Prüffälle, inaktive Äste)
  {
    const s = await sperrPruefung([altAd, anaAd, urun, r.urun_ceviri && r.urun_ceviri.en].filter(Boolean), ust);
    if (s) return { sebep: 'haric_' + s };
  }
  // Eigene Dublettenprüfung (vor jedem Aufruf 2)
  let anaKat = ust;
  if (anaAd) {
    const m = await benzerBul(anaAd, (k) => (k.level || 1) === 1);
    if (m && m.skor >= esik) { if (m.kat.aktif === false) return { sebep: 'pasif_benzer' }; anaKat = m.kat; anaAd = ''; }
  }
  if (altAd) {
    let m = anaKat ? await benzerBul(altAd, (k) => istUnter(K, k, anaKat.id)) : null;
    if (!(m && m.skor >= esik)) { const g = await benzerBul(altAd, (k) => (k.level || 1) > 1); m = g && g.skor >= Math.min(0.99, esik + 0.08) ? g : null; }
    if (m && m.skor >= esik) { if (m.kat.aktif === false || !K.aktivKette(m.kat)) return { sebep: 'pasif_benzer' }; return { kategori: katAus(K, m.kat), yeni: false, benzer: m.neden }; }
  }
  if (!anaAd && !altAd) return anaKat ? { kategori: katAus(K, anaKat), yeni: false } : { sebep: 'ust_yok' };
  if (anaAd && a.yz_otomatik_ana_aktif === '0') { await yz.anaOneri({ ad: anaAd, kaynak, userId, ipuclari: { urun } }).catch(() => {}); return { sebep: 'ana_kapali', ana_oneri: anaAd }; }
  if (!anaAd && a.yz_otomatik_alt_aktif === '0') { await query(`INSERT INTO yz_kategori_onerileri(tur, ad, yol, ust_kategori_id, durum, kaynak, user_id) VALUES('alt_oneri',$1,$2,$3,'bekliyor',$4,$5)`, [altAd, K.yol(anaKat.id) + ' › ' + altAd, anaKat.id, kaynak, userId]).catch(() => {}); return { sebep: 'alt_kapali' }; }
  // Bremsen: je Nutzer und gesamt pro Tag
  const { rows: [z] } = await query(`SELECT count(*) FILTER (WHERE user_id=$1)::int benim, count(*)::int hepsi FROM yz_kategori_onerileri
      WHERE tur IN ('ana_otomatik','alt_otomatik') AND olusturma >= CURRENT_DATE`, [userId]);
  if (z.benim >= Math.max(0, parseInt((kaynak === 'aktarim' ? a.yz_kategori_kurumsal_gunluk || '20' : a.yz_kategori_kullanici_gunluk) || '2', 10) || 0)) return { sebep: 'kullanici_limit' };
  if (z.hepsi >= Math.max(0, parseInt(a.yz_otomatik_alt_gunluk || '20', 10) || 0)) return { sebep: 'gunluk_limit' };
  // Aufruf 2: Modellurteil + Übersetzungen
  let u;
  try { u = await urteil({ urun, anaAd, altAd, anaKat, model }); } catch (e) { console.warn('[yzKategori] urteil:', e.kod || '', e.message); return { sebep: 'urteil_hata' }; }
  if (anaAd && u.ana_ayni_id) {
    const k = K.byId.get(Number(u.ana_ayni_id));
    if (k && (k.level || 1) === 1) { if (k.aktif === false) return { sebep: 'pasif_benzer' }; anaKat = k; anaAd = ''; }
  }
  if (altAd && u.alt_ayni_id) {
    const k = K.byId.get(Number(u.alt_ayni_id));
    if (k && (k.level || 1) > 1) { if (k.aktif === false || !K.aktivKette(k)) return { sebep: 'pasif_benzer' }; return { kategori: katAus(K, k), yeni: false, benzer: 'model' }; }
  }
  if ((anaAd && u.ana_uygun === false) || (altAd && u.alt_uygun === false)) return { sebep: 'ad_uygun_degil' };
  // Fix 19: Elternpfad muss fachlich zum Produkt passen (Gamepad nicht unter Giyim & Aksesuar)
  if (altAd && anaKat && u.yer_uygun === false) return { sebep: 'yer_uygun_degil' };
  let yeniAna = false;
  if (anaAd) { const e = await kategoriEkle({ ad: anaAd, ust: null, ceviri: u.ana_ceviri, userId, kaynak, urun }); anaKat = e.kat; yeniAna = e.yeni; }
  const K2 = await katYukle();
  if (!altAd || (anaKat.level || 1) >= 3) return { kategori: katAus(K2, anaKat), yeni: yeniAna, yeni_ana: yeniAna };
  const e = await kategoriEkle({ ad: altAd, ust: anaKat, ceviri: u.alt_ceviri, userId, kaynak, urun });
  return { kategori: katAus(await katYukle(), e.kat), yeni: e.yeni || yeniAna, yeni_ana: yeniAna };
}

/**
 * Antwort aus Aufruf 1 auswerten: Wahl, Vorschläge, ggf. Neuanlage.
 * Rückgabe in der Form von /api/yz/eslestir plus urun/kanit/oneriler.
 */
async function sonucIsle(r, { userId, kaynak, metin = '', model = null }) {
  const K = await katYukle(); const c = await yz.yukle();
  const out = { kaynak, urun: kurz(r.urun_turu, 80) || undefined, urun_guven: guvenW(r.urun_guven), kanit: kurz(r.kanit, 200) || undefined,
    baslik: kurz(r.baslik, 70) || undefined, marka: kurz(r.marka, 60) || undefined, model: kurz(r.model, 60) || undefined,
    kategori: null, oneriler: [], guven: 0, ozellikler: [] };
  // Produktname für die Oberfläche in 7 Sprachen (TR = urun)
  if (out.urun && r.urun_ceviri && typeof r.urun_ceviri === 'object') {
    const uc = {}; for (const d of DILLER) if (typeof r.urun_ceviri[d] === 'string' && r.urun_ceviri[d].trim()) uc[d] = kurz(r.urun_ceviri[d], 80);
    if (Object.keys(uc).length) out.urun_ceviri = uc;
  }
  const yasak = r.yasakli ? (kurz(r.yasakli_grup, 80) || 'Yasaklı ürün') : yz.yasakliKontrol(c, [out.urun, out.baslik].filter(Boolean).join(' '), out.urun || out.baslik || '');
  if (yasak) return { ...out, yasakli: true, yasakli_grup: yasak, baslik: undefined };
  const gesehen = new Set();
  const adaylar = (Array.isArray(r.adaylar) ? r.adaylar : []).map((x) => ({ k: K.byId.get(Number(x && x.kategori_id)), g: guvenW(x && x.guven) }))
    .filter((x) => x.k && x.k.aktif !== false && K.aktivKette(x.k) && !gesehen.has(x.k.id) && gesehen.add(x.k.id))
    .sort((a, b) => b.g - a.g).slice(0, 3).map((x) => katAus(K, x.k, x.g));
  const a = await yz.ayarlar();
  const secim = zahl(a.yz_kategori_secim_esik, 0.75);
  const top = adaylar[0];
  // Betriebsprotokoll (ohne Nutzerdaten): Wahl und Lücken-Angabe des Modells, für die Nachprüfung der Neuanlage
  console.info('[yzKategori] urun=%s top=%s/%s eksik=%s|%s|%s g=%s', kurz(r.urun_turu, 40), top ? top.id : '-', top ? top.guven : '-', Number(r.eksik_ust_id) || 0, kurz(r.eksik_ana_ad, 40), kurz(r.eksik_alt_ad, 40), guvenW(r.eksik_guven));
  for (const alan of ['marka', 'model']) if (out[alan]) out.ozellikler.push({ alan, deger: out[alan] });
  if (top && top.guven >= secim && (!adaylar[1] || top.guven - adaylar[1].guven >= 0.1)) {
    out.kategori = top; out.guven = top.guven; out.oneriler = adaylar.slice(1).filter((x) => x.guven >= 0.3);
    return out;
  }
  if (r.eksik_alt_ad || r.eksik_ana_ad) {
    let y;
    try { y = await eksikIsle(r, { userId, kaynak, metin, model }); } catch (e) { console.warn('[yzKategori] eksik:', e.message); y = { sebep: 'hata' }; }
    if (y.kategori) {
      out.kategori = y.kategori; out.guven = guvenW(r.eksik_guven); out.yeni_kategori = !!y.yeni; out.yeni_ana = !!y.yeni_ana;
      out.oneriler = adaylar.filter((x) => x.id !== y.kategori.id && x.guven >= 0.3).slice(0, 2);
      return out;
    }
    out.kategori_sebep = y.sebep;
    console.info('[yzKategori] keine Neuanlage: %s (urun_guven=%s)', y.sebep, guvenW(r.urun_guven));
    if (y.ana_oneri) out.ana_oneri = y.ana_oneri;
  }
  // Unsicher: keine automatische Wahl, 2–3 Vorschläge
  out.oneriler = adaylar.filter((x) => x.guven >= 0.2).slice(0, 3);
  out.guven = top ? top.guven : 0;
  return out;
}

/**
 * Erkennung. bild = { data(base64), mediaType } (Cloud-Stufe) und/oder metin = { baslik, aciklama, marka, model, metin, etiketler }.
 * Wirft Error mit .kod bei Ausfall des Aufrufs 1.
 */
async function tani({ bild = null, metin = {}, userId = null, kaynak = 'bulut' }) {
  const a = await yz.ayarlar();
  // Fix 10: Standard Opus (Burak „bei Opus bleiben“); das Modell steht in site_ayarlari.yz_bulut_model
  const model = a.yz_bulut_model || 'claude-opus-5-5';
  const s = (v, n) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');
  const ipucu = [
    s(metin.baslik, 120) ? `Satıcının başlığı: ${s(metin.baslik, 120)}` : '',
    s(metin.aciklama, 800) ? `Satıcının açıklaması: ${s(metin.aciklama, 800)}` : '',
    s(metin.marka, 60) ? `Marka (satıcı/telefon): ${s(metin.marka, 60)}` : '',
    s(metin.model, 60) ? `Model: ${s(metin.model, 60)}` : '',
    s(metin.metin, 600) ? `Fotoğrafta okunan yazı: ${s(metin.metin, 600)}` : '',
    Array.isArray(metin.etiketler) && metin.etiketler.length ? `Telefonun görsel etiketleri: ${metin.etiketler.slice(0, 8).map((e) => s(e && e.ad, 40)).filter(Boolean).join(', ')}` : '',
    s(metin.barkod, 40) ? `Barkod: ${s(metin.barkod, 40)}` : '',
  ].filter(Boolean).join('\n');
  const content = [];
  if (bild) content.push({ type: 'image', source: { type: 'base64', media_type: bild.mediaType, data: bild.data } });
  content.push({ type: 'text', text: (ipucu ? ipucu + '\n\n' : '') + (bild ? 'Bu fotoğraftaki ürünü iki adımda tanımla.' : 'Bu bilgilerdeki ürünü iki adımda tanımla.') });
  if (!bild && !ipucu) { const e = new Error('girdi yok'); e.kod = 'girdi'; throw e; }
  const r1 = await cagir(1, { model, system: await system1(), content, schema: SCHEMA1, timeout: bild ? 25_000 : 15_000, maxTokens: 1024, cacheSystem: true });
  if (!r1 || typeof r1 !== 'object') { const e = new Error('geçersiz yanıt'); e.kod = 'hata'; throw e; }
  const r = await teilbaumWahl(r1, { model, ipucu });   // Fix 18: Stufe 2 im Teilbaum
  return sonucIsle(r, { userId, kaynak, metin: [metin.metin, metin.baslik].filter(Boolean).join(' '), model });
}

module.exports = { tani, sonucIsle, eksikIsle, teilbaumWahl, system1, benzerlik, benzerBul, adKontrol, kategoriEkle, attrappeSetzen, invalidate, katYukle, levenshtein, kok,
  vorhandeneSuche, sperrPruefung, googleBul, googleFuerNeu, esAnlamlarFuer };
