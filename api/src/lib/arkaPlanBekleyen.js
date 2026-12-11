// ════════════════════════════════════════════════════════════════════════════
//  Fix 17 (11.12.2026): vorgemerktes „Beyaz arka plan“ (ilan_fotograflar.arka_plan_bekleyen_url).
//  Der Kunde darf Weiß schon beim Einstellen wählen. Ist das Süper beim Speichern noch nicht aktiv
//  (z. B. Kauf erst nach dem Veröffentlichen), legt die API die freigestellte Fassung hier ab statt 403.
//  Sobald das Süper aktiv wird (superIlan.superUzat, gleiche Transaktion), übernimmt uygula() sie:
//  url → freigestellt, orijinal_url → Original (wie beim direkten Freistellen). Die Server-Prüfung
//  bleibt: ohne aktives Süper wird nie eine freigestellte Fassung öffentlich.
// ════════════════════════════════════════════════════════════════════════════
const fs = require('fs');
const path = require('path');
const { pool } = require('../db/pool');

/** Vorgemerkte Fassungen einer İlan übernehmen (in offener Transaktion c). → frei gewordene URLs (vorige freigestellte Fassungen) */
async function uygula(c, ilanId) {
  const { rows } = await c.query(`UPDATE ilan_fotograflar f
       SET orijinal_url = COALESCE(f.orijinal_url, f.url), url = f.arka_plan_bekleyen_url,
           arka_plan_bekleyen_url = NULL, arka_plan_bekleyen_at = NULL, arka_plan_at = now()
      FROM ilan_fotograflar a
     WHERE a.id = f.id AND f.ilan_id = $1 AND f.arka_plan_bekleyen_url IS NOT NULL
     RETURNING f.id, a.url AS alt_url, a.orijinal_url AS alt_orijinal`, [ilanId]);
  // vorige freigestellte Fassung (nicht das Original) wird frei
  return { adet: rows.length, frei: rows.filter((r) => r.alt_orijinal && r.alt_url && r.alt_url !== r.alt_orijinal).map((r) => r.alt_url) };
}

/** Dateien löschen, die kein Foto mehr führt (lokal + R2, mit _sm). Nur Dateien dieser İlan (uuid-Präfix). */
async function dosyaSil(urls, uuid) {
  const bild = require('./bild');
  const medyaDepo = require('./medyaDepo');
  const dir = `${process.env.UPLOAD_DIR}/ilanlar`;
  const alle = [];
  for (const u of urls) {
    if (!u || typeof u !== 'string' || (uuid && !path.basename(u).startsWith(`${uuid}_`))) continue;
    const { rows } = await pool.query('SELECT 1 FROM ilan_fotograflar WHERE url=$1 OR orijinal_url=$1 OR arka_plan_bekleyen_url=$1 LIMIT 1', [u]);
    if (rows.length) continue;
    alle.push(u); const k = bild.kleinUrl(u); if (k && k !== u) alle.push(k);
  }
  for (const u of alle) {
    const ziel = path.join(dir, path.basename(u));
    if (path.dirname(ziel) !== dir) continue;
    try { if (fs.existsSync(ziel)) fs.unlinkSync(ziel); } catch { /* schon weg */ }
  }
  if (alle.length) await medyaDepo.sil(alle.map((u) => `ilanlar/${path.basename(u)}`), { yerel: false }).catch(() => {});
  return alle.length;
}

/** Nach dem COMMIT (verzögert, best effort) frei gewordene Dateien entfernen. */
function sonraSil(urls, uuid) {
  if (!urls || !urls.length) return;
  const z = setTimeout(() => { dosyaSil(urls, uuid).catch(() => {}); }, 3000);
  if (z.unref) z.unref();
}

/** Vormerkungen, die 30 Tage lang kein Süper bekommen haben, verwerfen (Cron). */
async function eskileriTemizle(gun = 30) {
  const { rows } = await pool.query(`UPDATE ilan_fotograflar f SET arka_plan_bekleyen_url = NULL, arka_plan_bekleyen_at = NULL
      FROM ilan_fotograflar a JOIN ilanlar i ON i.id = a.ilan_id
     WHERE a.id = f.id AND f.arka_plan_bekleyen_url IS NOT NULL AND f.arka_plan_bekleyen_at < now() - make_interval(days => $1)
     RETURNING a.arka_plan_bekleyen_url AS url, i.uuid`, [gun]);
  for (const r of rows) await dosyaSil([r.url], String(r.uuid)).catch(() => {});
  return rows.length;
}

module.exports = { uygula, dosyaSil, sonraSil, eskileriTemizle };
