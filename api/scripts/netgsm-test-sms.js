#!/usr/bin/env node
// NetGSM Test-SMS vom Server aus (Stufe 1, 08.12.2026).
// Nutzt die unter Admin › Entegrasyonlar › NetGSM gespeicherten Daten, gibt sie nie aus.
// Aufruf:  cd /opt/kapbeni/api && node scripts/netgsm-test-sms.js 05XXXXXXXXX
//          node scripts/netgsm-test-sms.js --kontrol      (nur Bağlantı testi, keine SMS)
require('dotenv').config({ path: '/etc/kapbeni.env' });
const netgsm = require('../src/lib/sms/netgsm');
const entegrasyon = require('../src/lib/entegrasyon');

(async () => {
  const arg = process.argv[2];
  if (!arg) { console.log('Kullanım: node scripts/netgsm-test-sms.js 05XXXXXXXXX | --kontrol'); process.exit(2); }
  if (arg === '--kontrol') {
    const r = await entegrasyon.test('netgsm', null);
    console.log((r.ok ? 'OK  ' : 'HATA ') + r.mesaj);
    process.exit(r.ok ? 0 : 1);
  }
  const r = await netgsm.gonder({ telefon: arg, metin: 'Kap Beni test mesaji (sunucu). NetGSM baglantisi calisiyor.', amac: 'test_cli' });
  console.log(`${r.ok ? 'OK  ' : 'HATA'} kod=${r.kod} ${r.maske || ''} — ${r.aciklama}${r.jobid ? ' · jobid=' + r.jobid : ''}`);
  process.exit(r.ok ? 0 : 1);
})().catch((e) => { console.error('HATA', e.message); process.exit(1); });
