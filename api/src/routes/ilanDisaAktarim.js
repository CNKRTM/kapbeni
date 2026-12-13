// ════════════════════════════════════════════════════════════════════════════
//  Fix 22 (13.12.2026): „İlanlarımı indir“ – Endpunkte (Logik in lib/ilanDisaAktarim.js)
//    POST /api/ilan-disa-aktarim            angemeldet: Auftrag anlegen (3 je 24 h) → { id, durum, url }
//    GET  /api/ilan-disa-aktarim/:id        angemeldet, nur eigener Auftrag: Status
//    GET  /api/ilan-disa-aktarim/indir/:tk  ohne Anmeldung, nur mit gültigem Token: ZIP (15 min ab „hazır“)
//  Kostenlos, ohne Paket, für Bireysel und Kurumsal. Keine Kimlik-Pflicht (Datenmitnahme gilt für alle).
// ════════════════════════════════════════════════════════════════════════════
const express = require('express');
const router = express.Router();
const fs = require('fs');
const { authMiddleware } = require('../middleware/auth');
const DA = require('../lib/ilanDisaAktarim');

const DILLER = ['tr', 'de', 'en', 'ar', 'ru', 'uk', 'az'];
const LIMIT_METIN = 'Günlük indirme sınırına ulaştınız (24 saatte 3). Lütfen daha sonra tekrar deneyin.';
const HATA_METIN = 'İlanlarınız şu anda hazırlanamadı. Lütfen daha sonra tekrar deneyin.';
const SURE_METIN = 'İndirme bağlantısının süresi doldu. Lütfen Hesabım › İlanlarım bölümünden yeniden oluşturun.';

DA.zamanlayiciBaslat();

router.post('/', authMiddleware, async (req, res) => {
  try {
    const dil = DILLER.includes(String(req.body?.dil || '')) ? String(req.body.dil) : 'tr';
    const istemci = String(req.get('X-Kapbeni-Istemci') || '');
    let ip = null; try { ip = require('../lib/olay').istemciIp(req); } catch { /* egal */ }
    const r = await DA.baslat(req.user, { dil, kaynak: /^(android|ios)\//.test(istemci) ? 'app' : 'web', ip, userAgent: req.get('User-Agent') || null });
    res.status(202).set('Cache-Control', 'no-store').json(r);
  } catch (e) {
    if (e.kod === 'disa_aktarim_limit') return res.status(429).json({ hata: LIMIT_METIN, kod: e.kod, tekrar: e.tekrar, limit: DA.LIMIT_GUN });
    console.error('[ilan-disa-aktarim POST]', e.message);
    res.status(500).json({ hata: HATA_METIN });
  }
});

router.get('/indir/:token', async (req, res) => {
  try {
    const d = await DA.indirBul(req.params.token);
    res.set('Cache-Control', 'no-store, private').set('X-Robots-Tag', 'noindex');
    if (d && d.bekliyor) return res.status(409).type('text/plain; charset=utf-8').send('İlanlarınız hazırlanıyor. Lütfen birkaç saniye sonra tekrar deneyin.');
    if (!d) return res.status(410).type('text/plain; charset=utf-8').send(SURE_METIN);
    const tarih = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    res.set('Content-Type', 'application/zip');
    res.set('Content-Length', String(d.boyut));
    res.set('Content-Disposition', `attachment; filename="kapbeni-ilanlarim-${tarih}.zip"`);
    res.set('X-Content-Type-Options', 'nosniff');
    const akis = fs.createReadStream(d.tam);
    akis.on('error', () => { if (!res.headersSent) res.status(410).end(); else res.destroy(); });
    // Fix 22.1: hinter nginx/Cloudflare feuert 'finish' nicht immer (Verbindung schließt vorher).
    // „Heruntergeladen“ zählt, sobald die ganze Datei gelesen und an die Antwort übergeben ist.
    let gemeldet = false
    const fertig = () => {
      if (gemeldet) return; gemeldet = true
      DA.indirildi(d.id).catch(() => {});
      if (d.ilkKez) {
        let ip = null; try { ip = require('../lib/olay').istemciIp(req); } catch { /* egal */ }
        require('../lib/sistemLog').yaz({ olay: 'ilan.disa_aktarim_indir', modul: 'ilanlar', aksiyon: 'indir', hedefTip: 'user', hedefId: d.userId,
          sonraki: { is_id: d.id, boyut_kb: Math.round(d.boyut / 1024) }, yontem: 'MUSTERI', kaynak: 'ilan_disa_aktarim', ip, userAgent: req.get('User-Agent') || null });
      }
    };
    akis.on('end', fertig);
    res.on('finish', fertig);
    akis.pipe(res);
  } catch (e) {
    console.error('[ilan-disa-aktarim indir]', e.message);
    if (!res.headersSent) res.status(500).type('text/plain; charset=utf-8').send(HATA_METIN);
  }
});

router.get('/:id', authMiddleware, async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(404).json({ hata: 'Bulunamadı' });
    const d = await DA.durum(req.user.id, id);
    if (!d) return res.status(404).json({ hata: 'Bulunamadı' });
    if (d.durum === 'hata') d.hata = HATA_METIN;
    if (d.durum === 'silindi') d.hata = SURE_METIN;
    res.set('Cache-Control', 'no-store').json(d);
  } catch (e) {
    console.error('[ilan-disa-aktarim GET]', e.message);
    res.status(500).json({ hata: HATA_METIN });
  }
});

module.exports = router;
module.exports.METINLER = { LIMIT_METIN, HATA_METIN, SURE_METIN };
