require('dotenv').config({ path: '/etc/kapbeni.env' });
const express = require('express');
const { Pool } = require('pg');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const path = require('path');
const fs = require('fs');

// Dieselbe Quelle wie die Fusszeile der Hauptseite: /opt/kapbeni/VERSION.
// Einmal beim Start gelesen — deploy.sh startet die Dienste ohnehin neu.
// Faellt die Datei weg, steht "dev" da statt einer erfundenen Nummer.
const APP_VERSION = (() => {
  try { return fs.readFileSync(path.join(__dirname, '..', 'VERSION'), 'utf8').trim() || 'dev'; }
  catch { return 'dev'; }
})();
// Liegt nur im api-Projekt; gleiches Require-Muster wie openai/mailer weiter unten.
const rateLimit = require('../api/node_modules/express-rate-limit');

const app = express();
const entegrasyon = require('../api/src/lib/entegrasyon');
const ilanArsiv = require('../api/src/lib/ilanArsiv');
const olayLib = require('../api/src/lib/olay');
const bildirimLib = require('../api/src/lib/bildirim');   // v1.35 Benachrichtigungen
const db = new Pool({ connectionString: process.env.DATABASE_URL });
let Y = null;   // Rechte/Protokoll (admin/yetki.js), gesetzt sobald clientIp steht

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public'), { index: false }));
// Auch unter /admin/… (z. B. /admin/img/…), falls die Seite mit Schraegstrich aufgerufen wird.
app.use('/admin', express.static(path.join(__dirname, 'public'), { index: false, redirect: false }));
// Inseratsbilder fuer Kundenakte/İlan Onayı auch unter dem Admin-Pfad (LAN :3002 kennt /uploads nicht).
// Nur der ohnehin oeffentliche Ordner ilanlar — Archiv/KYC/Belege bleiben gesperrt.
app.use('/admin/uploads/ilanlar', express.static(path.join(process.env.UPLOAD_DIR || '/var/www/kapbeni/uploads', 'ilanlar'), { index: false, redirect: false, fallthrough: false }));
// Stufe C3: Vitrin-Bilder (öffentlich ohnehin unter /uploads/slider) für die Vorschau im Admin
app.use('/admin/uploads/slider', express.static(path.join(process.env.UPLOAD_DIR || '/var/www/kapbeni/uploads', 'slider'), { index: false, redirect: false, fallthrough: false }));

// ── Brute-Force-Schutz fuer den Admin-Login ───────────────────────────────
// Analog zu api/src/index.js: 20 Versuche je 15 Minuten.
// Schluessel: die echte Client-IP. nginx setzt X-Real-IP, aber nur Anfragen,
// die tatsaechlich ueber den lokalen Proxy kommen, duerfen diesen Header
// setzen — sonst koennte jemand mit Direktzugriff auf :3002 den Header
// faelschen und das Limit umgehen. Ohne diesen Schluessel saehe Express
// hinter nginx ALLE Anfragen als 127.0.0.1 und ein Angreifer koennte den
// echten Admin mit 20 Fehlversuchen aussperren.
const clientIp = (req) => {
  const direkt = req.socket?.remoteAddress || req.ip || '';
  const ueberProxy = direkt.includes('127.0.0.1') || direkt === '::1' || direkt.includes('::ffff:127.0.0.1');
  return (ueberProxy && req.headers['x-real-ip']) ? String(req.headers['x-real-ip']) : direkt;
};
Y = require('./yetki')({ db, clientIp });

// ── Testhost test.kapbeni.com für den Admin (09.12.2026, Freigabe Burak) ──
// Entscheidend ist allein der Host-Header, den nginx setzt (proxy_set_header Host $host), und nur bei
// Anfragen über den lokalen Proxy – wer :3002 direkt (Tailscale) mit gefälschtem Host anspricht, bekommt
// die Test-Behandlung nicht. Wirkung: Turnstile mit den offiziellen Cloudflare-Testschlüsseln, und
// Konten mit sadece_test_host=true (Agenten-E2E) funktionieren NUR hier, auf kapbeni.com werden sie abgelehnt.
const { testHostMu } = require('../api/src/lib/host');
const adminTestHost = (req) => {
  const direkt = req.socket?.remoteAddress || '';
  const ueberProxy = direkt.includes('127.0.0.1') || direkt === '::1';
  return ueberProxy && testHostMu(req);
};
const TEST_HOST_HATA = 'Bu hesap yalnızca test ortamında (test.kapbeni.com) kullanılabilir.';
const girisLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: clientIp,
  message: { hata: 'Çok fazla giriş denemesi. Lütfen 15 dakika sonra tekrar deneyin.' },
});
app.use('/admin/api/giris', girisLimiter);

// Admin JWT — kaynak: 'admin' (API'nin 'api' kaynağından farklı).
// Seit v1.17 traegt der Token die Sitzungs-ID (sid) aus admin_oturumlar: Abmelden
// und (ab v1.18) die Bildschirmsperre wirken serverseitig, nicht nur im Browser.
const OTURUM_SAAT = 8;
const adminToken = (user, sid) => jwt.sign(
  { id: user.id, email: user.email, rol: user.rol, kaynak: 'admin', sid },
  process.env.JWT_SECRET, { expiresIn: OTURUM_SAAT + 'h' }
);
async function oturumAc(admin, req) {
  const sid = require('crypto').randomUUID();
  await db.query(
    `INSERT INTO admin_oturumlar(id,admin_id,ip,user_agent,bitis) VALUES($1,$2,$3,$4,NOW()+($5||' hours')::interval)`,
    [sid, admin.id, clientIp(req).slice(0, 45), String(req.headers['user-agent'] || '').slice(0, 400), String(OTURUM_SAAT)]);
  return sid;
}

const KILIT_DK = 15;
const KILIT_SERBEST = new Set(['/admin/api/ben', '/admin/api/kilit-ac', '/admin/api/cikis', '/admin/api/kilitle']);
const adminAuth = async (req, res, next) => {
  const token = req.headers.authorization?.split(' ')[1] || req.cookies?.admin_token;
  if (!token) return res.status(401).json({ hata: 'Giriş gerekli' });
  let d;
  try { d = jwt.verify(token, process.env.JWT_SECRET); } catch { return res.status(401).json({ hata: 'Geçersiz token' }); }
  if (d.kaynak !== 'admin') return res.status(403).json({ hata: 'Yetkisiz' });
  if (!d.sid) return res.status(401).json({ hata: 'Oturum yenilendi, lütfen tekrar giriş yapın' });
  try {
    const { rows } = await db.query(
      `SELECT o.*, a.aktif AS admin_aktif, a.sadece_test_host AS admin_sadece_test FROM admin_oturumlar o JOIN admin_users a ON a.id=o.admin_id
       WHERE o.id=$1 AND o.admin_id=$2`, [d.sid, d.id]);
    const o = rows[0];
    if (!o || o.kapandi_at || new Date(o.bitis) < new Date() || !o.admin_aktif)
      return res.status(401).json({ hata: 'Oturum sona erdi' });
    // Testkonto: jede Anfrage nur über test.kapbeni.com (ein dort erzeugter Token gilt auf kapbeni.com nicht)
    if (o.admin_sadece_test && !adminTestHost(req)) return res.status(401).json({ hata: TEST_HOST_HATA });
    // Bildschirmsperre (v1.18): 15 min ohne Aktivitaet -> gesperrt; gesperrt = 423
    // fuer alles ausser /ben, /kilit-ac, /cikis, /kilitle. Hintergrundabrufe
    // (Header X-Kp-Arka: 1, z. B. Sidebar-Zaehler) zaehlen nicht als Aktivitaet.
    let kilitli = o.kilitli;
    if (!kilitli && Date.now() - new Date(o.son_aktivite).getTime() > KILIT_DK * 60000) {
      const u = await db.query('UPDATE admin_oturumlar SET kilitli=true, kilit_at=NOW() WHERE id=$1 AND kilitli=false', [o.id]);
      if (u.rowCount) await db.query(`INSERT INTO audit_log(olay,kaynak,admin_id,detay,ip_adresi) VALUES('admin.kilit','admin',$1,$2,$3)`,
        [d.id, JSON.stringify({ sebep: 'zaman_asimi' }), clientIp(req).slice(0, 45)]);
      kilitli = true; o.kilitli = true;
    }
    const yol = req.originalUrl.split('?')[0].replace(/\/+$/, '');
    if (kilitli && !KILIT_SERBEST.has(yol)) return res.status(423).json({ hata: 'Ekran kilitli', kilitli: true });
    if (!kilitli && req.headers['x-kp-arka'] !== '1') await db.query('UPDATE admin_oturumlar SET son_aktivite=NOW() WHERE id=$1', [o.id]);
    req.admin = d; req.oturum = o;
    // Stufe C1: Rolle/Rechte aus der DB (nicht aus dem Token), Modulrecht je Route, Auffang-Log
    await Y.pruefen(req, res, next);
  } catch (e) { console.error('[adminAuth]', e.message); if (!res.headersSent) res.status(500).json({ hata: 'Oturum kontrol edilemedi' }); }
};

// audit_log bleibt (bestehende Auswertungen); zusätzlich landet jeder Aufruf im neuen admin_log.
// hedef_id in audit_log ist integer — Nicht-Zahlen gehen nur in admin_log (text).
const auditAdmin = async (olay, admin_id, opts = {}) => {
  const hid = opts.hedefId != null && /^\d+$/.test(String(opts.hedefId)) ? Number(opts.hedefId) : null;
  try {
    await db.query(
      `INSERT INTO audit_log(olay,kaynak,admin_id,hedef_tip,hedef_id,detay) VALUES($1,'admin',$2,$3,$4,$5)`,
      [olay, admin_id, opts.hedefTip||null, hid, opts.detay ? JSON.stringify(opts.detay) : null]);
  } catch (e) { console.error('[audit_log]', e.message); }
  const d = opts.detay || {};
  await Y.adminLog(null, { olay, hedefTip: opts.hedefTip, hedefId: opts.hedefId ?? d.uuid, sebep: d.sebep, sonraki: d });
};
// Einheitliche Fehlerantwort: SQL-/Fehlertexte nur ins Server-Log, nie an den Client.
const hataYanit = (res, e, wo = 'admin') => { console.error(`[${wo}]`, e && e.message); if (!res.headersSent) res.status(500).json({ hata: 'İşlem yapılamadı' }); };

// ── ADMIN AUTH ──────────────────────────────────────────────────────────

// Jeder Versuch kommt mit IP ins audit_log (Hinweis auf der Login-Seite).
const adminOzet = (a) => ({ id: a.id, email: a.email, ad_soyad: a.ad_soyad, rol: a.rol });
app.post('/admin/api/giris', async (req, res) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const ip = clientIp(req).slice(0, 45);
    const th = adminTestHost(req);
    const ts = await entegrasyon.turnstileDogrula(req.body?.turnstile, ip, { testHost: th, testSchluesselPruefen: true });
    if (!ts.ok) {
      await db.query(`INSERT INTO audit_log(olay,kaynak,detay,ip_adresi) VALUES('admin.giris_hata','admin',$1,$2)`,
        [JSON.stringify({ email: email.slice(0, 120), sebep: 'turnstile' }), ip]);
      return res.status(400).json({ hata: ts.hata || 'Güvenlik doğrulaması başarısız' });
    }
    const { rows } = await db.query('SELECT * FROM admin_users WHERE lower(email)=$1 AND aktif=true', [email]);
    if (!rows[0] || !await bcrypt.compare(password, rows[0].password_hash)) {
      await db.query(`INSERT INTO audit_log(olay,kaynak,admin_id,detay,ip_adresi) VALUES('admin.giris_hata','admin',$1,$2,$3)`,
        [rows[0]?.id || null, JSON.stringify({ email: email.slice(0, 120) }), ip]);
      return res.status(401).json({ hata: 'E-posta veya şifre hatalı' });
    }
    // Testkonto (sadece_test_host): Anmeldung nur über test.kapbeni.com, serverseitig erzwungen
    if (rows[0].sadece_test_host && !th) {
      await db.query(`INSERT INTO audit_log(olay,kaynak,admin_id,detay,ip_adresi) VALUES('admin.giris_hata','admin',$1,$2,$3)`,
        [rows[0].id, JSON.stringify({ email: email.slice(0, 120), sebep: 'test_host_disi', host: String(req.headers.host || '').slice(0, 80) }), ip]);
      return res.status(403).json({ hata: TEST_HOST_HATA });
    }
    const sid = await oturumAc(rows[0], req);
    await db.query('UPDATE admin_users SET son_giris=NOW() WHERE id=$1', [rows[0].id]);
    await db.query(`INSERT INTO audit_log(olay,kaynak,admin_id,detay,ip_adresi) VALUES('admin.giris','admin',$1,$2,$3)`,
      [rows[0].id, JSON.stringify({ yontem: 'sifre', email: email.slice(0, 120), ...(th ? { host: 'test' } : {}) }), ip]);   // 07.12.2026: E-Mail auch bei Erfolg
    // Anmeldungen über den Testhost zusätzlich ins admin_log (Aktionen des Testkontos lückenlos nachvollziehbar)
    if (th) await Y.adminLog(Object.assign(Object.create(req), { admin: { id: rows[0].id }, oturum: { id: sid } }),
      { olay: 'admin.giris', modul: 'oturum', aksiyon: 'giris', hedefTip: 'admin',   // Fix 8a (E12c): Modul/Aksiyon befüllt hedefId: rows[0].id, hedefOzet: email.slice(0, 120),
        sonraki: { host: 'test.kapbeni.com', test_hesabi: !!rows[0].sadece_test_host } });
    res.json({ token: adminToken(rows[0], sid), admin: adminOzet(rows[0]) });
  } catch (e) { console.error('[admin/giris]', e.message); res.status(500).json({ hata: 'Giriş yapılamadı' }); }
});

app.get('/admin/api/ben', adminAuth, async (req, res) => {
  const { rows } = await db.query('SELECT a.*, r.ad AS rol_ad FROM admin_users a LEFT JOIN admin_roller r ON r.id=a.rol_id WHERE a.id=$1', [req.admin.id]);
  res.json({ admin: { ...adminOzet(rows[0]), rol: req.admin.rolKod || rows[0].rol, rol_ad: rows[0].rol_ad || null },
    kilitli: !!req.oturum.kilitli, rol_kod: req.admin.rolKod, yetkiler: Y.yetkiListe(req) });
});

// Fix 3 (Punkt 11): Abmelden wurde nicht protokolliert, wenn die Sitzung serverseitig schon geschlossen war
// (Ursache 09.12.: Test-Aufräumen schloss alle Sitzungen der Test-Admins → /cikis lief in adminAuth auf 401).
// Jetzt: gültig signierter Admin-Token mit sid, Sitzung aber schon zu/abgelaufen/Konto inaktiv →
// Abmelden trotzdem in audit_log und admin_log (oturum_durumu), Antwort 200. Sonst normaler Weg.
const cikisZatenKapali = async (req, res, next) => {
  try {
    const token = req.headers.authorization?.split(' ')[1] || req.cookies?.admin_token;
    if (!token) return next();
    let d; try { d = jwt.verify(token, process.env.JWT_SECRET); } catch { return next(); }
    if (d.kaynak !== 'admin' || !d.sid) return next();
    const { rows } = await db.query(`SELECT o.id, o.kapandi_at, o.bitis, a.aktif FROM admin_oturumlar o JOIN admin_users a ON a.id=o.admin_id
      WHERE o.id=$1 AND o.admin_id=$2`, [d.sid, d.id]);
    const o = rows[0];
    if (!o) return next();
    const durum = o.kapandi_at ? 'zaten_kapali' : new Date(o.bitis) < new Date() ? 'suresi_dolmus' : !o.aktif ? 'hesap_pasif' : null;
    if (!durum) return next();
    if (!o.kapandi_at) await db.query('UPDATE admin_oturumlar SET kapandi_at=NOW() WHERE id=$1 AND kapandi_at IS NULL', [o.id]);
    const ip = clientIp(req).slice(0, 45);
    await db.query(`INSERT INTO audit_log(olay,kaynak,admin_id,detay,ip_adresi) VALUES('admin.cikis','admin',$1,$2,$3)`,
      [d.id, JSON.stringify({ oturum_durumu: durum }), ip]);
    await Y.adminLog(Object.assign(Object.create(req), { admin: { id: d.id }, oturum: { id: o.id } }),
      { olay: 'admin.cikis', modul: 'oturum', aksiyon: 'cikis', hedefTip: 'admin', hedefId: d.id,
        sonraki: { oturum_id: o.id, oturum_durumu: durum, ...(adminTestHost(req) ? { host: 'test.kapbeni.com' } : {}) } });
    return res.json({ ok: true, oturum_durumu: durum });
  } catch (e) { console.error('[admin/cikis]', e.message); return next(); }
};
app.post('/admin/api/cikis', cikisZatenKapali, adminAuth, async (req, res) => {
  await db.query('UPDATE admin_oturumlar SET kapandi_at=NOW() WHERE id=$1', [req.oturum.id]);
  await db.query(`INSERT INTO audit_log(olay,kaynak,admin_id,ip_adresi) VALUES('admin.cikis','admin',$1,$2)`, [req.admin.id, clientIp(req).slice(0, 45)]);
  // Fix-Paket 2 (Admin-Test Befund 15): Abmelden auch im İşlem günlüğü (admin_log), Modul „oturum“
  await Y.adminLog(req, { olay: 'admin.cikis', modul: 'oturum', aksiyon: 'cikis', hedefTip: 'admin', hedefId: req.admin.id,
    sonraki: { oturum_id: req.oturum.id, ...(adminTestHost(req) ? { host: 'test.kapbeni.com' } : {}) } });
  res.json({ ok: true });
});

// ── Bildschirmsperre ───────────────────────────────────────────────────
app.post('/admin/api/kilitle', adminAuth, async (req, res) => {
  const sebep = ['manuel', 'hareketsizlik'].includes(req.body?.sebep) ? req.body.sebep : 'manuel';
  const u = await db.query('UPDATE admin_oturumlar SET kilitli=true, kilit_at=NOW() WHERE id=$1 AND kilitli=false', [req.oturum.id]);
  if (u.rowCount) await db.query(`INSERT INTO audit_log(olay,kaynak,admin_id,detay,ip_adresi) VALUES('admin.kilit','admin',$1,$2,$3)`,
    [req.admin.id, JSON.stringify({ sebep }), clientIp(req).slice(0, 45)]);
  res.json({ ok: true, kilitli: true });
});
app.post('/admin/api/aktivite', adminAuth, (req, res) => res.json({ ok: true }));
// Entsperren: Passwort serverseitig, 10 Versuche je 15 min und IP, nach 5 Fehlern
// in derselben Sitzung wird sie geschlossen (zurueck zum Login).
const kilitLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 10, standardHeaders: true, legacyHeaders: false, skipSuccessfulRequests: true,
  keyGenerator: clientIp, message: { hata: 'Çok fazla deneme. 15 dakika sonra tekrar deneyin.' } });
app.post('/admin/api/kilit-ac', kilitLimiter, adminAuth, async (req, res) => {
  const ip = clientIp(req).slice(0, 45);
  const { rows } = await db.query('SELECT password_hash FROM admin_users WHERE id=$1 AND aktif=true', [req.admin.id]);
  const ok = rows[0] && await bcrypt.compare(String(req.body?.password || ''), rows[0].password_hash);
  if (!ok) {
    const { rows: o } = await db.query('UPDATE admin_oturumlar SET kilit_hata=kilit_hata+1 WHERE id=$1 RETURNING kilit_hata', [req.oturum.id]);
    const n = o[0]?.kilit_hata || 0;
    await db.query(`INSERT INTO audit_log(olay,kaynak,admin_id,detay,ip_adresi) VALUES('admin.kilit_ac_hata','admin',$1,$2,$3)`,
      [req.admin.id, JSON.stringify({ deneme: n }), ip]);
    if (n >= 5) {
      await db.query('UPDATE admin_oturumlar SET kapandi_at=NOW() WHERE id=$1', [req.oturum.id]);
      await db.query(`INSERT INTO audit_log(olay,kaynak,admin_id,detay,ip_adresi) VALUES('admin.kilit_cikis','admin',$1,$2,$3)`,
        [req.admin.id, JSON.stringify({ sebep: '5 hatalı deneme' }), ip]);
      return res.status(401).json({ hata: '5 hatalı deneme — oturum kapatıldı. Lütfen tekrar giriş yapın.', cikis: true });
    }
    return res.status(403).json({ hata: `Şifre hatalı (${n}/5)` });
  }
  await db.query('UPDATE admin_oturumlar SET kilitli=false, kilit_hata=0, son_aktivite=NOW() WHERE id=$1', [req.oturum.id]);
  await db.query(`INSERT INTO audit_log(olay,kaynak,admin_id,ip_adresi) VALUES('admin.kilit_ac','admin',$1,$2)`, [req.admin.id, ip]);
  res.json({ ok: true });
});

// ── Şifremi unuttum (v1.19) ─────────────────────────────────────────────
// Token: 32 Zufallsbytes (base64url), gespeichert nur als SHA-256, 30 min, einmal.
// Antwort immer gleich („Eğer kayıtlıysa …“), egal ob es das Konto gibt.
const SIFRE_KURAL_HATA = 'Şifre en az 10 karakter olmalı ve büyük harf, küçük harf ve rakam içermelidir.';
const sifreGecerli = (p) => typeof p === 'string' && p.length >= 10 && p.length <= 200 && /[a-zçğıöşü]/.test(p) && /[A-ZÇĞİÖŞÜ]/.test(p) && /\d/.test(p);
const tokenHash = (t) => require('crypto').createHash('sha256').update(String(t)).digest('hex');
const ADMIN_URL = () => (process.env.ADMIN_PUBLIC_URL || 'https://kapbeni.com/kapbeniadmin/admin').replace(/\/$/, '');
const unuttumLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 5, standardHeaders: true, legacyHeaders: false,
  keyGenerator: clientIp, message: { hata: 'Çok fazla istek. 15 dakika sonra tekrar deneyin.' } });
const yenileLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false,
  keyGenerator: clientIp, message: { hata: 'Çok fazla istek. 15 dakika sonra tekrar deneyin.' } });
const NOTR = 'Eğer bu e-posta kayıtlıysa, şifre sıfırlama bağlantısı gönderildi.';

app.post('/admin/api/sifre-unuttum', unuttumLimiter, async (req, res) => {
  const ip = clientIp(req).slice(0, 45);
  const ts = await entegrasyon.turnstileDogrula(req.body?.turnstile, ip, { testHost: adminTestHost(req), testSchluesselPruefen: true }).catch(() => ({ ok: false }));
  if (!ts.ok) return res.status(400).json({ hata: ts.hata || 'Güvenlik doğrulaması başarısız' });
  try {
    const email = String(req.body?.email || '').trim().toLowerCase().slice(0, 200);
    let kanal = (await entegrasyon.mailKanal().catch(() => ({ kanal: 'log' }))).kanal;
    const { rows } = email ? await db.query('SELECT id, email, ad_soyad FROM admin_users WHERE lower(email)=$1 AND aktif=true', [email]) : { rows: [] };
    if (rows[0]) {
      const token = require('crypto').randomBytes(32).toString('base64url');
      // Aeltere offene Tokens dieses Kontos verfallen sofort
      await db.query('UPDATE admin_sifre_sifirlama SET expires_at=NOW() WHERE admin_id=$1 AND kullanildi_at IS NULL AND expires_at>NOW()', [rows[0].id]);
      await db.query(`INSERT INTO admin_sifre_sifirlama(admin_id,token_hash,expires_at,ip) VALUES($1,$2,NOW()+interval '30 minutes',$3)`,
        [rows[0].id, tokenHash(token), ip]);
      const link = `${ADMIN_URL()}#/yeni-sifre?t=${token}`;
      const { sendMail } = require('../api/src/utils/mailer');
      const m = await sendMail({ to: rows[0].email, subject: 'Kap Beni Yönetim Paneli – Şifre sıfırlama',
        html: `<p>Merhaba ${String(rows[0].ad_soyad || '').replace(/[<>&]/g, '')},</p><p>Yönetim paneli şifrenizi sıfırlamak için aşağıdaki bağlantıyı kullanın. Bağlantı <strong>30 dakika</strong> geçerlidir ve yalnızca bir kez kullanılabilir.</p><p><a href="${link}">${link}</a></p><p>Bu isteği siz yapmadıysanız bu e-postayı yok sayın.</p><p>Kap Beni</p>`,
        logIcerik: 'Link: ' + link });
      kanal = m.kanal;
    }
    await db.query(`INSERT INTO audit_log(olay,kaynak,admin_id,detay,ip_adresi) VALUES('admin.sifre_unuttum','admin',$1,$2,$3)`,
      [rows[0]?.id || null, JSON.stringify({ bulundu: !!rows[0], kanal, email: email.slice(0, 120) }), ip]);
  } catch (e) { console.error('[sifre-unuttum]', e.message); }
  // Kanal sagt nur, ob ueberhaupt gesendet wird (Konfiguration), nichts ueber das Konto.
  const mk = (await entegrasyon.mailKanal().catch(() => ({ kanal: 'log' }))).kanal;
  res.json({ mesaj: NOTR, mail_kanali: mk });
});

// Einmal-Link zum Passwortsetzen (neue Personel / „Şifre bağlantısı“). Mail, falls Kanal steht;
// sonst gibt die Antwort den Link einmal an den anlegenden Admin zurück (kanal 'log').
async function resetLinkErzeugen(adminId, req, minuten = 30) {
  const a = (await db.query('SELECT id, email, ad_soyad FROM admin_users WHERE id=$1', [adminId])).rows[0];
  const token = require('crypto').randomBytes(32).toString('base64url');
  await db.query('UPDATE admin_sifre_sifirlama SET expires_at=NOW() WHERE admin_id=$1 AND kullanildi_at IS NULL AND expires_at>NOW()', [a.id]);
  await db.query(`INSERT INTO admin_sifre_sifirlama(admin_id,token_hash,expires_at,ip) VALUES($1,$2,NOW()+($3||' minutes')::interval,$4)`,
    [a.id, tokenHash(token), String(minuten), clientIp(req).slice(0, 45)]);
  const link = `${ADMIN_URL()}#/yeni-sifre?t=${token}`;
  const { sendMail } = require('../api/src/utils/mailer');
  const m = await sendMail({ to: a.email, subject: 'Kap Beni Yönetim Paneli – Şifre belirleme',
    html: `<p>Merhaba ${String(a.ad_soyad || '').replace(/[<>&]/g, '')},</p><p>Yönetim paneli için şifrenizi belirlemek üzere bağlantıyı kullanın. Bağlantı tek kullanımlıktır.</p><p><a href="${link}">${link}</a></p><p>Kap Beni</p>`,
    logIcerik: 'Link: ' + link }).catch(() => ({ kanal: 'log' }));
  return { kanal: m.kanal || 'log', link };
}
async function sifirlamaBul(token) {
  if (!token || String(token).length < 20) return null;
  const { rows } = await db.query(
    `SELECT s.*, a.email FROM admin_sifre_sifirlama s JOIN admin_users a ON a.id=s.admin_id
     WHERE s.token_hash=$1 AND s.kullanildi_at IS NULL AND s.expires_at>NOW() AND a.aktif=true`, [tokenHash(token)]);
  return rows[0] || null;
}
app.get('/admin/api/sifre-yenile/kontrol', yenileLimiter, async (req, res) => {
  res.json({ gecerli: !!(await sifirlamaBul(req.query.t)) });
});
app.post('/admin/api/sifre-yenile', yenileLimiter, async (req, res) => {
  const ip = clientIp(req).slice(0, 45);
  try {
    const { token, password } = req.body || {};
    const s = await sifirlamaBul(token);
    if (!s) return res.status(400).json({ hata: 'Bağlantı geçersiz, kullanılmış veya süresi dolmuş.' });
    if (!sifreGecerli(password)) return res.status(400).json({ hata: SIFRE_KURAL_HATA });
    if (String(password).toLowerCase().includes(String(s.email).split('@')[0].toLowerCase())) return res.status(400).json({ hata: 'Şifre e-posta adınızı içeremez.' });
    // Einmal nutzbar: das UPDATE gewinnt nur einmal (auch bei Doppelklick)
    const u = await db.query('UPDATE admin_sifre_sifirlama SET kullanildi_at=NOW() WHERE id=$1 AND kullanildi_at IS NULL', [s.id]);
    if (!u.rowCount) return res.status(400).json({ hata: 'Bağlantı zaten kullanılmış.' });
    await db.query('UPDATE admin_users SET password_hash=$1 WHERE id=$2', [await bcrypt.hash(password, 12), s.admin_id]);
    await db.query('UPDATE admin_oturumlar SET kapandi_at=NOW() WHERE admin_id=$1 AND kapandi_at IS NULL', [s.admin_id]);
    await db.query(`INSERT INTO audit_log(olay,kaynak,admin_id,ip_adresi) VALUES('admin.sifre_yenilendi','admin',$1,$2)`, [s.admin_id, ip]);
    res.json({ ok: true, mesaj: 'Şifreniz güncellendi. Yeni şifrenizle giriş yapabilirsiniz.' });
  } catch (e) { console.error('[sifre-yenile]', e.message); res.status(500).json({ hata: 'Şifre güncellenemedi' }); }
});

// Google ile giriş für den Admin entfernt (03.12.2026, Burak: Admin braucht kein Google-Login).
// Die Google-Anmeldung für Kunden (routes/auth.js, google_musteri) bleibt unverändert.

// Oeffentlich: was die Login-Seite braucht (keine Geheimnisse).
app.get('/admin/api/giris-yapilandirma', async (req, res) => {
  let turnstile = { aktif: false }, mail = { kanal: 'log' };
  try { turnstile = await entegrasyon.turnstileGenel({ testHost: adminTestHost(req) }); } catch {}   // Testhost: Testschlüssel
  try { mail = await entegrasyon.mailKanal(); } catch {}
  await bauLesen();
  res.json({ version: APP_VERSION, commit: _bau.commit, ortam: entegrasyon.ORTAM, turnstile, mail_kanali: mail.kanal });
});

// ── DASHBOARD ──────────────────────────────────────────────────────────

// Alt-Dashboard (Treuhand-Zähler) entfernt in C1 — KPI-Dashboard: /admin/api/dashboard/kpi

// ── KULLANICI YÖNETİMİ ──────────────────────────────────────────────────

// Altendpunkte /users* entfernt (C1) — Kundensteuerung über /admin/api/musteriler (admin/musteri.js)

// ── İLAN MÖDERASYOnu ──────────────────────────────────────────────────

app.get('/admin/api/ilanlar', adminAuth, async (req, res) => {
  const { durum = 'moderasyonda', sayfa = 1, limit = 20 } = req.query;
  const { rows } = await db.query(
    `SELECT i.*, u.email, u.ad, u.soyad, u.musteri_no, u.cinsiyet, u.hesap_tipi, u.firma_adi, k.ad as kategori_ad,
            (SELECT v.deger FROM ilan_ozellik_degerleri v JOIN kategori_ozellik_tanimlari t ON t.id=v.tanim_id WHERE v.ilan_id=i.id AND t.alan_adi='marka' LIMIT 1) as marka,
            (SELECT url FROM ilan_fotograflar WHERE ilan_id=i.id AND ana_foto=true LIMIT 1) as ana_foto
     FROM ilanlar i JOIN users u ON u.id=i.user_id LEFT JOIN kategoriler k ON k.id=i.kategori_id
     WHERE i.ilan_durum=$1 ORDER BY i.created_at ASC LIMIT $2 OFFSET $3`,
    [durum, limit, (sayfa-1)*limit]
  );
  res.json(rows);
});

app.post('/admin/api/ilanlar/:id/onayla', adminAuth, async (req, res) => {
  const { rows } = await db.query("UPDATE ilanlar SET ilan_durum='aktif' WHERE id=$1 RETURNING uuid, user_id, baslik", [req.params.id]);
  await auditAdmin('ilan.onayla', req.admin.id, { hedefTip:'ilan', hedefId:+req.params.id });
  // Suchindex sofort nachziehen — vorher erschien ein freigegebenes Inserat erst nach dem
  // naechsten Neuaufbau in Suche/Kategorie-Suche (Backlog, E2E-Test v1.33.3). syncListing wirft nie.
  if (rows[0]) await require('../api/src/lib/meiliSync').syncListing(String(rows[0].uuid));
  if (rows[0]) await bildirimLib.gonder({ userId: rows[0].user_id, tip: 'ilan_onay', kaynakTip: 'ilan', kaynakId: +req.params.id,
    baslik: 'İlanınız yayında', icerik: `"${bildirimLib.kisalt(rows[0].baslik, 80)}" incelendi ve yayına alındı.`, link: `/#/ilan/${rows[0].uuid}` });
  res.json({ mesaj: 'İlan onaylandı' });
});

// Ablehnen: Inserat bleibt (der Eigentuemer sieht es als abgelehnt), zusaetzlich
// Snapshot + KOPIE der Bilder ins Archiv (Auftragssammlung G, v1.23).
app.post('/admin/api/ilanlar/:id/reddet', adminAuth, async (req, res) => {
  const { sebep } = req.body;
  const red = await db.query("UPDATE ilanlar SET ilan_durum='reddedildi', ai_not=$1 WHERE id=$2 RETURNING uuid, user_id, baslik", [sebep, req.params.id]);
  if (red.rows[0]) await bildirimLib.gonder({ userId: red.rows[0].user_id, tip: 'ilan_red', kaynakTip: 'ilan', kaynakId: +req.params.id,
    baslik: 'İlanınız yayına alınmadı', icerik: `"${bildirimLib.kisalt(red.rows[0].baslik, 80)}"` + (sebep ? ` — Sebep: ${sebep}` : ''), link: '/#/panel/ilanlarim' });
  // Abgelehnt = nicht mehr suchbar (falls es vorher aktiv im Index stand)
  if (red.rows[0]) await require('../api/src/lib/meiliSync').deleteListing(String(red.rows[0].uuid));
  await auditAdmin('ilan.reddet', req.admin.id, { hedefTip:'ilan', hedefId:+req.params.id, detay:{sebep} });
  try {
    const a = await ilanArsiv.ilanKopieArsivle(+req.params.id, { grund: 'reddedildi', grundDetay: sebep || null, kaynak: 'admin', adminId: req.admin.id, ip: clientIp(req) });
    const u = (await db.query('SELECT user_id, uuid FROM ilanlar WHERE id=$1', [req.params.id])).rows[0];
    if (u) await olayLib.yaz({ userId: u.user_id, olay: 'ilan_reddedildi', hedefTip: 'ilan', hedefId: u.uuid, ip: null, userAgent: '', detay: { sebep: sebep || null, arsiv_id: a && a.arsiv_id } });
  } catch (e) { console.error('[reddet/arsiv]', e.message); }
  res.json({ mesaj: 'İlan reddedildi' });
});

// Entfernen durch den Admin (Kundenakte → İlanlar → Kaldır): derselbe Loeschweg wie
// beim Eigentuemer (lib/ilanArsiv.js) — 409 bei laufender Transaktion, Archiv, Meili, audit.
app.delete('/admin/api/ilanlar/:uuid', adminAuth, async (req, res) => {
  try {
    const sebep = String(req.body?.sebep || '').trim().slice(0, 500);
    if (!sebep) return res.status(400).json({ hata: 'Kaldırma sebebi zorunludur' });
    const r = await ilanArsiv.ilanSilVeArsivle({ uuid: req.params.uuid, grund: 'admin_kaldirdi', grundDetay: sebep,
      kaynak: 'admin', adminId: req.admin.id, ip: clientIp(req), audit: { kaynak: 'admin', adminId: req.admin.id } });
    if (!r.ok) return res.status(r.status).json({ hata: r.hata });
    await olayLib.yaz({ userId: r.user_id, olay: 'ilan_kaldirildi', hedefTip: 'ilan', hedefId: req.params.uuid, ip: null, userAgent: '', detay: { sebep, arsiv_id: r.arsiv_id } });
    res.json({ ok: true, arsiv_id: r.arsiv_id });
  } catch (e) { console.error('[admin/ilan-sil]', e.message); res.status(500).json({ hata: 'İlan kaldırılamadı' }); }
});

// ── ARŞİV (Auftragssammlung G): Snapshot + Bilder nur fuer angemeldete Admins ──
// <img> kann keinen Bearer-Header senden, deshalb tragen die Bild-Adressen ein
// kurzlebiges, signiertes Token (30 min) mit Sitzungs-ID; die Route prueft es und
// ob die Sitzung offen und nicht gesperrt ist.
function arsivDosyaUrl(req, id, n) {
  const t = jwt.sign({ k: 'arsiv', id: String(id), n: String(n), sid: req.admin.sid }, process.env.JWT_SECRET, { expiresIn: '30m' });
  return `arsiv/dosya/${id}/${n}?t=${encodeURIComponent(t)}`;
}
function arsivZeile(req, a) {
  const bilder = (a.bilder || []).map((b, n) => ({ url: b.arsiv ? arsivDosyaUrl(req, a.id, n) : b.url, arsivde: !!b.arsiv }));
  const video = a.video ? { url: a.video.arsiv ? arsivDosyaUrl(req, a.id, 'v') : a.video.url, arsivde: !!a.video.arsiv } : null;
  return { ...a, bilder, video };
}
app.get('/admin/api/arsiv/:id(\\d+)', adminAuth, async (req, res) => {
  const { rows } = await db.query('SELECT * FROM ilan_arsiv WHERE id=$1', [req.params.id]);
  if (!rows[0]) return res.status(404).json({ hata: 'Arşiv kaydı yok' });
  res.json(arsivZeile(req, rows[0]));
});
app.get('/admin/api/arsiv/dosya/:id(\\d+)/:n', async (req, res) => {
  try {
    const d = jwt.verify(String(req.query.t || ''), process.env.JWT_SECRET);
    if (d.k !== 'arsiv' || d.id !== req.params.id || d.n !== req.params.n) return res.status(403).end();
    const o = (await db.query('SELECT kapandi_at, kilitli, bitis FROM admin_oturumlar WHERE id=$1', [d.sid])).rows[0];
    if (!o || o.kapandi_at || o.kilitli || new Date(o.bitis) < new Date()) return res.status(401).end();
    const a = (await db.query('SELECT bilder, video FROM ilan_arsiv WHERE id=$1', [req.params.id])).rows[0];
    if (!a) return res.status(404).end();
    const e = req.params.n === 'v' ? a.video : (a.bilder || [])[+req.params.n];
    const p = e && ilanArsiv.dosyaYolu(e.arsiv);
    if (!p) return res.status(404).end();
    res.set('Cache-Control', 'private, max-age=600');
    res.sendFile(p);
  } catch { res.status(403).end(); }
});

// ── EMANET İŞLEM YÖNETİMİ ─────────────────────────────────────────────

// Treuhand (Emanet) ist regelwidrig: Kap Beni ist an Zahlung/Lieferung nicht beteiligt.
// Endpunkte bleiben als 410 Gone erreichbar (mit Protokoll), damit Altaufrufe sauber scheitern.
app.all('/admin/api/islemler*', adminAuth, async (req, res) => {
  await Y.adminLog(req, { olay: 'islem.devre_disi', durumKodu: 410 });
  res.status(410).json({ hata: 'Bu işlev kaldırıldı. Kap Beni ödeme ve teslimata taraf değildir.' });
});

// ── SUPPORT TİCKETLER ──────────────────────────────────────────────────

// /tickets* entfernt (C1): die Oberfläche nutzt /support-tickets

// ── KYC YÖNETİMİ ──────────────────────────────────────────────────────

app.get('/admin/api/kyc', adminAuth, async (req, res) => {
  const { durum = 'manuel_inceleme' } = req.query;
  const { rows } = await db.query(
    `SELECT k.*, u.email, u.ad, u.soyad, u.phone, u.musteri_no, u.cinsiyet, u.hesap_tipi, u.firma_adi FROM kyc_results k
     JOIN users u ON u.id=k.user_id WHERE k.durum=$1 ORDER BY k.created_at ASC`, [durum]
  );
  res.json(rows);
});

app.post('/admin/api/kyc/:id/onayla', adminAuth, async (req, res) => {
  await db.query("UPDATE kyc_results SET durum='onaylandi',manuel_onay_by=$1 WHERE id=$2", [req.admin.id, req.params.id]);
  await auditAdmin('kyc.manuel_onayla', req.admin.id, { hedefTip:'kyc', hedefId:+req.params.id });
  res.json({ mesaj: 'KYC onaylandı' });
});
// Reddet — die KYC-Seite rief diesen Endpunkt schon immer auf, er fehlte (404).
app.post('/admin/api/kyc/:id/reddet', adminAuth, async (req, res) => {
  const sebep = String(req.body?.sebep || '').trim().slice(0, 500) || null;
  await db.query("UPDATE kyc_results SET durum='reddedildi', red_sebebi=COALESCE($1,red_sebebi), manuel_onay_by=$2, updated_at=NOW() WHERE id=$3", [sebep, req.admin.id, req.params.id]);
  await auditAdmin('kyc.manuel_reddet', req.admin.id, { hedefTip:'kyc', hedefId:+req.params.id, detay:{ sebep } });
  res.json({ mesaj: 'KYC reddedildi' });
});

// /audit liegt jetzt parametrisiert in admin/personel.js

// ── MESAJ GÖRÜNTÜLEME (Support) ────────────────────────────────────────

app.get('/admin/api/mesajlar/tehlikeli', adminAuth, async (req, res) => {
  const { rows } = await db.query(
    `SELECT m.*, k.ilan_id, il.baslik as ilan_baslik,
            ug.email as gonderen_email, ug.musteri_no as gonderen_no, ug.cinsiyet as gonderen_cinsiyet, ug.hesap_tipi as gonderen_tip, ug.ad as gonderen_ad, ug.soyad as gonderen_soyad
     FROM mesajlar m
     JOIN konusmalar k ON k.id=m.konusma_id
     JOIN ilanlar il ON il.id=k.ilan_id
     JOIN users ug ON ug.id=m.gonderen_id
     WHERE m.tehlikeli=true ORDER BY m.created_at DESC LIMIT 50`
  );
  res.json(rows);
});

// ── BAU: Version + Git-Kurz-Hash (oeffentlich, auch fuer die Login-Seite) ──
// deploy.sh committet NACH dem Neuladen der Dienste — der Hash wird deshalb
// nicht beim Start, sondern bei Bedarf gelesen (60 s zwischengespeichert).
let _bau = { at: 0, commit: '' };
const bauLesen = () => new Promise((ok) => {
  if (Date.now() - _bau.at < 60000) return ok(_bau);
  require('child_process').execFile('git', ['-C', path.join(__dirname, '..'), 'rev-parse', '--short', 'HEAD'],
    { timeout: 3000 }, (e, out) => { _bau = { at: Date.now(), commit: e ? '' : String(out).trim() }; ok(_bau); });
});
app.get('/admin/api/bau', async (req, res) => {
  await bauLesen();
  res.json({ version: APP_VERSION, commit: _bau.commit, ortam: process.env.KAPBENI_ORTAM === 'prod' ? 'prod' : 'staging' });
});

// ── SIDEBAR-ZAEHLER (Klammern hinter den Menuepunkten) ───────────────────
app.get('/admin/api/sidebar-sayac', adminAuth, async (req, res) => {
  const z = async (sql) => { try { return (await db.query(sql)).rows[0].c; } catch { return null; } };
  const [ilanonay, riskmesaj, kyc, kurumsalonay, destek, ilansikayet] = await Promise.all([
    z("SELECT count(*)::int c FROM ilanlar WHERE ilan_durum='moderasyonda'"),
    z("SELECT count(*)::int c FROM mesajlar WHERE tehlikeli=true"),
    z("SELECT count(*)::int c FROM kyc_results WHERE durum='manuel_inceleme'"),
    z("SELECT count(*)::int c FROM users WHERE hesap_tipi='kurumsal' AND kurumsal_onaylandi=false"),
    z("SELECT count(*)::int c FROM support_tickets WHERE durum='acik'"),
    z("SELECT count(*)::int c FROM sikayet WHERE COALESCE(durum,'beklemede') IN ('beklemede','acik','yeni')"),
  ]);
  // Nur Zähler der Module mit Leserecht (Stufe C1)
  const d = (m) => Y.darf(req, m, 'oku');
  res.json({ ilanonay: d('ilanlar') ? ilanonay : null, riskliilan: d('ilanlar') ? await z(`SELECT count(*)::int c FROM ilanlar i WHERE ${require('./kontrol').RISKLI_SQL}`) : null,
    riskmesaj: d('mesajlar') ? riskmesaj : null, kyc: d('kimlik') ? kyc : null, kurumsalonay: d('musteriler') ? kurumsalonay : null,
    destek: d('destek') ? destek : null, ilansikayet: d('sikayetler') ? ilansikayet : null,
    // Etappe 2: bezahlt, aber noch ohne Rechnung
    belgesiz: d('finans') ? await z("SELECT count(*)::int c FROM paket_siparisleri WHERE durum='odendi' AND fatura_durum IN ('bekliyor','hata')") : null,
    // Stufe G1: Bewertungen mit offener Şikayet
    degerlendirme: d('degerlendirmeler') ? await z("SELECT count(DISTINCT s.degerlendirme_id)::int c FROM degerlendirme_sikayetleri s JOIN degerlendirmeler d ON d.id=s.degerlendirme_id WHERE s.durum='beklemede' AND d.durum='yayinda'") : null });
});

// ── HEALTH ────────────────────────────────────────────────────────────

app.get('/admin/health', (req, res) => res.json({ durum: 'ok', servis: 'admin' }));


// ═══ AUFGABE 9: Erweiterte Admin-Endpunkte ═══
const { exec } = require('child_process');
const os = require('os');

// Dashboard-Stats erweitert
app.get('/admin/api/dashboard/stats', adminAuth, async (req,res)=>{
  try{
    const q=async(sql)=> (await db.query(sql)).rows[0].c;
    res.json({
      bugun_yeni_kullanici: await q("SELECT count(*)::int c FROM users WHERE created_at::date=CURRENT_DATE"),
      yeni_ilan: await q("SELECT count(*)::int c FROM ilanlar WHERE created_at::date=CURRENT_DATE"),
      aktif_ilan: await q("SELECT count(*)::int c FROM ilanlar WHERE ilan_durum='aktif'"),
      bekleyen_onay: await q("SELECT count(*)::int c FROM ilanlar WHERE ilan_durum='moderasyonda'"),
      acik_destek: await q("SELECT count(*)::int c FROM support_tickets WHERE durum='acik'"),
      toplam_kullanici: await q("SELECT count(*)::int c FROM users"),
    });
  }catch(e){ hataYanit(res, e); }
});
app.get('/admin/api/dashboard/servisler', adminAuth, (req,res)=>{
  const svc=['nginx','postgresql','redis-server'];
  const out={};
  let done=0;
  svc.forEach(sv=> exec(`systemctl is-active ${sv}`,(e,so)=>{ out[sv]=so.trim()||'inactive'; if(++done===svc.length){ out.node='active'; out.pm2='active'; res.json(out);} }));
});
app.get('/admin/api/dashboard/metrics', adminAuth, (req,res)=>{
  const ram=Math.round((1-os.freemem()/os.totalmem())*100);
  res.json({ cpu: Math.round(os.loadavg()[0]*100)/100, ram, uptime: Math.round(os.uptime()) });
});
app.get('/admin/api/dashboard/loglar', adminAuth, (req,res)=>{
  exec("tail -n 40 /var/log/kapbeni/api-out.log 2>/dev/null || echo ''",(e,so)=>res.json({loglar:(so||'').split('\n').slice(-40)}));
});

// Altendpunkte /kullanicilar* entfernt (C1), darunter das manuelle „e-Devlet doğrulandı“ ohne Prüfung und Spur.
// T.C.-Status sieht der Admin nur als Abzeichen/Maske in der Kundenakte.

// Tote Tabellen ilan_sikayetler / destek_talepleri: Endpunkte entfernt (C1)
// Ödemeler: seit Etappe 1 Zahlung (07.12.2026) in admin/finans.js aus paket_siparisleri
// Kategoriler/Slider/Vitaminler (Verwaltung, read)
// /admin/api/slider → admin/vitrin.js (/admin/api/vitrin, Stufe C3)
app.get('/admin/api/vitaminler', adminAuth, async (req,res)=>{ res.json((await db.query('SELECT * FROM vitamin_paketler ORDER BY id')).rows); });



// ── ENTEGRASYONLAR (ersetzt „API Bağlantılar“, v1.16) ─────────────────
// Konfiguration und Tests liegen in api/src/lib/entegrasyon.js (gemeinsam mit der API).
const nurSuperAdmin = (req, res, next) => req.admin?.rolKod === 'super_admin' ? next()
  : res.status(403).json({ hata: 'Bu işlem yalnız süper admin içindir' });

// Alte Endpunkte leiten weiter bzw. sind ersetzt.
app.get('/admin/api/api-durum', (req, res) => res.redirect(308, 'entegrasyonlar'));
app.get('/admin/api/api-test', (req, res) => res.status(410).json({ hata: 'Ersetzt durch POST /admin/api/entegrasyonlar/:provider/test' }));

app.get('/admin/api/entegrasyonlar', adminAuth, async (req, res) => {
  try {
    const [liste, mail] = await Promise.all([entegrasyon.listeMaskeli(), entegrasyon.mailKanal()]);
    res.json({ ortam: entegrasyon.ORTAM, mail_kanali: mail.kanal, sifreleme: /^[0-9a-f]{64}$/i.test(process.env.INTEGRATION_ENCRYPTION_KEY || ''),
      duzenleyebilir: req.admin.rolKod === 'super_admin', entegrasyonlar: liste });
  } catch (e) { console.error('[entegrasyonlar]', e.message); res.status(500).json({ hata: 'Entegrasyonlar okunamadı' }); }
});
app.get('/admin/api/entegrasyonlar/claude/modeller', adminAuth, async (req, res) => {
  try { res.json(await entegrasyon.claudeModeller()); }
  catch (e) { res.status(502).json({ hata: 'Model listesi alınamadı: ' + String(e.message).slice(0, 120) }); }
});
// Paket 26-G: Kachel „Cankartim Ödeme Gateway“ – letzte Webhooks, letzte Aufrufe, Bestellungen (ohne Geheimnisse)
app.get('/admin/api/entegrasyonlar/cankartim_gateway/durum', adminAuth, async (req, res) => {
  try { res.json(await require('../api/src/lib/gateway').adminDurum(db)); }
  catch (e) { console.error('[gateway.durum]', e.message); res.status(500).json({ hata: 'Gateway durumu okunamadı' }); }
});
app.post('/admin/api/entegrasyonlar/:provider', adminAuth, nurSuperAdmin, async (req, res) => {
  try {
    const { mod, degerler } = req.body || {};
    await entegrasyon.kaydet(req.params.provider, { mod, degerler: degerler || {} }, req.admin.id);
    // Im audit_log nur Feldnamen, nie Werte.
    const geaendert = Object.entries(degerler || {}).filter(([, v]) => v != null && String(v) !== '' && !String(v).startsWith('••••')).map(([k]) => k);
    await auditAdmin('entegrasyon.kaydet', req.admin.id, { hedefTip: 'entegrasyon', detay: { provider: req.params.provider, mod, alanlar: geaendert, ip: clientIp(req) } });
    const liste = await entegrasyon.listeMaskeli();
    res.json({ ok: true, entegrasyon: liste.find((x) => x.key === req.params.provider) });
  } catch (e) { res.status(e.status || 500).json({ hata: e.status ? e.message : 'Kaydedilemedi' }); if (!e.status) console.error('[entegrasyon.kaydet]', e.message); }
});
app.post('/admin/api/entegrasyonlar/:provider/test', adminAuth, nurSuperAdmin, async (req, res) => {
  try {
    const r = await entegrasyon.test(req.params.provider, req.admin.id);
    await auditAdmin('entegrasyon.test', req.admin.id, { hedefTip: 'entegrasyon', detay: { provider: req.params.provider, sonuc: r.sonuc } });
    res.json(r);
  } catch (e) { res.status(e.status || 500).json({ hata: e.status ? e.message : 'Test çalıştırılamadı' }); if (!e.status) console.error('[entegrasyon.test]', e.message); }
});


// ═══ OVERNIGHT: Yeni Admin Sektionları (additiv, /admin/api/... + db pool) ═══
// Not: Ana API /api/... rotaları yalnızca kaynak='api' token kabul eder;
// admin panelin token'ı kaynak='admin' olduğundan burada kendi rotalarımızı
// tanımlıyoruz ve doğrudan aynı Postgres pool üzerinden sorguluyoruz.

// ── İLANLAR (Yayın durumu / Ampel) ─────────────────────────────────────
app.get('/admin/api/ilanlar-yayin', adminAuth, async (req, res) => {
  try {
    // E2E2: Filter nach yayin_durum UND ilan_durum (Satıldı/Pasif stehen in ilan_durum, nicht in yayin_durum)
    const FILTER = {
      canli: "i.ilan_durum='aktif' AND COALESCE(i.yayin_durum,'canli')='canli'",
      askida: "i.yayin_durum='askida'", sona_erdi: "i.yayin_durum='sona_erdi'",
      satildi: "i.ilan_durum='satildi'", pasif: "i.ilan_durum IN ('pasif','gizli','moderasyonda','reddedildi')",
    };
    const where = FILTER[req.query.durum] ? 'WHERE ' + FILTER[req.query.durum] : '';
    const { rows } = await db.query(
      `SELECT i.uuid, i.ilan_no, i.baslik, i.fiyat, i.yayin_durum, i.ilan_durum, i.sikayet_sayisi,
              i.son_gecerlilik, i.created_at, k.musteri_no as satici_no, k.cinsiyet as satici_cinsiyet, k.hesap_tipi,
              COALESCE(NULLIF(CASE WHEN k.hesap_tipi='kurumsal' THEN k.firma_adi END,''), trim(k.ad || ' ' || COALESCE(k.soyad,''))) as satici_ad,
              (COALESCE(i.test_verisi,false) OR COALESCE(k.test_verisi,false)) as test_verisi
       FROM ilanlar i LEFT JOIN users k ON k.id=i.user_id ${where}
       ORDER BY i.created_at DESC LIMIT 200`);
    res.json(rows);
  } catch (e) { hataYanit(res, e); }
});
app.patch('/admin/api/ilanlar-yayin/:uuid/durum', adminAuth, async (req, res) => {
  try {
    if (!['canli', 'askida', 'kaldirildi', 'sona_erdi'].includes(req.body?.durum)) return res.status(400).json({ hata: 'Geçersiz durum' });
    if (!/^[0-9a-f-]{36}$/i.test(req.params.uuid)) return res.status(404).json({ hata: 'İlan bulunamadı' });
    const sebep = String(req.body?.sebep || '').trim().slice(0, 500);
    const once = (await db.query('SELECT id, user_id, baslik, yayin_durum FROM ilanlar WHERE uuid=$1', [req.params.uuid])).rows[0];
    if (!once) return res.status(404).json({ hata: 'İlan bulunamadı' });
    const onceki = once.yayin_durum || 'canli', yeni = req.body.durum;
    await db.query('UPDATE ilanlar SET yayin_durum=$1 WHERE uuid=$2', [yeni, req.params.uuid]);
    await require('../api/src/lib/meiliSync').syncListing(String(req.params.uuid));   // Stufe B: Ausblenden → Suche
    // E2E2: in admin_log mit vorher/nachher (vorher nur Auffang-Eintrag „http“)
    await Y.adminLog(req, { olay: 'ilan.yayin_durum', hedefTip: 'ilan', hedefId: req.params.uuid, hedefOzet: once.baslik,
      onceki: { yayin_durum: onceki }, sonraki: { yayin_durum: yeni }, sebep: sebep || null });
    // P5: Verkäufer erfährt jede echte Statusänderung (Bildirim im Konto + Info-Mail in seiner Sprache, mit Gerekçe)
    let bildirildi = false;
    if (onceki !== yeni && once.user_id) {
      try {
        const BM = require('../api/src/lib/bilgiMail');
        const u = await BM.alici(once.user_id);
        if (u) {
          const m = BM.metinler('ilan_durum', u.dil);
          const p = { baslik: String(once.baslik || '').slice(0, 140), durumBaslik: m[yeni] };
          const mail = BM.olustur('ilan_durum', u.dil, { ad: u.ad, p, baslik: m[yeni], metin: require('../api/src/lib/mailMetin').doldur(m[yeni + '_metin'], p),
            alinti: sebep || null, link: '/#/panel/ilanlarim' });
          await require('../api/src/lib/bildirim').gonder({ userId: u.id, tip: 'ilan_yayin', baslik: m[yeni],
            icerik: mail.satir + (sebep ? ` ${m.alintiEtiket}: ${sebep}` : ''), link: '/#/panel/ilanlarim', kaynakTip: 'ilan', kaynakId: once.id, push: { tur: 'hesap' } });
          BM.gonder({ to: u.email, test: u.test_verisi, ...mail }).catch(() => {});
          bildirildi = true;
        }
      } catch (e) { console.error('[yayin_durum] bildirim:', e.message); }   // Benachrichtigung darf die Statusänderung nie verhindern
    }
    res.json({ ok: true, bildirildi });
  } catch (e) { hataYanit(res, e); }
});

// ── İLAN ŞİKAYETLERİ ───────────────────────────────────────────────────
app.get('/admin/api/ilan-sikayet', adminAuth, async (req, res) => {
  try {
    const { rows } = await db.query(
      `SELECT s.*, k.ad as sikayet_eden_ad, k.musteri_no as eden_no, k.cinsiyet as eden_cinsiyet, k.hesap_tipi as eden_tip,
              i.baslik as ilan_baslik, i.ilan_no, sa.musteri_no as satici_no, sa.cinsiyet as satici_cinsiyet, sa.hesap_tipi as satici_tip,
              sa.ad as satici_ad, sa.soyad as satici_soyad, sa.firma_adi as satici_firma,
              -- E2E2: archivierte İlanlar, Chat-Şikayet gegen eine Person, Testdaten kenntlich
              (SELECT baslik FROM ilan_arsiv WHERE ilan_uuid=s.ilan_uuid ORDER BY id DESC LIMIT 1) as arsiv_baslik,
              ed.musteri_no as edilen_no, ed.cinsiyet as edilen_cinsiyet, ed.hesap_tipi as edilen_tip,
              COALESCE(NULLIF(CASE WHEN ed.hesap_tipi='kurumsal' THEN ed.firma_adi END,''), trim(ed.ad || ' ' || COALESCE(ed.soyad,''))) as edilen_ad,
              (COALESCE(k.test_verisi,false) OR COALESCE(sa.test_verisi,false)) as test_verisi
       FROM sikayet s LEFT JOIN users k ON k.id=s.sikayet_eden
       LEFT JOIN ilanlar i ON i.uuid=s.ilan_uuid LEFT JOIN users sa ON sa.id=i.user_id
       LEFT JOIN users ed ON ed.id=s.sikayet_edilen_id ORDER BY s.created_at DESC`);
    res.json(rows);
  } catch (e) { hataYanit(res, e); }
});
// PATCH /admin/api/ilan-sikayet/:id → admin/kontrol.js (Whitelist, Log, optional ausblenden; Stufe C2)

// ── DEĞERLENDİRMELER → admin/guven.js (Stufe G1) ──────────────────────

// ── SUPPORT TICKETS (admin_cevap → e-posta tetikleyici) ────────────────
// P5: Liste mit Verlauf aus "ticket_yanıtlar" (Kundennachrichten + Admin-Antworten, P2) und
// Ungelesen-Markierung: Kundennachrichten nach admin_okundu_at gelten als neu.
app.get('/admin/api/support-tickets', adminAuth, async (req, res) => {
  try {
    const { rows } = await db.query(`SELECT t.*,
        COALESCE((SELECT json_agg(json_build_object('id', y.id, 'gonderen', CASE WHEN y.gonderen_tip='admin' THEN 'admin' ELSE 'kullanici' END,
                   'metin', y.metin, 'created_at', y.created_at) ORDER BY y.created_at, y.id)
                  FROM "ticket_yanıtlar" y WHERE y.ticket_id=t.id), '[]'::json) AS yanitlar,
        ((CASE WHEN t.admin_okundu_at IS NULL THEN 1 ELSE 0 END)
          + (SELECT count(*) FROM "ticket_yanıtlar" y WHERE y.ticket_id=t.id AND y.gonderen_tip<>'admin'
               AND (t.admin_okundu_at IS NULL OR y.created_at > t.admin_okundu_at)))::int AS okunmamis,
        GREATEST(t.created_at, (SELECT max(created_at) FROM "ticket_yanıtlar" y WHERE y.ticket_id=t.id)) AS son_hareket
      FROM support_tickets t ORDER BY (t.durum='acik') DESC, son_hareket DESC NULLS LAST LIMIT 300`);
    res.json(rows);
  } catch (e) { hataYanit(res, e); }
});
app.post('/admin/api/support-tickets/:id(\\d+)/okundu', adminAuth, async (req, res) => {
  try {
    const r = await db.query('UPDATE support_tickets SET admin_okundu_at=NOW() WHERE id=$1 RETURNING id', [req.params.id]);
    if (!r.rows[0]) return res.status(404).json({ hata: 'Talep bulunamadı' });
    res.json({ ok: true });
  } catch (e) { hataYanit(res, e); }
});
app.patch('/admin/api/support-tickets/:id(\\d+)', adminAuth, async (req, res) => {
  try {
    const admin_cevap = typeof req.body?.admin_cevap === 'string' && req.body.admin_cevap.trim() ? req.body.admin_cevap.trim().slice(0, 4000) : null;
    const durum = req.body?.durum ?? null;
    if (durum != null && !['acik', 'cevaplandi', 'kapali'].includes(durum)) return res.status(400).json({ hata: 'Geçersiz durum' });
    // Antwort = gelesen; atanan_admin landet über den Trigger als Absender im Verlauf
    const r = await db.query(`UPDATE support_tickets SET admin_cevap=COALESCE($1,admin_cevap), durum=COALESCE($2,durum), updated_at=NOW(),
        atanan_admin=CASE WHEN $1::text IS NOT NULL THEN $4::int ELSE atanan_admin END,
        admin_okundu_at=CASE WHEN $1::text IS NOT NULL THEN NOW() ELSE admin_okundu_at END
      WHERE id=$3 RETURNING *`, [admin_cevap, durum, req.params.id, req.admin.id]);
    const t = r.rows[0];
    if (!t) return res.status(404).json({ hata: 'Talep bulunamadı' });
    if (admin_cevap) {
      try {
        // P5: Mail escaped (vorher roh, HTML-Injection) und in der Sprache des Kunden; nie an Testkonten/-adressen
        const BM = require('../api/src/lib/bilgiMail');
        const u = t.user_id ? await BM.alici(t.user_id) : null;
        const dil = u?.dil || 'tr';
        const mail = BM.olustur('destek_yanit', dil, { ad: u?.ad || (t.isim ? String(t.isim).trim().split(/\s+/)[0] : null),
          p: { no: t.ticket_no }, alinti: admin_cevap, link: '/#/destek' });
        BM.gonder({ to: t.email || u?.email, test: !!u?.test_verisi, ...mail }).catch(() => {});
        if (u) await require('../api/src/lib/bildirim').gonder({ userId: u.id, tip: 'destek', baslik: BM.metinler('destek_yanit', dil).baslik,
          icerik: admin_cevap, link: '/#/destek', kaynakTip: 'ticket', kaynakId: t.id, push: { tur: 'hesap' } });
      } catch (mailErr) { console.error('ticket mail hatası:', mailErr.message); }
    }
    await auditAdmin('ticket.yanit', req.admin.id, { hedefTip:'ticket', hedefId:+req.params.id });
    res.json({ ok: true });
  } catch (e) { hataYanit(res, e); }
});

// ── ÖNERİLER ───────────────────────────────────────────────────────────
app.get('/admin/api/oneriler', adminAuth, async (req, res) => {
  try {
    const { rows } = await db.query(
      `SELECT o.*, k.ad as kullanici_ad FROM oneriler o
       LEFT JOIN users k ON k.id=o.kullanici_id ORDER BY o.created_at DESC`);
    res.json(rows);
  } catch (e) { hataYanit(res, e); }
});

// Paket C (Rest aus Paket B, P13): Geri bildirimler aus İlan/Chat/Hesabım mit İlan-Link und Konuşma
app.get('/admin/api/geri-bildirimler', adminAuth, async (req, res) => {
  try {
    const { rows } = await db.query(
      `SELECT g.id, g.kategori, g.konu, g.metin, g.status, g.created_at, g.konusma_id,
              u.musteri_no, COALESCE(NULLIF(u.firma_adi,''), trim(COALESCE(u.ad,'') || ' ' || COALESCE(u.soyad,''))) AS kullanici_ad,
              i.uuid AS ilan_uuid, i.baslik AS ilan_baslik, i.ilan_no, i.ilan_numarasi, i.ilan_durum
         FROM geri_bildirimler g
         LEFT JOIN users u ON u.id=g.user_id
         LEFT JOIN ilanlar i ON i.id=g.ilan_id
        ORDER BY g.created_at DESC LIMIT 300`);
    res.json(rows);
  } catch (e) { hataYanit(res, e); }
});

// ── WHATSAPP AYARLARI (aktif + online/offline durum toggle) ────────────
app.get('/admin/api/whatsapp-ayar', adminAuth, async (req, res) => {
  try {
    const { rows } = await db.query('SELECT aktif, telefon, api_key, durum FROM whatsapp_ayar LIMIT 1');
    const r = rows[0] || { aktif:false, telefon:'', api_key:'', durum:'offline' };
    // Schlüssel nie im Klartext ausliefern (C1): nur Maske ••••1234
    const k = String(r.api_key || '');
    res.json({ ...r, api_key: k ? '••••' + k.slice(-4) : '', api_key_var: !!k, duzenleyebilir: Y.darf(req, 'ayarlar', 'duzenle') });
  } catch (e) { hataYanit(res, e); }
});
app.patch('/admin/api/whatsapp-ayar', adminAuth, async (req, res) => {
  try {
    const { aktif, telefon, durum } = req.body;
    // Leere Eingabe oder unveränderte Maske = Schlüssel bleibt
    const api_key = (req.body.api_key && !String(req.body.api_key).startsWith('••••')) ? String(req.body.api_key).slice(0, 500) : null;
    const ex = await db.query('SELECT id FROM whatsapp_ayar LIMIT 1');
    if (ex.rows.length) {
      await db.query('UPDATE whatsapp_ayar SET aktif=COALESCE($1,aktif), telefon=COALESCE($2,telefon), api_key=COALESCE($3,api_key), durum=COALESCE($4,durum) WHERE id=$5',
        [aktif, telefon, api_key, durum, ex.rows[0].id]);
    } else {
      await db.query('INSERT INTO whatsapp_ayar (aktif,telefon,api_key,durum) VALUES($1,$2,$3,$4)',
        [aktif, telefon, api_key, durum || 'offline']);
    }
    await Y.adminLog(req, { olay: 'whatsapp.ayar', hedefTip: 'ayar', sonraki: { aktif, telefon, durum, api_key_degisti: !!api_key } });
    res.json({ ok: true });
  } catch (e) { hataYanit(res, e); }
});

// ── SOSYAL MEDYA & ÖDEME (Footer der Website, 06.12.2026) ─────────────────
// ilan_yayinda_eposta (07.12.2026): Info-Mail „İlanınız yayında“ an/aus; fehlt der Eintrag = an (lib/ilanYayindaMail.js)
// ilan_yayinda_super_buton: Süper-Knopf in dieser Mail (ticari ileti, İYS/onay); fehlt der Eintrag = AUS
const SITE_ANAHTAR = ['sosyal_instagram','sosyal_tiktok','sosyal_facebook','sosyal_youtube','sosyal_x','sosyal_nsosyal','odeme_logolari','ilan_yayinda_eposta','ilan_yayinda_super_buton'];
app.get('/admin/api/site-ayarlari', adminAuth, async (req, res) => {
  try {
    const { rows } = await db.query('SELECT anahtar, deger FROM site_ayarlari WHERE anahtar = ANY($1)', [SITE_ANAHTAR]);
    const o = {}; for (const k of SITE_ANAHTAR) o[k] = ''; for (const r of rows) o[r.anahtar] = r.deger;
    res.json({ ...o, duzenleyebilir: Y.darf(req, 'ayarlar', 'duzenle') });
  } catch (e) { hataYanit(res, e); }
});
app.patch('/admin/api/site-ayarlari', adminAuth, async (req, res) => {
  try {
    if (!Y.darf(req, 'ayarlar', 'duzenle')) return res.status(403).json({ hata: 'Bu ayarı değiştirme yetkiniz yok.' });
    const yeni = {};
    for (const k of SITE_ANAHTAR) {
      if (!(k in (req.body || {}))) continue;
      let v = String(req.body[k] ?? '').trim().slice(0, 300);
      if (k === 'odeme_logolari' || k === 'ilan_yayinda_eposta' || k === 'ilan_yayinda_super_buton') v = (v === '1' || v === 'true') ? '1' : '0';
      else if (v && !/^https:\/\/[^\s<>"']+$/.test(v)) return res.status(400).json({ hata: 'Bağlantı https:// ile başlamalı.', alan: k });
      yeni[k] = v;
    }
    for (const [k, v] of Object.entries(yeni))
      await db.query('INSERT INTO site_ayarlari(anahtar,deger,guncelleme) VALUES($1,$2,now()) ON CONFLICT (anahtar) DO UPDATE SET deger=$2, guncelleme=now()', [k, v]);
    await Y.adminLog(req, { olay: 'site.ayarlari', hedefTip: 'ayar', sonraki: yeni });
    res.json({ ok: true });
  } catch (e) { hataYanit(res, e); }
});

// ── SİSTEM AYARLARI (P8, 08.12.2026): Firmendaten, Footer-Text, SEO, Stundenbremse ──
// Schlüssel und Prüfung in api/src/lib/siteAyar.js (gemeinsam mit der öffentlichen Route /api/site/genel).
// Rechte: Modul „ayarlar“ (yetki.js: /site-ayarlari…), Schreiben nur mit ayarlar:duzenle.
app.get('/admin/api/site-ayarlari/sistem', adminAuth, async (req, res) => {
  try {
    const SA = require('../api/src/lib/siteAyar');
    const { rows } = await db.query('SELECT anahtar, deger, guncelleme FROM site_ayarlari WHERE anahtar = ANY($1)', [SA.TUM_ANAHTAR]);
    const degerler = {}, zaman = {};
    for (const r of rows) { degerler[r.anahtar] = r.deger; zaman[r.anahtar] = r.guncelleme; }
    for (const [k] of SA.COK_DILLI) degerler[k] = SA.jsonOku(degerler[k]);
    res.json({
      degerler, zaman, diller: SA.DILLER,
      sirket_alanlar: SA.SIRKET_ALANLAR.map(([alan, ad, tur, max, zorunlu]) => ({ anahtar: 'sirket_' + alan, ad, tur, max, zorunlu })),
      cok_dilli: SA.COK_DILLI.map(([anahtar, ad, max]) => ({ anahtar, ad, max })),
      limitler: SA.LIMIT_ALANLAR.map(([anahtar, ad, standart, min, max]) => ({ anahtar, ad, standart, min, max })),
      fatura: SA.FATURA_ALANLAR.map(([anahtar, ad, standart, min, max]) => ({ anahtar, ad, standart, min, max })),
      iptal: SA.IPTAL_ALANLAR.map(([anahtar, ad, standart, min, max]) => ({ anahtar, ad, standart, min, max })),
      ilanSinir: SA.ILAN_SINIR_ALANLAR.map(([anahtar, ad, standart, min, max]) => ({ anahtar, ad, standart, min, max })),   // Fix 35
      vitrin: SA.VITRIN_ALANLAR.map(([anahtar, ad, standart, min, max]) => ({ anahtar, ad, standart, min, max })),   // Fix 29
      duzenleyebilir: Y.darf(req, 'ayarlar', 'duzenle'),
    });
  } catch (e) { hataYanit(res, e); }
});
app.patch('/admin/api/site-ayarlari/sistem', adminAuth, async (req, res) => {
  try {
    if (!Y.darf(req, 'ayarlar', 'duzenle')) return res.status(403).json({ hata: 'Bu ayarı değiştirme yetkiniz yok.' });
    const SA = require('../api/src/lib/siteAyar');
    const d = SA.dogrula(req.body);
    if (d.hata) return res.status(400).json({ hata: d.hata, alan: d.alan });
    const anahtarlar = Object.keys(d.yeni);
    if (!anahtarlar.length) return res.json({ ok: true, degisen: [] });
    const { rows } = await db.query('SELECT anahtar, deger FROM site_ayarlari WHERE anahtar = ANY($1)', [anahtarlar]);
    const once = Object.fromEntries(rows.map((r) => [r.anahtar, r.deger]));
    const degisen = anahtarlar.filter((k) => once[k] !== d.yeni[k]);
    for (const k of degisen)
      await db.query('INSERT INTO site_ayarlari(anahtar,deger,guncelleme) VALUES($1,$2,now()) ON CONFLICT (anahtar) DO UPDATE SET deger=$2, guncelleme=now()', [k, d.yeni[k]]);
    SA.onbellekSil();
    if (degisen.length) await Y.adminLog(req, { olay: 'site.sistem_ayarlari', modul: 'ayarlar', aksiyon: 'duzenle', hedefTip: 'ayar',
      onceki: Object.fromEntries(degisen.map((k) => [k, once[k] ?? null])), sonraki: Object.fromEntries(degisen.map((k) => [k, d.yeni[k]])) });
    res.json({ ok: true, degisen });
  } catch (e) { hataYanit(res, e); }
});

// ── KURUMSAL ONAY BEKLEYENLER ──────────────────────────────────────────
app.get('/admin/api/kurumsal-bekleyenler', adminAuth, async (req, res) => {
  try {
    const { rows } = await db.query(
      `SELECT id, ad, soyad, email, firma_adi, vkn, vergi_dairesi, mersis_no, ticari_adres, yetkili_kisi, sektor, created_at, musteri_no, cinsiyet, hesap_tipi
       FROM users WHERE hesap_tipi='kurumsal' AND kurumsal_onaylandi=false ORDER BY created_at DESC`);
    res.json(rows);
  } catch (e) { hataYanit(res, e); }
});
app.patch('/admin/api/kurumsal-onayla/:id', adminAuth, async (req, res) => {
  try {
    await db.query('UPDATE users SET kurumsal_onaylandi=$1 WHERE id=$2', [req.body.onay, req.params.id]);
    await auditAdmin('kurumsal.onay', req.admin.id, { hedefTip:'user', hedefId:+req.params.id, detay:{onay:req.body.onay} });
    res.json({ ok: true });
  } catch (e) { hataYanit(res, e); }
});

// ── PAKETLER CRUD ──────────────────────────────────────────────────────
app.get('/admin/api/paketler', adminAuth, async (req, res) => {
  try {
    const { rows } = await db.query('SELECT * FROM paketler ORDER BY hesap_tipi, fiyat');
    res.json(rows);
  } catch (e) { hataYanit(res, e); }
});
app.post('/admin/api/paketler', adminAuth, async (req, res) => {
  try {
    const { isim, fiyat, ilan_hakki, sure_gun, hesap_tipi, aktif } = req.body;
    if (!isim) return res.status(400).json({ hata: 'İsim zorunlu' });
    const { rows } = await db.query(
      `INSERT INTO paketler (isim,fiyat,ilan_hakki,sure_gun,hesap_tipi,aktif)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [isim, fiyat||0, ilan_hakki||0, sure_gun||30, hesap_tipi||'bireysel', aktif!==false]);
    await auditAdmin('paket.ekle', req.admin.id, { hedefTip:'paket', hedefId:rows[0].id });
    res.json({ ok: true, paket: rows[0] });
  } catch (e) { hataYanit(res, e); }
});
app.put('/admin/api/paketler/:id', adminAuth, async (req, res) => {
  try {
    const { isim, fiyat, ilan_hakki, sure_gun, hesap_tipi, aktif } = req.body;
    const fields = []; const vals = []; let i = 1;
    if (isim !== undefined)       { fields.push(`isim=$${i++}`);       vals.push(isim); }
    if (fiyat !== undefined)      { fields.push(`fiyat=$${i++}`);      vals.push(fiyat); }
    if (ilan_hakki !== undefined) { fields.push(`ilan_hakki=$${i++}`); vals.push(ilan_hakki); }
    if (sure_gun !== undefined)   { fields.push(`sure_gun=$${i++}`);   vals.push(sure_gun); }
    if (hesap_tipi !== undefined) { fields.push(`hesap_tipi=$${i++}`); vals.push(hesap_tipi); }
    if (aktif !== undefined)      { fields.push(`aktif=$${i++}`);      vals.push(aktif); }
    if (!fields.length) return res.status(400).json({ hata: 'Alan yok' });
    vals.push(req.params.id);
    await db.query(`UPDATE paketler SET ${fields.join(',')} WHERE id=$${i}`, vals);
    await auditAdmin('paket.guncelle', req.admin.id, { hedefTip:'paket', hedefId:+req.params.id });
    res.json({ ok: true });
  } catch (e) { hataYanit(res, e); }
});

// ── KUPONLAR: seit 08.12.2026 in admin/kupon.js (Kupon-System, Auswertung, Bearbeiten) ──

// ── ABONELİKLER (liste) ────────────────────────────────────────────────
app.get('/admin/api/abonelikler', adminAuth, async (req, res) => {
  try {
    const { rows } = await db.query(
      `SELECT a.*, k.ad as kullanici_ad, k.email, p.isim as paket_isim
       FROM abonelikler a JOIN users k ON k.id=a.kullanici_id
       JOIN paketler p ON p.id=a.paket_id ORDER BY a.created_at DESC`);
    res.json(rows);
  } catch (e) { hataYanit(res, e); }
});


// ── MÜŞTERİLER: Kundenliste + Kundenakte (v1.25/v1.26, admin/musteri.js) ──
require('./musteri')(app, { db, adminAuth, auditAdmin, clientIp, arsivZeile, olayLib, Y });
// ── KATEGORİLER + ÖZELLİKLER (v1.27, admin/kategori.js) ──
require('./kategori')(app, { db, adminAuth, auditAdmin });
// ── MEDYA MOTORU (v1.29, admin/medya.js) ──
require('./medya')(app, { db, adminAuth, auditAdmin });
// ── PERSONEL & ROLLER, İŞLEM GÜNLÜĞÜ (Stufe C1, admin/personel.js) ──
require('./kontrol')(app, { db, adminAuth, Y, hataYanit });
require('./vitrin')(app, { db, adminAuth, Y, hataYanit });   // Stufe C3: Vitrin / Slider   // Stufe C2: KPI, Riskli İlanlar, Gizle, Şikayet, Kimlik
require('./guven')(app, { db, adminAuth, Y, hataYanit });
require('./kimlikBekleme')(app, { db, adminAuth, Y, hataYanit });   // Paket A P15: Kimliğini doğrulamamış satıcılar
require('./finans')(app, { db, adminAuth, Y, hataYanit });   // Etappe 1 Zahlung: Paket Siparişleri, Ödemeler, iyzico   // Stufe G: Değerlendirmeler, Kurumsal, Risk
require('./muhasebe')(app, { db, adminAuth, Y, hataYanit });   // Etappe 2: Finans Özeti, Faturalar, İadeler, KolayBi, PDF Motoru
require('./super')(app, { db, adminAuth, Y, hataYanit });   // Sitzung 21: Süper İlan (Preise, Faktor, aktive, Bestellungen, Kontingente)
require('./kupon')(app, { db, adminAuth, Y, hataYanit });   // 08.12.2026: Kupon-System (Muhasebe › Kuponlar)
require('./personel')(app, { db, adminAuth, Y, clientIp, sendResetLink: resetLinkErzeugen });
// ── YEDEKLEME (Y0–Y8, admin/yedekleme.js) — ausgeliefert inaktiv ──
require('./yedekleme')(app, { db, adminAuth, auditAdmin, Y, hataYanit });
require('./uygulama')(app, { db, adminAuth, Y, hataYanit });   // Paket D1: UYGULAMA (Versiyon, Hatalar, İstatistik, Cihazlar, Push)
require('./yz')(app, { db, adminAuth, auditAdmin, Y, hataYanit });         // Paket E: YZ Taksonomi + Kategori Önerileri
require('./moderasyon')(app, { db, adminAuth, Y, hataYanit });   // 07.12.2026: Moderasyon (Küfür-/Sexartikel-Sperre, Wortlisten, Verstöße)
require('./icerik')(app, { db, adminAuth, Y, hataYanit });   // P10: İçerik (Duyurular, Kayan bant, Nasıl çalışır, SSS)
require('./sms')(app, { db, adminAuth, Y, clientIp, hataYanit });   // 08.12.2026: NetGSM Test-SMS (Entegrasyonlar)

// ── ADMIN UI (Single Page) ─────────────────────────────────────────────

app.get('/admin*', (req, res) => {
  if (req.path.startsWith('/admin/api')) return res.status(404).json({ hata: 'Endpoint yok' });
  // Statt sendFile: die Seite wird gelesen, damit die Versionsnummer aus
  // VERSION eingesetzt werden kann. Schlaegt das Lesen fehl, wird die Datei
  // wie zuvor unveraendert ausgeliefert — die Oberflaeche faellt nie aus.
  const datei = path.join(__dirname, 'public', 'index.html');
  fs.readFile(datei, 'utf8', (err, html) => {
    if (err) return res.sendFile(datei);
    // KAPBENI_ORTAM: 'staging' (Standard) oder 'prod' -> steuert das Staging-Banner.
    const ortam = process.env.KAPBENI_ORTAM === 'prod' ? 'prod' : 'staging';
    res.type('html').send(html.split('__APP_VERSION__').join(APP_VERSION).split('__APP_ORTAM__').join(ortam));
  });
});

const PORT = process.env.ADMIN_PORT || 3002;
app.listen(PORT, () => console.log(`✓ kapbeni Admin Port ${PORT}`));
