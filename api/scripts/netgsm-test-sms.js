#!/usr/bin/env node
// NetGSM Test-SMS vom Server aus (Stufe 1, 08.12.2026; Stufe 2: --kontrol an jeder Position).
// Nutzt die unter Admin › Entegrasyonlar › NetGSM gespeicherten Daten, gibt sie nie aus.
// Aufruf:  cd /opt/kapbeni/api && node scripts/netgsm-test-sms.js 05XXXXXXXXX
//          node scripts/netgsm-test-sms.js --kontrol      (nur Bağlantı testi, keine SMS)
//          Steht --kontrol irgendwo in den Argumenten, wird NIE eine SMS gesendet.
require('dotenv').config({ path: '/etc/kapbeni.env' });
const netgsm = require('../src/lib/sms/netgsm');
const entegrasyon = require('../src/lib/entegrasyon');

(async () => {
  const args = process.argv.slice(2);
  if (!args.length) { console.log('Kullanım: node scripts/netgsm-test-sms.js 05XXXXXXXXX | --kontrol'); process.exit(2); }
  if (args.includes('--kontrol')) {
    const r = await entegrasyon.test('netgsm', null);
    console.log((r.ok ? 'OK  ' : 'HATA ') + r.mesaj);
    process.exit(r.ok ? 0 : 1);
  }
  const nummern = args.filter((a) => !a.startsWith('--'));
  const unbekannt = args.filter((a) => a.startsWith('--'));
  if (unbekannt.length || nummern.length !== 1) {
    console.log('Kullanım: node scripts/netgsm-test-sms.js 05XXXXXXXXX | --kontrol  (tek numara, bilinmeyen seçenek yok)');
    process.exit(2);
  }
  const r = await netgsm.gonder({ telefon: nummern[0], metin: 'Kap Beni test mesaji (sunucu). NetGSM baglantisi calisiyor.', amac: 'test_cli' });
  console.log(`${r.ok ? 'OK  ' : 'HATA'} kod=${r.kod} ${r.maske || ''} — ${r.aciklama}${r.jobid ? ' · jobid=' + r.jobid : ''}`);
  process.exit(r.ok ? 0 : 1);
})().catch((e) => { console.error('HATA', e.message); process.exit(1); });
