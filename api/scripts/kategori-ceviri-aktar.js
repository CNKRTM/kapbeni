// ════════════════════════════════════════════════════════════════════════════
//  P9 Kategorien (08.12.2026): statische Katalog-Übersetzungen in die DB übernehmen.
//    node api/scripts/kategori-ceviri-aktar.js            Trockenlauf (zählt nur)
//    node api/scripts/kategori-ceviri-aktar.js --uygula   schreiben
//  Quelle: Kapbeni_Prod/src/src/i18n/<dil>/katalog.ts (Schlüssel = türkischer DB-Text).
//  Ziel:   kategoriler.ceviriler (Name) und kategori_ozellik_tanimlari.ceviriler (Etikett).
//    node api/scripts/kategori-ceviri-aktar.js --uygula --yz   zusätzlich: was danach noch fehlt, per Claude
//                                                               (ai.kategoriCevir) übersetzen (Prüfung danach im Admin)
//  Füllt NUR fehlende Sprachen; vorhandene DB-Werte (Admin, YZ) bleiben unverändert.
//  Danach ist die DB die eine Quelle: der Admin zeigt und pflegt alle 7 Sprachen.
//  Die Sprachdateien bleiben als Rückfall bestehen (nichts gelöscht).
// ════════════════════════════════════════════════════════════════════════════
require('dotenv').config({ path: '/etc/kapbeni.env' });
const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');

const UYGULA = process.argv.includes('--uygula');
const YZ = process.argv.includes('--yz');
const DILLER = ['de', 'en', 'ar', 'ru', 'uk', 'az'];
const ORDNER = path.join(__dirname, '..', '..', 'Kapbeni_Prod', 'src', 'src', 'i18n');
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 2 });

// Zeilen der Form  'Schlüssel': 'Wert',  (einfache Anführungszeichen, \' maskiert)
function katalogLesen(dil) {
  const text = fs.readFileSync(path.join(ORDNER, dil, 'katalog.ts'), 'utf8');
  const re = /^\s*'((?:[^'\\]|\\.)*)'\s*:\s*'((?:[^'\\]|\\.)*)'\s*,?\s*$/gm;
  const ent = (s) => s.replace(/\\(.)/g, '$1');
  const out = new Map();
  let m;
  while ((m = re.exec(text))) out.set(ent(m[1]), ent(m[2]));
  return out;
}

(async () => {
  const kat = Object.fromEntries(DILLER.map((d) => [d, katalogLesen(d)]));
  console.log('Katalog-Einträge:', DILLER.map((d) => `${d}=${kat[d].size}`).join(' '));
  const ergebnis = {};
  const ai = YZ ? require('../src/services/ai.service') : null;
  const YOL = {
    kategoriler: `SELECT k.id, k.ad AS tr, k.ceviriler, concat_ws(' › ', k3.ad, k2.ad) AS yol FROM kategoriler k
      LEFT JOIN kategoriler k2 ON k2.id=COALESCE(k.parent_id, k.ust_id) LEFT JOIN kategoriler k3 ON k3.id=COALESCE(k2.parent_id, k2.ust_id) ORDER BY k.id`,
    kategori_ozellik_tanimlari: `SELECT t.id, t.etiket AS tr, t.ceviriler, 'Özellik alanı, kategori: ' || COALESCE(k.ad,'') AS yol
      FROM kategori_ozellik_tanimlari t LEFT JOIN kategoriler k ON k.id=t.kategori_id ORDER BY t.id`,
  };
  for (const tabelle of ['kategoriler', 'kategori_ozellik_tanimlari']) {
    const { rows } = await pool.query(YOL[tabelle]);
    let geaendert = 0, vollstaendig = 0, ohne = 0, yz = 0;
    for (const r of rows) {
      const alt = r.ceviriler && typeof r.ceviriler === 'object' ? r.ceviriler : {};
      const neu = { ...alt };
      for (const d of DILLER) if (!(typeof neu[d] === 'string' && neu[d].trim()) && kat[d].get(r.tr)) neu[d] = kat[d].get(r.tr);
      if (ai && UYGULA && DILLER.some((d) => !(typeof neu[d] === 'string' && neu[d].trim()))) {
        const c = await ai.kategoriCevir(r.tr, r.yol || '').catch(() => null);
        if (c) { for (const d of DILLER) if (!(typeof neu[d] === 'string' && neu[d].trim()) && c[d]) neu[d] = c[d]; yz++; }
      }
      const anzahl = DILLER.filter((d) => typeof neu[d] === 'string' && neu[d].trim()).length;
      if (anzahl === DILLER.length) vollstaendig++;
      if (!anzahl) ohne++;
      if (JSON.stringify(neu) !== JSON.stringify(alt) && anzahl) {
        geaendert++;
        if (UYGULA) await pool.query(`UPDATE ${tabelle} SET ceviriler=$1 WHERE id=$2`, [JSON.stringify(neu), r.id]);
      }
    }
    ergebnis[tabelle] = { gesamt: rows.length, geaendert, vollstaendig, ohne_uebersetzung: ohne, yz };
  }
  console.log(UYGULA ? 'GESCHRIEBEN' : 'TROCKENLAUF (mit --uygula schreiben)', JSON.stringify(ergebnis));
  await pool.end();
  process.exit(0);   // ai.service hält eigene Verbindungen offen
})().catch((e) => { console.error(e.message); process.exit(1); });
