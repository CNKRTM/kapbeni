// ════════════════════════════════════════════════════════════════════════════
//  P4 (07.12.2026): alte Zusatz-Admin-Routen abgeschaltet (payments, coupons, ilan-takip,
//  geri-bildirimler). Nur users.rol='admin', kein admin_log; einziger Aufrufer war das alte
//  SPA-AdminPanel (entfernt in P3). Die Tabelle `coupons` ist nicht die Kupon-Prüfung der
//  Pakete (paket_kuponlari in abonelik.js) — die bleibt unberührt.
//  Index.js bindet die Datei weiter unter /api/admin ein; admin.js antwortet schon vorher mit 410.
// ════════════════════════════════════════════════════════════════════════════
const express = require('express');
const router = express.Router();

router.all('*', (req, res) =>
  res.status(410).json({ hata: 'Bu uç nokta kaldırıldı. Yönetim paneli kullanılıyor.' }));

module.exports = router;
