const router = require('express').Router();
const { query } = require('../db/pool');
const { authMiddleware } = require('../middleware/auth');
router.get('/paketler', async (req,res)=>{
  const {rows}=await query('SELECT * FROM vitamin_paketler WHERE aktif=true ORDER BY fiyat DESC');
  res.json(rows);
});
// Etappe 1 Zahlung: schrieb einen Boost OHNE Zahlung gut → abgeschaltet
router.post('/satin-al', (req,res)=>res.status(410).json({hata:'Bu özellik şu an kullanılmıyor.'}));
// Alter Handler (Boost ohne Zahlung über one_cikarildi) entfernt – Sitzung 21: Süper İlan über /api/super
module.exports=router;
