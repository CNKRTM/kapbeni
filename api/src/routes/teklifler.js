// ════════════════════════════════════════════════════════════════════════════
//  /api/teklifler — Angebote Käufer → Verkäufer
//  Paket B (Sammelliste 4, Punkt 6, 07.12.2026):
//  - Bildirim + Push (Kanal 'teklifler') bei jedem Ereignis: neu, angenommen, abgelehnt,
//    Gegenangebot, Gegenangebot angenommen/abgelehnt (lib/bildirim.js, PUSH_OTOMATIK).
//  - Nach Ablehnung neues Angebot möglich: höchstens 3 Angebote je İlan und Tag,
//    das neue muss höher sein als jedes abgelehnte; solange eines offen ist, kein zweites.
//  - Karşı teklif: Verkäufer nennt einen Gegenpreis (status 'karsi'), Käufer nimmt an
//    (→ 'kabul' zum Gegenpreis) oder lehnt ab (→ 'reddedildi').
//  - Liste liefert die Gegenseite (uuid, Name, Blockade) und die Konversation für „Kabul edildi“.
// ════════════════════════════════════════════════════════════════════════════
const router = require('express').Router();
const { query, auditLog } = require('../db/pool');
const { authMiddleware } = require('../middleware/auth');
const bildirim = require('../lib/bildirim');
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const GUNLUK_LIMIT = 3;

router.get('/', authMiddleware, async (req, res) => {
  try {
    const { rol = 'alici', status = 'tumu' } = req.query;
    const satici = rol === 'satici';
    const col = satici ? 'satici_id' : 'alici_id';
    let cond = `t.${col}=$1`; const p = [req.user.id];
    const map = { kabul: 'kabul', bekliyor: 'bekliyor', 'suresi-doldu': 'suresi-doldu', reddedildi: 'reddedildi', karsi: 'karsi' };
    if (map[status]) { cond += ` AND t.status=$${p.length + 1}`; p.push(map[status]); }
    // Optionaler Filter auf ein einzelnes Inserat — die Detailseite zeigt damit
    // den Verlauf der eigenen Gebote, ohne alle Angebote laden zu muessen.
    if (req.query.ilan_uuid) {
      if (!UUID_RE.test(String(req.query.ilan_uuid))) return res.json([]);
      cond += ` AND i.uuid=$${p.length + 1}`; p.push(req.query.ilan_uuid);
    }
    const { rows } = await query(`SELECT t.*, i.baslik, i.uuid as ilan_uuid, i.ilan_durum, i.fiyat AS ilan_fiyat,
       (SELECT url FROM ilan_fotograflar WHERE ilan_id=i.id ORDER BY ana_foto DESC, sira, id LIMIT 1) as foto,
       ku.uuid AS karsi_uuid, kb_gorunen_ad(ku) AS karsi_ad,
       EXISTS (SELECT 1 FROM kullanici_engeller e WHERE e.engelleyen=$1 AND e.engellenen=ku.id) AS engelledim,
       (SELECT k.id FROM konusmalar k WHERE k.ilan_id=t.ilan_id AND k.alici_id=t.alici_id LIMIT 1) AS konusma_id,
       (i.alici_id IS NOT NULL AND i.alici_id=t.alici_id) AS satildi_bu_aliciya
       FROM teklifler t JOIN ilanlar i ON i.id=t.ilan_id
       JOIN users ku ON ku.id = ${satici ? 't.alici_id' : 't.satici_id'}
       WHERE ${cond} ORDER BY t.id DESC`, p);
    res.json(rows);
  } catch (e) { console.error('[teklifler] GET', e.message); res.status(500).json({ hata: 'Teklifler yüklenemedi.' }); }
});

router.post('/', authMiddleware, async (req, res) => {
  try {
    const { ilan_uuid, teklif_fiyat, mesaj } = req.body || {};
    // Ungueltige Kennung -> 404 statt 500 mit rohem Postgres-Text
    if (!UUID_RE.test(String(ilan_uuid || ''))) return res.status(404).json({ hata: 'İlan bulunamadı' });
    const { rows: il } = await query('SELECT id,user_id,baslik,ilan_durum,pazarlik,teklife_acik,ornek_vitrin FROM ilanlar WHERE uuid=$1', [ilan_uuid]);
    if (!il[0]) return res.status(404).json({ hata: 'İlan bulunamadı' });
    if (il[0].user_id === req.user.id) return res.status(400).json({ hata: 'Kendi ilanınıza teklif veremezsiniz' });
    // Fix 29: Örnek-İlan (403 ornek_ilan) und verkauftes İlan (403 ilan_satildi) nehmen keine Teklifs an
    if (require('../lib/ornekVitrin').sperreYanit(res, il[0])) return;
    // G3: Blockade + Stundenbremse für neue Konten
    const dl = require('../lib/dolandiricilik');
    if (await dl.engelliMi({ query }, req.user.id, il[0].user_id)) return res.status(403).json({ hata: dl.ENGEL_HATA, engelli: true });
    const lim = await dl.limit({ query }, req.user.id, 'teklif');
    if (lim) return res.status(429).json({ hata: lim.hata, limit: lim.limit });
    // Moderasyon (07.12.2026): Notiz zum Teklif mit Küfür → nicht senden (422, kod 'kufur')
    if (mesaj && await require('../lib/moderasyon').mesajEngelle(req, res, { query, metin: String(mesaj), kaynak: 'teklif', ilanUuid: ilan_uuid, ilanId: il[0].id, karsiId: il[0].user_id })) return;
    // Stufe A (Punkt 8): Teklif nur bei „Pazarlık payı var“.
    if (!il[0].pazarlik || il[0].teklife_acik === false)
      return res.status(400).json({ hata: 'Bu ilan sabit fiyatlı, teklif verilemez. Sorularınızı ilan sahibine Mesajlar üzerinden iletebilirsiniz.', sabit_fiyat: true });
    if (il[0].ilan_durum !== 'aktif') return res.status(400).json({ hata: 'Bu ilan şu anda teklife açık değil.' });
    const tf = Number(teklif_fiyat);
    if (!Number.isFinite(tf) || tf <= 0 || tf > 99999999.99) return res.status(400).json({ hata: 'Lütfen geçerli bir teklif tutarı girin.' });
    // Paket B: offenes Angebot, Tageslimit, höher als abgelehnte
    const { rows: vor } = await query(`SELECT
        COUNT(*) FILTER (WHERE status IN ('bekliyor','karsi'))::int AS acik,
        COUNT(*) FILTER (WHERE created_at > NOW() - INTERVAL '24 hours')::int AS gunluk,
        MAX(teklif_fiyat) FILTER (WHERE status='reddedildi') AS en_yuksek_red
      FROM teklifler WHERE ilan_id=$1 AND alici_id=$2`, [il[0].id, req.user.id]);
    const v = vor[0] || {};
    if (v.acik > 0) return res.status(409).json({ hata: 'Bu ilan için cevap bekleyen bir teklifin var. Satıcının cevabını bekle.', acik_teklif: true });
    if (v.gunluk >= GUNLUK_LIMIT) return res.status(429).json({ hata: `Bir ilana günde en fazla ${GUNLUK_LIMIT} teklif verebilirsin. Yarın tekrar deneyebilirsin.`, gunluk_limit: true });
    if (v.en_yuksek_red != null && tf <= Number(v.en_yuksek_red))
      return res.status(400).json({ hata: `Yeni teklifin, reddedilen teklifinden (${bildirim.fiyatTL(v.en_yuksek_red)}) yüksek olmalı.`, min_fiyat: Number(v.en_yuksek_red) });
    const { rows } = await query(`INSERT INTO teklifler(ilan_id,alici_id,satici_id,teklif_fiyat,mesaj)
      VALUES($1,$2,$3,$4,$5) RETURNING *`, [il[0].id, req.user.id, il[0].user_id, tf, mesaj ? String(mesaj).slice(0, 500) : null]);
    await auditLog('teklif.olustur', 'api', { userId: req.user.id, detay: { ilan: ilan_uuid, fiyat: teklif_fiyat } });
    require('../lib/olay').kaydet(req, { userId: req.user.id, olay: 'teklif', hedefTip: 'teklif', hedefId: rows[0].id, detay: { ilan: ilan_uuid, fiyat: teklif_fiyat } });
    const { rows: ben } = await query('SELECT kb_gorunen_ad(u) AS ad FROM users u WHERE u.id=$1', [req.user.id]);
    await bildirim.gonder({ userId: il[0].user_id, tip: 'teklif_yeni', kaynakTip: 'teklif', kaynakId: rows[0].id,
      baslik: `Yeni teklif: ${bildirim.fiyatTL(tf)}`,
      icerik: `${(ben[0] && ben[0].ad) || 'Bir kullanıcı'}, "${bildirim.kisalt(il[0].baslik, 60)}" ilanınıza teklif verdi.`,
      link: '/#/panel/gelen-teklifler',
      // Paket D1: Push in der Gerätesprache (lib/pushMetin.js), sonst Türkisch
      push: { metin: { anahtar: 'teklif_yeni', p: { fiyat: bildirim.fiyatTL(tf), ad: (ben[0] && ben[0].ad) || 'Bir kullanıcı', ilan: bildirim.kisalt(il[0].baslik, 50) } } } });
    res.status(201).json(rows[0]);
  } catch (e) { console.error('[teklifler] POST', e.message); res.status(500).json({ hata: 'Teklif gönderilemedi.' }); }
});

// Verkäufer: kabul | reddedildi | karsi (mit karsi_fiyat); Käufer: karsi_kabul | karsi_red
router.put('/:id', authMiddleware, async (req, res) => {
  try {
    if (!/^\d{1,10}$/.test(String(req.params.id))) return res.status(404).json({ hata: 'Teklif bulunamadı' });
    const { status } = req.body || {};
    if (!['kabul', 'reddedildi', 'karsi', 'karsi_kabul', 'karsi_red'].includes(status)) return res.status(400).json({ hata: 'Geçersiz durum' });
    const alici = status === 'karsi_kabul' || status === 'karsi_red';
    let rows;
    if (alici) {
      ({ rows } = await query(`UPDATE teklifler SET status=$1, guncellendi_at=NOW()
        WHERE id=$2 AND alici_id=$3 AND status='karsi' RETURNING *`, [status === 'karsi_kabul' ? 'kabul' : 'reddedildi', req.params.id, req.user.id]));
    } else if (status === 'karsi') {
      const kf = Number(req.body.karsi_fiyat);
      if (!Number.isFinite(kf) || kf <= 0 || kf > 99999999.99) return res.status(400).json({ hata: 'Lütfen geçerli bir karşı teklif tutarı girin.', alan: 'karsi_fiyat' });
      ({ rows } = await query(`UPDATE teklifler SET status='karsi', karsi_fiyat=$1, karsi_at=NOW(), guncellendi_at=NOW()
        WHERE id=$2 AND satici_id=$3 AND status='bekliyor' AND $1 > teklif_fiyat RETURNING *`, [kf, req.params.id, req.user.id]));
      if (!rows[0]) {
        const { rows: x } = await query('SELECT teklif_fiyat FROM teklifler WHERE id=$1 AND satici_id=$2 AND status=$3', [req.params.id, req.user.id, 'bekliyor']);
        if (x[0]) return res.status(400).json({ hata: `Karşı teklif, alıcının teklifinden (${bildirim.fiyatTL(x[0].teklif_fiyat)}) yüksek olmalı.`, alan: 'karsi_fiyat' });
      }
    } else {
      ({ rows } = await query(`UPDATE teklifler SET status=$1, guncellendi_at=NOW()
        WHERE id=$2 AND satici_id=$3 AND status='bekliyor' RETURNING *`, [status, req.params.id, req.user.id]));
    }
    if (!rows[0]) return res.status(404).json({ hata: 'Teklif bulunamadı veya artık cevaplanamaz.' });
    const t = rows[0];
    const { rows: il } = await query('SELECT baslik, uuid FROM ilanlar WHERE id=$1', [t.ilan_id]);
    const ad = il[0] ? bildirim.kisalt(il[0].baslik, 60) : 'ilan';
    await auditLog('teklif.' + status, 'api', { userId: req.user.id, hedefTip: 'teklif', hedefId: t.id });
    if (alici) {
      const { rows: ben } = await query('SELECT kb_gorunen_ad(u) AS ad FROM users u WHERE u.id=$1', [req.user.id]);
      const kim = (ben[0] && ben[0].ad) || 'Alıcı';
      await bildirim.gonder({ userId: t.satici_id, tip: status === 'karsi_kabul' ? 'teklif_kabul' : 'teklif_red', kaynakTip: 'teklif', kaynakId: t.id,
        baslik: status === 'karsi_kabul' ? `Karşı teklifin kabul edildi: ${bildirim.fiyatTL(t.karsi_fiyat)}` : 'Karşı teklifin reddedildi',
        icerik: status === 'karsi_kabul'
          ? `${kim}, "${ad}" için ${bildirim.fiyatTL(t.karsi_fiyat)} karşı teklifini kabul etti. Teslimatı mesajlaşarak ayarlayın.`
          : `${kim}, "${ad}" için ${bildirim.fiyatTL(t.karsi_fiyat)} karşı teklifini kabul etmedi. Yeni bir teklif gelebilir.`,
        link: '/#/panel/gelen-teklifler' });
    } else if (status === 'karsi') {
      await bildirim.gonder({ userId: t.alici_id, tip: 'teklif_karsi', kaynakTip: 'teklif', kaynakId: t.id,
        baslik: `Karşı teklif: ${bildirim.fiyatTL(t.karsi_fiyat)}`,
        icerik: `Satıcı "${ad}" için ${bildirim.fiyatTL(t.teklif_fiyat)} teklifine ${bildirim.fiyatTL(t.karsi_fiyat)} karşı teklif verdi. Kabul edebilir veya yeni teklif verebilirsin.`,
        link: '/#/panel/tekliflerim' });
    } else {
      await bildirim.gonder({ userId: t.alici_id, tip: status === 'kabul' ? 'teklif_kabul' : 'teklif_red', kaynakTip: 'teklif', kaynakId: t.id,
        baslik: status === 'kabul' ? `Teklifiniz kabul edildi: ${bildirim.fiyatTL(t.teklif_fiyat)}` : 'Teklifiniz reddedildi',
        icerik: status === 'kabul'
          ? `"${ad}" için teklifiniz kabul edildi. Teslimatı satıcıyla mesajlaşarak ayarlayın.`
          : `"${ad}" için ${bildirim.fiyatTL(t.teklif_fiyat)} teklifiniz reddedildi. Daha yüksek yeni bir teklif verebilirsiniz.`,
        link: '/#/panel/tekliflerim' });
    }
    res.json(t);
  } catch (e) { console.error('[teklifler] PUT', e.message); res.status(500).json({ hata: 'Teklif güncellenemedi.' }); }
});

// „Kabul edildi“ → Konversation zwischen den beiden zu diesem İlan holen oder anlegen (beide Rollen)
router.post('/:id/konusma', authMiddleware, async (req, res) => {
  try {
    if (!/^\d{1,10}$/.test(String(req.params.id))) return res.status(404).json({ hata: 'Teklif bulunamadı' });
    const { rows: t } = await query('SELECT ilan_id, alici_id, satici_id FROM teklifler WHERE id=$1 AND (alici_id=$2 OR satici_id=$2)', [req.params.id, req.user.id]);
    if (!t[0] || !t[0].ilan_id) return res.status(404).json({ hata: 'Teklif bulunamadı' });
    const dl = require('../lib/dolandiricilik');
    const karsi = t[0].alici_id === req.user.id ? t[0].satici_id : t[0].alici_id;
    if (await dl.engelliMi({ query }, req.user.id, karsi)) return res.status(403).json({ hata: dl.ENGEL_HATA, engelli: true });
    const { rows } = await query(`INSERT INTO konusmalar(ilan_id, alici_id, satici_id)
      SELECT $1,$2,$3 WHERE NOT EXISTS (SELECT 1 FROM konusmalar WHERE ilan_id=$1 AND alici_id=$2) RETURNING id`, [t[0].ilan_id, t[0].alici_id, t[0].satici_id]);
    const id = rows[0] ? rows[0].id : (await query('SELECT id FROM konusmalar WHERE ilan_id=$1 AND alici_id=$2 LIMIT 1', [t[0].ilan_id, t[0].alici_id])).rows[0].id;
    res.json({ konusma_id: id });
  } catch (e) { console.error('[teklifler] konusma', e.message); res.status(500).json({ hata: 'Konuşma açılamadı.' }); }
});

module.exports = router;
