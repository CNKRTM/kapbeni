// ════════════════════════════════════════════════════════════════════════════
//  Etappe 2 (08.12.2026): Rechnung (KolayBi), İade, Admin-Muhasebe, PDF.
//  Ohne echtes Geld, ohne KolayBi-/iyzico-Netz: KolayBi und iyzico werden über die
//  Einspritzpunkte fatura.B / iade.B im Testprozess ersetzt (Mocks). Die echte
//  KolayBi-Einstellung bleibt unberührt (ohne Schlüssel = „bağlı değil“).
//  - ohne Schlüssel: bezahlt → fatura_durum bleibt 'bekliyor', Hinweis „KolayBi bağlı değil“
//  - Mock KolayBi: olusturuldu → gonderildi (PDF gespeichert, Mail mit Anhang), Wiederholung idempotent
//  - Mock iyzico: İade am Zahltag = cancel, Abo zurückgenommen, Bestellung 'iade', e-Arşiv-Storno
//  - Admin-Rechte: muhasebe darf, destek nicht; POST /iadeler = finans/duzenle
//  Nur Testkonten (Kaya 73 kurumsal, Elif 78 bireysel), nie users.id=1. Räumt alles ab.
// ════════════════════════════════════════════════════════════════════════════
require('dotenv').config({ path: '/etc/kapbeni.env' });
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const jwt = require('jsonwebtoken');
const { adminApi, q, pool, NUR_TESTLAUF_SQL } = require('./_hilfe');
const { routeYetki } = require('../../admin/yetki');
const PS = require('../src/lib/paketSiparis');
const F = require('../src/lib/fatura');
const I = require('../src/lib/iade');

const KURUMSAL = 73, BIREYSEL = 78;
// v1.102.2: Aufräumen nur für Bestellungen, die DIESER Lauf angelegt hat (created_at ≥ START). Vorher wurden alle
// Bestellungen der Testkonten gelöscht – auch Nachweise echter Sandbox-Läufe (Vorfall 08.12.2026: KB-000142..144).
const START = new Date(Date.now() - 2000);
const FATURA_B = { adres: 'Test Cad. No:5 Daire 2', il: 'Eskişehir', ilce: 'Tepebaşı' };
const ORIG = { kolaybi: F.B.kolaybi, mail: F.B.mail, iyzico: I.B.iyzico, ikolaybi: I.B.kolaybi, imail: I.B.mail };
const pdfDateien = [];
let MUH, DES;
const bekle = (ms) => new Promise((r) => setTimeout(r, ms));

async function sitzung(email) {
  const a = (await q('SELECT * FROM admin_users WHERE lower(email)=$1 AND test_verisi', [email])).rows[0];
  if (!a) throw new Error('Test-Admin fehlt: ' + email);
  await q('UPDATE admin_users SET aktif=true WHERE id=$1 AND test_verisi', [a.id]);
  const sid = crypto.randomUUID();
  await q(`INSERT INTO admin_oturumlar(id,admin_id,ip,user_agent,bitis) VALUES($1,$2,'127.0.0.1','test',NOW()+interval '20 minutes')`, [sid, a.id]);
  return jwt.sign({ id: a.id, email: a.email, rol: a.rol, kaynak: 'admin', sid }, process.env.JWT_SECRET, { expiresIn: '20m' });
}

async function aufraeumen() {
  const ids = (await q('SELECT id, abonelik_id, fatura_pdf_yol FROM paket_siparisleri WHERE user_id = ANY($1) AND created_at >= $2 AND ' + NUR_TESTLAUF_SQL, [[KURUMSAL, BIREYSEL], START])).rows;
  for (const r of ids) if (r.fatura_pdf_yol) pdfDateien.push(r.fatura_pdf_yol);
  if (ids.length) {
    const sid = ids.map((r) => r.id);
    await q('DELETE FROM siparis_iadeleri WHERE siparis_id = ANY($1)', [sid]);
    await q('DELETE FROM kolaybi_cikis_log WHERE siparis_id = ANY($1)', [sid]);
    await q('UPDATE abonelikler SET siparis_id=NULL WHERE siparis_id = ANY($1)', [sid]);
    await q('DELETE FROM paket_siparisleri WHERE id = ANY($1)', [sid]);
    const ab = ids.map((r) => r.abonelik_id).filter(Boolean);
    if (ab.length) await q('DELETE FROM abonelikler WHERE id = ANY($1)', [ab]);
  }
  for (const p of pdfDateien) { try { fs.unlinkSync(p); } catch { /* */ } }
}

// Bezahlte Testbestellung (ohne iyzico, direkt verbucht wie im Etappe-1-Test)
async function bezahlt(userId, paketId, fatura) {
  const u = (await q('SELECT * FROM users WHERE id=$1', [userId])).rows[0];
  const h = await PS.hesapla(pool, u, { paket_id: paketId });
  const s = await PS.olustur(u, h, PS.faturaKontrol(u, fatura), { ip: '127.0.0.1', userAgent: 'test', kaynak: 'web', mod: 'test' });
  const v = await PS.odendiIsaretle(s.id, { paymentId: 'TEST-PAY-' + s.id, paymentTxId: 'TEST-TX-' + s.id, paidPrice: s.toplam, paymentStatus: 'SUCCESS' });
  assert.strictEqual(v.art, 'verbucht');
  await bekle(400);   // kuyrugaAl (setImmediate) im Testprozess abwarten
  return v.siparis;
}

// KolayBi-Mock: zählt Aufrufe, liefert ein Mini-PDF
function kolaybiMock() {
  const n = { cari: 0, adres: 0, urun: 0, fatura: 0, ebelge: 0, pdf: 0, iptal: 0 };
  return {
    n,
    ayar: async () => ({ durum: 'hazir', mod: 'test', basis: 'mock', eksik: [], otomatik: true, cfg: { mod: 'test', basis: 'mock', apiKey: 'x', channel: 'y' } }),
    cariHazirla: async () => { n.cari++; return 'CARI-1'; },
    adresHazirla: async () => { n.adres++; return 'ADR-1'; },
    urunHazirla: async () => { n.urun++; return 'URUN-1'; },
    faturaOlustur: async () => { n.fatura++; return { belgeId: 'BELGE-' + Date.now() }; },
    eBelgeOlustur: async () => { n.ebelge++; return { uuid: crypto.randomUUID(), no: 'TST2026' + String(Date.now()).slice(-9) }; },
    pdfAl: async () => { n.pdf++; return Buffer.from('%PDF-1.4\n% Kap Beni Test (Mock)\n%%EOF\n'); },
    eArsivIptal: async () => { n.iptal++; return { ok: true }; },
  };
}

test.before(async () => {
  await aufraeumen();
  MUH = await sitzung('muhasebe-test@test.kapbeni.com');
  DES = await sitzung('destek-test@test.kapbeni.com');
});
test.after(async () => {
  Object.assign(F.B, { kolaybi: ORIG.kolaybi, mail: ORIG.mail });
  Object.assign(I.B, { iyzico: ORIG.iyzico, kolaybi: ORIG.ikolaybi, mail: ORIG.imail });
  await aufraeumen();
  await q(`UPDATE admin_oturumlar SET kapandi_at=NOW() WHERE kapandi_at IS NULL AND admin_id IN (SELECT id FROM admin_users WHERE test_verisi)`);
  await q('UPDATE admin_users SET aktif=false WHERE test_verisi');
  await pool.end();
});

test('ohne KolayBi-Schlüssel: bezahlt → fatura bekliyor, „KolayBi bağlı değil“, Zahlung nicht blockiert', async () => {
  const echt = await ORIG.kolaybi.ayar();
  if (echt.durum === 'hazir') return test.skip?.('KolayBi bereits eingerichtet');
  const s = await bezahlt(BIREYSEL, 2, FATURA_B);
  const r = await F.isle(s.id);
  assert.strictEqual(r.sonuc, 'bekliyor');
  const n = (await q('SELECT durum, fatura_durum, fatura_hata, abonelik_id FROM paket_siparisleri WHERE id=$1', [s.id])).rows[0];
  assert.strictEqual(n.durum, 'odendi'); assert.ok(n.abonelik_id);
  assert.strictEqual(n.fatura_durum, 'bekliyor');
  assert.match(n.fatura_hata, /KolayBi (bağlı değil|eksik)/);
  assert.strictEqual((await q('SELECT count(*)::int c FROM kolaybi_cikis_log WHERE siparis_id=$1', [s.id])).rows[0].c, 0);   // kein Netzaufruf
  // erscheint in der Belgesiz-Liste
  const l = await adminApi('GET', '/faturalar?belgesiz=1&test=1', { token: MUH });
  assert.strictEqual(l.status, 200, JSON.stringify(l.body));
  assert.ok(JSON.stringify(l.body).includes(s.siparis_no));
});

// Fix-Paket 2 (Punkt 3): Elif (78) ist ein Testkonto → Fatura-Mail wird nie gesendet, sondern als fatura_mail_atlandi
// protokolliert (fatura_mail_atlandi_at); der Beleg bleibt „olusturuldu“ und fällt aus der Warteschlange.
test('Mock KolayBi: Beleg + PDF, Testkonto ohne Mail (fatura_mail_atlandi), idempotent', async () => {
  const s = await bezahlt(BIREYSEL, 2, FATURA_B);
  const K = kolaybiMock(); const mails = [];
  Object.assign(F.B, { kolaybi: K, mail: async (m) => { mails.push(m); return { gonderildi: true, kanal: 'test' }; } });
  try {
    const r = await F.isle(s.id, { zorla: true });
    assert.strictEqual(r.sonuc, 'olusturuldu', JSON.stringify(r));
    const n = (await q('SELECT * FROM paket_siparisleri WHERE id=$1', [s.id])).rows[0];
    pdfDateien.push(n.fatura_pdf_yol);
    assert.strictEqual(n.fatura_durum, 'olusturuldu'); assert.strictEqual(n.fatura_senaryo, 'EARSIVFATURA');
    assert.ok(n.fatura_uuid && n.fatura_no && n.kolaybi_belge_id && n.fatura_mail_atlandi_at && !n.fatura_mail_at);
    assert.ok(fs.existsSync(n.fatura_pdf_yol));
    assert.strictEqual(mails.length, 0, 'keine Mail an Testkonto');
    // Wiederholung: kein zweiter Beleg, keine Mail, kein zweites Ereignis; nicht mehr in der Warteschlange
    const w = await F.isle(s.id, { zorla: true });
    assert.ok(['atlandi', 'olusturuldu'].includes(w.sonuc), w.sonuc);
    assert.deepStrictEqual([K.n.fatura, K.n.ebelge, mails.length], [1, 1, 0]);
    const ol = (await q('SELECT olay FROM siparis_olaylari WHERE siparis_id=$1', [s.id])).rows.map((x) => x.olay);
    assert.ok(['fatura_taslak', 'fatura_olusturuldu', 'fatura_mail_atlandi'].every((x) => ol.includes(x)), ol.join(','));
    assert.strictEqual(ol.filter((x) => x === 'fatura_mail_atlandi').length, 1);
  } finally { Object.assign(F.B, { kolaybi: ORIG.kolaybi, mail: ORIG.mail }); }
});

test('Kurumsal ohne erfassten e-Fatura-Status → hata „mükellef“, kein Beleg', async () => {
  const vor = (await q('SELECT efatura_mukellef FROM users WHERE id=$1', [KURUMSAL])).rows[0].efatura_mukellef;
  await q('UPDATE users SET efatura_mukellef=NULL WHERE id=$1', [KURUMSAL]);
  const s = await bezahlt(KURUMSAL, 3, { unvan: 'Kaya Elektronik Tic. Ltd. Şti.', adres: 'Test Mah. Deneme Sok. No:1', il: 'Antalya', ilce: 'Muratpaşa' });
  const K = kolaybiMock();
  Object.assign(F.B, { kolaybi: K, mail: async () => ({ gonderildi: true, kanal: 'test' }) });
  try {
    const r = await F.isle(s.id, { zorla: true });
    assert.strictEqual(r.sonuc, 'hata');
    assert.strictEqual(K.n.fatura, 0);
    assert.strictEqual((await q('SELECT fatura_durum FROM paket_siparisleri WHERE id=$1', [s.id])).rows[0].fatura_durum, 'hata');
  } finally {
    Object.assign(F.B, { kolaybi: ORIG.kolaybi, mail: ORIG.mail });
    await q('UPDATE users SET efatura_mukellef=$2 WHERE id=$1', [KURUMSAL, vor]);
  }
});

test('İade mit Mock-iyzico: cancel am Zahltag, Abo zurück, Bestellung iade, e-Arşiv storniert', async () => {
  const s = await bezahlt(BIREYSEL, 2, FATURA_B);
  const K = kolaybiMock(); const aufrufe = [];
  Object.assign(F.B, { kolaybi: K, mail: async () => ({ gonderildi: true, kanal: 'test' }) });
  Object.assign(I.B, {
    kolaybi: K, mail: async () => ({ gonderildi: true, kanal: 'test' }),
    iyzico: { ayar: async () => ({ sandbox: true }),
      odemeIptal: async (cfg, a) => { aufrufe.push(['cancel', a]); return { status: 'success', paymentId: a.paymentId }; },
      odemeIade: async (cfg, a) => { aufrufe.push(['refund', a]); return { status: 'success', paymentTransactionId: a.paymentTransactionId }; } },
  });
  try {
    assert.strictEqual((await F.isle(s.id, { zorla: true })).sonuc, 'olusturuldu');   // Testkonto: ohne Mail
    const i = await I.uygula(s.siparis_no, { sebep: 'buyer_request', aciklama: 'Test-İade (Mock)', adminId: null });
    assert.strictEqual(i.durum, 'tamamlandi', JSON.stringify(i));
    assert.strictEqual(aufrufe.length, 1); assert.strictEqual(aufrufe[0][0], 'cancel');
    assert.strictEqual(aufrufe[0][1].paymentId, 'TEST-PAY-' + s.id);
    assert.strictEqual(K.n.iptal, 1);
    const n = (await q('SELECT durum, fatura_durum, iade_at, abonelik_id FROM paket_siparisleri WHERE id=$1', [s.id])).rows[0];
    assert.strictEqual(n.durum, 'iade'); assert.ok(n.iade_at);
    const a = (await q('SELECT durum, ilan_hakki_kalan FROM abonelikler WHERE id=$1', [n.abonelik_id])).rows[0];
    assert.strictEqual(a.durum, 'iade'); assert.strictEqual(a.ilan_hakki_kalan, 0);
    // zweiter Aufruf: nichts doppelt
    const j = await I.uygula(s.siparis_no, { sebep: 'buyer_request' });
    assert.strictEqual(j.durum, 'tamamlandi'); assert.strictEqual(aufrufe.length, 1);
    // iyzico lehnt ab → hata, Rechte bleiben
    const s2 = await bezahlt(BIREYSEL, 2, FATURA_B);
    I.B.iyzico.odemeIptal = async () => ({ status: 'failure', errorCode: '5093', errorMessage: 'Test: abgelehnt' });
    const h = await I.uygula(s2.siparis_no, { sebep: 'other' });
    assert.strictEqual(h.durum, 'hata'); assert.match(h.odeme_hata, /abgelehnt/);
    assert.strictEqual((await q('SELECT durum FROM paket_siparisleri WHERE id=$1', [s2.id])).rows[0].durum, 'odendi');
  } finally {
    Object.assign(F.B, { kolaybi: ORIG.kolaybi, mail: ORIG.mail });
    Object.assign(I.B, { iyzico: ORIG.iyzico, kolaybi: ORIG.ikolaybi, mail: ORIG.imail });
  }
});

test('Admin-Rechte: Routen-Zuordnung, muhasebe darf, destek nicht', async () => {
  assert.deepStrictEqual(routeYetki('POST', '/admin/api/iadeler/KB-000001'), { modul: 'finans', aksiyon: 'duzenle' });
  assert.deepStrictEqual(routeYetki('GET', '/admin/api/faturalar'), { modul: 'finans', aksiyon: 'oku' });
  assert.deepStrictEqual(routeYetki('GET', '/admin/api/kolaybi-durum'), { modul: 'finans', aksiyon: 'oku' });
  assert.deepStrictEqual(routeYetki('GET', '/admin/api/pdf-motoru'), { modul: 'ayarlar', aksiyon: 'oku' });
  for (const p of ['/finans/ozet', '/faturalar', '/iadeler', '/kolaybi-durum']) {
    assert.strictEqual((await adminApi('GET', p, { token: MUH })).status, 200, 'muhasebe ' + p);
    assert.strictEqual((await adminApi('GET', p, { token: DES })).status, 403, 'destek ' + p);
  }
  assert.strictEqual((await adminApi('POST', '/iadeler/KB-000000', { token: DES, body: { onay: 'İADE', sebep: 'other' } })).status, 403);
  // muhasebe ohne Bestätigungswort → 400, unbekannte Bestellung → 404
  assert.strictEqual((await adminApi('POST', '/iadeler/KB-000000', { token: MUH, body: { sebep: 'other' } })).status, 400);
  assert.strictEqual((await adminApi('POST', '/iadeler/KB-000000', { token: MUH, body: { onay: 'İADE', sebep: 'other' } })).status, 404);
  // v1.102.3: „Tekrar dene“ mit neuer iade_ref – Häkchen serverseitig Pflicht (nur echtes true), Referenz geprüft
  assert.deepStrictEqual(routeYetki('POST', '/admin/api/iadeler/KB-000001/tekrar'), { modul: 'finans', aksiyon: 'duzenle' });
  const T = '/iadeler/KB-000000/tekrar';
  assert.strictEqual((await adminApi('POST', T, { token: DES, body: { iyzico_kontrol: true, iade_ref: 'KB-IADE-1' } })).status, 403);
  const ohne = await adminApi('POST', T, { token: MUH, body: { iade_ref: 'KB-IADE-1' } });
  assert.strictEqual(ohne.status, 400); assert.match(ohne.body.hata, /iyzico panelinde kontrol ettim, iade yapılmamış/);
  assert.strictEqual((await adminApi('POST', T, { token: MUH, body: { iyzico_kontrol: 'true', iade_ref: 'KB-IADE-1' } })).status, 400);
  assert.strictEqual((await adminApi('POST', T, { token: MUH, body: { iyzico_kontrol: true, iade_ref: 'x; DROP' } })).status, 400);
  assert.strictEqual((await adminApi('POST', T, { token: MUH, body: { iyzico_kontrol: true, iade_ref: 'KB-IADE-1-2' } })).status, 404);
  const liste = await adminApi('GET', '/iadeler', { token: MUH });
  assert.ok((liste.body.satirlar || []).every((r) => Array.isArray(r.denemeler) && /^KB-IADE-\d+(-\d+)?$/.test(r.guncel_ref)), 'Versuchsverlauf je İade');
  // KolayBi-Seite: Schlüssel nie im Klartext
  const k = await adminApi('GET', '/kolaybi-durum', { token: MUH });
  assert.ok(!/"apiKey"\s*:\s*"[^•*"]{6,}"/.test(JSON.stringify(k.body)));
});
