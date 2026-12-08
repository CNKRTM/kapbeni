// ════════════════════════════════════════════════════════════════════════════
//  Express-Admin: İçerik (P10, 08.12.2026)
//   - Duyurular: Hinweisband auf Website/App (Text in 7 Sprachen, Zeitraum, Ziel
//     Web/App/beide, Schließen erlaubt, Reihenfolge, An/Aus). Nie endgültig löschen,
//     nur ausschalten. Optional als Bildirim (im Konto, ohne Push/Mail):
//       • Test: an EIN Testkonto (test_verisi) per Müşteri No
//       • Toplu: an alle Konten – auf Staging NUR test_verisi-Konten; Tür „kampanya“
//         (werblich) nur an Konten mit users.bildirim_promosyon (İYS, P6). Je Duyuru
//         höchstens ein Sammelversand, Bestätigung mit „GÖNDER“.
//   - Ana sayfa: Kayan bant (Laufband) und „Nasıl çalışır?“ (site_ayarlari JSON).
//   - SSS: FAQ in yardim_makaleleri (P2: slug + dil eindeutig), 7 Sprachen,
//     Reihenfolge, An/Aus (kein Löschen).
//  Rechte: Modul „icerik“ (yetki.js, Route /icerik/*), GET = oku, sonst duzenle.
//  Prüfung und verbotene Begriffe: api/src/lib/icerik.js.
// ════════════════════════════════════════════════════════════════════════════
const I = require('../api/src/lib/icerik');

const KORUNAN = [1, 547, 548];   // Betreiber und geschützte Konten bekommen nie eine Sammelmeldung
const DUYURU_AD = { tr: 'Duyuru', de: 'Ankündigung', en: 'Announcement', ar: 'إعلان', ru: 'Объявление', uk: 'Оголошення', az: 'Elan' };
const IST_PROD = () => process.env.KAPBENI_ORTAM === 'prod';

module.exports = function icerikKur(app, { db, adminAuth, Y, hataYanit }) {
  const q = (sql, p) => db.query(sql, p);
  const fehler = (res, e, wo) => {
    if (e instanceof I.IcerikHata) return res.status(400).json({ hata: e.message, alan: e.alan });
    hataYanit(res, e, 'icerik/' + wo);
  };
  const log = (req, olay, o = {}) => Y.adminLog(req, { olay, modul: 'icerik', aksiyon: 'duzenle', ...o });
  const duzenleyebilir = (req) => Y.darf(req, 'icerik', 'duzenle');

  // ── DUYURULAR ────────────────────────────────────────────────────────────
  const SPALTEN = `id, tur, hedef, baslik, metin, link, link_metin, baslangic, bitis, kapatilabilir, aktif, sira, ornek,
    olusturma, guncelleme, olusturan_admin, guncelleyen_admin`;
  const duyuruGetir = async (id) => (await q(`SELECT ${SPALTEN} FROM duyurular WHERE id=$1`, [id])).rows[0];

  app.get('/admin/api/icerik/duyurular', adminAuth, async (req, res) => {
    try {
      const { rows } = await q(`SELECT ${SPALTEN.split(',').map((s) => 'd.' + s.trim()).join(', ')},
          (SELECT count(*) FROM duyuru_gonderimler g WHERE g.duyuru_id=d.id AND g.mod='toplu')::int AS toplu_sayisi,
          (SELECT max(olusturma) FROM duyuru_gonderimler g WHERE g.duyuru_id=d.id) AS son_gonderim
        FROM duyurular d ORDER BY d.sira, d.id`);
      const { rows: gon } = await q(`SELECT g.id, g.duyuru_id, g.mod, g.alici_sayisi, g.sadece_izinli, g.sadece_test, g.olusturma, a.ad_soyad AS admin
        FROM duyuru_gonderimler g LEFT JOIN admin_users a ON a.id=g.admin_id ORDER BY g.id DESC LIMIT 20`).catch(() => ({ rows: [] }));
      res.json({ liste: rows, gonderimler: gon, duzenleyebilir: duzenleyebilir(req), ortam: IST_PROD() ? 'prod' : 'staging' });
    } catch (e) { fehler(res, e, 'duyuru-liste'); }
  });

  app.post('/admin/api/icerik/duyurular', adminAuth, async (req, res) => {
    try {
      const d = I.duyuruDogrula(req.body || {});
      const sira = (await q('SELECT COALESCE(max(sira),0)+10 AS s FROM duyurular')).rows[0].s;
      const { rows } = await q(`INSERT INTO duyurular (tur, hedef, baslik, metin, link, link_metin, baslangic, bitis, kapatilabilir, aktif, sira, olusturan_admin, guncelleyen_admin)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,false,$10,$11,$11) RETURNING id`,
        [d.tur, d.hedef, d.baslik, d.metin, d.link, d.link_metin, d.baslangic, d.bitis, d.kapatilabilir, sira, req.admin.id]);
      I.onbellekSil();
      await log(req, 'icerik.duyuru.olustur', { hedefTip: 'duyuru', hedefId: rows[0].id, hedefOzet: d.metin.tr.slice(0, 120), sonraki: d });
      res.json({ ok: true, id: rows[0].id });
    } catch (e) { fehler(res, e, 'duyuru-olustur'); }
  });

  app.put('/admin/api/icerik/duyurular/:id(\\d+)', adminAuth, async (req, res) => {
    try {
      const once = await duyuruGetir(req.params.id);
      if (!once) return res.status(404).json({ hata: 'Duyuru bulunamadı' });
      const d = I.duyuruDogrula(req.body || {});
      await q(`UPDATE duyurular SET tur=$1, hedef=$2, baslik=$3, metin=$4, link=$5, link_metin=$6, baslangic=$7, bitis=$8,
          kapatilabilir=$9, guncelleyen_admin=$10, guncelleme=now() WHERE id=$11`,
        [d.tur, d.hedef, d.baslik, d.metin, d.link, d.link_metin, d.baslangic, d.bitis, d.kapatilabilir, req.admin.id, once.id]);
      I.onbellekSil();
      await log(req, 'icerik.duyuru.duzenle', { hedefTip: 'duyuru', hedefId: once.id, hedefOzet: d.metin.tr.slice(0, 120), onceki: once, sonraki: d });
      res.json({ ok: true });
    } catch (e) { fehler(res, e, 'duyuru-duzenle'); }
  });

  // An/Aus – einziges „Entfernen“; beim Einschalten erneut auf verbotene Begriffe prüfen
  app.patch('/admin/api/icerik/duyurular/:id(\\d+)/aktif', adminAuth, async (req, res) => {
    try {
      if (typeof req.body?.aktif !== 'boolean') return res.status(400).json({ hata: 'Geçersiz değer' });
      const once = await duyuruGetir(req.params.id);
      if (!once) return res.status(404).json({ hata: 'Duyuru bulunamadı' });
      if (req.body.aktif) {
        const y = I.duyuruYasak(once);
        if (y.length) return res.status(400).json({ hata: `Bu ifadeler kullanılamaz: ${y.join(', ')}` });
        if (once.bitis && new Date(once.bitis) <= new Date()) return res.status(400).json({ hata: 'Bitiş tarihi geçmiş; önce tarihi düzenleyin' });
      }
      await q('UPDATE duyurular SET aktif=$1, guncelleyen_admin=$2, guncelleme=now() WHERE id=$3', [req.body.aktif, req.admin.id, once.id]);
      I.onbellekSil();
      await log(req, req.body.aktif ? 'icerik.duyuru.ac' : 'icerik.duyuru.kapat', { hedefTip: 'duyuru', hedefId: once.id,
        hedefOzet: String(once.metin?.tr || '').slice(0, 120), onceki: { aktif: once.aktif }, sonraki: { aktif: req.body.aktif } });
      res.json({ ok: true });
    } catch (e) { fehler(res, e, 'duyuru-aktif'); }
  });

  // Reihenfolge: mit dem Nachbarn tauschen (sira wird vorher 10, 20, 30 … durchnummeriert)
  async function tauschen(tabelle, idSpalte, liste, id, yon) {
    const i = liste.findIndex((x) => String(x[idSpalte]) === String(id));
    const j = i + (yon < 0 ? -1 : 1);
    if (i < 0) return false;
    if (j < 0 || j >= liste.length) return true;
    [liste[i], liste[j]] = [liste[j], liste[i]];
    const c = await db.connect();
    try {
      await c.query('BEGIN');
      for (let k = 0; k < liste.length; k++)
        await c.query(`UPDATE ${tabelle} SET sira=$1 WHERE ${idSpalte}=$2`, [(k + 1) * 10, liste[k][idSpalte]]);
      await c.query('COMMIT');
    } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
    return true;
  }
  app.post('/admin/api/icerik/duyurular/:id(\\d+)/sirala', adminAuth, async (req, res) => {
    try {
      const { rows } = await q('SELECT id FROM duyurular ORDER BY sira, id');
      if (!(await tauschen('duyurular', 'id', rows, req.params.id, Number(req.body?.yon)))) return res.status(404).json({ hata: 'Duyuru bulunamadı' });
      I.onbellekSil();
      await log(req, 'icerik.duyuru.sirala', { hedefTip: 'duyuru', hedefId: req.params.id, sonraki: { yon: Number(req.body?.yon) } });
      res.json({ ok: true });
    } catch (e) { fehler(res, e, 'duyuru-sirala'); }
  });

  // Empfänger eines Sammelversands (nur zählen)
  function aliciSql(d) {
    const sadeceIzinli = d.tur === 'kampanya', sadeceTest = !IST_PROD();
    const w = ['u.silindi_at IS NULL', `u.id <> ALL($1::int[])`, "COALESCE(u.rol,'') <> 'admin'"];
    if (sadeceTest) w.push('u.test_verisi = true');
    if (sadeceIzinli) w.push('u.bildirim_promosyon = true');
    return { sql: `SELECT u.id, u.dil FROM users u WHERE ${w.join(' AND ')} ORDER BY u.id`, sadeceIzinli, sadeceTest };
  }
  app.get('/admin/api/icerik/duyurular/:id(\\d+)/alicilar', adminAuth, async (req, res) => {
    try {
      const d = await duyuruGetir(req.params.id);
      if (!d) return res.status(404).json({ hata: 'Duyuru bulunamadı' });
      const a = aliciSql(d);
      const { rows } = await q(`SELECT count(*)::int AS n FROM (${a.sql}) x`, [KORUNAN]);
      const toplu = (await q(`SELECT count(*)::int AS n FROM duyuru_gonderimler WHERE duyuru_id=$1 AND mod='toplu'`, [d.id])).rows[0].n;
      res.json({ sayi: rows[0].n, sadece_izinli: a.sadeceIzinli, sadece_test: a.sadeceTest, zaten_gonderildi: toplu > 0, aktif: d.aktif });
    } catch (e) { fehler(res, e, 'duyuru-alici'); }
  });

  const metinSec = (o, dil) => (o && (o[dil] || o.tr)) || '';
  async function bildirimAt(d, u) {
    const dil = I.DILLER.includes(u.dil) ? u.dil : 'tr';
    const link = d.link && /^#?\//.test(d.link) ? (d.link.startsWith('#') ? '/' + d.link : '/#' + d.link) : null;
    return require('../api/src/lib/bildirim').gonder({ userId: u.id, tip: 'duyuru', baslik: metinSec(d.baslik, dil) || DUYURU_AD[dil],
      icerik: metinSec(d.metin, dil), link, kaynakTip: 'duyuru', kaynakId: d.id, push: false, icerikMax: 400 });
  }

  app.post('/admin/api/icerik/duyurular/:id(\\d+)/gonder', adminAuth, async (req, res) => {
    try {
      const d = await duyuruGetir(req.params.id);
      if (!d) return res.status(404).json({ hata: 'Duyuru bulunamadı' });
      const mod = req.body?.mod;
      if (mod === 'test') {
        const no = String(req.body?.musteri_no || '').trim();
        if (!/^[A-Za-z0-9-]{1,30}$/.test(no)) return res.status(400).json({ hata: 'Müşteri No girin' });
        const u = (await q(`SELECT id, dil, test_verisi, bildirim_promosyon, silindi_at FROM users WHERE musteri_no=$1 OR id::text=$1 LIMIT 1`, [no])).rows[0];
        if (!u || u.silindi_at) return res.status(404).json({ hata: 'Hesap bulunamadı' });
        if (KORUNAN.includes(Number(u.id))) return res.status(403).json({ hata: 'Bu hesaba gönderilemez' });
        if (!u.test_verisi) return res.status(409).json({ hata: 'Test gönderimi yalnızca test hesabına (test verisi) yapılabilir' });
        if (d.tur === 'kampanya' && u.bildirim_promosyon !== true)
          return res.status(409).json({ hata: 'Bu hesap tanıtım bildirimlerine izin vermemiş (İYS). Kampanya duyurusu gönderilemez.' });
        const bid = await bildirimAt(d, u);
        await q(`INSERT INTO duyuru_gonderimler (duyuru_id, mod, admin_id, alici_sayisi, sadece_izinli, sadece_test) VALUES ($1,'test',$2,$3,$4,true)`,
          [d.id, req.admin.id, bid ? 1 : 0, d.tur === 'kampanya']);
        await log(req, 'icerik.duyuru.test_gonder', { hedefTip: 'duyuru', hedefId: d.id, sonraki: { kullanici: u.id, bildirim: bid } });
        return res.json({ ok: true, gonderilen: bid ? 1 : 0 });
      }
      if (mod === 'toplu') {
        if (req.body?.onay !== 'GÖNDER') return res.status(400).json({ hata: 'Onay için GÖNDER yazın' });
        if (!d.aktif) return res.status(409).json({ hata: 'Önce duyuruyu açın' });
        const y = I.duyuruYasak(d);
        if (y.length) return res.status(400).json({ hata: `Bu ifadeler kullanılamaz: ${y.join(', ')}` });
        const zaten = (await q(`SELECT 1 FROM duyuru_gonderimler WHERE duyuru_id=$1 AND mod='toplu' LIMIT 1`, [d.id])).rows[0];
        if (zaten) return res.status(409).json({ hata: 'Bu duyuru zaten toplu gönderildi' });
        const a = aliciSql(d);
        const { rows: alicilar } = await q(a.sql, [KORUNAN]);
        if (alicilar.length > 5000) return res.status(409).json({ hata: 'Alıcı sayısı 5000’i aşıyor; toplu gönderim bu sürümde desteklenmiyor' });
        // Erst protokollieren (verhindert Doppelklick-Doppelversand), dann senden
        const gid = (await q(`INSERT INTO duyuru_gonderimler (duyuru_id, mod, admin_id, alici_sayisi, sadece_izinli, sadece_test) VALUES ($1,'toplu',$2,0,$3,$4) RETURNING id`,
          [d.id, req.admin.id, a.sadeceIzinli, a.sadeceTest])).rows[0].id;
        let n = 0;
        for (const u of alicilar) if (await bildirimAt(d, u)) n++;
        await q('UPDATE duyuru_gonderimler SET alici_sayisi=$1 WHERE id=$2', [n, gid]);
        await log(req, 'icerik.duyuru.toplu_gonder', { hedefTip: 'duyuru', hedefId: d.id, sonraki: { alici: n, sadece_izinli: a.sadeceIzinli, sadece_test: a.sadeceTest } });
        return res.json({ ok: true, gonderilen: n, sadece_test: a.sadeceTest, sadece_izinli: a.sadeceIzinli });
      }
      res.status(400).json({ hata: 'Geçersiz gönderim türü' });
    } catch (e) { fehler(res, e, 'duyuru-gonder'); }
  });

  // ── ÜBERSETZUNGSVORSCHLAG (schreibt nichts) ──────────────────────────────
  app.post('/admin/api/icerik/cevir', adminAuth, async (req, res) => {
    try {
      const alanlar = req.body?.alanlar && typeof req.body.alanlar === 'object' ? req.body.alanlar : {};
      const ai = require('../api/src/services/ai.service');
      const c = ai.icerikCevir ? await ai.icerikCevir(alanlar, req.body?.maxlar || {}) : null;
      if (!c) return res.status(503).json({ hata: 'Çeviri şu an alınamadı (YZ kapalı veya yanıt yok). Lütfen elle girin.' });
      res.json({ ceviriler: c });
    } catch (e) { fehler(res, e, 'cevir'); }
  });

  // ── ANA SAYFA: Kayan bant + Nasıl çalışır ───────────────────────────────
  async function anasayfaOku() {
    const { rows } = await q('SELECT anahtar, deger, guncelleme FROM site_ayarlari WHERE anahtar = ANY($1)', [[I.ANAHTAR_LAUFBAND, I.ANAHTAR_NASIL]]);
    const a = Object.fromEntries(rows.map((r) => [r.anahtar, r]));
    return {
      laufband: a[I.ANAHTAR_LAUFBAND] ? I.jsonOku(a[I.ANAHTAR_LAUFBAND].deger, []) : [],
      nasil: a[I.ANAHTAR_NASIL] ? I.jsonOku(a[I.ANAHTAR_NASIL].deger, []) : [],
      guncelleme: [a[I.ANAHTAR_LAUFBAND]?.guncelleme, a[I.ANAHTAR_NASIL]?.guncelleme].filter(Boolean).sort().pop() || null,
    };
  }
  app.get('/admin/api/icerik/anasayfa', adminAuth, async (req, res) => {
    try { res.json({ ...(await anasayfaOku()), duzenleyebilir: duzenleyebilir(req) }); } catch (e) { fehler(res, e, 'anasayfa'); }
  });
  app.put('/admin/api/icerik/anasayfa', adminAuth, async (req, res) => {
    try {
      const laufband = I.laufbandDogrula(req.body?.laufband);
      const nasil = I.nasilDogrula(req.body?.nasil);
      const once = await anasayfaOku();
      const yeni = { [I.ANAHTAR_LAUFBAND]: JSON.stringify(laufband), [I.ANAHTAR_NASIL]: JSON.stringify(nasil) };
      const degisen = [];
      if (JSON.stringify(once.laufband) !== yeni[I.ANAHTAR_LAUFBAND]) degisen.push(I.ANAHTAR_LAUFBAND);
      if (JSON.stringify(once.nasil) !== yeni[I.ANAHTAR_NASIL]) degisen.push(I.ANAHTAR_NASIL);
      for (const k of degisen)
        await q('INSERT INTO site_ayarlari(anahtar,deger,guncelleme) VALUES($1,$2,now()) ON CONFLICT (anahtar) DO UPDATE SET deger=$2, guncelleme=now()', [k, yeni[k]]);
      I.onbellekSil();
      if (degisen.length) await log(req, 'icerik.anasayfa', { hedefTip: 'ayar', hedefOzet: degisen.join(', '),
        onceki: { laufband: once.laufband.length, nasil: once.nasil.length }, sonraki: { laufband, nasil } });
      res.json({ ok: true, degisen });
    } catch (e) { fehler(res, e, 'anasayfa-kaydet'); }
  });

  // ── SSS (yardim_makaleleri) ─────────────────────────────────────────────
  async function sssListe(slug = null) {
    const { rows } = await q(`SELECT slug, dil, sira, kategori, baslik, icerik, aktif, updated_at FROM yardim_makaleleri
       WHERE slug IS NOT NULL ${slug ? 'AND slug=$1' : ''} ORDER BY sira, slug, dil`, slug ? [slug] : []);
    const m = new Map();
    for (const r of rows) {
      if (!m.has(r.slug)) m.set(r.slug, { slug: r.slug, sira: r.sira, aktif: false, diller: {}, guncelleme: null });
      const e = m.get(r.slug);
      e.diller[r.dil] = { kategori: r.kategori || '', baslik: r.baslik || '', icerik: r.icerik || '', aktif: r.aktif !== false };
      if (r.dil === 'tr') { e.sira = r.sira; e.aktif = r.aktif !== false; }
      if (!e.guncelleme || (r.updated_at && r.updated_at > e.guncelleme)) e.guncelleme = r.updated_at;
    }
    return [...m.values()].sort((a, b) => a.sira - b.sira || a.slug.localeCompare(b.slug));
  }
  app.get('/admin/api/icerik/sss', adminAuth, async (req, res) => {
    try { res.json({ liste: await sssListe(), diller: I.DILLER, duzenleyebilir: duzenleyebilir(req) }); } catch (e) { fehler(res, e, 'sss-liste'); }
  });

  // Speichert alle Sprachen eines Eintrags. Leere Sprache: die Zeile bleibt bestehen, wird ausgeschaltet und
  // geleert (wie eine Textänderung; der alte Text steht im admin_log). So schaltet „Aç“ sie nicht wieder ein.
  async function sssYaz(c, slug, v, aktifTr) {
    for (const dil of I.DILLER) {
      const x = v.diller[dil];
      if (x) {
        await c.query(`INSERT INTO yardim_makaleleri (slug, dil, sira, kategori, baslik, icerik, aktif, updated_at)
            VALUES ($1,$2,$3,$4,$5,$6,$7,now())
          ON CONFLICT (slug, dil) DO UPDATE SET sira=$3, kategori=$4, baslik=$5, icerik=$6, aktif=$7, updated_at=now()`,
          [slug, dil, v.sira, x.kategori, x.baslik, x.icerik, aktifTr]);
      } else {
        await c.query(`UPDATE yardim_makaleleri SET aktif=false, kategori='', baslik='', icerik='', sira=$3, updated_at=now() WHERE slug=$1 AND dil=$2`, [slug, dil, v.sira]);
      }
    }
  }
  async function transaktion(fn) {
    const c = await db.connect();
    try { await c.query('BEGIN'); const r = await fn(c); await c.query('COMMIT'); return r; }
    catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
  }

  app.post('/admin/api/icerik/sss', adminAuth, async (req, res) => {
    try {
      const v = I.sssDogrula(req.body || {});
      let slug = I.slugYap(v.diller.tr.baslik) || 'soru';
      if (slug.length < 2) slug = 'soru-' + slug;
      const vorhanden = new Set((await q('SELECT DISTINCT slug FROM yardim_makaleleri WHERE slug LIKE $1', [slug + '%'])).rows.map((r) => r.slug));
      let s = slug, n = 2; while (vorhanden.has(s)) s = `${slug}-${n++}`;
      if (v.sira == null) v.sira = (await q('SELECT COALESCE(max(sira),0)+10 AS s FROM yardim_makaleleri')).rows[0].s;
      await transaktion((c) => sssYaz(c, s, v, true));
      await log(req, 'icerik.sss.olustur', { hedefTip: 'sss', hedefId: s, hedefOzet: v.diller.tr.baslik.slice(0, 150), sonraki: v });
      res.json({ ok: true, slug: s });
    } catch (e) { fehler(res, e, 'sss-olustur'); }
  });

  app.put('/admin/api/icerik/sss/:slug', adminAuth, async (req, res) => {
    try {
      const slug = String(req.params.slug);
      if (!I.SLUG.test(slug)) return res.status(400).json({ hata: 'Geçersiz kayıt' });
      const once = (await sssListe(slug))[0];
      if (!once) return res.status(404).json({ hata: 'Soru bulunamadı' });
      const v = I.sssDogrula(req.body || {});
      if (v.sira == null) v.sira = once.sira;
      await transaktion((c) => sssYaz(c, slug, v, once.aktif));
      await log(req, 'icerik.sss.duzenle', { hedefTip: 'sss', hedefId: slug, hedefOzet: v.diller.tr.baslik.slice(0, 150), onceki: once, sonraki: v });
      res.json({ ok: true });
    } catch (e) { fehler(res, e, 'sss-duzenle'); }
  });

  // An/Aus für alle Sprachen (nur Zeilen mit Inhalt werden eingeschaltet)
  app.patch('/admin/api/icerik/sss/:slug/aktif', adminAuth, async (req, res) => {
    try {
      const slug = String(req.params.slug);
      if (!I.SLUG.test(slug) || typeof req.body?.aktif !== 'boolean') return res.status(400).json({ hata: 'Geçersiz değer' });
      const once = (await sssListe(slug))[0];
      if (!once) return res.status(404).json({ hata: 'Soru bulunamadı' });
      await q(`UPDATE yardim_makaleleri SET aktif=$2, updated_at=now() WHERE slug=$1 AND ($2 = false OR (COALESCE(baslik,'')<>'' AND COALESCE(icerik,'')<>''))`, [slug, req.body.aktif]);
      await log(req, req.body.aktif ? 'icerik.sss.ac' : 'icerik.sss.kapat', { hedefTip: 'sss', hedefId: slug,
        hedefOzet: String(once.diller.tr?.baslik || '').slice(0, 150), onceki: { aktif: once.aktif }, sonraki: { aktif: req.body.aktif } });
      res.json({ ok: true });
    } catch (e) { fehler(res, e, 'sss-aktif'); }
  });

  app.post('/admin/api/icerik/sss/:slug/sirala', adminAuth, async (req, res) => {
    try {
      const slug = String(req.params.slug);
      if (!I.SLUG.test(slug)) return res.status(400).json({ hata: 'Geçersiz kayıt' });
      const liste = (await sssListe()).map((x) => ({ slug: x.slug }));
      if (!(await tauschen('yardim_makaleleri', 'slug', liste, slug, Number(req.body?.yon)))) return res.status(404).json({ hata: 'Soru bulunamadı' });
      await log(req, 'icerik.sss.sirala', { hedefTip: 'sss', hedefId: slug, sonraki: { yon: Number(req.body?.yon) } });
      res.json({ ok: true });
    } catch (e) { fehler(res, e, 'sss-sirala'); }
  });
};
