const express = require('express')
const router = express.Router()
const pool = require('../db/pool')

// GET /api/satici/:id/profil — öffentliches Verkäuferprofil (id = uuid oder numerische id)
router.get('/:id/profil', async (req, res) => {
  try {
    const { id } = req.params
    let r = await pool.query('SELECT * FROM users WHERE uuid::text = $1', [id]).catch(() => ({ rows: [] }))
    if (!r.rows[0] && /^\d+$/.test(id)) {
      r = await pool.query('SELECT * FROM users WHERE id = $1', [Number(id)]).catch(() => ({ rows: [] }))
    }
    const u = r.rows[0]
    if (!u) return res.status(404).json({ message: 'Bulunamadı' })

    const ilanRes = await pool.query(
      `SELECT COUNT(*)::int AS c FROM ilanlar WHERE user_id = $1 AND ${require('../lib/oeffentlich').oeffentlichSql('ilanlar')}`, [u.id]
    ).catch(() => ({ rows: [{ c: 0 }] }))
    // G1: Bewertungen nur 'yayinda', Schnitt je Rolle aus users.*_puan_* (lib/degerlendirme.js)
    const dgLib = require('../lib/degerlendirme')
    const sonDeg = await pool.query(
      `SELECT d.id, d.puan, d.yorum, d.rol, d.created_at, d.cevap, d.cevap_at, d.ad_gosterim, d.teslim_sekli,
              uy.ad, uy.soyad, uy.takma_ad, uy.takma_ad_aktif, uy.hesap_tipi, uy.firma_adi, uy.ad_goster, uy.silindi_at
       FROM degerlendirmeler d JOIN users uy ON uy.id = d.degerlendiren
       WHERE d.degerlendirilen = $1 AND d.durum='yayinda' ORDER BY d.created_at DESC LIMIT 20`, [u.id]
    ).catch(() => ({ rows: [] }))
    const puanOzet = dgLib.ozet(u)

    // Paket A (P3): zentrale Namensregel (Firma › Takma ad › voller Name nur mit Zustimmung › maskiert)
    const ad = require('../lib/gorunenAd').gorunenAd(u)

    res.json({
      id: u.uuid || u.id,
      ad,
      avatar_url: u.avatar_url,
      hesap_tipi: u.hesap_tipi,
      firma_adi: u.firma_adi,
      sehir: u.sehir,
      hakkinda: u.hakkinda,
      // Kundennummer und Registrierung fuer das Abzeichen "… 'dan beri üye" (Auftragssammlung L)
      musteri_no: u.musteri_no || null,
      kayit_tarihi: u.created_at,
      kyc_onaylandi: u.kyc_durumu === 'onaylandi',
      // D1: dieselbe Regel wie satici_tc_dogrulandi in ilanlar.js — nur Status 'dogrulandi'.
      tc_dogrulandi: u.tc_dogrulama_durumu === 'dogrulandi',
      tc_durumu: u.tc_dogrulama_durumu === 'dogrulandi' ? 'dogrulandi' : 'yok',   // Paket A (P14)
      gsm_onaylandi: !!u.phone_verified,
      // G2: Abzeichen „Kayıtlı satıcı“ (vollständige Pflichtangaben) + öffentliche Künye (nur Kurumsal)
      kayitli_satici: u.hesap_tipi === 'kurumsal' && !!u.kayitli_satici,
      kunye: require('../lib/kurumsal').kunye(u),
      // G3: „Yeni üye“ in den ersten 30 Tagen
      yeni_uye: !!u.created_at && (Date.now() - new Date(u.created_at).getTime()) < 30 * 86400000,
      ilan_sayisi: Number(ilanRes.rows[0]?.c) || 0,
      // Altfelder = Bewertungen als Verkäufer (Karten/Profil), dazu getrennt je Rolle
      degerlendirme_ortalama: puanOzet.satici.ort,
      degerlendirme_sayisi: puanOzet.satici.say,
      puan: puanOzet,
      son_degerlendirmeler: sonDeg.rows.map((d) => ({ id: d.id, puan: d.puan, yorum: d.yorum, rol: d.rol, created_at: d.created_at,
        cevap: d.cevap, cevap_at: d.cevap_at, teslim_sekli: d.teslim_sekli, yorum_sahibi_ad: dgLib.degerlendirenAd(d, d.ad_gosterim) })), // Paket B: Namenswahl
    })
  } catch (err) {
    console.error('[satici/profil]', err.message)
    res.status(500).json({ message: 'Hata' })
  }
})

// GET /api/satici/:id/ilanlar — aktive Ilanlar des Verkäufers (inkl. Foto + Kategorie)
router.get('/:id/ilanlar', async (req, res) => {
  try {
    const { id } = req.params
    let u = await pool.query('SELECT id FROM users WHERE uuid::text = $1', [id]).catch(() => ({ rows: [] }))
    if (!u.rows[0] && /^\d+$/.test(id)) {
      u = await pool.query('SELECT id FROM users WHERE id = $1', [Number(id)]).catch(() => ({ rows: [] }))
    }
    if (!u.rows[0]) return res.json({ ilanlar: [] })
    const r = await pool.query(
      // E-Fix #5: test_verisi (Örnek-Abzeichen), pazarlik, Merkmale (Preiseinheit), Foto-Rückfall wie in der Liste
      `SELECT i.uuid, i.baslik, i.fiyat, i.sehir, i.ilce, i.durum, i.created_at, i.test_verisi, i.ornek_vitrin, i.ilan_durum, i.pazarlik, ${require('../lib/videoSuper').videoSql('i')} AS has_video,   -- K6: Video nur bei Süper
              ${require('../lib/superIlan').superSql('i')} AS super,
              (SELECT json_object_agg(t.alan_adi, v.deger) FROM ilan_ozellik_degerleri v
          JOIN kategori_ozellik_tanimlari t ON t.id=v.tanim_id WHERE v.ilan_id=i.id) AS ozellik_degerleri, k.ad AS kategori_ad, k.slug AS kategori_slug,
              COALESCE((SELECT url FROM ilan_fotograflar WHERE ilan_id=i.id AND ana_foto=true LIMIT 1),
                       (SELECT url FROM ilan_fotograflar WHERE ilan_id=i.id ORDER BY sira LIMIT 1)) AS ana_foto
       FROM ilanlar i LEFT JOIN kategoriler k ON k.id=i.kategori_id
       WHERE i.user_id = $1 AND ${require('../lib/oeffentlich').listeSichtbarSql('i')}${require('../lib/oeffentlich').suiteSql('i')}
       ORDER BY ${require('../lib/oeffentlich').satildiSiraSql('i')}, i.created_at DESC LIMIT 60`, [u.rows[0].id])   // Fix 29: Satıldı hinten
    res.json({ ilanlar: r.rows })
  } catch (err) {
    console.error('[satici/ilanlar]', err.message)
    res.status(500).json({ message: 'Hata' })
  }
})

module.exports = router
