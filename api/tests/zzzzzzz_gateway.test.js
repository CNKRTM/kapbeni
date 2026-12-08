// ════════════════════════════════════════════════════════════════════════════
//  Paket 26-G (08.12.2026): Anbindung an das CNKRT-Zahlungs-Gateway – gegen eine lokale Attrappe.
//  Läuft NUR gegen eine zweite API-Instanz mit Test-Schlüsseln (nie die echten):
//    KAPBENI_TEST_INSTANZ=1 API_PORT=3911 KAPBENI_GATEWAY_MOD=test
//    KAPBENI_GATEWAY_BASE_URL=http://127.0.0.1:3915/api/odeme-gateway/kapbeni/v1
//    KAPBENI_GATEWAY_KEY_ID/SECRET/WEBHOOK_SECRET = Zufallswerte (gleiche Werte für diesen Test)
//    TEST_API=http://127.0.0.1:3911/api  node --test tests/zzzzzzz_gateway.test.js
//  Ohne diese Umgebung wird der Test übersprungen.
//  Prüft: signierte Aufrufe (HMAC, Pfad mit /api), POST /odeme (349 TL netto, mit Kupon), K4 (TCKN ab Grenze),
//  Webhooks (Signatur, Zeitfenster, Nonce-Wiederholung, doppelte olay_id, Betrag), fatura.hazir → PDF,
//  İade → iade.tamam → fatura.iptal, odeme.basarisiz, Abgleich über GET /odeme/:id, Admin-Kachel.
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
const ONAY = { mesafeli_satis: true, on_bilgilendirme: true };
const FATURA = { ad_soyad: 'Test Alıcı', adres: 'Test Mah. Deneme Sok. No:1', il: 'Eskişehir', ilce: 'Odunpazarı' };
const YOL = '/api/odeme-gateway/kapbeni/v1';
const WH = BASIS.replace(/\/api$/, '') + '/api/odeme/gateway-webhook';
const START = new Date();

let t1, t2, p349, p12k, kuponId, tcVorher, kimlikVorher;
const siparisler = [];   // eigene siparis_no
const nonces = [];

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

// ── Gateway-Attrappe ─────────────────────────────────────────────────────────
const sha = (b) => crypto.createHash('sha256').update(b || '').digest('hex');
const imza = (sec, ts, n, m, p, b) => crypto.createHmac('sha256', sec).update(`${ts}\n${n}\n${m}\n${p}\n${sha(b)}`).digest('hex');
const mock = { anfragen: [], zahlungen: new Map(), n: 0, server: null };
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n');

function mockStart() {
  mock.server = http.createServer((req, res) => {
    const teile = [];
    req.on('data', (c) => teile.push(c));
    req.on('end', () => {
      const roh = Buffer.concat(teile).toString('utf8');
      const pfad = req.url.split('?')[0];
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
        if (body.alici?.tckn === TC_GW_ABLEHNUNG) return send(422, { hata: 'tckn_gecersiz', alan: 'alici.tckn', mesaj: { tr: 'TCKN geçersiz' } });
        if (body.alici?.tur === 'bireysel' && Number(body.odenen_tutar) >= 10000 && !body.alici.tckn)
          return send(422, { hata: 'earsiv_grenze_tckn', alan: 'alici.tckn', mesaj: { tr: 'TCKN gerekli' } });
        const id = 'gwtest_' + (++mock.n) + '_' + crypto.randomBytes(3).toString('hex');
        mock.zahlungen.set(id, { durum: 'bekliyor', body });
        return send(201, { odeme_id: id, odeme_url: `https://sandbox-mock.invalid/odeme/${id}`, token_bitis: new Date(Date.now() + 1800e3).toISOString(), mod: 'test' });
      }
      let m = alt.match(/^\/odeme\/([^/]+)$/);
      if (req.method === 'GET' && m) {
        const z = mock.zahlungen.get(m[1]); if (!z) return send(404, { hata: 'odeme_yok' });
        return send(200, { durum: z.durum, odenen_tutar: z.body.odenen_tutar, iyzico_payment_id: 'pm_' + m[1], fatura: z.fatura || { durum: 'bekliyor' }, iadeler: [] });
      }
      m = alt.match(/^\/odeme\/([^/]+)\/fatura\.pdf$/);
      if (req.method === 'GET' && m) return mock.zahlungen.has(m[1]) ? send(200, PDF, 'application/pdf') : send(404, { hata: 'odeme_yok' });
      m = alt.match(/^\/odeme\/([^/]+)\/iade$/);
      if (req.method === 'POST' && m) return send(201, { iade_id: 'iade_' + m[1], durum: 'isleniyor', aksiyon: 'cancel', belge: 'e_arsiv_iptal' });
      return send(404, { hata: 'yok' });
    });
  });
  return new Promise((r) => mock.server.listen(3915, '127.0.0.1', r));
}

// ── Webhook senden (signiert wie das Gateway) ───────────────────────────────
async function webhook(g, { ts, nonce, secret, sig } = {}) {
  const roh = JSON.stringify(g);
  ts = ts || String(Math.floor(Date.now() / 1000));
  nonce = nonce || crypto.randomUUID();
  nonces.push(nonce);
  const headers = { 'Content-Type': 'application/json', 'X-KB-Key-Id': process.env.KAPBENI_GATEWAY_KEY_ID, 'X-KB-Timestamp': ts, 'X-KB-Nonce': nonce,
    'X-KB-Signature': sig || imza(secret || process.env.KAPBENI_GATEWAY_WEBHOOK_SECRET, ts, nonce, 'POST', '/api/odeme/gateway-webhook', roh) };
  const r = await fetch(WH, { method: 'POST', headers, body: roh });
  let body; try { body = await r.json(); } catch { body = null; }
  return { status: r.status, body, nonce };
}
const olayId = () => 'evt_test_' + crypto.randomBytes(6).toString('hex');
const sip = async (no) => (await q('SELECT * FROM paket_siparisleri WHERE siparis_no=$1', [no])).rows[0];
const letzteAnfrage = (alt) => [...mock.anfragen].reverse().find((a) => a.pfad === YOL + alt);

async function baslat(token, body) {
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
  await q("DELETE FROM gateway_olaylari WHERE olay_id LIKE 'evt_test_%'");
  await q('DELETE FROM gateway_cagrilari WHERE created_at >= $1', [START]);
  if (nonces.length) await q('DELETE FROM gateway_nonce WHERE nonce = ANY($1)', [nonces.map((n) => n.toLowerCase())]);
  if (kuponId) { await q('DELETE FROM kupon_kullanimlari WHERE kupon_id=$1', [kuponId]); await q('DELETE FROM paket_kuponlari WHERE id=$1', [kuponId]); }
  for (const p of [p349, p12k]) if (p) await q('DELETE FROM paketler WHERE id=$1', [p]);
}

test.before(async () => {
  if (!AKTIV) return;
  await mockStart();
  t1 = await tokenFuer(U1); t2 = await tokenFuer(U2);
  tcVorher = (await q('SELECT tc_hmac FROM users WHERE id=$1', [U2])).rows[0].tc_hmac;
  // Kimlik-Pflicht (Paket 26-K): beide Testkonten für die Dauer des Tests als geprüft markieren, danach zurück
  kimlikVorher = (await q('SELECT id, tc_dogrulama_durumu FROM users WHERE id = ANY($1)', [[U1, U2]])).rows;
  await q("UPDATE users SET tc_dogrulama_durumu='dogrulandi' WHERE id = ANY($1) AND test_verisi", [[U1, U2]]);
  p349 = (await q(`INSERT INTO paketler (isim, fiyat, ilan_hakki, sure_gun, hesap_tipi, aktif, kdv_orani, fiyat_kdv_dahil)
    VALUES ('TEST 26-G netto', 349, 1, 30, 'bireysel', true, 20, false) RETURNING id`)).rows[0].id;
  p12k = (await q(`INSERT INTO paketler (isim, fiyat, ilan_hakki, sure_gun, hesap_tipi, aktif, kdv_orani, fiyat_kdv_dahil)
    VALUES ('TEST 26-G buyuk', 12000, 1, 30, 'bireysel', true, 20, true) RETURNING id`)).rows[0].id;
  kuponId = (await q(`INSERT INTO paket_kuponlari (kod, indirim_tipi, indirim_degeri, kullanim_limiti, aktif, kapsam, test_verisi)
    VALUES ('GW26GTEST10','yuzde',10,10,true,ARRAY['paket'],true) RETURNING id`)).rows[0].id;
});
test.after(async () => {
  if (AKTIV) {
    await aufraeumen();
    await q('UPDATE users SET tc_hmac=$2 WHERE id=$1', [U2, tcVorher]);
    for (const k of kimlikVorher || []) await q('UPDATE users SET tc_dogrulama_durumu=$2 WHERE id=$1', [k.id, k.tc_dogrulama_durumu]);
    await new Promise((r) => mock.server.close(r));
  }
  await pool.end();
});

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
test('POST /odeme: 349 TL netto → Zeile netto 349.00 / brutto 418.80, ohne Kupon', opts, async () => {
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
  // Rückkehr vom Gateway → Ergebnisseite
  const d = await fetch(`${BASIS}/odeme/donus?siparis=${A}`, { redirect: 'manual' });
  assert.strictEqual(d.status, 303);
});

test('POST /odeme mit Kupon: Zeile vor Kupon, kupon.indirim_netto, odenen_tutar nach Kupon', opts, async () => {
  const r = await baslat(t1, { paket_id: p349, kupon_kodu: 'gw26gtest10' });
  assert.strictEqual(r.status, 201, JSON.stringify(r.body));
  B = r.body.siparis_no;
  const a = letzteAnfrage('/odeme');
  assert.deepStrictEqual(a.body.kalem.map((k) => [k.netto, k.tutar]), [['349.00', '418.80']]);
  assert.deepStrictEqual(a.body.kupon, { kod: 'GW26GTEST10', indirim_netto: '34.90' });
  assert.strictEqual(a.body.odenen_tutar, '376.92');   // (349 − 34,90) × 1,20
  assert.strictEqual(Number((await sip(B)).toplam), 376.92);
});

let C;
test('K4: ab 10.000 TL nach Kupon T.C./YKN Pflicht, Prüfziffer, Abgleich mit Kimlik, Gateway-Ablehnung', opts, async () => {
  let r = await baslat(t2, { paket_id: p12k });
  assert.strictEqual(r.status, 400); assert.deepStrictEqual(r.body.alanlar, ['tckn']);
  assert.strictEqual(r.body.hata, 'Bu tutardaki faturalar için T.C. kimlik no / YKN gereklidir.');
  r = await baslat(t2, { paket_id: p12k, fatura: { ...FATURA, tckn: '12345678901' } });
  assert.strictEqual(r.status, 400); assert.strictEqual(r.body.hata, 'T.C. kimlik no / YKN geçerli değil.');
  // Konto mit hinterlegter Kimlik: andere Nummer → abgelehnt
  const TD = require('../src/services/tcDogrulama');
  await q('UPDATE users SET tc_hmac=$2 WHERE id=$1', [U2, TD.hmac(TC_ANDERS)]);
  r = await baslat(t2, { paket_id: p12k, fatura: { ...FATURA, tckn: TC_OK } });
  assert.strictEqual(r.status, 400); assert.strictEqual(r.body.hata, 'Bu numara kimlik doğrulamandaki numarayla eşleşmiyor.');
  await q('UPDATE users SET tc_hmac=$2 WHERE id=$1', [U2, tcVorher]);
  // gültig → an das Gateway, nur Maske gespeichert
  r = await baslat(t2, { paket_id: p12k, fatura: { ...FATURA, tckn: TC_OK } });
  assert.strictEqual(r.status, 201, JSON.stringify(r.body));
  C = r.body.siparis_no;
  assert.strictEqual(letzteAnfrage('/odeme').body.alici.tckn, TC_OK);
  const s = await sip(C);
  assert.strictEqual(s.fatura_tckn_maske, '*********' + TC_OK.slice(-2));
  assert.ok(!JSON.stringify(s).includes(TC_OK), 'TCKN darf nicht im Klartext gespeichert sein');
  // Gateway lehnt die Nummer ab (422) → Feldfehler tckn, Bestellung basarisiz
  r = await baslat(t2, { paket_id: p12k, fatura: { ...FATURA, tckn: TC_GW_ABLEHNUNG } });
  assert.strictEqual(r.status, 400); assert.deepStrictEqual(r.body.alanlar, ['tckn']);
  assert.strictEqual((await sip(r.body.siparis_no)).durum, 'basarisiz');
  // unter der Grenze kein Feld nötig (349-Paket)
  assert.strictEqual((await api('GET', `/odeme/paket/onizleme?paket_id=${p349}`, { token: t2 })).status, 200);
});

test('Webhook: Signatur, Zeitfenster, Schlüssel, Nonce-Wiederholung', opts, async () => {
  const s = await sip(A);
  const g = { olay_id: olayId(), olay: 'odeme.basarili', odeme_id: s.gateway_odeme_id, siparis_no: A, veri: { odenen_tutar: '418.80', iyzico_payment_id: 'pm1' } };
  assert.strictEqual((await fetch(WH, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(g) })).status, 401);
  assert.strictEqual((await webhook(g, { secret: 'falsch' })).status, 401);
  assert.strictEqual((await webhook(g, { ts: String(Math.floor(Date.now() / 1000) - 400) })).status, 401);
  assert.strictEqual((await webhook(g, { sig: 'ab'.repeat(32) })).status, 401);
  assert.strictEqual((await sip(A)).durum, 'beklemede');
  const ok = await webhook(g);
  assert.strictEqual(ok.status, 200, JSON.stringify(ok.body));
  assert.strictEqual((await webhook(g, { nonce: ok.nonce })).status, 409);   // gleicher Nonce
  const nochmal = await webhook(g);                                          // gleiche olay_id, neuer Nonce
  assert.strictEqual(nochmal.status, 200); assert.strictEqual(nochmal.body.tekrar, true);
  const n = await sip(A);
  assert.strictEqual(n.durum, 'odendi'); assert.ok(n.abonelik_id, 'Abo angelegt');
  assert.strictEqual((await q('SELECT count(*)::int n FROM abonelikler WHERE siparis_id=$1', [n.id])).rows[0].n, 1);
});

test('Webhook odeme.basarili mit falschem Betrag verbucht nicht; richtiger Betrag dann schon', opts, async () => {
  const s = await sip(B);
  const r = await webhook({ olay_id: olayId(), olay: 'odeme.basarili', odeme_id: s.gateway_odeme_id, veri: { odenen_tutar: '418.80' } });
  assert.strictEqual(r.status, 200);
  assert.strictEqual((await sip(B)).durum, 'beklemede');
  const e = (await q("SELECT durum, hata FROM gateway_olaylari WHERE odeme_id=$1 ORDER BY id DESC LIMIT 1", [s.gateway_odeme_id])).rows[0];
  assert.deepStrictEqual([e.durum, e.hata], ['hata', 'tutar_uyusmuyor']);
  await webhook({ olay_id: olayId(), olay: 'odeme.basarili', odeme_id: s.gateway_odeme_id, veri: { odenen_tutar: '376.92' } });
  const n = await sip(B);
  assert.strictEqual(n.durum, 'odendi');
  assert.strictEqual((await q('SELECT durum FROM kupon_kullanimlari WHERE siparis_id=$1', [n.id])).rows[0].durum, 'kullanildi');
});

test('fatura.hazir → Rechnungsdaten, PDF vom Gateway abgelegt, Mail an Testkonto übersprungen', opts, async () => {
  const s = await sip(A);
  const r = await webhook({ olay_id: olayId(), olay: 'fatura.hazir', odeme_id: s.gateway_odeme_id,
    veri: { no: 'GIB2026000000001', ettn: crypto.randomUUID(), tip: 'e_arsiv', tarih: new Date().toISOString(), simulasyon: true } });
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  const n = await sip(A);
  assert.strictEqual(n.fatura_no, 'GIB2026000000001'); assert.strictEqual(n.fatura_tipi, 'e_arsiv'); assert.strictEqual(n.fatura_durum, 'olusturuldu');
  assert.ok(n.fatura_pdf_yol && fs.readFileSync(n.fatura_pdf_yol).subarray(0, 4).toString() === '%PDF');
  assert.strictEqual(letzteAnfrage(`/odeme/${s.gateway_odeme_id}/fatura.pdf`).imzaOk, true);
  const olaylar = (await q('SELECT olay FROM siparis_olaylari WHERE siparis_id=$1', [n.id])).rows.map((x) => x.olay);
  assert.ok(olaylar.includes('fatura_pdf_alindi')); assert.ok(olaylar.includes('fatura_mail_atlandi'));
  // Kunde lädt die Rechnung über die eigene Route
  const pdf = await fetch(`${BASIS}/odeme/siparis/${A}/fatura`, { headers: { Authorization: `Bearer ${t1}` } });
  assert.strictEqual(pdf.status, 200);
});

test('İade über das Gateway: bekliyor → iade.tamam (Abo beendet) → fatura.iptal (fertig)', opts, async () => {
  await q('UPDATE paket_siparisleri SET fatura_eposta=NULL WHERE siparis_no=$1', [A]);   // keine Mail an Testadresse
  const IADE = require('../src/lib/iade');
  let i = await IADE.uygula(A, { sebep: 'buyer_request', aciklama: 'Test 26-G' });
  const s = await sip(A);
  const a = letzteAnfrage(`/odeme/${s.gateway_odeme_id}/iade`);
  assert.strictEqual(a.imzaOk, true);
  assert.deepStrictEqual([a.body.tutar, a.body.sebep, a.body.iade_ref], ['418.80', 'buyer_request', `KB-IADE-${i.id}`]);
  assert.deepStrictEqual([i.odeme_durum, i.odeme_aksiyon, i.belge_aksiyon, i.belge_durum], ['bekliyor', 'cancel', 'e_arsiv_iptal', 'bekliyor']);
  assert.strictEqual(s.durum, 'odendi');
  assert.strictEqual((await webhook({ olay_id: olayId(), olay: 'iade.tamam', odeme_id: s.gateway_odeme_id, veri: { iade_id: i.gateway_iade_id, tutar: '418.80' } })).status, 200);
  i = (await q('SELECT * FROM siparis_iadeleri WHERE id=$1', [i.id])).rows[0];
  assert.deepStrictEqual([i.odeme_durum, i.hak_durum, i.belge_durum, i.durum], ['basarili', 'basarili', 'bekliyor', 'isleniyor']);
  assert.strictEqual((await sip(A)).durum, 'iade');
  assert.strictEqual((await q('SELECT durum FROM abonelikler WHERE id=$1', [s.abonelik_id])).rows[0].durum, 'iade');
  assert.strictEqual((await webhook({ olay_id: olayId(), olay: 'fatura.iptal', odeme_id: s.gateway_odeme_id, veri: {} })).status, 200);
  i = (await q('SELECT * FROM siparis_iadeleri WHERE id=$1', [i.id])).rows[0];
  assert.deepStrictEqual([i.belge_durum, i.durum], ['basarili', 'tamamlandi']);
  assert.strictEqual((await sip(A)).fatura_durum, 'iptal');
});

test('odeme.basarisiz, unbekannte Bestellung, unbekanntes Ereignis', opts, async () => {
  const s = await sip(C);
  assert.strictEqual((await webhook({ olay_id: olayId(), olay: 'odeme.basarisiz', odeme_id: s.gateway_odeme_id, veri: { sebep: 'kart_reddedildi' } })).status, 200);
  assert.strictEqual((await sip(C)).durum, 'basarisiz');
  const u = await webhook({ olay_id: olayId(), olay: 'odeme.basarili', odeme_id: 'gw_unbekannt', siparis_no: 'KB-999999999', veri: {} });
  assert.strictEqual(u.status, 200); assert.strictEqual(u.body.uyari, 'siparis_bulunamadi');
  const B2 = await sip(B);
  const x = await webhook({ olay_id: olayId(), olay: 'baska.olay', odeme_id: B2.gateway_odeme_id, veri: {} });
  assert.strictEqual(x.status, 200); assert.strictEqual(x.body.yok_sayildi, true);
});

test('Abgleich ohne Webhook: GET /odeme/siparis/:no fragt GET /odeme/:id und verbucht', opts, async () => {
  const r = await baslat(t1, { paket_id: p349 });
  assert.strictEqual(r.status, 201);
  const s = await sip(r.body.siparis_no);
  mock.zahlungen.get(s.gateway_odeme_id).durum = 'odendi';
  const g = await api('GET', `/odeme/siparis/${r.body.siparis_no}`, { token: t1 });
  assert.strictEqual(g.status, 200);
  assert.strictEqual(letzteAnfrage(`/odeme/${s.gateway_odeme_id}`).imzaOk, true);
  assert.strictEqual((await sip(r.body.siparis_no)).durum, 'odendi');
});

test('Admin-Kachel: letzte Webhooks und Aufrufe ohne Geheimnisse', opts, async () => {
  const GW = require('../src/lib/gateway');
  const d = await GW.adminDurum();
  assert.ok(d.olaylar.length > 0); assert.ok(d.cagrilar.length > 0);
  const txt = JSON.stringify(d);
  for (const k of ['KAPBENI_GATEWAY_SECRET', 'KAPBENI_GATEWAY_WEBHOOK_SECRET']) assert.ok(!txt.includes(process.env[k]), k + ' in der Ausgabe');
});
