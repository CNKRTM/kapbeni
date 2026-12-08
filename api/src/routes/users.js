const router = require('express').Router();
const multer = require('multer');
const sharp = require('sharp');
const { query, auditLog } = require('../db/pool');
const { authMiddleware } = require('../middleware/auth');
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8*1024*1024 } });

router.post('/avatar', authMiddleware, upload.single('avatar'), async (req,res)=>{
  try{
    if(!req.file) return res.status(400).json({ hata:'Görsel gerekli' });
    if(!/^image\//.test(req.file.mimetype||'')) return res.status(400).json({ hata:'Sadece görsel yüklenebilir' });
    const dir='/var/www/kapbeni/uploads/avatars';
    const fname=`u${req.user.id}.webp`;
    // v1.60: Zuschnitt (Verschieben/Zoom) passiert im Browser; hier nur drehen nach EXIF, quadratisch, WebP.
    // Kein Bild (sharp kann es nicht lesen) → 400 statt 500 mit Fehlertext.
    try { await sharp(req.file.buffer).rotate().resize(400,400,{fit:'cover'}).webp({quality:82}).toFile(`${dir}/${fname}`); }
    catch { return res.status(400).json({ hata:'Görsel okunamadı. JPG, PNG veya WebP seçin.' }); }
    const t=(await query('SELECT EXTRACT(EPOCH FROM NOW())::bigint as t')).rows[0].t;
    const url=`/uploads/avatars/${fname}?v=${t}`;
    require('../lib/medyaDepo').spiegle(`avatars/${fname}`);   // v1.64: R2 (überschreibt, URL wechselt über ?v)
    await query('UPDATE users SET avatar_url=$1 WHERE id=$2',[url, req.user.id]);
    await auditLog('user.avatar','api',{ userId:req.user.id });
    res.json({ ok:true, avatar_url:url });
  }catch(e){ console.error('[users/avatar]', e.message); res.status(500).json({ hata:'Görsel kaydedilemedi.' }); }
});
router.get('/me', authMiddleware, async (req,res)=>{
  const {rows}=await query('SELECT * FROM users WHERE id=$1',[req.user.id]);
  // P14 (Paket A): keine Hashes und keine T.C. (auch nicht maskiert) an den Browser
  if(rows[0]) for (const k of ['password_hash','tc_no_hash','tc_hmac','tc_maske','tc_dogrulama_referans','token_version','telefon_otp','email_dogrulama_token','reset_token','reset_token_exp']) delete rows[0][k];
  res.json(rows[0]||{});
});
// Telefon einheitlich als E.164 (+905XXXXXXXXX) — gemeinsame Regel aus lib/dogrula.js
const { telefonNormalize, TELEFON_HATA } = require('../lib/dogrula');
router.put('/profil', authMiddleware, async (req,res)=>{
  try{
    const {ad,soyad,hakkinda,phone,sehir,ilce,takma_ad,takma_ad_aktif,telefon_aranabilir}=req.body;
    let np=null;
    if(phone!=null && String(phone).trim()!==''){
      np=telefonNormalize(phone);
      if(!np) return res.status(400).json({hata:TELEFON_HATA, alan:'phone'});
    }
    const cur=(await query('SELECT phone FROM users WHERE id=$1',[req.user.id])).rows[0];
    const phoneChanged = !!(np && cur && np!==cur.phone);
    await query(`UPDATE users SET ad=COALESCE($1,ad), soyad=COALESCE($2,soyad), hakkinda=COALESCE($3,hakkinda),
       phone=COALESCE($4,phone), sehir=COALESCE($5,sehir), ilce=COALESCE($6,ilce),
       takma_ad=COALESCE($7,takma_ad), takma_ad_aktif=COALESCE($8,takma_ad_aktif),
       phone_verified = CASE WHEN $9 THEN false ELSE phone_verified END,
       telefon_dogrulandi = CASE WHEN $9 THEN false ELSE telefon_dogrulandi END,
       telefon_aranabilir=COALESCE($11,telefon_aranabilir)
       WHERE id=$10`,
       [ad, soyad, hakkinda, np, sehir, ilce, takma_ad,
        (typeof takma_ad_aktif==='boolean'?takma_ad_aktif:null), phoneChanged, req.user.id,
        (typeof telefon_aranabilir==='boolean'?telefon_aranabilir:null)]);
    res.json({ok:true, phone: np||cur?.phone, phone_verified_reset: phoneChanged});
  }catch(e){
    if(String(e.message).includes('users_phone_key')) return res.status(409).json({hata:'Bu telefon numarası zaten kullanılıyor'});
    res.status(500).json({hata:e.message});
  }
});
router.put('/gizlilik', authMiddleware, async (req,res)=>{
  await query('UPDATE users SET gizlilik=$1 WHERE id=$2',[JSON.stringify(req.body),req.user.id]); res.json({ok:true});
});
router.put('/bildirimler', authMiddleware, async (req,res)=>{
  await query('UPDATE users SET bildirim_tercih=$1 WHERE id=$2',[JSON.stringify(req.body),req.user.id]); res.json({ok:true});
});
// Frueher zweiter Weg (setzte durum='deleted' ohne Frist). Jetzt derselbe Ablauf
// wie DELETE /api/hesap/sil — siehe lib/hesapSilme.js (Auftragssammlung H).
router.delete('/me', authMiddleware, (req, res) => require('./ekstra').hesapSilRoute(req, res));
module.exports=router;
