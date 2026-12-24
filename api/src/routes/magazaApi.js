// ════════════════════════════════════════════════════════════════════════════
//  Händler-API /api/magaza/v1 – für eigene Programme und KI-Agenten. Anmeldung: Authorization: Bearer kbm_…
//  Artikel werden angenommen und im Hintergrund veröffentlicht (gleiche Regeln wie „İlan ver“, siehe motor.js).
// ════════════════════════════════════════════════════════════════════════════
const router = require('express').Router();
const fs = require('fs'); const path = require('path'); const crypto = require('crypto');
const { pool, query } = require('../db/pool');
const motor = require('../lib/iceAktarim/motor'); const E = require('../lib/iceAktarim/esle');
const { bildTyp } = require('../lib/iceAktarim/indir');
const rateLimit = require('express-rate-limit');
const w = (f) => async (req, res) => { try { await f(req, res); } catch (e) { console.error('[magazaApi]', e.message); if (!res.headersSent) res.status(500).json({ hata: 'Sunucu hatası', kod: 'SUNUCU' }); } };
const DURUM = ['sifir', 'yeni_gibi', 'az_kullanilmis', 'kullanilmis'];

const DURUM_ACIK = 'sifir: hiç kullanılmamış; yeni_gibi: kullanım izi yok; az_kullanilmis: az kullanılmış, hafif izler; kullanilmis: belirgin kullanım izi. Emin değilsen satıcıya sor.';
const nesne = (properties) => ({ type: 'object', properties }); const M = { type: 'string' }, S = { type: 'integer' }, MN = { type: ['string', 'null'] };
const govde = (description, properties) => ({ description, content: { 'application/json': { schema: nesne(properties) } } });
const HATA = { 400: govde('Eksik veya hatalı alan; hiçbir ürün kaydedilmedi', { hata: M, kod: M, hatalar: { type: 'array', items: nesne({ sira: S, sku: MN, alan: M, hata: M }) } }), 401: govde('Anahtar yok, yanlış veya iptal edilmiş', { hata: M, kod: M }), 429: govde('Çok fazla istek (dakikada en fazla 120) veya bekleyen ürün sınırı; bir dakika sonra tekrar dene', { hata: M, kod: M }) };
const KABUL = { 202: govde('Sıraya alındı', { aktarim_id: S, urun: S, izle: M }), ...HATA };
const DURUM_SEMA = { aktarim: nesne({ id: S, durum: { type: 'string', enum: ['isleniyor', 'duraklatildi', 'bitti', 'iptal'] }, mesaj: { ...MN, description: 'Bekleme nedeni, ör. ILAN_SAAT_SINIRI veya ILAN_GUN_SINIRI' }, tekrar_at: { ...MN, format: 'date-time', description: 'Sınır dolduysa sistemin kendiliğinden devam edeceği zaman. Yeniden gönderme.' },
  satirlar: { type: 'array', items: nesne({ sira: S, sku: MN, durum: { type: 'string', enum: ['bekliyor', 'isleniyor', 'tamam', 'guncellendi', 'hata', 'atlandi'], description: 'tamam: ilan yayında; guncellendi: fiyat/stok güncellendi; hata, atlandi: kod ve hata alanına bak' },
    kod: { ...MN, description: 'Ör. FIYAT, KATEGORI, YASAKLI, GORSEL_YOK, GORSEL_TUR, TEKRAR_ILAN, STOK_YOK' }, hata: MN, uyari: { ...MN, description: 'GORSEL_EKSIK: bazı fotoğraflar alınamadı; STOK_YOK: stok 0; PASIF: ilan yayında değil; KIMLIK: satıcının kimlik doğrulaması bekleniyor' }, ilan: { ...MN, description: 'İlan numarası (uuid)' } }) } }) };
const urunSema = { type: 'object', required: ['sku', 'baslik', 'fiyat', 'gorseller'], properties: {
  sku: { type: 'string', maxLength: 120, description: 'Mağazanın kendi ürün kodu. Aynı sku tekrar gönderilirse yeni ilan açılmaz, fiyat ve stok güncellenir.' },
  baslik: { type: 'string', minLength: 3, maxLength: 100 }, aciklama: { type: 'string', maxLength: 2000 }, fiyat: { type: 'number', description: 'TL, KDV dahil' },
  adet: { type: 'integer', minimum: 0, default: 1 }, durum: { type: 'string', enum: DURUM, description: DURUM_ACIK + ' Boşsa varsayilan.durum kullanılır; ikisinden biri zorunludur.' }, kategori: { type: 'string', description: 'Yol, ör. "Ev & Yaşam > Mutfak > Kupa". Yoksa sistem uygun kategoriyi bulur veya ekler.' },
  kategori_id: { type: 'integer', description: 'GET /kategoriler sonucundan (isteğe bağlı)' }, marka: { type: 'string' }, model: { type: 'string' },
  gorseller: { type: 'array', minItems: 1, maxItems: 8, items: { type: 'string' }, description: 'https adresi veya POST /gorseller ile alınan "kb-gorsel:…" kimliği' },
  sehir: { type: 'string', description: 'Boşsa varsayilan.sehir kullanılır' }, ilce: { type: 'string' } } };
const cevap = (d, p) => ({ 200: govde(d, p), 401: HATA[401], 429: HATA[429] });
const OPENAPI = { openapi: '3.1.0', info: { title: 'Kap Beni Mağaza API', version: '1.0.0', description: 'Kurumsal satıcıların ürünlerini Kap Beni\'ye toplu yüklemesi için. Yalnızca kullanma hakkına sahip olduğunuz metin ve fotoğrafları gönderin. Akış: 1) POST /urunler (en fazla 100 ürün) 2) GET /aktarim/{id} ile sonucu 5–10 saniyede bir izle 3) hatalı satırları düzeltip aynı sku ile yeniden gönder. Saatlik ve günlük yeni ilan sınırı vardır (GET /hesap); sınır dolunca kalan ürünler sırada bekler ve kendiliğinden yayınlanır, yeniden göndermek gerekmez.' },
  servers: [{ url: '/api/magaza/v1' }], security: [{ anahtar: [] }],
  components: { securitySchemes: { anahtar: { type: 'http', scheme: 'bearer' } }, schemas: { Urun: urunSema } },
  paths: {
    '/hesap': { get: { operationId: 'hesapBilgisi', summary: 'Mağaza ve sınırlar', responses: cevap('Mağaza', { magaza: M, musteri_no: M, sinirlar: nesne({ saatte_yeni_ilan: S, gunde_yeni_ilan: S, ayni_anda_yayinda: S, istek_basina_urun: S }) }) } },
    '/kategoriler': { get: { operationId: 'kategoriAra', summary: 'Kategori ara (en uygun önce; ara boşsa ana kategoriler). Uygun kategori yoksa kategori_id gönderme, kategori alanına kendi yolunu yaz.', parameters: [{ name: 'ara', in: 'query', schema: M, description: 'Türkçe bir veya birkaç kelime' }, { name: 'sayfa', in: 'query', schema: { type: 'integer', default: 1 } }], responses: cevap('Kategoriler (sayfa başına 50)', { toplam: S, sayfa: S, kategoriler: { type: 'array', items: nesne({ id: S, yol: M }) } }) } },
    '/gorseller': { post: { operationId: 'gorselYukle', summary: 'Fotoğraf yükle (JPG, PNG, WebP; en fazla 25 MB; sunucuda küçültülür). İstek gövdesi dosyanın kendisidir.', requestBody: { required: true, content: { 'image/jpeg': {}, 'image/png': {}, 'image/webp': {} } }, responses: { 201: govde('Kimliği gorseller alanında kullan', { gorsel: { type: 'string', examples: ['kb-gorsel:…'] } }), 400: HATA[400], 401: HATA[401], 429: HATA[429] } } },
    '/urunler': { get: { operationId: 'urunListe', summary: 'Mağazanın bu API ile bağlı ürünleri', parameters: [{ name: 'sayfa', in: 'query', schema: { type: 'integer', default: 1 } }], responses: cevap('Ürünler (sayfa başına 100)', { sayfa: S, urunler: { type: 'array', items: nesne({ sku: M, uuid: M, baslik: M, aciklama: MN, fiyat: { type: 'number' }, adet: S, durum: { type: 'string', description: 'İlanın yayın durumu: aktif, pasif, satildi …' }, urun_durumu: MN, kategori: MN, sehir: MN, ilce: MN, gorsel_sayisi: S }) } }) },
      post: { operationId: 'urunGonder', summary: 'Ürünleri yayına gönder (1–100)', requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['hak_onayi', 'urunler'], properties: {
        hak_onayi: { type: 'boolean', const: true, description: 'Satıcı metin ve fotoğrafları kullanma hakkı olduğunu onaylar' },
        varsayilan: { type: 'object', properties: { sehir: { type: 'string' }, ilce: { type: 'string' }, durum: { type: 'string', enum: DURUM }, kargo_var: { type: 'boolean', default: true }, elden_teslim: { type: 'boolean', default: false }, pazarlik: { type: 'boolean', default: false } } },
        urunler: { type: 'array', minItems: 1, maxItems: 100, items: { $ref: '#/components/schemas/Urun' } } } } } } }, responses: KABUL } },
    '/urunler/{sku}': { patch: { operationId: 'fiyatStokGuncelle', summary: 'Fiyat veya stok güncelle (adet 0: ilan yayından kalkar)', parameters: [{ name: 'sku', in: 'path', required: true, schema: { type: 'string' } }], requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { fiyat: { type: 'number' }, adet: { type: 'integer' } } } } } }, responses: { ...KABUL, 404: govde('Bu sku ile ürün yok', { hata: M, kod: M }) } } },
    '/aktarim/{id}': { get: { operationId: 'aktarimDurumu', summary: 'Gönderimin durumu ve satır sonuçları', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }], responses: { ...cevap('Durum', DURUM_SEMA.aktarim.properties), 404: govde('Bulunamadı', { hata: M, kod: M }) } } } } };
router.get('/openapi.json', (req, res) => { const h = String(req.get('host') || ''); const host = /^(test\.|www\.)?kapbeni\.com$/.test(h) ? h : 'kapbeni.com'; res.json({ ...OPENAPI, servers: [{ url: `https://${host}/api/magaza/v1` }] }); });

router.use(require('../lib/iceAktarim/anahtar').schranke);
router.use(rateLimit({ windowMs: 60000, max: 120, keyGenerator: (req) => 'm' + req.user.id, standardHeaders: true, legacyHeaders: false, message: { hata: 'Çok fazla istek. Bir dakika bekle.', kod: 'COK_ISTEK' } }));

router.get('/hesap', w(async (req, res) => { const a = await require('../lib/siteAyar').ilanSinirAyar(query);
  res.json({ magaza: req.user.firma_adi, musteri_no: req.user.musteri_no, sinirlar: { saatte_yeni_ilan: a.saatKurumsal, gunde_yeni_ilan: a.gunKurumsal, ayni_anda_yayinda: (await require('../lib/firmaPaket').sinir(query, req.user.id, a)).max, istek_basina_urun: 100 } }); }));
router.get('/kategoriler', w(async (req, res) => {
  const K = await require('../lib/yzKategori').katYukle(); const teile = (x) => String(x || '').toLocaleLowerCase('tr').split(/[^\p{L}\p{N}]+/u).map((t) => ({ r: t, f: E.kopf(t) })).filter((t) => t.f.length > 1);
  const n = teile(String(req.query.ara || '').slice(0, 100)).slice(0, 8), sayfa = Math.max(1, Math.min(100, parseInt(req.query.sayfa, 10) || 1));
  // Ganzes Wort 3 (ohne Sonderzeichen gleich 2, z. B. maşa/masa), gebeugte Form („masası“ → Masa) 2,5, Wortanfang 1,5; kurze Namen mit Treffer zuerst
  const punkt = (t, ws) => ws.reduce((m, x) => Math.max(m, x.r === t.r ? 3 : x.r.length > 3 && t.r.startsWith(x.r) ? 2.5 : x.f === t.f ? 2 : t.f.length > 2 && x.f.startsWith(t.f) ? 1.5 : 0), 0);
  const offen = K.rows.filter((k) => k.aktif !== false && K.aktivKette(k) && !k.bereich_gizli);
  const l = !n.length ? offen.filter((k) => (k.level || 1) === 1) : offen.map((k) => { const ad = teile(k.ad), yol = teile(K.yol(k.id)); let p = 0, wort = 0; for (const t of n) { const a = punkt(t, ad), y = punkt(t, yol); if (y) wort++; p += a * 2 / Math.sqrt(ad.length || 1) + y / 3; } return { k, p: wort * 3 + p, ad: ad.length }; })
    .filter((x) => x.p).sort((a, b) => b.p - a.p || a.ad - b.ad || a.k.id - b.k.id).map((x) => x.k);
  res.json({ toplam: l.length, sayfa, kategoriler: l.slice((sayfa - 1) * 50, sayfa * 50).map((k) => ({ id: k.id, yol: K.yol(k.id).replace(/ › /g, ' > ') })) });
}));
router.post('/gorseller', require('express').raw({ type: () => true, limit: '25mb' }), w(async (req, res) => {
  if (!Buffer.isBuffer(req.body) || !bildTyp(req.body)) return res.status(400).json({ hata: 'JPG, PNG veya WebP dosyası gönder.', kod: 'GORSEL_TUR' });
  const v = motor.gorselDizin(req.user.id); await fs.promises.mkdir(v, { recursive: true });
  if ((await fs.promises.readdir(v)).length >= 3000) return res.status(429).json({ hata: 'Bekleyen fotoğraf sınırına ulaştın.', kod: 'GORSEL_SINIRI' });
  const id = crypto.randomUUID(); await fs.promises.writeFile(path.join(v, id + '.neu'), req.body); await fs.promises.rename(path.join(v, id + '.neu'), path.join(v, id + motor.HAM)); motor.tik(); res.status(201).json({ gorsel: 'kb-gorsel:' + id });
}));

async function annehmen(req, ad, ayar, urunler) {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const { rows: [a] } = await c.query(`INSERT INTO ice_aktarim(user_id, kaynak, ad, bicim, durum, ayar, hak_onay_at, baslama_at, test_instanz) VALUES($1,'api',$2,'api','isleniyor',$3,now(),now(),$4) RETURNING id`, [req.user.id, ad, JSON.stringify(ayar), motor.TEST]);
    await c.query(`INSERT INTO ice_aktarim_satir(aktarim_id, sira, ham, baslik, sku) SELECT $1, t.o, t.j, t.j->>'baslik', NULLIF(t.j->>'sku','') FROM jsonb_array_elements($2::jsonb) WITH ORDINALITY t(j,o)`, [a.id, JSON.stringify(urunler)]);
    await c.query('COMMIT'); motor.tik(); return a.id;
  } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
}
async function frei(req, res) {
  const { rows: [z] } = await query(`SELECT count(*)::int n FROM ice_aktarim_satir s JOIN ice_aktarim a ON a.id=s.aktarim_id WHERE a.user_id=$1 AND a.durum IN ('isleniyor','duraklatildi') AND s.durum='bekliyor'`, [req.user.id]);
  if (z.n < 5000) return true; res.status(429).json({ hata: 'Bekleyen çok ürün var. Önce bitmesini bekle.', kod: 'KUYRUK_DOLU' }); return false;
}
router.post('/urunler', w(async (req, res) => {
  const b = req.body || {}, v = b.varsayilan || {};
  if (b.hak_onayi !== true) return res.status(400).json({ hata: 'hak_onayi: true gerekli (metin ve fotoğrafları kullanma hakkı).', kod: 'HAK_ONAYI' });
  if (!Array.isArray(b.urunler) || !b.urunler.length || b.urunler.length > 100) return res.status(400).json({ hata: 'urunler: 1–100 ürün gönder.', kod: 'URUN_SAYISI' });
  if (v.kargo_var === false && v.elden_teslim !== true) return res.status(400).json({ hata: 'En az bir teslim şekli gerekli.', kod: 'TESLIM' });
  const fehler = [], out = [], s = (x, n) => (typeof x === 'string' || typeof x === 'number' ? String(x) : '').trim().slice(0, n); const skus = new Set();
  b.urunler.forEach((u, i) => {
    const f = (alan, hata) => fehler.push({ sira: i + 1, sku: s(u?.sku, 120) || null, alan, hata }); if (!u || typeof u !== 'object') return f('urun', 'Nesne olmalı');
    const sku = s(u.sku, 120); if (!sku) f('sku', 'Zorunlu'); else if (skus.has(sku)) f('sku', 'Aynı istekte iki kez'); skus.add(sku);
    if (s(u.baslik, 200).length < 3) f('baslik', 'En az 3 karakter');
    const p = E.preis(u.fiyat === undefined ? '' : typeof u.fiyat === 'number' ? u.fiyat.toFixed(2) : u.fiyat); if (!p || !(p.wert > 0)) f('fiyat', 'Sıfırdan büyük olmalı');
    const d = u.durum ? E.durumKod(u.durum.toString().replace(/_/g, '')) : v.durum; if (!DURUM.includes(d)) f('durum', DURUM.join(' | '));
    const g = (Array.isArray(u.gorseller) ? u.gorseller : []).filter((x) => typeof x === 'string').map((x) => x.trim()).slice(0, 8); if (!g.length || g.some((x) => !/^(https?:\/\/|kb-gorsel:)/i.test(x) || x.length > 2000)) f('gorseller', 'https adresi veya kb-gorsel kimliği');
    if (!s(u.sehir, 60) && !s(v.sehir, 60)) f('sehir', 'Zorunlu (veya varsayilan.sehir)');
    out.push({ sku, baslik: E.htmlWeg(s(u.baslik, 300)).replace(/\s+/g, ' ').slice(0, 100), aciklama: E.htmlWeg(s(u.aciklama, 8000)).slice(0, 2000), fiyat: p?.wert, adet: u.adet == null ? null : Math.max(0, Math.floor(Number(u.adet)) || 0), durum: d,
      kategori: Array.isArray(u.kategori) ? u.kategori.map((x) => s(x, 80)).filter(Boolean).slice(0, 6) : E.kategoriPfad(s(u.kategori, 300)), kategori_id: Number.isInteger(u.kategori_id) ? u.kategori_id : null, marka: s(u.marka, 60), model: s(u.model, 60), gorseller: g, sehir: s(u.sehir, 60), ilce: s(u.ilce, 60) });
  });
  if (fehler.length) return res.status(400).json({ hata: 'Bazı ürünlerde eksik var. Hiçbiri kaydedilmedi.', kod: 'ALAN', hatalar: fehler.slice(0, 200) });
  if (!await frei(req, res)) return;
  const id = await annehmen(req, `API – ${out.length}`, { sehir: s(v.sehir, 60), ilce: s(v.ilce, 60), durum: DURUM.includes(v.durum) ? v.durum : null, kargo_var: v.kargo_var !== false, elden_teslim: v.elden_teslim === true, pazarlik: v.pazarlik === true }, out);
  res.status(202).json({ aktarim_id: id, urun: out.length, izle: `/api/magaza/v1/aktarim/${id}` });
}));
router.patch('/urunler/:sku', w(async (req, res) => {
  const b = req.body || {}; const { rows: [v] } = await query('SELECT 1 FROM firma_urun_eslesme WHERE user_id=$1 AND sku=$2', [req.user.id, req.params.sku]);
  if (!v) return res.status(404).json({ hata: 'Bu sku ile ürün yok.', kod: 'URUN_YOK' });
  const fiyat = b.fiyat === undefined ? null : Number(b.fiyat), adet = b.adet === undefined ? null : Number(b.adet);
  if ((fiyat === null && adet === null) || (fiyat !== null && !(fiyat > 0 && fiyat < 1e8)) || (adet !== null && !(Number.isInteger(adet) && adet >= 0))) return res.status(400).json({ hata: 'fiyat (> 0) veya adet (≥ 0) gönder.', kod: 'ALAN' });
  if (!await frei(req, res)) return;
  res.status(202).json({ aktarim_id: await annehmen(req, `API – ${req.params.sku}`.slice(0, 200), {}, [{ sku: req.params.sku, baslik: '', fiyat, adet, gorseller: [], kategori: [] }]) });
}));
router.get('/urunler', w(async (req, res) => {
  const s = Math.max(1, Math.min(1000, parseInt(req.query.sayfa, 10) || 1));
  const { rows } = await query(`SELECT e.sku, i.uuid, i.baslik, i.fiyat::float, i.stok_adet AS adet, i.ilan_durum AS durum, i.aciklama, i.durum AS urun_durumu, i.kategori_id, i.sehir, i.ilce, (SELECT count(*)::int FROM ilan_fotograflar f WHERE f.ilan_id=i.id) AS gorsel_sayisi FROM firma_urun_eslesme e JOIN ilanlar i ON i.id=e.ilan_id WHERE e.user_id=$1 ORDER BY e.sku LIMIT 100 OFFSET $2`, [req.user.id, (s - 1) * 100]);
  const K = await require('../lib/yzKategori').katYukle();
  res.json({ sayfa: s, urunler: rows.map(({ kategori_id: k, ...u }) => ({ ...u, kategori: k ? K.yol(k).replace(/ › /g, ' > ') : null })) });
}));
router.get('/aktarim/:id(\\d{1,9})', w(async (req, res) => {
  const { rows: [a] } = await query('SELECT id, durum, mesaj, tekrar_at FROM ice_aktarim WHERE id=$1 AND user_id=$2', [req.params.id, req.user.id]);
  if (!a) return res.status(404).json({ hata: 'Bulunamadı', kod: 'YOK' });
  const { rows } = await query(`SELECT s.sira, s.sku, s.durum, s.kod, s.hata, s.uyari, i.uuid AS ilan FROM ice_aktarim_satir s LEFT JOIN ilanlar i ON i.id=s.ilan_id WHERE s.aktarim_id=$1 ORDER BY s.sira LIMIT 200`, [a.id]);
  res.json({ ...a, satirlar: rows });
}));
router.use((req, res) => res.status(404).json({ hata: 'Uç nokta yok. Bkz. /api/magaza/v1/openapi.json', kod: 'YOK' }));
module.exports = router;
