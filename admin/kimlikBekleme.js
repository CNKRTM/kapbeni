// ════════════════════════════════════════════════════════════════════════════
//  Admin „Kimliğini doğrulamamış satıcılar“ (Paket A, Sammelliste 4, P15 – 06.12.2026).
//
//  Verkäufer, deren İlanlar auf die Kimlik-Prüfung warten (ilan_durum='kimlik_bekliyor').
//  Aktionen: Löschdatum verlängern, wartende İlanlar sofort löschen (nie das Konto).
//  Dazu ein Test-Schalter für den E2E-Test: NUR Konten mit test_verisi=true können als
//  „Kimlik doğrulandı“ markiert (und zurückgesetzt) werden. Echte Konten nie.
//  Logik in api/src/lib/kimlikBekleme.js, Protokoll kimlik_bekleme_log.
//  Rechte: admin/yetki.js ROUTEN → /kimlik… = Modul 'kimlik'. T.C. wird hier nicht gezeigt.
// ════════════════════════════════════════════════════════════════════════════
const kb = require('../api/src/lib/kimlikBekleme');

module.exports = function kimlikBekleme(app, { db, adminAuth, Y, hataYanit }) {
  const q = (sql, p) => db.query(sql, p);

  // Liste + letzte Protokolleinträge
  app.get('/admin/api/kimlik/bekleyenler', adminAuth, async (req, res) => {
    try {
      const { rows } = await q(`SELECT b.user_id, u.musteri_no, u.ad, u.soyad, u.firma_adi, u.hesap_tipi, u.email,
          COALESCE(u.test_verisi,false) test_verisi, u.tc_dogrulama_durumu,
          b.baslangic, b.hatirlatma1_at, b.hatirlatma3_at, b.silme_tarihi, b.uzatma_sayisi,
          (SELECT count(*)::int FROM ilanlar i WHERE i.user_id=b.user_id AND i.ilan_durum='kimlik_bekliyor') adet,
          (SELECT string_agg(i.baslik, ' · ' ORDER BY i.created_at) FROM (SELECT baslik, created_at FROM ilanlar
             WHERE user_id=b.user_id AND ilan_durum='kimlik_bekliyor' ORDER BY created_at LIMIT 3) i) basliklar
        FROM kimlik_bekleme b JOIN users u ON u.id=b.user_id ORDER BY b.silme_tarihi ASC LIMIT 500`);
      const log = (await q(`SELECT l.id, l.islem, l.detay, l.created_at, l.admin_id, u.musteri_no
          FROM kimlik_bekleme_log l LEFT JOIN users u ON u.id=l.user_id ORDER BY l.created_at DESC LIMIT 100`)).rows;
      const ozet = {
        satici: rows.length,
        ilan: rows.reduce((t, r) => t + r.adet, 0),
        bugun_silinecek: rows.filter((r) => new Date(r.silme_tarihi) <= new Date(Date.now() + 864e5)).length,
        test: rows.filter((r) => r.test_verisi).length,
      };
      res.json({ ozet, saticilar: rows, log, silme_gun: kb.SILME_GUN });
    } catch (e) { hataYanit(res, e, 'kimlik-bekleyen'); }
  });

  // Löschdatum verlängern (1–60 Tage)
  app.post('/admin/api/kimlik/bekleyenler/:userId/uzat', adminAuth, async (req, res) => {
    try {
      const uid = parseInt(req.params.userId, 10);
      // E2E-1 F27: ungültige Tageszahl nicht still begrenzen, sondern ablehnen (1–60, ganze Zahl; leer = 7)
      const roh = req.body?.gun;
      if (roh !== undefined && roh !== null && roh !== '') {
        const g = Number(roh);
        if (!Number.isInteger(g) || g < 1 || g > 60) return res.status(400).json({ hata: 'Gün sayısı 1 ile 60 arasında olmalı', alan: 'gun' });
      }
      const r = await kb.uzat(uid, roh, req.admin.id);
      if (!r) return res.status(404).json({ hata: 'Bekleyen kayıt bulunamadı' });
      await Y.adminLog(req, { olay: 'kimlik_bekleme.uzat', hedefTip: 'user', hedefId: String(uid), sonraki: { silme_tarihi: r.silme_tarihi } });
      res.json({ ok: true, silme_tarihi: r.silme_tarihi });
    } catch (e) { hataYanit(res, e, 'kimlik-bekleyen'); }
  });

  // Wartende İlanlar sofort löschen (Konto bleibt)
  app.post('/admin/api/kimlik/bekleyenler/:userId/sil', adminAuth, async (req, res) => {
    try {
      const uid = parseInt(req.params.userId, 10);
      const n = await kb.ilanlariSil(uid, { kaynak: 'admin', adminId: req.admin.id });
      await Y.adminLog(req, { olay: 'kimlik_bekleme.sil', hedefTip: 'user', hedefId: String(uid), sonraki: { silinen_ilan: n } });
      res.json({ ok: true, silinen: n });
    } catch (e) { hataYanit(res, e, 'kimlik-bekleyen'); }
  });

  // Testschalter für den E2E-Test: nur test_verisi-Konten. geri=true setzt auf 'yok' zurück.
  app.post('/admin/api/kimlik/test-dogrula', adminAuth, async (req, res) => {
    try {
      const email = String(req.body?.email || '').trim().toLowerCase();
      const geri = req.body?.geri === true;
      if (!email) return res.status(400).json({ hata: 'E-posta girin' });
      const { rows: [u] } = await q('SELECT id, musteri_no, COALESCE(test_verisi,false) test_verisi FROM users WHERE lower(email)=$1', [email]);
      if (!u) return res.status(404).json({ hata: 'Hesap bulunamadı' });
      if (!u.test_verisi) return res.status(403).json({ hata: 'Sadece test hesapları (test verisi) işaretlenebilir' });
      if (geri) {
        await q(`UPDATE users SET tc_dogrulama_durumu='yok', tc_dogrulandi=false, tc_dogrulama_yontemi=NULL, tc_dogrulama_zamani=NULL
                  WHERE id=$1 AND test_verisi=true AND tc_dogrulama_yontemi='test'`, [u.id]);
      } else {
        await q(`UPDATE users SET tc_dogrulama_durumu='dogrulandi', tc_dogrulandi=true, tc_dogrulama_yontemi='test', tc_dogrulama_zamani=NOW()
                  WHERE id=$1 AND test_verisi=true`, [u.id]);
      }
      await kb.log(u.id, geri ? 'test_geri_alindi' : 'test_dogrulandi', { musteri_no: u.musteri_no }, req.admin.id);
      const yayin = geri ? 0 : await kb.yayinla(u.id, { kaynak: 'admin_test', adminId: req.admin.id });
      await Y.adminLog(req, { olay: geri ? 'kimlik.test_geri_al' : 'kimlik.test_dogrula', hedefTip: 'user', hedefId: String(u.id), hedefOzet: u.musteri_no });
      res.json({ ok: true, musteri_no: u.musteri_no, durum: geri ? 'yok' : 'dogrulandi', yayinlanan: yayin });
    } catch (e) { hataYanit(res, e, 'kimlik-test'); }
  });
};
