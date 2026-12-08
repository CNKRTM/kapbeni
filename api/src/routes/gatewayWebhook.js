// ════════════════════════════════════════════════════════════════════════════
//  POST /api/odeme/gateway-webhook — Ereignisse vom CNKRT-Gateway (Paket 26-G, 08.12.2026).
//  Eingehängt in src/index.js VOR express.json(): die Signatur läuft über den Rohkörper.
//  Prüfung (lib/gateway.webhookPruefen): Signatur mit dem Webhook-Secret, ±300 s, Nonce einmalig.
//  Verarbeitung idempotent über olay_id (lib/gateway.olayIsle). 2xx = zugestellt, 5xx = Gateway wiederholt.
//  Antworten ohne Interna; nichts aus dem Körper wird zurückgegeben.
//  v1.102.1: Gateway wartet höchstens 10 s und wertet nur 2xx als zugestellt (kein Body). Bekannte olay_id → 200;
//  PDF/Mail laufen im Hintergrund (lib/gateway.faturaArkaPlan).
// ════════════════════════════════════════════════════════════════════════════
const GW = require('../lib/gateway');

module.exports = async function gatewayWebhook(req, res) {
  try {
    const cfg = await GW.ayar();
    if (!cfg) return res.status(503).json({ hata: 'gateway_kapali' });
    const roh = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');
    const p = await GW.webhookPruefen(cfg, req.headers, roh, req.originalUrl);   // Pfad wie angekommen (inkl. Query)
    if (!p.ok) { console.warn('[gateway] Webhook abgelehnt:', p.hata); return res.status(p.status).json({ hata: p.hata }); }
    let govde;
    try { govde = JSON.parse(roh.toString('utf8')); } catch { return res.status(400).json({ hata: 'json_gecersiz' }); }
    if (!govde || typeof govde !== 'object' || Array.isArray(govde)) return res.status(400).json({ hata: 'json_gecersiz' });
    const r = await GW.olayIsle(govde);
    res.status(r.status).json(r.govde);
  } catch (e) {
    console.error('[gateway] webhook', e.message);
    res.status(500).json({ hata: 'islenemedi' });
  }
};
