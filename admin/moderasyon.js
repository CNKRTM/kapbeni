// ════════════════════════════════════════════════════════════════════════════
//  Express-Admin „Moderasyon“ (07.12.2026): Wortlisten der automatischen Sperren pflegen
//  (Küfür in Nachrichten, Sexartikel in İlanlar, Ausnahmen), Verstöße ansehen und abhaken,
//  Schwelle und Foto-Filter einstellen, Text testen. Logik: api/src/lib/moderasyon.js.
//  Rechte: Modul „mesajlar“ (yetki.js) – Verstöße enthalten private Nachrichtentexte.
//  Die API liest die Liste mit 60 s Zwischenspeicher: Änderungen wirken nach ≤ 1 Minute.
// ════════════════════════════════════════════════════════════════════════════
const mod = require('../api/src/lib/moderasyon');

const TIPLER = ['kufur', 'cinsel', 'izinli'];
const BAGLAMLAR = ['mesaj', 'ilan', 'ikisi'];
const AYARLAR = ['moderasyon_esik_sayi', 'moderasyon_esik_saat', 'moderasyon_gorsel'];

module.exports = function moderasyonKur(app, { db, adminAuth, Y, hataYanit }) {
  const q = (sql, p) => db.query(sql, p);
  const log = (req, o) => Y.adminLog(req, { modul: 'mesajlar', ...o }).catch(() => {});

  // Kennzahlen für den Kopf der Seite
  app.get('/admin/api/moderasyon/ozet', adminAuth, async (req, res) => {
    try {
      const { rows: [o] } = await q(`SELECT
          (SELECT count(*)::int FROM moderasyon_kelimeler WHERE aktif AND tip='kufur') AS kufur,
          (SELECT count(*)::int FROM moderasyon_kelimeler WHERE aktif AND tip='cinsel') AS cinsel,
          (SELECT count(*)::int FROM moderasyon_kelimeler WHERE aktif AND tip='izinli') AS izinli,
          (SELECT count(*)::int FROM moderasyon_ihlaller WHERE olusturma > NOW() - INTERVAL '24 hours') AS ihlal_24s,
          (SELECT count(*)::int FROM moderasyon_ihlaller WHERE olusturma > NOW() - INTERVAL '7 days') AS ihlal_7g,
          (SELECT count(*)::int FROM moderasyon_ihlaller WHERE NOT incelendi) AS acik`);
      res.json(o);
    } catch (e) { hataYanit(res, e); }
  });

  // ── Wortliste ─────────────────────────────────────────────────────────────
  app.get('/admin/api/moderasyon/kelimeler', adminAuth, async (req, res) => {
    try {
      const w = ['1=1']; const p = [];
      if (TIPLER.includes(req.query.tip)) { p.push(req.query.tip); w.push(`tip=$${p.length}`); }
      if (BAGLAMLAR.includes(req.query.baglam)) { p.push(req.query.baglam); w.push(`baglam=$${p.length}`); }
      if (req.query.aktif === '0') w.push('NOT aktif'); else if (req.query.aktif === '1') w.push('aktif');
      const ara = String(req.query.ara || '').trim().slice(0, 60);
      if (ara) { p.push('%' + ara + '%'); w.push(`kelime ILIKE $${p.length}`); }
      const { rows } = await q(`SELECT id, kelime, tip, baglam, dil, aktif, aciklama, olusturma, guncelleme
        FROM moderasyon_kelimeler WHERE ${w.join(' AND ')} ORDER BY tip, dil NULLS LAST, kelime LIMIT 2000`, p);
      res.json(rows);
    } catch (e) { hataYanit(res, e); }
  });

  app.post('/admin/api/moderasyon/kelimeler', adminAuth, async (req, res) => {
    try {
      const kelime = String(req.body?.kelime || '').trim().replace(/\s+/g, ' ').slice(0, 120);
      const tip = String(req.body?.tip || ''), baglam = String(req.body?.baglam || 'ikisi');
      const dil = String(req.body?.dil || '').trim().slice(0, 5) || null;
      if (!kelime || kelime.replace(/[=*\s]/g, '').length < 2) return res.status(400).json({ hata: 'Kelime en az 2 harf olmalı.' });
      if (!TIPLER.includes(tip) || !BAGLAMLAR.includes(baglam)) return res.status(400).json({ hata: 'Geçersiz tür veya bağlam.' });
      if (!mod.derle([{ kelime, tip, baglam }])[tip].length) return res.status(400).json({ hata: 'Kelime biçimi geçersiz.' });
      const { rows: [r] } = await q(`INSERT INTO moderasyon_kelimeler(kelime, tip, baglam, dil, aciklama, admin_id)
        VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT (kelime, tip, baglam) DO UPDATE SET aktif=true, guncelleme=now() RETURNING *`,
        [kelime, tip, baglam, dil, String(req.body?.aciklama || '').slice(0, 300) || null, req.admin.id]);
      await log(req, { olay: 'moderasyon.kelime_ekle', aksiyon: 'duzenle', hedefTip: 'moderasyon_kelime', hedefId: r.id, sonraki: { kelime, tip, baglam } });
      res.status(201).json(r);
    } catch (e) { hataYanit(res, e); }
  });

  app.patch('/admin/api/moderasyon/kelimeler/:id', adminAuth, async (req, res) => {
    try {
      if (!/^\d+$/.test(req.params.id)) return res.status(404).json({ hata: 'Bulunamadı' });
      const { rows: [alt] } = await q('SELECT * FROM moderasyon_kelimeler WHERE id=$1', [Number(req.params.id)]);
      if (!alt) return res.status(404).json({ hata: 'Bulunamadı' });
      const aktif = typeof req.body?.aktif === 'boolean' ? req.body.aktif : alt.aktif;
      const baglam = BAGLAMLAR.includes(req.body?.baglam) ? req.body.baglam : alt.baglam;
      const { rows: [r] } = await q(`UPDATE moderasyon_kelimeler SET aktif=$2, baglam=$3, guncelleme=now() WHERE id=$1 RETURNING *`,
        [alt.id, aktif, baglam]);
      await log(req, { olay: 'moderasyon.kelime_degistir', aksiyon: 'duzenle', hedefTip: 'moderasyon_kelime', hedefId: alt.id,
        onceki: { aktif: alt.aktif, baglam: alt.baglam }, sonraki: { aktif, baglam } });
      res.json(r);
    } catch (e) { if (e.code === '23505') return res.status(409).json({ hata: 'Bu kelime bu bağlamda zaten var.' }); hataYanit(res, e); }
  });

  app.delete('/admin/api/moderasyon/kelimeler/:id', adminAuth, async (req, res) => {
    try {
      if (!/^\d+$/.test(req.params.id)) return res.status(404).json({ hata: 'Bulunamadı' });
      const { rows: [r] } = await q('DELETE FROM moderasyon_kelimeler WHERE id=$1 RETURNING kelime, tip, baglam', [Number(req.params.id)]);
      if (!r) return res.status(404).json({ hata: 'Bulunamadı' });
      await log(req, { olay: 'moderasyon.kelime_sil', aksiyon: 'sil', hedefTip: 'moderasyon_kelime', hedefId: Number(req.params.id), onceki: r });
      res.json({ ok: true });
    } catch (e) { hataYanit(res, e); }
  });

  // Text gegen die aktuelle DB-Liste testen (ohne Zwischenspeicher, schreibt nichts)
  app.post('/admin/api/moderasyon/dene', adminAuth, async (req, res) => {
    try {
      const metin = String(req.body?.metin || '').slice(0, 2000);
      const baglam = req.body?.baglam === 'ilan' ? 'ilan' : 'mesaj';
      const { rows } = await q('SELECT kelime, tip, baglam FROM moderasyon_kelimeler WHERE aktif');
      res.json({ baglam, ...mod.kontrol(mod.derle(rows), metin, baglam) });
    } catch (e) { hataYanit(res, e); }
  });

  // ── Verstöße ──────────────────────────────────────────────────────────────
  app.get('/admin/api/moderasyon/ihlaller', adminAuth, async (req, res) => {
    try {
      const w = ['1=1']; const p = [];
      if (['kufur', 'cinsel'].includes(req.query.tip)) { p.push(req.query.tip); w.push(`m.tip=$${p.length}`); }
      if (req.query.acik === '1') w.push('NOT m.incelendi');
      if (/^\d+$/.test(String(req.query.user || ''))) { p.push(Number(req.query.user)); w.push(`m.user_id=$${p.length}`); }
      const { rows } = await q(`SELECT m.id, m.kaynak, m.tip, m.eslesen, m.metin, m.konusma_id, m.ilan_uuid, m.incelendi, m.olusturma,
          m.user_id, u.musteri_no, kb_gorunen_ad(u) AS ad, u.test_verisi,
          k.musteri_no AS karsi_no, i.baslik AS ilan_baslik,
          (SELECT count(*)::int FROM moderasyon_ihlaller x WHERE x.user_id=m.user_id AND x.olusturma > NOW() - INTERVAL '24 hours') AS son24
        FROM moderasyon_ihlaller m
        LEFT JOIN users u ON u.id=m.user_id LEFT JOIN users k ON k.id=m.karsi_id LEFT JOIN ilanlar i ON i.id=m.ilan_id
        WHERE ${w.join(' AND ')} ORDER BY m.olusturma DESC LIMIT 300`, p);
      res.json(rows);
    } catch (e) { hataYanit(res, e); }
  });

  app.patch('/admin/api/moderasyon/ihlaller/:id/incelendi', adminAuth, async (req, res) => {
    try {
      if (!/^\d+$/.test(req.params.id)) return res.status(404).json({ hata: 'Bulunamadı' });
      const { rowCount } = await q('UPDATE moderasyon_ihlaller SET incelendi=true, admin_id=$2 WHERE id=$1 AND NOT incelendi', [Number(req.params.id), req.admin.id]);
      await log(req, { olay: 'moderasyon.ihlal_incelendi', aksiyon: 'duzenle', hedefTip: 'moderasyon_ihlal', hedefId: Number(req.params.id) });
      res.json({ ok: true, degisen: rowCount });
    } catch (e) { hataYanit(res, e); }
  });

  // ── Einstellungen (site_ayarlari) ─────────────────────────────────────────
  app.get('/admin/api/moderasyon/ayarlar', adminAuth, async (req, res) => {
    try {
      const v = { ...mod.STANDART_AYAR };
      const { rows } = await q(`SELECT anahtar, deger FROM site_ayarlari WHERE anahtar = ANY($1)`, [AYARLAR]);
      for (const r of rows) v[r.anahtar] = r.deger;
      res.json({ ...v, anahtar_var: /^sk-ant-/.test(process.env.ANTHROPIC_API_KEY || '') });
    } catch (e) { hataYanit(res, e); }
  });

  app.post('/admin/api/moderasyon/ayarlar', adminAuth, async (req, res) => {
    try {
      const b = req.body || {};
      const sayi = parseInt(b.moderasyon_esik_sayi, 10), saat = parseInt(b.moderasyon_esik_saat, 10);
      if (!(sayi >= 1 && sayi <= 50) || !(saat >= 1 && saat <= 720)) return res.status(400).json({ hata: 'Eşik 1–50, süre 1–720 saat olmalı.' });
      const yeni = { moderasyon_esik_sayi: String(sayi), moderasyon_esik_saat: String(saat), moderasyon_gorsel: b.moderasyon_gorsel ? '1' : '0' };
      for (const [k, v] of Object.entries(yeni)) {
        await q(`INSERT INTO site_ayarlari(anahtar, deger, guncelleme) VALUES($1,$2,now())
          ON CONFLICT (anahtar) DO UPDATE SET deger=EXCLUDED.deger, guncelleme=now()`, [k, v]);
      }
      await log(req, { olay: 'moderasyon.ayarlar', aksiyon: 'duzenle', hedefTip: 'site_ayarlari', sonraki: yeni });
      res.json({ ok: true, ...yeni });
    } catch (e) { hataYanit(res, e); }
  });
};
