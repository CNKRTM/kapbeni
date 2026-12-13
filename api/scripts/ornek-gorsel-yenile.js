#!/usr/bin/env node
// ════════════════════════════════════════════════════════════════════════════
//  Fix 23 (13.12.2026): Fotos der Muster-İlanlar durch eigene Bilder ersetzen.
//
//  Anlass: Rechtscheck (uebergabe/27-recherche-import-kvkk-wettbewerb.md, Ampel 15). Einige Fotos der
//  Test-İlanlar sehen nach Hersteller- oder Webbildern aus (z. B. Makita), die Seed-Fotos stammen aus
//  einer Commons-Sammlung ohne vermerkte Urheber/Lizenz (seit Fix 25 aus dem Repo entfernt). Für keines ist die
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
const { pool } = require('../src/db/pool');
const bild = require('../src/lib/bild');
const medyaDepo = require('../src/lib/medyaDepo');
const meiliSync = require('../src/lib/meiliSync');
const ornekGorsel = require('../src/lib/ornekGorsel');

const UYGULA = process.argv.includes('--uygula');
const YUKLEME = '/var/www/kapbeni/uploads';
const KORUNAN = [1, 547, 548];

// Bild selbst kommt aus lib/ornekGorsel.js (seit Fix 25 gemeinsam mit allen Seed-Skripten)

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
      const v = await bild.bildVarianten(await ornekGorsel.musterbild(il.baslik, k, il.id));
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
