const router = require('express').Router();
const { query } = require('../db/pool');
const FOTO = `(SELECT url FROM ilan_fotograflar WHERE ilan_id=i.id AND ana_foto=true LIMIT 1) as ana_foto`;
// Sitzung 21: Hervorhebung nur noch über Süper (boost_type + boost_bitis), Feld `super` je İlan
const { superSql } = require('../lib/superIlan');
const BASE = `SELECT i.uuid,i.baslik,i.fiyat,i.sehir,i.ilce,i.durum,${superSql('i')} AS super,${FOTO} FROM ilanlar i WHERE ${require('../lib/oeffentlich').oeffentlichSql('i')}${require('../lib/oeffentlich').listeSql('i')}`;
router.get('/', async (req,res)=>{
  try{
    // P2: „Cüzdanım Güvende“ u. ä. nie ausliefern (Kap Beni bietet keine Güvence), auch falls wieder aktiviert
    const trend=(await query("SELECT * FROM trend_kategoriler WHERE aktif=true AND link NOT ILIKE '%cuzdan_guvende%' AND baslik NOT ILIKE '%güvence%' AND baslik NOT ILIKE '%güvende%' ORDER BY sira")).rows;
    const one_cikan=(await query(`${BASE} AND ${superSql('i')} ORDER BY RANDOM() LIMIT 10`)).rows;
    const son=(await query(`${BASE} ORDER BY i.created_at DESC LIMIT 24`)).rows;
    const kargo=(await query(`${BASE} AND i.ucretsiz_kargo=true ORDER BY i.created_at DESC LIMIT 10`)).rows;
    res.json({ trend_kategoriler:trend, one_cikan_ilanlar:one_cikan, son_ilanlar:son, ucretsiz_kargo:kargo });
  }catch(e){ res.status(500).json({hata:e.message}); }
});
module.exports=router;
