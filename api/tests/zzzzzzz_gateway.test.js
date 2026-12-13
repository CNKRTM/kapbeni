// ════════════════════════════════════════════════════════════════════════════
//  Paket 26-G (08.12.2026): Anbindung an das CNKRT-Zahlungs-Gateway – gegen eine lokale Attrappe.
//  v1.102.1: Attrappe nach den verbindlichen Antworten des Gateway-Betreibers (uebergabe/37-gateway-antworten.md):
//  Webhook-Rumpf flach {olay_id, olay, odeme_id, siparis_no, zaman, …}, Signatur über die rohen Bytes mit dem Pfad
//  der konfigurierten Webhook-URL, keine Ereignis-Id im Header; Zeilenregeln (ad/kod/aciklama, tutar je Zeile),
//  Kupon-Rundung odenen_tutar = round((Σ netto×adet − indirim_netto)×1,2), 422 mit `hatalar`, durum-Werte
//  beklemede|basarili|basarisiz|tutar_hatali|iade_kismi|iade, iadeler[] im GET.
//  Läuft NUR gegen eine zweite API-Instanz mit Test-Schlüsseln (nie die echten):
//    KAPBENI_TEST_INSTANZ=1 API_PORT=3911 KAPBENI_GATEWAY_MOD=test
//    KAPBENI_GATEWAY_BASE_URL=http://127.0.0.1:3915/api/odeme-gateway/kapbeni/v1
//    KAPBENI_GATEWAY_KEY_ID/SECRET/WEBHOOK_SECRET = Zufallswerte (gleiche Werte für diesen Test)
//    TEST_API=http://127.0.0.1:3911/api  node --test tests/zzzzzzz_gateway.test.js
//  Ohne diese Umgebung wird der Test übersprungen (die reinen Rechen-/Namensprüfungen laufen immer).
//  Nur Testkonten (Elif 78, Vergleich 15), nie users.id=1. Räumt alles ab, was er anlegt.
// ════════════════════════════════════════════════════════════════════════════
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const fs = require('fs');
const crypto = require('crypto');
const { api, tokenFuer, q, pool, BASIS } = require('./_hilfe');

const AKTIV = process.env.KAPBENI_GATEWAY_BASE_URL?.startsWith('http://127.0.0.1:3915') && process.env.KAPBENI_GATEWAY_SECRET && !BASIS.includes(':3001');
const opts = { skip: AKTIV ? false : 'nur mit Test-Instanz + Gateway-Attrappe' };

const U1 = 78, U2 = 15;
const ONAY = { mesafeli_satis: true, on_bilgilendirme: true, cayma_feragat: true };   // Fix 24: Pflicht-Haken Cayma
const FATURA = { ad_soyad: 'Test Alıcı', adres: 'Test Mah. Deneme Sok. No:1', il: 'Eskişehir', ilce: 'Odunpazarı' };
const YOL = '/api/odeme-gateway/kapbeni/v1';
const WH_YOL = '/api/odeme/gateway-webhook';
const WH = BASIS.replace(/\/api$/, '') + WH_YOL;
const START = new Date();

let t1, t2, p349, p12k, pName, pKodListe, kuponId, tcVorher, kimlikVorher;
const siparisler = [];   // eigene siparis_no
const nonces = [];
const bekle = (ms) => new Promise((r) => setTimeout(r, ms));

// ── TCKN-Hilfen (gültige Prüfziffer, erfunden) ───────────────────────────────
function tcknBau(n9) {
  const d = String(n9).split('').map(Number);
  const d10 = ((d[0] + d[2] + d[4] + d[6] + d[8]) * 7 - (d[1] + d[3] + d[5] + d[7])) % 10;
  const d10p = (d10 + 10) % 10;
  const d11 = (d.reduce((a, b) => a + b, 0) + d10p) % 10;
  return d.join('') + d10p + d11;
}
const TC_OK = tcknBau('123456780');
const TC_ANDERS = tcknBau('234567891');
const TC_GW_ABLEHNUNG = tcknBau('345678912');   // die Attrappe lehnt diese Nummer ab (422)

// ── Gateway-Regeln wie im Gateway-Code (PL:196-238, BE:347-406, geld.ts:305-332) ─────────────
const VRE = /(\d{1,4}[./-]\d{1,2}[./-]\d{1,4})|(\d{5,})|(#\s*\d+)/;
const kr = (v) => { const s = String(v).replace(',', '.'); if (!/^\d+(\.\d{1,2})?$/.test(s)) return NaN; return Math.round(Number(s) * 100); };
const b20 = (n) => Math.floor((n * 12 + 5) / 10);
function gwPruefe(body) {
  const h = []; const e = (hata, alan) => h.push({ hata, alan, mesaj: { tr: hata, de: hata, en: hata } });
  const k = Array.isArray(body.kalem) ? body.kalem : [];
  if (!k.length) e('kalem_bos', 'kalem');
  let netto = 0;
  k.forEach((z, i) => {
    const ad = typeof z.ad === 'string' ? z.ad.replace(/\s+/g, ' ').trim() : '';
    const n = Array.from(ad).length;
    if (n < 2 || n > 120) e('ad_uzunluk', `kalem[${i}].ad`); else if (VRE.test(ad)) e('ad_degisken', `kalem[${i}].ad`);
    if (!/^[A-Z0-9_-]{2,40}$/.test(String(z.kod || '').trim())) e('kod_gecersiz', `kalem[${i}].kod`);
    if (/KODLISTE/i.test(ad)) e('kod_izinsiz', `kalem[${i}].kod`);   // Attrappe: simulierte Kod-Liste
    if (z.aciklama != null && Array.from(String(z.aciklama)).length > 200) e('aciklama_uzun', `kalem[${i}].aciklama`);
    const adet = z.adet ?? 1; const nk = kr(z.netto);
    if (!(nk > 0)) e('tutar_format', `kalem[${i}].netto`);
    if (kr(z.tutar) !== b20(nk * adet)) e('tutar_uyusmuyor', `kalem[${i}].tutar`);
    if ((z.kdv ?? 20) !== 20) e('kdv_gecersiz', `kalem[${i}].kdv`);
    netto += nk * adet;
  });
  let ind = 0;
  if (body.kupon) {
    if (!String(body.kupon.kod || '').trim()) e('kupon_gecersiz', 'kupon.kod');
    ind = kr(body.kupon.indirim_netto);
    if (!(ind >= 0 && ind < netto)) e('kupon_gecersiz', 'odenen_tutar');
  }
  if (kr(body.odenen_tutar) !== b20(netto - ind)) e('tutar_uyusmuyor', 'odenen_tutar');
  return h;
}

// ── Gateway-Attrappe ─────────────────────────────────────────────────────────
const sha = (b) => crypto.createHash('sha256').update(b || '').digest('hex');
const imza = (sec, ts, n, m, p, b) => crypto.createHmac('sha256', sec).update(`${ts}\n${n}\n${m}\n${p}\n${sha(b)}`).digest('hex');
const mock = { anfragen: [], zahlungen: new Map(), n: 0, server: null, iadeModus: 'tamam' };
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n');

function mockStart() {
  mock.server = http.createServer((req, res) => {
    const teile = [];
    req.on('data', (c) => teile.push(c));
    req.on('end', () => {
      const roh = Buffer.concat(teile).toString('utf8');
      const pfad = req.url;   // wie das Gateway: req.url inkl. Query
      const h = req.headers;
      const ok = h['x-kb-key-id'] === process.env.KAPBENI_GATEWAY_KEY_ID
        && h['x-kb-signature'] === imza(process.env.KAPBENI_GATEWAY_SECRET, h['x-kb-timestamp'], h['x-kb-nonce'], req.method, pfad, roh)
        && Math.abs(Date.now() / 1000 - Number(h['x-kb-timestamp'])) <= 300 && /^[0-9a-f-]{36}$/.test(h['x-kb-nonce']);
      const body = roh ? JSON.parse(roh) : null;
      mock.anfragen.push({ method: req.method, pfad, body, imzaOk: ok });
      const send = (st, o, ct = 'application/json') => { res.writeHead(st, { 'Content-Type': ct }); res.end(Buffer.isBuffer(o) ? o : JSON.stringify(o)); };
      if (!ok) return send(401, { hata: 'imza_gecersiz', mesaj: { tr: 'İmza geçersiz' } });
      if (!pfad.startsWith(YOL)) return send(404, { hata: 'yok' });
      const alt = pfad.slice(YOL.length);
      if (req.method === 'GET' && alt === '/odeme/ping') return send(200, { ok: true, mod: 'test', aktif: true });
      if (req.method === 'POST' && alt === '/odeme') {
        if (body.alici?.tckn === TC_GW_ABLEHNUNG) return send(422, { hata: 'tckn_gecersiz', alan: 'alici.tckn', mesaj: { tr: 'TCKN geçersiz' }, hatalar: [{ hata: 'tckn_gecersiz', alan: 'alici.tckn' }] });
        if (body.alici?.tur === 'bireysel' && Number(body.odenen_tutar) >= 10000 && !body.alici.tckn)
          return send(422, { hata: 'earsiv_grenze_tckn', alan: 'alici.tckn', mesaj: { tr: 'TCKN gerekli' } });
        const hatalar = gwPruefe(body);
        if (hatalar.length) return send(422, { hata: hatalar[0].hata, alan: hatalar[0].alan, mesaj: hatalar[0].mesaj, hatalar });
        const id = 'gwtest_' + (++mock.n) + '_' + crypto.randomBytes(3).toString('hex');
        mock.zahlungen.set(id, { durum: 'beklemede', body, iadeler: [], fatura: { durum: 'yok', no: null, ettn: null, tip: null, tarih: null, simulasyon: true, hata: null } });
        return send(201, { odeme_id: id, odeme_url: `https://sandbox-mock.invalid/odeme/${id}`, token_bitis: new Date(Date.now() + 1800e3).toISOString(), mod: 'test' });
      }
      let m = alt.match(/^\/odeme\/([^/]+)$/);
      if (req.method === 'GET' && m) {
        const z = mock.zahlungen.get(m[1]); if (!z) return send(404, { hata: 'bulunamadi' });
        return send(200, { odeme_id: m[1], siparis_no: z.body.siparis_no, mod: 'test', durum: z.durum, odenen_tutar: z.body.odenen_tutar,
          iyzico_payment_id: z.durum === 'beklemede' ? null : 'pm_' + m[1], iade_tutar: z.iade_tutar || '0.00', fatura: z.fatura, iadeler: z.iadeler });
      }
      m = alt.match(/^\/odeme\/([^/]+)\/fatura\.pdf$/);
      if (req.method === 'GET' && m) return mock.zahlungen.has(m[1]) ? send(200, PDF, 'application/pdf') : send(404, { hata: 'bulunamadi' });
      m = alt.match(/^\/odeme\/([^/]+)\/iade$/);
      if (req.method === 'POST' && m) {
        // v1.102.2: Antworten wie Nachtrag 37 (dienst.ts 222–284). mock.iadeModus: tamam (200) | hata (502 iade_hata,
        // Eintrag durum hata) | durum409 (409 iade_durum) | kopuk (Eintrag tamam, Verbindung bricht vor der Antwort ab)
        // | isleniyor (nur für den Rückfall-Abgleich). Gleiche iade_ref → 200 mit gespeichertem durum und tekrar:true.
        // v1.102.3: tutar422 (422 iade_tutar), yavas (hata nach 400 ms, für den Parallel-Test); Betragsregel wie im Gateway:
        // je Aufruf tutar ≤ bezahlt − Σ erfolgreiche İade, sonst 422; schon voll erstattet → 409.
        const z = mock.zahlungen.get(m[1]); if (!z) return send(404, { hata: 'bulunamadi' });
        const modus = mock.iadeModus;
        const r409 = () => send(409, { hata: 'iade_durum', mesaj: { tr: 'Bu ödeme iade edilemez.', de: '…', en: '…' } });
        const r422 = () => send(422, { hata: 'iade_tutar', alan: 'tutar', mesaj: { tr: 'İade tutarı kalan tutarı aşıyor.', de: '…', en: '…' } });
        if (modus === 'durum409') return r409();
        // Wie im Gateway (27-gateway-bau-cnkrt.md): gleiche iade_ref liefert die gespeicherte Antwort, auch nach voller İade
        const vorher = body.iade_ref ? z.iadeler.find((x) => x.iade_ref === body.iade_ref) : null;
        if (vorher) return send(200, { iade_id: vorher.iade_id, durum: vorher.durum, aksiyon: vorher.aksiyon, belge: vorher.belge, tekrar: true });
        if (z.durum === 'iade') return r409();
        if (modus === 'tutar422') return r422();
        const tamamSum = z.iadeler.filter((x) => x.durum === 'tamam').reduce((a, x) => a + kr(x.tutar), 0);
        if (kr(body.tutar) > kr(z.body.odenen_tutar) - tamamSum) return r422();
        if (modus === 'yavas') {
          const iade = { iade_id: 'iade_' + crypto.randomBytes(4).toString('hex'), iade_ref: body.iade_ref, tutar: body.tutar, aksiyon: 'cancel', belge: 'yok', durum: 'hata', zaman: new Date().toISOString() };
          z.iadeler.push(iade);
          return setTimeout(() => send(502, { hata: 'iade_hata', iade_id: iade.iade_id, mesaj: { tr: 'İade ödeme sisteminde başarısız oldu.' } }), 400);
        }
        const durum = modus === 'hata' ? 'hata' : modus === 'isleniyor' ? 'isleniyor' : 'tamam';
        const iade = { iade_id: 'iade_' + crypto.randomBytes(4).toString('hex'), iade_ref: body.iade_ref, tutar: body.tutar, aksiyon: 'cancel', belge: 'e_arsiv_iptal', durum, zaman: new Date().toISOString() };
        z.iadeler.push(iade);
        if (durum === 'tamam') { z.durum = 'iade'; z.iade_tutar = body.tutar; }
        if (modus === 'hata') return send(502, { hata: 'iade_hata', iade_id: iade.iade_id, mesaj: { tr: 'İade ödeme sisteminde başarısız oldu.', de: '…', en: '…' } });
        if (modus === 'kopuk') { req.socket.destroy(); return; }
        return send(200, { iade_id: iade.iade_id, durum, aksiyon: iade.aksiyon, belge: iade.belge });
      }
      return send(404, { hata: 'yok' });
    });
  });
  return new Promise((r) => mock.server.listen(3915, '127.0.0.1', r));
}

// ── Webhook senden (signiert wie das Gateway: WH:22-47, HM:75-122) ──────────
async function webhookRoh(roh, { ts, nonce, secret, sig, yol, keyId } = {}) {
  ts = ts || String(Math.floor(Date.now() / 1000));
  nonce = nonce || crypto.randomUUID();
  nonces.push(nonce);
  const headers = { 'Content-Type': 'application/json', 'X-KB-Timestamp': ts, 'X-KB-Nonce': nonce,
    'X-KB-Signature': sig || imza(secret || process.env.KAPBENI_GATEWAY_WEBHOOK_SECRET, ts, nonce, 'POST', yol || WH_YOL, roh) };
  if (keyId !== null) headers['X-KB-Key-Id'] = keyId || process.env.KAPBENI_GATEWAY_KEY_ID;
  const t0 = Date.now();
  const r = await fetch(WH, { method: 'POST', headers, body: roh });
  let body; try { body = await r.json(); } catch { body = null; }
  return { status: r.status, body, nonce, ms: Date.now() - t0 };
}
/** Flacher Rumpf {olay_id, olay, odeme_id, siparis_no, zaman, …felder} wie WH:22. */
const webhook = (olay, s, felder = {}, o = {}) => webhookRoh(JSON.stringify({ olay_id: o.olayId || crypto.randomUUID(), olay,
  odeme_id: s?.gateway_odeme_id ?? o.odemeId, siparis_no: s?.siparis_no ?? o.siparisNo, zaman: new Date().toISOString(), ...felder }), o);
const sip = async (no) => (await q('SELECT * FROM paket_siparisleri WHERE siparis_no=$1', [no])).rows[0];
const letzteAnfrage = (alt) => [...mock.anfragen].reverse().find((a) => a.pfad === YOL + alt);
const olaylar = async (sid) => (await q('SELECT olay, detay FROM siparis_olaylari WHERE siparis_id=$1 ORDER BY id', [sid])).rows;

async function baslat(token, body) {
  // Kassensperre „höchstens 5 Bestellungen je 30 min“: eigene Testbestellungen zählen dafür nicht mit
  if (siparisler.length) await q("UPDATE paket_siparisleri SET created_at = created_at - interval '31 minutes' WHERE siparis_no = ANY($1) AND created_at > now() - interval '30 minutes'", [siparisler]);
  const r = await api('POST', '/odeme/paket/baslat', { token, body: { fatura: FATURA, onaylar: ONAY, ...body } });
  if (r.body?.siparis_no) siparisler.push(r.body.siparis_no);
  return r;
}

async function aufraeumen() {
  const ids = (await q('SELECT id, abonelik_id, fatura_pdf_yol FROM paket_siparisleri WHERE siparis_no = ANY($1)', [siparisler])).rows;
  const sIds = ids.map((r) => r.id);
  if (sIds.length) {
    await q('DELETE FROM gateway_olaylari WHERE siparis_id = ANY($1) OR siparis_no = ANY($2)', [sIds, siparisler]);
    await q('DELETE FROM siparis_iadeleri WHERE siparis_id = ANY($1)', [sIds]);
    await q('UPDATE abonelikler SET siparis_id=NULL WHERE siparis_id = ANY($1)', [sIds]);
    await q('DELETE FROM paket_siparisleri WHERE id = ANY($1)', [sIds]);
    const ab = ids.map((r) => r.abonelik_id).filter(Boolean);
    if (ab.length) await q('DELETE FROM abonelikler WHERE id = ANY($1)', [ab]);
    for (const r of ids) if (r.fatura_pdf_yol) try { fs.unlinkSync(r.fatura_pdf_yol); } catch { /* schon weg */ }
  }
  await q("DELETE FROM gateway_olaylari WHERE created_at >= $1 AND (odeme_id LIKE 'gwtest_%' OR odeme_id='gw_unbekannt' OR siparis_no='KB-999999999' OR odeme_id IS NULL)", [START]);
  await q('DELETE FROM gateway_cagrilari WHERE created_at >= $1', [START]);
  if (nonces.length) await q('DELETE FROM gateway_nonce WHERE nonce = ANY($1)', [nonces.map((n) => n.toLowerCase())]);
  if (kuponId) { await q('DELETE FROM kupon_kullanimlari WHERE kupon_id=$1', [kuponId]); await q('DELETE FROM paket_kuponlari WHERE id=$1', [kuponId]); }
  for (const p of [p349, p12k, pName, pKodListe]) if (p) await q('DELETE FROM paketler WHERE id=$1', [p]);
}

test.before(async () => {
  if (!AKTIV) return;
  await mockStart();
  t1 = await tokenFuer(U1); t2 = await tokenFuer(U2);
  tcVorher = (await q('SELECT tc_hmac FROM users WHERE id=$1', [U2])).rows[0].tc_hmac;
  // Kimlik-Pflicht (Paket 26-K): beide Testkonten für die Dauer des Tests als geprüft markieren, danach zurück
  kimlikVorher = (await q('SELECT id, tc_dogrulama_durumu FROM users WHERE id = ANY($1) AND test_verisi', [[U1, U2]])).rows;
  await q("UPDATE users SET tc_dogrulama_durumu='dogrulandi' WHERE id = ANY($1) AND test_verisi", [[U1, U2]]);
  const paket = async (isim, fiyat, kdvDahil) => (await q(`INSERT INTO paketler (isim, fiyat, ilan_hakki, sure_gun, hesap_tipi, aktif, kdv_orani, fiyat_kdv_dahil)
    VALUES ($1, $2, 1, 30, 'bireysel', true, 20, $3) RETURNING id`, [isim, fiyat, kdvDahil])).rows[0].id;
  p349 = await paket('TEST 26-G netto', 349, false);
  p12k = await paket('TEST 26-G buyuk', 12000, true);
  pName = await paket('TEST 26-G  Süper 7-14-30 gün   #12 Paket 1234567', 349, false);
  pKodListe = await paket('TEST 26-G KODLISTE', 349, false);
  kuponId = (await q(`INSERT INTO paket_kuponlari (kod, indirim_tipi, indirim_degeri, kullanim_limiti, aktif, kapsam, test_verisi)
    VALUES ('GW26GTEST10','yuzde',10,10,true,ARRAY['paket'],true) RETURNING id`)).rows[0].id;
});
test.after(async () => {
  if (AKTIV) {
    await bekle(300);   // Hintergrund-PDF abwarten
    await aufraeumen();
    await q('UPDATE users SET tc_hmac=$2 WHERE id=$1', [U2, tcVorher]);
    for (const k of kimlikVorher || []) await q('UPDATE users SET tc_dogrulama_durumu=$2 WHERE id=$1', [k.id, k.tc_dogrulama_durumu]);
    await new Promise((r) => mock.server.close(r));
  }
  await pool.end();
});

// ── Reine Rechen- und Namensprüfungen (ohne Netz) ────────────────────────────
test('Kupon-Rundung: 547,00 − 54,70 → 590,76 (Regel 1), Zeilen vor Kupon; Gegenbeispiel Summe gerundeter Bruttozeilen', async () => {
  const GW = require('../src/lib/gateway');
  const KDV = require('../src/lib/kdv');
  const cfg = { mod: 'test', returnOrigin: 'https://kapbeni.com' };
  const satirlar = [['VITRIN_7', 'Vitrin 7 gün', 4900], ['ONE_CIKAR', 'Öne çıkarma', 14900], ['ILAN_GOLD', 'İlan paketi Gold', 34900]]
    .map(([kod, ad, n]) => ({ kod, ad, netto_kurus: n, kdv_orani: 20, ...KDV.satir(n / 100) }));
  const b = KDV.belge(satirlar, { indirimNettoKurus: 5470 });
  assert.deepStrictEqual([b.netto_toplam_kurus, b.matrah_kurus, b.kdv_kurus, b.toplam_kurus], [54700, 49230, 9846, 59076]);
  const s = { siparis_no: 'KB-TEST-000001', kupon_kodu: ' KAPBENI10 ', toplam: KDV.tl(b.toplam_kurus), tur: 'bireysel', user_id: U2, fatura_ad_soyad: 'T', fatura_eposta: 't@test.kapbeni.com' };
  const h = { kalemler: satirlar, indirim_netto: 54.70, netto_toplam: 547 };
  const g = GW.odemePayload(cfg, s, h, null, { ip: '127.0.0.1' });
  assert.deepStrictEqual(g.kalem.map((k) => [k.kod, k.netto, k.tutar]), [['VITRIN_7', '49.00', '58.80'], ['ONE_CIKAR', '149.00', '178.80'], ['ILAN_GOLD', '349.00', '418.80']]);
  assert.deepStrictEqual(g.kupon, { kod: 'KAPBENI10', indirim_netto: '54.70' });
  assert.strictEqual(g.odenen_tutar, '590.76');
  assert.strictEqual(GW.odenenKurus(g.kalem, 5470), 59076);
  assert.deepStrictEqual(gwPruefe(g), [], 'Attrappe (Gateway-Regeln) nimmt den Rumpf an');
  // Gegenbeispiel: 10,02 + 10,02 netto, Rabatt 0,05 → Regel 1 = 23,99; Σ Bruttozeilen − Brutto-Rabatt wäre 23,98
  const z = [KDV.satir(10.02), KDV.satir(10.02)];
  assert.strictEqual(z.reduce((a, x) => a + x.tutar_kurus, 0) - Math.round(5 * 1.2), 2398);
  assert.strictEqual(GW.odenenKurus([{ netto: '10.02' }, { netto: '10.02' }], 5), 2399);
  assert.strictEqual(KDV.belge(z, { indirimNettoKurus: 5 }).toplam_kurus, 2399, 'Kap-Beni-Rechnung folgt Regel 1');
  // Alle Listenpreise (brutto, ohne Kupon) erfüllen die Zeilenregel tutar = round(netto × 1,2)
  for (const p of [50, 150, 380, 680, 1000, 475, 900, 2125, 4000, 7500, 418.8]) {
    const n = KDV.kurus(Math.round((p / 1.2) * 100) / 100);
    assert.strictEqual(GW.brutto20(n), KDV.kurus(p), `Preis ${p}`);
  }
});

test('Paketnamen: ad 2–120 ohne Datumsmuster/≥5 Ziffern/#12, kod ^[A-Z0-9_-]{2,40}$, aciklama ≤ 200', async () => {
  const GW = require('../src/lib/gateway');
  const F = (v) => GW.kalemAd(v);
  assert.deepStrictEqual(F('Süper 30 gün'), { ad: 'Süper 30 gün', ek: null });
  assert.deepStrictEqual(F("Kap Beni 10'lu Paket"), { ad: "Kap Beni 10'lu Paket", ek: null });
  assert.strictEqual(F('Süper 7-14-30 gün').ad, 'Süper 7 14 30 gün');
  assert.strictEqual(F('Destek 24/7/365').ad, 'Destek 24 7 365');
  assert.strictEqual(F('Tarih 12.05.2026 paketi').ad, 'Tarih 12 05 2026 paketi');
  assert.strictEqual(F('Paket #12').ad, 'Paket No 12');
  assert.deepStrictEqual(F('İlan 123456 Paket'), { ad: 'İlan Paket', ek: '123456' });
  assert.strictEqual(F('  a\t\n b  ').ad, 'a b');
  assert.strictEqual(F('x').ad, 'Kap Beni hizmeti');
  assert.strictEqual(F('12345').ad, 'Kap Beni hizmeti');
  const lang = F('Ä'.repeat(150) + ' 7-14').ad;
  assert.strictEqual(Array.from(lang).length, 120);
  assert.strictEqual(Array.from(F('😀'.repeat(130)).ad).length, 120, 'Codepoints, nicht UTF-16');
  assert.strictEqual(F('7-14 ve 30/60').ad, '7-14 ve 30/60', 'zweiteilige Muster bleiben');
  for (const v of ['Süper 7-14-30 gün', '24/7/365', '#  7 Paket', 'Nr 99999 x', '1.2.3.4.5.6']) assert.ok(!VRE.test(F(v).ad), v);
  assert.strictEqual(GW.kalemKodTemiz('paket_ç 1'), 'PAKET_C_1');
  assert.strictEqual(GW.kalemKodTemiz('süper-ilan.7gün'), 'SUPER-ILAN_7GUN');
  assert.strictEqual(GW.kalemKodTemiz('x'), 'KAPBENI');
  assert.strictEqual(GW.kalemKodTemiz('A'.repeat(50)).length, 40);
  assert.strictEqual(Array.from(GW.kalemAciklama('ü'.repeat(250), '123456')).length, 200);
  assert.strictEqual(GW.kalemAciklama(null, '123456'), 'Ref: 123456');
  assert.strictEqual(GW.kalemAciklama(null, null), null);
});

test('Webhook-Pfad: pathname+search der konfigurierten URL bzw. Pfad wie angekommen', async () => {
  const GW = require('../src/lib/gateway');
  assert.deepStrictEqual(GW.webhookYollari({ webhookUrl: 'https://kapbeni.com/api/odeme/gateway-webhook' }, '/api/odeme/gateway-webhook'), ['/api/odeme/gateway-webhook']);
  assert.deepStrictEqual(GW.webhookYollari({ webhookUrl: 'https://kapbeni.com/api/odeme/gateway-webhook?k=1' }, '/api/odeme/gateway-webhook?k=1'), ['/api/odeme/gateway-webhook?k=1']);
  assert.deepStrictEqual(GW.webhookYollari({ webhookUrl: 'https://kapbeni.com/x/Gateway-Webhook/' }, '/api/odeme/gateway-webhook'), ['/x/Gateway-Webhook/', '/api/odeme/gateway-webhook']);
});

// ── Gegen Instanz + Attrappe ─────────────────────────────────────────────────
test('config meldet Gateway + TCKN-Grenze; Ping signiert', opts, async () => {
  const c = await api('GET', '/odeme/config');
  assert.strictEqual(c.status, 200); assert.strictEqual(c.body.aktif, true);
  assert.strictEqual(c.body.saglayici, 'cankartim_gateway'); assert.strictEqual(c.body.tckn_grenze, 10000);
  const GW = require('../src/lib/gateway');
  const cfg = await GW.ayar();
  assert.ok(cfg); assert.strictEqual(cfg.mod, 'test');
  assert.match(await GW.ping(cfg), /Ping başarılı · gateway modu test/);
  assert.strictEqual(letzteAnfrage('/odeme/ping').imzaOk, true);
});

let A, B;
test('POST /odeme: Süper-30-Preis 349 TL netto → Zeile 349.00 / 418.80, ohne Kupon; Attrappe prüft alle Regeln', opts, async () => {
  const r = await baslat(t1, { paket_id: p349 });
  assert.strictEqual(r.status, 201, JSON.stringify(r.body));
  assert.match(r.body.odeme_url, /^https:\/\/sandbox-mock\.invalid\/odeme\//); assert.strictEqual(r.body.sandbox, true);
  A = r.body.siparis_no;
  const a = letzteAnfrage('/odeme');
  assert.strictEqual(a.imzaOk, true);
  assert.strictEqual(a.body.siparis_no, A); assert.strictEqual(a.body.mod, 'test');
  assert.deepStrictEqual(a.body.kalem.map((k) => [k.kod, k.netto, k.tutar, k.kdv, k.adet]), [[`PAKET_${p349}`, '349.00', '418.80', 20, 1]]);
  assert.strictEqual(a.body.kupon, null); assert.strictEqual(a.body.odenen_tutar, '418.80'); assert.strictEqual(a.body.para_birimi, 'TRY');
  assert.strictEqual(a.body.alici.tur, 'bireysel'); assert.strictEqual(a.body.alici.tckn, null);
  assert.strictEqual(a.body.alici.ad_soyad, FATURA.ad_soyad); assert.strictEqual(a.body.musteri_ref, `u_${U1}`);
  assert.match(a.body.donus_url, new RegExp(`/api/odeme/donus\\?siparis=${A}$`));
  const s = await sip(A);
  assert.strictEqual(s.saglayici, 'cankartim_gateway'); assert.ok(s.gateway_odeme_id.startsWith('gwtest_')); assert.strictEqual(s.durum, 'beklemede');
  const d = await fetch(`${BASIS}/odeme/donus?siparis=${A}`, { redirect: 'manual' });
  assert.strictEqual(d.status, 303);
});

test('POST /odeme mit Kupon: Zeile vor Kupon, kupon.indirim_netto, odenen_tutar = round((349 − 34,90) × 1,2)', opts, async () => {
  const r = await baslat(t1, { paket_id: p349, kupon_kodu: 'gw26gtest10' });
  assert.strictEqual(r.status, 201, JSON.stringify(r.body));
  B = r.body.siparis_no;
  const a = letzteAnfrage('/odeme');
  assert.deepStrictEqual(a.body.kalem.map((k) => [k.netto, k.tutar]), [['349.00', '418.80']]);
  assert.deepStrictEqual(a.body.kupon, { kod: 'GW26GTEST10', indirim_netto: '34.90' });
  assert.strictEqual(a.body.odenen_tutar, '376.92');
  assert.strictEqual(Number((await sip(B)).toplam), 376.92);
});

test('Paketname mit Datumsmuster, #12 und langer Nummer wird angepasst und angenommen', opts, async () => {
  const r = await baslat(t1, { paket_id: pName });
  assert.strictEqual(r.status, 201, JSON.stringify(r.body));
  const k = letzteAnfrage('/odeme').body.kalem[0];
  assert.ok(!VRE.test(k.ad), k.ad);
  assert.match(k.ad, /Süper 7 14 30 gün No 12 Paket/);
  assert.match(k.aciklama, /Ref: 1234567/);
});

test('422 mit hatalar: Bestellung basarisiz, alle Fehler in Verlauf und Aufrufprotokoll, Kunde bekommt die bekannte Meldung', opts, async () => {
  const r = await baslat(t1, { paket_id: pKodListe });
  assert.strictEqual(r.status, 502);
  assert.strictEqual(r.body.hata, 'Ödeme sayfası şu an açılamadı. Lütfen daha sonra tekrar deneyin.');
  const s = await sip(r.body.siparis_no);
  assert.deepStrictEqual([s.durum, s.durum_sebebi], ['basarisiz', 'gateway_baslatilamadi']);
  const o = (await olaylar(s.id)).find((x) => x.olay === 'basarisiz');
  assert.deepStrictEqual(o.detay.hatalar, [{ hata: 'kod_izinsiz', alan: 'kalem[0].kod' }]);
  const c = (await q("SELECT status, hata FROM gateway_cagrilari WHERE yol LIKE '%/odeme' AND created_at >= $1 ORDER BY id DESC LIMIT 1", [START])).rows[0];
  assert.strictEqual(c.status, 422); assert.match(c.hata, /kod_izinsiz@kalem\[0\]\.kod/);
});

let C;
test('K4: ab 10.000 TL nach Kupon T.C./YKN Pflicht, Prüfziffer, Abgleich mit Kimlik, Gateway-Ablehnung', opts, async () => {
  let r = await baslat(t2, { paket_id: p12k });
  assert.strictEqual(r.status, 400); assert.deepStrictEqual(r.body.alanlar, ['tckn']);
  assert.strictEqual(r.body.hata, 'Bu tutardaki faturalar için T.C. kimlik no / YKN gereklidir.');
  r = await baslat(t2, { paket_id: p12k, fatura: { ...FATURA, tckn: '12345678901' } });
  assert.strictEqual(r.status, 400); assert.strictEqual(r.body.hata, 'T.C. kimlik no / YKN geçerli değil.');
  const TD = require('../src/services/tcDogrulama');
  await q('UPDATE users SET tc_hmac=$2 WHERE id=$1', [U2, TD.hmac(TC_ANDERS)]);
  r = await baslat(t2, { paket_id: p12k, fatura: { ...FATURA, tckn: TC_OK } });
  assert.strictEqual(r.status, 400); assert.strictEqual(r.body.hata, 'Bu numara kimlik doğrulamandaki numarayla eşleşmiyor.');
  await q('UPDATE users SET tc_hmac=$2 WHERE id=$1', [U2, tcVorher]);
  r = await baslat(t2, { paket_id: p12k, fatura: { ...FATURA, tckn: TC_OK } });
  assert.strictEqual(r.status, 201, JSON.stringify(r.body));
  C = r.body.siparis_no;
  assert.strictEqual(letzteAnfrage('/odeme').body.alici.tckn, TC_OK);
  const s = await sip(C);
  assert.strictEqual(s.fatura_tckn_maske, '*********' + TC_OK.slice(-2));
  assert.ok(!JSON.stringify(s).includes(TC_OK), 'TCKN darf nicht im Klartext gespeichert sein');
  r = await baslat(t2, { paket_id: p12k, fatura: { ...FATURA, tckn: TC_GW_ABLEHNUNG } });
  assert.strictEqual(r.status, 400); assert.deepStrictEqual(r.body.alanlar, ['tckn']);
  assert.strictEqual((await sip(r.body.siparis_no)).durum, 'basarisiz');
  assert.strictEqual((await api('GET', `/odeme/paket/onizleme?paket_id=${p349}`, { token: t2 })).status, 200);
});

test('Webhook-Sicherheit: ohne Signatur/Key-Id, falsches Secret, Zeitfenster, falsche Signatur → 401; rohe Bytes; Nonce', opts, async () => {
  const s = await sip(A);
  const roh = JSON.stringify({ olay_id: crypto.randomUUID(), olay: 'odeme.basarili', odeme_id: s.gateway_odeme_id, siparis_no: A, zaman: new Date().toISOString(), odenen_tutar: '418.80', iyzico_payment_id: 'pm1' });
  assert.strictEqual((await fetch(WH, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: roh })).status, 401);
  assert.strictEqual((await webhookRoh(roh, { keyId: null })).status, 401, 'Key-Id fehlt');
  assert.strictEqual((await webhookRoh(roh, { keyId: 'fremd' })).status, 401, 'fremde Key-Id');
  assert.strictEqual((await webhookRoh(roh, { secret: 'falsch' })).status, 401);
  assert.strictEqual((await webhookRoh(roh, { secret: process.env.KAPBENI_GATEWAY_SECRET })).status, 401, 'Secret der Gegenrichtung gilt nicht');
  assert.strictEqual((await webhookRoh(roh, { ts: String(Math.floor(Date.now() / 1000) - 400) })).status, 401);
  assert.strictEqual((await webhookRoh(roh, { sig: 'ab'.repeat(32) })).status, 401);
  assert.strictEqual((await webhookRoh(roh, { yol: '/odeme/gateway-webhook' })).status, 401, 'Pfad ohne /api');
  assert.strictEqual((await webhookRoh(roh, { nonce: 'kein-uuid' })).status, 401);
  // Signatur über die Bytes, nicht über neu serialisiertes JSON: Leerraum und Schlüsselreihenfolge bleiben wie gesendet
  const rohAnders = roh.replace('{', '{ ').replace(/,/g, ' ,\n ');
  const ts0 = String(Math.floor(Date.now() / 1000)), n0 = crypto.randomUUID();
  assert.strictEqual((await webhookRoh(rohAnders, { ts: ts0, nonce: n0, sig: imza(process.env.KAPBENI_GATEWAY_WEBHOOK_SECRET, ts0, n0, 'POST', WH_YOL, roh) })).status, 401,
    'Signatur über umformatiertes JSON gilt nicht');
  assert.strictEqual((await sip(A)).durum, 'beklemede');
  const ok = await webhookRoh(rohAnders);
  assert.strictEqual(ok.status, 200, JSON.stringify(ok.body));
  assert.ok(ok.ms < 5000, `Antwort in ${ok.ms} ms`);
  assert.strictEqual((await webhookRoh(rohAnders, { nonce: ok.nonce })).status, 409);   // gleicher Nonce (Replay)
  const nochmal = await webhookRoh(rohAnders);                                            // gleiche olay_id, neuer Nonce = Gateway-Wiederholung
  assert.strictEqual(nochmal.status, 200); assert.strictEqual(nochmal.body.tekrar, true);
  const n = await sip(A);
  assert.strictEqual(n.durum, 'odendi'); assert.ok(n.abonelik_id, 'Abo angelegt');
  assert.strictEqual((await q('SELECT count(*)::int n FROM abonelikler WHERE siparis_id=$1', [n.id])).rows[0].n, 1);
});

test('odeme.basarili mit falschem Betrag verbucht nicht; richtiger Betrag dann schon', opts, async () => {
  const s = await sip(B);
  const r = await webhook('odeme.basarili', s, { odenen_tutar: '418.80', iyzico_payment_id: 'pmB' });
  assert.strictEqual(r.status, 200);
  assert.strictEqual((await sip(B)).durum, 'beklemede');
  const e = (await q('SELECT durum, hata FROM gateway_olaylari WHERE odeme_id=$1 ORDER BY id DESC LIMIT 1', [s.gateway_odeme_id])).rows[0];
  assert.deepStrictEqual([e.durum, e.hata], ['hata', 'tutar_uyusmuyor']);
  await webhook('odeme.basarili', s, { odenen_tutar: '376.92', iyzico_payment_id: 'pmB' });
  const n = await sip(B);
  assert.strictEqual(n.durum, 'odendi');
  assert.strictEqual((await q('SELECT durum FROM kupon_kullanimlari WHERE siparis_id=$1', [n.id])).rows[0].durum, 'kullanildi');
});

test('fatura.hazir: schnelle 2xx, Rechnungsdaten sofort, PDF im Hintergrund, Mail an Testkonto übersprungen', opts, async () => {
  const s = await sip(A);
  const r = await webhook('fatura.hazir', s, { no: 'KBT2026000000001', ettn: crypto.randomUUID(), tip: 'e_arsiv', tarih: '2026-12-08', simulasyon: true,
    matrah: '349.00', kdv: '69.80', toplam: '418.80', indirim_netto: '0.00', zeilen: [] });
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  assert.ok(r.ms < 3000, `Antwort in ${r.ms} ms`);
  let n = await sip(A);
  assert.strictEqual(n.fatura_no, 'KBT2026000000001'); assert.strictEqual(n.fatura_tipi, 'e_arsiv'); assert.strictEqual(n.fatura_durum, 'olusturuldu');
  for (let i = 0; i < 40 && !n.fatura_pdf_yol; i++) { await bekle(100); n = await sip(A); }
  assert.ok(n.fatura_pdf_yol && fs.readFileSync(n.fatura_pdf_yol).subarray(0, 4).toString() === '%PDF');
  assert.strictEqual(letzteAnfrage(`/odeme/${s.gateway_odeme_id}/fatura.pdf`).imzaOk, true);
  let ol = []; for (let i = 0; i < 20 && !ol.includes('fatura_mail_atlandi'); i++) { await bekle(100); ol = (await olaylar(n.id)).map((x) => x.olay); }
  assert.ok(ol.includes('fatura_pdf_alindi')); assert.ok(ol.includes('fatura_mail_atlandi'));
  const pdf = await fetch(`${BASIS}/odeme/siparis/${A}/fatura`, { headers: { Authorization: `Bearer ${t1}` } });
  assert.strictEqual(pdf.status, 200);
});

// ── İade nach den verbindlichen Antworten (Nachtrag 37, v1.102.2) ────────────
const zaehle = async (sid, ad) => (await olaylar(sid)).filter((x) => x.olay === ad).length;
const iadeZeile = async (sid) => (await q('SELECT * FROM siparis_iadeleri WHERE siparis_id=$1', [sid])).rows[0];
/** Neue bezahlte Testbestellung (Süper-30-Preis 418,80) ohne Mail an die Testadresse. */
async function bezahlt() {
  const r = await baslat(t1, { paket_id: p349 });
  assert.strictEqual(r.status, 201, JSON.stringify(r.body));
  const s = await sip(r.body.siparis_no);
  assert.strictEqual((await webhook('odeme.basarili', s, { odenen_tutar: '418.80', iyzico_payment_id: 'pm_' + s.id })).status, 200);
  await q('UPDATE paket_siparisleri SET fatura_eposta=NULL WHERE id=$1', [s.id]);
  const n = await sip(r.body.siparis_no);
  assert.strictEqual(n.durum, 'odendi');
  return n;
}

test('İade 200 tamam: sofort erstattet, aksiyon/belge abgelegt; iade.tamam danach idempotent; fatura.iptal schließt ab', opts, async () => {
  mock.iadeModus = 'tamam';
  await q('UPDATE paket_siparisleri SET fatura_eposta=NULL WHERE siparis_no=$1', [A]);
  const IADE = require('../src/lib/iade');
  let i = await IADE.uygula(A, { sebep: 'buyer_request', aciklama: 'Test 200 tamam' });
  const s = await sip(A);
  const a = letzteAnfrage(`/odeme/${s.gateway_odeme_id}/iade`);
  assert.strictEqual(a.imzaOk, true);
  assert.deepStrictEqual([a.body.tutar, a.body.sebep, a.body.iade_ref], ['418.80', 'buyer_request', `KB-IADE-${i.id}`]);
  assert.deepStrictEqual([i.odeme_durum, i.hak_durum, i.odeme_aksiyon, i.belge_aksiyon, i.belge_durum, i.gateway_belge, i.odeme_hata],
    ['basarili', 'basarili', 'cancel', 'e_arsiv_iptal', 'bekliyor', 'e_arsiv_iptal', null]);
  assert.match(i.gateway_iade_id, /^iade_/);
  assert.strictEqual(s.durum, 'iade');
  assert.strictEqual((await q('SELECT durum FROM abonelikler WHERE id=$1', [s.abonelik_id])).rows[0].durum, 'iade');
  // Das Gateway schickt danach iade.tamam (DI:281) → keine zweite Buchung, kein zweites Ereignis
  const w = await webhook('iade.tamam', s, { iade_id: i.gateway_iade_id, iade_ref: `KB-IADE-${i.id}`, tutar: '418.80', aksiyon: 'cancel', belge: 'e_arsiv_iptal' });
  assert.strictEqual(w.status, 200);
  assert.strictEqual(await zaehle(s.id, 'iade_odeme_basarili'), 1);
  assert.strictEqual(await zaehle(s.id, 'iade_hak_geri_alindi'), 1);
  assert.strictEqual((await webhook('fatura.iptal', s, { no: 'KBT2026000000001', ettn: 'x' })).status, 200);
  i = await iadeZeile(s.id);
  assert.deepStrictEqual([i.belge_durum, i.durum], ['basarili', 'tamamlandi']);
  assert.strictEqual((await sip(A)).fatura_durum, 'iptal');
  // Erneuter Aufruf (Admin klickt nochmals): fertig, kein Gateway-Aufruf
  const n = mock.anfragen.length;
  assert.strictEqual((await IADE.uygula(A, {})).durum, 'tamamlandi');
  assert.strictEqual(mock.anfragen.length, n);
});

test('İade ohne Antwort (Verbindung weg) → bekliyor; Tekrar dene mit gleicher iade_ref → 200 tekrar:true tamam, genau eine Rücknahme', opts, async () => {
  mock.iadeModus = 'kopuk';
  await q('UPDATE paket_siparisleri SET fatura_eposta=NULL WHERE siparis_no=$1', [B]);
  const IADE = require('../src/lib/iade');
  let i = await IADE.uygula(B, { sebep: 'other', aciklama: 'Test tekrar' });
  const s = await sip(B);
  assert.deepStrictEqual([i.odeme_durum, i.hak_durum, i.durum], ['bekliyor', 'bekliyor', 'isleniyor']);
  assert.match(i.odeme_hata, new RegExp(`aynı iade_ref \\(KB-IADE-${i.id}\\)`));
  assert.strictEqual(s.durum, 'odendi', 'nichts als erstattet markiert');
  assert.strictEqual((await q('SELECT durum FROM kupon_kullanimlari WHERE siparis_id=$1', [s.id])).rows[0].durum, 'kullanildi');
  mock.iadeModus = 'tamam';
  i = await IADE.uygula(B, {});
  const a = letzteAnfrage(`/odeme/${s.gateway_odeme_id}/iade`);
  assert.strictEqual(a.body.iade_ref, `KB-IADE-${i.id}`, 'gleiche iade_ref');
  assert.strictEqual(mock.zahlungen.get(s.gateway_odeme_id).iadeler.length, 1, 'Gateway hat nur einen Eintrag');
  assert.deepStrictEqual([i.odeme_durum, i.hak_durum, i.durum], ['basarili', 'basarili', 'tamamlandi']);
  assert.strictEqual((await sip(B)).durum, 'iade');
  assert.strictEqual((await q('SELECT durum FROM kupon_kullanimlari WHERE siparis_id=$1', [s.id])).rows[0].durum, 'iade');
  const ol = await olaylar(s.id);
  assert.strictEqual(ol.filter((x) => x.olay === 'iade_odeme_basarili').length, 1);
  assert.strictEqual(ol.find((x) => x.olay === 'iade_odeme_basarili').detay.tekrar, true);
  assert.strictEqual(ol.filter((x) => x.olay === 'iade_hak_geri_alindi').length, 1);
  // Nachzügler iade.tamam ändert nichts mehr
  await webhook('iade.tamam', s, { iade_id: i.gateway_iade_id, iade_ref: `KB-IADE-${i.id}`, tutar: '376.92', aksiyon: 'cancel', belge: 'e_arsiv_iptal' });
  assert.strictEqual(await zaehle(s.id, 'iade_odeme_basarili'), 1);
});

let E;
test('İade 502 iade_hata: als fehlgeschlagen gespeichert, nichts erstattet, Admin-Hinweis; iade.hata idempotent; gleiche iade_ref → 200 tekrar hata; stilles Tekrar/ohne Häkchen abgelehnt', opts, async () => {
  mock.iadeModus = 'hata';
  const s = await bezahlt(); E = s.siparis_no;
  const IADE = require('../src/lib/iade');
  let i = await IADE.uygula(E, { sebep: 'buyer_request', aciklama: 'Test 502' });
  assert.deepStrictEqual([i.odeme_durum, i.hak_durum, i.durum], ['hata', 'bekliyor', 'hata']);
  assert.match(i.gateway_iade_id, /^iade_/, 'iade_id aus der 502-Antwort gespeichert');
  assert.match(i.odeme_hata, /iade_hata — İade ödeme sisteminde başarısız oldu\. Hiçbir tutar iade edilmiş sayılmadı\./);
  let n = await sip(E);
  assert.strictEqual(n.durum, 'odendi');
  assert.notStrictEqual((await q('SELECT durum FROM abonelikler WHERE id=$1', [n.abonelik_id])).rows[0].durum, 'iade');
  const c = (await q("SELECT status, hata FROM gateway_cagrilari WHERE yol LIKE '%/iade' AND created_at >= $1 ORDER BY id DESC LIMIT 1", [START])).rows[0];
  assert.deepStrictEqual([c.status, c.hata], [502, 'iade_hata']);
  // Webhook iade.hata kommt gleichzeitig → kein zweites Ereignis, nichts erstattet
  assert.strictEqual((await webhook('iade.hata', s, { iade_id: i.gateway_iade_id, kod: 'iade_hata', mesaj: { tr: 'İade ödeme sisteminde başarısız oldu.' } })).status, 200);
  assert.strictEqual(await zaehle(s.id, 'iade_odeme_hata'), 1);
  const d = await require('../src/lib/gateway').adminDurum();
  const h = d.iade_hata.find((x) => x.siparis_no === E);
  assert.ok(h, 'Admin-Kachel listet die gescheiterte İade');
  assert.strictEqual(h.iade_ref, `KB-IADE-${i.id}`);
  // v1.102.3: gleiche iade_ref → 200 {durum:"hata", tekrar:true} (Status 200!) wird als Fehler gewertet, nicht als Erfolg
  mock.iadeModus = 'tamam';
  const GW = require('../src/lib/gateway');
  const rt = await GW.iadeBaslat(await GW.ayar(), s, i);
  assert.deepStrictEqual([rt.status, rt.sonuc, rt.ok, rt.tekrar, rt.durum], [200, 'hata', false, true, 'hata']);
  assert.strictEqual(letzteAnfrage(`/odeme/${s.gateway_odeme_id}/iade`).body.iade_ref, `KB-IADE-${i.id}`);
  assert.strictEqual(mock.zahlungen.get(s.gateway_odeme_id).iadeler.length, 1, 'gleiche ref → kein neuer Versuch beim Gateway');
  // Stilles „Tekrar dene“ ohne neuen Versuch: abgelehnt, kein Gateway-Aufruf
  let na = mock.anfragen.length;
  await assert.rejects(IADE.uygula(E, {}), (e) => e.status === 409 && /iyzico kontrolü onaylanarak/.test(e.message));
  assert.strictEqual(mock.anfragen.length, na);
  // Ohne Häkchen (auch serverseitig) abgelehnt: 400, nichts gesendet, Referenz unverändert
  await assert.rejects(IADE.uygula(E, { adminId: 3, yeniDeneme: { onay: false, beklenenRef: `KB-IADE-${i.id}`, adminId: 3 } }), (e) => e.status === 400 && /iyzico panelinde kontrol ettim/.test(e.message));
  await assert.rejects(IADE.uygula(E, { adminId: 3, yeniDeneme: { onay: 'true', beklenenRef: `KB-IADE-${i.id}`, adminId: 3 } }), (e) => e.status === 400);
  // Falsche erwartete Referenz (zweiter Tab/veraltete Seite): 409, nichts gesendet
  await assert.rejects(IADE.uygula(E, { adminId: 3, yeniDeneme: { onay: true, beklenenRef: `KB-IADE-${i.id}-2`, adminId: 3 } }), (e) => e.status === 409);
  assert.strictEqual(mock.anfragen.length, na);
  i = await iadeZeile(s.id);
  // Fix 4: iade_ref steht schon nach dem ersten Versuch (gesendete Referenz), unverändert durch die Ablehnungen
  assert.deepStrictEqual([i.odeme_durum, i.iade_ref, i.deneme_sira], ['hata', `KB-IADE-${i.id}`, 1]);
  assert.strictEqual(await zaehle(s.id, 'iade_tekrar_onay'), 0);
  n = await sip(E);
  assert.strictEqual(n.durum, 'odendi');
  // Abgleich ändert nichts (iadeler[].durum hata, hier schon hata)
  await require('../src/lib/gateway').esitle(n);
  assert.strictEqual((await iadeZeile(s.id)).odeme_durum, 'hata');
});

let F;
test('İade 409 iade_durum: klare Meldung, kein Statuswechsel (neuer Vorgang zurückgenommen, bestehender unverändert)', opts, async () => {
  mock.iadeModus = 'durum409';
  const s = await bezahlt(); F = s.siparis_no;
  const IADE = require('../src/lib/iade');
  await assert.rejects(IADE.uygula(F, { sebep: 'buyer_request' }), (e) => e.status === 409 && /iade_durum/.test(e.message) && /hiçbir değişiklik yapılmadı/.test(e.message));
  assert.strictEqual(await iadeZeile(s.id), undefined, 'kein İade-Vorgang bleibt stehen');
  const n = await sip(F);
  assert.deepStrictEqual([n.durum, n.durum_sebebi], ['odendi', s.durum_sebebi]);
  assert.strictEqual(await zaehle(s.id, 'iade_reddedildi'), 1);
  // Bestehender (gescheiterter) Vorgang, bestätigter neuer Versuch KB-IADE-<id>-2 → 409: Status bleibt hata, nur die Meldung wechselt
  const vorher = await iadeZeile((await sip(E)).id);
  await assert.rejects(IADE.uygula(E, { adminId: 3, yeniDeneme: { onay: true, beklenenRef: `KB-IADE-${vorher.id}`, adminId: 3 } }),
    (e) => e.status === 409 && /iade_durum/.test(e.message));
  const nachher = await iadeZeile((await sip(E)).id);
  assert.deepStrictEqual([nachher.odeme_durum, nachher.hak_durum, nachher.durum], [vorher.odeme_durum, vorher.hak_durum, vorher.durum]);
  assert.strictEqual(nachher.iade_ref, `KB-IADE-${vorher.id}-2`);
  assert.match(nachher.odeme_hata, /iade_durum/);
  assert.strictEqual((await sip(E)).durum, 'odendi');
  const d409 = (await q('SELECT * FROM siparis_iade_denemeleri WHERE iade_id=$1 ORDER BY id', [vorher.id])).rows;
  assert.deepStrictEqual(d409.map((x) => [x.iade_ref, x.sonuc]), [[`KB-IADE-${vorher.id}`, 'hata'], [`KB-IADE-${vorher.id}-2`, 'reddedildi']]);
  assert.strictEqual(d409[1].http_status, 409);
  assert.strictEqual(d409[1].onay_admin_id, 3); assert.ok(d409[1].onay_at);
  mock.iadeModus = 'tamam';
});

test('Tekrar dene (v1.102.3): 422 iade_tutar → klare Meldung, nichts geändert; Versuch mit eigener Referenz protokolliert', opts, async () => {
  const IADE = require('../src/lib/iade');
  const s = await sip(E);
  const vorher = await iadeZeile(s.id);
  assert.strictEqual(vorher.iade_ref, `KB-IADE-${vorher.id}-2`);
  mock.iadeModus = 'tutar422';
  await assert.rejects(IADE.uygula(E, { adminId: 3, yeniDeneme: { onay: true, beklenenRef: `KB-IADE-${vorher.id}-2`, adminId: 3 } }),
    (e) => e.status === 422 && /iade_tutar/.test(e.message) && /iyzico panelini kontrol edin/.test(e.message));
  assert.strictEqual(letzteAnfrage(`/odeme/${s.gateway_odeme_id}/iade`).body.iade_ref, `KB-IADE-${vorher.id}-3`);
  const nachher = await iadeZeile(s.id);
  assert.deepStrictEqual([nachher.odeme_durum, nachher.hak_durum, nachher.durum, nachher.iade_ref], ['hata', 'bekliyor', 'hata', `KB-IADE-${vorher.id}-3`]);
  assert.strictEqual((await sip(E)).durum, 'odendi');
  const d = (await q('SELECT sonuc, http_status, kod FROM siparis_iade_denemeleri WHERE iade_id=$1 ORDER BY id DESC LIMIT 1', [vorher.id])).rows[0];
  assert.deepStrictEqual([d.sonuc, d.http_status, d.kod], ['tutar', 422, 'iade_tutar']);
  mock.iadeModus = 'tamam';
});

test('Tekrar dene (v1.102.3): hata → neuer Versuch -2 → tamam; Häkchen mit Admin-Id/Zeit; Verlauf je Versuch; danach kein weiterer Versuch', opts, async () => {
  const IADE = require('../src/lib/iade');
  mock.iadeModus = 'hata';
  const s = await bezahlt();
  let i = await IADE.uygula(s.siparis_no, { sebep: 'buyer_request', aciklama: 'Test tekrar -2', adminId: 3 });
  assert.deepStrictEqual([i.odeme_durum, i.durum], ['hata', 'hata']);
  mock.iadeModus = 'tamam';
  const t0 = new Date(Date.now() - 1000);
  i = await IADE.uygula(s.siparis_no, { adminId: 3, yeniDeneme: { onay: true, beklenenRef: `KB-IADE-${i.id}`, adminId: 3 } });
  const a = letzteAnfrage(`/odeme/${s.gateway_odeme_id}/iade`);
  assert.deepStrictEqual([a.body.iade_ref, a.body.tutar, a.imzaOk], [`KB-IADE-${i.id}-2`, '418.80', true]);
  assert.deepStrictEqual([i.odeme_durum, i.hak_durum, i.iade_ref, i.deneme_sira, i.odeme_hata], ['basarili', 'basarili', `KB-IADE-${i.id}-2`, 2, null]);
  const n = await sip(s.siparis_no);
  assert.strictEqual(n.durum, 'iade');
  assert.strictEqual((await q('SELECT durum FROM abonelikler WHERE id=$1', [n.abonelik_id])).rows[0].durum, 'iade');
  const z = mock.zahlungen.get(s.gateway_odeme_id);
  assert.deepStrictEqual(z.iadeler.map((x) => [x.iade_ref, x.durum]), [[`KB-IADE-${i.id}`, 'hata'], [`KB-IADE-${i.id}-2`, 'tamam']]);
  const d = (await q('SELECT * FROM siparis_iade_denemeleri WHERE iade_id=$1 ORDER BY id', [i.id])).rows;
  assert.deepStrictEqual(d.map((x) => [x.sira, x.iade_ref, x.sonuc, x.http_status]), [[1, `KB-IADE-${i.id}`, 'hata', 502], [2, `KB-IADE-${i.id}-2`, 'tamam', 200]]);
  assert.deepStrictEqual([d[0].admin_id, d[0].onay_admin_id, d[0].onay_at], [3, null, null]);
  assert.deepStrictEqual([d[1].admin_id, d[1].onay_admin_id], [3, 3]);
  assert.ok(d[1].onay_at >= t0 && d[1].onay_metni === 'iyzico panelinde kontrol ettim, iade yapılmamış');
  const ol = (await olaylar(s.id)).filter((x) => x.olay === 'iade_tekrar_onay');
  assert.strictEqual(ol.length, 1);
  assert.deepStrictEqual([ol[0].detay.admin_id, ol[0].detay.eski_ref, ol[0].detay.yeni_ref], [3, `KB-IADE-${i.id}`, `KB-IADE-${i.id}-2`]);
  assert.strictEqual(await zaehle(s.id, 'iade_hak_geri_alindi'), 1);
  // iade.tamam-Webhook zur neuen Referenz ist idempotent; Nachzügler iade.hata zur alten Referenz ändert nichts
  await webhook('iade.tamam', s, { iade_id: i.gateway_iade_id, iade_ref: `KB-IADE-${i.id}-2`, tutar: '418.80', aksiyon: 'cancel', belge: 'e_arsiv_iptal' });
  await webhook('iade.hata', s, { iade_id: z.iadeler[0].iade_id, iade_ref: `KB-IADE-${i.id}`, kod: 'iade_hata' });
  assert.strictEqual((await iadeZeile(s.id)).odeme_durum, 'basarili');
  assert.strictEqual(await zaehle(s.id, 'iade_odeme_basarili'), 1);
  // Kein weiterer Versuch möglich (nicht mehr hata)
  const na = mock.anfragen.length;
  await assert.rejects(IADE.uygula(s.siparis_no, { adminId: 3, yeniDeneme: { onay: true, beklenenRef: `KB-IADE-${i.id}-2`, adminId: 3 } }), (e) => e.status === 409);
  assert.strictEqual(mock.anfragen.length, na);
  // Abgleich: GET iadeler[] mit hata(-1) und tamam(-2) → bleibt erstattet
  await require('../src/lib/gateway').esitle(await sip(s.siparis_no));
  assert.strictEqual((await iadeZeile(s.id)).odeme_durum, 'basarili');
});

test('Tekrar dene (v1.102.3): Doppelklick/parallel → genau ein Gateway-Aufruf, der zweite 409', opts, async () => {
  const IADE = require('../src/lib/iade');
  mock.iadeModus = 'hata';
  const s = await bezahlt();
  const i = await IADE.uygula(s.siparis_no, { sebep: 'buyer_request', aciklama: 'Test parallel' });
  assert.strictEqual(i.odeme_durum, 'hata');
  mock.iadeModus = 'yavas';
  const na = mock.anfragen.length;
  const opt = { adminId: 3, yeniDeneme: { onay: true, beklenenRef: `KB-IADE-${i.id}`, adminId: 3 } };
  const r = await Promise.allSettled([IADE.uygula(s.siparis_no, opt), IADE.uygula(s.siparis_no, opt)]);
  assert.strictEqual(r.filter((x) => x.status === 'fulfilled').length, 1, JSON.stringify(r.map((x) => x.status)));
  const abgelehnt = r.find((x) => x.status === 'rejected');
  assert.strictEqual(abgelehnt.reason.status, 409);
  const gesendet = mock.anfragen.slice(na).filter((x) => x.pfad.endsWith('/iade'));
  assert.deepStrictEqual(gesendet.map((x) => x.body.iade_ref), [`KB-IADE-${i.id}-2`]);
  // Derselbe Klick nach dem Ende (veraltete Seite): Referenz passt nicht mehr → 409, nichts gesendet
  await assert.rejects(IADE.uygula(s.siparis_no, opt), (e) => e.status === 409);
  assert.strictEqual(mock.anfragen.slice(na).filter((x) => x.pfad.endsWith('/iade')).length, 1);
  const z = await iadeZeile(s.id);
  assert.deepStrictEqual([z.odeme_durum, z.iade_ref, z.deneme_sira], ['hata', `KB-IADE-${i.id}-2`, 2]);
  assert.strictEqual(await zaehle(s.id, 'iade_tekrar_onay'), 1);
  mock.iadeModus = 'tamam';
});

test('Abgleich (Cron): iadeler[].durum hata → fehlgeschlagen; Zahlung iade ohne Vorgang / iade_kismi → einmal „elle kontrol“, nichts zurückgenommen', opts, async () => {
  const GW = require('../src/lib/gateway');
  const IADE = require('../src/lib/iade');
  // 1) Antwort unklar (isleniyor) → bekliyor; Gateway meldet später hata nur im GET → Cron übernimmt
  mock.iadeModus = 'isleniyor';
  const s = await bezahlt();
  let i = await IADE.uygula(s.siparis_no, { sebep: 'buyer_request' });
  assert.strictEqual(i.odeme_durum, 'bekliyor');
  mock.zahlungen.get(s.gateway_odeme_id).iadeler[0].durum = 'hata';
  await q("UPDATE siparis_iadeleri SET updated_at=now() - interval '11 minutes' WHERE id=$1", [i.id]);
  const o = await GW.cronLauf();
  assert.ok(o.esitlenen >= 1);
  i = await iadeZeile(s.id);
  assert.deepStrictEqual([i.odeme_durum, i.hak_durum, i.durum], ['hata', 'bekliyor', 'hata']);
  assert.strictEqual((await sip(s.siparis_no)).durum, 'odendi');
  // 2) Zahlung beim Gateway „iade“, hier kein Vorgang (F) → einmal manuel_kontrol, Bestellung bleibt bezahlt
  const f = await sip(F);
  const zf = mock.zahlungen.get(f.gateway_odeme_id); zf.durum = 'iade'; zf.iade_tutar = '418.80';
  await GW.esitle(f); await GW.esitle(await sip(F));
  const mk = (await olaylar(f.id)).filter((x) => x.olay === 'manuel_kontrol');
  assert.strictEqual(mk.length, 1); assert.strictEqual(mk[0].detay.anahtar, 'esitle_iade_kayit_yok');
  assert.strictEqual((await sip(F)).durum, 'odendi');
  assert.notStrictEqual((await q('SELECT durum FROM abonelikler WHERE id=$1', [f.abonelik_id])).rows[0].durum, 'iade');
  // 3) A ist voll erstattet (tamamlandi), Gateway zeigt iade_kismi → einmal manuel_kontrol
  const a = await sip(A);
  const za = mock.zahlungen.get(a.gateway_odeme_id); za.durum = 'iade_kismi'; za.iade_tutar = '100.00';
  await GW.esitle(a); await GW.esitle(a);
  const mka = (await olaylar(a.id)).filter((x) => x.olay === 'manuel_kontrol' && x.detay.anahtar === 'esitle_iade_kismi');
  assert.strictEqual(mka.length, 1); assert.strictEqual(mka[0].detay.iade_tutar, '100.00');
  assert.strictEqual((await iadeZeile(a.id)).durum, 'tamamlandi');
  mock.iadeModus = 'tamam';
});

test('odeme.basarisiz (kod odeme_basarisiz), unbekannte Bestellung, unbekanntes Ereignis → je 2xx', opts, async () => {
  const s = await sip(C);
  assert.strictEqual((await webhook('odeme.basarisiz', s, { kod: 'odeme_basarisiz', mesaj: { tr: 'Ödeme başarısız.' }, iyzico_mesaj: 'Kart reddedildi' })).status, 200);
  const n = await sip(C);
  assert.deepStrictEqual([n.durum, n.durum_sebebi], ['basarisiz', 'gateway_odeme_basarisiz']);
  const u = await webhook('odeme.basarili', null, { odenen_tutar: '1.00' }, { odemeId: 'gw_unbekannt', siparisNo: 'KB-999999999' });
  assert.strictEqual(u.status, 200); assert.strictEqual(u.body.uyari, 'siparis_bulunamadi');
  const x = await webhook('baska.olay', await sip(B));
  assert.strictEqual(x.status, 200); assert.strictEqual(x.body.yok_sayildi, true);
});

test('odeme.basarisiz mit kod tutar_uyusmuyor: nichts freischalten, Admin-Hinweis „manuelle Erstattung“', opts, async () => {
  const r = await baslat(t1, { paket_id: p349 });
  assert.strictEqual(r.status, 201);
  const s = await sip(r.body.siparis_no);
  const w = await webhook('odeme.basarisiz', s, { kod: 'tutar_uyusmuyor', mesaj: { tr: 'Tutarlar uyuşmuyor' }, iyzico_payment_id: '23456789' });
  assert.strictEqual(w.status, 200);
  const n = await sip(r.body.siparis_no);
  assert.deepStrictEqual([n.durum, n.durum_sebebi, n.abonelik_id, n.iyzico_payment_id], ['basarisiz', 'gateway_tutar_uyusmuyor', null, '23456789']);
  assert.ok((await olaylar(n.id)).some((x) => x.olay === 'manuel_iade_gerekli'));
  // Danach eintreffendes odeme.basarili (darf es nicht geben) schaltet trotzdem nichts frei
  await webhook('odeme.basarili', s, { odenen_tutar: '418.80', iyzico_payment_id: '23456789' });
  assert.strictEqual((await sip(r.body.siparis_no)).abonelik_id, null);
  const d = await require('../src/lib/gateway').adminDurum();
  assert.ok(d.manuel_iade.some((m) => m.siparis_no === r.body.siparis_no));
});

test('Abgleich ohne Webhook: GET /odeme/siparis/:no fragt GET /odeme/:id (durum basarili) und verbucht', opts, async () => {
  const r = await baslat(t1, { paket_id: p349 });
  assert.strictEqual(r.status, 201);
  const s = await sip(r.body.siparis_no);
  mock.zahlungen.get(s.gateway_odeme_id).durum = 'basarili';
  const g = await api('GET', `/odeme/siparis/${r.body.siparis_no}`, { token: t1 });
  assert.strictEqual(g.status, 200);
  assert.strictEqual(letzteAnfrage(`/odeme/${s.gateway_odeme_id}`).imzaOk, true);
  assert.strictEqual((await sip(r.body.siparis_no)).durum, 'odendi');
});

test('Abgleich: tutar_hatali → nicht freigeschaltet; verfallene Bestellung mit spätem basarili → verbucht', opts, async () => {
  const GW = require('../src/lib/gateway');
  let r = await baslat(t1, { paket_id: p349 });
  let s = await sip(r.body.siparis_no);
  mock.zahlungen.get(s.gateway_odeme_id).durum = 'tutar_hatali';
  await GW.esitle(s);
  let n = await sip(r.body.siparis_no);
  assert.deepStrictEqual([n.durum, n.durum_sebebi, n.abonelik_id], ['basarisiz', 'gateway_tutar_uyusmuyor', null]);
  // Gateway kennt kein „abgelaufen“: lokale Frist hat die Bestellung beendet, Webhook kam nie an, Gateway sagt später basarili
  r = await baslat(t1, { paket_id: p349 });
  await q("UPDATE paket_siparisleri SET durum='basarisiz', durum_sebebi='sure_doldu', basarisiz_at=now() - interval '10 hours' WHERE siparis_no=$1", [r.body.siparis_no]);
  s = await sip(r.body.siparis_no);
  mock.zahlungen.get(s.gateway_odeme_id).durum = 'basarili';
  const o = await GW.cronLauf();
  assert.ok(o.esitlenen >= 1);
  n = await sip(r.body.siparis_no);
  assert.strictEqual(n.durum, 'odendi'); assert.ok(n.abonelik_id);
  D = r.body.siparis_no;
});

let D;
test('Rückfall İade: iade.tamam/fatura.iptal gingen verloren → Abgleich über iadeler[] und fatura.durum', opts, async () => {
  const GW = require('../src/lib/gateway');
  await q('UPDATE paket_siparisleri SET fatura_eposta=NULL WHERE siparis_no=$1', [D]);
  let s = await sip(D);
  // Rechnung liegt vor (über GET, ohne Webhook)
  const z = mock.zahlungen.get(s.gateway_odeme_id);
  z.fatura = { durum: 'hazir', no: 'KBT2026000000002', ettn: crypto.randomUUID(), tip: 'e_arsiv', tarih: '2026-12-08', simulasyon: true, hata: null };
  await GW.esitle(s);
  s = await sip(D);
  assert.strictEqual(s.fatura_no, 'KBT2026000000002');
  mock.iadeModus = 'isleniyor';
  let i = await require('../src/lib/iade').uygula(D, { sebep: 'buyer_request', aciklama: 'Test Rückfall' });
  mock.iadeModus = 'tamam';
  assert.strictEqual(i.odeme_durum, 'bekliyor');
  // Gateway hat erstattet und storniert, aber keine Webhooks zugestellt (Status alarm). Zur selben iade_ref stehen
  // ein gescheiterter und ein erfolgreicher Eintrag – „tamam“ zählt.
  z.iadeler[0].durum = 'hata';
  z.iadeler.push({ ...z.iadeler[0], iade_id: 'iade_zweit', durum: 'tamam' });
  z.durum = 'iade'; z.iade_tutar = z.body.odenen_tutar; z.fatura = { ...z.fatura, durum: 'iptal' };
  await GW.esitle(await sip(D));
  i = (await q('SELECT * FROM siparis_iadeleri WHERE id=$1', [i.id])).rows[0];
  assert.deepStrictEqual([i.odeme_durum, i.hak_durum, i.belge_durum, i.durum], ['basarili', 'basarili', 'basarili', 'tamamlandi']);
  const n = await sip(D);
  assert.deepStrictEqual([n.durum, n.fatura_durum], ['iade', 'iptal']);
  assert.strictEqual((await q('SELECT durum FROM abonelikler WHERE id=$1', [n.abonelik_id])).rows[0].durum, 'iade');
});

test('Admin-Kachel: letzte Webhooks und Aufrufe ohne Geheimnisse', opts, async () => {
  const GW = require('../src/lib/gateway');
  const d = await GW.adminDurum();
  assert.ok(d.olaylar.length > 0); assert.ok(d.cagrilar.length > 0);
  assert.match(d.webhook_url, /\/api\/odeme\/gateway-webhook/);
  const txt = JSON.stringify(d);
  for (const k of ['KAPBENI_GATEWAY_SECRET', 'KAPBENI_GATEWAY_WEBHOOK_SECRET', 'KAPBENI_GATEWAY_KEY_ID']) assert.ok(!txt.includes(process.env[k]), k + ' in der Ausgabe');
});
