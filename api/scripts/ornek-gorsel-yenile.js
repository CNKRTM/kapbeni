#!/usr/bin/env node
// ════════════════════════════════════════════════════════════════════════════
//  Fix 23 (13.12.2026): Fotos der Muster-İlanlar durch eigene Bilder ersetzen.
//
//  Anlass: Rechtscheck (uebergabe/27-recherche-import-kvkk-wettbewerb.md, Ampel 15). Einige Fotos der
//  Test-İlanlar sehen nach Hersteller- oder Webbildern aus (z. B. Makita), die Seed-Fotos stammen aus
//  Wikimedia Commons ohne vermerkte Urheber/Lizenz (seed-fotos/HERKUNFT.md). Für keines ist die
//  Herkunft belegt. Deshalb bekommt JEDES Foto einer Muster-İlan ein selbst erzeugtes Bild:
//  ruhige Fläche, Titel der İlan, Hinweis „Örnek görsel“. Die İlanlar bleiben als „Örnek“ gekennzeichnet.
//
//  Betroffen sind nur İlanlar mit ilanlar.test_verisi UND users.test_verisi. Die Konten 1, 547 und 548
//  sind immer ausgeschlossen (feste Regel), auch wenn ein Merker falsch stünde.
//
//  Aufruf:  node api/scripts/ornek-gorsel-yenile.js            → Trockenlauf (zeigt nur an)
//           node api/scripts/ornek-gorsel-yenile.js --uygula   → ersetzt (vorher Sicherung per tar)
//
//  Ablauf je Foto: Bild erzeugen → bild.bildVarianten (_lg mit Kap-Beni-Zeichen, _sm) → neue Dateien
//  <uuid>_ornek<fotoId>_lg/_sm.webp → in EINER Transaktion je İlan url umstellen, Freistellungs- und
//  Hash-Spalten leeren → nach dem COMMIT alte Dateien (lokal + R2) löschen, neue nach R2, Meili-Sync.
// ════════════════════════════════════════════════════════════════════════════
require('dotenv').config({ path: '/etc/kapbeni.env' });
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const sharp = require('sharp');
const { pool } = require('../src/db/pool');
const bild = require('../src/lib/bild');
const medyaDepo = require('../src/lib/medyaDepo');
const meiliSync = require('../src/lib/meiliSync');

const UYGULA = process.argv.includes('--uygula');
const YUKLEME = '/var/www/kapbeni/uploads';
const KORUNAN = [1, 547, 548];

// Ruhige Flächen aus der Kap-Beni-Welt (hell, kein Markenrot als Fläche)
const FARBEN = [['#F4F1EC', '#1F2937'], ['#EEF2F6', '#1F2937'], ['#F3EFF5', '#1F2937'], ['#EEF5F0', '#1F2937'], ['#F7F2E8', '#1F2937']];

const xml = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Titel in höchstens zwei Zeilen à ~26 Zeichen umbrechen. */
function zeilen(text) {
  const w = String(text || '').trim().split(/\s+/).filter(Boolean);
  const out = [''];
  for (const x of w) {
    const z = out[out.length - 1];
    if ((z + ' ' + x).trim().length <= 26) out[out.length - 1] = (z + ' ' + x).trim();
    else if (out.length < 2) out.push(x.slice(0, 26));
    else { out[1] = (out[1].slice(0, 23) + '…'); break; }
  }
  return out.filter(Boolean);
}

/** Eigenes Musterbild 1200×900 (SVG → PNG). */
async function musterbild(ilan, nr) {
  const [bg, ink] = FARBEN[(ilan.id + nr) % FARBEN.length];
  const z = zeilen(ilan.baslik);
  const y0 = z.length > 1 ? 400 : 440;
  const titel = z.map((t, i) => `<text x="600" y="${y0 + i * 78}" text-anchor="middle" font-family="DejaVu Sans, sans-serif" font-size="62" font-weight="700" fill="${ink}">${xml(t)}</text>`).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="900" viewBox="0 0 1200 900">
  <rect width="1200" height="900" fill="${bg}"/>
  <rect x="90" y="120" width="1020" height="660" rx="44" fill="#ffffff" stroke="#E5E7EB" stroke-width="4"/>
  <rect x="470" y="200" width="260" height="70" rx="35" fill="#1F2937"/>
  <text x="600" y="247" text-anchor="middle" font-family="DejaVu Sans, sans-serif" font-size="34" font-weight="700" fill="#ffffff">ÖRNEK</text>
  ${titel}
  <text x="600" y="640" text-anchor="middle" font-family="DejaVu Sans, sans-serif" font-size="34" fill="#6B7280">Örnek görsel · gerçek ürün fotoğrafı değildir</text>
  <text x="600" y="700" text-anchor="middle" font-family="DejaVu Sans, sans-serif" font-size="30" fill="#9CA3AF">Fotoğraf ${nr + 1}</text>
</svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

const yerel = (url) => (url && url.startsWith('/uploads/') ? path.join(YUKLEME, url.slice('/uploads/'.length)) : null);

(async () => {
  const { rows } = await pool.query(
    `SELECT f.id, f.ilan_id, f.url, f.sira, f.orijinal_url, f.arka_plan_bekleyen_url, i.uuid, i.baslik, i.user_id
       FROM ilan_fotograflar f JOIN ilanlar i ON i.id = f.ilan_id JOIN users u ON u.id = i.user_id
      WHERE i.test_verisi AND u.test_verisi AND u.id <> ALL($1::int[])
      ORDER BY f.ilan_id, f.sira, f.id`, [KORUNAN]);
  const ilanlar = new Map();
  for (const r of rows) {
    if (!ilanlar.has(r.ilan_id)) ilanlar.set(r.ilan_id, { id: r.ilan_id, uuid: r.uuid, baslik: r.baslik, user_id: r.user_id, fotos: [] });
    ilanlar.get(r.ilan_id).fotos.push(r);
  }
  console.log(`${rows.length} Fotos in ${ilanlar.size} Muster-İlanlar (Konten: ${[...new Set(rows.map((r) => r.user_id))].join(', ')})`);
  if (!UYGULA) { console.log('Trockenlauf – nichts geändert. Mit --uygula ausführen.'); await pool.end(); return; }

  // Sicherung aller betroffenen Dateien (lokal vorhandene, inkl. _sm)
  const alt = [];
  for (const r of rows) for (const u of [r.url, r.orijinal_url, r.arka_plan_bekleyen_url]) {
    if (!u) continue;
    alt.push(u, bild.kleinUrl(u) || u);
  }
  const dateien = [...new Set(alt.map(yerel).filter((p) => p && fs.existsSync(p)))];
  const ziel = `/opt/_archiv/kapbeni-ornek-fotos-vor-fix23-${new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)}.tar.gz`;
  if (dateien.length) {
    const liste = `/tmp/ornek-fotos-${process.pid}.txt`;
    fs.writeFileSync(liste, dateien.map((p) => path.relative('/', p)).join('\n'));
    execFileSync('tar', ['-czf', ziel, '-C', '/', '-T', liste]);
    fs.unlinkSync(liste);
    console.log(`Sicherung: ${ziel} (${dateien.length} Dateien)`);
  }

  let n = 0;
  for (const il of ilanlar.values()) {
    const neu = [];
    for (let k = 0; k < il.fotos.length; k++) {
      const f = il.fotos[k];
      const v = await bild.bildVarianten(await musterbild(il, k));
      const lgUrl = `/uploads/ilanlar/${il.uuid}_ornek${f.id}_lg.webp`;
      fs.writeFileSync(yerel(lgUrl), v.lg);
      fs.writeFileSync(yerel(bild.kleinUrl(lgUrl)), v.sm);
      neu.push({ f, lgUrl });
    }
    const db = await pool.connect();
    try {
      await db.query('BEGIN');
      for (const { f, lgUrl } of neu) {
        await db.query(`UPDATE ilan_fotograflar SET url=$2, orijinal_url=NULL, arka_plan_at=NULL,
          arka_plan_bekleyen_url=NULL, arka_plan_bekleyen_at=NULL, sha256=NULL, dhash=NULL WHERE id=$1`, [f.id, lgUrl]);
      }
      await db.query('COMMIT');
    } catch (e) { await db.query('ROLLBACK'); throw e; } finally { db.release(); }
    // alte Dateien weg, sofern keine andere Zeile sie noch führt
    const weg = [];
    for (const { f } of neu) for (const u of [f.url, f.orijinal_url, f.arka_plan_bekleyen_url]) {
      if (!u || u.includes('_ornek')) continue;
      const { rows: x } = await pool.query(
        'SELECT 1 FROM ilan_fotograflar WHERE url=$1 OR orijinal_url=$1 OR arka_plan_bekleyen_url=$1 LIMIT 1', [u]);
      if (!x.length) weg.push(u, bild.kleinUrl(u) || u);
    }
    if (weg.length) await medyaDepo.sil(weg).catch((e) => console.error('[sil]', il.uuid, e.message));
    medyaDepo.spiegle(neu.flatMap(({ lgUrl }) => [lgUrl, bild.kleinUrl(lgUrl)]));
    await meiliSync.syncListing(il.uuid).catch(() => {});
    n += neu.length;
  }
  console.log(`Ersetzt: ${n} Fotos in ${ilanlar.size} İlanlar.`);
  // spiegle() arbeitet im Hintergrund – kurz warten, damit die R2-Uploads durchlaufen
  setTimeout(async () => { await pool.end(); process.exit(0); }, 8000);
})().catch(async (e) => { console.error(e); try { await pool.end(); } catch { /* egal */ } process.exit(1); });
