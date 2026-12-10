// ════════════════════════════════════════════════════════════════════════════
//  Express-Admin: Muhasebe › Süper İlan (Sitzung 21, 07.12.2026).
//  Preise bireysel/kurumsal (super_fiyatlar), Kategorie-Faktor je Hauptkategorie,
//  laufende Süper-İlanlar, Süper-Bestellungen und Kurumsal-Kontingente.
//  Rechte: Modul „paketler“ (admin/yetki.js) – Lesen = oku, Ändern = duzenle.
// ════════════════════════════════════════════════════════════════════════════
module.exports = function superKur(app, { db, adminAuth, Y, hataYanit }) {
  const q = (sql, p) => db.query(sql, p);
  const zahl = (v, min, max) => { const n = Number(v); return Number.isFinite(n) && n >= min && n <= max ? n : null; };
  const SATIR = ['ad', 'fiyat', 'gun', 'birim', 'birim_gun', 'kdv_orani', 'aktif', 'sira'];

  // Eingaben prüfen; tur entscheidet, ob birim Pflicht ist. → { w } oder { hata }
  function pruefen(b, tur, teil) {
    const w = {};
    if (b.ad !== undefined) { const ad = String(b.ad || '').trim().slice(0, 120); if (!ad) return { hata: 'Ad zorunlu' }; w.ad = ad; }
    if (b.fiyat !== undefined) { const f = zahl(b.fiyat, 1, 1000000); if (f == null) return { hata: 'Fiyat 1 ile 1.000.000 TL arasında olmalı' }; w.fiyat = Math.round(f * 100) / 100; }
    if (b.gun !== undefined) { const g = zahl(b.gun, 1, 365); if (g == null || !Number.isInteger(g)) return { hata: 'Gün 1–365 arası tam sayı olmalı' }; w.gun = g; }
    if (b.birim_gun !== undefined) { const g = zahl(b.birim_gun, 1, 60); if (g == null || !Number.isInteger(g)) return { hata: 'Birim günü 1–60 arası olmalı' }; w.birim_gun = g; }
    if (b.kdv_orani !== undefined) { const k = zahl(b.kdv_orani, 0, 50); if (k == null) return { hata: 'KDV oranı 0–50 arası olmalı' }; w.kdv_orani = k; }
    if (b.sira !== undefined) { const s = zahl(b.sira, -1000, 1000); if (s == null) return { hata: 'Sıra geçersiz' }; w.sira = Math.round(s); }
    if (b.aktif !== undefined) w.aktif = b.aktif === true || b.aktif === 'true';
    if (tur === 'kurumsal' && b.birim !== undefined) { const n = zahl(b.birim, 1, 1000); if (n == null || !Number.isInteger(n)) return { hata: 'Birim 1–1000 arası tam sayı olmalı' }; w.birim = n; }
    if (!teil) {
      for (const k of ['ad', 'fiyat', 'gun']) if (w[k] === undefined) return { hata: `${k} zorunlu` };
      if (tur === 'kurumsal' && w.birim === undefined) return { hata: 'Kurumsal pakette birim zorunlu' };
    }
    return { w };
  }

  app.get('/admin/api/super/fiyatlar', adminAuth, async (req, res) => {
    try {
      const { rows } = await q('SELECT * FROM super_fiyatlar ORDER BY tur DESC, sira, id');
      const { rows: f } = await q(`SELECT k.id AS kategori_id, k.ad, k.slug, f.faktor, f.updated_at FROM kategoriler k
         LEFT JOIN super_kategori_faktor f ON f.kategori_id=k.id WHERE k.ust_id IS NULL ORDER BY k.sira, k.id`);
      res.json({ fiyatlar: rows.map((r) => ({ ...r, fiyat: Number(r.fiyat), kdv_orani: Number(r.kdv_orani) })),
        faktorler: f.map((r) => ({ ...r, faktor: r.faktor == null ? 1 : Number(r.faktor) })) });
    } catch (e) { hataYanit(res, e, 'super/fiyatlar'); }
  });

  app.post('/admin/api/super/fiyatlar', adminAuth, async (req, res) => {
    try {
      const b = req.body || {};
      const kod = String(b.kod || '').trim().toLowerCase();
      if (!/^[a-z0-9_]{3,40}$/.test(kod)) return res.status(400).json({ hata: 'Kod 3–40 karakter, yalnız a-z, 0-9 ve _' });
      const tur = b.tur === 'kurumsal' ? 'kurumsal' : 'bireysel';
      if (tur === 'kurumsal' && !kod.startsWith('kurumsal_')) return res.status(400).json({ hata: 'Kurumsal kodlar „kurumsal_“ ile başlamalı' });
      if (tur === 'bireysel' && kod.startsWith('kurumsal_')) return res.status(400).json({ hata: 'Bireysel kod „kurumsal_“ ile başlayamaz' });
      const { w, hata } = pruefen(b, tur, false); if (hata) return res.status(400).json({ hata });
      const { rows: [r] } = await q(`INSERT INTO super_fiyatlar (kod, tur, ad, gun, birim, birim_gun, fiyat, kdv_orani, aktif, sira)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
      [kod, tur, w.ad, w.gun, tur === 'kurumsal' ? w.birim : null, w.birim_gun ?? 7, w.fiyat, w.kdv_orani ?? 20, w.aktif !== false, w.sira ?? 0]);
      await Y.adminLog(req, { olay: 'super.fiyat_ekle', hedefTip: 'super_fiyat', hedefId: r.id, hedefOzet: kod, sonraki: w });

      res.json({ ok: true, fiyat: r });
    } catch (e) {
      if (e.code === '23505') return res.status(409).json({ hata: 'Bu kod zaten var' });
      hataYanit(res, e, 'super/fiyat_ekle');
    }
  });

  app.put('/admin/api/super/fiyatlar/:id(\\d+)', adminAuth, async (req, res) => {
    try {
      const alt = (await q('SELECT * FROM super_fiyatlar WHERE id=$1', [req.params.id])).rows[0];
      if (!alt) return res.status(404).json({ hata: 'Bulunamadı' });
      const { w, hata } = pruefen(req.body || {}, alt.tur, true); if (hata) return res.status(400).json({ hata });
      const k = Object.keys(w).filter((x) => SATIR.includes(x));
      if (!k.length) return res.status(400).json({ hata: 'Alan yok' });
      await q(`UPDATE super_fiyatlar SET ${k.map((x, i) => `${x}=$${i + 2}`).join(', ')}, updated_at=now() WHERE id=$1`, [alt.id, ...k.map((x) => w[x])]);
      await Y.adminLog(req, { olay: 'super.fiyat_guncelle', hedefTip: 'super_fiyat', hedefId: alt.id, hedefOzet: alt.kod,
        onceki: Object.fromEntries(k.map((x) => [x, alt[x]])), sonraki: w });

      res.json({ ok: true });
    } catch (e) { hataYanit(res, e, 'super/fiyat_guncelle'); }
  });

  app.put('/admin/api/super/faktor/:kategori_id(\\d+)', adminAuth, async (req, res) => {
    try {
      const f = zahl((req.body || {}).faktor, 0.5, 10);
      if (f == null) return res.status(400).json({ hata: 'Faktör 0,5 ile 10 arasında olmalı' });
      const k = (await q('SELECT id, ad FROM kategoriler WHERE id=$1 AND ust_id IS NULL', [req.params.kategori_id])).rows[0];
      if (!k) return res.status(404).json({ hata: 'Ana kategori bulunamadı' });
      const alt = (await q('SELECT faktor FROM super_kategori_faktor WHERE kategori_id=$1', [k.id])).rows[0];
      await q(`INSERT INTO super_kategori_faktor (kategori_id, faktor, updated_at) VALUES ($1,$2,now())
         ON CONFLICT (kategori_id) DO UPDATE SET faktor=EXCLUDED.faktor, updated_at=now()`, [k.id, Math.round(f * 100) / 100]);
      await Y.adminLog(req, { olay: 'super.faktor', hedefTip: 'kategori', hedefId: k.id, hedefOzet: k.ad,
        onceki: { faktor: alt ? Number(alt.faktor) : 1 }, sonraki: { faktor: f } });

      res.json({ ok: true });
    } catch (e) { hataYanit(res, e, 'super/faktor'); }
  });

  // Laufende Süper-İlanlar
  app.get('/admin/api/super/aktif', adminAuth, async (req, res) => {
    try {
      const { rows } = await q(`SELECT i.id, i.uuid, i.baslik, i.boost_bitis, i.test_verisi, i.ilan_no, i.ilan_numarasi, u.musteri_no, kb_gorunen_ad(u) AS satici,
          (SELECT h.kaynak FROM super_hareketleri h WHERE h.ilan_id=i.id ORDER BY h.id DESC LIMIT 1) AS son_kaynak,
          (SELECT min(h.created_at) FROM super_hareketleri h WHERE h.ilan_id=i.id) AS ilk_alim
        FROM ilanlar i LEFT JOIN users u ON u.id=i.user_id
        WHERE i.boost_type='super' AND i.boost_bitis > now() ORDER BY i.boost_bitis LIMIT 500`);
      res.json(rows);
    } catch (e) { hataYanit(res, e, 'super/aktif'); }
  });

  // Süper-Bestellungen (alle Status)
  app.get('/admin/api/super/siparisler', adminAuth, async (req, res) => {
    try {
      const { rows } = await q(`SELECT s.id, s.siparis_no, s.musteri_no, s.tur, s.kalem_tipi, s.urun_adi, s.toplam, s.durum, s.durum_sebebi,
          s.saglayici_mod, s.ilan_id, s.urun_snapshot->>'kod' AS kod, s.urun_snapshot->>'gun' AS gun, s.urun_snapshot->>'faktor' AS faktor,
          s.created_at, s.odendi_at, s.test_verisi
        FROM paket_siparisleri s WHERE s.kalem_tipi IN ('super','super_kurumsal') ORDER BY s.id DESC LIMIT 200`);
      res.json(rows.map((r) => ({ ...r, toplam: Number(r.toplam) })));
    } catch (e) { hataYanit(res, e, 'super/siparisler'); }
  });

  // Kurumsal-Kontingente
  app.get('/admin/api/super/kontingent', adminAuth, async (req, res) => {
    try {
      const { rows } = await q(`SELECT k.*, u.musteri_no, kb_gorunen_ad(u) AS firma, s.siparis_no, au.ad_soyad AS admin_ad,
          (SELECT count(*)::int FROM super_hareketleri h WHERE h.kontingent_id=k.id) AS kullanim
        FROM super_kontingent k LEFT JOIN users u ON u.id=k.user_id LEFT JOIN paket_siparisleri s ON s.id=k.siparis_id
        LEFT JOIN admin_users au ON au.id=k.admin_id
        ORDER BY (k.iptal_at IS NULL AND k.bitis > now()) DESC, k.bitis DESC LIMIT 200`);
      res.json(rows);
    } catch (e) { hataYanit(res, e, 'super/kontingent'); }
  });

  // ── Fix 9 (G5): Kontingent ohne Zahlung (Kulanz, Test, Ausgleich) ─────────────────────────────
  // Nur Gewerbekonten (hesap_tipi='kurumsal'), Begründung Pflicht (≥ 5 Zeichen), admin_log mit sebep.
  // Paket aus super_fiyatlar (tur='kurumsal') oder freie Menge (birim 1–200, gun 1–365, birim_gun 1–60).
  app.post('/admin/api/super/kontingent', adminAuth, async (req, res) => {
    try {
      const b = req.body || {};
      const sebep = String(b.sebep || '').trim().slice(0, 1000);
      if (sebep.length < 5) return res.status(400).json({ hata: 'Gerekçe zorunlu (en az 5 karakter)' });
      const mno = String(b.musteri_no || '').trim().slice(0, 40);
      const uid = zahl(b.user_id, 1, 2147483647);
      if (!mno && !uid) return res.status(400).json({ hata: 'Müşteri no gerekli' });
      const u = (await q(`SELECT id, musteri_no, hesap_tipi, durum, silindi_at, test_verisi, kb_gorunen_ad(users) AS ad
        FROM users WHERE ${mno ? 'musteri_no=$1' : 'id=$1'}`, [mno || uid])).rows[0];
      if (!u) return res.status(404).json({ hata: 'Müşteri bulunamadı' });
      if (u.hesap_tipi !== 'kurumsal') return res.status(400).json({ hata: 'Kontenjan yalnızca kurumsal hesaplara tanımlanabilir' });
      if (u.silindi_at || u.durum === 'silindi') return res.status(400).json({ hata: 'Hesap silinmiş' });
      let birim, gun, bg, fid = null, paket = null;
      if (b.super_fiyat_id != null && b.super_fiyat_id !== '') {
        const f = (await q(`SELECT * FROM super_fiyatlar WHERE id=$1 AND tur='kurumsal'`, [zahl(b.super_fiyat_id, 1, 2147483647)])).rows[0];
        if (!f) return res.status(400).json({ hata: 'Paket bulunamadı' });
        birim = Number(f.birim); gun = Number(f.gun); bg = Number(f.birim_gun || 7); fid = f.id; paket = f.ad;
      } else {
        birim = zahl(b.birim, 1, 200); gun = zahl(b.gun, 1, 365); bg = zahl(b.birim_gun ?? 7, 1, 60);
        if (![birim, gun, bg].every((x) => x != null && Number.isInteger(x))) return res.status(400).json({ hata: 'Birim 1–200, gün 1–365, birim günü 1–60 tam sayı olmalı' });
      }
      if (!(birim > 0)) return res.status(400).json({ hata: 'Paket birimi geçersiz' });
      const { rows: [k] } = await q(`INSERT INTO super_kontingent (user_id, siparis_id, super_fiyat_id, birim_toplam, birim_kalan, birim_gun, bitis,
          test_verisi, kaynak, admin_id, sebep)
        VALUES ($1, NULL, $2, $3, $3, $4, now() + make_interval(days => $5), $6, 'admin', $7, $8) RETURNING *`,
      [u.id, fid, birim, bg, gun, !!u.test_verisi, req.admin?.id || null, sebep]);
      await Y.adminLog(req, { olay: 'super.kontingent_tanimla', modul: 'paketler', aksiyon: 'duzenle', hedefTip: 'super_kontingent', hedefId: k.id,
        hedefOzet: `${u.musteri_no} · ${birim} birim / ${gun} gün${paket ? ' · ' + paket : ''} (ücretsiz)`,
        sonraki: { user_id: u.id, musteri_no: u.musteri_no, super_fiyat_id: fid, birim_toplam: birim, birim_gun: bg, gun, bitis: k.bitis }, sebep });
      res.status(201).json(k);
    } catch (e) { hataYanit(res, e, 'super/kontingent-tanimla'); }
  });

  // Admin-Kontingent zurücknehmen (nur kaynak='admin'; Bestellungen laufen über İade)
  app.post('/admin/api/super/kontingent/:id/iptal', adminAuth, async (req, res) => {
    try {
      const id = zahl(req.params.id, 1, 2147483647);
      if (!id || !Number.isInteger(id)) return res.status(400).json({ hata: 'Geçersiz kayıt' });
      const sebep = String((req.body || {}).sebep || '').trim().slice(0, 1000);
      if (sebep.length < 5) return res.status(400).json({ hata: 'Gerekçe zorunlu (en az 5 karakter)' });
      const o = (await q('SELECT * FROM super_kontingent WHERE id=$1', [id])).rows[0];
      if (!o) return res.status(404).json({ hata: 'Kayıt bulunamadı' });
      if (o.kaynak !== 'admin') return res.status(409).json({ hata: 'Siparişle alınan kontenjan buradan geri alınamaz (iade süreci kullanılır)' });
      if (o.iptal_at) return res.status(409).json({ hata: 'Kontenjan zaten geri alınmış' });
      const { rows: [k] } = await q(`UPDATE super_kontingent SET iptal_at=now(), iptal_sebebi=$2, iptal_admin_id=$3 WHERE id=$1 AND iptal_at IS NULL RETURNING *`,
        [id, sebep, req.admin?.id || null]);
      // Fix 11 (N11): Kurzbeschreibung auch beim Zurücknehmen (vorher hedef_ozet = null)
      const ku = (await q('SELECT musteri_no FROM users WHERE id=$1', [o.user_id])).rows[0];
      await Y.adminLog(req, { olay: 'super.kontingent_iptal', modul: 'paketler', aksiyon: 'duzenle', hedefTip: 'super_kontingent', hedefId: id,
        hedefOzet: `${ku?.musteri_no || 'müşteri ' + o.user_id} · ${o.birim_kalan}/${o.birim_toplam} birim geri alındı`,
        onceki: { birim_kalan: o.birim_kalan, bitis: o.bitis }, sonraki: { iptal_at: k && k.iptal_at }, sebep });
      res.json(k || o);
    } catch (e) { hataYanit(res, e, 'super/kontingent-iptal'); }
  });
};
