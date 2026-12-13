// ════════════════════════════════════════════════════════════════════════════
//  Express-Admin: Muhasebe Etappe 2 (08.12.2026) — Finans Özeti, Faturalar, İadeler, KolayBi, PDF Motoru.
//  Rechte (admin/yetki.js ROUTEN): /finans, /faturalar, /iadeler, /kolaybi-durum → Modul „finans“
//  (GET = oku, sonst duzenle); /pdf-motoru → „ayarlar“. İade zusätzlich ausdrücklich finans+duzenle.
//  Nicht portiert (zwei Wahrheiten für dieselben Firmenbelege): Muhasebe-Studio, Gelen/Giden Kutusu –
//  freie Rechnungen und eingehende e-Rechnungen bleiben in Cankartim/KolayBi.
//  Alle Zahlen kommen aus paket_siparisleri / siparis_iadeleri; KolayBi-Schlüssel nur maskiert.
// ════════════════════════════════════════════════════════════════════════════
const fs = require('fs');
const entegrasyon = require('../api/src/lib/entegrasyon');
const kolaybi = require('../api/src/lib/kolaybi');
const fatura = require('../api/src/lib/fatura');
const iade = require('../api/src/lib/iade');
const cayma = require('../api/src/lib/caymaHakki');   // Fix 24: İade talepleri
const pdf = require('../api/src/lib/pdfMotoru');
const belge = require('../api/src/lib/belgeHtml');

const ayGecerli = (a) => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(a || ''));

module.exports = function muhasebeRouten(app, { db, adminAuth, Y, hataYanit }) {
  const siparis = async (no) => (await db.query('SELECT * FROM paket_siparisleri WHERE siparis_no=$1', [String(no)])).rows[0];
  const pdfGonder = (res, buf, ad) => { res.setHeader('Content-Type', 'application/pdf'); res.setHeader('Content-Disposition', `inline; filename="${ad}"`); res.setHeader('Cache-Control', 'no-store'); res.end(buf); };
  const testFiltre = (q) => (q.test === '0' ? ' AND NOT s.test_verisi' : '');

  // ── 📈 Finans Özeti ─────────────────────────────────────────────────────
  app.get('/admin/api/finans/ozet', adminAuth, async (req, res) => {
    try {
      const tf = testFiltre(req.query);
      const { rows: aylar } = await db.query(`SELECT to_char(s.odendi_at AT TIME ZONE 'Europe/Istanbul','YYYY-MM') ay,
          count(*)::int adet, COALESCE(sum(s.ara_toplam),0)::float netto, COALESCE(sum(s.kdv_tutari),0)::float kdv, COALESCE(sum(s.toplam),0)::float brutto,
          count(*) FILTER (WHERE s.durum='iade')::int iade_adet, COALESCE(sum(s.toplam) FILTER (WHERE s.durum='iade'),0)::float iade_tutar,
          count(*) FILTER (WHERE s.durum='odendi' AND s.fatura_durum IN ('bekliyor','hata'))::int belgesiz,
          count(*) FILTER (WHERE s.fatura_durum IN ('olusturuldu','gonderildi'))::int faturali,
          count(*) FILTER (WHERE s.test_verisi)::int test_adet
        FROM paket_siparisleri s WHERE s.durum IN ('odendi','iade') AND s.odendi_at IS NOT NULL AND s.saglayici <> 'kampanya'${tf}
        GROUP BY 1 ORDER BY 1 DESC LIMIT 24`);
      const { rows: [g] } = await db.query(`SELECT count(*) FILTER (WHERE s.durum='odendi' AND s.fatura_durum IN ('bekliyor','hata'))::int belgesiz,
          count(*) FILTER (WHERE s.fatura_durum='hata')::int fatura_hata, count(*) FILTER (WHERE s.durum='beklemede')::int acik_odeme,
          count(*) FILTER (WHERE s.durum='odendi' AND (s.odendi_at AT TIME ZONE 'Europe/Istanbul')::date = (now() AT TIME ZONE 'Europe/Istanbul')::date)::int bugun_adet,
          COALESCE(sum(s.toplam) FILTER (WHERE s.durum='odendi' AND (s.odendi_at AT TIME ZONE 'Europe/Istanbul')::date = (now() AT TIME ZONE 'Europe/Istanbul')::date),0)::float bugun_brutto,
          count(*) FILTER (WHERE s.test_verisi AND s.durum IN ('odendi','iade'))::int test_adet
        FROM paket_siparisleri s WHERE s.saglayici <> 'kampanya'${tf}`);   // Fix 13: Startaktion (0 TL, ohne Zahlung) zählt nicht
      const { rows: [ia] } = await db.query(`SELECT count(*) FILTER (WHERE i.durum IN ('isleniyor','hata','bekliyor'))::int acik, count(*) FILTER (WHERE i.durum='manuel')::int manuel
        FROM siparis_iadeleri i JOIN paket_siparisleri s ON s.id=i.siparis_id WHERE true${tf}`);
      const k = await kolaybi.ayar();
      res.json({ aylar, genel: g, iade: ia, kolaybi: { durum: k.durum, mod: k.mod } });
    } catch (e) { hataYanit(res, e, 'finans/ozet'); }
  });

  async function aySatirlari(ay, q) {
    const { rows } = await db.query(`SELECT s.siparis_no, s.urun_adi, s.ara_toplam, s.kdv_tutari, s.toplam, s.durum, s.odendi_at, s.fatura_durum, s.fatura_no, s.test_verisi,
        COALESCE(NULLIF(s.fatura_unvan,''), s.fatura_ad_soyad) AS musteri
      FROM paket_siparisleri s WHERE s.durum IN ('odendi','iade') AND s.saglayici <> 'kampanya' AND to_char(s.odendi_at AT TIME ZONE 'Europe/Istanbul','YYYY-MM')=$1${testFiltre(q)} ORDER BY s.odendi_at`, [ay]);
    const t = (f) => Math.round(rows.reduce((x, r) => x + Number(r[f] || 0), 0) * 100) / 100;
    const iadeler = rows.filter((r) => r.durum === 'iade');
    return { ay, satirlar: rows, test: rows.some((r) => r.test_verisi), ozet: { adet: rows.length, netto: t('ara_toplam'), kdv: t('kdv_tutari'), brutto: t('toplam'),
      iade_adet: iadeler.length, iade_tutar: Math.round(iadeler.reduce((x, r) => x + Number(r.toplam), 0) * 100) / 100,
      belgesiz: rows.filter((r) => r.durum === 'odendi' && ['bekliyor', 'hata'].includes(r.fatura_durum)).length,
      faturali: rows.filter((r) => ['olusturuldu', 'gonderildi'].includes(r.fatura_durum)).length } };
  }
  app.get('/admin/api/finans/rapor/:ay', adminAuth, async (req, res) => {
    try { if (!ayGecerli(req.params.ay)) return res.status(400).json({ hata: 'Ay biçimi YYYY-AA' }); res.json(await aySatirlari(req.params.ay, req.query)); }
    catch (e) { hataYanit(res, e, 'finans/rapor'); }
  });
  app.get('/admin/api/finans/rapor/:ay/pdf', adminAuth, async (req, res) => {
    try {
      if (!ayGecerli(req.params.ay)) return res.status(400).json({ hata: 'Ay biçimi YYYY-AA' });
      const buf = await pdf.htmlPdf(belge.finansRaporHtml(await aySatirlari(req.params.ay, req.query)));
      await Y.adminLog(req, { olay: 'finans.rapor_pdf', hedefTip: 'ay', hedefId: req.params.ay });
      pdfGonder(res, buf, `kapbeni-finans-${req.params.ay}.pdf`);
    } catch (e) { if (e.status) return res.status(e.status).json({ hata: e.message }); hataYanit(res, e, 'finans/rapor/pdf'); }
  });

  // ── 📄 Faturalar ────────────────────────────────────────────────────────
  app.get('/admin/api/faturalar', adminAuth, async (req, res) => {
    try {
      const w = ["s.durum IN ('odendi','iade')", "s.saglayici <> 'kampanya'"]; const p = [];   // Fix 13: keine 0-TL-Aktion (keine Rechnung)
      const add = (sql, v) => { p.push(v); w.push(sql.replace('?', '$' + p.length)); };
      if (req.query.belgesiz === '1') w.push("s.durum='odendi' AND s.fatura_durum IN ('bekliyor','hata')");
      if (['bekliyor', 'olusturuldu', 'gonderildi', 'hata', 'iptal'].includes(req.query.durum)) add('s.fatura_durum = ?', req.query.durum);
      if (['e_fatura', 'e_arsiv'].includes(req.query.tip)) add('s.fatura_tipi = ?', req.query.tip);
      if (['bireysel', 'kurumsal'].includes(req.query.tur)) add('s.tur = ?', req.query.tur);
      if (ayGecerli(req.query.ay)) add("to_char(s.odendi_at AT TIME ZONE 'Europe/Istanbul','YYYY-MM') = ?", req.query.ay);
      if (req.query.test === '0') w.push('NOT s.test_verisi');
      const ara = String(req.query.q || '').trim().slice(0, 100);
      if (ara) { p.push('%' + ara + '%'); const n = '$' + p.length; w.push(`(s.siparis_no ILIKE ${n} OR s.fatura_no ILIKE ${n} OR s.fatura_unvan ILIKE ${n} OR s.fatura_ad_soyad ILIKE ${n} OR s.fatura_vkn ILIKE ${n})`); }
      const { rows } = await db.query(`SELECT s.siparis_no, s.musteri_no, s.tur, s.urun_adi, s.toplam, s.kdv_tutari, s.durum, s.odendi_at, s.saglayici_mod, s.test_verisi,
          s.fatura_durum, s.fatura_tipi, s.fatura_senaryo, s.fatura_no, s.fatura_uuid, s.fatura_tarihi, s.fatura_hata, s.fatura_deneme, s.fatura_sonraki_deneme,
          s.fatura_mail_at, (s.fatura_pdf_yol IS NOT NULL) AS pdf_var, s.fatura_vkn, COALESCE(NULLIF(s.fatura_unvan,''), s.fatura_ad_soyad) AS musteri, u.efatura_mukellef
        FROM paket_siparisleri s LEFT JOIN users u ON u.id=s.user_id WHERE ${w.join(' AND ')} ORDER BY s.odendi_at DESC NULLS LAST LIMIT 200`, p);
      const { rows: [z] } = await db.query(`SELECT count(*) FILTER (WHERE durum='odendi' AND fatura_durum IN ('bekliyor','hata'))::int belgesiz,
          count(*) FILTER (WHERE fatura_durum='hata')::int hata, count(*) FILTER (WHERE fatura_durum IN ('olusturuldu','gonderildi'))::int faturali,
          count(*) FILTER (WHERE fatura_durum='iptal')::int iptal FROM paket_siparisleri WHERE durum IN ('odendi','iade')`);
      const k = await kolaybi.ayar();
      res.json({ satirlar: rows, sayac: z, kolaybi: { durum: k.durum, mod: k.mod, eksik: k.eksik }, duzenle: Y.darf(req, 'finans', 'duzenle') });
    } catch (e) { hataYanit(res, e, 'faturalar'); }
  });

  app.post('/admin/api/faturalar/:no/olustur', adminAuth, async (req, res) => {
    try {
      const s = await siparis(req.params.no);
      if (!s) return res.status(404).json({ hata: 'Sipariş bulunamadı' });
      if (s.durum !== 'odendi') return res.status(409).json({ hata: 'Yalnız ödenmiş siparişler faturalanır' });
      if (['gonderildi', 'iptal', 'yok'].includes(s.fatura_durum)) return res.status(409).json({ hata: 'Fatura durumu: ' + s.fatura_durum });
      const r = await fatura.isle(s.id, { zorla: true });
      await Y.adminLog(req, { olay: 'fatura.olustur', hedefTip: 'siparis', hedefId: s.siparis_no, sonraki: { sonuc: r.sonuc, mesaj: r.mesaj } });
      res.json({ ok: ['olusturuldu', 'gonderildi'].includes(r.sonuc), ...r });
    } catch (e) { hataYanit(res, e, 'fatura/olustur'); }
  });

  // e-Fatura-Registrierung des Kurumsal-Kunden von Hand erheben (Cankartim: efaturaMukellef je Empfänger)
  app.post('/admin/api/faturalar/:no/mukellef', adminAuth, async (req, res) => {
    try {
      const s = await siparis(req.params.no);
      if (!s || !s.user_id) return res.status(404).json({ hata: 'Sipariş veya müşteri bulunamadı' });
      if (s.tur !== 'kurumsal') return res.status(400).json({ hata: 'Yalnız kurumsal alıcılar için' });
      const deger = req.body?.deger === true ? true : req.body?.deger === false ? false : null;
      if (deger === null) return res.status(400).json({ hata: 'deger true/false olmalı' });
      const { rows: [o] } = await db.query('SELECT efatura_mukellef FROM users WHERE id=$1', [s.user_id]);
      await db.query('UPDATE users SET efatura_mukellef=$2, efatura_kontrol_at=now(), efatura_kontrol_admin=$3 WHERE id=$1', [s.user_id, deger, req.admin.id]);
      await db.query(`UPDATE paket_siparisleri SET fatura_sonraki_deneme=NULL, fatura_hata=NULL WHERE user_id=$1 AND durum='odendi' AND fatura_durum IN ('bekliyor','hata') AND kolaybi_belge_id IS NULL`, [s.user_id]);
      await Y.adminLog(req, { olay: 'fatura.mukellef', hedefTip: 'musteri', hedefId: s.musteri_no || s.user_id, onceki: { efatura_mukellef: o?.efatura_mukellef ?? null }, sonraki: { efatura_mukellef: deger, vkn: s.fatura_vkn } });
      res.json({ ok: true, efatura_mukellef: deger });
    } catch (e) { hataYanit(res, e, 'fatura/mukellef'); }
  });

  app.get('/admin/api/faturalar/:no/pdf', adminAuth, async (req, res) => {
    try {
      const s = await siparis(req.params.no);
      if (!s?.fatura_pdf_yol || !fs.existsSync(s.fatura_pdf_yol)) return res.status(404).json({ hata: 'Fatura PDF’i yok (KolayBi’den henüz alınmadı)' });
      await Y.adminLog(req, { olay: 'fatura.pdf', hedefTip: 'siparis', hedefId: s.siparis_no });
      pdfGonder(res, fs.readFileSync(s.fatura_pdf_yol), `fatura-${s.siparis_no}.pdf`);
    } catch (e) { hataYanit(res, e, 'fatura/pdf'); }
  });

  // Sipariş özeti / Ödeme makbuzu (keine Rechnung)
  app.get('/admin/api/siparisler/:no/pdf', adminAuth, async (req, res) => {
    try {
      const s = await siparis(req.params.no);
      if (!s) return res.status(404).json({ hata: 'Sipariş bulunamadı' });
      const makbuz = req.query.tur === 'makbuz';
      if (makbuz && !['odendi', 'iade'].includes(s.durum)) return res.status(409).json({ hata: 'Makbuz yalnız ödenmiş siparişler için' });
      const buf = await pdf.htmlPdf(makbuz ? belge.odemeMakbuzuHtml(s) : belge.siparisOzetiHtml(s));
      await Y.adminLog(req, { olay: makbuz ? 'siparis.makbuz_pdf' : 'siparis.ozet_pdf', hedefTip: 'siparis', hedefId: s.siparis_no });
      pdfGonder(res, buf, `${makbuz ? 'makbuz' : 'siparis'}-${s.siparis_no}.pdf`);
    } catch (e) { if (e.status) return res.status(e.status).json({ hata: e.message }); hataYanit(res, e, 'siparis/pdf'); }
  });

  // ── ↩️ İadeler ──────────────────────────────────────────────────────────
  // Fix 24: İade talepleri der Kunden (ungenutztes Paket, 14 Tage). Nur Vermerk onaylandi/reddedildi –
  // die Erstattung selbst bleibt „Paket Siparişleri › İade et“ (keine automatische Auszahlung).
  app.get('/admin/api/iadeler/talepler', adminAuth, async (req, res) => {
    try { res.json({ satirlar: await cayma.adminListe(db), duzenle: Y.darf(req, 'finans', 'duzenle'), gun: cayma.IADE_GUN }); }
    catch (e) { hataYanit(res, e, 'iade-talepleri'); }
  });
  app.post('/admin/api/iadeler/talepler/:id', adminAuth, Y.yetki('finans', 'duzenle'), async (req, res) => {
    try {
      const t = await cayma.adminKarar(db, req.params.id, { durum: req.body?.durum, not: req.body?.not, adminId: req.admin.id });
      const s = (await db.query('SELECT siparis_no FROM paket_siparisleri WHERE id=$1', [t.siparis_id])).rows[0] || {};
      await Y.adminLog(req, { olay: 'iade_talebi.karar', hedefTip: 'siparis', hedefId: s.siparis_no || String(t.siparis_id), sebep: t.admin_notu || t.durum,
        onceki: { durum: 'bekliyor' }, sonraki: { talep_id: t.id, durum: t.durum, tutar: Number(t.tutar) } });
      res.json({ ok: true, talep: t, siparis_no: s.siparis_no || null });
    } catch (e) { if (e instanceof cayma.TalepHata) return res.status(e.status).json({ hata: e.message }); hataYanit(res, e, 'iade-talebi/karar'); }
  });

  app.get('/admin/api/iadeler', adminAuth, async (req, res) => {
    try {
      // v1.102.3: jeder Gateway-Aufruf als eigener Eintrag (ref, Zeit, Admin, Ergebnis, Bestätigung iyzico-Panel)
      const { rows } = await db.query(`SELECT i.*, COALESCE(i.iade_ref, 'KB-IADE-' || i.id) AS guncel_ref,
          s.siparis_no, s.musteri_no, s.tur, s.urun_adi, s.toplam, s.fatura_no, s.fatura_senaryo, s.saglayici_mod, s.test_verisi, s.saglayici,
          COALESCE(NULLIF(s.fatura_unvan,''), s.fatura_ad_soyad) AS musteri, a.ad_soyad AS admin_ad,
          (SELECT COALESCE(json_agg(json_build_object('id', d.id, 'sira', d.sira, 'iade_ref', d.iade_ref, 'zaman', d.created_at, 'bitis', d.bitis_at,
              'admin_id', d.admin_id, 'admin_ad', da.ad_soyad, 'onay_admin_id', d.onay_admin_id, 'onay_at', d.onay_at, 'onay_metni', d.onay_metni,
              'sonuc', d.sonuc, 'http', d.http_status, 'kod', d.kod, 'mesaj', d.mesaj, 'tekrar', d.tekrar) ORDER BY d.id), '[]'::json)
             FROM siparis_iade_denemeleri d LEFT JOIN admin_users da ON da.id=COALESCE(d.onay_admin_id, d.admin_id) WHERE d.iade_id=i.id) AS denemeler
        FROM siparis_iadeleri i JOIN paket_siparisleri s ON s.id=i.siparis_id LEFT JOIN admin_users a ON a.id=i.admin_id
        ORDER BY i.id DESC LIMIT 200`);
      res.json({ satirlar: rows, sebepler: iade.SEBEP_AD, duzenle: Y.darf(req, 'finans', 'duzenle') });
    } catch (e) { hataYanit(res, e, 'iadeler'); }
  });

  app.post('/admin/api/iadeler/:no', adminAuth, Y.yetki('finans', 'duzenle'), async (req, res) => {
    try {
      if (String(req.body?.onay || '').toLocaleUpperCase('tr-TR') !== 'İADE') return res.status(400).json({ hata: 'Onay kelimesi eksik (İADE)' });
      const s = await siparis(req.params.no);
      if (!s) return res.status(404).json({ hata: 'Sipariş bulunamadı' });
      const i = await iade.uygula(s.siparis_no, { sebep: req.body?.sebep, aciklama: req.body?.aciklama, adminId: req.admin.id });
      await Y.adminLog(req, { olay: 'iade.uygula', hedefTip: 'siparis', hedefId: s.siparis_no, sebep: req.body?.aciklama || req.body?.sebep,
        sonraki: { durum: i.durum, odeme: i.odeme_durum, hak: i.hak_durum, belge: i.belge_durum, tutar: Number(i.tutar), aksiyon: i.odeme_aksiyon,
          // Fix-Paket 2: Zwischenstand kennzeichnen; die Folgeschritte stehen als eigene, verknüpfte Systemeinträge (iade.durum, fatura.iptal)
          ...(['tamamlandi', 'manuel'].includes(i.durum) ? {} : { ara_durum: true, not: 'Sonraki adımlar sistem kayıtlarında: iade.durum / fatura.iptal (ilk_kayit = bu kayıt)' }) } });
      res.json({ ok: ['tamamlandi', 'manuel'].includes(i.durum), iade: i });
    } catch (e) { if (e instanceof iade.IadeHata) return res.status(e.status).json({ hata: e.message }); hataYanit(res, e, 'iade'); }
  });

  // v1.102.3: Gescheiterte Gateway-İade erneut senden – NUR mit Häkchen „iyzico panelinde kontrol ettim, iade yapılmamış“
  // und mit der Referenz, die der Admin gesehen hat (verhindert Doppelklick/zweiten Tab). Neue Referenz KB-IADE-<id>-<n>.
  app.post('/admin/api/iadeler/:no/tekrar', adminAuth, Y.yetki('finans', 'duzenle'), async (req, res) => {
    const no = String(req.params.no || '').slice(0, 40);
    try {
      if (req.body?.iyzico_kontrol !== true) return res.status(400).json({ hata: `“${iade.ONAY_METNI}” kutusu işaretlenmeden yeni deneme başlatılamaz.` });
      const beklenenRef = String(req.body?.iade_ref || '');
      if (!iade.REF_RE.test(beklenenRef)) return res.status(400).json({ hata: 'Geçersiz iade numarası' });
      const s = await siparis(no);
      if (!s) return res.status(404).json({ hata: 'Sipariş bulunamadı' });
      const i = await iade.uygula(s.siparis_no, { adminId: req.admin.id, yeniDeneme: { onay: true, beklenenRef, adminId: req.admin.id } });
      const { rows: [d] } = await db.query('SELECT * FROM siparis_iade_denemeleri WHERE iade_id=$1 ORDER BY id DESC LIMIT 1', [i.id]);
      await Y.adminLog(req, { olay: 'iade.tekrar', hedefTip: 'siparis', hedefId: s.siparis_no, sebep: iade.ONAY_METNI,
        onceki: { iade_ref: beklenenRef }, sonraki: { iade_ref: d?.iade_ref || null, sonuc: d?.sonuc || null, odeme: i.odeme_durum, durum: i.durum, onay_at: d?.onay_at ? new Date(d.onay_at).toISOString() : null } });
      res.json({ ok: i.odeme_durum === 'basarili', iade: i, deneme: d || null });
    } catch (e) {
      if (e instanceof iade.IadeHata) {
        await Y.adminLog(req, { olay: 'iade.tekrar_red', hedefTip: 'siparis', hedefId: no, sebep: e.message.slice(0, 300), sonraki: { status: e.status } }).catch(() => {});
        return res.status(e.status).json({ hata: e.message });
      }
      hataYanit(res, e, 'iade/tekrar');
    }
  });

  app.get('/admin/api/iadeler/:no/pdf', adminAuth, async (req, res) => {
    try {
      const s = await siparis(req.params.no);
      const i = s ? (await db.query('SELECT * FROM siparis_iadeleri WHERE siparis_id=$1', [s.id])).rows[0] : null;
      if (!i) return res.status(404).json({ hata: 'İade bulunamadı' });
      const buf = await pdf.htmlPdf(belge.iadeBelgesiHtml(s, i));
      await Y.adminLog(req, { olay: 'iade.pdf', hedefTip: 'siparis', hedefId: s.siparis_no });
      pdfGonder(res, buf, `iade-${s.siparis_no}.pdf`);
    } catch (e) { if (e.status) return res.status(e.status).json({ hata: e.message }); hataYanit(res, e, 'iade/pdf'); }
  });

  // ── 🧾 KolayBi ──────────────────────────────────────────────────────────
  app.get('/admin/api/kolaybi-durum', adminAuth, async (req, res) => {
    try {
      const z = (await entegrasyon.listeMaskeli()).find((x) => x.key === 'kolaybi') || {};
      const k = await kolaybi.ayar();
      const { rows: [kuyruk] } = await db.query(`SELECT count(*) FILTER (WHERE fatura_durum='bekliyor')::int bekliyor, count(*) FILTER (WHERE fatura_durum='hata')::int hata,
          count(*) FILTER (WHERE fatura_durum='olusturuldu')::int mail_bekliyor, count(*) FILTER (WHERE fatura_durum='hata' AND fatura_deneme >= $1)::int azami,
          min(fatura_sonraki_deneme) FILTER (WHERE fatura_durum IN ('bekliyor','hata')) AS sonraki
        FROM paket_siparisleri WHERE durum='odendi'`, [fatura.AZAMI_DENEME]);
      const { rows: hatalar } = await db.query(`SELECT siparis_no, fatura_durum, fatura_hata, fatura_deneme, fatura_sonraki_deneme, updated_at FROM paket_siparisleri
        WHERE durum='odendi' AND fatura_hata IS NOT NULL ORDER BY updated_at DESC LIMIT 20`);
      const { rows: log } = await db.query(`SELECT l.zaman, l.pfad, l.uc_nokta, l.yontem, l.mod, l.http_kodu, l.basari, l.ozet, l.hata, s.siparis_no
        FROM kolaybi_cikis_log l LEFT JOIN paket_siparisleri s ON s.id=l.siparis_id ORDER BY l.id DESC LIMIT 30`);
      const { rows: [cron] } = await db.query(`SELECT son_calisma FROM cron_kayit WHERE ad='fatura_kuyruk'`).catch(() => ({ rows: [{}] }));
      res.json({ durum: k.durum, mod: z.mod, basis: k.basis || null, eksik: k.eksik, otomatik: k.otomatik, ortam: entegrasyon.ORTAM, readiness: z.readiness,
        alanlar: (z.alanlar || []).map((a) => ({ key: a.key, label: a.label, deger: a.deger, kaynak: a.kaynak, dolu: a.dolu, secret: a.secret })),
        son_test_at: z.son_test_at, son_test_sonuc: z.son_test_sonuc, son_test_mesaj: z.son_test_mesaj, guncellendi_at: z.guncellendi_at,
        kuyruk, hatalar, log, cron_son: cron?.son_calisma || null, test_yetkisi: req.admin?.rolKod === 'super_admin' });
    } catch (e) { hataYanit(res, e, 'kolaybi-durum'); }
  });

  // ── 🖨️ PDF Motoru (Sistem) ──────────────────────────────────────────────
  app.get('/admin/api/pdf-motoru', adminAuth, async (req, res) => {
    try { res.json({ saglik: await pdf.saglik(), adres: (process.env.PDF_ENGINE_URL || 'http://127.0.0.1:3920'), token_var: !!process.env.PDF_ENGINE_TOKEN, vorlagen: belge.VORLAGEN }); }
    catch (e) { hataYanit(res, e, 'pdf-motoru'); }
  });
  app.post('/admin/api/pdf-motoru/test', adminAuth, async (req, res) => {
    try {
      const t0 = Date.now(); const buf = await pdf.htmlPdf(belge.testSayfasiHtml());
      await Y.adminLog(req, { olay: 'pdf.test', sonraki: { boyut: buf.length, ms: Date.now() - t0 } });
      res.setHeader('X-Sure-Ms', String(Date.now() - t0));
      pdfGonder(res, buf, 'kapbeni-pdf-test.pdf');
    } catch (e) { if (e.status) return res.status(e.status).json({ hata: e.message }); hataYanit(res, e, 'pdf-motoru/test'); }
  });
};
