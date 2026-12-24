// ════════════════════════════════════════════════════════════════════════════
//  Sammel-Upload: Server schonen (Burak 24.12.2026: „den Server nicht in die Knie gehen lassen“).
//  Vor jeder Zeile messen: CPU-Last, freier Speicher, freier Plattenplatz. Zu knapp → warten, nicht abbrechen.
//  Nach jeder Zeile gleich lange ruhen, wie sie Rechenzeit gebraucht hat – der Import belegt so höchstens einen halben Kern.
// ════════════════════════════════════════════════════════════════════════════
const os = require('os'); const fs = require('fs');
const env = (k, s) => { const n = Number(process.env[k]); return Number.isFinite(n) && n > 0 ? n : s; };
const GRENZEN = { last: env('AKTARIM_LAST_MAX', 0.7), ramMb: env('AKTARIM_RAM_MIN_MB', 700), diskMb: env('AKTARIM_DISK_MIN_MB', 3000) };
const UPLOAD = process.env.UPLOAD_DIR || '/var/www/kapbeni/uploads';

/** Last je Kern (1-Minuten-Mittel), verfügbarer Speicher und Platz in MB */
async function messen() {
  const d = await fs.promises.statfs(UPLOAD).catch(() => null);
  return { last: os.loadavg()[0] / Math.max(1, os.cpus().length), ramMb: os.freemem() / 1048576, diskMb: d ? d.bavail * d.bsize / 1048576 : Infinity };
}
const bewerten = (m, g = GRENZEN) => (m.diskMb < g.diskMb ? 'DISK' : m.ramMb < g.ramMb ? 'RAM' : m.last > g.last ? 'LAST' : null);
const grund = async () => bewerten(await messen());
const pauseNach = (ms, min = 250) => Math.min(5000, Math.max(min, Math.round(ms)));
const schlaf = (ms) => new Promise((r) => setTimeout(r, ms));
module.exports = { GRENZEN, messen, bewerten, grund, pauseNach, schlaf };
