// ════════════════════════════════════════════════════════════════════════════
//  Händler-Dashboard (Burak 23.12.2026): Übersicht, Import aus Datei, Schlüssel, Hilfe-Ticket. Nur Firmenkonten.
//  Anzeigen entstehen ausschließlich in lib/iceAktarim/motor.js über den Handler von „İlan ver“.
// ════════════════════════════════════════════════════════════════════════════
const router = require('express').Router();
const fs = require('fs'); const path = require('path'); const multer = require('multer');
const { pool, query, auditLog } = require('../db/pool');
const { authMiddleware } = require('../middleware/auth');
const { oku, MAX_ZEILEN } = require('../lib/iceAktarim/oku');
const E = require('../lib/iceAktarim/esle');
const motor = require('../lib/iceAktarim/motor');
const anahtar = require('../lib/iceAktarim/anahtar');
const { bildTyp } = require('../lib/iceAktarim/indir');
const DATEI_MAX = 60 * 1024 * 1024;
const DESTEK_POSTA = process.env.MAGAZA_DESTEK_EMAIL || 'info@compendus.com';

const hata = (res, wo, e) => { console.error(`[magaza/${wo}]`, e.message); if (!res.headersSent) res.status(500).json({ hata: 'İşlem yapılamadı' }); };
const w = (wo, f) => async (req, res) => { try { await f(req, res); } catch (e) { hata(res, wo, e); } };
// Formelschutz: Excel führt Zellen mit = + - @ aus
const csvZelle = (s) => { let t = String(s ?? '').replace(/\r?\n/g, ' '); if (/^[=+\-@\t]/.test(t)) t = "'" + t; return /[";]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
const csv = (zeilen) => '\uFEFF' + zeilen.map((z) => z.map(csvZelle).join(';')).join('\r\n') + '\r\n';
const csvAntwort = (res, name, zeilen) => res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}"` }).send(csv(zeilen));

router.get('/sablon.csv', (req, res) => csvAntwort(res, 'kapbeni-urun-sablonu.csv', [
  ['sku', 'baslik', 'aciklama', 'fiyat', 'adet', 'durum', 'kategori', 'marka', 'model', 'gorseller', 'sehir', 'ilce'],
  ['ORNEK-1', 'Örnek: Seramik kupa 330 ml', 'Mat beyaz, bulaşık makinesinde yıkanabilir.', '249,90', '12', 'sıfır', 'Ev & Yaşam > Mutfak > Kupa', '', '', 'https://siteniz.com/kupa-1.jpg|https://siteniz.com/kupa-2.jpg', 'İstanbul', 'Kadıköy']]));

router.use(authMiddleware, (req, res, next) => req.user.hesap_tipi === 'kurumsal' ? next() : res.status(403).json({ hata: 'Bu özellik kurumsal hesaplar içindir.', kod: 'KURUMSAL_GEREKLI' }));

router.get('/ozet', w('ozet', async (req, res) => {
  const { rows: [z] } = await query(`SELECT
      (SELECT count(*)::int FROM ilanlar WHERE user_id=$1 AND ilan_durum='aktif') AS aktif,
      (SELECT count(*)::int FROM ilanlar WHERE user_id=$1 AND ilan_durum='pasif') AS pasif,
      (SELECT COALESCE(sum(stok_adet),0)::int FROM ilanlar WHERE user_id=$1 AND ilan_durum='aktif') AS stok,
      (SELECT count(*)::int FROM ilanlar WHERE user_id=$1 AND ilan_durum='aktif' AND stok_adet<=1) AS stok_az,
      (SELECT COALESCE(sum(s.adet),0)::int FROM satis_kayitlari s JOIN ilanlar i ON i.id=s.ilan_id WHERE i.user_id=$1 AND s.durum='onaylandi' AND s.iptal_at IS NULL) AS satis,
      (SELECT COALESCE(sum(birim_kalan),0)::int FROM super_kontingent WHERE user_id=$1 AND birim_kalan>0 AND iptal_at IS NULL AND (bitis IS NULL OR bitis>now())) AS super_hak`, [req.user.id]);
  const a = await require('../lib/siteAyar').ilanSinirAyar(query);
  res.json({ ...z, firma: req.user.firma_adi, puan: Number(req.user.satici_puan_ort) || null, puan_adet: req.user.satici_puan_say || 0,
    sinir: { saat: a.saatKurumsal, gun: a.gunKurumsal, aktif: a.aktifKurumsal, satir: MAX_ZEILEN } });
}));

router.get('/kategoriler', w('kategoriler', async (req, res) => {
  const K = await require('../lib/yzKategori').katYukle();
  res.json({ kategoriler: K.rows.filter((k) => k.aktif !== false && K.aktivKette(k) && !k.bereich_gizli).map((k) => ({ id: k.id, yol: K.yol(k.id) })) });
}));

// ── Import ────────────────────────────────────────────────────────────────
const eigen = async (req) => /^\d{1,9}$/.test(req.params.id) ? (await query('SELECT * FROM ice_aktarim WHERE id=$1 AND user_id=$2', [req.params.id, req.user.id])).rows[0] : null;
const mit = (wo, f) => w(wo, async (req, res) => { const a = await eigen(req); return a ? f(req, res, a) : res.status(404).json({ hata: 'Yükleme bulunamadı' }); });
const SAYI = `(SELECT jsonb_object_agg(d, n) FROM (SELECT s.durum d, count(*)::int n FROM ice_aktarim_satir s WHERE s.aktarim_id=a.id GROUP BY 1) x)`;
const kurz = (a) => ({ id: a.id, ad: a.ad, kaynak: a.kaynak, durum: a.durum, mesaj: a.mesaj, tekrar_at: a.tekrar_at, created_at: a.created_at, bitis_at: a.bitis_at, sayi: a.sayi || {} });

// Datei zuerst auf die Platte (langsame Uploads blockieren niemanden), dann eine nach der anderen in den Speicher.
const EIN = path.join(require('os').tmpdir(), 'kapbeni-aktarim-ein'); fs.mkdirSync(EIN, { recursive: true, mode: 0o700 });
const upload = multer({ dest: EIN, limits: { fileSize: DATEI_MAX, files: 1 } }).single('dosya');
let schlange = Promise.resolve();
router.post('/aktarim', (req, res, next) => {
  let zu = false, frei = () => {}; const weg = () => { if (req.file) fs.rm(req.file.path, { force: true }, () => {}); };
  res.on('close', () => { zu = true; frei(); weg(); });
  upload(req, res, (e) => {
    if (e) return res.headersSent || res.status(400).json({ hata: 'Dosya en fazla 60 MB olabilir.', kod: 'BUYUK' });
    if (!req.file) return next();
    const vor = schlange; schlange = new Promise((r) => { frei = r; });
    vor.then(async () => { if (zu) return frei(); req.file.buffer = await fs.promises.readFile(req.file.path); next(); }).catch(next);
    if (zu) frei();
  });
}, w('aktarim', async (req, res) => {
  if (!req.file) return res.status(400).json({ hata: 'Dosya seçilmedi.', kod: 'BOS' });
  const { rows: [o] } = await query(`SELECT count(*)::int n FROM ice_aktarim WHERE user_id=$1 AND durum IN ('taslak','isleniyor','duraklatildi')`, [req.user.id]);
  if (o.n >= 10) return res.status(409).json({ hata: 'Önce açık yüklemelerini bitir veya sil.', kod: 'COK_ACIK' });
  let d; try { d = oku(req.file.buffer, req.file.originalname); } catch (e) { return res.status(400).json({ hata: 'Dosya okunamadı.', kod: typeof e.kod === 'string' ? e.kod : 'BICIM' }); }
  // gleiche Kopfzeile wie früher → gespeicherte Zuordnung und Vorgaben übernehmen
  const { rows: [alt] } = await query(`SELECT eslestirme, ayar FROM ice_aktarim WHERE user_id=$1 AND basliklar=$2 AND durum<>'taslak' ORDER BY id DESC LIMIT 1`, [req.user.id, JSON.stringify(d.basliklar)]);
  const esl = alt ? alt.eslestirme : E.erkenne(d.basliklar);
  const ad = Buffer.from(req.file.originalname || 'dosya', 'latin1').toString('utf8').slice(0, 200);
  const c = await pool.connect(); let id;
  try {
    await c.query('BEGIN');
    ({ rows: [{ id }] } = await c.query(`INSERT INTO ice_aktarim(user_id, kaynak, ad, bicim, basliklar, eslestirme, ayar, test_instanz) VALUES($1,'dosya',$2,$3,$4,$5,$6,$7) RETURNING id`,
      [req.user.id, ad, d.bicim, JSON.stringify(d.basliklar), JSON.stringify(esl), JSON.stringify(alt ? alt.ayar : { kargo_var: true }), motor.TEST]));
    await c.query(`INSERT INTO ice_aktarim_satir(aktarim_id, sira, ham) SELECT $1, t.o, t.j FROM jsonb_array_elements($2::jsonb) WITH ORDINALITY t(j,o)`, [id, JSON.stringify(d.satirlar)]);
    await c.query('COMMIT');
  } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
  if (d.bilder.size) {
    const v = motor.dizin(id); await fs.promises.mkdir(v, { recursive: true });
    for (const [n, f] of d.bilder) { try { const b = f(); if (bildTyp(b)) await fs.promises.writeFile(path.join(v, motor.dateiName(n)), b); } catch { /* kaputtes Bild: Zeile meldet es */ } }
  }
  res.status(201).json({ id, satir: d.satirlar.length, hatirlandi: !!alt });
}));
router.get('/aktarim', w('liste', async (req, res) => {
  const { rows } = await query(`SELECT a.*, ${SAYI} AS sayi FROM ice_aktarim a WHERE user_id=$1 ORDER BY id DESC LIMIT 30`, [req.user.id]);
  res.json({ aktarimlar: rows.map(kurz) });
}));
async function vorschau(a) {
  const { rows } = await query('SELECT ham FROM ice_aktarim_satir WHERE aktarim_id=$1 ORDER BY sira', [a.id]);
  const g = E.gruppiere(rows.map((r) => r.ham), a.eslestirme); const art = g.map((x) => ({ ...E.artikel(x.ham, a.eslestirme), varyant: x.n }));
  const n = (f) => art.filter(f).length; const kat = new Map(); for (const x of art) { const k = x.kategori.join(' > '); kat.set(k, (kat.get(k) || 0) + 1); }
  const yz = require('../lib/yzKategori'); const map = a.ayar.kategori_map || {}; const K = await yz.katYukle(); const kategoriler = [];
  for (const [ad, adet] of [...kat].sort((x, y) => y[1] - x[1]).slice(0, 60)) {
    let id = map[ad] || null; if (!id && ad) { const v = await yz.vorhandeneSuche([ad.split(' > ').pop()], { esik: 0.9 }).catch(() => null); if (v) id = v.kat.id; }
    kategoriler.push({ ad, adet, id: id ? Number(id) : null, yol: id ? K.yol(Number(id)) : null, secildi: !!map[ad] });
  }
  return { satir: rows.length, urun: art.length, ornekler: art.slice(0, 8).map((x) => ({ ...x, aciklama: x.aciklama.slice(0, 160), gorseller: x.gorseller.map((u) => u.startsWith('data:') ? 'data:' : u) })),
    eksik: { baslik: n((x) => x.baslik.length < 3), fiyat: n((x) => !(x.fiyat > 0)), gorsel: n((x) => !x.gorseller.length), durum: n((x) => !(x.durum || a.ayar.durum)), sehir: n((x) => !(x.sehir || a.ayar.sehir)), stok_yok: n((x) => x.adet === 0) }, kategoriler };
}
router.get('/aktarim/:id', mit('detay', async (req, res, a) => {
  const { rows: [s] } = await query(`SELECT ${SAYI} AS sayi FROM ice_aktarim a WHERE id=$1`, [a.id]);
  const o = { ...kurz({ ...a, ...s }), basliklar: a.basliklar, eslestirme: a.eslestirme, ayar: a.ayar, alanlar: E.ZIEL };
  if (a.durum === 'taslak') o.onizleme = await vorschau(a);
  res.json(o);
}));
router.put('/aktarim/:id', mit('eslestir', async (req, res, a) => {
  if (a.durum !== 'taslak') return res.status(409).json({ hata: 'Bu yükleme zaten başladı.' });
  const b = req.body || {}; const esl = {}; const sp = new Set(a.basliklar);
  for (const z of E.ZIEL) { const v = (b.eslestirme || a.eslestirme)[z]; const l = (Array.isArray(v) ? v : v ? [v] : []).filter((h) => sp.has(h)).slice(0, 12); if (l.length) esl[z] = l; }
  const y = b.ayar || {}; const ay = { ...a.ayar };
  if ('durum' in y) ay.durum = ['sifir', 'yeni_gibi', 'az_kullanilmis', 'kullanilmis'].includes(y.durum) ? y.durum : null;
  for (const k of ['sehir', 'ilce']) if (k in y) ay[k] = String(y[k] || '').trim().slice(0, 60);
  for (const k of ['kargo_var', 'elden_teslim', 'pazarlik']) if (k in y) ay[k] = y[k] === true;
  if (y.kategori_map && typeof y.kategori_map === 'object') {
    const m = {}; for (const [k, v] of Object.entries(y.kategori_map).slice(0, 500)) if (Number.isInteger(Number(v)) && Number(v) > 0) m[String(k).slice(0, 300)] = Number(v);
    const { rows } = await query('SELECT id FROM kategoriler WHERE id=ANY($1::int[]) AND aktif', [[...new Set(Object.values(m))]]); const ok = new Set(rows.map((r) => r.id));
    ay.kategori_map = Object.fromEntries(Object.entries(m).filter(([, v]) => ok.has(v)));
  }
  await query('UPDATE ice_aktarim SET eslestirme=$2, ayar=$3 WHERE id=$1', [a.id, JSON.stringify(esl), JSON.stringify(ay)]);
  res.json({ ok: true, onizleme: await vorschau({ ...a, eslestirme: esl, ayar: ay }) });
}));
router.post('/aktarim/:id/baslat', mit('baslat', async (req, res, a) => {
  if (req.body?.hak_onayi !== true) return res.status(400).json({ hata: 'Metin ve fotoğrafları kullanma hakkın olduğunu onayla.', kod: 'HAK_ONAYI' });
  if (a.ayar.kargo_var === false && !a.ayar.elden_teslim) return res.status(400).json({ hata: 'En az bir teslim şekli seç.', kod: 'TESLIM' });
  if (!a.eslestirme.baslik || !a.eslestirme.fiyat) return res.status(400).json({ hata: 'Başlık ve fiyat sütununu seç.', kod: 'SUTUN' });
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const { rows: [k] } = await c.query(`UPDATE ice_aktarim SET durum='isleniyor', hak_onay_at=now(), baslama_at=now() WHERE id=$1 AND durum='taslak' RETURNING id`, [a.id]);
    if (!k) { await c.query('ROLLBACK'); return res.status(409).json({ hata: 'Bu yükleme zaten başladı.' }); }
    const { rows } = await c.query('SELECT sira, ham FROM ice_aktarim_satir WHERE aktarim_id=$1 ORDER BY sira', [a.id]);
    const nr = new Map(rows.map((r) => [r.ham, r.sira])); const g = E.gruppiere(rows.map((r) => r.ham), a.eslestirme);
    // Zeilennummer = erste Zeile der Gruppe (Reihenfolge bleibt erhalten)
    let i = 0; const gk = a.eslestirme.grup?.[0], sk = a.eslestirme.sku?.[0]; const gesehen = new Set(); const nummern = [];
    for (const r of rows) { const key = gk ? r.ham[gk] || (sk && r.ham[sk]) || '' : ''; if (key && gesehen.has(key)) continue; if (key) gesehen.add(key); nummern.push(nr.get(r.ham) || ++i); }
    const neu = g.map((x, j) => { const y = E.artikel(x.ham, a.eslestirme); return { sira: (nummern[j] || j + 1) + 1, ham: x.ham, baslik: y.baslik, sku: y.sku || null }; });
    await c.query('DELETE FROM ice_aktarim_satir WHERE aktarim_id=$1', [a.id]);
    await c.query(`INSERT INTO ice_aktarim_satir(aktarim_id, sira, ham, baslik, sku) SELECT $1, x.sira, x.ham, x.baslik, x.sku FROM jsonb_to_recordset($2::jsonb) x(sira int, ham jsonb, baslik text, sku text)`, [a.id, JSON.stringify(neu)]);
    await c.query('COMMIT');
  } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
  await auditLog('aktarim.basla', 'api', { userId: req.user.id, hedefTip: 'aktarim', hedefId: a.id });
  motor.tik(); res.json({ ok: true });
}));
const wechsel = (name, von, nach, extra = '') => router.post(`/aktarim/:id/${name}`, mit(name, async (req, res, a) => {
  const { rowCount } = await query(`UPDATE ice_aktarim SET durum=$3, mesaj=NULL, tekrar_at=NULL ${extra} WHERE id=$1 AND durum=ANY($2::text[])`, [a.id, von, nach]);
  if (!rowCount) return res.status(409).json({ hata: 'Bu işlem şu anda yapılamaz.' });
  if (nach === 'isleniyor') motor.tik(); res.json({ ok: true });
}));
wechsel('duraklat', ['isleniyor'], 'duraklatildi');
wechsel('devam', ['duraklatildi'], 'isleniyor');
wechsel('iptal', ['taslak', 'isleniyor', 'duraklatildi'], 'iptal', ', bitis_at=now()');
router.post('/aktarim/:id/tekrar', mit('tekrar', async (req, res, a) => {
  if (a.durum !== 'bitti') return res.status(409).json({ hata: 'Bu işlem şu anda yapılamaz.' });
  const { rowCount } = await query(`UPDATE ice_aktarim_satir SET durum='bekliyor', kod=NULL, hata=NULL WHERE aktarim_id=$1 AND durum='hata'`, [a.id]);
  if (rowCount) await query(`UPDATE ice_aktarim SET durum='isleniyor', bitis_at=NULL WHERE id=$1`, [a.id]);
  motor.tik(); res.json({ ok: true, adet: rowCount });
}));
const satirlar = (id, durum, limit, offset) => query(`SELECT s.sira, s.baslik, s.sku, s.durum, s.kod, s.hata, s.uyari, i.uuid AS ilan_uuid FROM ice_aktarim_satir s LEFT JOIN ilanlar i ON i.id=s.ilan_id
  WHERE s.aktarim_id=$1 AND s.durum=ANY($2::text[]) ORDER BY s.sira LIMIT $3 OFFSET $4`, [id, durum, limit, offset]);
const GRUP = { sorun: ['hata', 'atlandi'], tamam: ['tamam', 'guncellendi'], bekliyor: ['bekliyor', 'isleniyor'] };
router.get('/aktarim/:id/satirlar', mit('satirlar', async (req, res, a) => {
  const { rows } = await satirlar(a.id, GRUP[req.query.grup] || Object.values(GRUP).flat(), 50, Math.min(1e5, Math.max(0, parseInt(req.query.atla, 10) || 0)));
  res.json({ satirlar: rows });
}));
router.get('/aktarim/:id/sonuc.csv', mit('sonuc', async (req, res, a) => {
  const { rows } = await satirlar(a.id, Object.values(GRUP).flat(), 6000, 0);
  csvAntwort(res, `kapbeni-yukleme-${a.id}.csv`, [['satir', 'sku', 'baslik', 'durum', 'kod', 'aciklama'], ...rows.map((r) => [r.sira, r.sku, r.baslik, r.durum, r.kod, r.hata])]);
}));

// ── Schlüssel ─────────────────────────────────────────────────────────────
router.get('/anahtar', w('anahtar', async (req, res) => {
  const { rows } = await query('SELECT id, ad, onek, created_at, son_kullanim FROM firma_api_anahtar WHERE user_id=$1 AND iptal_at IS NULL ORDER BY id DESC', [req.user.id]);
  res.json({ anahtarlar: rows });
}));
router.post('/anahtar', w('anahtar-yeni', async (req, res) => {
  const { rows: [z] } = await query('SELECT count(*)::int n FROM firma_api_anahtar WHERE user_id=$1 AND iptal_at IS NULL', [req.user.id]);
  if (z.n >= 5) return res.status(409).json({ hata: 'En fazla 5 anahtarın olabilir. Önce birini iptal et.' });
  const r = await anahtar.anlegen(req.user.id, String(req.body?.ad || '').trim().slice(0, 60) || 'API');
  await auditLog('magaza.anahtar_olustur', 'api', { userId: req.user.id, hedefTip: 'api_anahtar', hedefId: r.id });
  res.set('Cache-Control', 'no-store').status(201).json(r);
}));
router.delete('/anahtar/:id(\\d{1,9})', w('anahtar-iptal', async (req, res) => {
  const { rowCount } = await query('UPDATE firma_api_anahtar SET iptal_at=now() WHERE id=$1 AND user_id=$2 AND iptal_at IS NULL', [req.params.id, req.user.id]);
  if (!rowCount) return res.status(404).json({ hata: 'Anahtar bulunamadı' });
  await auditLog('magaza.anahtar_iptal', 'api', { userId: req.user.id, hedefTip: 'api_anahtar', hedefId: req.params.id }); res.json({ ok: true });
}));

// ── Hilfe-Ticket: landet als Mail mit allen Angaben bei Compendus ─────────
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const gizle = (s) => String(s || '').replace(/kbm_[\w-]{6,}/g, 'kbm_•••').replace(/((?:şifre|sifre|parola|password|passwort)\S*\s*[:=]\s*)\S+/gi, '$1•••');
// Fehlercodes im Klartext (Mail und CSV für den Support, Türkisch wie der Admin)
const KOD_TR = { BASLIK: 'Başlık eksik veya çok kısa', FIYAT: 'Fiyat eksik veya okunamadı', PARA: 'Fiyat Türk lirası değil', DURUM: 'Ürün durumu eksik', SEHIR: 'Şehir eksik', KATEGORI: 'Uygun kategori bulunamadı', YASAKLI: 'Yasaklı ürün', GORSEL: 'Fotoğraf yok', GORSEL_YOK: 'Fotoğraf indirilemedi', GORSEL_ADRES: 'Fotoğraf adresi geçersiz', GORSEL_BUYUK: 'Fotoğraf çok büyük', GORSEL_TUR: 'Fotoğraf türü desteklenmiyor', GORSEL_SURE: 'Fotoğraf sunucusu yanıt vermedi', TEKRAR_ILAN: 'Aynı ürün için ilan zaten var', STOK_YOK: 'Stok 0', SATILDI: 'İlan satıldı', SUNUCU: 'Sunucu hatası',
  ILAN_SAAT_SINIRI: 'Saatlik ilan sınırı', ILAN_GUN_SINIRI: 'Günlük ilan sınırı', YENI_HESAP: 'Yeni hesap sınırı', TEKRAR_SINIRI: 'Günlük tekrar sınırı', ILAN_AKTIF_SINIRI: 'Yayındaki ilan sınırı', ILAN_DURAKLATILDI: 'İlan verme durduruldu', HESAP: 'Hesap ilan veremiyor' };
const kodTr = (k) => k ? (KOD_TR[k] ? `${KOD_TR[k]} (${k})` : k) : '';
const SATIR_TR = { tamam: 'yayınlandı', guncellendi: 'güncellendi', hata: 'hatalı', atlandi: 'atlandı', bekliyor: 'bekliyor', isleniyor: 'işleniyor' };
const AKT_TR = { taslak: 'hazırlanıyor', isleniyor: 'yükleniyor', duraklatildi: 'durduruldu', bitti: 'bitti', iptal: 'iptal edildi' };
function postaYaz(t) {
  const F = 'font-family:Arial,Helvetica,sans-serif;'; const a = t.aktarim;
  const zh = (k, h) => h ? `<tr><td style="padding:6px 14px 6px 0;color:#6b7280;vertical-align:top;white-space:nowrap">${esc(k)}</td><td style="padding:6px 0;color:#111827;word-break:break-word">${h}</td></tr>` : '';
  const z = (k, v) => v === null || v === undefined || v === '' ? '' : zh(k, esc(v).replace(/\n/g, '<br>'));
  const kasten = (titel, inhalt) => `<h3 style="${F}font-size:15px;color:#111827;margin:22px 0 6px">${titel}</h3><table role="presentation" style="${F}font-size:14px;border-collapse:collapse;width:100%">${inhalt}</table>`;
  const tel = t.telefon ? esc(t.telefon) : '';
  return `<div style="background:#f4f5f7;padding:20px 10px"><div style="${F}max-width:640px;margin:0 auto;background:#fff;border-radius:14px;padding:22px 24px">
<img src="https://kapbeni.com/mail/kapbeni-logo-mail.png" alt="Kap Beni" width="150" height="50" style="display:block;border:0">
<h2 style="font-size:20px;color:#111827;margin:16px 0 4px">Mağaza destek talebi ${esc(t.no)}</h2>
<p style="font-size:16px;color:#111827;margin:0 0 12px"><b>${esc(t.konu)}</b></p>
<div style="background:#f9fafb;border-left:4px solid #E53935;border-radius:8px;padding:12px 14px;font-size:15px;line-height:1.5;color:#111827;word-break:break-word">${esc(t.mesaj).replace(/\n/g, '<br>')}</div>
${tel ? `<p style="margin:16px 0 0"><a href="tel:${tel}" style="display:inline-block;background:#E53935;color:#fff;text-decoration:none;font-weight:bold;font-size:15px;border-radius:999px;padding:11px 20px">Ara: ${tel}</a></p>` : ''}
${kasten('Satıcı', z('Firma', t.firma) + z('Yetkili', t.isim) + z('Müşteri no', t.musteri_no) + zh('Telefon', tel && `<a href="tel:${tel}">${tel}</a>`) + z('E-posta', t.email) + z('Geri arama', t.geri_arama ? 'Evet, aranmak istiyor' : 'Hayır') + z('Uygun zaman', t.zaman) + z('Uzaktan yardım', t.uzaktan ? 'Kabul ediyor (telefonda anlaşarak)' : 'Hayır'))}
${a ? kasten('Yükleme', z('Dosya', `#${a.id} ${a.ad || ''} (${a.bicim || a.kaynak})`) + z('Durum', (AKT_TR[a.durum] || a.durum) + (a.mesaj ? ' – ' + kodTr(a.mesaj) : '')) + z('Satırlar', Object.entries(a.sayi || {}).map(([k, v]) => `${v} ${SATIR_TR[k] || k}`).join(', ')) + z('Sütunlar', (a.basliklar || []).join(' | ').slice(0, 1500)) + z('Eşleştirme', Object.entries(a.eslestirme || {}).map(([k, v]) => `${k} ← ${v.join(', ')}`).join('\n'))) : ''}
${a && a.hatalar.length ? kasten(`Tamamlanamayan satırlar (${a.hatalar.length})`, a.hatalar.slice(0, 20).map((h) => z(`Satır ${h.sira}`, [h.baslik || h.sku, [kodTr(h.kod), h.hata].filter(Boolean).join(' ')].filter(Boolean).join(' – '))).join('')) + (a.hatalar.length > 20 ? '<p style="font-size:13px;color:#6b7280">Tamamı ekteki dosyada.</p>' : '') : ''}
${t.cihaz ? `<p style="font-size:12px;color:#9ca3af;margin:20px 0 0;word-break:break-word">Cihaz: ${esc(t.cihaz)}</p>` : ''}</div></div>`;
}
router.post('/destek', w('destek', async (req, res) => {
  const b = req.body || {}; const s = (k, n) => gizle(String(b[k] || '').trim()).slice(0, n);
  const mesaj = s('mesaj', 3000), konu = s('konu', 150) || 'Toplu yükleme yardımı';
  if (mesaj.length < 5) return res.status(400).json({ hata: 'Sorunu kısaca yaz.', alan: 'mesaj' });
  const tel = String(b.telefon || req.user.phone || '').replace(/[^\d+]/g, '').slice(0, 20); const telefon = /^\+?\d{10,15}$/.test(tel) ? tel : null;
  if (b.geri_arama === true && !telefon) return res.status(400).json({ hata: 'Geri arama için geçerli bir telefon yaz.', alan: 'telefon' });
  const { rows: [n] } = await query(`SELECT count(*)::int n FROM support_tickets WHERE user_id=$1 AND kaynak='magaza' AND created_at > now()-interval '24 hours'`, [req.user.id]);
  if (n.n >= 10) return res.status(429).json({ hata: 'Bugün çok sayıda talep gönderdin. Yarın tekrar dene.' });
  let a = null;
  if (/^\d{1,9}$/.test(String(b.aktarim_id || ''))) {
    a = (await query(`SELECT a.id, a.ad, a.kaynak, a.bicim, a.durum, a.mesaj, a.basliklar, a.eslestirme, ${SAYI} AS sayi FROM ice_aktarim a WHERE id=$1 AND user_id=$2`, [b.aktarim_id, req.user.id])).rows[0] || null;
    if (a) a.hatalar = (await satirlar(a.id, GRUP.sorun, 500, 0)).rows;
  }
  const u = req.user; const ek = { geri_arama: b.geri_arama === true, zaman: s('zaman', 120), uzaktan: b.uzaktan === true, cihaz: String(req.headers['user-agent'] || '').slice(0, 200), aktarim: a ? { ...a, hatalar: a.hatalar.slice(0, 50) } : null };
  const isim = [u.ad, u.soyad].filter(Boolean).join(' ');
  const { rows: [t] } = await query(`INSERT INTO support_tickets(user_id, isim, email, konu, mesaj, oncelik, durum, telefon, kaynak, ek) VALUES($1,$2,$3,$4,$5,'normal','acik',$6,'magaza',$7) RETURNING id, ticket_no`,
    [u.id, isim, u.email, konu, mesaj, telefon || null, JSON.stringify(ek)]);
  const html = postaYaz({ no: t.ticket_no, firma: u.firma_adi, musteri_no: u.musteri_no, isim, telefon, email: u.email, konu, mesaj, ...ek, aktarim: a });
  if (u.test_verisi) console.log('[magaza/destek] Testkonto, keine Mail:', t.ticket_no);
  else require('../utils/mailer').sendMail({ to: DESTEK_POSTA, subject: `[Kap Beni Mağaza] ${t.ticket_no}: ${konu}`, html,
    attachments: a && a.hatalar.length ? [{ filename: `yukleme-${a.id}-hatalar.csv`, content: Buffer.from(csv([['satir', 'sku', 'baslik', 'kod', 'aciklama'], ...a.hatalar.map((h) => [h.sira, h.sku, h.baslik, h.kod, [KOD_TR[h.kod], h.hata].filter(Boolean).join(' ')])])).toString('base64') }] : undefined })
    .then((r) => { if (!r?.gonderildi) console.error('[magaza/destek] Mail nicht gesendet', t.ticket_no, r?.hata || r?.kanal || ''); }, (e) => console.error('[magaza/destek] Mail', t.ticket_no, e.message));
  res.status(201).json({ ok: true, ticket_no: t.ticket_no });
}));
router.postaYaz = postaYaz; router.gizle = gizle; router.DESTEK_POSTA = DESTEK_POSTA;
module.exports = router;
