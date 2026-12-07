// ════════════════════════════════════════════════════════════════════════════
//  Express-Admin: Entegrasyonlar › NetGSM — Test-SMS und letzte Versände (Stufe 1, 08.12.2026).
//  Versand über api/src/lib/sms/netgsm.js; Zugangsdaten liest die Bibliothek selbst aus
//  entegrasyon_ayarlari, hier kommen sie nie an. Rechte: Modul „ayarlar“ (yetki.js,
//  Muster /entegrasyonlar), Versand zusätzlich nur Süper Admin (wie Kaydet/Test).
// ════════════════════════════════════════════════════════════════════════════
const netgsm = require('../api/src/lib/sms/netgsm');

const TEST_METIN = 'Kap Beni test mesaji. NetGSM baglantisi calisiyor.';

module.exports = function smsKur(app, { db, adminAuth, Y, clientIp, hataYanit }) {
  // Test-SMS an eine eingegebene Nummer (verbraucht 1 SMS aus dem OTP-Paket)
  app.post('/admin/api/entegrasyonlar/netgsm/test-sms', adminAuth, async (req, res) => {
    if (req.admin?.rolKod !== 'super_admin') return res.status(403).json({ hata: 'Test SMS yalnız süper admin gönderebilir' });
    try {
      const telefon = String(req.body?.telefon || '').trim();
      if (!netgsm.trNummer(telefon)) return res.status(400).json({ ok: false, kod: 'NUMARA', aciklama: 'Yalnız Türkiye cep telefonu numarası (+90 5xx xxx xx xx) kabul edilir' });
      const r = await netgsm.gonder({ telefon, metin: TEST_METIN, amac: 'test', ip: clientIp(req), adminId: req.admin.id });
      Y.adminLog(req, { olay: 'netgsm.test_sms', modul: 'ayarlar', aksiyon: 'duzenle', hedefTip: 'entegrasyon', hedefId: 'netgsm',
        hedefOzet: r.maske, sonraki: { ok: r.ok, kod: r.kod } }).catch(() => {});
      res.status(r.ok ? 200 : (['EKSIK', 'KAPALI', 'NUMARA', 'METIN'].includes(r.kod) ? 400 : r.kod === 'LIMIT' ? 429 : 502)).json(r);
    } catch (e) { hataYanit(res, e, 'netgsm.test-sms'); }
  });

  // Letzte Versände (Nummer nur maskiert)
  app.get('/admin/api/entegrasyonlar/netgsm/gonderimler', adminAuth, async (req, res) => {
    try {
      const { rows } = await db.query(`SELECT g.id, g.amac, g.telefon_maske, g.basarili, g.kod, g.aciklama, g.job_id, g.sure_ms, g.created_at,
          a.ad_soyad AS admin_ad FROM sms_gonderimleri g LEFT JOIN admin_users a ON a.id=g.admin_id ORDER BY g.created_at DESC LIMIT 20`);
      res.json({ gonderimler: rows, limit: netgsm.LIMIT, max_karakter: netgsm.MAX_ZEICHEN });
    } catch (e) {
      if (e.code === '42P01') return res.json({ gonderimler: [], limit: netgsm.LIMIT, max_karakter: netgsm.MAX_ZEICHEN });
      hataYanit(res, e, 'netgsm.gonderimler');
    }
  });
};
