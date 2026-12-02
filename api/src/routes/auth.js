const router = require('express').Router();
const { girisKaydet } = require('../services/geoService');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { query, auditLog } = require('../db/pool');
require('dotenv').config({ path: '/etc/kapbeni.env' });
const { telefonNormalize, vergiNoGecerli, tcknGecerli, TELEFON_HATA, VKN_HATA } = require('../lib/dogrula');
const crypto = require('crypto');

// T.C. kimlik no (Stufe D1): Prüfung, HMAC und Status laufen über services/tcDogrulama.js
// (Schalter TC_DOGRULAMA_MODU). Gespeichert wird NIE der Klartext (tc_hmac + tc_maske), die T.C.
// wird weder geloggt noch in audit_log/olay geschrieben.
const tcModul = require('../services/tcDogrulama');
/** Liefert { spalten, dogum_yili } oder { hata, alan, status }. Im Modus 'kapali' darf sie fehlen. */
async function tcVerisi(b, { haricId = null, kurumsal = false } = {}) {
  const roh = String(b?.tc_no || '').replace(/\D/g, '');
  const yil = parseInt(String(b?.dogum_yili || ''), 10);
  const buYil = new Date().getFullYear();
  const yilOk = yil >= 1900 && yil <= buYil - 18;
  if (!roh && !tcModul.zorunlu()) return { spalten: {}, dogum_yili: yilOk ? yil : null };
  const sonuc = await tcModul.dogrula(roh);
  if (!sonuc.ok) return { hata: sonuc.hata, alan: sonuc.alan, status: sonuc.status };
  if (!yilOk) return { hata: 'Doğum yılını seçin (18 yaş ve üzeri).', alan: 'dogum_yili', status: 400 };
  // Eine T.C. = ein Bireysel-Konto (Kurumsal-Konten des Yetkili zählen nicht mit)
  if (!kurumsal && await tcModul.dubletteVar(query, sonuc, { haricId }))
    return { hata: haricId ? 'Bu T.C. kimlik numarası başka bir hesapta kayıtlı.' : 'Bu T.C. kimlik numarasıyla kayıtlı bir hesap var.', alan: 'tc_no', status: 409 };
  return { spalten: tcModul.spalten(sonuc), dogum_yili: yil };
}
const hesapSilme = require('../lib/hesapSilme');
const entegrasyon = require('../lib/entegrasyon');
const olay = require('../lib/olay');

// Turnstile (Admin → Entegrasyonlar): live = siteverify, test/disabled = keine Pruefung.
async function turnstileKontrol(req, res) {
  const r = await entegrasyon.turnstileDogrula(req.body?.turnstile, req.headers['x-real-ip'] || req.ip);
  if (r.ok) return true;
  res.status(400).json({ hata: r.hata || 'Güvenlik doğrulaması başarısız', alan: 'turnstile' });
  return false;
}

// Oeffentlich: Turnstile-Site-Key und Google-Status fuer AuthModal (keine Geheimnisse).
router.get('/yapilandirma', async (req, res) => {
  let turnstile = { aktif: false, mod: 'disabled', siteKey: null }, google = { aktif: false };
  try { turnstile = await entegrasyon.turnstileGenel(); } catch {}
  try { google = { aktif: !!(await entegrasyon.googleAyar('musteri')) }; } catch {}
  res.json({ turnstile, google });
});

const token = (user) => jwt.sign(
  { id: user.id, uuid: user.uuid, rol: user.rol, kaynak: 'api' },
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
    const tc = await tcVerisi(req.body);
    if (tc.hata) return res.status(tc.status || 400).json({ hata: tc.hata, alan: tc.alan });
    await kayitOlustur(req, res, { ...tc.spalten, dogum_yili: tc.dogum_yili });
  }
  catch(e) { console.error('[auth/kayit]', e.message); res.status(500).json({ hata: 'Kayıt olunamadı. Lütfen tekrar deneyin.' }); }
});

// Kurumsal kayıt (G2): Pflichtangaben über lib/kurumsal.js. Bei der Kayıt Pflicht: İşletme türü, Unvan,
// VKN/TCKN (Prüfziffer), Vergi dairesi, Açık adres, Telefon, Yetkili + T.C. Sicil, Oda, MERSİS, KEP können im
// Hesabım nachgetragen werden; das Abzeichen „Kayıtlı satıcı“ gibt es erst, wenn alles vollständig ist.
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
    const eksik = KAYIT_PFLICHT.find((k) => !r.werte[k]);
    if (eksik) return res.status(400).json({ hata: `${kurumsalLib.ETIKET[eksik]} zorunludur.`, alan: eksik });
    // Auch bei Kurumsal ist die einzige Pruefung die T.C. des Yetkili.
    const tc = await tcVerisi(b, { kurumsal: true });
    if (tc.hata) return res.status(tc.status || 400).json({ hata: tc.hata, alan: tc.alan });
    // Name des Ansprechpartners als ad/soyad uebernehmen, damit Listen nicht leer sind.
    const teile = r.werte.yetkili_kisi.split(/\s+/).filter(Boolean);
    req.body.ad = req.body.ad || teile.slice(0, -1).join(' ') || teile[0] || null;
    req.body.soyad = req.body.soyad || (teile.length > 1 ? teile[teile.length - 1] : null);
    const ekstra = { hesap_tipi: 'kurumsal', ...r.werte, ...tc.spalten, dogum_yili: tc.dogum_yili };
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
router.post('/giris', async (req, res) => {
  try {
    if (!await turnstileKontrol(req, res)) return;
    const { email, password } = req.body;
    const { rows } = await query('SELECT * FROM users WHERE lower(email)=lower($1)', [String(email || '').trim()]);
    if (!rows[0] || rows[0].durum === 'silindi') return res.status(401).json({ hata: 'Kullanıcı bulunamadı' });
    // Fehlversuche ins Ereignisprotokoll (nur bei bekanntem Konto, sonst ohne Bezug)
    const fehlversuch = (sebep) => olay.kaydet(req, { userId: rows[0].id, olay: 'giris_basarisiz', detay: { sebep } });
    // silme_bekliyor darf sich anmelden — die Anmeldung widerruft den Antrag (s. u.).
    // Stufe C2: erst das Passwort, dann die Sperre — vorher bekam jeder, der nur die E-Mail kannte,
    // den Sperrgrund (ban_sebebi) zu sehen.
    if (!await bcrypt.compare(password, rows[0].password_hash)) {
      fehlversuch('sifre');
      return res.status(401).json({ hata: 'Şifre hatalı' });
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
  } catch(e) { res.status(500).json({ hata: e.message }); }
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
  // Geheimnisse/Hashes nicht an den Browser (T.C. nur als tc_maske)
  // D1: Status aus dem T.C.-Modul; kayıtlı = bekliyor oder dogrulandi. Nie Hash/HMAC/Referenz.
  u.tc_dogrulama_durumu = tcModul.durumu(u);
  u.tc_kayitli = ['bekliyor', 'dogrulandi'].includes(u.tc_dogrulama_durumu);
  u.tc_dogrulandi = u.tc_dogrulama_durumu === 'dogrulandi';
  u.tc_zorunlu = tcModul.zorunlu();
  for (const k of ['tc_no_hash', 'tc_hmac', 'tc_dogrulama_referans', 'telefon_otp', 'email_dogrulama_token', 'reset_token', 'reset_token_exp']) delete u[k];
  res.json(u);
});

// T.C. kimlik no nachtragen (İlan-ver-Maske, Schritt 5) fuer Konten, die vor Stufe 2 ohne T.C.
// angelegt wurden. Gleiche Regeln wie bei der Kayıt (tcVerisi), nur Hash + Maske, nie Klartext.
// Eine bereits hinterlegte T.C. wird nicht ueberschrieben.
router.put('/tc', require('../middleware/auth').authMiddleware, async (req, res) => {
  try {
    const { rows } = await query('SELECT tc_no_hash, tc_hmac, tc_dogrulama_durumu, hesap_tipi FROM users WHERE id=$1', [req.user.id]);
    if (!rows[0]) return res.status(404).json({ hata: 'Kullanıcı bulunamadı' });
    // Eine hinterlegte T.C. wird nicht überschrieben (nur 'hatali' darf neu eingegeben werden).
    if (['bekliyor', 'dogrulandi'].includes(tcModul.durumu(rows[0]))) return res.status(409).json({ hata: 'T.C. kimlik numaranız zaten kayıtlı.' });
    if (!String(req.body?.tc_no || '').replace(/\D/g, '')) return res.status(400).json({ hata: 'Geçerli bir T.C. kimlik numarası girin.', alan: 'tc_no' });
    const tc = await tcVerisi(req.body, { haricId: req.user.id, kurumsal: (rows[0].hesap_tipi || 'bireysel') === 'kurumsal' });
    if (tc.hata) return res.status(tc.status || 400).json({ hata: tc.hata, alan: tc.alan });
    const sp = tc.spalten, keys = Object.keys(sp);
    await query(`UPDATE users SET ${keys.map((k, i) => `${k}=$${i + 2}`).join(', ')}, dogum_yili=COALESCE(dogum_yili,$${keys.length + 2})
      WHERE id=$1 AND tc_dogrulama_durumu NOT IN ('bekliyor','dogrulandi')`, [req.user.id, ...keys.map((k) => sp[k]), tc.dogum_yili]);
    await auditLog('hesap.tc_eklendi', 'api', { userId: req.user.id, detay: { yontem: sp.tc_dogrulama_yontemi } });
    res.json({ ok: true, tc_maske: sp.tc_maske, tc_dogrulama_durumu: sp.tc_dogrulama_durumu });
  } catch (e) {
    console.error('[auth/tc]', e.message);
    res.status(500).json({ hata: 'T.C. kimlik numarası kaydedilemedi.' });
  }
});

// ── Google ile giriş (Geruest, v1.21) ────────────────────────────────────
// Freigegeben nur, wenn Admin → Entegrasyonlar → „Google ile Giriş (Müşteri)“ live
// und vollstaendig ist. Bis dahin 404. Neue Konten bekommen ihre musteri_no vom
// DB-Trigger trg_musteri_no. OFFEN (Burak): users.phone ist NOT NULL — Google liefert
// keine Telefonnummer; vorlaeufig Platzhalter „g-<hash>“, Abfrage nach dem ersten Login fehlt noch.
router.get('/google/baslat', async (req, res) => {
  const cfg = await entegrasyon.googleAyar('musteri').catch(() => null);
  if (!cfg) return res.status(404).json({ hata: 'Google ile giriş henüz aktif değil' });
  const state = jwt.sign({ t: 'google-musteri', n: require('crypto').randomBytes(8).toString('hex') }, process.env.JWT_SECRET, { expiresIn: '10m' });
  res.redirect(entegrasyon.googleAuthUrl(cfg, state));
});
router.get('/google/callback', async (req, res) => {
  const cfg = await entegrasyon.googleAyar('musteri').catch(() => null);
  if (!cfg) return res.status(404).json({ hata: 'Google ile giriş henüz aktif değil' });
  const geri = (h) => res.redirect('/#/' + h);
  try {
    const st = jwt.verify(String(req.query.state || ''), process.env.JWT_SECRET);
    if (st.t !== 'google-musteri') throw new Error('state');
    const g = await entegrasyon.googleCodeTausch(cfg, req.query.code);
    let { rows } = await query('SELECT * FROM users WHERE google_id=$1 OR lower(email)=$2 ORDER BY (google_id=$1) DESC LIMIT 1', [g.sub, g.email]);
    let u = rows[0];
    if (u && !['aktif', 'silme_bekliyor'].includes(u.durum)) return geri('?giris_hata=hesap');
    if (!u) {
      const ph = 'g-' + require('crypto').createHash('sha1').update(g.sub).digest('hex').slice(0, 17);
      const hash = await bcrypt.hash(require('crypto').randomBytes(24).toString('hex'), 12);
      ({ rows } = await query(
        `INSERT INTO users(email,phone,password_hash,ad,soyad,google_id,email_dogrulandi) VALUES($1,$2,$3,$4,$5,$6,true) RETURNING *`,
        [g.email, ph, hash, g.ad, g.soyad, g.sub]));
      u = rows[0];
      await query("UPDATE users SET kullanici_no='SG-'||LPAD(id::TEXT,8,'0') WHERE id=$1", [u.id]);
      await auditLog('user.kayit', 'api', { userId: u.id, ip: req.ip, detay: { yontem: 'google' } });
    } else if (!u.google_id) {
      await query('UPDATE users SET google_id=$1 WHERE id=$2', [g.sub, u.id]);
    }
    if (u.durum === 'silme_bekliyor') await hesapSilme.silmeIptal(u.id, { ip: req.ip });
    await auditLog('user.giris', 'api', { userId: u.id, ip: req.ip, detay: { yontem: 'google' } });
    girisKaydet(query, u.id, req, true);
    geri('google-giris?token=' + encodeURIComponent(token(u)));
  } catch (e) {
    console.error('[auth/google]', e.message);
    geri('?giris_hata=google');
  }
});

// KYC webhook için /api/kyc/webhook kullanılır (routes/kyc.js)
// Tüm cihazlardan çıkış (basit: istemci token'ı siler; sunucu audit)
router.post('/logout-all', require('../middleware/auth').authMiddleware, async (req, res) => {
  await auditLog('user.logout_all','api',{userId:req.user.id});
  res.json({ ok:true });
});

module.exports = router;
