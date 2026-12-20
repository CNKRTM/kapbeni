// ════════════════════════════════════════════════════════════════════════════
//  Fix 30 (Burak 20.12.2026): echte Fotos für die Örnek-İlanlar + „Anzeigen ohne Bilder wegmachen“ (Punkt 9).
//  Der Test legt eigene İlanlar an (Konto 72, test_verisi=true, Titel „TEST fix30 …“) und räumt sie wieder weg.
//  Nie id 1, keine echten Kunden, keine Muster-İlanlar verändert.
// ════════════════════════════════════════════════════════════════════════════
require('dotenv').config({ path: '/etc/kapbeni.env' });
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { q, pool } = require('./_hilfe');
const o = require('../src/lib/oeffentlich');

const SATICI = 72;
const ROOT = path.join(__dirname, '..', '..');
const angelegt = [];

async function ilan(ad, url, { test_verisi = true, ornek = false } = {}) {
  const { rows: [k] } = await q(`SELECT id FROM kategoriler WHERE slug='elektronik'`);
  const { rows: [r] } = await q(`INSERT INTO ilanlar(user_id, kategori_id, baslik, aciklama, fiyat, sehir, ilan_durum, yayin_durum, test_verisi, ornek_vitrin)
    VALUES($1,$2,$3,'TEST fix30',1000,'Ankara','aktif','canli',$4,$5) RETURNING id`, [SATICI, k.id, 'TEST fix30 ' + ad, test_verisi, ornek]);
  if (url) await q('INSERT INTO ilan_fotograflar(ilan_id,url,sira,ana_foto) VALUES($1,$2,0,true)', [r.id, url]);
  angelegt.push(r.id);
  return r.id;
}
const inListe = async (id) => (await q(`SELECT 1 FROM ilanlar i WHERE i.id=$1 ${o.listeSql('i')}`, [id])).rows.length === 1;

test.after(async () => {
  if (angelegt.length) await q('DELETE FROM ilanlar WHERE id = ANY($1) AND test_verisi IS NOT NULL AND baslik LIKE $2', [angelegt, 'TEST fix30 %']);
  await pool.end();
});

test('Punkt 9: Test-/Örnek-İlanlar nur mit echtem Foto in Listen, echte İlanlar immer', async () => {
  const platz = await ilan('platzhalter', '/uploads/ilanlar/x_ornek1_lg.webp', { ornek: true });
  const ohne = await ilan('ohne foto', null);
  const echtFoto = await ilan('fix30 foto', '/uploads/ilanlar/x_ornekfoto1_lg.webp', { ornek: true });
  const neutral = await ilan('neutral', 'https://example.invalid/test.jpg');
  assert.strictEqual(await inListe(platz), false, 'nur ÖRNEK-Platzhalter → ausgeblendet');
  assert.strictEqual(await inListe(ohne), false, 'ohne Foto → ausgeblendet');
  assert.strictEqual(await inListe(echtFoto), true, '_ornekfoto zählt als echtes Foto');
  assert.strictEqual(await inListe(neutral), true);
  // Platzhalter + echtes Foto → sichtbar
  await q("INSERT INTO ilan_fotograflar(ilan_id,url,sira,ana_foto) VALUES($1,'https://example.invalid/b.jpg',1,false)", [platz]);
  assert.strictEqual(await inListe(platz), true);
  // Echte İlan (test_verisi=false) bleibt ohne Foto sichtbar (Regel „İlanlar immer sichtbar“)
  const echt = await ilan('echt', null, { test_verisi: false });
  assert.strictEqual(await inListe(echt), true);
});

test('Fix 30: Fotos der Muster-İlanlar sind in BILDQUELLEN.md mit Quelle belegt, Skript ohne Fremdquellen', async () => {
  const quellen = fs.readFileSync(path.join(ROOT, 'Kapbeni_Prod', 'src', 'BILDQUELLEN.md'), 'utf8');
  assert.match(quellen, /## Örnek-İlan-Fotos \(Fix 30\)/);
  const { rows } = await q(`SELECT f.url FROM ilan_fotograflar f JOIN ilanlar i ON i.id=f.ilan_id
    WHERE i.ornek_vitrin AND f.url ~ '_ornekfoto[0-9]+_lg[.]webp$' AND i.id <> ALL($1::int[])`, [angelegt]);
  for (const r of rows) assert.ok(quellen.includes('`' + path.basename(r.url) + '`'), r.url);
  const skript = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'ornek-foto-unsplash.js'), 'utf8');
  assert.match(skript, /const KORUNAN = \[1, 547, 548\]/);
  assert.match(skript, /--zeigen/);
  assert.match(skript, /\/opt\/_archiv\//);
});
