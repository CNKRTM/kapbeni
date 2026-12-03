// Yedekleme (Y0–Y8): Lebenszyklus
// (GFS über Monats-/Jahresgrenzen, Löschvoraussetzung mit Negativkontrolle), Routenrechte,
// „aktif=false → Skripte tun nichts“. Eigene Daten (test_verisi / Präfix zzzz-test-), räumt auf.
// NAS wird hier bewusst NICHT verbunden (erst mit eigener Kap-Beni-NAS), nur reine Prüfungen.
// Seit 03.12.2026 ist das NAS das einzige Fernziel; R2 als Sicherungsziel ist entfallen (Tests dafür ersetzt).
require('dotenv').config({ path: '/etc/kapbeni.env' });
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const jwt = require('jsonwebtoken');
const { adminApi, q, pool } = require('./_hilfe');
const { routeYetki } = require('../../admin/yetki');
const nas = require('../src/lib/nasYedek');
const yasam = require('../../ops/yedekleme/yasam');

const OPS = path.join(__dirname, '..', '..', 'ops', 'yedekleme');
const sha = (d) => crypto.createHash('sha256').update(d).digest('hex');
const ONEK = `zzzz-test-${Date.now()}`;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-yedek-test-'));

async function sitzung(email) {
  const a = (await q('SELECT * FROM admin_users WHERE lower(email)=$1 AND test_verisi', [email])).rows[0];
  if (!a) throw new Error('Test-Admin fehlt: ' + email);
  await q('UPDATE admin_users SET aktif=true WHERE id=$1 AND test_verisi', [a.id]);
  const sid = crypto.randomUUID();
  await q(`INSERT INTO admin_oturumlar(id,admin_id,ip,user_agent,bitis) VALUES($1,$2,'127.0.0.1','test',NOW()+interval '20 minutes')`, [sid, a.id]);
  return { id: a.id, rolId: a.rol_id, token: jwt.sign({ id: a.id, email: a.email, rol: a.rol, kaynak: 'admin', sid }, process.env.JWT_SECRET, { expiresIn: '20m' }) };
}
let SUP, DES, MOD;
test.before(async () => {
  SUP = await sitzung('ui-test-admin@test.kapbeni.com');
  DES = await sitzung('destek-test@test.kapbeni.com');
  MOD = await sitzung('moderator-test@test.kapbeni.com');
});
test.after(async () => {
  await q(`DELETE FROM yedek_dosyalari WHERE test_verisi AND yol LIKE $1`, [ONEK + '%']);
  await q(`DELETE FROM admin_rol_yetki WHERE modul='yedekleme' AND rol_id IN (SELECT rol_id FROM admin_users WHERE test_verisi AND rol_id IS NOT NULL) AND rol_id <> (SELECT id FROM admin_roller WHERE kod='super_admin')`);
  await q(`UPDATE admin_oturumlar SET kapandi_at=NOW() WHERE kapandi_at IS NULL AND admin_id IN (SELECT id FROM admin_users WHERE test_verisi)`);
  await q('UPDATE admin_users SET aktif=false WHERE test_verisi');
  fs.rmSync(TMP, { recursive: true, force: true });
  await pool.end(); await require('../src/lib/entegrasyon').kapat().catch(() => {});
});

// ── Nur NAS als Fernziel ───────────────────────────────────────────────────
test('Ziele: nur NAS, kein R2 (Integration, Helfer, Modul)', async () => {
  const ent = require('../src/lib/entegrasyon');
  assert.strictEqual(ent.tanim('r2_yedek'), undefined, 'Integration r2_yedek entfernt');
  assert.ok(ent.tanim('nas_yedek'), 'nas_yedek bleibt');
  assert.ok(ent.tanim('r2'), 'R2 für Medien bleibt');
  assert.throws(() => require.resolve('../src/lib/yedekDepo'), 'yedekDepo.js entfernt');
  const cli = require('../../ops/yedekleme/yedek-cli');
  assert.deepStrictEqual(Object.keys(await cli.hedefler()), ['nas']);
  const f = path.join(TMP, 'sha.bin'); fs.writeFileSync(f, 'kapbeni-' + ONEK);
  assert.strictEqual(await nas.dosyaSha(f), sha(fs.readFileSync(f)));
  const env = spawnSync(process.execPath, [path.join(OPS, 'yedek-cli.js'), 'hedefler-env'], { encoding: 'utf8', timeout: 30000 });
  assert.strictEqual(env.status, 0, env.stderr); assert.strictEqual(env.stdout.trim(), 'NAS_AKTIF=0');
});
test('NAS: nur Pfadprüfung (keine Verbindung)', () => {
  assert.throws(() => nas.relGuvenli('../x'));
  assert.throws(() => nas.relGuvenli('a;rm -rf /'));
  assert.strictEqual(nas.relGuvenli('full/2026/12/04/x.enc'), 'full/2026/12/04/x.enc');
});

// ── Lebenszyklus ────────────────────────────────────────────────────────────
test('archivDatum/duvarSaati: Schreibweisen, ungültige Daten, Jahreswechsel Istanbul', () => {
  const iso = (d) => d.toISOString().slice(0, 16);
  assert.strictEqual(iso(yasam.archivDatum('kapbeni-gece-2026-12-04-0530.tar.zst.enc')), '2026-12-04T05:30');
  assert.strictEqual(iso(yasam.archivDatum('kapbeni-taban-2026-12-04-05-30.tar.enc')), '2026-12-04T05:30');
  assert.strictEqual(iso(yasam.archivDatum('kapbeni-freeze-x-20261204-053012.tar.zst.enc')), '2026-12-04T05:30');
  assert.strictEqual(yasam.archivDatum('kapbeni-gece-2026-02-30-0530.enc'), null);
  assert.strictEqual(yasam.archivDatum('ohne-datum.enc'), null);
  assert.strictEqual(iso(yasam.duvarSaati(new Date('2026-12-31T21:30:00Z'))), '2027-01-01T00:30');
  assert.strictEqual(yasam.anahtar.hafta(new Date(Date.UTC(2027, 0, 1))), '2026-W53');
  assert.strictEqual(yasam.anahtar.hafta(new Date(Date.UTC(2027, 0, 4))), '2027-W01');
});
test('GFS über Monats- und Jahresgrenzen', () => {
  const archive = [];
  for (let t = Date.UTC(2025, 10, 15, 5, 30); t <= Date.UTC(2027, 0, 10, 5, 30); t += 864e5) archive.push({ ad: new Date(t).toISOString().slice(0, 10), datum: new Date(t) });
  const g = yasam.gfsPlan(archive, { gunluk: 7, haftalik: 4, aylik: 3, yillik: 2 });
  const soll = ['2027-01-10', '2027-01-09', '2027-01-08', '2027-01-07', '2027-01-06', '2027-01-05', '2027-01-04', '2027-01-03', '2026-12-27', '2026-12-20', '2026-12-31', '2026-11-30'];
  assert.deepStrictEqual([...g.tut.keys()].sort(), soll.sort());
  assert.match(g.tut.get('2026-12-31'), /aylık 2026-12/);
  assert.match(g.tut.get('2027-01-03'), /haftalık 2026-W53/);
  assert.strictEqual(g.sil.length, archive.length - soll.length);
});
test('Plan: lokal nur mit bewiesenem Zwilling frei, fern nie automatisch', () => {
  const jetzt = new Date('2026-12-10T06:00:00Z');
  const z = (id, hedef, tag, shaW, dog = true) => ({ id, hedef, tur: 'full', yol: `full/2026/12/${tag}/kapbeni-gece-2026-12-${tag}-0530.tar.zst.enc`, boyut: 10, sha256: shaW, mtime: null, dogrulandi_at: dog ? jetzt : null });
  const d = [z(1, 'yerel', '09', 'a9'), z(2, 'yerel', '08', 'a8'), z(3, 'yerel', '07', 'a7'), z(4, 'yerel', '06', 'a6'), z(5, 'yerel', '05', 'a5'),
    z(13, 'nas', '07', 'a7'), z(14, 'nas', '06', 'FALSCH'), z(15, 'nas', '05', 'a5', false)];
  const p = yasam.temizlikPlani(d, { yerel_gece: 2, gfs: { gunluk: 1, haftalik: 0, aylik: 0, yillik: 0 } }, jetzt);
  const k = Object.fromEntries(p.kalemler.map((x) => [x.id, x]));
  assert.strictEqual(k[1].karar, 'tut'); assert.strictEqual(k[2].karar, 'tut');
  // NAS-Zwillinge: GFS 1 Tag behält nur #13 (jüngster NAS-Stand) → lokaler #3 frei
  assert.strictEqual(k[13].karar, 'tut');
  assert.strictEqual(k[3].karar, 'sil'); assert.strictEqual(k[3].otomatik, true);
  assert.strictEqual(k[4].karar, 'tut', 'falscher sha256 ist kein Zwilling');
  assert.strictEqual(k[5].karar, 'tut', 'unverifizierter Zwilling zählt nicht');
  assert.strictEqual(k[14].karar, 'sil'); assert.strictEqual(k[14].otomatik, false, 'Fernlöschung braucht Freigabe');
});
test('uygula: Löschvoraussetzung im Hauptbuch (mit Negativkontrolle)', async () => {
  const kok = fs.mkdtempSync(path.join(TMP, 'kok-'));
  const rel = `${ONEK}/full/kapbeni-gece-2026-12-01-0530.tar.zst.enc`;
  fs.mkdirSync(path.dirname(path.join(kok, rel)), { recursive: true }); fs.writeFileSync(path.join(kok, rel), 'x');
  const ein = async (hedef, s, dog) => (await q(`INSERT INTO yedek_dosyalari(yol,tur,hedef,boyut,sha256,dogrulandi_at,test_verisi) VALUES($1,'full',$2,1,$3,$4,true) RETURNING id`,
    [rel, hedef, s, dog ? new Date() : null])).rows[0].id;
  const yid = await ein('yerel', 'abc', true); const nid = await ein('nas', 'abc', false);
  const kalem = { id: yid, hedef: 'yerel', tur: 'full', yol: rel, boyut: 1, sha256: 'abc', karar: 'sil', gerekce: 'test', otomatik: true };
  let r = await yasam.uygula({ q, kok, kalemler: [kalem] });
  assert.strictEqual(r.silindi.length, 0); assert.match(r.atlandi[0].neden, /ikiz/); assert.ok(fs.existsSync(path.join(kok, rel)), 'ohne Beweis bleibt die Datei');
  r = await yasam.uygula({ q, kok, kalemler: [{ ...kalem, sha256: 'anders' }] });
  assert.match(r.atlandi[0].neden, /uyuşmuyor/);
  r = await yasam.uygula({ q, kok, kalemler: [{ ...kalem, id: nid, hedef: 'nas' }] });
  assert.match(r.atlandi[0].neden, /onaylı plan/);
  await q('UPDATE yedek_dosyalari SET dogrulandi_at=now() WHERE id=$1', [nid]);
  r = await yasam.uygula({ q, kok, kalemler: [kalem] });
  assert.strictEqual(r.silindi.length, 1); assert.ok(!fs.existsSync(path.join(kok, rel)));
  assert.ok((await q('SELECT silindi_at FROM yedek_dosyalari WHERE id=$1', [yid])).rows[0].silindi_at);
  assert.strictEqual((await q('SELECT silindi_at FROM yedek_dosyalari WHERE id=$1', [nid])).rows[0].silindi_at, null, 'NAS-Kopie bleibt');
});

// ── Rechte ─────────────────────────────────────────────────────────────────
test('routeYetki: Lesen = yedekleme:oku, gefährliche Routen nur Süper Admin', () => {
  assert.strictEqual(routeYetki('GET', '/admin/api/yedekleme/durum').modul, 'yedekleme');
  assert.strictEqual(routeYetki('POST', '/admin/api/yedekleme/geri-yukle/secici/uygula').nurSuper, true);
  assert.strictEqual(routeYetki('POST', '/admin/api/yedekleme/dosyalar/plan/onayla').nurSuper, true);
});
test('HTTP: Rolle ohne yedekleme → 403; mit yedekleme nur lesen, Süper-Aktionen 403', async () => {
  assert.strictEqual((await adminApi('GET', '/yedekleme/durum', { token: MOD.token })).status, 403);
  const supRol = (await q("SELECT id FROM admin_roller WHERE kod='super_admin'")).rows[0].id;
  assert.notStrictEqual(DES.rolId, supRol);
  await q(`INSERT INTO admin_rol_yetki(rol_id,modul,aksiyon) SELECT $1,'yedekleme',a FROM unnest(ARRAY['oku','duzenle']) a
           WHERE NOT EXISTS (SELECT 1 FROM admin_rol_yetki WHERE rol_id=$1 AND modul='yedekleme' AND aksiyon=a)`, [DES.rolId]);
  await new Promise((ok) => setTimeout(ok, 31000));   // Rechte-Cache im Admin (30 s)
  const d = await adminApi('GET', '/yedekleme/durum', { token: DES.token });
  assert.strictEqual(d.status, 200); assert.strictEqual(d.body.duzenleyebilir, false);
  for (const [p, b] of [['/yedekleme/geri-yukle/secici/uygula', { onay: 'GERİ YÜKLE', user_id: 1 }], ['/yedekleme/dosyalar/plan/onayla', { onay: 'SİL', plan_id: 1 }],
    ['/yedekleme/aktif', { aktif: true }], ['/yedekleme/simdi', {}], ['/yedekleme/geri-yukle/geri-db-sil', {}]])
    assert.strictEqual((await adminApi('POST', p, { token: DES.token, body: b })).status, 403, p);
  assert.strictEqual((await adminApi('GET', '/yedekleme/gecmis', { token: DES.token })).body.indirebilir, false);
  // Süper Admin: falsches Bestätigungswort → 400 (nicht 403), nichts geschrieben
  const s = await adminApi('POST', '/yedekleme/geri-yukle/secici/uygula', { token: SUP.token, body: { onay: 'evet', user_id: 1 } });
  assert.strictEqual(s.status, 400); assert.strictEqual(s.body.alan, 'onay');
  const p = await adminApi('POST', '/yedekleme/dosyalar/plan/onayla', { token: SUP.token, body: { onay: 'sil?', plan_id: 1 } });
  assert.strictEqual(p.status, 400);
});
test('HTTP: Verbindungstest ohne Konfiguration → „Yapılandırılmadı“ (keine Verbindung)', async () => {
  const r = await adminApi('POST', '/yedekleme/depolama/nas/test', { token: SUP.token });
  assert.strictEqual(r.status, 200); assert.strictEqual(r.body.sonuc, 'yapilandirilmadi');
  // R2 ist kein Sicherungsziel mehr: die Route gibt es nicht
  assert.strictEqual((await adminApi('POST', '/yedekleme/depolama/r2/test', { token: SUP.token })).status, 404);
  const d = await adminApi('GET', '/yedekleme/depolama', { token: SUP.token });
  assert.strictEqual(d.status, 200); assert.ok(d.body.nas && !('r2' in d.body), 'Depolama nur NAS');
});

// ── Pasif ──────────────────────────────────────────────────────────────────
test('aktif=false: Skripte beenden sich mit „pasif“ ohne Wirkung; Admin meldet pasif', async () => {
  assert.strictEqual((await q("SELECT deger FROM yedek_ayarlari WHERE anahtar='aktif'")).rows[0].deger, false);
  const vorher = (await q('SELECT count(*)::int n FROM yedek_gecmisi')).rows[0].n;
  const kok = path.join(TMP, 'pasif-kok');
  const env = { ...process.env, YEDEK_KOK: kok, YEDEK_LOGDIR: path.join(TMP, 'log'), YEDEK_KILIT: path.join(TMP, 'kilit') };
  delete env.YEDEK_ZORLA;
  for (const s of ['gece-yedek.sh', 'uploads-yedek.sh', 'dondur.sh', 'yasam.sh', 'geri-yukle-test.sh', 'postgres/taban-yedek.sh', 'postgres/wal-gonder.sh', 'postgres/pitr-izleme.sh']) {
    const r = spawnSync('bash', [path.join(OPS, s)], { env, encoding: 'utf8', timeout: 60000 });
    assert.strictEqual(r.status, 0, s + ': ' + r.stderr);
    assert.match(r.stdout + r.stderr, /pasif/, s);
  }
  assert.ok(!fs.existsSync(kok), 'kein Arbeitsordner angelegt');
  assert.strictEqual((await q('SELECT count(*)::int n FROM yedek_gecmisi')).rows[0].n, vorher);
  const o = await adminApi('GET', '/yedekleme/ozet', { token: SUP.token });
  assert.strictEqual(o.status, 200); assert.strictEqual(o.body.aktif, false);
  const d = await adminApi('GET', '/yedekleme/durum', { token: SUP.token });
  assert.strictEqual(d.body.riegel.pasif, true); assert.strictEqual(d.body.simdi_yedekle.izin, false);
  assert.strictEqual((await adminApi('POST', '/yedekleme/simdi', { token: SUP.token })).status, 409);
});
