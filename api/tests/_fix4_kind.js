// ════════════════════════════════════════════════════════════════════════════
//  Fix 4, Punkt 6: Kindprozess für den Cluster-Test (zzzzzzzzz_fix4). Simuliert einen zweiten/dritten
//  kapbeni-api-Worker: eigener Node-Prozess, eigener DB-Pool, eigene Prozess-Sperre (_laufend).
//  Gateway und Mail sind Attrappen (keine echte Erstattung). Kein *.test.js → läuft nicht allein.
// ════════════════════════════════════════════════════════════════════════════
require('dotenv').config({ path: '/etc/kapbeni.env' });
const I = require('../src/lib/iade');
const G = require('../src/lib/gateway');
const MI = require('../src/lib/musteriIptal');
const { pool } = require('../src/db/pool');

G.ayar = async () => ({ test: true });
// Verzögerung: der erste Worker hält den Vorgang lange genug offen, damit der zweite wirklich gleichzeitig kommt
G.iadeBaslat = async (cfg, s, i) => {
  await new Promise((r) => setTimeout(r, 700));
  return { sonuc: 'tamam', status: 200, iade_id: 'gw-fix4-race-' + i.id, aksiyon: 'refund', belge: 'yok' };
};
I.B.mail = async () => ({ gonderildi: false, atlandi: true });

process.on('message', async (m) => {
  if (!m || m.cmd !== 'los') return;
  try {
    const r = await MI.iptalEt({ siparisNo: m.no, userId: m.user, gerekce: 'yanlislikla', onay: true, ip: '127.0.0.1', userAgent: 'test-fix4-kind' });
    process.send({ ok: true, tutar: r.iade.tutar });
  } catch (e) {
    process.send({ ok: false, status: e.status || 500, kod: e.kod || null, msg: String(e.message || e) });
  } finally {
    await pool.end().catch(() => {});
    setTimeout(() => process.exit(0), 50);
  }
});
process.send({ bereit: true });
