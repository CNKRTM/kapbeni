// ════════════════════════════════════════════════════════════════════════════
//  Express-Admin: Muhasebe › Kuponlar (08.12.2026, Kupon-System). Tabelle paket_kuponlari, Logik api/src/lib/kupon.js.
//  Rechte-Modul „paketler“ (admin/yetki.js, Pfad /paket-kuponlari). Kein Löschen: Kupons werden nur
//  deaktiviert (Belege an Bestellungen bleiben nachvollziehbar). Testkupons tragen test_verisi (Liste „TEST“).
//
//  GET  /admin/api/paket-kuponlari            Liste + Kennzahlen + Auswertung je Kupon (nur bezahlte, nicht erstattete)
//  GET  /admin/api/paket-kuponlari/urunler    Auswahl für die Produktbindung (Süper-Stufen, Kurumsal, Pakete)
//  POST /admin/api/paket-kuponlari            anlegen
//  PUT  /admin/api/paket-kuponlari/:id        ändern
//  PUT  /admin/api/paket-kuponlari/:id/toggle aktiv an/aus
// ════════════════════════════════════════════════════════════════════════════
const KAPSAMLAR = ['super', 'super_kurumsal', 'paket'];

module.exports = function kuponRouten(app, { db, adminAuth, Y, hataYanit }) {
  const sayi = (v) => (v === '' || v == null ? null : Number(v));
  const tarih = (v) => {
    if (v === '' || v == null) return null;
    // datetime-local ohne Zone = Istanbul-Zeit (UTC+3, keine Sommerzeit)
    const s = String(v); const d = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : (s.length <= 10 ? s + 'T00:00' : s) + '+03:00');
    return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
  };

  /** Eingaben prüfen und normalisieren → { ok, hata, veri } */
  async function pruefe(b, alt = null) {
    const v = {};
    if (!alt || b.kod !== undefined) {
      v.kod = String(b.kod || '').trim().toUpperCase().replace(/\s+/g, '');
      if (!/^[A-Z0-9_-]{3,40}$/.test(v.kod)) return { hata: 'Kupon kodu 3–40 karakter olmalı (harf, rakam, - ve _).' };
    }
    v.indirim_tipi = b.indirim_tipi ?? alt?.indirim_tipi ?? 'yuzde';
    if (!['yuzde', 'sabit'].includes(v.indirim_tipi)) return { hata: 'İndirim türü geçersiz.' };
    v.indirim_degeri = sayi(b.indirim_degeri ?? alt?.indirim_degeri);
    if (!(v.indirim_degeri > 0)) return { hata: 'İndirim değeri 0’dan büyük olmalı.' };
    if (v.indirim_tipi === 'yuzde' && v.indirim_degeri > 100) return { hata: 'Yüzde indirim en fazla 100 olabilir.' };
    v.indirim_degeri = Math.round(v.indirim_degeri * 100) / 100;
    for (const [k, n] of [['max_indirim', 'Azami indirim'], ['min_tutar', 'Asgari tutar']]) {
      v[k] = sayi(b[k] !== undefined ? b[k] : alt ? alt[k] : null);   // pg liefert numeric als Text
      if (v[k] != null && (!Number.isFinite(v[k]) || v[k] < 0 || (k === 'max_indirim' && v[k] === 0))) return { hata: `${n} geçersiz.` };
    }
    for (const [k, n] of [['kullanim_limiti', 'Toplam kullanım limiti'], ['kisi_basi_limit', 'Kişi başı limit']]) {
      v[k] = sayi(b[k] !== undefined ? b[k] : alt ? alt[k] : null);   // pg liefert numeric als Text
      if (v[k] != null && !(Number.isInteger(v[k]) && v[k] > 0)) return { hata: `${n} pozitif bir tam sayı olmalı.` };
    }
    for (const k of ['baslangic', 'gecerlilik_bitis']) {
      if (b[k] !== undefined) { v[k] = tarih(b[k]); if (v[k] === undefined) return { hata: 'Tarih geçersiz.' }; }
      else v[k] = alt ? alt[k] : null;
    }
    if (v.baslangic && v.gecerlilik_bitis && new Date(v.baslangic) >= new Date(v.gecerlilik_bitis)) return { hata: 'Bitiş, başlangıçtan sonra olmalı.' };
    v.kapsam = Array.isArray(b.kapsam) ? b.kapsam.filter((x) => KAPSAMLAR.includes(x)) : alt?.kapsam || KAPSAMLAR;
    if (!v.kapsam.length) return { hata: 'En az bir kapsam seçin.' };
    v.urun_kodlari = Array.isArray(b.urun_kodlari) ? [...new Set(b.urun_kodlari.map((x) => String(x).slice(0, 40)).filter(Boolean))].slice(0, 50) : alt?.urun_kodlari || [];
    if (v.urun_kodlari.length) {
      const gecerli = new Set((await urunler()).map((u) => u.kod));
      const yanlis = v.urun_kodlari.filter((x) => !gecerli.has(x));
      if (yanlis.length) return { hata: 'Bilinmeyen ürün: ' + yanlis.join(', ') };
    }
    v.aciklama = b.aciklama !== undefined ? (String(b.aciklama || '').trim().slice(0, 200) || null) : alt?.aciklama ?? null;
    v.test_verisi = b.test_verisi !== undefined ? !!b.test_verisi : !!alt?.test_verisi;
    v.aktif = b.aktif !== undefined ? b.aktif !== false : alt ? alt.aktif : true;
    return { veri: v };
  }

  async function urunler() {
    const { rows: sf } = await db.query(`SELECT kod, ad, tur, gun FROM super_fiyatlar ORDER BY tur, sira, id`);
    const { rows: pk } = await db.query(`SELECT id, isim, fiyat FROM paketler WHERE fiyat > 0 ORDER BY hesap_tipi, fiyat`);
    return [
      ...sf.map((f) => ({ kod: f.kod, ad: f.tur === 'kurumsal' ? `Kurumsal Süper · ${f.ad}` : `Süper İlan ${f.gun} gün`, kapsam: f.tur === 'kurumsal' ? 'super_kurumsal' : 'super' })),
      ...pk.map((p) => ({ kod: `paket_${p.id}`, ad: `Paket · ${p.isim}`, kapsam: 'paket' })),
    ];
  }

  app.get('/admin/api/paket-kuponlari/urunler', adminAuth, async (req, res) => {
    try { res.json(await urunler()); } catch (e) { hataYanit(res, e, 'kupon-urunler'); }
  });

  app.get('/admin/api/paket-kuponlari', adminAuth, async (req, res) => {
    try {
      // Auswertung nur über bezahlte, nicht erstattete Bestellungen (Lehre Cankartim: dort ohne Statusfilter)
      const { rows } = await db.query(`SELECT k.*,
          COALESCE(u.kullanildi,0)::int AS kullanildi, COALESCE(u.rezerve,0)::int AS rezerve, COALESCE(u.iade,0)::int AS iade,
          COALESCE(s.siparis,0)::int AS siparis, COALESCE(s.musteri,0)::int AS musteri,
          COALESCE(s.ciro,0)::float AS ciro, COALESCE(s.indirim_netto,0)::float AS indirim_netto_toplam
        FROM paket_kuponlari k
        LEFT JOIN (SELECT kupon_id, count(*) FILTER (WHERE durum='kullanildi') kullanildi,
                          count(*) FILTER (WHERE durum='rezerve' AND son_tarih > now()) rezerve,
                          count(*) FILTER (WHERE durum='iade') iade
                     FROM kupon_kullanimlari GROUP BY kupon_id) u ON u.kupon_id=k.id
        LEFT JOIN (SELECT kupon_id, count(*) siparis, count(DISTINCT user_id) musteri, sum(toplam) ciro, sum(indirim_netto) indirim_netto
                     FROM paket_siparisleri WHERE durum='odendi' AND kupon_id IS NOT NULL GROUP BY kupon_id) s ON s.kupon_id=k.id
        ORDER BY k.aktif DESC, k.id DESC`);
      const simdi = Date.now();
      const ozet = {
        toplam: rows.length,
        aktif: rows.filter((k) => k.aktif && !(k.gecerlilik_bitis && new Date(k.gecerlilik_bitis).getTime() <= simdi)).length,
        suresi_dolmus: rows.filter((k) => k.gecerlilik_bitis && new Date(k.gecerlilik_bitis).getTime() <= simdi).length,
        kullanim: rows.reduce((a, k) => a + k.kullanildi, 0),
        indirim_netto: Math.round(rows.reduce((a, k) => a + k.indirim_netto_toplam, 0) * 100) / 100,
      };
      res.json({ kuponlar: rows, ozet });
    } catch (e) { hataYanit(res, e, 'kupon-liste'); }
  });

  app.post('/admin/api/paket-kuponlari', adminAuth, async (req, res) => {
    try {
      const p = await pruefe(req.body || {});
      if (p.hata) return res.status(400).json({ hata: p.hata });
      const v = p.veri;
      const { rows: [k] } = await db.query(`INSERT INTO paket_kuponlari (kod, indirim_tipi, indirim_degeri, max_indirim, min_tutar, kullanim_limiti,
          kisi_basi_limit, baslangic, gecerlilik_bitis, kapsam, urun_kodlari, aciklama, test_verisi, aktif, olusturan_admin_id)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING *`,
      [v.kod, v.indirim_tipi, v.indirim_degeri, v.max_indirim, v.min_tutar, v.kullanim_limiti, v.kisi_basi_limit, v.baslangic, v.gecerlilik_bitis,
        v.kapsam, v.urun_kodlari, v.aciklama, v.test_verisi, v.aktif, req.admin?.id || null]);
      await Y.adminLog(req, { olay: 'kupon.ekle', hedefTip: 'kupon', hedefId: String(k.id), hedefOzet: k.kod, sonraki: v });
      res.json({ ok: true, kupon: k });
    } catch (e) {
      if (e.code === '23505') return res.status(400).json({ hata: 'Bu kod zaten kullanılıyor.' });
      if (e.code === '23514') return res.status(400).json({ hata: 'Değerler geçersiz (yüzde 0–100, limitler pozitif, bitiş başlangıçtan sonra).' });
      hataYanit(res, e, 'kupon-ekle');
    }
  });

  app.put('/admin/api/paket-kuponlari/:id', adminAuth, async (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id)) return res.status(400).json({ hata: 'Geçersiz id' });
      const { rows: [alt] } = await db.query('SELECT * FROM paket_kuponlari WHERE id=$1', [id]);
      if (!alt) return res.status(404).json({ hata: 'Kupon bulunamadı' });
      const b = { ...(req.body || {}) };
      // Code bleibt nach der ersten Nutzung fest (Belege verweisen darauf)
      const kullanildi = (await db.query(`SELECT count(*)::int n FROM kupon_kullanimlari WHERE kupon_id=$1`, [id])).rows[0].n;
      if (kullanildi && b.kod !== undefined && String(b.kod).trim().toUpperCase() !== alt.kod) return res.status(409).json({ hata: 'Kullanılmış kuponun kodu değiştirilemez.' });
      const p = await pruefe(b, alt);
      if (p.hata) return res.status(400).json({ hata: p.hata });
      const v = p.veri;
      await db.query(`UPDATE paket_kuponlari SET kod=COALESCE($2,kod), indirim_tipi=$3, indirim_degeri=$4, max_indirim=$5, min_tutar=$6, kullanim_limiti=$7,
          kisi_basi_limit=$8, baslangic=$9, gecerlilik_bitis=$10, kapsam=$11, urun_kodlari=$12, aciklama=$13, test_verisi=$14, aktif=$15, updated_at=now() WHERE id=$1`,
      [id, v.kod || null, v.indirim_tipi, v.indirim_degeri, v.max_indirim, v.min_tutar, v.kullanim_limiti, v.kisi_basi_limit, v.baslangic, v.gecerlilik_bitis,
        v.kapsam, v.urun_kodlari, v.aciklama, v.test_verisi, v.aktif]);
      await Y.adminLog(req, { olay: 'kupon.guncelle', hedefTip: 'kupon', hedefId: String(id), hedefOzet: alt.kod, onceki: alt, sonraki: v });
      res.json({ ok: true });
    } catch (e) {
      if (e.code === '23505') return res.status(400).json({ hata: 'Bu kod zaten kullanılıyor.' });
      if (e.code === '23514') return res.status(400).json({ hata: 'Değerler geçersiz.' });
      hataYanit(res, e, 'kupon-guncelle');
    }
  });

  app.put('/admin/api/paket-kuponlari/:id/toggle', adminAuth, async (req, res) => {
    try {
      const { rows: [k] } = await db.query('UPDATE paket_kuponlari SET aktif = NOT aktif, updated_at=now() WHERE id=$1 RETURNING id, kod, aktif', [Number(req.params.id) || 0]);
      if (!k) return res.status(404).json({ hata: 'Kupon bulunamadı' });
      await Y.adminLog(req, { olay: 'kupon.durum', hedefTip: 'kupon', hedefId: String(k.id), hedefOzet: k.kod, sonraki: { aktif: k.aktif } });
      res.json({ ok: true, aktif: k.aktif });
    } catch (e) { hataYanit(res, e, 'kupon-toggle'); }
  });
};
