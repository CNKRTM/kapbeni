// ════════════════════════════════════════════════════════════════════════════
//  /api/odeme — Paket-/Kredi-Kauf über iyzico Checkout Form (Etappe 1, 07.12.2026).
//  Ersetzt den alten Param-Code (vitamin-baslat, param-webhook, Rücksprung auf die
//  fremde Domain sattimgitti.transas24.com).
//
//  GET  /config               aktiv? Modus (ohne Schlüssel)
//  GET  /fatura-bilgisi       (auth) Vorbelegung des Rechnungsformulars
//  GET  /paket/onizleme       (auth) Beträge aus der DB (netto/KDV/brutto, Kupon)
//  POST /paket/baslat         (auth) Bestellung anlegen, Checkout Form öffnen → odeme_url
//  POST /iyzico-callback      (öffentlich, urlencoded) Token bei iyzico prüfen, verbuchen, 303
//  GET  /siparis/:no          (auth, eigene Bestellung)
//  GET  /siparislerim         (auth) letzte Bestellungen
//  GET  /donus                Rücksprung vom CNKRT-Gateway (Paket 26-G) → #/odeme/sonuc
//  Seit Paket 26-G (08.12.2026): Ist die Integration „cankartim_gateway“ aktiv, läuft die Zahlung über das
//  Gateway (lib/gateway.js, Webhook routes/gatewayWebhook.js); sonst wie bisher direkt über iyzico.
// ════════════════════════════════════════════════════════════════════════════
const express = require('express');
const router = express.Router();
const { query, pool } = require('../db/pool');
const { authMiddleware } = require('../middleware/auth');
const iyzico = require('../lib/iyzico');
const PS = require('../lib/paketSiparis');
const { istemciIp } = require('../lib/olay');
const GW = require('../lib/gateway');
const SA = require('../lib/siteAyar');
const HOST = require('../lib/host');

// Testhost (09.12.2026, lib/host.js): Die Rücksprung-Adresse beim Gateway bleibt fest auf kapbeni.com (Whitelist
// des Gateways), trägt aber ?h=test, wenn die Zahlung auf test.kapbeni.com gestartet wurde. Nur dieser eine feste
// Wert führt auf test.kapbeni.com – kein offener Redirect. Grund: die Sitzung (localStorage sg_token) gilt je Ursprung.
const SONUC_URL = (no, test = false) => `${test ? HOST.TEST_KOK : 'https://kapbeni.com'}/#/odeme/sonuc${no ? `?siparis=${encodeURIComponent(no)}` : ''}`;
const testRueck = (req) => req.query.h === 'test';
const KULLANILAMIYOR = 'Ödeme şu an kullanılamıyor.';
const appIstemci = (req) => require('./auth').appIstemci(req);

// Altpfade des Param-Codes: dauerhaft weg
router.post(['/vitamin-baslat', '/param-webhook'], (req, res) =>
  res.status(410).json({ hata: 'Bu ödeme yolu kaldırıldı. Paket satın alma: kapbeni.com → Paketler.' }));

router.get('/config', async (req, res) => {
  const gw = await GW.ayar().catch(() => null);
  const cfg = gw ? null : await iyzico.ayar().catch(() => null);
  const grenze = await SA.faturaAyar(query).then((f) => f.tcknGrenze).catch(() => SA.TCKN_GRENZE_STANDART);
  if (gw) return res.json({ aktif: true, saglayici: GW.SAGLAYICI, mod: gw.mod, sandbox: gw.mod !== 'live', tckn_grenze: grenze });
  res.json({ aktif: !!cfg, saglayici: 'iyzico', mod: cfg ? cfg.mod : 'disabled', sandbox: cfg ? cfg.sandbox : null, tckn_grenze: grenze });
});

// Rücksprung vom Gateway (donus_url). Kein Status aus der Adresse: maßgeblich ist der Webhook bzw. der Abgleich.
router.get('/donus', (req, res) => {
  const no = String(req.query.siparis || '');
  res.redirect(303, SONUC_URL(/^KB-\d{6,}$/.test(no) ? no : null, testRueck(req)));
});

router.get('/fatura-bilgisi', authMiddleware, async (req, res) => {
  const u = req.user;
  const son = (await query(`SELECT fatura_ad_soyad, fatura_unvan, fatura_vkn, fatura_vergi_dairesi, fatura_adres, fatura_il, fatura_ilce, fatura_posta_kodu, fatura_telefon
     FROM paket_siparisleri WHERE user_id=$1 ORDER BY id DESC LIMIT 1`, [u.id])).rows[0] || {};
  const kurumsal = u.hesap_tipi === 'kurumsal';
  res.json({
    hesap_tipi: kurumsal ? 'kurumsal' : 'bireysel',
    ad_soyad: son.fatura_ad_soyad || `${u.ad || ''} ${u.soyad || ''}`.trim(),
    unvan: son.fatura_unvan || (kurumsal ? u.firma_adi || '' : ''),
    vkn: son.fatura_vkn || (kurumsal ? u.vkn || '' : ''),
    vergi_dairesi: son.fatura_vergi_dairesi || (kurumsal ? u.vergi_dairesi || '' : ''),
    adres: son.fatura_adres || (kurumsal ? u.ticari_adres || '' : ''),
    il: son.fatura_il || u.sehir || '', ilce: son.fatura_ilce || u.ilce || '',
    posta_kodu: son.fatura_posta_kodu || '', telefon: son.fatura_telefon || u.phone || '', eposta: u.email || '',
    // K4: nur die Maske aus der Kimlik-Prüfung (Klartext wird nie gespeichert)
    tckn_maske: kurumsal ? null : (u.tc_maske || null),
  });
});

router.get('/paket/onizleme', authMiddleware, async (req, res) => {
  try {
    const h = await PS.hesapla(pool, req.user, { paket_id: req.query.paket_id, kredi_paket_id: req.query.kredi_paket_id, kupon_kodu: req.query.kupon_kodu }, { req });
    res.json({ urun_adi: h.urun_adi, kalem_tipi: h.kalem_tipi, liste_fiyati: h.liste_fiyati, indirim: h.indirim, ara_toplam: h.ara_toplam,
      netto_toplam: h.netto_toplam ?? h.ara_toplam, indirim_netto: h.indirim_netto ?? 0, kupon: h.kupon_gorunum || null,
      kdv_orani: h.kdv_orani, kdv_tutari: h.kdv_tutari, toplam: h.toplam, kupon_kodu: h.kupon?.kod || null });
  } catch (e) {
    if (e instanceof PS.SiparisHata) return res.status(e.status).json({ hata: e.message, ...e.ek });
    console.error('[odeme] onizleme', e.message); res.status(500).json({ hata: 'İşlem yapılamadı' });
  }
});

// Gemeinsamer Start einer Bestellung mit iyzico Checkout Form (Paket/Kredi und seit Sitzung 21 Süper İlan).
// hesaplaFn(db, user, body) liefert das Preisobjekt (wirft PS.SiparisHata o. ä. mit status) – Preis nie vom Client.
async function odemeBaslat(req, res, hesaplaFn) {
  // App-Store-Regeln für digitale Güter: Kauf nur auf der Website.
  // Fix 13 (10.12.2026): Vorgänge ohne Geldfluss (Startaktion 0 TL) sind in der App erlaubt – der Server prüft
  // vorab, ob die Aktion läuft, und nach der Berechnung noch einmal, dass wirklich 0 TL anfallen.
  const app = appIstemci(req);
  const APP_SPERRE = { hata: 'Paket satın alma web sitesinden yapılır.', web: true };
  if (app && !(await require('../lib/kampanya').durum(pool).catch(() => ({}))).aktif) return res.status(403).json(APP_SPERRE);
  try {
    const b = req.body || {};
    if (b.onaylar?.mesafeli_satis !== true || b.onaylar?.on_bilgilendirme !== true)
      return res.status(400).json({ hata: 'Mesafeli Satış Sözleşmesi ve Ön Bilgilendirme Formu onaylanmalıdır.', alan: 'onaylar' });
    await PS.suresiDolanlar().catch(() => {});
    const acik = (await query(`SELECT count(*)::int n FROM paket_siparisleri WHERE user_id=$1 AND created_at > now() - interval '30 minutes'`, [req.user.id])).rows[0].n;
    if (acik >= 5) return res.status(429).json({ hata: 'Çok fazla ödeme denemesi. Lütfen biraz sonra tekrar deneyin.' });
    const h = await hesaplaFn(pool, req.user, b);
    // Fix 24: Kauf mit Betrag nur mit Haken „Hizmetin hemen başlamasını onaylıyorum …“ (Yönetmelik m.15); 0-TL-Aktion ohne
    if (!h.kampanya && b.onaylar?.cayma_feragat !== true)
      return res.status(400).json({ hata: 'Satın alma için hizmetin hemen başlamasını onaylamalısın.', alan: 'cayma' });
    // Fix 12: Startaktion – 0 TL, ohne Gateway (auch wenn keine Zahlungsart eingerichtet ist), ohne Rechnung
    if (h.kampanya) return kampanyaBaslat(req, res, h, b);
    // Fix 13: alles mit Betrag bleibt in der App gesperrt
    if (app) return res.status(403).json(APP_SPERRE);
    // Erst prüfen, ob überhaupt bezahlt werden kann — sonst wird nichts angelegt
    const gw = await GW.ayar().catch(() => null);
    const cfg = gw ? null : await iyzico.ayar().catch(() => null);
    if (!gw && !cfg) return res.status(503).json({ hata: KULLANILAMIYOR });
    const fatura = PS.faturaKontrol(req.user, b.fatura || {});
    // K4: T.C./YKN ab Betrag nach Kupon ≥ Grenze (Sistem Ayarları), sonst null
    const tk = await PS.tcknKontrol(req.user, b.fatura || {}, h.toplam);
    const ip = istemciIp(req);
    const s = await PS.olustur(req.user, h, fatura, { ip, userAgent: req.headers['user-agent'], kaynak: req.girisKapsam ? 'web_baglanti' : 'web', mod: gw ? gw.mod : cfg.mod,
      cayma: { dil: b.dil } });
    if (tk) await query('UPDATE paket_siparisleri SET fatura_tckn_maske=$2 WHERE id=$1', [s.id, tk.maske]);
    if (Array.isArray(h.kalemler)) s.kalemler = h.kalemler;   // Sammelkasse: basketItems je İlan
    const testHost = HOST.testHostMu(req);
    if (gw) return gatewayBaslat(req, res, gw, s, h, { ip, tckn: tk?.tckn || null, testHost });
    let r;
    try {
      r = await iyzico.checkoutFormBaslat(cfg, s, { id: req.user.musteri_no || `U${req.user.id}`, ad: req.user.ad, soyad: req.user.soyad,
        email: req.user.email, telefon: req.user.phone, ip }, { testHost });
    } catch (e) { r = { ok: false, hata: e.name === 'TimeoutError' ? 'zaman aşımı' : e.message }; }
    if (!r.ok) {
      await PS.basarisizIsaretle(s.id, 'iyzico_baslatilamadi', { kod: r.kod, mesaj: String(r.hata || '').slice(0, 200) });
      return res.status(502).json({ hata: 'Ödeme sayfası şu an açılamadı. Lütfen daha sonra tekrar deneyin.', siparis_no: s.siparis_no });
    }
    await query(`UPDATE paket_siparisleri SET iyzico_token=$2, iyzico_conversation_id=$3, updated_at=now() WHERE id=$1`, [s.id, r.token, s.siparis_no]);
    await PS.olay(pool, s.id, 'iyzico_baslatildi', { mod: cfg.mod, tokenExpireTime: r.tokenExpireTime || null });
    res.status(201).json({ siparis_no: s.siparis_no, odeme_url: r.paymentPageUrl, toplam: Number(s.toplam), sandbox: cfg.sandbox });
  } catch (e) {
    if (e instanceof PS.SiparisHata) return res.status(e.status).json({ hata: e.message, ...e.ek });   // auch SuperHata (Unterklasse)
    console.error('[odeme] baslat', e.message); res.status(500).json({ hata: 'İşlem yapılamadı' });
  }
}
// Fix 12: Bestellung der Startaktion anlegen und sofort verbuchen (Süper setzen bzw. Kontingent öffnen).
// Kennzeichen paket_siparisleri.kampanya, saglayici und saglayici_mod 'kampanya' (Fix 13), fatura_durum 'yok'. Kein Gateway-Aufruf.
async function kampanyaBaslat(req, res, h, b) {
  const fatura = PS.faturaKontrol(req.user, b.fatura || {}, { kampanya: true });
  const ip = istemciIp(req);
  const kaynak = appIstemci(req) ? 'app' : req.girisKapsam ? 'web_baglanti' : 'web';   // Fix 13: 0-TL-Aktion auch aus der App
  const s = await PS.olustur(req.user, h, fatura, { ip, userAgent: req.headers['user-agent'], kaynak, mod: 'kampanya' });
  const v = await PS.kampanyaTamamla(s.id);
  if (v.art !== 'verbucht') {
    await PS.basarisizIsaretle(s.id, 'kampanya_uygulanamadi', { art: v.art });
    return res.status(409).json({ hata: 'Kampanya uygulanamadı. Lütfen tekrar deneyin.', siparis_no: s.siparis_no });
  }
  res.status(201).json({ siparis_no: s.siparis_no, odeme_url: null, kampanya: true, toplam: 0 });
}

// Paket 26-G: Zahlung beim Gateway anlegen. Fehler des Gateways zur T.C. gehen als Feldfehler an die Kasse.
async function gatewayBaslat(req, res, gw, s, h, opt) {
  await query(`UPDATE paket_siparisleri SET saglayici=$2, updated_at=now() WHERE id=$1`, [s.id, GW.SAGLAYICI]);
  s.saglayici = GW.SAGLAYICI;
  const user = (await query('SELECT id, efatura_mukellef FROM users WHERE id=$1', [req.user.id])).rows[0] || req.user;
  const r = await GW.odemeBaslat(gw, s, h, user, opt);
  if (!r.ok) {
    // 422: alle Fehler des Gateways (hatalar: [{hata, alan}], ohne Texte/Personendaten) in den Sipariş-Verlauf und ins Log
    const hatalar = Array.isArray(r.hatalar) ? r.hatalar : [];
    await PS.basarisizIsaretle(s.id, 'gateway_baslatilamadi', { kod: r.kod || null, status: r.status || null, alan: r.alan || null, hatalar,
      ...(r.aciklama ? { aciklama: r.aciklama } : {}) });   // tutar_kurali: verständliche Erklärung für den Admin
    const tcknHata = [r, ...hatalar].some((x) => x.alan === 'tckn' || x.alan === 'alici.tckn' || /tckn/.test(String(x.kod || x.hata || '')));
    if (tcknHata) {
      const zorunlu = [r.kod, ...hatalar.map((x) => x.hata)].includes('earsiv_grenze_tckn');
      return res.status(400).json({ hata: zorunlu ? PS.TCKN_ZORUNLU : PS.TCKN_GECERSIZ, alanlar: ['tckn'], siparis_no: s.siparis_no });
    }
    console.error('[odeme] gateway baslat', s.siparis_no, r.status, r.kod, hatalar.map((x) => `${x.hata}@${x.alan}`).join(',') || '');
    return res.status(502).json({ hata: 'Ödeme sayfası şu an açılamadı. Lütfen daha sonra tekrar deneyin.', siparis_no: s.siparis_no });
  }
  await query(`UPDATE paket_siparisleri SET gateway_odeme_id=$2, updated_at=now() WHERE id=$1`, [s.id, r.odeme_id]);
  await PS.olay(pool, s.id, 'gateway_baslatildi', { mod: gw.mod, odeme_id: r.odeme_id, token_bitis: r.token_bitis, tekrar: r.tekrar, tckn: !!opt.tckn });
  res.status(201).json({ siparis_no: s.siparis_no, odeme_url: r.odeme_url, toplam: Number(s.toplam), sandbox: gw.mod !== 'live' });
}

router.post('/paket/baslat', authMiddleware, (req, res) => odemeBaslat(req, res, PS.hesapla));

// iyzico schickt den Käufer per POST (application/x-www-form-urlencoded, Feld token) hierher.
// Der Token selbst sagt nichts: maßgeblich ist allein die Server-Abfrage bei iyzico.
router.post('/iyzico-callback', express.urlencoded({ extended: false, limit: '20kb' }), async (req, res) => {
  const token = String(req.body?.token || '').trim();
  const zuruck = (no) => res.redirect(303, SONUC_URL(no, testRueck(req)));
  try {
    if (!/^[A-Za-z0-9-]{8,200}$/.test(token)) return zuruck(null);
    // Zuordnung über die EIGENE Tabelle (Lehre Cankartim: conversationId-Echo ist unzuverlässig)
    const s = (await query('SELECT * FROM paket_siparisleri WHERE iyzico_token=$1', [token])).rows[0];
    if (!s) { console.warn('[odeme] callback: unbekanntes Token'); return zuruck(null); }
    await PS.olay(pool, s.id, 'callback', { ip: istemciIp(req) });
    const cfg = await iyzico.ayar().catch(() => null);
    if (!cfg) { await PS.olay(pool, s.id, 'callback_ayar_yok', {}); return zuruck(s.siparis_no); }
    let d;
    try { d = await iyzico.checkoutFormSorgula(cfg, token, s.siparis_no); }
    catch (e) { await PS.olay(pool, s.id, 'sorgu_hata', { mesaj: String(e.message).slice(0, 200) }); return zuruck(s.siparis_no); }
    const ozet = { status: d.status, paymentStatus: d.paymentStatus || null, fraudStatus: d.fraudStatus ?? null, paymentId: d.paymentId || null,
      paidPrice: d.paidPrice ?? null, basketId: d.basketId || null, errorCode: d.errorCode || null, errorMessage: d.errorMessage ? String(d.errorMessage).slice(0, 200) : null };
    await PS.olay(pool, s.id, 'sorgu', ozet);
    if (d.status !== 'success') { await PS.basarisizIsaretle(s.id, 'iyzico_sorgu_basarisiz', ozet); return zuruck(s.siparis_no); }
    if (d.paymentStatus !== 'SUCCESS') { await PS.basarisizIsaretle(s.id, 'odeme_basarisiz', ozet); return zuruck(s.siparis_no); }
    // Abgleich: Token, Bestellnummer, Betrag, Währung; Betrugsprüfung muss bestanden sein
    const fehler = [];
    if (d.token && d.token !== token) fehler.push('token');
    if (d.basketId && d.basketId !== s.siparis_no) fehler.push('basketId');
    if (Math.abs(Number(d.paidPrice ?? d.price) - Number(s.toplam)) > 0.009) fehler.push('tutar');
    if (d.currency && d.currency !== 'TRY') fehler.push('para_birimi');
    if (fehler.length) { await PS.olay(pool, s.id, 'uyusmazlik', { fehler, ...ozet, not: 'Ödeme başarılı görünüyor ama eşleşmiyor — manuel kontrol' }); return zuruck(s.siparis_no); }
    if (Number(d.fraudStatus) !== 1) { await PS.olay(pool, s.id, 'fraud_inceleme', ozet); return zuruck(s.siparis_no); }
    const tx = Array.isArray(d.itemTransactions) ? d.itemTransactions[0] : null;
    // Sammelkasse: alle paymentTransactionIds festhalten (Teil-İade je Zeile später)
    if (Array.isArray(d.itemTransactions) && d.itemTransactions.length > 1)
      await PS.olay(pool, s.id, 'item_transactions', { liste: d.itemTransactions.map((x) => ({ itemId: x.itemId, paymentTransactionId: String(x.paymentTransactionId || ''), paidPrice: x.paidPrice })) });
    const v = await PS.odendiIsaretle(s.id, { paymentId: d.paymentId, paymentTxId: tx?.paymentTransactionId ? String(tx.paymentTransactionId) : null,
      paidPrice: d.paidPrice ?? d.price, taksit: d.installment || null, paymentStatus: d.paymentStatus });
    if (v.art === 'verbucht') console.log(`[odeme] ${s.siparis_no} bezahlt (${cfg.mod})`);
    return zuruck(s.siparis_no);
  } catch (e) {
    console.error('[odeme] callback', e.message);
    return zuruck(null);
  }
});

// Kundenansicht der Bestellung: bei Süper İlan zusätzlich das aktuelle Bitiş-Datum des İlans bzw. das Ende des Kontingents
const SIPARIS_SQL = `SELECT s.*,
    (SELECT CASE WHEN ${require('../lib/superIlan').superSql('i')} THEN i.boost_bitis END FROM ilanlar i WHERE i.id=s.ilan_id) AS super_boost_bitis,
    (SELECT k.bitis FROM super_kontingent k WHERE k.siparis_id=s.id AND k.iptal_at IS NULL) AS super_kontingent_bitis,
    -- E2/E4 (Fix 8a): aktuelle einheitliche İlan-Nummer (ilan_no) für die Anzeige in der UI-Sprache (Feld urun)
    (SELECT i.ilan_no FROM ilanlar i WHERE i.id=s.ilan_id) AS ilan_no_guncel
  FROM paket_siparisleri s`;

const _sonSorgu = new Map();
router.get('/siparis/:no', authMiddleware, async (req, res) => {
  const no = String(req.params.no || '');
  if (!/^KB-\d{6,}$/.test(no)) return res.status(404).json({ hata: 'Sipariş bulunamadı' });
  await PS.suresiDolanlar().catch(() => {});
  let s = (await query(`${SIPARIS_SQL} WHERE s.siparis_no=$1 AND s.user_id=$2`, [no, req.user.id])).rows[0];
  if (!s) return res.status(404).json({ hata: 'Sipariş bulunamadı' });
  // Paket 26-G: Webhook noch nicht da → einmal beim Gateway nachfragen (höchstens alle 3 s je Bestellung)
  if (s.durum === 'beklemede' && s.gateway_odeme_id && Date.now() - (_sonSorgu.get(s.id) || 0) > 3000) {
    _sonSorgu.set(s.id, Date.now()); if (_sonSorgu.size > 500) _sonSorgu.clear();
    await GW.esitle(s);
    s = (await query(`${SIPARIS_SQL} WHERE s.id=$1`, [s.id])).rows[0];
  }
  if (s.kalem_tipi === 'super_sepet') s.kalemler = (await query(`SELECT sk.*, (SELECT i.ilan_no FROM ilanlar i WHERE i.id=sk.ilan_id) AS ilan_no_guncel
    FROM siparis_kalemleri sk WHERE sk.siparis_id=$1 ORDER BY sk.sira`, [s.id])).rows;
  res.json(PS.kundeGorunum(s));
});

// Etappe 2: eigene Belege des Kunden. ?tur=makbuz → Ödeme makbuzu (nur bezahlt), sonst Sipariş özeti. Keine Rechnung.
router.get('/siparis/:no/pdf', authMiddleware, async (req, res) => {
  try {
    const no = String(req.params.no || '');
    const s = /^KB-\d{6,}$/.test(no) ? (await query('SELECT * FROM paket_siparisleri WHERE siparis_no=$1 AND user_id=$2', [no, req.user.id])).rows[0] : null;
    if (!s) return res.status(404).json({ hata: 'Sipariş bulunamadı' });
    const makbuz = req.query.tur === 'makbuz';
    if (makbuz && !['odendi', 'iade'].includes(s.durum)) return res.status(409).json({ hata: 'Makbuz yalnız ödenmiş siparişler için' });
    const belge = require('../lib/belgeHtml');
    const buf = await require('../lib/pdfMotoru').htmlPdf(makbuz ? belge.odemeMakbuzuHtml(s) : belge.siparisOzetiHtml(s));
    res.setHeader('Content-Type', 'application/pdf'); res.setHeader('Content-Disposition', `inline; filename="${makbuz ? 'makbuz' : 'siparis'}-${s.siparis_no}.pdf"`);
    res.setHeader('Cache-Control', 'no-store'); res.end(buf);
  } catch (e) { console.error('[odeme] pdf', e.message); res.status(e.status === 503 ? 503 : 500).json({ hata: 'PDF oluşturulamadı' }); }
});
// Rechnungs-PDF (amtliches PDF aus KolayBi, lokal gespeichert)
router.get('/siparis/:no/fatura', authMiddleware, async (req, res) => {
  const no = String(req.params.no || '');
  const s = /^KB-\d{6,}$/.test(no) ? (await query('SELECT siparis_no, fatura_pdf_yol FROM paket_siparisleri WHERE siparis_no=$1 AND user_id=$2', [no, req.user.id])).rows[0] : null;
  if (!s?.fatura_pdf_yol || !require('fs').existsSync(s.fatura_pdf_yol)) return res.status(404).json({ hata: 'Fatura henüz hazır değil' });
  res.setHeader('Content-Type', 'application/pdf'); res.setHeader('Content-Disposition', `inline; filename="fatura-${s.siparis_no}.pdf"`);
  res.setHeader('Cache-Control', 'no-store'); res.sendFile(s.fatura_pdf_yol);
});

router.get('/siparislerim', authMiddleware, async (req, res) => {
  await PS.suresiDolanlar().catch(() => {});
  const { rows } = await query(`${SIPARIS_SQL} WHERE s.user_id=$1 ORDER BY s.id DESC LIMIT 20`, [req.user.id]);
  // Fix-Paket 2 (Punkt 17): je Bestellung, ob der Kunde stornieren kann (Betrag, Abzug, Frist) und Stand einer İade
  const ek = await require('../lib/musteriIptal').listeyeEkle(rows).catch(() => rows.map((r) => ({ r, iptal: null, iade: null })));
  // Fix 24: İade talebi (ungenutztes Paket, 14 Tage) je Bestellung
  const talep = await require('../lib/caymaHakki').listeyeEkle(rows).catch(() => new Map());
  res.json(ek.map(({ r, iptal, iade }) => ({ ...PS.kundeGorunum(r), iptal, iade_talebi: talep.get(r.id) || null,
    // Fix 3 (Punkt 10): kismi = Teil-İade (Rechnung bleibt, iade belgesi separat) → SPA kennzeichnet Fatura-Knopf
    iade: iade ? { durum: iade.durum, odeme_durum: iade.odeme_durum, tutar: Number(iade.tutar), kaynak: iade.kaynak || 'admin', created_at: iade.created_at,
      kismi: Number(iade.tutar) < Number(r.odenen_tutar || r.toplam) - 0.005 } : null })));
});

// Fix-Paket 2 (Punkt 17): Kunde storniert eine bezahlte Bestellung selbst (Body {sebep, not?, onay:true})
router.post('/siparis/:no/iptal', authMiddleware, async (req, res) => {
  const MI = require('../lib/musteriIptal');
  try {
    const r = await MI.iptalEt({ siparisNo: req.params.no, userId: req.user.id, gerekce: req.body?.sebep, not: req.body?.not,
      onay: req.body?.onay === true, ip: istemciIp(req), userAgent: req.headers['user-agent'] || null });
    res.json(r);
  } catch (e) {
    if (e instanceof MI.IptalHata) return res.status(e.status).json({ hata: e.message, kod: e.kod });
    console.error('[odeme] iptal', e.message); res.status(500).json({ hata: 'İptal başlatılamadı' });
  }
});

// Fix 24: Antrag „İade talep et“ für ein noch nicht gestartetes Paket binnen 14 Tagen (Body {not?, onay:true}).
// Nur Antrag + Admin-Vermerk, keine automatische Auszahlung.
router.post('/siparis/:no/iade-talebi', authMiddleware, async (req, res) => {
  const CY = require('../lib/caymaHakki');
  try {
    res.status(201).json(await CY.talepOlustur({ siparisNo: req.params.no, userId: req.user.id, not: req.body?.not, onay: req.body?.onay === true,
      ip: istemciIp(req), userAgent: req.headers['user-agent'] || null }));
  } catch (e) {
    if (e instanceof CY.TalepHata) return res.status(e.status).json({ hata: e.message, kod: e.kod });
    console.error('[odeme] iade-talebi', e.message); res.status(500).json({ hata: 'İade talebi gönderilemedi' });
  }
});

module.exports = router;
module.exports.odemeBaslat = odemeBaslat;   // Süper İlan (routes/super.js) nutzt denselben Weg
