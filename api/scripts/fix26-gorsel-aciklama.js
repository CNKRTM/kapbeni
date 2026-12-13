#!/usr/bin/env node
// ════════════════════════════════════════════════════════════════════════════
//  Fix 26 (13.12.2026, GO Burak): Beschreibungen der Seed-İlanlar ehrlich machen.
//  29 Seed-İlanlar der Testkonten 71–78 und 367 tragen noch „Görsel: Wikimedia Commons.“, ihre Bilder sind
//  seit Fix 23 aber eigene ÖRNEK-Bilder. Der Satz wird durch ornekGorsel.ACIKLAMA_GORSEL ersetzt
//  („Görsel örnek görseldir, gerçek ürün fotoğrafı değildir.“), danach Meili für diese İlanlar neu.
//
//  Nur Testkonten (users.test_verisi) aus der festen Liste; KORUNAN (1, 547, 548) nie.
//  Aufruf (auf dem Server, /opt/kapbeni/api):
//    node scripts/fix26-gorsel-aciklama.js            → nur anzeigen (Trockenlauf)
//    node scripts/fix26-gorsel-aciklama.js --uygula   → ändern
// ════════════════════════════════════════════════════════════════════════════
require('dotenv').config({ path: '/etc/kapbeni.env' });
const { query, pool } = require('../src/db/pool');
const { KORUNAN, ACIKLAMA_GORSEL } = require('../src/lib/ornekGorsel');

const KONTEN = [71, 72, 73, 74, 75, 76, 77, 78, 367];
const ALT = 'Görsel: Wikimedia Commons.';
const UYGULA = process.argv.includes('--uygula');

async function main() {
  const konten = KONTEN.filter((id) => !KORUNAN.includes(id));
  const { rows } = await query(`SELECT i.id, i.uuid, i.user_id FROM ilanlar i JOIN users u ON u.id = i.user_id
    WHERE i.user_id = ANY($1) AND i.user_id <> ALL($2) AND u.test_verisi AND position($3 in i.aciklama) > 0
    ORDER BY i.user_id, i.id`, [konten, [...KORUNAN], ALT]);
  const jeKonto = {};
  for (const r of rows) jeKonto[r.user_id] = (jeKonto[r.user_id] || 0) + 1;
  console.log(`${rows.length} İlan(lar) mit „${ALT}“`, JSON.stringify(jeKonto));
  if (!UYGULA) { console.log('Trockenlauf – zum Ändern: --uygula'); return; }
  if (!rows.length) return;
  const ids = rows.map((r) => r.id);
  const { rowCount } = await query(`UPDATE ilanlar i SET aciklama = replace(i.aciklama, $2, $3)
    FROM users u WHERE u.id = i.user_id AND i.id = ANY($1) AND u.test_verisi AND i.user_id <> ALL($4)`,
    [ids, ALT, ACIKLAMA_GORSEL, [...KORUNAN]]);
  console.log(`${rowCount} geändert`);
  // Suchindex nachziehen (Meili hält die Beschreibung); Fehler hier ändern die DB nicht mehr
  try {
    const meili = require('../src/lib/meiliSync');
    for (const r of rows) await meili.syncListing(String(r.uuid)).catch((e) => console.warn('meili', r.id, e.message));
    console.log('Meili nachgezogen');
  } catch (e) { console.warn('Meili übersprungen:', e.message); }
}

main().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => pool.end());
