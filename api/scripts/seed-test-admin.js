// ════════════════════════════════════════════════════════════════════════════
//  Test-Admins für Rollen-Tests (Stufe C1, 07, 02.12.2026)
//    node api/scripts/seed-test-admin.js            legt an / setzt Rolle (idempotent), bleibt aktif=false
//    node api/scripts/seed-test-admin.js --token <kod> [minuten]
//         öffnet eine kurze Sitzung (Standard 60 min) für den Test-Admin der Rolle <kod>
//         (super_admin = ui-test-admin) und gibt NUR das Sitzungs-Token aus — für Browser-Tests
//         ohne Passworteingabe. Konto muss test_verisi=true sein und wird dafür aktiviert.
//    node api/scripts/seed-test-admin.js --aus      alle Test-Admins wieder aktif=false, Sitzungen zu
//  Passwörter: zufällig, nur in /root/kp-admin-test-roller.txt (0600), nie ausgegeben.
// ════════════════════════════════════════════════════════════════════════════
require('dotenv').config({ path: '/etc/kapbeni.env' });
const { Pool } = require('pg');
const crypto = require('crypto');
const fs = require('fs');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
const DATEI = '/root/kp-admin-test-roller.txt';
const KONTEN = [
  { kod: 'destek', email: 'destek-test@test.kapbeni.com', ad: 'Test Destek (Örnek)' },
  { kod: 'muhasebe', email: 'muhasebe-test@test.kapbeni.com', ad: 'Test Muhasebe (Örnek)' },
  { kod: 'moderator', email: 'moderator-test@test.kapbeni.com', ad: 'Test Moderatör (Örnek)' },
];
const SUPER_TEST = 'ui-test-admin@test.kapbeni.com';

async function anlegen() {
  const zeilen = fs.existsSync(DATEI) ? fs.readFileSync(DATEI, 'utf8').split('\n').filter(Boolean) : [];
  for (const k of KONTEN) {
    const rol = (await pool.query('SELECT id FROM admin_roller WHERE kod=$1', [k.kod])).rows[0];
    if (!rol) throw new Error('Rolle fehlt: ' + k.kod + ' (Migration 20261202_04 gelaufen?)');
    const vorh = (await pool.query('SELECT id, test_verisi FROM admin_users WHERE lower(email)=$1', [k.email])).rows[0];
    if (vorh && !vorh.test_verisi) throw new Error(k.email + ' existiert ohne test_verisi — nicht angefasst');
    if (vorh) { await pool.query('UPDATE admin_users SET rol_id=$1, rol=$2 WHERE id=$3', [rol.id, k.kod, vorh.id]); continue; }
    const pw = crypto.randomBytes(18).toString('base64url') + 'Aa1';
    await pool.query(`INSERT INTO admin_users(email,password_hash,ad_soyad,rol,rol_id,aktif,test_verisi) VALUES($1,$2,$3,$4,$5,false,true)`,
      [k.email, await bcrypt.hash(pw, 12), k.ad, k.kod, rol.id]);
    zeilen.push(`${k.email}\t${pw}`);
  }
  fs.writeFileSync(DATEI, zeilen.join('\n') + '\n', { mode: 0o600 });
  fs.chmodSync(DATEI, 0o600);
  console.log('Test-Admins bereit:', KONTEN.map((k) => k.kod).join(', '), '(aktif=false)');
}

async function token(kod, minuten) {
  const email = kod === 'super_admin' ? SUPER_TEST : KONTEN.find((k) => k.kod === kod)?.email;
  if (!email) throw new Error('Unbekannte Rolle');
  const a = (await pool.query('SELECT * FROM admin_users WHERE lower(email)=$1 AND test_verisi', [email])).rows[0];
  if (!a) throw new Error('Test-Admin fehlt — erst ohne Parameter anlegen');
  await pool.query('UPDATE admin_users SET aktif=true WHERE id=$1 AND test_verisi', [a.id]);
  const sid = crypto.randomUUID();
  await pool.query(`INSERT INTO admin_oturumlar(id,admin_id,ip,user_agent,bitis) VALUES($1,$2,'127.0.0.1','seed-test-admin',NOW()+($3||' minutes')::interval)`, [sid, a.id, String(minuten)]);
  process.stdout.write(jwt.sign({ id: a.id, email: a.email, rol: a.rol, kaynak: 'admin', sid }, process.env.JWT_SECRET, { expiresIn: minuten + 'm' }) + '\n');
}

async function aus() {
  const r = await pool.query(`UPDATE admin_users SET aktif=false WHERE test_verisi RETURNING id`);
  await pool.query(`UPDATE admin_oturumlar SET kapandi_at=NOW() WHERE kapandi_at IS NULL AND admin_id IN (SELECT id FROM admin_users WHERE test_verisi)`);
  console.log('Test-Admins deaktiviert:', r.rowCount);
}

(async () => {
  const a = process.argv.slice(2);
  try {
    if (a[0] === '--token') await token(a[1], Math.min(240, Math.max(5, Number(a[2]) || 60)));
    else if (a[0] === '--aus') await aus();
    else await anlegen();
  } catch (e) { console.error('Fehler:', e.message); process.exitCode = 1; }
  finally { await pool.end(); }
})();
