const express = require('express');
const router = express.Router();
const { pool } = require('../db/pool');
const { authMiddleware: authenticateToken, requireAdmin } = require('../middleware/auth');
const { sendMail } = require('../utils/mailer');
const { sendWhatsApp } = require('../utils/whatsapp');

// P2 (07.12.2026): Der alte Bot (/destek/bot) mit fester FAQ ist entfernt. Die Fragen und Antworten
// stehen jetzt in yardim_makaleleri (7 Sprachen, /api/yardim) und erscheinen im Destek Merkezi als Reiter.

// HTML für Mails escapen (Nutzertexte nie roh in die Mail)
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ONCELIK = new Set(['dusuk', 'normal', 'yuksek', 'acil']);
const EPOSTA_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ADMIN_POSTA = () => process.env.ADMIN_EMAIL || 'destek@kapbeni.com';
// Testdaten verschicken keine Mails (Testkonten bzw. Testadressen)
const TEST_ADRES = /@test\.kapbeni\.com$|\.invalid$|\.local$/i;

// Angemeldeter Nutzer, falls ein gültiges Token mitkommt (Ticket ohne Login bleibt möglich)
function istegeBagliKullaniciId(req) {
  try {
    const h = String(req.headers.authorization || '');
    if (!h.startsWith('Bearer ')) return null;
    const jwt = require('jsonwebtoken');
    const d = jwt.verify(h.slice(7), process.env.JWT_SECRET);
    return d && d.kaynak === 'api' && Number.isInteger(d.id) ? d.id : null;
  } catch { return null; }
}

// Liste/Detail für die SPA: `aciklama` = erste Nachricht (Spalte mesaj)
const TICKET_ALANLAR = `id, ticket_no, konu, mesaj AS aciklama, oncelik, durum, created_at, updated_at`;

router.post('/ticket', async (req, res) => {
  try {
    const b = req.body || {};
    const konu = String(b.konu || '').trim().slice(0, 200);
    // DestekMerkezi schickt `aciklama`, ältere Aufrufer `mesaj`
    const mesaj = String(b.mesaj || b.aciklama || '').trim().slice(0, 2000);
    const oncelik = ONCELIK.has(b.oncelik) ? b.oncelik : 'normal';
    let isim = String(b.isim || '').trim().slice(0, 200) || null;
    let email = String(b.email || '').trim().slice(0, 200) || null;
    if (!konu || !mesaj) return res.status(400).json({ hata: 'Konu ve açıklama gerekli.' });
    const uid = istegeBagliKullaniciId(req);
    let test = false;
    if (uid) {
      const u = (await pool.query("SELECT ad, soyad, email, test_verisi FROM users WHERE id=$1 AND durum='aktif'", [uid])).rows[0];
      if (u) { email = u.email || email; isim = isim || [u.ad, u.soyad].filter(Boolean).join(' ') || null; test = !!u.test_verisi; }
    }
    if (!email || !EPOSTA_RE.test(email)) return res.status(400).json({ hata: 'Geçerli bir e-posta adresi gir.' });
    const r = await pool.query(
      `INSERT INTO support_tickets (user_id,isim,email,konu,mesaj,oncelik,durum) VALUES ($1,$2,$3,$4,$5,$6,'acik') RETURNING id, ticket_no`,
      [uid, isim, email, konu, mesaj, oncelik]);
    const ticketNo = r.rows[0].ticket_no;
    if (test || TEST_ADRES.test(email)) return res.json({ ok: true, id: r.rows[0].id, ticket_no: ticketNo });
    // Mails dürfen das Anlegen nicht scheitern lassen
    sendMail({ to: email, subject: `Destek Talebiniz Alındı – ${ticketNo}`,
      html: `<p>Merhaba ${esc(isim || '')},</p><p>Destek talebiniz alındı. Talep numaranız: <strong>${esc(ticketNo)}</strong></p><p>En kısa sürede size dönüş yapacağız.</p><p>Kap Beni Destek</p>` }).catch(() => {});
    sendMail({ to: ADMIN_POSTA(), subject: `[Yeni Ticket] ${ticketNo}: ${konu}`,
      html: `<p>${esc(isim || '')} (${esc(email)}): ${esc(mesaj)}</p>` }).catch(() => {});
    Promise.resolve().then(() => sendWhatsApp(`Yeni destek talebi: ${ticketNo} - ${konu} (${isim || email})`)).catch(() => {});
    res.json({ ok: true, id: r.rows[0].id, ticket_no: ticketNo });
  } catch (err) { console.error('destek ticket:', err.message); res.status(500).json({ hata: 'Talep oluşturulamadı.' }); }
});

router.get('/ticket/benim', authenticateToken, async (req, res) => {
  try {
    const r = await pool.query(`SELECT ${TICKET_ALANLAR} FROM support_tickets WHERE user_id=$1 ORDER BY created_at DESC`, [req.user.id]);
    res.json(r.rows);
  } catch (e) { res.status(500).json({ hata: 'Talepler yüklenemedi.' }); }
});

// Verlauf eines eigenen Tickets: Kundennachrichten + Admin-Antworten aus ticket_yanıtlar.
// Admin-Antworten landen dort per DB-Trigger (Migration 20261207_03), sobald admin_cevap gesetzt wird.
async function verlauf(ticket) {
  const { rows } = await pool.query(
    `SELECT id, CASE WHEN gonderen_tip='admin' THEN 'admin' ELSE 'kullanici' END AS gonderen, metin, created_at
       FROM "ticket_yanıtlar" WHERE ticket_id=$1 ORDER BY created_at, id`, [ticket.id]);
  // Altbestand: admin_cevap ohne Verlaufszeile (vor dem Trigger) trotzdem zeigen
  if (ticket.admin_cevap && !rows.some((m) => m.gonderen === 'admin'))
    rows.push({ id: `a${ticket.id}`, gonderen: 'admin', metin: ticket.admin_cevap, created_at: ticket.updated_at });
  return rows.sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
}

async function eigenesTicket(req) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return null;
  const { rows } = await pool.query(`SELECT ${TICKET_ALANLAR}, admin_cevap FROM support_tickets WHERE id=$1 AND user_id=$2`, [id, req.user.id]);
  return rows[0] || null;
}

router.get('/tickets/:id', authenticateToken, async (req, res) => {
  try {
    const t = await eigenesTicket(req);
    if (!t) return res.status(404).json({ hata: 'Talep bulunamadı.' });
    const mesajlar = await verlauf(t);
    const { admin_cevap, ...ticket } = t;
    res.json({ ...ticket, mesajlar });
  } catch (e) { console.error('destek ticket detay:', e.message); res.status(500).json({ hata: 'Talep yüklenemedi.' }); }
});

router.post('/tickets/:id/mesaj', authenticateToken, async (req, res) => {
  try {
    const metin = String((req.body || {}).metin || '').trim().slice(0, 2000);
    if (!metin) return res.status(400).json({ hata: 'Mesaj boş olamaz.' });
    const t = await eigenesTicket(req);
    if (!t) return res.status(404).json({ hata: 'Talep bulunamadı.' });
    if (t.durum === 'kapali' || t.durum === 'kapatildi') return res.status(400).json({ hata: 'Bu talep kapatılmıştır.' });
    const { rows } = await pool.query(
      `INSERT INTO "ticket_yanıtlar" (ticket_id, gonderen_id, gonderen_tip, metin) VALUES ($1,$2,'kullanici',$3)
       RETURNING id, 'kullanici' AS gonderen, metin, created_at`, [t.id, req.user.id, metin]);
    // Neue Kundennachricht → Ticket wieder offen, damit es im Admin als offen zählt
    await pool.query(`UPDATE support_tickets SET durum='acik', updated_at=NOW() WHERE id=$1`, [t.id]);
    if (!req.user.test_verisi) sendMail({ to: ADMIN_POSTA(), subject: `[Ticket yanıtı] ${t.ticket_no}: ${t.konu}`,
      html: `<p>Kullanıcı #${req.user.id} talebe yeni mesaj yazdı:</p><p>${esc(metin)}</p>` }).catch(() => {});
    res.json({ ok: true, mesaj: rows[0] });
  } catch (e) { console.error('destek mesaj:', e.message); res.status(500).json({ hata: 'Mesaj gönderilemedi.' }); }
});

router.get('/ticket/admin', requireAdmin, async (req, res) => {
  const r = await pool.query('SELECT * FROM support_tickets ORDER BY created_at DESC');
  res.json(r.rows);
});
router.patch('/ticket/:id', requireAdmin, async (req, res) => {
  const { admin_cevap, durum } = req.body;
  await pool.query('UPDATE support_tickets SET admin_cevap=$1, durum=$2, updated_at=NOW() WHERE id=$3', [admin_cevap, durum, req.params.id]);
  if (admin_cevap) {
    const t = await pool.query('SELECT * FROM support_tickets WHERE id=$1', [req.params.id]);
    if (t.rows[0]?.email) await sendMail({ to: t.rows[0].email, subject: `Destek Talebiniz Yanıtlandı – ${t.rows[0].ticket_no}`,
      html: `<p>Merhaba,</p><p>Talebiniz (${t.rows[0].ticket_no}) yanıtlandı:</p><p><em>${admin_cevap}</em></p><p>Kap Beni Destek</p>` });
  }
  res.json({ ok: true });
});

router.post('/oneri', async (req, res) => {
  const { konu, mesaj, kullanici_id } = req.body;
  if (!konu || !mesaj) return res.status(400).json({ error: 'Eksik' });
  await pool.query('INSERT INTO oneriler (kullanici_id,konu,mesaj) VALUES ($1,$2,$3)', [kullanici_id || null, konu, mesaj]);
  res.json({ ok: true });
});
router.get('/oneri/admin', requireAdmin, async (req, res) => {
  const r = await pool.query(`SELECT o.*, k.ad as kullanici_ad FROM oneriler o LEFT JOIN users k ON k.id=o.kullanici_id ORDER BY o.created_at DESC`);
  res.json(r.rows);
});
module.exports = router;
