// Firmenkonto (Burak 23.12.2026): Wechsel im selben Konto, ohne Rückweg; Geschenk einmal je Steuernummer.
//   GET  /api/firma/durum    Stand für Hinweisfenster und Hesabım (Grenzen, Verbrauch, Geschenk)
//   POST /api/firma/gecis    { onay:true, isletme_turu, firma_adi, vkn, … } → hesap_tipi 'kurumsal'
//   POST /api/firma/itiraz   { metin } → Prüfung durch einen Menschen
const router = require('express').Router();
const { pool, query, auditLog } = require('../db/pool');
const { authMiddleware } = require('../middleware/auth');
const kurumsal = require('../lib/kurumsal');
const olay = require('../lib/olay');
const ticari = require('../lib/ticari');
const HEDIYE_KOD = 'kurumsal_super_5';   // „Kurumsal Başlangıç“

/** Geschenkpaket aus der Preisliste (nur solange im Admin aktiv) oder null */
async function hediyePaketi(db, acik) {
  if (!acik) return null;
  const { rows: [f] } = await db.query(`SELECT id, ad, gun, birim, birim_gun, ilan_siniri, brutto_fiyat AS fiyat FROM super_fiyatlar WHERE kod=$1 AND aktif`, [HEDIYE_KOD]);
  return f || null;
}
const vergiHmac = (v) => require('../services/tcDogrulama').hmac('vergi:' + v);

router.get('/durum', authMiddleware, async (req, res) => {
  try {
    const a = await require('../lib/siteAyar').ilanSinirAyar(query);
    const f = await hediyePaketi({ query }, a.hediyeAcik);
    const { rows: [z] } = await query(`SELECT (SELECT count(*)::int FROM ilanlar WHERE user_id=$1 AND ilan_durum IN ('aktif','kimlik_bekliyor','moderasyonda')) AS aktif,
        (SELECT count(*)::int FROM ilan_verme_kaydi WHERE user_id=$1 AND olusturma > now() - interval '12 months') AS yil`, [req.user.id]);
    const t = await ticari.oku(req.user.id);
    const ak = req.user.hesap_tipi === 'kurumsal' ? (await require('../lib/firmaPaket').sinir(query, req.user.id, a)).aktion : null;
    res.json({ kurumsal: req.user.hesap_tipi === 'kurumsal', aktion: ak ? { ilan: ak.ilan, bitis: ak.bitis } : null, aktif: z.aktif, aktif_sinir: a.aktifBireysel, yil: z.yil, yil_sinir: a.yilBireysel, adet_sinir: a.stokBireysel,
      ticari: t && !(t.durum === 'serbest' && !t.serbest_mi) ? t.durum : null, itiraz_at: t?.itiraz_at || null,
      hediye: f ? { ad: f.ad, birim: f.birim, birim_gun: f.birim_gun, gun: f.gun, fiyat: Number(f.fiyat) } : null });
  } catch (e) { console.error('[firma/durum]', e.message); res.status(500).json({ hata: 'Yüklenemedi' }); }
});

router.post('/gecis', authMiddleware, async (req, res) => {
  const c = await pool.connect();
  let hediye = null;
  try {
    const b = req.body || {};
    if (req.user.hesap_tipi === 'kurumsal') return res.status(409).json({ hata: 'Hesabın zaten kurumsal.' });
    if (b.onay !== true) return res.status(400).json({ hata: 'Devam etmek için bireysel hesaba geri dönülemeyeceğini onayla.', alan: 'onay' });
    const eingabe = {};
    for (const k of kurumsal.ALANLAR) if (b[k] !== undefined) eingabe[k] = b[k];
    const r = kurumsal.dogrula(eingabe);
    if (r.hata) return res.status(400).json({ hata: r.hata, alan: r.alan });
    const eksik = kurumsal.pflicht(r.werte.isletme_turu).find((k) => !r.werte[k]);
    if (eksik) return res.status(400).json({ hata: `${kurumsal.ETIKET[eksik]} zorunludur.`, alan: eksik });
    const a = await require('../lib/siteAyar').ilanSinirAyar(query);

    await c.query('BEGIN');
    const { rows: [u] } = await c.query('SELECT hesap_tipi, COALESCE(test_verisi,false) AS test FROM users WHERE id=$1 FOR UPDATE', [req.user.id]);
    if (!u || u.hesap_tipi === 'kurumsal') { await c.query('ROLLBACK'); return res.status(409).json({ hata: 'Hesabın zaten kurumsal.' }); }
    const erg = await kurumsal.kaydet(c, req.user.id, r.werte, { ip: olay.istemciIp(req), hesapTipi: 'kurumsal' });
    await c.query('UPDATE users SET kurumsal_gecis_at=now(), ilan_durak_bitis=NULL WHERE id=$1', [req.user.id]);
    await c.query('DELETE FROM ticari_inceleme WHERE user_id=$1', [req.user.id]);
    await c.query(`UPDATE risk_bayraklari SET cozuldu=true WHERE kullanici_id=$1 AND tip='ticari' AND NOT cozuldu`, [req.user.id]);
    const f = await hediyePaketi(c, a.hediyeAcik);
    if (f) {
      const { rows: [frei] } = await c.query('INSERT INTO kurumsal_hediye(vergi_hmac, user_id) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING vergi_hmac', [vergiHmac(r.werte.vkn), req.user.id]);
      if (frei) {
        const { rows: [k] } = await c.query(`INSERT INTO super_kontingent(user_id, super_fiyat_id, birim_toplam, birim_kalan, birim_gun, bitis, test_verisi, kaynak, ilan_siniri)
            VALUES($1,$2,$3,$3,$4, now()+make_interval(days => $5), $6, 'hediye', $7) RETURNING id, birim_toplam, birim_gun, bitis`, [req.user.id, f.id, f.birim, f.birim_gun, f.gun, u.test, f.ilan_siniri]);
        await c.query('UPDATE kurumsal_hediye SET kontingent_id=$2 WHERE vergi_hmac=$1', [frei.vergi_hmac, k.id]);
        hediye = { birim: k.birim_toplam, birim_gun: k.birim_gun, bitis: k.bitis };
      }
    }
    await c.query('COMMIT');
    await auditLog('hesap.kurumsal_gecis', 'api', { userId: req.user.id, hedefTip: 'user', hedefId: req.user.id, detay: { isletme_turu: r.werte.isletme_turu, hediye: !!hediye } }).catch(() => {});
    olay.kaydet(req, { userId: req.user.id, olay: 'kurumsal_gecis', detay: { hediye: !!hediye } });
    require('../lib/meiliSync').syncNutzer(req.user.id).catch(() => {});
    res.json({ ok: true, hediye, kayitli_satici: erg.kayitli_satici });
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    console.error('[firma/gecis]', e.message); res.status(500).json({ hata: 'Kurumsal hesaba geçilemedi. Lütfen tekrar deneyin.' });
  } finally { c.release(); }
});

router.post('/itiraz', authMiddleware, async (req, res) => {
  try {
    if (req.user.hesap_tipi === 'kurumsal') return res.status(409).json({ hata: 'Hesabın zaten kurumsal.' });
    const metin = String(req.body?.metin || '').replace(/[\u0000-\u0008\u000b-\u001f]/g, '').trim().slice(0, 1000);
    if (metin.length < 10) return res.status(400).json({ hata: 'Lütfen kısaca açıkla (en az 10 karakter).', alan: 'metin' });
    const t = await ticari.oku(req.user.id);
    if (t?.itiraz_at && !t.karar_at) return res.status(409).json({ hata: 'İnceleme talebin zaten bize ulaştı.' });
    if (t?.itiraz_at && Date.now() - new Date(t.itiraz_at).getTime() < 24 * 3600 * 1000) return res.status(429).json({ hata: 'Günde bir inceleme isteyebilirsin. Lütfen yarın tekrar dene.' });
    await ticari.itiraz(req.user.id, metin);
    olay.kaydet(req, { userId: req.user.id, olay: 'ticari_itiraz' });
    res.json({ ok: true });
  } catch (e) { console.error('[firma/itiraz]', e.message); res.status(500).json({ hata: 'İşlem yapılamadı.' }); }
});

module.exports = router;
