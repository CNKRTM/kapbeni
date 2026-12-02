// Stufe C3 (07, 02.12.2026): Vitrin/Slider-Admin, verbotene Begriffe, Bilder (21:9 + 4:5),
// Zeitraum in /api/slider, Rechte, Yeni-Etikett mit Ablauf. Nur Test-Admins; Test-Slides
// heißen „TEST-C3 …“ und werden entfernt, die geänderte Kategorie wird zurückgesetzt.
require('dotenv').config({ path: '/etc/kapbeni.env' });
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const jwt = require('jsonwebtoken');
const sharp = require('sharp');
const { api, q, pool } = require('./_hilfe');

const ADMIN = process.env.TEST_ADMIN || 'http://127.0.0.1:3002/admin/api';
const UP = process.env.UPLOAD_DIR || '/var/www/kapbeni/uploads';
let SUP, DES, katAlt;

async function sitzung(email) {
  const a = (await q('SELECT * FROM admin_users WHERE lower(email)=$1 AND test_verisi', [email])).rows[0];
  await q('UPDATE admin_users SET aktif=true WHERE id=$1 AND test_verisi', [a.id]);
  const sid = crypto.randomUUID();
  await q(`INSERT INTO admin_oturumlar(id,admin_id,ip,user_agent,bitis) VALUES($1,$2,'127.0.0.1','test',NOW()+interval '20 minutes')`, [sid, a.id]);
  return jwt.sign({ id: a.id, email: a.email, rol: a.rol, kaynak: 'admin', sid }, process.env.JWT_SECRET, { expiresIn: '20m' });
}
async function adm(method, pfad, token, { json, form } = {}) {
  const headers = { Authorization: 'Bearer ' + token };
  let body;
  if (form) body = form; else if (json !== undefined) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(json); }
  const r = await fetch(ADMIN + pfad, { method, headers, body });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
const formular = (o) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.append(k, v); return f; };

test.before(async () => {
  SUP = await sitzung('ui-test-admin@test.kapbeni.com');
  DES = await sitzung('destek-test@test.kapbeni.com');
  katAlt = (await q("SELECT id, yeni, yeni_bitis FROM kategoriler WHERE slug='emlak'")).rows[0];
});
test.after(async () => {
  try {
    const r = await q("DELETE FROM hero_slider WHERE baslik LIKE 'TEST-C3%' RETURNING gorsel_url");
    for (const x of r.rows) { const m = String(x.gorsel_url || '').match(/(slider_\d+_\d+)\.webp$/); if (m) for (const f of [m[1] + '.webp', m[1] + '_sm.webp']) fs.rmSync(path.join(UP, 'slider', f), { force: true }); }
    await q('UPDATE kategoriler SET yeni=$1, yeni_bitis=$2 WHERE id=$3', [katAlt.yeni, katAlt.yeni_bitis, katAlt.id]);
  } finally {
    await q(`UPDATE admin_oturumlar SET kapandi_at=NOW() WHERE kapandi_at IS NULL AND admin_id IN (SELECT id FROM admin_users WHERE test_verisi)`);
    await q('UPDATE admin_users SET aktif=false WHERE test_verisi');
    await pool.end();
  }
});

test('Verbotene Begriffe und ungültige Werte → 400; Destek ohne Vitrin-Recht → 403', async () => {
  for (const baslik of ['TEST-C3 Güvenli alışveriş', 'TEST-C3 Taksitle öde', 'TEST-C3 Sattım Gitti', 'TEST-C3 Türkiye\'nin en büyük pazarı']) {
    const r = await adm('POST', '/vitrin', SUP, { form: formular({ baslik }) });
    assert.strictEqual(r.status, 400, baslik); assert.ok(r.body.yasakli?.length, baslik);
  }
  assert.strictEqual((await adm('POST', '/vitrin', SUP, { form: formular({ baslik: 'TEST-C3 ok', cta_text: 'Hemen Al' }) })).status, 400);
  assert.strictEqual((await adm('POST', '/vitrin', SUP, { form: formular({ baslik: 'TEST-C3 ok', cta_link: 'https://evil.example' }) })).status, 400);
  assert.strictEqual((await adm('POST', '/vitrin', SUP, { form: formular({ baslik: '' }) })).status, 400);
  assert.strictEqual((await adm('POST', '/vitrin', SUP, { form: formular({ baslik: 'TEST-C3 ok', baslangic_tarihi: '2027-01-10', bitis_tarihi: '2027-01-01' }) })).status, 400);
  assert.strictEqual((await adm('GET', '/vitrin', DES)).status, 403);
  assert.strictEqual((await adm('POST', '/vitrin', DES, { form: formular({ baslik: 'TEST-C3 x' }) })).status, 403);
});

test('Anlegen mit Bild: WebP 1680×720 + 4:5, sichtbar in /api/slider, interne Felder nicht öffentlich', async () => {
  const bild = await sharp({ create: { width: 2400, height: 1600, channels: 3, background: '#2a9d8f' } }).jpeg().toBuffer();
  const f = formular({ baslik: 'TEST-C3 Vitrin', alt_baslik: 'Testmetin', cta_link: '/kategori/elektronik', aktif: 'true', ornek: 'true', aciklama_admin: 'intern' });
  f.append('gorsel', new Blob([bild], { type: 'image/jpeg' }), 'x.jpg');
  const r = await adm('POST', '/vitrin', SUP, { form: f });
  assert.strictEqual(r.status, 201, JSON.stringify(r.body));
  const s = (await q('SELECT * FROM hero_slider WHERE id=$1', [r.body.id])).rows[0];
  assert.match(s.gorsel_url, /^\/uploads\/slider\/slider_\d+_\d+\.webp$/);
  const lg = path.join(UP, s.gorsel_url.replace('/uploads/', '')), sm = lg.replace(/\.webp$/, '_sm.webp');
  const ml = await sharp(lg).metadata(), ms = await sharp(sm).metadata();
  assert.deepStrictEqual([ml.format, ml.width, ml.height], ['webp', 1680, 720]);
  assert.deepStrictEqual([ms.width, ms.height], [800, 1000]);
  const o = await api('GET', '/slider');
  const z = o.body.find((x) => x.id === s.id);
  assert.ok(z, 'in /api/slider'); assert.strictEqual(z.ornek, true);
  assert.strictEqual(z.aciklama_admin, undefined); assert.strictEqual(z.guncelleyen, undefined);
  for (const x of o.body) assert.ok(!/g[üu]ven|taksit|satt[ıi]m gitti|milyon|en büyük|hemen al/i.test(`${x.baslik} ${x.alt_baslik || ''} ${x.cta_text || ''}`), 'kein verbotener Begriff öffentlich');

  // Zeitraum in der Zukunft → nicht öffentlich
  const p = await adm('PUT', '/vitrin/' + s.id, SUP, { form: formular({ baslangic_tarihi: '2030-01-01' }) });
  assert.strictEqual(p.status, 200);
  assert.ok(!(await api('GET', '/slider')).body.some((x) => x.id === s.id), 'geplanter Slide nicht sichtbar');
  // Ausschalten
  await adm('PUT', '/vitrin/' + s.id, SUP, { form: formular({ baslangic_tarihi: '' }) });
  assert.strictEqual((await adm('PATCH', `/vitrin/${s.id}/aktif`, SUP, { json: { aktif: false } })).status, 200);
  assert.ok(!(await api('GET', '/slider')).body.some((x) => x.id === s.id));
  const log = (await q("SELECT count(*)::int n FROM admin_log WHERE hedef_tip='slider' AND hedef_id=$1", [String(s.id)])).rows[0].n;
  assert.ok(log >= 3, 'Änderungen protokolliert');
  // Löschen entfernt beide Dateien
  assert.strictEqual((await adm('DELETE', '/vitrin/' + s.id, SUP)).status, 200);
  assert.ok(!fs.existsSync(lg) && !fs.existsSync(sm));
});

test('Alter Slide mit verbotenem Text lässt sich nicht einschalten; Reihenfolge', async () => {
  const id = (await q("INSERT INTO hero_slider(baslik,alt_baslik,sira,aktif) VALUES('TEST-C3 Güvenle al','x',999,false) RETURNING id")).rows[0].id;
  const r = await adm('PATCH', `/vitrin/${id}/aktif`, SUP, { json: { aktif: true } });
  assert.strictEqual(r.status, 400); assert.ok(r.body.yasakli.includes('güven'));
  const l = (await adm('GET', '/vitrin', SUP)).body.slaytlar;
  const ids = l.map((x) => x.id);
  const neu = [id, ...ids.filter((x) => x !== id)];
  assert.strictEqual((await adm('POST', '/vitrin/sira', SUP, { json: { ids: neu } })).status, 200);
  assert.strictEqual((await adm('GET', '/vitrin', SUP)).body.slaytlar[0].id, id);
  assert.strictEqual((await adm('POST', '/vitrin/sira', SUP, { json: { ids } })).status, 200);   // zurück
  assert.deepStrictEqual((await adm('GET', '/vitrin', SUP)).body.slaytlar.map((x) => x.id), ids);
});

test('Yeni-Etikett: Schalter + Ablaufdatum wirken auf /api/kategoriler', async () => {
  const gestern = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  const morgen = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  const yeniVon = async () => (await api('GET', '/kategoriler')).body.find((k) => k.id === katAlt.id || k.slug === 'emlak')?.yeni;
  assert.strictEqual((await adm('PATCH', `/kategoriler/${katAlt.id}/yeni`, SUP, { json: { yeni: true, yeni_bitis: gestern } })).status, 200);
  assert.strictEqual(await yeniVon(), false, 'abgelaufen → kein Yeni');
  await adm('PATCH', `/kategoriler/${katAlt.id}/yeni`, SUP, { json: { yeni: true, yeni_bitis: morgen } });
  assert.strictEqual(await yeniVon(), true);
  assert.strictEqual((await adm('PATCH', `/kategoriler/${katAlt.id}/yeni`, SUP, { json: { yeni: true, yeni_bitis: 'morgen' } })).status, 400);
  assert.strictEqual((await adm('PATCH', `/kategoriler/${katAlt.id}/yeni`, DES, { json: { yeni: false } })).status, 403);
});
