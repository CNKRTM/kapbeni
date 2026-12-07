// ════════════════════════════════════════════════════════════════════════════
//  Mailversand ueber Admin → Entegrasyonlar (v1.19):
//    Resend (live + API-Key + From)  >  nur Protokoll
//  SMTP/nodemailer ist am 03.12.2026 entfallen (war nie eingerichtet; Mails laufen über Resend).
//  Ohne Zugangsdaten wird nicht gesendet, sondern ins Log (pm2) geschrieben.
//  `logIcerik` (z. B. ein Reset-Link) erscheint dort nur ausserhalb von prod.
//  Rueckgabe: { gonderildi, kanal, id?, status?, hata? } — bestehende Aufrufer ignorieren sie.
// ════════════════════════════════════════════════════════════════════════════
const entegrasyon = require('../lib/entegrasyon');

async function sendMail({ to, subject, html, text, logIcerik, attachments }) {
  let k;
  try { k = await entegrasyon.mailKanal(); } catch { k = { kanal: 'log', ayar: null }; }
  try {
    if (k.kanal === 'resend') {
      const r = await fetch('https://api.resend.com/emails', {
        method: 'POST', signal: AbortSignal.timeout(15000),
        headers: { Authorization: `Bearer ${k.ayar.apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: k.ayar.from, to: [to], subject, html: html || `<p>${text || ''}</p>`, text,
          ...(k.ayar.replyTo ? { reply_to: k.ayar.replyTo } : {}),
          // Etappe 2: Anhänge [{ filename, content (base64) }], z. B. das KolayBi-Rechnungs-PDF
          ...(Array.isArray(attachments) && attachments.length ? { attachments: attachments.map((a) => ({ filename: a.filename, content: a.content })) } : {}) }),
      });
      if (!r.ok) throw new Error('Resend ' + r.status + ' ' + (await r.text()).slice(0, 160));
      // 07.12.2026: Resend-ID und HTTP-Status mitgeben (Nachweis im Log, z. B. Info-Mail „İlanınız yayında“)
      const j = await r.json().catch(() => ({}));
      console.log('[MAIL] Resend an:', to, j.id ? '| id ' + j.id : '');
      return { gonderildi: true, kanal: 'resend', id: j.id || null, status: r.status };
    }
  } catch (err) {
    console.error('[MAIL] Fehler (' + k.kanal + '):', err.message);
    return { gonderildi: false, kanal: k.kanal, hata: err.message };
  }
  const zusatz = logIcerik && entegrasyon.ORTAM !== 'prod' ? ' | ' + logIcerik : '';
  console.log('[MAIL] Versand nicht konfiguriert – nur protokolliert:', to, '|', subject + zusatz);
  return { gonderildi: false, kanal: 'log' };
}
module.exports = { sendMail };
