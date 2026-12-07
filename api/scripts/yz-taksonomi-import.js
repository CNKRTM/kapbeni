// ════════════════════════════════════════════════════════════════════════════
//  Import der YZ-Referenz-Taxonomie (Paket E, 07.12.2026)
//    node api/scripts/yz-taksonomi-import.js              Trockenlauf (zeigt nur Zahlen)
//    node api/scripts/yz-taksonomi-import.js --uygula     schreibt yz_taksonomi + yz_yasakli
//    node api/scripts/yz-taksonomi-import.js --uygula --guncelle   überschreibt auch vorhandene Referenzknoten
//  Quelle: api/data/yz-taksonomi-19.json (Felder dugumler[], yasakli[]). Vorhandene Knoten bleiben ohne
//  --guncelle unverändert (Admin-Änderungen gehen nicht verloren); Knoten mit kaynak='yz' werden nie überschrieben.
//  Zusätzliche Synonyme aus lib/yzTaksonomi.js (EK_ES_ANLAM) werden eingemischt.
//  canli_kategori_id wird gegen kategoriler geprüft (unbekannt → NULL + Hinweis).
// ════════════════════════════════════════════════════════════════════════════
require('dotenv').config({ path: '/etc/kapbeni.env' });
const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');
const { EK_ES_ANLAM } = require('../src/lib/yzTaksonomi');

const UYGULA = process.argv.includes('--uygula');
const GUNCELLE = process.argv.includes('--guncelle');
const DATEI = path.join(__dirname, '..', 'data', 'yz-taksonomi-19.json');

(async () => {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
  const d = JSON.parse(fs.readFileSync(DATEI, 'utf8'));
  const kat = new Set((await pool.query('SELECT id FROM kategoriler')).rows.map((r) => r.id));
  const dug = [...d.dugumler].sort((a, b) => a.ebene - b.ebene);
  let unbekannt = 0;
  for (const n of dug) if (n.canli_kategori_id && !kat.has(n.canli_kategori_id)) { unbekannt++; console.log('Live-ID unbekannt:', n.yol, n.canli_kategori_id); }
  console.log(`Knoten ${dug.length}, Verbotsgruppen ${d.yasakli.length}, unbekannte Live-IDs ${unbekannt}`);
  if (!UYGULA) { console.log('Trockenlauf – mit --uygula schreiben.'); await pool.end(); process.exit(0); }
  const c = await pool.connect();
  let neu = 0, akt = 0, gleich = 0;
  try {
    await c.query('BEGIN');
    const idVon = new Map((await c.query('SELECT id, yol FROM yz_taksonomi')).rows.map((r) => [r.yol, r.id]));
    for (const n of dug) {
      const ustYol = n.yol.includes(' > ') ? n.yol.split(' > ').slice(0, -1).join(' > ') : null;
      const ustId = ustYol ? idVon.get(ustYol) || null : null;
      const es = [...new Set([...(n.es_anlamlar || []), ...(EK_ES_ANLAM[n.slug] || [])].map((x) => String(x).trim()).filter(Boolean))];
      const canli = n.canli_kategori_id && kat.has(n.canli_kategori_id) ? n.canli_kategori_id : null;
      if (idVon.has(n.yol)) {
        if (!GUNCELLE) { gleich++; continue; }
        await c.query(`UPDATE yz_taksonomi SET ad=$2, slug=$3, ebene=$4, ust_id=$5, es_anlamlar=$6, ozellikler=$7, canli_kategori_id=$8, guncelleme=now()
                        WHERE yol=$1 AND kaynak='referans'`, [n.yol, n.ad, n.slug, n.ebene, ustId, es, n.ozellikler || [], canli]);
        akt++;
      } else {
        const r = await c.query(`INSERT INTO yz_taksonomi(yol, ad, slug, ebene, ust_id, es_anlamlar, ozellikler, canli_kategori_id, kaynak)
                                 VALUES($1,$2,$3,$4,$5,$6,$7,$8,'referans') RETURNING id`, [n.yol, n.ad, n.slug, n.ebene, ustId, es, n.ozellikler || [], canli]);
        idVon.set(n.yol, r.rows[0].id); neu++;
      }
    }
    let sira = 0;
    for (const y of d.yasakli) {
      await c.query(`INSERT INTO yz_yasakli(grup, ornekler, dayanak, sira) VALUES($1,$2,$3,$4)
                     ON CONFLICT (grup) DO UPDATE SET ornekler=EXCLUDED.ornekler, dayanak=EXCLUDED.dayanak, sira=EXCLUDED.sira`,
        [y.grup, y.ornekler || [], y.dayanak || null, sira++]);
    }
    await c.query('COMMIT');
  } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
  // Kontrolle: Kategorienamen, die die Verbotsprüfung auslösen würden (Fehlalarm-Gefahr)
  const { yukle, yasakliKontrol } = require('../src/lib/yzTaksonomi');
  const cc = await yukle();
  for (const x of (await pool.query('SELECT yol, ad FROM yz_taksonomi')).rows) {
    const g = yasakliKontrol(cc, x.ad); if (g) console.log(`Hinweis: Knoten „${x.yol}“ löst Verbotsgruppe „${g}“ aus`);
  }
  console.log(`neu ${neu}, aktualisiert ${akt}, unverändert ${gleich}`);
  await pool.end();
  process.exit(0);   // lib/yzTaksonomi hält einen eigenen Pool offen
})().catch((e) => { console.error(e.message); process.exit(1); });
