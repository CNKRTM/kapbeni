const router = require('express').Router();
const { query, auditLog } = require('../db/pool');
const { authMiddleware } = require('../middleware/auth');
const ai = require('../services/ai.service');
const bildirim = require('../lib/bildirim');
const dl = require('../lib/dolandiricilik');

// Konuşma başlat / getir
router.post('/konusma', authMiddleware, async (req, res) => {
  try {
    const { ilan_uuid } = req.body;
    const { rows: ilan } = await query('SELECT * FROM ilanlar WHERE uuid=$1', [ilan_uuid]);
    if (!ilan[0]) return res.status(404).json({ hata: 'İlan bulunamadı' });
    if (ilan[0].user_id === req.user.id) return res.status(400).json({ hata: 'Kendi ilanınıza mesaj atamazsınız' });
    // G3: Blockade in einer der beiden Richtungen
    if (await dl.engelliMi({ query }, req.user.id, ilan[0].user_id)) return res.status(403).json({ hata: dl.ENGEL_HATA, engelli: true });
    let { rows } = await query(
      'SELECT * FROM konusmalar WHERE ilan_id=$1 AND alici_id=$2', [ilan[0].id, req.user.id]
    );
    if (!rows[0]) {
      // G3: neue Konten höchstens 10 neue Konversationen je Stunde
      const lim = await dl.limit({ query }, req.user.id, 'konusma');
      if (lim) return res.status(429).json({ hata: lim.hata, limit: lim.limit });
      const ins = await query(
        'INSERT INTO konusmalar(ilan_id,alici_id,satici_id) VALUES($1,$2,$3) RETURNING *',
        [ilan[0].id, req.user.id, ilan[0].user_id]
      );
      rows = ins.rows;
    }
    res.json(rows[0]);
  } catch(e) { console.error('[mesajlar/konusma]', e.message); res.status(500).json({ hata: 'Konuşma başlatılamadı.' }); }
});

// Konuşmalarımı listele
router.get('/konusmalar', authMiddleware, async (req, res) => {
  try {
    const { rows } = await query(
      `SELECT k.*, i.baslik, i.uuid as ilan_uuid, i.fiyat as ilan_fiyat, i.ilan_durum,
              (SELECT url FROM ilan_fotograflar WHERE ilan_id=i.id AND ana_foto=true LIMIT 1) as ilan_foto,
              -- E2E 1: bei Kurumsal-Konten den Firmennamen zeigen (vorher stand der Yetkili-Vorname im Chat)
              COALESCE(CASE WHEN ua.hesap_tipi='kurumsal' THEN NULLIF(ua.firma_adi,'') END, ua.ad) as alici_ad,
              COALESCE(CASE WHEN us.hesap_tipi='kurumsal' THEN NULLIF(us.firma_adi,'') END, us.ad) as satici_ad,
              (CASE WHEN k.alici_id=$1 THEN us.uuid ELSE ua.uuid END) as karsi_uuid,
              (CASE WHEN k.alici_id=$1 THEN us.created_at ELSE ua.created_at END) as karsi_kayit,
              EXISTS (SELECT 1 FROM kullanici_engeller e WHERE e.engelleyen=$1 AND e.engellenen=(CASE WHEN k.alici_id=$1 THEN k.satici_id ELSE k.alici_id END)) as engelledim,
              EXISTS (SELECT 1 FROM kullanici_engeller e WHERE e.engellenen=$1 AND e.engelleyen=(CASE WHEN k.alici_id=$1 THEN k.satici_id ELSE k.alici_id END)) as engellendim,
              (SELECT metin FROM mesajlar WHERE konusma_id=k.id ORDER BY id DESC LIMIT 1) as son_mesaj,
              (SELECT created_at FROM mesajlar WHERE konusma_id=k.id ORDER BY id DESC LIMIT 1) as son_mesaj_zaman,
              (SELECT count(*)::int FROM mesajlar WHERE konusma_id=k.id AND gonderen_id<>$1 AND okundu=false) as okunmamis
       FROM konusmalar k
       JOIN ilanlar i ON i.id=k.ilan_id
       JOIN users ua ON ua.id=k.alici_id
       JOIN users us ON us.id=k.satici_id
       WHERE k.alici_id=$1 OR k.satici_id=$1
       ORDER BY son_mesaj_zaman DESC`, [req.user.id]
    );
    res.json(rows);
  } catch(e) { console.error('[mesajlar]', e.message); res.status(500).json({ hata: 'Mesajlar yüklenemedi.' }); }
});

// Mesajları getir
router.get('/konusma/:id', authMiddleware, async (req, res) => {
  try {
    if (!/^\d+$/.test(String(req.params.id))) return res.status(404).json({ hata: 'Konuşma bulunamadı' });
    const { rows: k } = await query('SELECT * FROM konusmalar WHERE id=$1', [req.params.id]);
    if (!k[0] || (k[0].alici_id !== req.user.id && k[0].satici_id !== req.user.id))
      return res.status(403).json({ hata: 'Yetkisiz' });
    await query('UPDATE mesajlar SET okundu=true WHERE konusma_id=$1 AND gonderen_id!=$2', [req.params.id, req.user.id]);
    await bildirim.okunduYap(req.user.id, 'konusma', Number(req.params.id));
    const { rows } = await query('SELECT * FROM mesajlar WHERE konusma_id=$1 ORDER BY id', [req.params.id]);
    res.json(rows);
  } catch(e) { console.error('[mesajlar]', e.message); res.status(500).json({ hata: 'Mesajlar yüklenemedi.' }); }
});

// Mesaj gönder — AI dolandırıcı kontrolü
router.post('/konusma/:id/mesaj', authMiddleware, async (req, res) => {
  try {
    if (!/^\d+$/.test(String(req.params.id))) return res.status(404).json({ hata: 'Konuşma bulunamadı' });
    const metin = String(req.body?.metin || '').trim();
    if (!metin) return res.status(400).json({ hata: 'Mesaj boş olamaz.' });
    if (metin.length > 2000) return res.status(400).json({ hata: 'Mesaj en fazla 2000 karakter olabilir.' });
    const { rows: k } = await query('SELECT * FROM konusmalar WHERE id=$1', [req.params.id]);
    if (!k[0] || (k[0].alici_id !== req.user.id && k[0].satici_id !== req.user.id))
      return res.status(403).json({ hata: 'Yetkisiz' });
    const karsi = k[0].alici_id === req.user.id ? k[0].satici_id : k[0].alici_id;
    // G3: Blockade + Stundenbremse für neue Konten
    if (await dl.engelliMi({ query }, req.user.id, karsi)) return res.status(403).json({ hata: dl.ENGEL_HATA, engelli: true });
    const lim = await dl.limit({ query }, req.user.id, 'mesaj');
    if (lim) return res.status(429).json({ hata: lim.hata, limit: lim.limit });
    // G3: feste Muster zuerst (IBAN, Link, Telefon, Kapora, Kargo-Kodu …); nur ohne Treffer fragt die KI
    const desen = dl.tara(metin);
    const kontrol = desen.tehlikeli ? desen : await ai.mesajKontrol(metin);
    const { rows } = await query(
      'INSERT INTO mesajlar(konusma_id,gonderen_id,metin,tehlikeli,tehlike_turu) VALUES($1,$2,$3,$4,$5) RETURNING *',
      [req.params.id, req.user.id, metin, kontrol.tehlikeli, kontrol.tur]
    );
    require('../lib/olay').kaydet(req, { userId: req.user.id, olay: 'mesaj', hedefTip: 'mesaj', hedefId: rows[0].id,
      detay: { konusma_id: Number(req.params.id), tehlikeli: !!kontrol.tehlikeli, tur: kontrol.tur || null, isaretler: desen.isaretler.length ? desen.isaretler : undefined } });
    if (kontrol.tehlikeli) {
      await auditLog('mesaj.tehlikeli', 'api', { userId: req.user.id, hedefTip:'mesaj', hedefId: rows[0].id, detay: kontrol });
    }
    // Empfaenger benachrichtigen (je Konversation eine ungelesene Meldung, lib/bildirim.js)
    const alan = k[0].alici_id === req.user.id ? k[0].satici_id : k[0].alici_id;
    const { rows: bilgi } = await query(
      'SELECT u.ad, i.baslik FROM users u, ilanlar i WHERE u.id=$1 AND i.id=$2', [req.user.id, k[0].ilan_id]);
    const kimden = (bilgi[0] && bilgi[0].ad) || 'Bir kullanıcı';
    await bildirim.gonder({ userId: alan, tip: 'mesaj', kaynakTip: 'konusma', kaynakId: k[0].id,
      baslik: `${kimden} size mesaj gönderdi`,
      icerik: (bilgi[0] ? `${bildirim.kisalt(bilgi[0].baslik, 60)}: ` : '') + (kontrol.tehlikeli ? 'Yeni mesaj (dikkat: şüpheli içerik)' : String(metin || '')),
      link: `/#/mesajlar/${k[0].id}` });
    // Sammelliste 2, Punkt 19: Push an die App des Empfängers (nur wenn FCM live ist; wartet nicht)
    if (bilgi[0]) require('../lib/push').gonder(alan, {
      baslik: `${kimden} size mesaj gönderdi`,
      icerik: alan === k[0].satici_id
        ? `„${bildirim.kisalt(bilgi[0].baslik, 50)}“ ilanınız hakkında yeni mesajınız var. Lütfen yanıtlayın.`
        : `„${bildirim.kisalt(bilgi[0].baslik, 50)}“ ilanı hakkında yeni mesajınız var.`,
      link: `/#/mesajlar/${k[0].id}` });
    res.json({ mesaj: rows[0], uyari: kontrol.tehlikeli ? { var: true, tur: kontrol.tur } : null });
  } catch(e) { console.error('[mesajlar/mesaj]', e.message); res.status(500).json({ hata: 'Mesaj gönderilemedi.' }); }
});

// ── Sammelliste 3, Punkt 2: Kargo-Nummer teilen (nur Verkäufer der Konversation) ──
// Kap Beni verfolgt keine Sendung. Gespeichert werden nur Firma + Nummer; der Link führt auf
// die Takip-Seite der Kargo-Firma (lib/kargo.js). Kein Musterscan: die Nachricht ist strukturiert,
// der Text stammt nicht vom Nutzer.
const kargo = require('../lib/kargo');
router.get('/kargo-firmalari', (req, res) => res.json(kargo.liste()));

router.post('/konusma/:id/kargo', authMiddleware, async (req, res) => {
  try {
    if (!/^\d+$/.test(String(req.params.id))) return res.status(404).json({ hata: 'Konuşma bulunamadı' });
    const firma = kargo.bul(req.body?.firma);
    if (!firma) return res.status(400).json({ hata: 'Lütfen kargo firmasını seçin.', alan: 'firma' });
    const no = kargo.noTemizle(req.body?.takip_no);
    if (!no) return res.status(400).json({ hata: 'Takip numarası 6–40 karakter olmalı (harf, rakam, tire).', alan: 'takip_no' });
    const { rows: k } = await query('SELECT * FROM konusmalar WHERE id=$1', [req.params.id]);
    if (!k[0] || (k[0].alici_id !== req.user.id && k[0].satici_id !== req.user.id))
      return res.status(403).json({ hata: 'Yetkisiz' });
    if (k[0].satici_id !== req.user.id) return res.status(403).json({ hata: 'Kargo bilgisini yalnızca satıcı paylaşabilir.' });
    if (await dl.engelliMi({ query }, req.user.id, k[0].alici_id)) return res.status(403).json({ hata: dl.ENGEL_HATA, engelli: true });
    const lim = await dl.limit({ query }, req.user.id, 'mesaj');
    if (lim) return res.status(429).json({ hata: lim.hata, limit: lim.limit });
    const { rows: bilgi } = await query(
      `SELECT COALESCE(CASE WHEN u.hesap_tipi='kurumsal' THEN NULLIF(u.firma_adi,'') END, u.ad) AS ad, i.baslik
         FROM users u, ilanlar i WHERE u.id=$1 AND i.id=$2`, [req.user.id, k[0].ilan_id]);
    const satici = (bilgi[0] && bilgi[0].ad) || 'Satıcı';
    const metin = kargo.metin(satici, firma, no);
    const ek = { firma: firma.kod, takip_no: no };
    const { rows } = await query(
      `INSERT INTO mesajlar(konusma_id,gonderen_id,metin,tip,ek) VALUES($1,$2,$3,'kargo',$4) RETURNING *`,
      [req.params.id, req.user.id, metin, JSON.stringify(ek)]);
    require('../lib/olay').kaydet(req, { userId: req.user.id, olay: 'kargo_paylas', hedefTip: 'mesaj', hedefId: rows[0].id,
      detay: { konusma_id: Number(req.params.id), firma: firma.kod } });
    const baslik = `${satici}, kargonuzu ${firma.ad} ile gönderdi`;
    await bildirim.gonder({ userId: k[0].alici_id, tip: 'mesaj', kaynakTip: 'konusma', kaynakId: k[0].id,
      baslik, icerik: `Takip numarası: ${no}. Gönderi takibini ${firma.ad} yapar; Kap Beni gönderi takibi yapmaz.`,
      link: `/#/mesajlar/${k[0].id}` });
    require('../lib/push').gonder(k[0].alici_id, { baslik, icerik: `Takip numarası: ${no}`, link: `/#/mesajlar/${k[0].id}` });
    res.json({ mesaj: rows[0] });
  } catch (e) { console.error('[mesajlar/kargo]', e.message); res.status(500).json({ hata: 'Kargo bilgisi gönderilemedi.' }); }
});

module.exports = router;
