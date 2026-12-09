// ════════════════════════════════════════════════════════════════════════════
//  Mailversand ueber Admin → Entegrasyonlar (v1.19):
//    Resend (live + API-Key + From)  >  nur Protokoll
//  SMTP/nodemailer ist am 03.12.2026 entfallen (war nie eingerichtet; Mails laufen über Resend).
//  Ohne Zugangsdaten wird nicht gesendet, sondern ins Log (pm2) geschrieben.
//  `logIcerik` (z. B. ein Reset-Link) erscheint dort nur ausserhalb von prod.
//  Rueckgabe: { gonderildi, kanal, id?, status?, hata? } — bestehende Aufrufer ignorieren sie.
// ════════════════════════════════════════════════════════════════════════════
const entegrasyon = require('../lib/entegrasyon');

// Fix-Paket 2 (09.12.2026, E2E2 Befund 13): Auffangnetz für ALLE Versandstellen. Testadressen
// (@test.kapbeni.com, .invalid, .local) und Konten mit test_verisi (users/admin_users) bekommen nie
// eine echte Mail – sonst Bounces und schlechter Absender-Ruf. Die Aufrufer prüfen zusätzlich selbst
// (bilgiMail.mailErlaubt) und protokollieren fachlich; hier nur Log-Zeile wie beim Kanal „log“.
const TEST_ADRES = /@test\.kapbeni\.com$|\.invalid$|\.local$/i;
async function testEmpfaenger(to) {
  const a = String(to || '').trim();
  if (!a) return 'adres_yok';
  if (TEST_ADRES.test(a)) return 'test_adresi';
  try {
    const { query } = require('../db/pool');
    const { rows } = await query(
      `SELECT 1 FROM users WHERE lower(email)=lower($1) AND test_verisi
       UNION ALL SELECT 1 FROM admin_users WHERE lower(email)=lower($1) AND test_verisi LIMIT 1`, [a]);
    if (rows[0]) return 'test_hesabi';
  } catch { /* DB nicht erreichbar: Adressprüfung reicht */ }
  return null;
}

async function sendMail({ to, subject, html, text, logIcerik, attachments }) {
  const sperre = await testEmpfaenger(to);
  if (sperre) {
    const zusatz = logIcerik && entegrasyon.ORTAM !== 'prod' ? ' | ' + logIcerik : '';
    console.log('[MAIL] Testkonto/Testadresse – nicht gesendet (' + sperre + '):', to, '|', subject + zusatz);
    return { gonderildi: false, kanal: 'log', atlandi: sperre };
  }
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
module.exports = { sendMail, testEmpfaenger, TEST_ADRES };
