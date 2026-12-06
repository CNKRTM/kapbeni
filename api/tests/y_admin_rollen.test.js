// Stufe C1 (07, 02.12.2026): Rollen, Rechtebaum, admin_log, Sicherheitsfixes.
// Nur Test-Admins (admin_users.test_verisi): ui-test-admin (Süper Admin), destek-test, muhasebe-test
// (angelegt über api/scripts/seed-test-admin.js). Sitzungen werden direkt angelegt (kein Passwort nötig,
// kein Login-Limit), danach geschlossen und die Konten wieder aktif=false.
require('dotenv').config({ path: '/etc/kapbeni.env' });
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const jwt = require('jsonwebtoken');
const { adminApi, q, pool } = require('./_hilfe');
const { routeYetki } = require('../../admin/yetki');

async function sitzung(email) {
  const a = (await q('SELECT * FROM admin_users WHERE lower(email)=$1 AND test_verisi', [email])).rows[0];
  if (!a) throw new Error('Test-Admin fehlt: ' + email + ' (node api/scripts/seed-test-admin.js)');
  await q('UPDATE admin_users SET aktif=true WHERE id=$1 AND test_verisi', [a.id]);
  const sid = crypto.randomUUID();
  await q(`INSERT INTO admin_oturumlar(id,admin_id,ip,user_agent,bitis) VALUES($1,$2,'127.0.0.1','test',NOW()+interval '20 minutes')`, [sid, a.id]);
  return { id: a.id, token: jwt.sign({ id: a.id, email: a.email, rol: a.rol, kaynak: 'admin', sid }, process.env.JWT_SECRET, { expiresIn: '20m' }) };
}
let SUP, DES, MUH;
test.before(async () => {
  SUP = await sitzung('ui-test-admin@test.kapbeni.com');
  DES = await sitzung('destek-test@test.kapbeni.com');
  MUH = await sitzung('muhasebe-test@test.kapbeni.com');
});
test.after(async () => {
  await q(`UPDATE admin_oturumlar SET kapandi_at=NOW() WHERE kapandi_at IS NULL AND admin_id IN (SELECT id FROM admin_users WHERE test_verisi)`);
  await q('UPDATE admin_users SET aktif=false WHERE test_verisi');
  await pool.end();
});

test('Bestand: alle echten Admins sind Süper Admin, niemand ausgesperrt', async () => {
  const { rows } = await q(`SELECT a.id, r.kod FROM admin_users a LEFT JOIN admin_roller r ON r.id=a.rol_id WHERE NOT a.test_verisi`);
  assert.ok(rows.length >= 1);
  for (const r of rows) assert.strictEqual(r.kod, 'super_admin', 'admin ' + r.id);
});

test('/ben liefert Rolle und Rechte aus der DB', async () => {
  let r = await adminApi('GET', '/ben', { token: DES.token });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.body.rol_kod, 'destek');
  assert.ok(r.body.yetkiler.includes('destek:duzenle'));
  assert.ok(!r.body.yetkiler.includes('personel:oku'));
  r = await adminApi('GET', '/ben', { token: SUP.token });
  assert.strictEqual(r.body.rol_kod, 'super_admin');
  assert.ok(r.body.yetkiler.includes('personel:sil'));
});

test('Destek: Kunden lesen ja, Personel/Paketler/Löschen nein; Sidebar-Zähler gefiltert', async () => {
  assert.strictEqual((await adminApi('GET', '/musteriler', { token: DES.token })).status, 200);
  assert.strictEqual((await adminApi('GET', '/support-tickets', { token: DES.token })).status, 200);
  assert.strictEqual((await adminApi('GET', '/personel', { token: DES.token })).status, 403);
  assert.strictEqual((await adminApi('GET', '/paketler', { token: DES.token })).status, 403);
  assert.strictEqual((await adminApi('PUT', '/roller/1/yetkiler', { token: DES.token, body: { yetkiler: [] } })).status, 403);
  assert.strictEqual((await adminApi('DELETE', '/ilanlar/00000000-0000-0000-0000-000000000000', { token: DES.token, body: { sebep: 'x' } })).status, 403);
  assert.strictEqual((await adminApi('POST', '/musteriler/KP-0000-0000000/askiya-al', { token: DES.token, body: { sebep: 'x' } })).status, 403);
  const z = await adminApi('GET', '/sidebar-sayac', { token: DES.token });
  assert.strictEqual(z.status, 200);
  assert.notStrictEqual(z.body.destek, null);
  const red = (await q(`SELECT count(*)::int n FROM admin_log WHERE admin_id=$1 AND olay='yetki.red' AND created_at > now()-interval '1 minute'`, [DES.id])).rows[0].n;
  assert.ok(red >= 3, 'abgewiesene Schreibversuche protokolliert');
});

test('Muhasebe: Paketler ja, Kunde sperren nein, Log nur Modul paketler', async () => {
  assert.strictEqual((await adminApi('GET', '/paketler', { token: MUH.token })).status, 200);
  assert.strictEqual((await adminApi('GET', '/support-tickets', { token: MUH.token })).status, 403);
  assert.strictEqual((await adminApi('POST', '/musteriler/KP-0000-0000000/askiya-al', { token: MUH.token, body: { sebep: 'x' } })).status, 403);
  const z = await adminApi('GET', '/sidebar-sayac', { token: MUH.token });
  assert.strictEqual(z.body.destek, null); assert.strictEqual(z.body.ilansikayet, null);
  const l = await adminApi('GET', '/log', { token: MUH.token });
  assert.strictEqual(l.status, 200);
  // seit Etappe 1/2 hat muhasebe auch finans (Sipariş, Fatura, İade)
  for (const x of l.body.kayitlar) assert.ok(['paketler', 'finans'].includes(x.modul), x.modul);
});

test('Rechteänderung wirkt ohne Neuanmeldung; Matrix wird wiederhergestellt', async () => {
  const rol = (await q("SELECT id FROM admin_roller WHERE kod='destek'")).rows[0].id;
  const vorher = (await q('SELECT modul||\':\'||aksiyon y FROM admin_rol_yetki WHERE rol_id=$1', [rol])).rows.map((x) => x.y);
  try {
    let r = await adminApi('PUT', `/roller/${rol}/yetkiler`, { token: SUP.token, body: { yetkiler: [...vorher, 'paketler:oku'] } });
    assert.strictEqual(r.status, 200);
    assert.strictEqual((await adminApi('GET', '/paketler', { token: DES.token })).status, 200, 'sofort wirksam');
    r = await adminApi('PUT', '/roller/' + (await q("SELECT id FROM admin_roller WHERE kod='super_admin'")).rows[0].id + '/yetkiler', { token: SUP.token, body: { yetkiler: [] } });
    assert.strictEqual(r.status, 400, 'Süper-Admin-Matrix fest');
  } finally {
    await adminApi('PUT', `/roller/${rol}/yetkiler`, { token: SUP.token, body: { yetkiler: vorher } });
  }
  assert.strictEqual((await adminApi('GET', '/paketler', { token: DES.token })).status, 403);
  const log = (await q(`SELECT count(*)::int n FROM admin_log WHERE admin_id=$1 AND olay='rol.yetkiler' AND created_at > now()-interval '1 minute'`, [SUP.id])).rows[0].n;
  assert.ok(log >= 2);
});

test('Personel-Schutz: eigene Rolle nicht, Destek darf Süper Admin nicht ändern', async () => {
  const des = (await q("SELECT id FROM admin_roller WHERE kod='destek'")).rows[0].id;
  let r = await adminApi('PUT', `/personel/${SUP.id}`, { token: SUP.token, body: { rol_id: des } });
  assert.strictEqual(r.status, 400);
  r = await adminApi('PUT', `/personel/${SUP.id}`, { token: SUP.token, body: { aktif: false } });
  assert.strictEqual(r.status, 400);
  r = await adminApi('PUT', `/personel/${SUP.id}`, { token: DES.token, body: { aktif: false } });
  assert.strictEqual(r.status, 403);
  // Systemrolle nicht löschbar
  r = await adminApi('DELETE', `/roller/${des}`, { token: SUP.token });
  assert.strictEqual(r.status, 400);
});

test('Auffangnetz: schreibende Anfrage ohne eigenen Eintrag landet in admin_log', async () => {
  const vor = (await q('SELECT COALESCE(max(id),0) m FROM admin_log')).rows[0].m;
  const r = await adminApi('PATCH', '/support-tickets/0', { token: DES.token, body: { durum: 'acik' } });
  assert.ok([200, 404].includes(r.status));
  await new Promise((ok) => setTimeout(ok, 300));
  const e = (await q('SELECT * FROM admin_log WHERE id>$1 AND admin_id=$2 ORDER BY id DESC LIMIT 1', [vor, DES.id])).rows[0];
  assert.ok(e, 'Eintrag vorhanden');
  assert.strictEqual(e.modul, 'destek');
  assert.ok(e.ip);
});

test('Sicherheit: Treuhand 410, Altendpunkte weg, WhatsApp maskiert, /audit parametrisiert, keine SQL-Texte', async () => {
  assert.strictEqual((await adminApi('POST', '/islemler/abc/onayla', { token: SUP.token })).status, 410);
  assert.strictEqual((await adminApi('GET', '/islemler?durum=x%27', { token: SUP.token })).status, 410);
  assert.strictEqual((await adminApi('PUT', '/kullanicilar/15/e-devlet', { token: SUP.token })).status, 404);
  assert.strictEqual((await adminApi('GET', '/users', { token: SUP.token })).status, 404);
  const w = await adminApi('GET', '/whatsapp-ayar', { token: SUP.token });
  assert.strictEqual(w.status, 200);
  assert.ok(!w.body.api_key || String(w.body.api_key).startsWith('••••'));
  const a = await adminApi('GET', "/audit?olay=x'%20OR%201=1--", { token: SUP.token });
  assert.strictEqual(a.status, 200);
  const k = await adminApi('PATCH', '/degerlendirme/abc', { token: SUP.token, body: { durum: 'x' } });
  assert.ok(!/syntax|invalid input|relation|column/i.test(JSON.stringify(k.body)), 'keine SQL-Fehlertexte');
});

test('Jede /admin/api-Route ist einem Modul zugeordnet (keine vergessene Route)', () => {
  const dir = path.join(__dirname, '..', '..', 'admin');
  const OEFFENTLICH = /^\/(giris|giris-yapilandirma|bau|sifre-unuttum|sifre-yenile|sifre-yenile\/kontrol|google\/baslat|google\/callback|api-durum|api-test|arsiv\/dosya\/.*)$/;
  const fehlt = [];
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.js'))) {
    const src = fs.readFileSync(path.join(dir, f), 'utf8');
    for (const m of src.matchAll(/app\.(get|post|put|patch|delete|all)\('\/admin\/api([^']*)'/g)) {
      const p = m[2].replace(/:[a-z]+(\([^)]*\))?/gi, 'x').replace(/\*$/, '') || '/';
      if (OEFFENTLICH.test(p)) continue;
      const ry = routeYetki(m[1].toUpperCase(), '/admin/api' + p);
      if (!ry.frei && !ry.modul && !ry.nurSuper) fehlt.push(f + ' ' + m[1] + ' ' + p);   // nurSuper: bewusst nur Süper Admin (yetki.js NUR_SUPER)
    }
  }
  assert.deepStrictEqual(fehlt, []);
});
