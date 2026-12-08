// ════════════════════════════════════════════════════════════════════════════
//  Express-Admin Stufe C2 (07, 02.12.2026): KPI-Dashboard, Riskli İlanlar,
//  İlan ausblenden/zeigen, Şikayet-Status, Kimlik-Übersicht.
//
//  Regeln: Kap Beni prüft İlanlar NICHT vorab. Neue İlanlar gehen sofort live,
//  die KI markiert nur. Ein Mensch entscheidet hier: „Sorun yok“ (Markierung weg)
//  oder „Gizle“ (ilan_durum='gizli', aus Liste/Suche/Direktlink, Hinweis an den
//  Eigentümer). Şikayet-Automatik markiert nur (api/src/routes/sikayet.js).
//  T.C.: nur Maske/Abzeichen, nie Hash oder Klartext.
//  Rechte kommen aus admin/yetki.js (ROUTEN), hier nur Logik.
// ════════════════════════════════════════════════════════════════════════════
const meiliSync = require('../api/src/lib/meiliSync');
const bildirimLib = require('../api/src/lib/bildirim');
const olayLib = require('../api/src/lib/olay');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SIKAYET_DURUM = ['beklemede', 'incelendi', 'kapatildi'];

// Warum ist ein aktives İlan „riskant“? Eine Stelle für Liste und Sidebar-Zähler.
// Neue Şikayet nach einem „Sorun yok“ markiert das İlan wieder (Vergleich mit admin_kontrol_at).
// E2E2: Test-İlanlar (ilanlar.test_verisi oder Testkonto) zählen bei der reinen KI-Markierung NICHT
// als riskant – die KI erkennt „test/örnek“ im Text und meldet sie sonst alle. Eine offene Şikayet zählt weiter.
const TEST_ILAN_SQL = `(COALESCE(i.test_verisi,false) OR EXISTS (SELECT 1 FROM users tu WHERE tu.id=i.user_id AND tu.test_verisi))`;
const KI_SQL = `(i.admin_kontrol_at IS NULL AND (i.ai_karar IN ('ret','reddedildi','hata') OR i.ai_score < 40))`;
const RISKLI_TEST_SQL = `(i.ilan_durum='aktif' AND ${KI_SQL} AND ${TEST_ILAN_SQL} AND NOT EXISTS (SELECT 1 FROM sikayet s WHERE s.ilan_uuid=i.uuid
  AND COALESCE(s.durum,'beklemede')='beklemede' AND (i.admin_kontrol_at IS NULL OR s.created_at > i.admin_kontrol_at)))`;
const RISKLI_SQL = `(i.ilan_durum='aktif' AND (
  (${KI_SQL} AND NOT ${TEST_ILAN_SQL})
  OR EXISTS (SELECT 1 FROM sikayet s WHERE s.ilan_uuid=i.uuid AND COALESCE(s.durum,'beklemede')='beklemede'
             AND (i.admin_kontrol_at IS NULL OR s.created_at > i.admin_kontrol_at))))`;

module.exports = function kontrolKur(app, { db, adminAuth, Y, hataYanit }) {
  const q = (sql, p) => db.query(sql, p);
  const sayi = async (sql, p) => { try { return (await q(sql, p)).rows[0].c; } catch (e) { console.error('[kpi]', e.message); return null; } };

  // ── KPI-DASHBOARD ─────────────────────────────────────────────────────────
  // Nur echte Zahlen aus der DB; Testkonten (test_verisi) werden getrennt ausgewiesen.
  // Kacheln je Modulrecht: wer ein Modul nicht lesen darf, bekommt null.
  app.get('/admin/api/dashboard/kpi', adminAuth, async (req, res) => {
    try {
      const gun = [1, 7, 30, 90].includes(Number(req.query.gun)) ? Number(req.query.gun) : 7;
      const ab = `NOW() - interval '${gun} days'`;   // gun ist aus der Whitelist
      const d = (m) => Y.darf(req, m, 'oku');
      const out = { gun, olusturma: new Date().toISOString() };

      if (d('musteriler')) {
        const k = (await q(`SELECT
            count(*) FILTER (WHERE created_at >= ${ab} AND NOT COALESCE(test_verisi,false))::int yeni,
            count(*) FILTER (WHERE created_at >= ${ab} AND COALESCE(test_verisi,false))::int yeni_test,
            count(*) FILTER (WHERE durum='aktif')::int aktif,
            count(*) FILTER (WHERE durum IN ('askida','banli','banlı','parked'))::int askida,
            count(*) FILTER (WHERE durum='silme_bekliyor')::int silme_bekliyor,
            count(*) FILTER (WHERE durum='silindi')::int silindi,
            count(*) FILTER (WHERE hesap_tipi='kurumsal' AND durum<>'silindi')::int kurumsal,
            count(*) FILTER (WHERE durum<>'silindi')::int toplam,
            count(*) FILTER (WHERE COALESCE(test_verisi,false) AND durum<>'silindi')::int test
          FROM users`)).rows[0];
        out.musteriler = k;
        out.kayit_gunluk = (await q(`SELECT to_char(g::date,'YYYY-MM-DD') gun, count(u.id)::int n
          FROM generate_series((CURRENT_DATE - ($1::int-1)), CURRENT_DATE, interval '1 day') g
          LEFT JOIN users u ON u.created_at::date = g::date GROUP BY g ORDER BY g`, [Math.max(gun, 7)])).rows;
      }
      if (d('kimlik') || d('musteriler')) {
        out.kimlik = (await q(`SELECT count(*) FILTER (WHERE tc_dogrulama_durumu IN ('bekliyor','dogrulandi'))::int tc_kayitli,
            count(*) FILTER (WHERE NOT (tc_dogrulama_durumu IN ('bekliyor','dogrulandi')))::int tc_yok,
            count(*) FILTER (WHERE tc_dogrulama_durumu='dogrulandi')::int dogrulandi,
            count(*) FILTER (WHERE tc_dogrulama_durumu='bekliyor')::int bekliyor
          FROM users WHERE durum<>'silindi'`)).rows[0];
      }
      if (d('ilanlar')) {
        out.ilan_durum = (await q(`SELECT COALESCE(ilan_durum,'—') durum, count(*)::int n FROM ilanlar GROUP BY 1 ORDER BY 2 DESC`)).rows;
        out.ilan_yeni = await sayi(`SELECT count(*)::int c FROM ilanlar WHERE created_at >= ${ab}`);
        out.ilan_kategori = (await q(`WITH RECURSIVE k AS (
              SELECT id, id kok, ad FROM kategoriler WHERE ust_id IS NULL
              UNION ALL SELECT c.id, k.kok, k.ad FROM kategoriler c JOIN k ON c.ust_id=k.id)
            SELECT COALESCE(k.ad,'Kategorisiz') kategori, count(i.id)::int n FROM ilanlar i
            LEFT JOIN k ON k.id=i.kategori_id WHERE i.ilan_durum='aktif' GROUP BY 1 ORDER BY 2 DESC LIMIT 12`)).rows;
        out.ilan_gunluk = (await q(`SELECT to_char(g::date,'YYYY-MM-DD') gun, count(i.id)::int n
          FROM generate_series((CURRENT_DATE - ($1::int-1)), CURRENT_DATE, interval '1 day') g
          LEFT JOIN ilanlar i ON i.created_at::date = g::date GROUP BY g ORDER BY g`, [Math.max(gun, 7)])).rows;
        out.riskli_ilan = await sayi(`SELECT count(*)::int c FROM ilanlar i WHERE ${RISKLI_SQL}`);
        out.moderasyonda = await sayi(`SELECT count(*)::int c FROM ilanlar WHERE ilan_durum='moderasyonda'`);
        out.gizli = await sayi(`SELECT count(*)::int c FROM ilanlar WHERE ilan_durum='gizli'`);
        // Suchbegriffe (arama_log: begriff, treffer_sayisi, zaman)
        out.arama_top = (await q(`SELECT lower(trim(begriff)) begriff, count(*)::int n, round(avg(treffer_sayisi))::int ort_treffer
          FROM arama_log WHERE zaman >= ${ab} AND trim(COALESCE(begriff,''))<>'' GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 15`)).rows;
        out.arama_sifir = (await q(`SELECT lower(trim(begriff)) begriff, count(*)::int n, max(zaman) son
          FROM arama_log WHERE zaman >= ${ab} AND COALESCE(treffer_sayisi,0)=0 AND trim(COALESCE(begriff,''))<>''
          GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 15`)).rows;
        out.arama_toplam = await sayi(`SELECT count(*)::int c FROM arama_log WHERE zaman >= ${ab}`);
      }
      if (d('sikayetler')) out.sikayet_acik = await sayi(`SELECT count(*)::int c FROM sikayet WHERE COALESCE(durum,'beklemede')='beklemede'`);
      if (d('destek')) out.destek_acik = await sayi(`SELECT count(*)::int c FROM support_tickets WHERE durum='acik'`);
      if (d('mesajlar')) out.riskli_mesaj = await sayi(`SELECT count(*)::int c FROM mesajlar WHERE tehlikeli=true AND created_at >= ${ab}`);
      if (d('log')) {
        out.personel = (await q(`SELECT a.id, COALESCE(a.ad_soyad,a.email) ad, count(l.id)::int islem, max(l.created_at) son
          FROM admin_log l JOIN admin_users a ON a.id=l.admin_id WHERE l.created_at >= ${ab} AND l.aksiyon IN ('duzenle','sil')
          GROUP BY a.id ORDER BY 3 DESC LIMIT 10`)).rows;
      }
      res.json(out);
    } catch (e) { hataYanit(res, e, 'kpi'); }
  });

  // ── RISKLI İLANLAR ────────────────────────────────────────────────────────
  // Aktive İlanlar mit KI-Markierung oder offener Şikayet, die noch kein Admin angesehen hat.
  // Dazu die Alt-Warteschlange 'moderasyonda' (aus der Zeit vor C2) mit Freigabe per Klick.
  app.get('/admin/api/riskli-ilanlar', adminAuth, async (req, res) => {
    try {
      const sutun = `i.id, i.uuid, i.ilan_no, i.baslik, i.fiyat, i.aciklama, i.ilan_durum, i.ai_score, i.ai_karar, i.ai_not, i.created_at,
        i.gizli_sebep, i.gizli_at, u.musteri_no, u.ad, u.soyad, u.firma_adi, u.hesap_tipi, u.cinsiyet, (COALESCE(u.test_verisi,false) OR COALESCE(i.test_verisi,false)) test_verisi,
        k.ad kategori_ad,
        (SELECT url FROM ilan_fotograflar WHERE ilan_id=i.id ORDER BY ana_foto DESC, sira LIMIT 1) ana_foto,
        (SELECT count(*)::int FROM sikayet s WHERE s.ilan_uuid=i.uuid AND COALESCE(s.durum,'beklemede')='beklemede') sikayet_acik`;
      const bas = `FROM ilanlar i JOIN users u ON u.id=i.user_id LEFT JOIN kategoriler k ON k.id=i.kategori_id`;
      const [riskli, bekleyen, gizli, test] = await Promise.all([
        q(`SELECT ${sutun} ${bas} WHERE ${RISKLI_SQL} ORDER BY sikayet_acik DESC, COALESCE(i.ai_score,0) ASC, i.created_at DESC LIMIT 200`),
        q(`SELECT ${sutun} ${bas} WHERE i.ilan_durum='moderasyonda' ORDER BY i.created_at ASC LIMIT 100`),
        q(`SELECT ${sutun} ${bas} WHERE i.ilan_durum='gizli' ORDER BY i.gizli_at DESC NULLS LAST LIMIT 100`),
        q(`SELECT ${sutun} ${bas} WHERE ${RISKLI_TEST_SQL} ORDER BY i.created_at DESC LIMIT 100`),
      ]);
      res.json({ riskli: riskli.rows, bekleyen: bekleyen.rows, gizli: gizli.rows, test: test.rows });
    } catch (e) { hataYanit(res, e, 'riskli'); }
  });

  async function ilanHol(uuid) {
    if (!UUID_RE.test(String(uuid))) return null;
    return (await q('SELECT id, uuid, user_id, baslik, ilan_durum, gizli_oncesi_durum, ai_karar FROM ilanlar WHERE uuid=$1', [uuid])).rows[0] || null;
  }

  // Ausblenden: aus Liste, Suche, Direktlink (VERBORGEN in ilanlar.js); Eigentümer sieht es mit Grund.
  async function gizle(req, ilan, sebep, kaynak) {
    await q(`UPDATE ilanlar SET gizli_oncesi_durum=ilan_durum, ilan_durum='gizli', gizli_sebep=$1, gizli_admin_id=$2,
      gizli_at=NOW(), gizli_kaynak=$3, admin_kontrol_at=NOW(), admin_kontrol_id=$2 WHERE id=$4`, [sebep, req.admin.id, kaynak, ilan.id]);
    await meiliSync.deleteListing(String(ilan.uuid));
    await bildirimLib.gonder({ userId: ilan.user_id, tip: 'ilan_red', kaynakTip: 'ilan', kaynakId: ilan.id,
      baslik: 'İlanınız yayından kaldırıldı', icerik: `"${bildirimLib.kisalt(ilan.baslik, 80)}" — Sebep: ${sebep}`, link: '/#/panel/ilanlarim' });
    await olayLib.yaz({ userId: ilan.user_id, olay: 'ilan_kaldirildi', hedefTip: 'ilan', hedefId: ilan.uuid, ip: null, userAgent: '', detay: { sebep, gizli: true, admin_id: req.admin.id } });
    await Y.adminLog(req, { olay: 'ilan.gizle', hedefTip: 'ilan', hedefId: ilan.uuid, hedefOzet: ilan.baslik,
      onceki: { ilan_durum: ilan.ilan_durum }, sonraki: { ilan_durum: 'gizli' }, sebep });
  }

  app.post('/admin/api/ilanlar/:uuid/gizle', adminAuth, async (req, res) => {
    try {
      const sebep = String(req.body?.sebep || '').trim().slice(0, 500);
      if (!sebep) return res.status(400).json({ hata: 'Sebep zorunludur' });
      const ilan = await ilanHol(req.params.uuid);
      if (!ilan) return res.status(404).json({ hata: 'İlan bulunamadı' });
      if (ilan.ilan_durum === 'gizli') return res.status(409).json({ hata: 'İlan zaten gizli' });
      await gizle(req, ilan, sebep, 'admin');
      res.json({ ok: true });
    } catch (e) { hataYanit(res, e, 'gizle'); }
  });

  app.post('/admin/api/ilanlar/:uuid/goster', adminAuth, async (req, res) => {
    try {
      const ilan = await ilanHol(req.params.uuid);
      if (!ilan) return res.status(404).json({ hata: 'İlan bulunamadı' });
      if (ilan.ilan_durum !== 'gizli') return res.status(409).json({ hata: 'İlan gizli değil' });
      const zurueck = ['aktif', 'satildi', 'pasif'].includes(ilan.gizli_oncesi_durum) ? ilan.gizli_oncesi_durum : 'aktif';
      await q(`UPDATE ilanlar SET ilan_durum=$1, gizli_oncesi_durum=NULL, gizli_sebep=NULL, gizli_admin_id=NULL, gizli_at=NULL, gizli_kaynak=NULL,
        admin_kontrol_at=NOW(), admin_kontrol_id=$2 WHERE id=$3`, [zurueck, req.admin.id, ilan.id]);
      await meiliSync.syncListing(String(ilan.uuid));
      await bildirimLib.gonder({ userId: ilan.user_id, tip: 'ilan_onay', kaynakTip: 'ilan', kaynakId: ilan.id,
        baslik: 'İlanınız tekrar yayında', icerik: `"${bildirimLib.kisalt(ilan.baslik, 80)}"`, link: `/#/ilan/${ilan.uuid}` });
      await Y.adminLog(req, { olay: 'ilan.goster', hedefTip: 'ilan', hedefId: ilan.uuid, hedefOzet: ilan.baslik,
        onceki: { ilan_durum: 'gizli' }, sonraki: { ilan_durum: zurueck } });
      res.json({ ok: true, ilan_durum: zurueck });
    } catch (e) { hataYanit(res, e, 'goster'); }
  });

  // „Sorun yok“: Markierung entfernen, İlan bleibt wie es ist. Offene Şikayetler → incelendi.
  app.post('/admin/api/ilanlar/:uuid/sorun-yok', adminAuth, async (req, res) => {
    try {
      const ilan = await ilanHol(req.params.uuid);
      if (!ilan) return res.status(404).json({ hata: 'İlan bulunamadı' });
      await q(`UPDATE ilanlar SET admin_kontrol_at=NOW(), admin_kontrol_id=$1, ai_karar='admin_ok' WHERE id=$2`, [req.admin.id, ilan.id]);
      const s = await q(`UPDATE sikayet SET durum='incelendi' WHERE ilan_uuid=$1 AND COALESCE(durum,'beklemede')='beklemede'`, [ilan.uuid]);
      await Y.adminLog(req, { olay: 'ilan.sorun_yok', hedefTip: 'ilan', hedefId: ilan.uuid, hedefOzet: ilan.baslik,
        onceki: { ai_karar: ilan.ai_karar }, sonraki: { ai_karar: 'admin_ok', sikayet_incelendi: s.rowCount } });
      res.json({ ok: true, sikayet_incelendi: s.rowCount });
    } catch (e) { hataYanit(res, e, 'sorun-yok'); }
  });

  // ── ŞİKAYET-STATUS (ersetzt den alten PATCH ohne Whitelist) ──────────────
  app.patch('/admin/api/ilan-sikayet/:id', adminAuth, async (req, res) => {
    try {
      if (!/^\d+$/.test(req.params.id)) return res.status(400).json({ hata: 'Geçersiz id' });
      const durum = String(req.body?.durum || '');
      if (!SIKAYET_DURUM.includes(durum)) return res.status(400).json({ hata: 'Geçersiz durum' });
      const alt = (await q('SELECT id, ilan_uuid, durum FROM sikayet WHERE id=$1', [req.params.id])).rows[0];
      if (!alt) return res.status(404).json({ hata: 'Şikayet bulunamadı' });
      await q('UPDATE sikayet SET durum=$1 WHERE id=$2', [durum, alt.id]);
      await Y.adminLog(req, { olay: 'sikayet.durum', hedefTip: 'sikayet', hedefId: alt.id, onceki: { durum: alt.durum }, sonraki: { durum } });
      // optional: İlan gleich mit ausblenden (braucht ilanlar:duzenle)
      const sebep = String(req.body?.gizle_sebep || '').trim().slice(0, 500);
      if (sebep && alt.ilan_uuid) {
        if (!Y.darf(req, 'ilanlar', 'duzenle')) return res.status(403).json({ hata: 'İlanı gizlemek için yetkiniz yok', durum_kaydedildi: true });
        const ilan = await ilanHol(alt.ilan_uuid);
        if (ilan && ilan.ilan_durum !== 'gizli') await gizle(req, ilan, sebep, 'sikayet');
      }
      res.json({ ok: true });
    } catch (e) { hataYanit(res, e, 'sikayet'); }
  });

  // ── KİMLİK-ÜBERSICHT (nur Maske/Abzeichen) ────────────────────────────────
  app.get('/admin/api/kimlik', adminAuth, async (req, res) => {
    try {
      const f = String(req.query.durum || 'hepsi');
      // D1: Status aus users.tc_dogrulama_durumu (services/tcDogrulama.js). Nur Maske, nie HMAC/Hash.
      const w = { kayitli: "tc_dogrulama_durumu IN ('bekliyor','dogrulandi')", yok: "NOT (tc_dogrulama_durumu IN ('bekliyor','dogrulandi'))", bekliyor: "tc_dogrulama_durumu='bekliyor'",
        dogrulandi: "tc_dogrulama_durumu='dogrulandi'", hatali: "tc_dogrulama_durumu='hatali'" }[f] || 'true';
      const { rows } = await q(`SELECT musteri_no, ad, soyad, firma_adi, hesap_tipi, cinsiyet, durum, COALESCE(test_verisi,false) test_verisi,
          tc_maske, (tc_dogrulama_durumu IN ('bekliyor','dogrulandi')) tc_kayitli, tc_dogrulama_durumu, tc_dogrulama_yontemi, tc_dogrulama_zamani,
          (tc_dogrulama_durumu='dogrulandi') dogrulandi, created_at
        FROM users WHERE durum<>'silindi' AND ${w} ORDER BY created_at DESC LIMIT 300`);
      const ozet = (await q(`SELECT count(*) FILTER (WHERE tc_dogrulama_durumu IN ('bekliyor','dogrulandi'))::int kayitli, count(*) FILTER (WHERE NOT (tc_dogrulama_durumu IN ('bekliyor','dogrulandi')))::int yok,
          count(*) FILTER (WHERE tc_dogrulama_durumu='bekliyor')::int bekliyor,
          count(*) FILTER (WHERE tc_dogrulama_durumu='dogrulandi')::int dogrulandi,
          count(*) FILTER (WHERE tc_dogrulama_durumu='hatali')::int hatali FROM users WHERE durum<>'silindi'`)).rows[0];
      res.json({ ozet, kullanicilar: rows, nvi: false, modu: require('../api/src/services/tcDogrulama').modu() });
    } catch (e) { hataYanit(res, e, 'kimlik'); }
  });

  // ── Sitzung 26: unterstützte Staaten (CSCA-Masterliste + TR-Ordner), nur lesen ─────────
  let _ulkeCache = null;
  app.get('/admin/api/kimlik/ulkeler', adminAuth, async (req, res) => {
    try {
      if (!_ulkeCache || Date.now() - _ulkeCache.t > 5 * 60 * 1000) {
        const P = require('../api/src/lib/kimlikCip/pki');
        const U = require('../api/src/lib/kimlikCip/ulkeler');
        const fs = require('fs'), path = require('path');
        const d = P.depoBirlestir();
        let ml = null;
        try { ml = JSON.parse(fs.readFileSync(path.join(d.mlDizin, 'masterliste.json'), 'utf8')); } catch { ml = null; }
        const simdi = new Date();
        const je = {};
        for (const z of d.zertifikate) {
          const l = z.subject.land || '??';
          const e = je[l] || (je[l] = { kod: l, ad: U.ulkeAdi(l), adet: 0, gecerli: 0, en_gec: null });
          e.adet++;
          if (z.notBefore <= simdi && simdi <= z.notAfter) e.gecerli++;
          if (!e.en_gec || z.notAfter > new Date(e.en_gec)) e.en_gec = z.notAfter.toISOString();
        }
        _ulkeCache = { t: Date.now(), veri: {
          masterliste: ml ? { kaynak: ml.kaynak, indirme: ml.indirme, dosya: ml.dosya, ml_sha256: ml.ml_sha256, imza_gecerli: ml.imza_gecerli,
            imzaci: ml.imzaci && ml.imzaci.konu, imzaci_csca_sha256: ml.imzaci_csca_sha256, sertifika_adedi: ml.sertifika_adedi, ulke_adedi: ml.ulke_adedi } : null,
          toplam: d.zertifikate.length,
          ulkeler: Object.values(je).sort((a, b) => a.ad.localeCompare(b.ad, 'tr')),
          hatalar: d.hatalar.slice(0, 20),
        } };
      }
      // Sitzung 27: aktiv/kapalı je Staat frisch aus der DB (Cache gilt nur für die Zertifikate)
      let kapali = new Set();
      try { kapali = new Set((await q('SELECT kod FROM kimlik_ulke_ayarlari WHERE aktif=false')).rows.map((r) => r.kod)); } catch { kapali = new Set(); }
      const v = _ulkeCache.veri;
      const ulkeler = v.ulkeler.map((u) => ({ ...u, aktif: !kapali.has(u.kod) }));
      res.json({ ...v, ulkeler, aktif_adedi: ulkeler.filter((u) => u.aktif).length, kapali_adedi: ulkeler.filter((u) => !u.aktif).length });
    } catch (e) { hataYanit(res, e, 'kimlik-ulkeler'); }
  });

  // Sitzung 27: Staat ein-/ausschalten. Abgeschaltet → Ausweise/Pässe dieses Staates gelten als
  // „desteklenmiyor“ (pki.zincirPruefen). Wirkt in der API nach ≤ 60 s (Cache in ulkeAyar.js).
  app.put('/admin/api/kimlik/ulkeler/:kod', adminAuth, async (req, res) => {
    try {
      const kod = String(req.params.kod || '').toUpperCase();
      if (!/^[A-Z]{2}$/.test(kod)) return res.status(400).json({ hata: 'Geçersiz ülke kodu' });
      if (typeof (req.body || {}).aktif !== 'boolean') return res.status(400).json({ hata: 'aktif alanı true/false olmalı' });
      const aktif = req.body.aktif;
      const P = require('../api/src/lib/kimlikCip/pki');
      const U = require('../api/src/lib/kimlikCip/ulkeler');
      if (!P.depo().zertifikate.some((z) => z.subject.land === kod)) return res.status(404).json({ hata: 'Bu ülkenin kök sertifikası listede yok' });
      const onceki = (await q('SELECT aktif FROM kimlik_ulke_ayarlari WHERE kod=$1', [kod])).rows[0];
      await q(`INSERT INTO kimlik_ulke_ayarlari(kod, aktif, guncelleyen, guncelleme) VALUES($1,$2,$3,NOW())
               ON CONFLICT (kod) DO UPDATE SET aktif=EXCLUDED.aktif, guncelleyen=EXCLUDED.guncelleyen, guncelleme=NOW()`,
        [kod, aktif, req.admin.id]);
      require('../api/src/lib/kimlikCip/ulkeAyar').cacheLeeren();
      await Y.adminLog(req, { olay: 'kimlik.ulke', hedefTip: 'ulke', hedefId: kod, hedefOzet: U.ulkeAdi(kod),
        onceki: { aktif: onceki ? onceki.aktif : true }, sonraki: { aktif } });
      res.json({ ok: true, kod, aktif });
    } catch (e) { hataYanit(res, e, 'kimlik-ulke-ayar'); }
  });

  return { RISKLI_SQL };
};
module.exports.RISKLI_SQL = RISKLI_SQL;
