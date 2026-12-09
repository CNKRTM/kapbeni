// ════════════════════════════════════════════════════════════════════════════
//  Fix-Paket 4 (09.12.2026): Abbruch-Dialog (1), AR/RTL-Isolierung (2), Betrag + ₺ ohne Umbruch (3),
//  Datenfelder der Kunden-Stornierung (4), Anführungszeichen in Benachrichtigungen (5), Doppelklick-Schutz
//  über mehrere Prozesse wie im cluster-Modus (6).
//  Nur Testkonto Elif (78, test_verisi); Gateway und Mail sind Attrappen (keine echte Erstattung).
//  Räumt eigene Bestellungen, İlan, Bildirimler und Ereignisse wieder ab; Kimlik-Zustand wird zurückgesetzt.
// ════════════════════════════════════════════════════════════════════════════
require('dotenv').config({ path: '/etc/kapbeni.env' });
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { fork } = require('child_process');
const { q, pool, kimlikSicher, NUR_TESTLAUF_SQL } = require('./_hilfe');
const PS = require('../src/lib/paketSiparis');
const I = require('../src/lib/iade');
const G = require('../src/lib/gateway');
const MI = require('../src/lib/musteriIptal');
const KDV = require('../src/lib/kdv');
const P = require('../src/lib/pushMetin');
const { istemciIp } = require('../src/lib/olay');

const ELIF = 78;
const START = new Date(Date.now() - 2000);
const LRI = String.fromCharCode(0x2066), PDI = String.fromCharCode(0x2069), NBSP = String.fromCharCode(0xa0);
const SRC = path.join(__dirname, '..', '..', 'Kapbeni_Prod', 'src', 'src');
const FATURA_B = { adres: 'Test Cad. No:5 Daire 2', il: 'Eskişehir', ilce: 'Tepebaşı' };
const ORIG = { gAyar: G.ayar, gIade: G.iadeBaslat, imail: I.B.mail };
const bekle = (ms) => new Promise((r) => setTimeout(r, ms));
const ilanIds = [];
let kimlikZurueck = null;

async function aufraeumen() {
  const ids = (await q('SELECT id, siparis_no FROM paket_siparisleri WHERE user_id=$1 AND created_at >= $2 AND urun_adi LIKE $3 AND ' + NUR_TESTLAUF_SQL,
    [ELIF, START, '%TEST Fix4%'])).rows;
  if (ids.length) {
    const sid = ids.map((r) => r.id);
    await q('DELETE FROM siparis_iade_denemeleri WHERE siparis_id = ANY($1)', [sid]).catch(() => {});
    await q('DELETE FROM siparis_iadeleri WHERE siparis_id = ANY($1)', [sid]);
    await q('DELETE FROM super_hareketleri WHERE siparis_id = ANY($1)', [sid]).catch(() => {});
    await q("DELETE FROM bildirimler WHERE kaynak_tip='siparis' AND kaynak_id = ANY($1)", [sid]).catch(() => {});
    await q('DELETE FROM paket_siparisleri WHERE id = ANY($1)', [sid]);
    await q("DELETE FROM musteri_olaylari WHERE olay='siparis_iptal' AND user_id=$1 AND created_at >= $2 AND hedef_id = ANY($3)",
      [ELIF, START, ids.map((r) => r.siparis_no)]).catch(() => {});
  }
  for (const id of ilanIds) {
    await q("DELETE FROM bildirimler WHERE kaynak_tip='ilan' AND kaynak_id=$1 AND user_id=$2", [id, ELIF]).catch(() => {});
    await q('DELETE FROM super_hareketleri WHERE ilan_id=$1', [id]).catch(() => {});
    await q('DELETE FROM ilanlar WHERE id=$1 AND user_id=$2 AND test_verisi', [id, ELIF]);
  }
}

/** Eigenes Test-İlan + bezahlte Süper-Bestellung (1 Tag), danach auf Gateway-Zahlung umgestellt. */
async function superBezahlt() {
  const ilanId = (await q(`INSERT INTO ilanlar(user_id, baslik, fiyat, durum, ilan_durum, test_verisi) VALUES($1,'TEST Fix4 Süper',100,'sifir','aktif',true) RETURNING id`, [ELIF])).rows[0].id;
  ilanIds.push(ilanId);
  const f = (await q(`SELECT * FROM super_fiyatlar WHERE aktif AND tur='bireysel' ORDER BY gun, id LIMIT 1`)).rows[0];
  assert.ok(f, 'Süper-Preis vorhanden');
  const u = (await q('SELECT * FROM users WHERE id=$1', [ELIF])).rows[0];
  const netto = Number(f.fiyat);
  const h = { tur: 'bireysel', kalem_tipi: 'super', super: f, ilan: { id: ilanId }, kupon: null,
    urun_adi: `Kap Beni Süper İlan ${f.gun} gün (TEST Fix4)`,
    snapshot: { kod: f.kod, ad: f.ad, gun: f.gun, fiyat: netto, netto, faktor: 1, ilan_id: ilanId, baslik: 'TEST Fix4 Süper' },
    ...KDV.tutarlarNetto(netto, f.kdv_orani ?? KDV.KDV_ORANI, 0) };
  const s = await PS.olustur(u, h, PS.faturaKontrol(u, FATURA_B), { ip: '127.0.0.1', userAgent: 'test', kaynak: 'web', mod: 'test' });
  const v = await PS.odendiIsaretle(s.id, { paymentId: 'TEST-PAY-' + s.id, paymentTxId: 'TEST-TX-' + s.id, paidPrice: s.toplam, paymentStatus: 'SUCCESS' });
  assert.strictEqual(v.art, 'verbucht');
  await bekle(300);
  await q("UPDATE paket_siparisleri SET saglayici='cankartim_gateway', gateway_odeme_id=$2 WHERE id=$1", [s.id, 'TEST-GW-' + s.id]);
  const il = (await q('SELECT boost_type, boost_bitis FROM ilanlar WHERE id=$1', [ilanId])).rows[0];
  assert.strictEqual(il.boost_type, 'super', 'Süper aktiv nach Zahlung');
  return { s: (await q('SELECT * FROM paket_siparisleri WHERE id=$1', [s.id])).rows[0], ilanId, bitisVorher: il.boost_bitis };
}

test.before(async () => { await aufraeumen(); kimlikZurueck = await kimlikSicher([ELIF]); });
test.after(async () => {
  Object.assign(G, { ayar: ORIG.gAyar, iadeBaslat: ORIG.gIade });
  I.B.mail = ORIG.imail;
  await aufraeumen();
  if (kimlikZurueck) await kimlikZurueck();
  await pool.end();
});

// ── 1. Abbruch-Dialog ──────────────────────────────────────────────────────
test('Punkt 1: OnayModal-Knopfzeile bricht um (kb-knopf-paar), Knöpfe ohne flex-1/nowrap', () => {
  const tsx = fs.readFileSync(path.join(SRC, 'components', 'OnayModal.tsx'), 'utf8');
  assert.match(tsx, /className="kb-knopf-paar mt-5"/);
  assert.doesNotMatch(tsx, /kb-btn-(ghost|red) flex-1/);
  const css = fs.readFileSync(path.join(SRC, 'styles', 'kb.css'), 'utf8');
  assert.match(css, /\.kb-knopf-paar\{display:flex;flex-wrap:wrap/);
  assert.match(css, /\.kb-knopf-paar>\.kb-btn\{[^}]*white-space:normal[^}]*max-width:100%|\.kb-knopf-paar>\.kb-btn\{[^}]*max-width:100%[^}]*white-space:normal/);
});

// ── 2./3. Isolierung und Beträge (Frontend-Helfer per TypeScript-Transpile, Backend direkt) ────────────────
function bidiLaden() {
  let ts;
  try { ts = require(path.join(__dirname, '..', '..', 'Kapbeni_Prod', 'src', 'node_modules', 'typescript')); } catch { return null; }
  const quelle = fs.readFileSync(path.join(SRC, 'lib', 'bidi.ts'), 'utf8');
  const js = ts.transpileModule(quelle, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const m = { exports: {} };
  new Function('module', 'exports', js)(m, m.exports);
  return m.exports;
}

test('Punkt 2+3: lib/bidi.ts – Kennungen in RTL isoliert, ₺ mit geschütztem Leerzeichen, LTR unverändert', (t) => {
  const B = bidiLaden();
  if (!B) return t.skip('typescript nicht installiert');
  assert.strictEqual(B.mitWaehrung('28,56'), '28,56' + NBSP + '₺');
  assert.strictEqual(B.ltrIsole('KB-000406', true), LRI + 'KB-000406' + PDI);
  assert.strictEqual(B.ltrIsole(LRI + 'x' + PDI, true), LRI + 'x' + PDI, 'nicht doppelt');
  assert.strictEqual(B.ltrIsole('KB-000406', false), 'KB-000406');
  const ar = B.kennungenIsolieren('تم استرداد الطلب KB-000406 بتاريخ 09.12.2026 المبلغ 28.56 ₺.', true);
  assert.ok(ar.includes(LRI + 'KB-000406' + PDI), 'Bestellnummer');
  assert.ok(ar.includes(LRI + '09.12.2026' + PDI), 'Datum');
  assert.ok(ar.includes(LRI + '28.56' + NBSP + '₺' + PDI), 'Betrag mit ₺, nicht trennbar');
  assert.ok(ar.endsWith(PDI + '.'), 'Satzpunkt bleibt außerhalb');
  assert.strictEqual(B.kennungenIsolieren(ar, true), ar, 'idempotent');
  assert.ok(!B.kennungenIsolieren('Süper İlan iptal edildi', true).includes(LRI), 'Text ohne Ziffern bleibt');
  assert.strictEqual(B.kennungenIsolieren('KB-000406 numaralı', false), 'KB-000406 numaralı');
  assert.strictEqual(B.anfuehrungNormal('„Koltuk“ ilanının'), '"Koltuk" ilanının');
});

test('Punkt 2+3: Frontend-Formatierer nutzen den zentralen Helfer (para, formatFiyat, tlNachSprache, Siparişlerim)', () => {
  const lies = (...p) => fs.readFileSync(path.join(SRC, ...p), 'utf8');
  assert.match(lies('lib', 'super.ts'), /ltrIsole\(mitWaehrung\(/);
  assert.match(lies('components', 'ProductCard.tsx'), /ltrIsole\(mitWaehrung\(/);
  assert.match(lies('lib', 'bildirimMetin.ts'), /kennungenIsolieren\(t\(m\.vorlage, p\), rtl\(\)\)/);
  const dash = lies('pages', 'Dashboard.tsx');
  assert.match(dash, /<bdi dir="ltr">\{s\.siparis_no\}<\/bdi> · <bdi>\{tarih\(s\.created_at\)\}<\/bdi>/);
  // Browser-Prüfung 320 px/AR: letzte feste „ ₺“ (Startseiten-Demo, Preisspanne der Ergebnisseite)
  assert.ok(!/<\/span> ₺|1\.650 ₺/.test(lies('components', 'kb', 'UygulamaBlok.tsx')), 'UygulamaBlok');
  assert.match(lies('pages', 'Discover.tsx'), /\.replace\(\/ ₺\/g, '\\u00a0₺'\)/);
  assert.match(lies('pages', 'Details.tsx'), /<bdi dir="ltr">#\{ilanNo\}<\/bdi>/);
});

test('Punkt 2+3: Push-Texte – AR isoliert Bestellnummer und Betrag, alle Sprachen mit geschütztem Leerzeichen', () => {
  const ar = P.metin('super_iptal', { ilan: 'Koltuk', siparis: 'KB-000406', tutar: '28,56 TL' }, 'ar');
  assert.ok(ar.icerik.includes(LRI + 'KB-000406' + PDI));
  assert.ok(ar.icerik.includes(LRI + '28.56' + NBSP + '₺' + PDI));
  for (const d of ['tr', 'de', 'en', 'ru', 'uk', 'az']) {
    const m = P.metin('iade_yapildi', { siparis: 'KB-000406', tutar: '28,56 TL' }, d);
    assert.ok(!(m.baslik + m.icerik).includes(LRI), `${d}: keine Isolierung in LTR`);
    assert.match(m.baslik, new RegExp('28[.,]56' + NBSP + '₺'), `${d}: ${m.baslik}`);
  }
});

// ── 5. Anführungszeichen ──────────────────────────────────────────────────
test('Punkt 5: keine deutschen Anführungszeichen in nicht-deutschen Benachrichtigungstexten', () => {
  const M = require('../src/lib/pushMetin');
  for (const a of ['mesaj_satici', 'mesaj_alici', 'teklif_yeni', 'super_yarin', 'super_bitti', 'super_iptal', 'super_kisaldi', 'iade_yapildi', 'odeme_alindi', 'odeme_super']) {
    for (const d of ['tr', 'en', 'ar', 'ru', 'uk', 'az']) {
      const m = M.metin(a, { ad: 'Ayşe', ilan: 'Koltuk', fiyat: '100 TL', siparis: 'KB-1', tutar: '1,00 TL' }, d);
      if (m) assert.ok(!/„/.test(m.baslik + m.icerik), `${a}/${d}: ${m.icerik}`);
    }
  }
  // Backend-Quellen der In-App-Bildirims: kein „${…}“ mehr
  for (const f of ['lib/iade.js', 'lib/superIlan.js', 'lib/kimlikBekleme.js', 'routes/mesajlar.js']) {
    const s = fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');
    assert.ok(!/„\$\{/.test(s), f);
  }
  // Mail-Texte TR/AR/AZ
  for (const f of ['lib/mailMetin.js', 'lib/bilgiMail.js']) {
    const s = fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');
    for (const z of s.split('\n')) if (/„\{baslik\}“/.test(z)) assert.match(z, /Deine|deiner|Anzeige/, `${f}: nur DE darf „…“ haben: ${z.trim().slice(0, 80)}`);
  }
  // Übersetzungen: nur DE behält „…“ (im Deutschen richtig)
  for (const d of ['en', 'ar', 'ru', 'uk', 'az']) {
    assert.ok(!fs.readFileSync(path.join(SRC, 'i18n', d, 'bildirim.ts'), 'utf8').includes('„'), d);
  }
  assert.ok(!fs.readFileSync(path.join(SRC, 'lib', 'bildirimMetin.ts'), 'utf8').split('export const VORLAGEN')[1].split('\n]')[0].includes('„'), 'Vorlagen');
});

// ── 4. Datenfelder der Kunden-Stornierung ──────────────────────────────────
test('Punkt 4: Kunden-Storno (Süper, Gateway) – iade_ref, deneme, bildirim_durum, iptal_at, onceki_bitis, admin_log.ip', async (t) => {
  const cfg = await MI.ayar();
  if (!cfg.acik) return t.skip('Müşteri iptali im Admin ausgeschaltet');
  const { s, ilanId, bitisVorher } = await superBezahlt();
  let mails = 0; const gw = [];
  G.ayar = async () => ({ test: true });
  G.iadeBaslat = async (c, sp, i) => { gw.push(G.iadeRef(i)); return { sonuc: 'tamam', status: 200, iade_id: 'gw-fix4-' + i.id, aksiyon: 'refund', belge: 'yok' }; };
  I.B.mail = async () => { mails++; return { gonderildi: true, kanal: 'test' }; };

  const r = await MI.iptalEt({ siparisNo: s.siparis_no, userId: ELIF, gerekce: 'yanlislikla', onay: true, ip: '203.0.113.7', userAgent: 'test-fix4' });
  assert.ok(r.ok);
  let i = (await q('SELECT * FROM siparis_iadeleri WHERE siparis_id=$1', [s.id])).rows[0];
  assert.strictEqual(i.kaynak, 'musteri');
  assert.strictEqual(i.odeme_durum, 'basarili');
  assert.strictEqual(i.iade_ref, `KB-IADE-${i.id}`, 'iade_ref = gesendete Gateway-Referenz');
  assert.deepStrictEqual(gw, [`KB-IADE-${i.id}`]);
  assert.strictEqual(i.deneme, 1, 'genau ein Zahlungsversuch');
  const ol = (await q('SELECT olay FROM siparis_olaylari WHERE siparis_id=$1', [s.id])).rows.map((x) => x.olay);
  assert.ok(ol.includes('iade_bildirim'), 'In-App-Meldung verschickt');
  assert.strictEqual(i.bildirim_durum, 'basarili', 'Meldung verschickt → basarili, auch ohne Mail (Testkonto)');
  assert.strictEqual(mails, 0, 'keine Mail an Testkonto');
  const n = (await q('SELECT durum, iade_at, iptal_at FROM paket_siparisleri WHERE id=$1', [s.id])).rows[0];
  assert.strictEqual(n.durum, 'iade');
  assert.ok(n.iade_at && n.iptal_at, 'iptal_at bei Kunden-Storno gesetzt');
  const h = (await q("SELECT * FROM super_hareketleri WHERE siparis_id=$1 AND kaynak='iade'", [s.id])).rows[0];
  assert.ok(h, 'super_hareketleri iade');
  assert.strictEqual(new Date(h.onceki_bitis).getTime(), new Date(bitisVorher).getTime(), 'onceki_bitis = Ende vor der Rücknahme');
  assert.ok(new Date(h.yeni_bitis) <= new Date(), 'yeni_bitis ≤ jetzt');
  const log = (await q("SELECT ip, user_agent, sonraki FROM admin_log WHERE olay='musteri.iptal' AND hedef_id=$1 ORDER BY id DESC LIMIT 1", [s.siparis_no])).rows[0];
  assert.ok(log, 'admin_log');
  assert.strictEqual(log.ip, '203.0.113.7', 'IP in der Spalte ip');
  assert.strictEqual(log.user_agent, 'test-fix4');
  assert.strictEqual(log.sonraki.gateway_ref, `KB-IADE-${i.id}`);
  // Punkt 5: Bildirim-Text ohne „…“
  const b = (await q("SELECT icerik FROM bildirimler WHERE user_id=$1 AND tip='super_iptal' AND kaynak_tip='ilan' AND kaynak_id=$2", [ELIF, ilanId])).rows[0];
  assert.ok(b, 'Süper-İptal-Meldung');
  assert.ok(b.icerik.startsWith('"TEST Fix4 Süper"'), b.icerik);
  // Webhook/Abgleich ruft uygula erneut: kein weiterer Zahlungsversuch, deneme bleibt 1
  await I.uygula(s.siparis_no, {});
  i = (await q('SELECT deneme, bildirim_durum FROM siparis_iadeleri WHERE siparis_id=$1', [s.id])).rows[0];
  assert.strictEqual(i.deneme, 1, 'deneme zählt keine Folgeläufe');
  assert.strictEqual(gw.length, 1);
});

test('Punkt 4: istemciIp – CF-Connecting-IP / X-Forwarded-For nur vom lokalen Proxy', () => {
  const lokal = { socket: { remoteAddress: '127.0.0.1' } };
  assert.strictEqual(istemciIp({ ...lokal, headers: { 'x-real-ip': '198.51.100.1', 'cf-connecting-ip': '198.51.100.2' } }), '198.51.100.1');
  assert.strictEqual(istemciIp({ ...lokal, headers: { 'cf-connecting-ip': '198.51.100.2' } }), '198.51.100.2');
  assert.strictEqual(istemciIp({ ...lokal, headers: { 'x-forwarded-for': '198.51.100.3, 10.0.0.1' } }), '198.51.100.3');
  assert.strictEqual(istemciIp({ socket: { remoteAddress: '203.0.113.9' }, headers: { 'cf-connecting-ip': '1.1.1.1' } }), '203.0.113.9', 'fremder Header von außen zählt nicht');
});

// ── 6. Doppelklick über zwei Prozesse (cluster) ────────────────────────────
test('Punkt 6: zwei gleichzeitige Stornierungen aus zwei Prozessen → genau ein Vorgang, eine Zahlung, ein Log', async (t) => {
  const cfg = await MI.ayar();
  if (!cfg.acik) return t.skip('Müşteri iptali im Admin ausgeschaltet');
  const { s } = await superBezahlt();
  const kinder = [0, 1].map(() => fork(path.join(__dirname, '_fix4_kind.js'), [], { stdio: ['ignore', 'inherit', 'inherit', 'ipc'] }));
  const bereit = kinder.map((k) => new Promise((res) => k.on('message', (m) => { if (m && m.bereit) res(); })));
  await Promise.all(bereit);
  const ergebnisse = kinder.map((k) => new Promise((res) => k.on('message', (m) => { if (m && !m.bereit) res(m); })));
  for (const k of kinder) k.send({ cmd: 'los', no: s.siparis_no, user: ELIF });
  const e = await Promise.all(ergebnisse);
  const ok = e.filter((x) => x.ok);
  assert.strictEqual(ok.length, 1, 'genau eine Stornierung: ' + JSON.stringify(e));
  assert.strictEqual(e.find((x) => !x.ok).status, 409);
  const zaehle = async (sql, p) => Number((await q(sql, p)).rows[0].n);
  assert.strictEqual(await zaehle('SELECT count(*) AS n FROM siparis_iadeleri WHERE siparis_id=$1', [s.id]), 1);
  assert.strictEqual(await zaehle("SELECT count(*) AS n FROM siparis_olaylari WHERE siparis_id=$1 AND olay='musteri_iptal_talebi'", [s.id]), 1, 'ein Storno-Antrag');
  assert.strictEqual(await zaehle("SELECT count(*) AS n FROM siparis_olaylari WHERE siparis_id=$1 AND olay='iade_odeme_basarili'", [s.id]), 1, 'eine Erstattung');
  assert.strictEqual(await zaehle("SELECT count(*) AS n FROM admin_log WHERE olay='musteri.iptal' AND hedef_id=$1", [s.siparis_no]), 1, 'ein Log-Eintrag');
  assert.strictEqual((await q('SELECT deneme FROM siparis_iadeleri WHERE siparis_id=$1', [s.id])).rows[0].deneme, 1);
  // danach: erneuter Klick → 409 „zaten iade edildi“
  await assert.rejects(MI.iptalEt({ siparisNo: s.siparis_no, userId: ELIF, gerekce: 'diger', onay: true }), (x) => x.status === 409);
});

// ── Nachtrag Handy-Test (App 0.11.0, AR) ───────────────────────────────────
test('Nachtrag: Version, Siparişlerim-Layout, Schalter RTL, Werte isoliert, Slider-Zähler, gefülltes Herz', (t) => {
  const lies = (...p) => fs.readFileSync(path.join(SRC, ...p), 'utf8');
  // 1. Version: nur die Nummern isoliert, nicht der ganze Satz als LTR
  const sv = lies('components', 'kb', 'SurumEtiketi.tsx');
  assert.match(sv, /app: ltrIsole\(app, rtl\(\)\), web: ltrIsole\(__APP_VERSION__, rtl\(\)\)/);
  assert.match(sv, /return <bdi className={className}/);
  // 2. Siparişlerim: eigene Zeilenklasse, Titel bricht um, Rest darunter
  assert.match(lies('pages', 'Dashboard.tsx'), /className="kb-hs-row kb-hs-sip"/);
  const css = lies('styles', 'kb.css');
  assert.match(css, /\.kb-hs-sip \.tx b\{white-space:normal/);
  assert.match(css, /\.kb-hs-sip \.sip-r\{flex:1 1 100%/);
  // 3. Schalter in RTL von rechts
  assert.match(css, /\[dir=rtl\] \.kb-sw span\{left:auto;right:3px\}/);
  assert.match(lies('components', 'CerezBanner.tsx'), /rtl:-translate-x-5/);
  // 5. Slider-Zähler LTR
  assert.match(lies('components', 'kb', 'KbHero.tsx'), /kb-dots-zahl" dir="ltr"/);
  // 6. gefülltes Herz als Maske statt Outline-Zeichen
  const alias = fs.readFileSync(path.join(SRC, '..', 'public', 'vendor', 'tabler-icons', 'ti-filled-alias.css'), 'utf8');
  assert.match(alias, /\.ti-heart-filled:before\{content:"";[^}]*mask:url/);
  // 4. Werte (Titel, Name) in AR isoliert – Frontend-Helfer und Push-Texte
  const B = bidiLaden();
  if (B) {
    const FSI = String.fromCharCode(0x2068);
    assert.strictEqual(B.wertIsole('A*** E*** T***', true), FSI + 'A*** E*** T***' + PDI);
    assert.strictEqual(B.wertIsole('Koltuk', false), 'Koltuk');
    const s = B.kennungenIsolieren('رسالة من ' + FSI + 'iPhone 13' + PDI + ' KB-1', true);
    assert.ok(s.includes(FSI + 'iPhone 13' + PDI) && s.includes(LRI + 'KB-1' + PDI), 'FSI-Abschnitt bleibt, Kennung isoliert');
  } else t.diagnostic('typescript fehlt – bidi.ts nicht geprüft');
  const ar = P.metin('mesaj_satici', { ad: 'A*** E***', ilan: 'Koltuk' }, 'ar');
  assert.ok((ar.baslik + ar.icerik).includes(String.fromCharCode(0x2068) + 'Koltuk' + PDI), ar.icerik);
  const tr = P.metin('mesaj_satici', { ad: 'A*** E***', ilan: 'Koltuk' }, 'tr');
  assert.ok(!/[\u2066-\u2069]/.test(tr.baslik + tr.icerik), 'TR ohne Steuerzeichen');
  assert.match(lies('lib', 'bildirimMetin.ts'), /wertIsole\(tlNachSprache\(w\), rtl\(\)\)/);
});
