const router = require('express').Router();
const { girisKaydet } = require('../services/geoService');
// Fix 35: natives bcrypt (rechnet in libuv-Threads auf allen Kernen). bcryptjs belegte den einzigen Node-Thread:
// 2 Anmeldungen/s, und alle anderen Anfragen warteten mit. Alte $2a$-Hashes bleiben gültig.
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { query, auditLog } = require('../db/pool');
require('dotenv').config({ path: '/etc/kapbeni.env' });
const { telefonNormalize, vergiNoGecerli, tcknGecerli, TELEFON_HATA, VKN_HATA } = require('../lib/dogrula');
const crypto = require('crypto');

// T.C. kimlik no (Stufe D1): Prüfung, HMAC und Status laufen über services/tcDogrulama.js
// (Schalter TC_DOGRULAMA_MODU). Gespeichert wird NIE der Klartext (tc_hmac + tc_maske), die T.C.
// wird weder geloggt noch in audit_log/olay geschrieben.
const tcModul = require('../services/tcDogrulama');
// Paket A (Sammelliste 4, P14 – 06.12.2026): Die Kayıt fragt KEINE T.C. mehr ab. Die T.C. kommt nur noch
// aus dem Chip der Kimlik (App-Ablauf routes/kimlikApp.js). Die manuelle Eingabe (tcVerisi) ist entfernt.
/** Doğum yılı freiwillig (alte App-Bundles schicken es noch): gültig → Zahl, sonst null. */
function yilFrei(b) {
  const yil = parseInt(String(b?.dogum_yili || ''), 10);
  return yil >= 1900 && yil <= new Date().getFullYear() - 18 ? yil : null;
}
const hesapSilme = require('../lib/hesapSilme');
const entegrasyon = require('../lib/entegrasyon');
const { testHostMu, siteKok } = require('../lib/host');
const olay = require('../lib/olay');

// Android-App (App-Vertrag 2): Die gebündelte SPA schickt bei jedem API-Aufruf
// X-Kapbeni-Istemci: android/<version>. Turnstile läuft in der WebView (Origin https://localhost)
// nicht – dafür gelten für diese Anfragen strengere Limits (appSinirlari in index.js).
// RISIKO: Der Header ist fälschbar; wer ihn setzt, umgeht Turnstile und landet in den engeren
// Limits. Abhilfe: lib/appKanit.js (Play Integrity), Pflicht per Admin-Schalter app_kanit_mod.
const APP_ISTEMCI_RE = /^android\/[0-9A-Za-z._-]{1,20}$/;
const appIstemci = (req) => APP_ISTEMCI_RE.test(String(req.headers['x-kapbeni-istemci'] || '').trim());

// Turnstile (Admin → Entegrasyonlar): live = siteverify, test/disabled = keine Pruefung.
async function turnstileKontrol(req, res) {
  if (appIstemci(req)) return require('../lib/appKanit').izin(query, req, res);   // Fix 35: Beweis über Google Play
  const r = await entegrasyon.turnstileDogrula(req.body?.turnstile, req.headers['x-real-ip'] || req.ip, { testHost: testHostMu(req) });
  if (r.ok) return true;
  res.status(400).json({ hata: r.hata || 'Güvenlik doğrulaması başarısız', alan: 'turnstile' });
  return false;
}

// Oeffentlich: Turnstile-Site-Key und Google-Status fuer AuthModal (keine Geheimnisse).
router.get('/yapilandirma', async (req, res) => {
  let turnstile = { aktif: false, mod: 'disabled', siteKey: null }, google = { aktif: false }, apple = { aktif: false };
  try { turnstile = await entegrasyon.turnstileGenel({ testHost: testHostMu(req) }); } catch {}
  try { google = { aktif: !!(await entegrasyon.googleAyar('musteri')) }; } catch {}
  try { apple = { aktif: !!(await entegrasyon.appleAyar()) }; } catch {}
  // Sammelliste 2: Push (Punkt 19) und Zahlungslogos im Footer (Punkt 16) erst sichtbar, wenn live
  let push = { aktif: false }, odeme = { logolar: false };
  try { push = { aktif: !!(await require('../lib/push').aktifMi()) }; } catch {}
  // Zahlungsleiste und Social-Links pflegt der Admin unter „Sosyal Medya & Ödeme“ (site_ayarlari, 06.12.2026)
  const sosyal = {};
  // Compendus-Siegel (Spur B, 23.12.2026): publicId fürs selbst-injizierende seal.js von security.compendus.com.
  // Leer => kein Siegel/keine Bewertungs-Lasche. Wird gesetzt, sobald Sitzung 60 den publicId für kapbeni.com liefert.
  // siegel_sichtbar='0' blendet Siegel, Lasche und Security-Slider aus, ohne die Kennung zu löschen (24.12.2026).
  let siegel = { publicId: '' }, siegelAus = false;
  try {
    const { rows } = await query("SELECT anahtar, deger FROM site_ayarlari");
    for (const r of rows) {
      if (r.anahtar.startsWith('sosyal_') && /^https:\/\//.test(r.deger)) sosyal[r.anahtar.slice(7)] = r.deger;
      if (r.anahtar === 'odeme_logolari') odeme = { logolar: r.deger === '1' };
      if (r.anahtar === 'siegel_public_id' && r.deger) siegel = { publicId: r.deger };
      if (r.anahtar === 'siegel_sichtbar' && r.deger === '0') siegelAus = true;
    }
  } catch {}
  res.json({ turnstile, google, apple, push, odeme, sosyal, siegel: siegelAus ? { publicId: '' } : siegel });
});

const token = (user) => jwt.sign(
  // tv = token_version: Passwort-Reset, Şifre değiştir und „Tüm cihazlardan çık“ erhöhen sie,
  // die Middleware lehnt ältere Tokens ab (E2E 1, 02.12.2026 – vorher wurde tv nie geprüft).
  { id: user.id, uuid: user.uuid, rol: user.rol, kaynak: 'api', tv: user.token_version || 0 },
  process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRES_IN }
);

// Gemeinsamer Kern fuer Bireysel- und Kurumsal-Registrierung.
// Telefon wird hier auf E.164 gebracht (lib/dogrula.js) — vorher landete jede
// Schreibweise ungeprueft in users.phone, und der Dublettencheck verglich roh.
async function kayitOlustur(req, res, ekstra = {}, nachher = null) {
  const { email, phone, password, ad, soyad, sehir, ilce } = req.body;
  if (!email || !password) return res.status(400).json({ hata: 'Gerekli alanlar eksik' });
  if (String(password).length < 8) return res.status(400).json({ hata: 'Şifre en az 8 karakter olmalı.', alan: 'password' });
  // Telefon ist freiwillig (keine SMS-Pflicht, UI A Stufe 2); wenn angegeben, dann gueltig.
  const np = String(phone || '').trim() ? telefonNormalize(phone) : null;
  if (String(phone || '').trim() && !np) return res.status(400).json({ hata: TELEFON_HATA, alan: 'phone' });
  const mail = String(email).trim().toLowerCase();
  const mevcut = await query('SELECT id FROM users WHERE lower(email)=$1 OR ($2::text IS NOT NULL AND phone=$2)', [mail, np]);
  if (mevcut.rows[0]) return res.status(409).json({ hata: 'Email veya telefon zaten kayıtlı' });
  const hash = await bcrypt.hash(password, 12);
  // Die Domain @test.kapbeni.com ist für Testkonten reserviert: sofort als Testdaten markieren (E2E 1)
  if (mail.endsWith('@test.kapbeni.com')) ekstra = { ...ekstra, test_verisi: true };
  const sp = Object.keys(ekstra);
  const { rows } = await query(
    `INSERT INTO users(email,phone,password_hash,ad,soyad,sehir,ilce${sp.map(k => ',' + k).join('')})
     VALUES($1,$2,$3,$4,$5,$6,$7${sp.map((_, i) => ',$' + (8 + i)).join('')}) RETURNING *`,
    [mail, np, hash, ad, soyad, sehir, ilce, ...sp.map(k => ekstra[k])]
  );
  // musteri_no (KP-JJJJ-NNNNNNN) vergibt der DB-Trigger trg_musteri_no beim INSERT.
  await auditLog('user.kayit', 'api', { userId: rows[0].id, ip: req.ip, detay: ekstra.hesap_tipi ? { hesap_tipi: ekstra.hesap_tipi } : undefined });
  await query("UPDATE users SET kullanici_no='SG-'||LPAD(id::TEXT,8,'0') WHERE id=$1",[rows[0].id]);
  if (nachher) await nachher(rows[0].id).catch((e) => console.error('[auth/kayit nachher]', e.message));
  girisKaydet(query, rows[0].id, req, true, 'kayit');
  res.status(201).json({ token: token(rows[0]),
    user: { id: rows[0].id, email: mail, ad, soyad, musteri_no: rows[0].musteri_no || null } });
}

// Kayıt
router.post('/kayit', async (req, res) => {
  try {
    if (!await turnstileKontrol(req, res)) return;
    if (!String(req.body?.ad || '').trim() || !String(req.body?.soyad || '').trim())
      return res.status(400).json({ hata: 'Ad ve soyad zorunludur.', alan: 'ad' });
    // P14: keine T.C. bei der Kayıt; mitgeschickte tc_no (alte Bundles) wird ignoriert.
    await kayitOlustur(req, res, { dogum_yili: yilFrei(req.body) });
  }
  catch(e) { console.error('[auth/kayit]', e.message); res.status(500).json({ hata: 'Kayıt olunamadı. Lütfen tekrar deneyin.' }); }
});

// Kurumsal kayıt (G2): Pflichtangaben über lib/kurumsal.js. Bei der Kayıt Pflicht: İşletme türü, Unvan,
// VKN/TCKN (Prüfziffer), Vergi dairesi, Açık adres, Telefon, Yetkili, Ticaret/Esnaf sicil no (Fix 11) und bei Esnaf
// die Oda. MERSİS und KEP können im Hesabım nachgetragen werden; das Abzeichen „Kayıtlı satıcı“ gibt es erst, wenn alles vollständig ist.
const kurumsalLib = require('../lib/kurumsal');
const KAYIT_PFLICHT = ['isletme_turu', 'firma_adi', 'vkn', 'vergi_dairesi', 'ticari_adres', 'isletme_telefon', 'yetkili_kisi'];
router.post('/kurumsal-kayit', async (req, res) => {
  try {
    if (!await turnstileKontrol(req, res)) return;
    const b = req.body || {};
    const eingabe = {};
    for (const k of kurumsalLib.ALANLAR) if (b[k] !== undefined) eingabe[k] = b[k];
    if (eingabe.isletme_telefon === undefined) eingabe.isletme_telefon = b.phone || '';
    if (!String(eingabe.isletme_eposta || '').trim()) eingabe.isletme_eposta = b.email || '';
    if (eingabe.isletme_turu === undefined) eingabe.isletme_turu = String(b.vkn || '').replace(/\D/g, '').length === 11 ? 'sahis' : 'sirket';
    const r = kurumsalLib.dogrula(eingabe);
    if (r.hata) return res.status(400).json({ hata: r.hata, alan: r.alan });
    // Fix 11 (N3): dieselben Pflichtfelder wie für „Kayıtlı satıcı“ (lib/kurumsal.pflicht): Ticaret/Esnaf sicil no
    // und bei Esnaf die Oda sind jetzt schon bei der Kayıt Pflicht – das Formular markiert sie mit *.
    const eksik = [...new Set([...KAYIT_PFLICHT, ...kurumsalLib.pflicht(r.werte.isletme_turu)])].find((k) => !r.werte[k]);
    if (eksik) return res.status(400).json({ hata: `${kurumsalLib.ETIKET[eksik]} zorunludur.`, alan: eksik });
    // Auch bei Kurumsal ist die einzige Pruefung die Kimlik des Yetkili – seit P14 per Chip in der App,
    // nicht mehr als Eingabe bei der Kayıt.
    // Name des Ansprechpartners als ad/soyad uebernehmen, damit Listen nicht leer sind.
    const teile = r.werte.yetkili_kisi.split(/\s+/).filter(Boolean);
    req.body.ad = req.body.ad || teile.slice(0, -1).join(' ') || teile[0] || null;
    req.body.soyad = req.body.soyad || (teile.length > 1 ? teile[teile.length - 1] : null);
    const ekstra = { hesap_tipi: 'kurumsal', ...r.werte, dogum_yili: yilFrei(b) };
    const kayitli = kurumsalLib.kayitliMi(ekstra);
    ekstra.kayitli_satici = kayitli;
    if (kayitli) ekstra.kayitli_satici_at = new Date();
    await kayitOlustur(req, res, ekstra, async (uid) => {
      // Verlauf: Ausgangsstand der Pflichtangaben (ohne T.C.)
      for (const k of Object.keys(r.werte)) {
        if (r.werte[k]) await query("INSERT INTO kurumsal_bilgi_gecmisi(user_id, alan, eski, yeni, degistiren, ip) VALUES($1,$2,NULL,$3,'kayit',$4)",
          [uid, k, r.werte[k], olay.istemciIp(req)]);
      }
    });
  } catch(e) { console.error('[auth/kurumsal-kayit]', e.message); res.status(500).json({ hata: 'Kurumsal kayıt olunamadı. Lütfen tekrar deneyin.' }); }
});

// Giriş
const GIRIS_HATA = 'E-posta veya şifre hatalı.';
router.post('/giris', async (req, res) => {
  try {
    if (!await turnstileKontrol(req, res)) return;
    const { email, password } = req.body;
    const { rows } = await query('SELECT * FROM users WHERE lower(email)=lower($1)', [String(email || '').trim()]);
    // E2E 1: gleiche Meldung für unbekannte E-Mail und falsches Passwort (keine Konto-Erkundung)
    if (!rows[0] || rows[0].durum === 'silindi') return res.status(401).json({ hata: GIRIS_HATA });
    // Fehlversuche ins Ereignisprotokoll (nur bei bekanntem Konto, sonst ohne Bezug)
    const fehlversuch = (sebep) => olay.kaydet(req, { userId: rows[0].id, olay: 'giris_basarisiz', detay: { sebep } });
    // silme_bekliyor darf sich anmelden — die Anmeldung widerruft den Antrag (s. u.).
    // Stufe C2: erst das Passwort, dann die Sperre — vorher bekam jeder, der nur die E-Mail kannte,
    // den Sperrgrund (ban_sebebi) zu sehen.
    if (!await bcrypt.compare(password, rows[0].password_hash)) {
      fehlversuch('sifre');
      return res.status(401).json({ hata: GIRIS_HATA });
    }
    if (!['aktif', 'silme_bekliyor'].includes(rows[0].durum)) {
      fehlversuch('hesap_' + rows[0].durum);
      return res.status(403).json({ hata: 'Hesabınız askıya alındı', sebep: rows[0].ban_sebebi || null });
    }
    // Auftragssammlung H: Anmeldung innerhalb der 30 Tage hebt die Loeschung auf.
    let bilgi = null;
    if (rows[0].durum === 'silme_bekliyor' && await hesapSilme.silmeIptal(rows[0].id, { ip: req.ip })) {
      bilgi = 'Hesap silme talebiniz iptal edildi. Hesabınız ve ilanlarınız yeniden aktif.';
    }
    await auditLog('user.giris', 'api', { userId: rows[0].id, ip: req.ip });
    girisKaydet(query, rows[0].id, req, true);
    res.json({ token: token(rows[0]), bilgi, silme_iptal: !!bilgi,
      user: { id: rows[0].id, email: rows[0].email, ad: rows[0].ad, musteri_no: rows[0].musteri_no } });
  } catch(e) { console.error('[auth/giris]', e.message); res.status(500).json({ hata: 'Giriş yapılamadı. Lütfen tekrar deneyin.' }); }
});

// Profil (token ile)
router.get('/ben', require('../middleware/auth').authMiddleware, async (req, res) => {
  const { rows } = await query(
    `SELECT u.*, k.durum as kyc_durum FROM users u
     LEFT JOIN kyc_results k ON k.user_id=u.id AND k.id=(SELECT MAX(id) FROM kyc_results WHERE user_id=u.id)
     WHERE u.id=$1`, [req.user.id]
  );
  const u = rows[0];
  delete u.password_hash;
  // Geheimnisse/Hashes nicht an den Browser. P14: die T.C. geht nirgends raus, auch nicht maskiert.
  // D1: Status aus dem T.C.-Modul; kayıtlı = bekliyor oder dogrulandi. Nie Hash/HMAC/Referenz.
  u.tc_dogrulama_durumu = tcModul.durumu(u);
  u.tc_kayitli = ['bekliyor', 'dogrulandi'].includes(u.tc_dogrulama_durumu);
  u.tc_dogrulandi = u.tc_dogrulama_durumu === 'dogrulandi';
  u.tc_zorunlu = tcModul.zorunlu();
  // NetGSM OTP Stufe 2: aktuelle Nummer per SMS-Code bestätigt (Pflicht vor der Kimlik-Prüfung)
  u.telefon_sms_dogrulandi = !!(u.phone && u.telefon_dogrulanan === u.phone && u.telefon_dogrulama_zamani);
  for (const k of ['tc_no_hash', 'tc_hmac', 'tc_maske', 'tc_dogrulama_referans', 'telefon_otp', 'email_dogrulama_token', 'reset_token', 'reset_token_exp']) delete u[k];
  // Sitzung 24: Link-Sitzung aus der Mail (nur İlanlarım und Kasse) – die SPA zeigt dann einen Hinweis
  u.oturum_kapsam = req.girisKapsam || null;
  res.json(u);
});

// Sitzung 24: Login-Link aus der Mail einlösen (einmal, 30 min, Zweck super_kasse; lib/girisBaglantisi.js).
// Antwort: Sitzungs-Token mit kapsam 'super_kasse' (nur İlanlarım + Kasse). Rate-Limit in index.js.
router.post('/giris-baglantisi', async (req, res) => {
  const GB = require('../lib/girisBaglantisi');
  try {
    const r = await GB.kullan(req.body?.token, { ip: olay.istemciIp(req), ua: req.headers['user-agent'] });
    if (!r.ok) {
      const hata = r.durum === 'suresi_doldu' ? 'Bağlantının süresi doldu. Lütfen giriş yapın.'
        : r.durum === 'kullanildi' ? 'Bu bağlantı daha önce kullanıldı. Lütfen giriş yapın.'
        : r.durum === 'hesap' ? 'Hesap kullanılamıyor.' : 'Bağlantı geçersiz. Lütfen giriş yapın.';
      return res.status(r.durum === 'gecersiz' ? 400 : 410).json({ hata, durum: r.durum });
    }
    res.json({ token: r.oturumToken, kapsam: GB.AMAC, ilan_uuid: r.ilanUuid });
  } catch (e) { console.error('[auth] giris-baglantisi', e.message); res.status(500).json({ hata: 'İşlem yapılamadı' }); }
});

// T.C. kimlik no von Hand nachtragen: seit Paket A (P14, 06.12.2026) abgeschaltet. Die T.C. kommt nur noch
// aus dem Chip (App „Kimliğimi doğrula“). Alte App-Bundles bekommen eine klare Meldung.
router.put('/tc', require('../middleware/auth').authMiddleware, (req, res) => {
  res.status(410).json({ hata: 'T.C. kimlik numarası artık elle girilmiyor. Kimliğini Kap Beni uygulamasında doğrula.', kod: 'kimlik_app' });
});

// ── Google ile giriş (Gerüst v1.21, fertig v1.59) ────────────────────────
// Freigegeben nur, wenn Admin → Entegrasyonlar → „Google ile Giriş (Müşteri)“ live
// und vollständig ist (Client-ID/Secret/Redirect trägt Burak ein). Bis dahin 404.
// Google ersetzt nur Anmeldung/Registrierung: die T.C. kimlik no wird wie bisher erst
// beim İlan vermek per Kimlik-Prüfung in der App verlangt (P14). Telefon bleibt leer
// (users.phone ist nullable, freiwillig wie bei der normalen Kayıt).
// Login-CSRF: Der state ist ein signiertes JWT mit Nonce; dieselbe Nonce liegt in einem
// kurzlebigen HttpOnly-Cookie (nur Pfad /api/auth/google, KEIN Auth-Cookie — die API
// authentifiziert weiterhin nur per Bearer). Ohne passende Nonce kein Login.
const G_COOKIE = 'kb_g_st';
const gCookieLesen = (req) => {
  const m = String(req.headers.cookie || '').match(new RegExp('(?:^|;\\s*)' + G_COOKIE + '=([a-f0-9]{32})'));
  return m ? m[1] : null;
};
const gCookieSetzen = (res, wert, maxAge) => res.append('Set-Cookie',
  `${G_COOKIE}=${wert}; Path=/api/auth/google; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`);
// Redirect-URI passend zum aufgerufenen Host (kapbeni.com / test.kapbeni.com), sonst die erste.
const gRedirectWaehlen = (cfg, req) => {
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim().toLowerCase();
  return cfg.redirectUris.find((u) => { try { return new URL(u).host.toLowerCase() === host; } catch { return false; } }) || cfg.redirectUris[0];
};

/**
 * Gemeinsamer Kern für Google- und Apple-Login (v1.60 aus dem Google-Callback v1.59 herausgelöst, Verhalten gleich):
 * Konto über <spalte> (google_id | apple_id) oder die vom Anbieter bestätigte E-Mail finden, sonst anlegen.
 * Die T.C. kimlik no kommt wie bisher erst beim İlan vermek. Leitet selbst weiter (geri).
 */
async function sozialGiris(req, geri, { yontem, spalte, sub, email, ad, soyad }, basarili = null) {
  if (!['google_id', 'apple_id'].includes(spalte)) throw new Error('spalte');
  let { rows } = await query(`SELECT * FROM users WHERE ${spalte}=$1 OR lower(email)=$2 ORDER BY (${spalte}=$1) DESC LIMIT 1`, [sub, email]);
  let u = rows[0];
  if (u && !['aktif', 'silme_bekliyor'].includes(u.durum)) return geri('?giris_hata=hesap');
  // Ein anderes Anbieter-Konto darf ein bereits verknüpftes Kap-Beni-Konto nicht übernehmen
  if (u && u[spalte] && u[spalte] !== sub) return geri(`?giris_hata=${yontem}_baska`);
  let yeni = false;
  if (!u) {
    const hash = await bcrypt.hash(crypto.randomBytes(24).toString('hex'), 12);
    const ekstra = email.endsWith('@test.kapbeni.com') ? ', test_verisi' : '';
    ({ rows } = await query(
      `INSERT INTO users(email,phone,password_hash,ad,soyad,${spalte},email_dogrulandi${ekstra})
       VALUES($1,NULL,$2,$3,$4,$5,true${ekstra ? ',true' : ''}) RETURNING *`,
      [email, hash, ad, soyad, sub]));
    u = rows[0];
    yeni = true;
    // musteri_no vergibt der DB-Trigger trg_musteri_no; kullanici_no wie bei kayitOlustur
    await query("UPDATE users SET kullanici_no='SG-'||LPAD(id::TEXT,8,'0') WHERE id=$1", [u.id]);
    await auditLog('user.kayit', 'api', { userId: u.id, ip: req.ip, detay: { yontem } });
  } else if (!u[spalte]) {
    // Verknüpfung über die (vom Anbieter bestätigte) E-Mail. War die E-Mail bei uns noch nicht
    // bestätigt, könnte ein Dritter das Konto mit fremder Adresse angelegt haben: dann Passwort
    // ungültig machen und alle Sitzungen beenden (Konto gehört ab jetzt dem Anbieter-Inhaber;
    // Passwort lässt sich über „Şifremi unuttum“ neu setzen).
    if (!u.email_dogrulandi) {
      const hash = await bcrypt.hash(crypto.randomBytes(24).toString('hex'), 12);
      ({ rows } = await query(`UPDATE users SET ${spalte}=$1, email_dogrulandi=true, password_hash=$2,
        token_version=COALESCE(token_version,0)+1 WHERE id=$3 RETURNING *`, [sub, hash, u.id]));
      u = rows[0];
      await auditLog(`user.${yontem}_bagla`, 'api', { userId: u.id, ip: req.ip, detay: { eposta_dogrulanmamisti: true } });
    } else {
      await query(`UPDATE users SET ${spalte}=$1 WHERE id=$2`, [sub, u.id]);
      await auditLog(`user.${yontem}_bagla`, 'api', { userId: u.id, ip: req.ip });
    }
  }
  const silmeIptal = u.durum === 'silme_bekliyor' && await hesapSilme.silmeIptal(u.id, { ip: req.ip });
  await auditLog('user.giris', 'api', { userId: u.id, ip: req.ip, detay: { yontem } });
  girisKaydet(query, u.id, req, true, yeni ? 'kayit' : undefined);
  // App-Weg (istemci=app): Einmalcode statt Token in der Adresse
  if (basarili) return basarili(u, { yeni, bilgi: silmeIptal ? SILME_IPTAL_BILGI : null });
  geri('google-giris?token=' + encodeURIComponent(token(u)) + (yeni ? '&yeni=1' : ''));
}

// ── App-Anmeldung über Google/Apple (App-Vertrag 2) ─────────────────────────
// Native öffnet einen Custom Tab auf /<saglayici>/baslat?istemci=app. Der state merkt sich i='app';
// nach dem Callback geht es auf kapbeni://giris?tek=<code> (Fehler: ?hata=<kurztext>, Abbruch: hata=iptal).
// Der Code ist 32 Byte zufällig (base64url), gespeichert nur als SHA-256, 2 Minuten gültig, einmalig.
const APP_DONUS = 'kapbeni://giris';
// Test-App (Flavor testhost, Paket com.kapbeni.app.test, 27-testapk 09.12.2026): eigenes Schema, damit die
// Rückkehr bei zwei installierten Apps in der richtigen landet. Gewählt wird es über den signierten state
// (h: 'test', gesetzt, wenn /baslat über test.kapbeni.com kam), nicht über den Callback-Host.
const APP_DONUS_TEST = 'kapbenitest://giris';
const TEK_KOD_DK = 2;
const SILME_IPTAL_BILGI = 'Hesap silme talebiniz iptal edildi. Hesabınız ve ilanlarınız yeniden aktif.';
const tekHash = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');
/** Weiterleitung für die App: geri('?giris_hata=x') → kapbeni://giris?hata=x, geri('') → hata=iptal. */
const appGeri = (res, status = 302, donus = APP_DONUS) => (h) => {
  const m = String(h || '').match(/giris_hata=([a-z_]+)/);
  res.redirect(status, `${donus}?hata=${m ? m[1] : 'iptal'}`);
};
const appBasarili = (res, yontem, status = 302, donus = APP_DONUS) => async (u, { bilgi }) => {
  const tek = crypto.randomBytes(32).toString('base64url');
  await query(`DELETE FROM app_giris_kodlari WHERE son < NOW() - INTERVAL '1 day'`).catch(() => {});
  await query(`INSERT INTO app_giris_kodlari(kod_hash, user_id, yontem, bilgi, son)
    VALUES($1,$2,$3,$4,NOW() + ($5 || ' minutes')::interval)`, [tekHash(tek), u.id, yontem, bilgi, String(TEK_KOD_DK)]);
  res.redirect(status, `${donus}?tek=${tek}`);
};
/** istemci aus dem (signierten) state lesen, auch wenn der Anbieter einen Fehler meldet. */
const stateIstemci = (state, typ) => {
  try { const st = jwt.verify(String(state || ''), process.env.JWT_SECRET); return st.t === typ && st.i === 'app' ? 'app' : 'web'; }
  catch { return 'web'; }
};
/** Rückkehr-Schema der App aus dem (signierten) state: Test-App (h: 'test') oder normale App. */
const stateDonus = (state) => {
  try { const st = jwt.verify(String(state || ''), process.env.JWT_SECRET); return st.h === 'test' ? APP_DONUS_TEST : APP_DONUS; }
  catch { return APP_DONUS; }
};
/** state-Zusatz für /baslat: i='app' bei istemci=app, dazu h='test', wenn die App über test.kapbeni.com startet. */
const appStateEk = (req) => (req.query.istemci === 'app' ? { i: 'app', ...(testHostMu(req) ? { h: 'test' } : {}) } : {});

// Einmalcode → gleiche JSON-Antwort wie POST /giris (token, bilgi, silme_iptal, user)
router.post('/app/tek-kod', async (req, res) => {
  try {
    const tek = String(req.body?.tek || '');
    if (!/^[A-Za-z0-9_-]{40,60}$/.test(tek)) return res.status(400).json({ hata: 'Giriş kodu geçersiz veya süresi dolmuş. Lütfen tekrar dene.' });
    // Atomar einlösen: nur ein Aufruf gewinnt
    const { rows: k } = await query(`UPDATE app_giris_kodlari SET kullanildi_at=NOW()
      WHERE kod_hash=$1 AND kullanildi_at IS NULL AND son>NOW() RETURNING user_id, yontem, bilgi`, [tekHash(tek)]);
    if (!k[0]) return res.status(400).json({ hata: 'Giriş kodu geçersiz veya süresi dolmuş. Lütfen tekrar dene.' });
    const { rows } = await query('SELECT * FROM users WHERE id=$1', [k[0].user_id]);
    if (!rows[0] || !['aktif', 'silme_bekliyor'].includes(rows[0].durum))
      return res.status(403).json({ hata: 'Hesabınız askıya alındı', sebep: rows[0]?.ban_sebebi || null });
    const bilgi = k[0].bilgi || null;
    res.json({ token: token(rows[0]), bilgi, silme_iptal: !!bilgi,
      user: { id: rows[0].id, email: rows[0].email, ad: rows[0].ad, musteri_no: rows[0].musteri_no } });
  } catch (e) { console.error('[auth/app/tek-kod]', e.message); res.status(500).json({ hata: 'Giriş yapılamadı. Lütfen tekrar deneyin.' }); }
});

router.get('/google/baslat', async (req, res) => {
  const cfg = await entegrasyon.googleAyar('musteri').catch(() => null);
  if (!cfg) return res.status(404).json({ hata: 'Google ile giriş henüz aktif değil' });
  const n = crypto.randomBytes(16).toString('hex');
  const redirectUri = gRedirectWaehlen(cfg, req);
  const state = jwt.sign({ t: 'google-musteri', n, r: redirectUri, ...appStateEk(req) },
    process.env.JWT_SECRET, { expiresIn: '10m' });
  gCookieSetzen(res, n, 600);
  res.redirect(entegrasyon.googleAuthUrl(cfg, state, redirectUri));
});
router.get('/google/callback', async (req, res) => {
  const cfg = await entegrasyon.googleAyar('musteri').catch(() => null);
  if (!cfg) return res.status(404).json({ hata: 'Google ile giriş henüz aktif değil' });
  const app = stateIstemci(req.query.state, 'google-musteri') === 'app';
  const donus = stateDonus(req.query.state);
  const geri = app ? appGeri(res, 302, donus) : (h) => res.redirect('/#/' + h);
  const cookieNonce = gCookieLesen(req);
  gCookieSetzen(res, '', 0); // Nonce ist einmal nutzbar
  // Abbruch im Google-Fenster („İptal“) ist kein Fehler: still zurück zur Startseite
  if (req.query.error === 'access_denied') return geri('');
  try {
    const st = jwt.verify(String(req.query.state || ''), process.env.JWT_SECRET);
    if (st.t !== 'google-musteri') throw new Error('state');
    if (!cookieNonce || !st.n || cookieNonce.length !== st.n.length
      || !crypto.timingSafeEqual(Buffer.from(cookieNonce), Buffer.from(st.n))) throw new Error('state-nonce');
    const redirectUri = cfg.redirectUris.includes(st.r) ? st.r : cfg.redirectUris[0];
    const g = await entegrasyon.googleCodeTausch(cfg, req.query.code, redirectUri);
    await sozialGiris(req, geri, { yontem: 'google', spalte: 'google_id', sub: g.sub, email: g.email, ad: g.ad, soyad: g.soyad },
      app ? appBasarili(res, 'google', 302, donus) : null);
  } catch (e) {
    console.error('[auth/google]', e.message);
    geri('?giris_hata=google');
  }
});

// ── Apple ile giriş (v1.60) ──────────────────────────────────────────────
// Freigegeben nur, wenn Entegrasyonlar → „Apple ile Giriş (Müşteri)“ live und vollständig ist
// (privateKey trägt Burak ein). Apple ruft den Callback per POST (response_mode=form_post) von
// appleid.apple.com auf → der Nonce-Cookie braucht SameSite=None (sonst schickt der Browser ihn nicht mit).
// Die Nonce steckt zusätzlich im signierten state und im id_token (OIDC nonce) — beides muss passen.
// Name und E-Mail liefert Apple nur beim ersten Login (Feld „user“); bei „E-postamı gizle“ eine
// @privaterelay.appleid.com-Adresse (Mails dorthin brauchen die eingetragenen Absender bei Apple).
const A_COOKIE = 'kb_a_st';
const aCookieLesen = (req) => {
  const m = String(req.headers.cookie || '').match(new RegExp('(?:^|;\\s*)' + A_COOKIE + '=([a-f0-9]{32})'));
  return m ? m[1] : null;
};
const aCookieSetzen = (res, wert, maxAge) => res.append('Set-Cookie',
  `${A_COOKIE}=${wert}; Path=/api/auth/apple; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=None`);

router.get('/apple/baslat', async (req, res) => {
  const cfg = await entegrasyon.appleAyar().catch(() => null);
  if (!cfg) return res.status(404).json({ hata: 'Apple ile giriş henüz aktif değil' });
  const n = crypto.randomBytes(16).toString('hex');
  const redirectUri = gRedirectWaehlen(cfg, req);
  const state = jwt.sign({ t: 'apple-musteri', n, r: redirectUri, ...appStateEk(req) },
    process.env.JWT_SECRET, { expiresIn: '10m' });
  aCookieSetzen(res, n, 600);
  res.redirect(entegrasyon.appleAuthUrl(cfg, state, n, redirectUri));
});
router.post('/apple/callback', require('express').urlencoded({ extended: false, limit: '20kb' }), async (req, res) => {
  const cfg = await entegrasyon.appleAyar().catch(() => null);
  if (!cfg) return res.status(404).json({ hata: 'Apple ile giriş henüz aktif değil' });
  // 303: nach dem POST mit GET auf die Startseite (nicht den POST wiederholen)
  const b = req.body || {};
  const app = stateIstemci(b.state, 'apple-musteri') === 'app';
  const donus = stateDonus(b.state);
  const geri = app ? appGeri(res, 303, donus) : (h) => res.redirect(303, '/#/' + h);
  const cookieNonce = aCookieLesen(req);
  aCookieSetzen(res, '', 0); // Nonce ist einmal nutzbar
  if (b.error === 'user_cancelled_authorize') return geri('');
  try {
    const st = jwt.verify(String(b.state || ''), process.env.JWT_SECRET);
    if (st.t !== 'apple-musteri') throw new Error('state');
    if (!cookieNonce || !st.n || cookieNonce.length !== st.n.length
      || !crypto.timingSafeEqual(Buffer.from(cookieNonce), Buffer.from(st.n))) throw new Error('state-nonce');
    const redirectUri = cfg.redirectUris.includes(st.r) ? st.r : cfg.redirectUris[0];
    const a = await entegrasyon.appleCodeTausch(cfg, b.code, st.n, redirectUri);
    if (!a.emailDogrulandi) return geri('?giris_hata=apple_eposta');
    // Name nur beim ersten Mal (JSON im Feld „user“), nie dem Feld vertrauen, was die E-Mail angeht
    let ad = null, soyad = null;
    try {
      const u = JSON.parse(String(b.user || '{}'));
      ad = String(u?.name?.firstName || '').trim().slice(0, 100) || null;
      soyad = String(u?.name?.lastName || '').trim().slice(0, 100) || null;
    } catch { /* kein user-Feld */ }
    await sozialGiris(req, geri, { yontem: 'apple', spalte: 'apple_id', sub: a.sub, email: a.email, ad, soyad },
      app ? appBasarili(res, 'apple', 303, donus) : null);
  } catch (e) {
    console.error('[auth/apple]', e.message);
    geri('?giris_hata=apple');
  }
});

// KYC webhook için /api/kyc/webhook kullanılır (routes/kyc.js)
// Tüm cihazlardan çıkış (basit: istemci token'ı siler; sunucu audit)
router.post('/logout-all', require('../middleware/auth').authMiddleware, async (req, res) => {
  // Vorher nur ein Audit-Eintrag: die Sitzungen liefen weiter. Jetzt token_version + 1 (E2E 1).
  await query('UPDATE users SET token_version=COALESCE(token_version,0)+1 WHERE id=$1', [req.user.id]);
  await auditLog('user.logout_all','api',{userId:req.user.id});
  res.json({ ok:true });
});

// ════════════════════════════════════════════════════════════════════════════
//  Şifremi unuttum / Şifre değiştir für Kunden (E2E 1, 02.12.2026) – Muster wie Admin (v1.19):
//  Token 32 Byte base64url, nur SHA-256 gespeichert, 30 min, einmal nutzbar, ältere offene verfallen.
//  Antwort immer gleich (keine Konto-Erkundung). Versand über utils/mailer.js: ohne Mailkanal
//  nur Protokoll (Link außerhalb prod im pm2-Log). Danach token_version + 1 = alle Sitzungen beendet.
// ════════════════════════════════════════════════════════════════════════════
const { sendMail } = require('../utils/mailer');
const sha256 = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');
const SIFRE_KURAL = 'Şifre en az 8 karakter olmalı.';
const SIFIRLAMA_ANTWORT = 'Bu e-posta adresi kayıtlıysa şifre yenileme bağlantısı gönderildi. Bağlantı 30 dakika geçerlidir.';
const sifreLimit = require('express-rate-limit')({ windowMs: 15 * 60 * 1000, max: 10,
  keyGenerator: (req) => olay.istemciIp(req) || 'unbekannt', message: { hata: 'Çok fazla istek. Lütfen daha sonra tekrar deneyin.' } });

// NetGSM OTP Stufe 2 (08.12.2026): Şifremi unuttum per SMS-Code.
//  Eingabe: E-Mail ODER Handynummer. Konto mit TR-Handynummer (+90 5xx) → 6-stelliger Code per SMS
//  (lib/sms/otp.js, amac 'sifre_sifirlama'), sonst wie bisher Link per Mail. Mit kanal:'eposta' wird
//  immer der Mail-Link geschickt (Rückfall „Kod gelmedi“).
//  Keine Konto-Erkundung: Die Antwort hängt NUR von der Eingabe ab, nie vom Konto (gleicher Text, gleiche
//  Felder, bei Telefoneingabe die Maske der eingegebenen Nummer). Versand läuft nach der Antwort
//  (gleiche Antwortzeit). Fehler beim Code prüfen sind alle gleich formuliert.
const otp = require('../lib/sms/otp');
const netgsm = require('../lib/sms/netgsm');
const SIFRE_AMAC = 'sifre_sifirlama';
const KOD_ANTWORT = 'Hesap kayıtlıysa doğrulama kodu hesaptaki cep telefonuna, cep telefonu yoksa şifre yenileme bağlantısı e-posta adresine gönderildi.';
const KOD_ANTWORT_TEL = 'Bu numara kayıtlıysa 6 haneli doğrulama kodu SMS ile gönderildi.';
const KOD_HATA = 'Kod hatalı veya süresi dolmuş. 5 hatalı denemeden sonra yeni kod istemelisin.';
const kodLimit = require('express-rate-limit')({ windowMs: 15 * 60 * 1000, max: 20,
  keyGenerator: (req) => olay.istemciIp(req) || 'unbekannt', message: { hata: 'Çok fazla deneme. Lütfen daha sonra tekrar deneyin.' } });

/** Konto zur Eingabe (E-Mail oder Telefon) suchen; nur aktive bzw. in Löschfrist. */
async function sifreKonto({ mail, tel }) {
  const { rows } = mail
    ? await query("SELECT id, email, ad, phone, dil FROM users WHERE lower(email)=$1 AND durum IN ('aktif','silme_bekliyor')", [mail])
    : await query("SELECT id, email, ad, phone, dil FROM users WHERE phone=$1 AND durum IN ('aktif','silme_bekliyor')", [tel]);
  return rows[0] || null;
}

async function sifreLinkGonder(req, u) {
  const t = crypto.randomBytes(32).toString('base64url');
  await query('UPDATE kullanici_sifre_sifirlama SET expires_at=NOW() WHERE user_id=$1 AND kullanildi_at IS NULL AND expires_at>NOW()', [u.id]);
  await query(`INSERT INTO kullanici_sifre_sifirlama(user_id, token_hash, expires_at, ip) VALUES($1,$2,NOW()+interval '30 minutes',$3)`,
    [u.id, sha256(t), olay.istemciIp(req) || null]);
  // Testhost: Link zurueck auf test.kapbeni.com (lib/host.js), sonst wie bisher
  const link = `${siteKok(req, process.env.APP_PUBLIC_URL || 'https://kapbeni.com')}/#/yeni-sifre?t=${t}`;
  await sendMail({ to: u.email, subject: 'Kap Beni – Şifre yenileme',
    text: `Merhaba ${u.ad || ''},\n\nŞifreni yenilemek için bağlantıyı 30 dakika içinde aç:\n${link}\n\nBu isteği sen yapmadıysan bu e-postayı yok sayabilirsin.`,
    logIcerik: link });
}

router.post('/sifre-unuttum', sifreLimit, async (req, res) => {
  try {
    if (!await turnstileKontrol(req, res)) return;
    const roh = String(req.body?.email || req.body?.telefon || '').trim();
    const mail = roh.includes('@') ? roh.toLowerCase() : null;
    const tel = mail ? null : telefonNormalize(roh);
    if (mail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) return res.status(400).json({ hata: 'Geçerli bir e-posta adresi gir.', alan: 'email' });
    if (!mail && !tel) return res.status(400).json({ hata: 'Geçerli bir e-posta adresi veya cep telefonu numarası gir.', alan: 'email' });
    const nurMail = req.body?.kanal === 'eposta';
    const telTr = tel ? netgsm.trNummer(tel) : null;
    // Antwort nur aus der Eingabe abgeleitet (keine Konto-Erkundung)
    const antwort = nurMail
      ? { ok: true, adim: 'eposta', mesaj: SIFIRLAMA_ANTWORT }
      : tel
        ? { ok: true, adim: telTr ? 'kod' : 'eposta', mesaj: telTr ? KOD_ANTWORT_TEL : SIFIRLAMA_ANTWORT, maske: telTr ? '+90 ' + netgsm.maske(telTr) : null, sure: otp.GUELTIG_SN }
        : { ok: true, adim: 'kod', mesaj: KOD_ANTWORT, maske: null, sure: otp.GUELTIG_SN };
    res.json(antwort);
    // ── Versand nach der Antwort ──
    const ip = olay.istemciIp(req) || null;
    let kanal = null;
    try {
      const u = await sifreKonto({ mail, tel });
      if (u) {
        const uTel = netgsm.trNummer(u.phone);
        if (!nurMail && uTel) {
          const r = await otp.olustur({ telefon: u.phone, amac: SIFRE_AMAC, dil: otp.dilSec(req, u.dil), ip, userId: u.id });
          kanal = r.ok ? 'sms' : 'sms_hata:' + r.kod;
        } else if (u.email && !String(u.email).endsWith('.invalid')) {
          await sifreLinkGonder(req, u);
          kanal = 'eposta';
        }
        olay.kaydet(req, { userId: u.id, olay: 'sifre_sifirlama_talebi', detay: { kanal } });
      }
      await auditLog('user.sifre_unuttum', 'api', { userId: u?.id || null, ip: req.ip, detay: { bulundu: !!u, giris: mail ? 'eposta' : 'telefon', kanal } });
    } catch (e) { console.error('[auth/sifre-unuttum] versand', e.message); }
  } catch (e) {
    console.error('[auth/sifre-unuttum]', e.message);
    if (!res.headersSent) res.status(500).json({ hata: 'İstek alınamadı. Lütfen tekrar deneyin.' });
  }
});

// Code aus der SMS prüfen → kurzlebiges Reset-Token (10 min) für POST /sifre-yenile
router.post('/sifre-kod-dogrula', kodLimit, async (req, res) => {
  try {
    const roh = String(req.body?.email || req.body?.telefon || '').trim();
    const kod = String(req.body?.kod || '').trim();
    const mail = roh.includes('@') ? roh.toLowerCase() : null;
    const tel = mail ? null : telefonNormalize(roh);
    if ((!mail && !tel) || !/^\d{6}$/.test(kod)) return res.status(400).json({ hata: KOD_HATA });
    const u = await sifreKonto({ mail, tel });
    const r = u && netgsm.trNummer(u.phone)
      ? await otp.dogrula({ telefon: u.phone, amac: SIFRE_AMAC, kod, userId: u.id })
      : { ok: false };
    if (!r.ok) {
      await auditLog('user.sifre_kod_hatali', 'api', { userId: u?.id || null, ip: req.ip, detay: { bulundu: !!u } }).catch(() => {});
      return res.status(400).json({ hata: KOD_HATA });
    }
    const t = crypto.randomBytes(32).toString('base64url');
    await query('UPDATE kullanici_sifre_sifirlama SET expires_at=NOW() WHERE user_id=$1 AND kullanildi_at IS NULL AND expires_at>NOW()', [u.id]);
    await query(`INSERT INTO kullanici_sifre_sifirlama(user_id, token_hash, expires_at, ip) VALUES($1,$2,NOW()+interval '10 minutes',$3)`,
      [u.id, sha256(t), olay.istemciIp(req) || null]);
    olay.kaydet(req, { userId: u.id, olay: 'sifre_kod_dogrulandi' });
    await auditLog('user.sifre_kod_dogrulandi', 'api', { userId: u.id, ip: req.ip });
    res.json({ ok: true, t });
  } catch (e) { console.error('[auth/sifre-kod-dogrula]', e.message); res.status(500).json({ hata: 'Kod doğrulanamadı. Lütfen tekrar deneyin.' }); }
});

router.get('/sifre-yenile/kontrol', sifreLimit, async (req, res) => {
  try {
    const t = String(req.query.t || '');
    if (t.length < 20) return res.json({ gecerli: false });
    const { rows } = await query(`SELECT 1 FROM kullanici_sifre_sifirlama s JOIN users u ON u.id=s.user_id
      WHERE s.token_hash=$1 AND s.kullanildi_at IS NULL AND s.expires_at>NOW() AND u.durum IN ('aktif','silme_bekliyor')`, [sha256(t)]);
    res.json({ gecerli: !!rows[0] });
  } catch (e) { console.error('[auth/sifre-yenile/kontrol]', e.message); res.status(500).json({ hata: 'Kontrol edilemedi.' }); }
});

router.post('/sifre-yenile', sifreLimit, async (req, res) => {
  try {
    const sifre = String(req.body?.password || '');
    if (sifre.length < 8) return res.status(400).json({ hata: SIFRE_KURAL, alan: 'password' });
    const hash = await bcrypt.hash(sifre, 12);
    // Atomar einlösen: nur ein Aufruf gewinnt
    const { rows } = await query(`UPDATE kullanici_sifre_sifirlama SET kullanildi_at=NOW()
      WHERE token_hash=$1 AND kullanildi_at IS NULL AND expires_at>NOW() RETURNING user_id`, [sha256(req.body?.t || '')]);
    if (!rows[0]) return res.status(400).json({ hata: 'Bağlantı geçersiz veya süresi dolmuş. Yeni bağlantı iste.' });
    await query('UPDATE users SET password_hash=$1, token_version=COALESCE(token_version,0)+1 WHERE id=$2', [hash, rows[0].user_id]);
    olay.kaydet(req, { userId: rows[0].user_id, olay: 'sifre_yenilendi' });
    await auditLog('user.sifre_yenilendi', 'api', { userId: rows[0].user_id, ip: req.ip });
    res.json({ ok: true, mesaj: 'Şifren yenilendi. Yeni şifrenle giriş yapabilirsin.' });
  } catch (e) { console.error('[auth/sifre-yenile]', e.message); res.status(500).json({ hata: 'Şifre yenilenemedi.' }); }
});

// Angemeldet: altes Passwort + neues; beendet alle anderen Sitzungen und liefert einen neuen Token
router.put('/sifre', require('../middleware/auth').authMiddleware, sifreLimit, async (req, res) => {
  try {
    const eski = String(req.body?.eski || ''), yeni = String(req.body?.yeni || '');
    if (yeni.length < 8) return res.status(400).json({ hata: SIFRE_KURAL, alan: 'yeni' });
    if (!req.user.password_hash || !await bcrypt.compare(eski, req.user.password_hash))
      return res.status(400).json({ hata: 'Mevcut şifre hatalı.', alan: 'eski' });
    const hash = await bcrypt.hash(yeni, 12);
    const { rows } = await query('UPDATE users SET password_hash=$1, token_version=COALESCE(token_version,0)+1 WHERE id=$2 RETURNING *', [hash, req.user.id]);
    olay.kaydet(req, { userId: req.user.id, olay: 'sifre_degisti' });
    await auditLog('user.sifre_degisti', 'api', { userId: req.user.id, ip: req.ip });
    res.json({ ok: true, token: token(rows[0]), mesaj: 'Şifren değiştirildi. Diğer cihazlardaki oturumlar kapatıldı.' });
  } catch (e) { console.error('[auth/sifre]', e.message); res.status(500).json({ hata: 'Şifre değiştirilemedi.' }); }
});

module.exports = router;
module.exports.appIstemci = appIstemci;
// Für die API-Tests: Einmalcode für ein (Test-)Konto anlegen, ohne echten Google-/Apple-Callback
module.exports._test = {
  tekKodOlustur: (userId, yontem = 'google', bilgi = null) => new Promise((ok, fehler) => {
    const res = { redirect: (s, url) => ok(new URL(url).searchParams.get('tek')) };
    appBasarili(res, yontem)({ id: userId }, { bilgi }).catch(fehler);
  }),
  tekHash,
};
