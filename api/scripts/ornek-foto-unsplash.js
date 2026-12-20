#!/usr/bin/env node
// ════════════════════════════════════════════════════════════════════════════
//  Fix 30 (20.12.2026): echte, frei lizenzierte Fotos für die Örnek-İlanlar.
//
//  Anlass: Burak – die ÖRNEK-Platzhalter aus Fix 23 wirken leer. Jede Örnek-İlan bekommt 1–3 passende
//  Fotos mit belegter Herkunft und freier Lizenz, dazu einen glaubwürdigen Titel, eine kurze Beschreibung
//  und einen plausiblen Preis. Quelle, Fotoseite, Fotograf/Urheber und Lizenz jedes Fotos stehen in
//  Kapbeni_Prod/src/BILDQUELLEN.md (Abschnitt „Örnek-İlan-Fotos (Fix 30)“).
//
//  Die Fotos und ihre Angaben liegen NICHT im Repo, sondern auf dem Server:
//    /var/lib/kapbeni/ornek-fotos-fix30/manifest.json   (je İlan: id, uuid, Titel, Preis, Text, Fotos)
//    /var/lib/kapbeni/ornek-fotos-fix30/<datei>.jpg       (Arbeitsgröße, unverändert wie geladen)
//  Jedes Foto trägt unten eine kleine Quellenzeile auf halbdurchsichtigem Streifen (Text aus dem Manifest):
//  _lg mit Quelle und Urheber (ggf. Lizenz), _sm in Kurzform. Danach der normale Bildweg bild.bildVarianten
//  (_lg 1200 px mit Kap-Beni-Zeichen, _sm 480 px ohne Zeichen).
//
//  Betroffen sind nur İlanlar mit ilanlar.test_verisi UND users.test_verisi. Die Konten 1, 547 und 548
//  sind immer ausgeschlossen (feste Regel), Wegwerf-İlanlar der Tests (Titel „TEST-% Agent bitte ignorieren“)
//  ebenso. Das Örnek-Etikett (test_verisi, ornek_vitrin) wird nicht angefasst.
//
//  Aufruf:  node api/scripts/<dieses Skript> --zeigen   → Trockenlauf (Standard, zeigt nur an)
//           node api/scripts/<dieses Skript> --uygula   → ersetzt (vorher Sicherung per tar nach /opt/_archiv)
//
//  Dateinamen: /uploads/ilanlar/<uuid>_ornekfoto<n>_lg.webp (+ _sm). Der Fix-23-Test erkennt sie daran
//  und daran, dass sie in BILDQUELLEN.md stehen.
// ════════════════════════════════════════════════════════════════════════════
require('dotenv').config({ path: '/etc/kapbeni.env' });
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const { execFileSync } = require('child_process');
const { pool } = require('../src/db/pool');
const bild = require('../src/lib/bild');
const medyaDepo = require('../src/lib/medyaDepo');
const meiliSync = require('../src/lib/meiliSync');

const UYGULA = process.argv.includes('--uygula');
const ORDNER = '/var/lib/kapbeni/ornek-fotos-fix30';
const YUKLEME = '/var/www/kapbeni/uploads';
const KORUNAN = [1, 547, 548];

const yerel = (url) => (url && url.startsWith('/uploads/') ? path.join(YUKLEME, url.slice('/uploads/'.length)) : null);
const xml = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Foto auf Kante skalieren und unten die Quellenzeile einsetzen (Streifen über die ganze Breite). */
async function mitQuelle(datei, kante, text, schrift) {
  // Sehr breite Fotos mittig auf höchstens 3:2 beschneiden – sonst passt das gedrehte Kap-Beni-Zeichen
  // aus bild.js nicht ins Bild („Image to composite must have same dimensions or smaller“)
  let quelle = await sharp(datei).rotate().toBuffer();
  const m0 = await sharp(quelle).metadata();
  if (m0.width / m0.height > 1.5) {
    const w = Math.round(m0.height * 1.5);
    quelle = await sharp(quelle).extract({ left: Math.round((m0.width - w) / 2), top: 0, width: w, height: m0.height }).toBuffer();
  }
  const skaliert = await sharp(quelle)
    .resize(kante, kante, { fit: 'inside', withoutEnlargement: true }).png().toBuffer();
  const { width: b, height: h } = await sharp(skaliert).metadata();
  const hs = Math.round(schrift * 1.7);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${b}" height="${hs}">
    <rect width="${b}" height="${hs}" fill="#000" fill-opacity="0.45"/>
    <text x="${b - Math.round(schrift * 0.6)}" y="${Math.round(hs * 0.7)}" text-anchor="end"
      font-family="DejaVu Sans, sans-serif" font-size="${schrift}" fill="#fff">${xml(text)}</text></svg>`;
  return sharp(skaliert).composite([{ input: Buffer.from(svg), left: 0, top: h - hs }]).png().toBuffer();
}

/** _lg und _sm getrennt aus dem Foto, beide über bild.bildVarianten (gleicher Weg wie Uploads). */
async function varianten(datei, foto) {
  const a = bild.VARIANTEN_STANDARD;
  const lg = (await bild.bildVarianten(await mitQuelle(datei, a.lg_px, foto.satir_lg, 12))).lg;
  const sm = (await bild.bildVarianten(await mitQuelle(datei, a.sm_px, foto.satir_sm, 11))).sm;
  return { lg, sm };
}

(async () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ORDNER, 'manifest.json'), 'utf8'));
  const ids = manifest.map((m) => m.id);
  const { rows: ilanRows } = await pool.query(
    `SELECT i.id, i.uuid, i.baslik, i.fiyat, i.aciklama, i.user_id
       FROM ilanlar i JOIN users u ON u.id = i.user_id
      WHERE i.id = ANY($1::int[]) AND i.test_verisi AND u.test_verisi AND u.id <> ALL($2::int[])
        AND i.baslik NOT ILIKE 'TEST-%Agent bitte ignorieren%'`, [ids, KORUNAN]);
  const db = new Map(ilanRows.map((r) => [r.id, r]));
  const { rows: fotoRows } = await pool.query(
    `SELECT id, ilan_id, url, sira, orijinal_url, arka_plan_bekleyen_url FROM ilan_fotograflar
      WHERE ilan_id = ANY($1::int[]) ORDER BY ilan_id, sira, id`, [[...db.keys()]]);
  const fotosVon = (id) => fotoRows.filter((f) => f.ilan_id === id);

  // Prüfen: jede Manifest-Zeile passt zu einer erlaubten İlan, jede Fotodatei ist da
  const plan = [];
  for (const m of manifest) {
    const il = db.get(m.id);
    if (!il || il.uuid !== m.uuid) { console.log(`ÜBERSPRUNGEN ${m.id}: nicht erlaubt oder uuid abweichend`); continue; }
    for (const f of m.fotos) if (!fs.existsSync(path.join(ORDNER, f.dosya))) throw new Error(`Foto fehlt: ${f.dosya}`);
    plan.push({ m, il, alt: fotosVon(m.id) });
    const preis = m.fiyat != null && Number(m.fiyat) !== Number(il.fiyat) ? ` | Preis ${Number(il.fiyat)} → ${m.fiyat}` : '';
    const titel = m.baslik && m.baslik !== il.baslik ? `„${il.baslik}“ → „${m.baslik}“` : `„${il.baslik}“ (bleibt)`;
    console.log(`${m.id}: ${titel}${preis} | Fotos ${fotosVon(m.id).length} → ${m.fotos.length}`);
  }
  console.log(`${plan.length} İlanlar, ${plan.reduce((s, p) => s + p.m.fotos.length, 0)} neue Fotos`);
  if (!UYGULA) { console.log('Trockenlauf – nichts geändert. Mit --uygula ausführen.'); await pool.end(); return; }

  // Sicherung: alte Dateien (inkl. _sm) und alte Zeilen als JSON
  const stempel = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
  const ziel = `/opt/_archiv/kapbeni-ornek-fotos-vor-fix30-${stempel}.tar.gz`;
  const zeilenDatei = `/tmp/fix30-alt-zeilen-${stempel}.json`;
  fs.writeFileSync(zeilenDatei, JSON.stringify({ ilanlar: plan.map((p) => p.il), fotos: plan.flatMap((p) => p.alt) }, null, 1));
  const alt = [];
  for (const p of plan) for (const r of p.alt) for (const u of [r.url, r.orijinal_url, r.arka_plan_bekleyen_url]) if (u) alt.push(u, bild.kleinUrl(u) || u);
  const dateien = [...new Set(alt.map(yerel).filter((x) => x && fs.existsSync(x)))];
  const liste = `/tmp/fix30-liste-${process.pid}.txt`;
  fs.writeFileSync(liste, [...dateien, zeilenDatei].map((x) => path.relative('/', x)).join('\n'));
  execFileSync('tar', ['-czf', ziel, '-C', '/', '-T', liste]);
  fs.unlinkSync(liste); fs.unlinkSync(zeilenDatei);
  console.log(`Sicherung: ${ziel} (${dateien.length} Dateien + Zeilen)`);

  let n = 0;
  for (const { m, il, alt: altFotos } of plan) {
    const neu = [];
    for (let k = 0; k < m.fotos.length; k++) {
      const v = await varianten(path.join(ORDNER, m.fotos[k].dosya), m.fotos[k]);
      const lgUrl = `/uploads/ilanlar/${il.uuid}_ornekfoto${k + 1}_lg.webp`;
      fs.writeFileSync(yerel(lgUrl), v.lg);
      fs.writeFileSync(yerel(bild.kleinUrl(lgUrl)), v.sm);
      neu.push(lgUrl);
    }
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      await c.query(`UPDATE ilanlar SET baslik=COALESCE($2, baslik), aciklama=COALESCE($3, aciklama),
        fiyat=COALESCE($4, fiyat) WHERE id=$1 AND test_verisi`, [il.id, m.baslik || null, m.aciklama || null, m.fiyat ?? null]);
      // vorhandene Zeilen der Reihe nach umstellen, fehlende anlegen, überzählige entfernen
      for (let k = 0; k < neu.length; k++) {
        if (altFotos[k]) {
          await c.query(`UPDATE ilan_fotograflar SET url=$2, sira=$3, ana_foto=$4, orijinal_url=NULL, arka_plan_at=NULL,
            arka_plan_bekleyen_url=NULL, arka_plan_bekleyen_at=NULL, sha256=NULL, dhash=NULL WHERE id=$1`, [altFotos[k].id, neu[k], k, k === 0]);
        } else {
          await c.query('INSERT INTO ilan_fotograflar(ilan_id, url, sira, ana_foto) VALUES ($1,$2,$3,$4)', [il.id, neu[k], k, k === 0]);
        }
      }
      for (const r of altFotos.slice(neu.length)) await c.query('DELETE FROM ilan_fotograflar WHERE id=$1', [r.id]);
      await c.query('COMMIT');
    } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
    // alte Dateien weg, sofern keine Zeile sie noch führt (lokal + R2)
    const weg = [];
    for (const r of altFotos) for (const u of [r.url, r.orijinal_url, r.arka_plan_bekleyen_url]) {
      if (!u || neu.includes(u)) continue;
      const { rows: x } = await pool.query(
        'SELECT 1 FROM ilan_fotograflar WHERE url=$1 OR orijinal_url=$1 OR arka_plan_bekleyen_url=$1 LIMIT 1', [u]);
      if (!x.length) weg.push(u, bild.kleinUrl(u) || u);
    }
    if (weg.length) await medyaDepo.sil(weg).catch((e) => console.error('[sil]', il.uuid, e.message));
    medyaDepo.spiegle(neu.flatMap((u) => [u, bild.kleinUrl(u)]));
    await meiliSync.syncListing(il.uuid).catch(() => {});
    n += neu.length;
    console.log(`ok ${il.id} (${neu.length})`);
  }
  console.log(`Ersetzt: ${n} Fotos in ${plan.length} İlanlar.`);
  // spiegle() arbeitet im Hintergrund – kurz warten, damit die R2-Uploads durchlaufen
  setTimeout(async () => { await pool.end(); process.exit(0); }, 8000);
})().catch(async (e) => { console.error(e); try { await pool.end(); } catch { /* egal */ } process.exit(1); });
