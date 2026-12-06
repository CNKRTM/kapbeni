// ════════════════════════════════════════════════════════════════════════════
//  Live-Zähler für Glocke und Mesajlar (Sammelliste 4, Punkt 7, 07.12.2026).
//
//  Ein gemeinsamer Zähler-Zustand für Web und App:
//   - bildirim = ungelesene Bildirimler OHNE Chat-Meldungen (tip 'mesaj'); die stecken schon
//     im Mesajlar-Zähler, sonst zählt eine Nachricht doppelt bzw. an der falschen Stelle.
//   - mesaj    = ungelesene Chat-Nachrichten (alle Konversationen des Kontos).
//  Jede Änderung (neue Nachricht, gelesen, neue Bildirim …) ruft bildir(userId) auf.
//  Das geht aus JEDEM Prozess (API, Admin, Medya-Motor, Cron) über Postgres NOTIFY;
//  nur der API-Prozess hört mit LISTEN zu und schickt den neuen Stand per Socket.IO an
//  den Raum des Kontos (u_<id>). Die SPA lädt außerdem beim Start, bei Rückkehr in den
//  Vordergrund (Resume) und alle 30 s nach (lib/bildirimOzet.ts) – der Socket ist nur schneller.
//  Anmeldung am Socket: JWT im Handshake (auth.token), gleiche Prüfung wie authMiddleware.
// ════════════════════════════════════════════════════════════════════════════
const jwt = require('jsonwebtoken');
const { query, pool } = require('../db/pool');

const KANAL = 'kb_sayac';
// Paket D1 (P26): einzelne Ereignisse (neue Nachricht) sofort an den Raum des Empfängers – ohne Debounce,
// damit die offene Konversation sofort nachlädt und die App einen Hinweis/Ton zeigen kann.
const KANAL_OLAY = 'kb_olay';
let io = null;
const warte = new Map();   // userId → Timer (mehrere Ereignisse kurz hintereinander = ein Versand)

async function sayilar(userId) {
  const { rows } = await query(
    `SELECT (SELECT count(*)::int FROM bildirimler WHERE user_id=$1 AND okundu=false AND tip<>'mesaj') AS bildirim,
            (SELECT count(*)::int FROM mesajlar m JOIN konusmalar k ON k.id=m.konusma_id
              WHERE (k.alici_id=$1 OR k.satici_id=$1) AND m.gonderen_id<>$1 AND m.okundu=false) AS mesaj`, [userId]);
  return rows[0];
}

/** Zähler eines Kontos hat sich (vielleicht) geändert. Wirft nie, wartet nicht. */
function bildir(userId) {
  const id = Number(userId);
  if (!Number.isInteger(id) || id <= 0) return;
  query('SELECT pg_notify($1, $2)', [KANAL, String(id)]).catch(() => { /* Zähler holt sich die SPA beim nächsten Abgleich */ });
}

/** Einzelnes Ereignis an ein Konto ({tip, konusma_id, …}, klein halten: pg_notify ≤ 8000 Byte). Wirft nie. */
function olay(userId, veri) {
  const id = Number(userId);
  if (!Number.isInteger(id) || id <= 0) return;
  let json;
  try { json = JSON.stringify({ u: id, d: veri || {} }); } catch { return; }
  if (json.length > 7000) return;
  query('SELECT pg_notify($1, $2)', [KANAL_OLAY, json]).catch(() => { /* Zähler-Weg holt nach */ });
}

function olaySenden(payload) {
  if (!io) return;
  try {
    const { u, d } = JSON.parse(payload);
    io.to('u_' + u).emit('olay', d);
  } catch (e) { console.warn('[canli] olay:', e.message); }
}

function senden(id) {
  if (!io) return;
  if (warte.has(id)) return;
  warte.set(id, setTimeout(async () => {
    warte.delete(id);
    try {
      // Nur rechnen, wenn das Konto gerade verbunden ist
      const raum = io.sockets.adapter.rooms.get('u_' + id);
      if (!raum || !raum.size) return;
      io.to('u_' + id).emit('sayac', await sayilar(id));
    } catch (e) { console.warn('[canli] sayac:', e.message); }
  }, 150));
}

async function dinle() {
  try {
    const c = await pool.connect();
    c.on('notification', (n) => { if (n.channel === KANAL) senden(Number(n.payload)); else if (n.channel === KANAL_OLAY) olaySenden(n.payload); });
    c.on('error', (e) => {
      console.warn('[canli] LISTEN-Verbindung verloren:', e.message);
      try { c.release(true); } catch { /* schon weg */ }
      setTimeout(dinle, 5000);
    });
    await c.query('LISTEN ' + KANAL);
    await c.query('LISTEN ' + KANAL_OLAY);
  } catch (e) {
    console.warn('[canli] LISTEN nicht möglich:', e.message);
    setTimeout(dinle, 10000);
  }
}

/** Nur im API-Prozess (index.js): Socket.IO anmelden, LISTEN starten. */
function kur(ioSunucu) {
  io = ioSunucu;
  io.use(async (socket, next) => {
    // Ohne gültigen Token bleibt der Socket ohne Konto (alte Chat-Ereignisse gehen weiter)
    try {
      const token = socket.handshake?.auth?.token;
      if (!token) return next();
      const d = jwt.verify(String(token), process.env.JWT_SECRET);
      if (d.kaynak !== 'api') return next();
      const { rows } = await query('SELECT id, token_version FROM users WHERE id=$1 AND durum=$2', [d.id, 'aktif']);
      if (rows[0] && (d.tv || 0) === (rows[0].token_version || 0)) socket.data.userId = rows[0].id;
    } catch { /* ungültig → ohne Konto */ }
    next();
  });
  io.on('connection', (socket) => {
    const id = socket.data.userId;
    if (!id) return;
    socket.join('u_' + id);
    // Gleich nach dem Verbinden den aktuellen Stand schicken (z. B. nach Resume)
    sayilar(id).then((s) => socket.emit('sayac', s)).catch(() => {});
    socket.on('sayac_iste', () => { sayilar(id).then((s) => socket.emit('sayac', s)).catch(() => {}); });
  });
  dinle();
}

module.exports = { kur, bildir, sayilar, olay };
