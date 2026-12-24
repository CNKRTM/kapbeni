// Burak 24.12.2026: überall destek@compendus.com. Erlaubt bleiben nur Testadressen (@test.kapbeni.com) und die SMS-Zeile „@kapbeni.com #123456“
// (kein Postfach, sondern die Web-Adresse für das automatische Ausfüllen des Codes).
const test = require('node:test'); const assert = require('node:assert'); const fs = require('fs'); const path = require('path');
const { pool, query: q } = require('../src/db/pool');
const ROOT = path.join(__dirname, '..', '..'); const RE = /[\w.+-]+@kapbeni\.com/gi;
test.after(() => pool.end());
test('Quelltext: keine Mailadresse mit @kapbeni.com', () => {
  const treffer = [];
  const lauf = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name);
    if (e.isDirectory()) { if (!['node_modules', 'arsiv', 'dist', 'vendor'].includes(e.name)) lauf(p); }
    else if (/\.(js|ts|tsx|html|json)$/.test(e.name)) for (const m of fs.readFileSync(p, 'utf8').match(RE) || []) treffer.push(p + ': ' + m); } };
  for (const d of ['api/src', 'admin', 'Kapbeni_Prod/src/src', 'Kapbeni_Prod/src/public']) lauf(path.join(ROOT, d));
  assert.deepStrictEqual(treffer, []);
});
test('Datenbank: Einstellungen, Hilfetexte und Mailversand', async () => {
  for (const s of ["SELECT 1 FROM site_ayarlari WHERE deger LIKE '%@kapbeni.com%'", "SELECT 1 FROM yardim_makaleleri WHERE icerik LIKE '%@kapbeni.com%'",
    "SELECT 1 FROM entegrasyon_ayarlari WHERE config::text LIKE '%@kapbeni.com%'"]) assert.strictEqual((await q(s)).rowCount, 0, s);
  const { rows } = await q("SELECT dil FROM yardim_makaleleri WHERE slug='destek-ulasim' AND icerik LIKE '%destek@compendus.com%'"); assert.strictEqual(rows.length, 7);
});
