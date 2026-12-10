// ════════════════════════════════════════════════════════════════════════════
//  Express-Admin: Muhasebe › Paket Siparişleri, Ödemeler, iyzico Ödeme (Etappe 1, 07.12.2026).
//  Rechte-Modul „finans“ (admin/yetki.js). Nur lesend, außer dem iyzico-Verbindungstest,
//  der wie unter Entegrasyonlar nur dem Süper Admin erlaubt ist (POST …/entegrasyonlar/iyzico/test).
//  Schlüssel verlassen den Server nur maskiert.
// ════════════════════════════════════════════════════════════════════════════
const entegrasyon = require('../api/src/lib/entegrasyon');
const iyzico = require('../api/src/lib/iyzico');
const PS = require('../api/src/lib/paketSiparis');

const DURUMLAR = ['beklemede', 'odendi', 'basarisiz', 'iptal', 'iade'];

module.exports = function finansRouten(app, { db, adminAuth, Y, hataYanit }) {
  // Liste mit Filtern
  app.get('/admin/api/siparisler', adminAuth, async (req, res) => {
    try {
      await PS.suresiDolanlar(db).catch(() => {});
      const w = []; const p = [];
      const add = (sql, v) => { p.push(v); w.push(sql.replace('?', '$' + p.length)); };
      if (DURUMLAR.includes(req.query.durum)) add('s.durum = ?', req.query.durum);
      if (['bireysel', 'kurumsal'].includes(req.query.tur)) add('s.tur = ?', req.query.tur);
      if (['paket', 'kredi', 'super', 'super_kurumsal'].includes(req.query.kalem)) add('s.kalem_tipi = ?', req.query.kalem);
      if (req.query.test === '0') w.push('NOT s.test_verisi');
      if (/^\d{4}-\d{2}-\d{2}$/.test(req.query.bas || '')) add('s.created_at >= ?::date', req.query.bas);
      if (/^\d{4}-\d{2}-\d{2}$/.test(req.query.bit || '')) add("s.created_at < (?::date + interval '1 day')", req.query.bit);
      const ara = String(req.query.q || '').trim().slice(0, 100);
      if (ara) { p.push('%' + ara + '%'); const n = '$' + p.length;
        w.push(`(s.siparis_no ILIKE ${n} OR s.musteri_no ILIKE ${n} OR s.fatura_unvan ILIKE ${n} OR s.fatura_ad_soyad ILIKE ${n} OR s.fatura_eposta ILIKE ${n} OR s.iyzico_payment_id ILIKE ${n})`); }
      const where = w.length ? 'WHERE ' + w.join(' AND ') : '';
      const sayfa = Math.max(1, Number(req.query.sayfa) || 1); const lim = 50;
      const { rows } = await db.query(`SELECT s.id, s.siparis_no, s.musteri_no, s.user_id, s.tur, s.kalem_tipi, s.urun_adi, s.toplam, s.kdv_tutari, s.durum, s.durum_sebebi,
          s.saglayici_mod, s.fatura_durum, s.fatura_no, s.fatura_unvan, s.fatura_ad_soyad, s.kupon_kodu, s.created_at, s.odendi_at, s.test_verisi
        FROM paket_siparisleri s ${where} ORDER BY s.id DESC LIMIT ${lim} OFFSET ${(sayfa - 1) * lim}`, p);
      const { rows: [o] } = await db.query(`SELECT count(*)::int toplam_adet,
          count(*) FILTER (WHERE durum='odendi')::int odendi, count(*) FILTER (WHERE durum='beklemede')::int beklemede,
          count(*) FILTER (WHERE durum='basarisiz')::int basarisiz, COALESCE(sum(toplam) FILTER (WHERE durum='odendi'),0)::float ciro,
          count(*) FILTER (WHERE saglayici='kampanya')::int kampanya
        FROM paket_siparisleri s ${where}`, p);
      res.json({ satirlar: rows, ozet: o, sayfa, sayfa_boyu: lim });
    } catch (e) { hataYanit(res, e, 'siparisler'); }
  });

  // Detail mit Einwilligungen und Ereignissen
  app.get('/admin/api/siparisler/:no', adminAuth, async (req, res) => {
    try {
      const { rows: [s] } = await db.query('SELECT * FROM paket_siparisleri WHERE siparis_no=$1', [String(req.params.no)]);
      if (!s) return res.status(404).json({ hata: 'Sipariş bulunamadı' });
      delete s.iyzico_token;   // Token des Zahlungsformulars braucht der Admin nicht
      const [onaylar, olaylar, kalemler] = await Promise.all([
        db.query('SELECT belge, belge_surum, belge_hash, kabul_at, ip FROM siparis_onaylari WHERE siparis_id=$1 ORDER BY belge', [s.id]),
        db.query('SELECT olay, detay, created_at FROM siparis_olaylari WHERE siparis_id=$1 ORDER BY id', [s.id]),
        // Sitzung 24: Positionen der Süper-Sammelkasse (netto/KDV/tutar in Kuruş)
        db.query('SELECT sira, ilan_id, kod, ad, aciklama, gun, netto_kurus, kdv_kurus, tutar_kurus, uygulandi_at, yeni_bitis FROM siparis_kalemleri WHERE siparis_id=$1 ORDER BY sira', [s.id]),
      ]);
      await Y.adminLog(req, { olay: 'siparis.goruntule', hedefTip: 'siparis', hedefId: s.siparis_no });
      res.json({ siparis: s, onaylar: onaylar.rows, olaylar: olaylar.rows, kalemler: kalemler.rows });
    } catch (e) { hataYanit(res, e, 'siparis'); }
  });

  // Ödemeler: eingegangene Zahlungen aus paket_siparisleri (die Alt-Tabelle odemeler war Param-Code und leer)
  app.get('/admin/api/odemeler', adminAuth, async (req, res) => {
    try {
      const ay = /^\d{4}-\d{2}$/.test(req.query.ay || '') ? req.query.ay : null;
      // Fix 13: Bestellungen der Startaktion (saglayici 'kampanya', 0 TL) sind keine Zahlungen
      const p = []; let w = "WHERE s.durum IN ('odendi','iade') AND s.saglayici <> 'kampanya'";
      if (ay) { p.push(ay + '-01'); w += ` AND s.odendi_at >= $1::date AND s.odendi_at < ($1::date + interval '1 month')`; }
      const { rows } = await db.query(`SELECT s.siparis_no, s.musteri_no, s.tur, s.urun_adi, s.ara_toplam, s.kdv_tutari, s.toplam, s.odenen_tutar, s.durum,
          s.saglayici, s.saglayici_mod, s.iyzico_payment_id, s.odendi_at, s.fatura_durum, s.fatura_no, s.test_verisi,
          COALESCE(NULLIF(s.fatura_unvan,''), s.fatura_ad_soyad) AS musteri
        FROM paket_siparisleri s ${w} ORDER BY s.odendi_at DESC NULLS LAST LIMIT 200`, p);
      const { rows: [o] } = await db.query(`SELECT count(*)::int adet, COALESCE(sum(toplam),0)::float brutto, COALESCE(sum(ara_toplam),0)::float netto,
          COALESCE(sum(kdv_tutari),0)::float kdv, count(*) FILTER (WHERE fatura_durum='bekliyor')::int faturasiz
        FROM paket_siparisleri s ${w} AND s.durum='odendi'`, p);
      res.json({ satirlar: rows, ozet: o });
    } catch (e) { hataYanit(res, e, 'odemeler'); }
  });

  // iyzico-Status für die Anzeige (Schlüssel nur maskiert)
  app.get('/admin/api/iyzico-durum', adminAuth, async (req, res) => {
    try {
      const liste = await entegrasyon.listeMaskeli();
      const z = liste.find((x) => x.key === 'iyzico') || {};
      const cfg = await iyzico.ayar().catch(() => null);
      const { rows: [say] } = await db.query(`SELECT count(*) FILTER (WHERE created_at > now() - interval '24 hours')::int son24,
          count(*) FILTER (WHERE durum='odendi' AND saglayici <> 'kampanya' AND odendi_at > now() - interval '24 hours')::int odendi24,
          count(*) FILTER (WHERE durum='beklemede')::int acik, max(odendi_at) AS son_odeme FROM paket_siparisleri`);
      res.json({
        mod: z.mod, readiness: z.readiness, aktif_kullanim: !!cfg, sandbox: cfg ? cfg.sandbox : null, basis: cfg ? cfg.basis : null,
        ortam: entegrasyon.ORTAM, alanlar: (z.alanlar || []).map((a) => ({ key: a.key, label: a.label, deger: a.deger, kaynak: a.kaynak, dolu: a.dolu, secret: a.secret })),
        son_test_at: z.son_test_at, son_test_sonuc: z.son_test_sonuc, son_test_mesaj: z.son_test_mesaj, guncellendi_at: z.guncellendi_at,
        callback_url: iyzico.CALLBACK_URL, cikis_ip: iyzico.CIKIS_IP, sayilar: say,
        test_yetkisi: req.admin?.rolKod === 'super_admin',
      });
    } catch (e) { hataYanit(res, e, 'iyzico-durum'); }
  });
};
