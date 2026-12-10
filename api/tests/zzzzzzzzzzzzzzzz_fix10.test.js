// ════════════════════════════════════════════════════════════════════════════
//  Fix-Paket 10 (10.12.2026) – YZ-Modell zurück auf Opus (Burak: „bei Opus bleiben“)
//  - site_ayarlari.yz_bulut_model = claude-opus-5-5 (Migration 20261210_fix10_yz_model_opus, mit admin_log)
//  - kein Standard im Code und keine aktive Migrationsanweisung setzt das Modell wieder auf Haiku
//  - GET /api/yz/durum meldet Opus
//  Nur lesend, keine Testdaten, kein Claude-Aufruf.
// ════════════════════════════════════════════════════════════════════════════
require('dotenv').config({ path: '/etc/kapbeni.env' });
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { q, pool, api } = require('./_hilfe');

const ROOT = path.join(__dirname, '..', '..');
const lies = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');
const OPUS = 'claude-opus-5-5';

test.after(async () => { await pool.end(); });

test('Fix 10: Einstellung yz_bulut_model steht auf Opus, Rücknahme im admin_log', async () => {
  const { rows: [a] } = await q("SELECT deger FROM site_ayarlari WHERE anahtar='yz_bulut_model'");
  assert.strictEqual(a?.deger, OPUS);
  const { rows: [l] } = await q(`SELECT sonraki FROM admin_log WHERE hedef_id='yz_bulut_model' AND olay='yz.ayarlar'
                                  AND yol='sistem:migration 20261210_fix10_yz_model_opus' ORDER BY id DESC LIMIT 1`);
  assert.ok(l, 'admin_log-Eintrag der Migration fehlt');
  assert.strictEqual(l.sonraki.yz_bulut_model, OPUS);
});

test('Fix 10: Standards im Code sind Opus, keine aktive Haiku-Umstellung in Migrationen', () => {
  for (const [datei, muster] of [
    [['api', 'src', 'lib', 'yzBulut.js'], /a\.yz_bulut_model \|\| '([^']+)'/g],
    [['api', 'src', 'lib', 'yzKategori.js'], /a\.yz_bulut_model \|\| '([^']+)'/g],
    [['admin', 'public', 'index.html'], /a\.yz_bulut_model\|\|'([^']+)'/g],
  ]) {
    const treffer = [...lies(...datei).matchAll(muster)].map((m) => m[1]);
    assert.ok(treffer.length > 0, datei.join('/') + ': Standard nicht gefunden');
    for (const t of treffer) assert.strictEqual(t, OPUS, datei.join('/'));
  }
  const dir = path.join(ROOT, 'api', 'migrations');
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.sql'))) {
    const aktiv = fs.readFileSync(path.join(dir, f), 'utf8').split('\n').filter((z) => !/^\s*--/.test(z)).join('\n');
    assert.ok(!/yz_bulut_model[\s\S]{0,200}haiku|haiku[\s\S]{0,200}yz_bulut_model/i.test(aktiv), f + ' setzt yz_bulut_model auf Haiku');
  }
});

test('Fix 10: GET /api/yz/durum meldet Opus', async () => {
  const r = await api('GET', '/yz/durum');
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.body.model, OPUS);
});
