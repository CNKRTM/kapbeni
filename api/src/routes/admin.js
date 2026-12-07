// ════════════════════════════════════════════════════════════════════════════
//  P4 (07.12.2026): alte SPA-Admin-Routen /api/admin/* abgeschaltet.
//  Sie prüften nur users.rol='admin' (ohne admin_roller) und schrieben kein admin_log.
//  Einziger Aufrufer war das alte SPA-AdminPanel (FE/pages/AdminPanel.tsx, entfernt in P3).
//  Verwaltung läuft über den Admin (admin/server.js, :3002, /kapbeniadmin/admin) mit
//  Rollen (admin/yetki.js) und admin_log.
//  Früher hier: istatistik, ilanlar (Liste, Löschen, Status), kullanicilar, sikayetler, kyc.
//  Die Süper-Sammelkasse und die Kupon-Prüfung (abonelik.js, super.js, paket_kuponlari)
//  hängen nicht an diesen Routen.
// ════════════════════════════════════════════════════════════════════════════
const express = require('express')
const router = express.Router()

router.all('*', (req, res) =>
  res.status(410).json({ hata: 'Bu uç nokta kaldırıldı. Yönetim paneli kullanılıyor.' }))

module.exports = router
