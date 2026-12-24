// Händler-Schlüssel (kbm_…): nur SHA-256 in der DB, Klartext genau einmal beim Anlegen, jederzeit widerrufbar.
const crypto = require('crypto');
const { query } = require('../../db/pool');
const hash = (s) => crypto.createHash('sha256').update(s).digest('hex');
async function anlegen(userId, ad) {
  const s = 'kbm_' + crypto.randomBytes(24).toString('base64url');
  const { rows: [r] } = await query('INSERT INTO firma_api_anahtar(user_id, ad, onek, hash) VALUES($1,$2,$3,$4) RETURNING id, ad, onek, created_at', [userId, ad, s.slice(0, 8), hash(s)]);
  return { ...r, anahtar: s };
}
/** Express-Schranke für /api/magaza/v1: gültiger Schlüssel, aktives Firmenkonto, Kimlik geprüft */
async function schranke(req, res, next) {
  try {
    const m = /^Bearer (kbm_[\w-]{32})$/.exec(req.headers.authorization || '');
    if (!m) return res.status(401).json({ hata: 'API anahtarı gerekli: Authorization: Bearer kbm_…', kod: 'ANAHTAR_YOK' });
    const { rows: [u] } = await query(`SELECT u.*, k.id AS anahtar_id FROM firma_api_anahtar k JOIN users u ON u.id=k.user_id WHERE k.hash=$1 AND k.iptal_at IS NULL AND u.durum='aktif'`, [hash(m[1])]);
    if (!u) return res.status(401).json({ hata: 'API anahtarı geçersiz veya iptal edilmiş.', kod: 'ANAHTAR_GECERSIZ' });
    if (u.hesap_tipi !== 'kurumsal') return res.status(403).json({ hata: 'Bu özellik kurumsal hesaplar içindir.', kod: 'KURUMSAL_GEREKLI' });
    if (require('../../services/tcDogrulama').zorunlu() && u.tc_dogrulama_durumu !== 'dogrulandi') return res.status(403).json({ hata: 'Önce hesabında kimlik doğrulamasını tamamla.', kod: 'KIMLIK_GEREKLI' });
    query(`UPDATE firma_api_anahtar SET son_kullanim=now() WHERE id=$1 AND (son_kullanim IS NULL OR son_kullanim < now()-interval '1 minute')`, [u.anahtar_id]).catch(() => {});
    req.user = u; next();
  } catch (e) { console.error('[magaza/anahtar]', e.message); res.status(500).json({ hata: 'Sunucu hatası' }); }
}
module.exports = { anlegen, schranke };
