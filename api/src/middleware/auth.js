const jwt = require('jsonwebtoken');
const { query } = require('../db/pool');
require('dotenv').config({ path: '/etc/kapbeni.env' });

const authMiddleware = async (req, res, next) => {
  const token = req.headers.authorization?.split(' ')[1];
  if (!token) return res.status(401).json({ hata: 'Token gerekli' });
  try {
    // Sitzung 24: Link-Sitzung aus der Mail (kapsam 'super_kasse', eigener abgeleiteter Schlüssel, lib/girisBaglantisi.js).
    // Normales Token zuerst; nur wenn das scheitert, den Link-Schlüssel versuchen.
    let decoded; let kapsam = null;
    try { decoded = jwt.verify(token, process.env.JWT_SECRET); }
    catch (e1) { decoded = require('../lib/girisBaglantisi').oturumDogrula(token); kapsam = decoded.kapsam; }
    if (decoded.kaynak !== 'api') return res.status(403).json({ hata: 'Geçersiz token' });
    if (kapsam) {
      const GB = require('../lib/girisBaglantisi');
      if (!GB.izinliMi(req.method, req.originalUrl)) {
        GB.engellendi(req, decoded).catch(() => {});
        return res.status(403).json({ hata: 'Bu işlem için e-posta ve şifrenizle giriş yapmanız gerekir.', giris_gerekli: true, kapsam });
      }
    }
    const { rows } = await query('SELECT * FROM users WHERE id=$1 AND durum=$2', [decoded.id, 'aktif']);
    if (!rows[0]) return res.status(401).json({ hata: 'Kullanıcı bulunamadı' });
    // E2E 1: token_version prüfen (Şifre yenile/değiştir, Tüm cihazlardan çık beenden alte Sitzungen)
    if ((decoded.tv || 0) !== (rows[0].token_version || 0)) return res.status(401).json({ hata: 'Oturum sona erdi. Lütfen yeniden giriş yapın.' });
    req.user = rows[0];
    req.girisKapsam = kapsam;   // null = normale Anmeldung
    // v1.64: letzte Aktivität für die 3-Monats-Regel (lib/hesapSilme inaktifMedyaSil), höchstens stündlich
    if (!rows[0].son_giris_at || Date.now() - new Date(rows[0].son_giris_at).getTime() > 36e5)
      query('UPDATE users SET son_giris_at=NOW() WHERE id=$1', [rows[0].id]).catch(() => {});
    next();
  } catch(e) { res.status(401).json({ hata: 'Geçersiz token' }); }
};

// KYC opsiyonel: sadece /etc/kapbeni.env içinde KYC_ENABLED=true ise zorunlu.
// Aksi halde (KYC offline / devre dışı) doğrulama atlanır, kullanıcı KYC olmadan ilan verebilir.
const kycGerekli = async (req, res, next) => {
  if (process.env.KYC_ENABLED !== 'true') return next();
  const { rows } = await query(
    'SELECT durum FROM kyc_results WHERE user_id=$1 ORDER BY id DESC LIMIT 1', [req.user.id]
  );
  if (!rows[0] || rows[0].durum !== 'onaylandi')
    return res.status(403).json({ hata: 'KYC doğrulaması gerekli', kyc_gerekli: true });
  next();
};

const requireAdmin = (req, res, next) => {
  authMiddleware(req, res, () => {
    if (req.user && req.user.rol === 'admin') return next();
    return res.status(403).json({ hata: 'Yetkisiz erişim' });
  });
};

// UI A Stufe 3 / D1: Vor dem Veroeffentlichen muss die T.C. kimlik no im Konto hinterlegt sein
// (Status 'bekliyor' oder 'dogrulandi'; İlan ver ab 'bekliyor', solange kein Amtsabgleich da ist).
// Kein Selfie-KYC, keine GSM-Pflicht. Nachtragen: PUT /api/auth/tc. Notschalter TC_DOGRULAMA_MODU=kapali.
const tcGerekli = async (req, res, next) => {
  try {
    if (!require('../services/tcDogrulama').zorunlu()) return next();
    const { rows } = await query("SELECT tc_dogrulama_durumu IN ('bekliyor','dogrulandi') AS ok FROM users WHERE id=$1", [req.user.id]);
    if (!rows[0] || !rows[0].ok)
      return res.status(403).json({ hata: 'İlan vermek için T.C. kimlik numaranızı ekleyin.', tc_gerekli: true });
    next();
  } catch (e) { next(e); }
};
module.exports = { authMiddleware, kycGerekli, tcGerekli, requireAdmin };
