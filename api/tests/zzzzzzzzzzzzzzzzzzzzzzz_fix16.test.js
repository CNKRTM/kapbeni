// ════════════════════════════════════════════════════════════════════════════
//  Fix 16 (11.12.2026, Burak „bauen fehler ausmerzen“): Befunde aus E2E3.
//  1. Web-Push: VAPID + aes128gcm (Entschlüsselung im Test nach RFC 8291), Abo-API, Versand parallel zu FCM,
//     Produktbild, Dedupe, abgelaufene Abos, SSRF-Schutz, Service Worker.
//  2. Glocke mit Produktbild für Teklif/Nachricht/Bewertung; Live-Ereignis (Toast + Ton) für Teklif.
//  3. Kanal kb_oneri_v1 (ab App vc 51, ältere Geräte kb_fiyat_v1).
//  4. OG-Tags für İlan-Detail, Mağaza, Startseite.
//  5. Kein doppeltes Wasserzeichen nach „Arka planı kaldır“.
//  6. Hochformat-Fotos: contain statt cover.
//  7. Vorschaubilder = freigestellte Fassung.
//  8. Kurumsal-Bremse: geprüfte Kurumsal-Konten mit aktivem Kontingent 30 statt 3 İlanlar/Stunde.
//  11. Ein Abzeichen „Kimliği doğrulanmış kurumsal satıcı“ (Text seit Fix 23).
//  Nur Testkonten (641 bireysel ohne Geräte, 981 kurumsal), nur lesend an Buraks İlanlar (2090), keine echten
//  Push-Dienste: Web-Push geht an eine Attrappe auf 127.0.0.1 (nur in der Testinstanz erlaubt).
// ════════════════════════════════════════════════════════════════════════════
require('dotenv').config({ path: '/etc/kapbeni.env' });
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { q, pool, api, tokenFuer } = require('./_hilfe');

const WP = require('../src/lib/webPush');
const push = require('../src/lib/push');
const bild = require('../src/lib/bild');
const DL = require('../src/lib/dolandiricilik');
const SRC = path.join(__dirname, '..', '..', 'Kapbeni_Prod', 'src', 'src');
const lies = (...p) => fs.readFileSync(path.join(SRC, ...p), 'utf8');
const liesApi = (...p) => fs.readFileSync(path.join(__dirname, '..', 'src', ...p), 'utf8');

const NUTZER = 641, KURUMSAL = 981;
const b64u = (b) => Buffer.from(b).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
const b64uDec = (s) => Buffer.from(String(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64');
const hmac = (k, d) => crypto.createHmac('sha256', k).update(d).digest();

/** Browser-Seite nachbilden: Schlüsselpaar + auth wie PushManager.subscribe(). */
function browserAbo() {
  const ecdh = crypto.createECDH('prime256v1'); ecdh.generateKeys();
  const auth = crypto.randomBytes(16);
  return { ecdh, auth, p256dh: b64u(ecdh.getPublicKey()), authB64: b64u(auth) };
}
/** Entschlüsseln wie der Browser (RFC 8291/8188). */
function entschluesseln(govde, abo) {
  const salt = govde.subarray(0, 16), idlen = govde[20], asPub = govde.subarray(21, 21 + idlen), chiffre = govde.subarray(21 + idlen);
  const ua = abo.ecdh.getPublicKey();
  const geheim = abo.ecdh.computeSecret(asPub);
  const ikm = hmac(hmac(abo.auth, geheim), Buffer.concat([Buffer.from('WebPush: info\0'), ua, asPub, Buffer.from([1])]));
  const prk = hmac(salt, ikm);
  const cek = hmac(prk, Buffer.from('Content-Encoding: aes128gcm\0\x01')).subarray(0, 16);
  const nonce = hmac(prk, Buffer.from('Content-Encoding: nonce\0\x01')).subarray(0, 12);
  const d = crypto.createDecipheriv('aes-128-gcm', cek, nonce);
  d.setAuthTag(chiffre.subarray(chiffre.length - 16));
  const klar = Buffer.concat([d.update(chiffre.subarray(0, chiffre.length - 16)), d.final()]);
  assert.strictEqual(klar[klar.length - 1], 2, 'Begrenzer 0x02 (letzter Datensatz)');
  return JSON.parse(klar.subarray(0, klar.length - 1).toString('utf8'));
}
/** VAPID-Kopf prüfen (Signatur mit dem öffentlichen Schlüssel). */
function vapidPruefen(kopf, endpoint) {
  const m = /^vapid t=([^,]+), k=(.+)$/.exec(kopf);
  assert.ok(m, 'vapid-Kopf: ' + kopf);
  const [h, p, s] = m[1].split('.');
  const pub = b64uDec(m[2]);
  const key = crypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33, 65)) }, format: 'jwk' });
  assert.ok(crypto.verify('sha256', Buffer.from(`${h}.${p}`), { key, dsaEncoding: 'ieee-p1363' }, b64uDec(s)), 'Signatur gültig');
  const claims = JSON.parse(b64uDec(p).toString());
  assert.strictEqual(claims.aud, new URL(endpoint).origin);
  assert.ok(claims.exp > Date.now() / 1000 && claims.exp < Date.now() / 1000 + 24 * 3600);
  assert.strictEqual(m[2], process.env.KAPBENI_VAPID_PUBLIC);
}

// Attrappe eines Push-Dienstes (127.0.0.1, freier Port)
let dienst, port, eingang = [], antwortStatus = 201;
test.before(async () => {
  dienst = http.createServer((req, res) => {
    const teile = []; req.on('data', (c) => teile.push(c));
    req.on('end', () => { eingang.push({ url: req.url, headers: req.headers, body: Buffer.concat(teile) }); res.statusCode = antwortStatus; res.end(); });
  });
  await new Promise((r) => dienst.listen(0, '127.0.0.1', r));
  port = dienst.address().port;
});
test.after(async () => {
  await q(`DELETE FROM web_push_abonelik WHERE user_id IN ($1,$2) AND endpoint LIKE 'http://127.0.0.1:%'`, [NUTZER, KURUMSAL]);
  await q(`DELETE FROM push_log WHERE olay LIKE 'fix16-%'`);
  await q(`DELETE FROM bildirimler WHERE baslik LIKE 'FIX16-TEST%'`);
  await new Promise((r) => dienst.close(r));
  await pool.end();
});

// ── 1. Web-Push ─────────────────────────────────────────────────────────────
test('Web-Push: VAPID-Schlüssel gesetzt, Verschlüsselung entschlüsselbar (RFC 8291), Endpoint-Schutz', () => {
  assert.ok(WP.aktifMi(), 'KAPBENI_VAPID_PUBLIC/PRIVATE in /etc/kapbeni.env');
  const abo = browserAbo();
  const nutz = { baslik: 'Merhaba ğüşİ', icerik: 'x'.repeat(500), link: '/#/ilan/abc' };
  const g = WP.sifrele(JSON.stringify(nutz), abo.p256dh, abo.authB64);
  assert.strictEqual(g.readUInt32BE(16), 4096, 'rs');
  assert.deepStrictEqual(entschluesseln(g, abo), nutz);
  vapidPruefen(WP.vapidKopf('https://fcm.googleapis.com/fcm/send/abc'), 'https://fcm.googleapis.com/fcm/send/abc');
  // nur bekannte Push-Dienste über https (kein SSRF)
  for (const ok of ['https://fcm.googleapis.com/fcm/send/x', 'https://updates.push.services.mozilla.com/wpush/v2/x',
    'https://wns2-db5p.notify.windows.com/w/?token=x', 'https://web.push.apple.com/x']) assert.ok(WP.endpointGecerli(ok), ok);
  for (const nein of ['http://fcm.googleapis.com/x', 'https://evil.example.com/x', 'https://fcm.googleapis.com.evil.com/x',
    'https://user:pw@fcm.googleapis.com/x', 'file:///etc/passwd', 'https://169.254.169.254/x', 'http://127.0.0.2:80/x']) assert.ok(!WP.endpointGecerli(nein), nein);
});

test('Web-Push: Abo-API (Schlüssel, Speichern, ungültige Endpoints, Löschen)', async () => {
  const token = await tokenFuer(NUTZER);
  const k = await api('GET', '/bildirimler/web-push/anahtar');
  assert.strictEqual(k.status, 200); assert.strictEqual(k.body.aktif, true); assert.strictEqual(k.body.anahtar, process.env.KAPBENI_VAPID_PUBLIC);
  const abo = browserAbo();
  const ohne = await api('POST', '/bildirimler/web-push', { body: { endpoint: `http://127.0.0.1:${port}/x`, keys: { p256dh: abo.p256dh, auth: abo.authB64 } } });
  assert.strictEqual(ohne.status, 401, 'nur angemeldet');
  const boese = await api('POST', '/bildirimler/web-push', { token, body: { endpoint: 'https://evil.example.com/push', keys: { p256dh: abo.p256dh, auth: abo.authB64 } } });
  assert.strictEqual(boese.status, 400);
  const kaputt = await api('POST', '/bildirimler/web-push', { token, body: { endpoint: `http://127.0.0.1:${port}/x`, keys: { p256dh: 'abc', auth: 'x' } } });
  assert.strictEqual(kaputt.status, 400);
  const ep = `http://127.0.0.1:${port}/fix16-api/${crypto.randomBytes(4).toString('hex')}`;
  const r = await api('POST', '/bildirimler/web-push', { token, body: { endpoint: ep, keys: { p256dh: abo.p256dh, auth: abo.authB64 }, dil: 'de' } });
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  const { rows } = await q('SELECT user_id, dil FROM web_push_abonelik WHERE endpoint=$1', [ep]);
  assert.deepStrictEqual(rows, [{ user_id: NUTZER, dil: 'de' }]);
  const t = await api('GET', '/bildirimler/push-tercih', { token });
  assert.strictEqual(t.body.web.aktif, true); assert.ok(t.body.web.abonelik >= 1);
  const d = await api('DELETE', '/bildirimler/web-push', { token, body: { endpoint: ep } });
  assert.strictEqual(d.status, 200);
  assert.strictEqual((await q('SELECT 1 FROM web_push_abonelik WHERE endpoint=$1', [ep])).rows.length, 0);
});

test('Web-Push: Versand über push.gonderDetay parallel zu FCM, Text in Abo-Sprache, Produktbild, Dedupe, Schalter, 410 löscht', async () => {
  const abo = browserAbo();
  const ep = `http://127.0.0.1:${port}/fix16-send/${crypto.randomBytes(4).toString('hex')}`;
  assert.deepStrictEqual(await WP.kaydet(NUTZER, { endpoint: ep, keys: { p256dh: abo.p256dh, auth: abo.authB64 }, dil: 'de' }, 'test'), { ok: true });
  // Quelle Teklif 271 (İlan 2090, freigestellt) → Bild = freigestellte _sm-Fassung; nur gelesen
  eingang = []; antwortStatus = 201;
  const olay = 'fix16-' + crypto.randomBytes(4).toString('hex');
  const s = await push.gonderDetay(NUTZER, { tur: 'teklifler', olay, baslik: 'Yeni teklif: 16.000 TL', icerik: 'FIX16-TEST', link: '/#/panel/gelen-teklifler',
    kaynak: { tip: 'teklif', id: 271 } });
  assert.strictEqual(s.cihaz, 0, '641 hat keine App-Geräte');
  assert.strictEqual(s.web.gonderildi, 1, JSON.stringify(s.web));
  const e = eingang.find((x) => ep.endsWith(x.url));
  assert.ok(e, 'Attrappe hat die Push bekommen');
  assert.strictEqual(e.headers['content-encoding'], 'aes128gcm');
  assert.strictEqual(e.headers.ttl, '86400');
  vapidPruefen(e.headers.authorization, ep);
  const n = entschluesseln(e.body, abo);
  assert.match(n.baslik, /Neues Angebot|16\.000/, 'deutscher Text: ' + n.baslik);
  assert.strictEqual(n.link, '/#/panel/gelen-teklifler');
  assert.strictEqual(n.tur, 'teklifler');
  const { rows: [f] } = await q(`SELECT url FROM ilan_fotograflar WHERE ilan_id=2090 ORDER BY ana_foto DESC, sira, id LIMIT 1`);
  assert.strictEqual(n.resim, bild.kleinUrl(f.url), 'Vorschaubild = aktuelles Titelbild (_sm)');
  // Dedupe: gleiches Ereignis kein zweites Mal
  eingang = [];
  const s2 = await push.gonderDetay(NUTZER, { tur: 'teklifler', olay, baslik: 'x', link: '/' });
  assert.strictEqual(s2.web.gonderildi, 0); assert.strictEqual(eingang.length, 0);
  // Schalter „Teklifler“ aus → keine Web-Push
  await q('UPDATE users SET push_teklif=false WHERE id=$1', [NUTZER]);
  try {
    const s3 = await WP.gonder(NUTZER, { tur: 'teklifler', olay: olay + 'b', baslik: 'x' });
    assert.strictEqual(s3.durum, 'kapali');
  } finally { await q('UPDATE users SET push_teklif=true WHERE id=$1', [NUTZER]); }
  // abgelaufenes Abo (410) wird gelöscht
  antwortStatus = 410;
  const s4 = await WP.gonder(NUTZER, { tur: 'mesajlar', olay: olay + 'c', baslik: 'x', webResim: null });
  antwortStatus = 201;
  assert.strictEqual(s4.hata, 1);
  assert.strictEqual((await q('SELECT 1 FROM web_push_abonelik WHERE endpoint=$1', [ep])).rows.length, 0, '410 → Abo gelöscht');
  const { rows: log } = await q(`SELECT durum, platform FROM push_log WHERE olay LIKE $1 AND platform='web' ORDER BY id`, [olay + '%']);
  assert.deepStrictEqual(log.map((l) => l.durum + '/' + l.platform), ['gonderildi/web', 'gecersiz/web']);
});

test('Web-Push: Oberfläche – Service Worker, Erlaubnis nur per Klick, Abmelden, nie in der App', () => {
  const sw = fs.readFileSync(path.join(SRC, '..', 'public', 'sw.js'), 'utf8');
  assert.match(sw, /addEventListener\('push'/); assert.match(sw, /showNotification/); assert.match(sw, /image/);
  assert.match(sw, /addEventListener\('notificationclick'/); assert.match(sw, /u\.origin === self\.location\.origin/, 'nur eigene Herkunft');
  assert.doesNotMatch(sw, /addEventListener\('fetch'/, 'kein Offline-Cache');
  const w = lies('lib', 'webPush.ts');
  assert.match(w, /!IST_APP/); assert.match(w, /Notification\.requestPermission\(\)/);
  // requestPermission nur in webPushAc (aus einem Klick), nicht in webPushBaslat/Durum
  const baslat = w.slice(w.indexOf('export async function webPushBaslat'));
  assert.doesNotMatch(baslat, /requestPermission/);
  assert.match(w, /ve\.del\('\/bildirimler\/web-push'/);
  const p = lies('lib', 'push.ts');
  assert.match(p, /if \(!IST_APP\) \{ webPushCikis\(\); return \}/, 'Abmelden löscht das Browser-Abo');
  const ba = lies('components', 'kb', 'BildirimAyarlari.tsx');
  assert.match(ba, /onClick=\{webAc\}/); assert.match(ba, /onClick=\{webKapat\}/);
  const z = lies('components', 'BildirimZili.tsx');
  assert.match(z, /onClick=\{webAcTikla\}/, 'Hinweis in der Glocke mit Knopf');
});

// ── 2./7. Glocke mit Produktbild, Live-Ereignis ─────────────────────────────
test('Glocke: Teklif-Meldung trägt das Produktbild (freigestellte Fassung), Live-Ereignis für Teklif', async () => {
  const { rows: [b] } = await q(`INSERT INTO bildirimler(user_id, tip, baslik, icerik, link, kaynak_tip, kaynak_id)
    VALUES($1,'teklif_yeni','FIX16-TEST Yeni teklif: 1 TL',NULL,'/#/panel/gelen-teklifler','teklif',271) RETURNING id`, [NUTZER]);
  const token = await tokenFuer(NUTZER);
  const r = await api('GET', '/bildirimler?limit=50', { token });
  assert.strictEqual(r.status, 200);
  const z = r.body.bildirimler.find((x) => x.id === b.id);
  const { rows: [f] } = await q(`SELECT url, orijinal_url FROM ilan_fotograflar WHERE ilan_id=2090 ORDER BY ana_foto DESC, sira, id LIMIT 1`);
  assert.strictEqual(z.resim, bild.kleinUrl(f.url));
  if (f.orijinal_url) assert.match(z.resim, /_ap\d+_sm\.webp$/, 'freigestellte Fassung');
  assert.strictEqual(z.ilan_kapali, undefined, 'keine Sperre für Teklif');
  // Live-Ereignis + Ton für Teklif (Server und SPA)
  const bl = require('../src/lib/bildirim');
  for (const tip of ['teklif_yeni', 'teklif_karsi', 'teklif_kabul', 'teklif_red']) assert.ok(bl.CANLI_TIPLER.has(tip), tip);
  assert.match(liesApi('lib', 'bildirim.js'), /olay: `bildirim:\$\{bildirimId\}:\$\{tip\}`/);
  const u = lies('components', 'kb', 'UygulamaIciBildirim.tsx');
  assert.match(u, /d\.tip === 'bildirim' && d\.olay/); assert.match(u, /if \(document\.visibilityState === 'visible'\) sesCal\(\)/);
  assert.match(lies('components', 'BildirimZili.tsx'), /data-testid="bildirim-resim"/);
});

test('Vorschaubilder: eine Regel (Hauptfoto, sonst erstes) für Teklif, Mesajlar, Bewertungen, Favoriten', () => {
  assert.match(bild.anaFotoSql('i'), /ORDER BY f\.ana_foto DESC, f\.sira, f\.id LIMIT 1/);
  for (const f of [['routes', 'teklifler.js'], ['routes', 'mesajlar.js'], ['lib', 'degerlendirme.js'], ['routes', 'favoriler.js']]) {
    const s = liesApi(...f);
    assert.doesNotMatch(s, /WHERE ilan_id=i\.id AND ana_foto=true LIMIT 1/, f.join('/'));
    assert.match(s, /ORDER BY ana_foto DESC, sira, id LIMIT 1/, f.join('/'));
  }
});

// ── 3. Kanal Öneriler ───────────────────────────────────────────────────────
test('Kanal kb_oneri_v1: ab App vc 51, ältere Geräte kb_fiyat_v1, Ton/Sessiz-Kanäle unverändert', () => {
  assert.strictEqual(push.TURLER.oneri.kanal, 'kb_oneri_v1');
  assert.strictEqual(push.kanalFuerGeraet('oneri', 'kapbeni', 51), 'kb_oneri_v1');
  assert.strictEqual(push.kanalFuerGeraet('oneri', 'kapbeni', 50), 'kb_fiyat_v1');
  assert.strictEqual(push.kanalFuerGeraet('oneri', 'kapbeni', null), 'kb_fiyat_v1');
  assert.strictEqual(push.kanalFuerGeraet('oneri', 'telefon', 51), 'kb_telefon_v1');
  assert.strictEqual(push.kanalFuerGeraet('fiyat', 'kapbeni', 51), 'kb_fiyat_v1');
  assert.strictEqual(push.kanalFuerGeraet('mesajlar', 'kapbeni', 40), 'kb_mesajlar_v1');
  const k = lies('lib', 'push.ts');
  assert.match(k, /id: 'kb_oneri_v1', name: 'Öneriler'[^\n]*importance: 4[^\n]*sound: 'kb_msg'/);
});

// ── 4. OG-Tags ──────────────────────────────────────────────────────────────
test('OG-Tags: İlan-Detail (Titel, Bild = freigestelltes Hauptbild), Mağaza, unbekannt → Standard, Startseite', async () => {
  const { rows: [i] } = await q(`SELECT i.uuid, i.baslik, ${bild.anaFotoSql('i')} AS foto FROM ilanlar i WHERE i.id=2090`);
  const basis = (process.env.TEST_API || 'http://127.0.0.1:3001/api').replace(/\/api$/, '');
  const r = await fetch(`${basis}/api/og/ilan/${i.uuid}`, { headers: { Host: 'test.kapbeni.com' } });
  assert.strictEqual(r.status, 200);
  const h = await r.text();
  const meta = (k) => (new RegExp(`<meta (?:property|name)="${k}" content="([^"]*)"`).exec(h) || [])[1];
  assert.ok(meta('og:title').startsWith(i.baslik.slice(0, 20).replace(/&/g, '&amp;').replace(/"/g, '&quot;')), meta('og:title'));
  assert.ok(meta('og:image').endsWith(i.foto), 'og:image = Hauptbild ' + meta('og:image'));
  assert.match(meta('og:image'), /^https:\/\//);
  assert.strictEqual(meta('twitter:card'), 'summary_large_image');
  assert.ok(meta('og:description').length > 10);
  assert.strictEqual((h.match(/property="og:title"/g) || []).length, 1, 'genau ein og:title');
  assert.match(h, /history\.replaceState\(null,'',"\/#\/ilan\//, 'Menschen → Hash-Adresse');
  assert.match(h, /<script type="module"/, 'normale SPA');
  // wie index.html von nginx: keine CSP der API (sonst blockt script-src 'self' das Umleitungs-Skript)
  assert.strictEqual(r.headers.get('content-security-policy'), null, 'keine CSP');
  assert.strictEqual(r.headers.get('cross-origin-opener-policy'), null, 'kein COOP');
  // unbekannt / Unsinn → Standard, kein Fehler, kein Skript-Einschleusen
  const u = await (await fetch(`${basis}/api/og/ilan/%3Cscript%3Ealert(1)%3C%2Fscript%3E`)).text();
  assert.doesNotMatch(u, /<script>alert/); assert.match(u, /og:image" content="https:\/\/[^"]+\/og-kapbeni\.png"/);
  // Mağaza 981
  const { rows: [s] } = await q('SELECT uuid, firma_adi FROM users WHERE id=$1', [KURUMSAL]);
  const m = await (await fetch(`${basis}/api/og/satici/${s.uuid}`)).text();
  assert.match(m, /property="og:type" content="profile"/);
  assert.match(m, /property="og:image" content="https:\/\//);
  // Startseite statisch in index.html, Teilen über /ilan/<id>
  const idx = fs.readFileSync(path.join(SRC, '..', 'index.html'), 'utf8');
  for (const k of ['og:title', 'og:description', 'og:image', 'twitter:card']) assert.match(idx, new RegExp(`"${k}"`), k);
  assert.match(lies('components', 'PaylasMenu.tsx'), /\/ilan\/\$\{encodeURIComponent\(ilanId\)\}/);
  assert.doesNotMatch(lies('components', 'PaylasMenu.tsx'), /\/#\/ilan\/\$\{encodeURIComponent\(ilanId\)\}`/);
});

// ── 5. Wasserzeichen ────────────────────────────────────────────────────────
test('Arka planı kaldır: kein zweites Wasserzeichen (_lg ohne neues Zeichen), normaler Upload weiter mit Zeichen', async () => {
  const sharp = require('sharp');
  const grau = await sharp({ create: { width: 900, height: 700, channels: 3, background: { r: 200, g: 200, b: 200 } } }).jpeg().toBuffer();
  const mit = await bild.bildVarianten(grau);
  const ohne = await bild.bildVarianten(grau, {}, { zeichen: false });
  const st = async (b) => (await sharp(b).stats()).channels[0].stdev;
  assert.ok(await st(mit.lg) > 1, 'normaler Upload trägt das Zeichen');
  assert.ok(await st(ohne.lg) < 0.5, 'arka plan: kein neues Zeichen');
  assert.ok(await st(ohne.sm) < 0.5 && await st(mit.sm) < 0.5, '_sm immer ohne');
  assert.match(liesApi('routes', 'ilanlar.js'), /bildVarianten\(f\.buffer, await medyaAyar\.bildAyar\(\), \{ zeichen: yerelQuelle \}\)/);   // Fix 17: neues Zeichen nur bei yerel=1 (eigene Originaldatei vom Gerät)
});

// ── 6. Hochformat ───────────────────────────────────────────────────────────
test('Hochformat-Fotos: contain auf weichem Hintergrund (Karte, Detail-Galerie)', () => {
  const r = lies('components', 'IlanResim.tsx');
  assert.match(r, /naturalHeight > i\.naturalWidth \* 1\.1/); assert.match(r, /kb-hoch/);
  assert.match(lies('pages', 'Details.tsx'), /onLoad=\{hochformatMarkieren\}/);
  const css = lies('styles', 'kb.css');
  assert.match(css, /\.kb-card \.ph img\.kb-hoch,\.kb-det-gal img\.kb-hoch[^{]*\{object-fit:contain;background:/);
});

// ── 8. Kurumsal-Bremse ──────────────────────────────────────────────────────
test('Stundenbremse: geprüfte Kurumsal-Konten mit aktivem Kontingent 30, andere 3 (nur lesend)', async () => {
  const db = { query: (s, p) => q(s, p) };
  const g = await DL.grenzen(db);
  assert.strictEqual(g.kurumsalIlan, 30);
  assert.strictEqual(await DL.kurumsalIlanGrenze(db, KURUMSAL, g, 3), 30, '981: kurumsal, Kimlik geprüft, Kontingent aktiv');
  assert.strictEqual(await DL.kurumsalIlanGrenze(db, NUTZER, g, 3), 3, '641 bireysel');
  // Attrappe: Kurumsal ohne Kontingent/Kimlik → Abfrage leer → 3
  assert.strictEqual(await DL.kurumsalIlanGrenze({ query: async () => ({ rows: [] }) }, 1, g, 3), 3);
  const src = liesApi('lib', 'dolandiricilik.js');
  assert.match(src, /u\.hesap_tipi='kurumsal' AND u\.tc_dogrulandi=true/);
  assert.match(src, /sk\.iptal_at IS NULL AND sk\.bitis > now\(\)/);
  assert.match(liesApi('lib', 'siteAyar.js'), /\['limit_kurumsal_ilan_saat'/);
});

// ── 11. Abzeichen + Texte in 7 Sprachen ─────────────────────────────────────
test('Abzeichen „Kimliği doğrulanmış kurumsal satıcı“ (Fix 23, vorher „… ve kayıtları …“): ein Block statt zwei Chips', () => {
  const g = lies('components', 'kb', 'GuvenRozeti.tsx');
  assert.match(g, /!!kurumsal && !!kayitliSatici && tcDurumu === 'dogrulandi'/);
  assert.match(g, /t\('Kimliği doğrulanmış kurumsal satıcı'\)/);
  assert.doesNotMatch(g, /kayıtları doğrulanmış/, 'Fix 23: VKN nur Prüfziffer, kein Registerabgleich');
  const d = lies('pages', 'Details.tsx');
  assert.match(d, /!kurumsalDogrulandi\(kurumsalMi, kurumsal\?\.kayitli/);
  assert.match(d, /Nasıl doğrulanır\?/, '„Nasıl doğrulanır?“ bleibt');
  assert.match(lies('pages', 'SellerProfile.tsx'), /<GuvenRozeti kurumsal=\{!!kurumsal\}/);
});

test('Texte Fix 16 in allen 6 Übersetzungen vollständig, Schlüssel kommen im Quelltext vor', () => {
  const m = /const s: Record<string, string> = \{([\s\S]*?)\n\}/.exec(fs.readFileSync(path.join(SRC, 'i18n', 'de', 'fix16.ts'), 'utf8'));
  const schluessel = [...m[1].matchAll(/^\s*"((?:[^"\\]|\\.)*)":/gm)].map((x) => JSON.parse('"' + x[1] + '"'));
  assert.ok(schluessel.length >= 18);   // Fix 23: zwei Abzeichen-Schlüssel nach fix23.ts verschoben
  const quellen = [lies('components', 'kb', 'BildirimAyarlari.tsx'), lies('components', 'BildirimZili.tsx'), lies('components', 'kb', 'GuvenRozeti.tsx'),
    lies('lib', 'push.ts'), liesApi('routes', 'bildirimler.js'), liesApi('lib', 'webPush.js')].join('\n');
  for (const k of schluessel) assert.ok(quellen.includes(k), 'im Quelltext: ' + k);
  for (const d of ['en', 'ar', 'ru', 'uk', 'az']) {
    const t = fs.readFileSync(path.join(SRC, 'i18n', d, 'fix16.ts'), 'utf8');
    for (const k of schluessel) assert.ok(t.includes(JSON.stringify(k) + ':'), `${d}: ${k}`);
    assert.doesNotMatch(t, /güvence|güvenli ödeme|Treuhand|Kargo takibi/i);
  }
});
