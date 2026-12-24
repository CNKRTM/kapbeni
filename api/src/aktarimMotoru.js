// ════════════════════════════════════════════════════════════════════════════
//  Sammel-Upload – eigener Dienst (PM2 „kapbeni-aktarim“, nur 127.0.0.1:3903, Burak 24.12.2026).
//  Die API nimmt Dateien nur an und weckt diesen Dienst per Postgres NOTIFY. Er legt die Anzeigen nacheinander mit
//  niedriger Priorität an und wartet, wenn der Server zu tun hat (lib/iceAktarim/schonung.js). Website, Admin und
//  Datenbank haben dadurch immer Vorrang. Beim Beenden wird die angefangene Zeile noch fertig.
//  GET /saglik → { ok, calisiyor }
// ════════════════════════════════════════════════════════════════════════════
const os = require('os');
// Linux: Priorität gilt je Thread. PM2 hat beim Start schon welche angelegt (dort läuft die Bildbearbeitung), daher alle setzen.
let faeden = [0]; try { faeden = require('fs').readdirSync('/proc/self/task').map(Number); } catch { /* kein Linux */ }
for (const t of faeden) { try { os.setPriority(t, 10); } catch { /* ohne Recht: normale Priorität */ } }
require('dotenv').config({ path: '/etc/kapbeni.env' });
require('sharp').concurrency(1);
const { pool } = require('./db/pool');
const motor = require('./lib/iceAktarim/motor');
let calisiyor = false;

async function verbinden() {
  let c;
  const neu = (e) => { calisiyor = false; motor.halt(); console.warn('[aktarim] Verbindung:', e.message); if (c) { try { c.release(true); } catch { /* weg */ } c = null; } setTimeout(verbinden, 5000); };
  try {
    c = await pool.connect(); let kaputt = false; c.on('error', (e) => { if (!kaputt) { kaputt = true; neu(e); } });
    // nur ein Arbeiter serverweit (z. B. kurz doppelt beim Neuladen)
    const { rows: [z] } = await c.query(`SELECT pg_try_advisory_lock(hashtext('kapbeni_aktarim')) AS ok`);
    if (!z.ok) { c.release(); c = null; return setTimeout(verbinden, 3000); }
    c.on('notification', () => motor.tik()); await c.query('LISTEN ' + motor.KANAL);
    calisiyor = true; motor.starten();
  } catch (e) { neu(e); }
}
verbinden();
require('http').createServer((req, res) => { const ok = req.url === '/saglik'; res.writeHead(ok ? 200 : 404, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(ok ? { ok: true, calisiyor } : {})); })
  .listen(Number(process.env.AKTARIM_PORT || 3903), '127.0.0.1');
let ende = false;
async function beenden() { if (ende) return; ende = true; await motor.anhalten(); process.exit(0); }
process.on('SIGINT', beenden); process.on('SIGTERM', beenden);
