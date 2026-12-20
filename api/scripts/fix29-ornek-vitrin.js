#!/usr/bin/env node
// ════════════════════════════════════════════════════════════════════════════
//  Fix 29 (Burak 20.12.2026): Muster-İlanlar als Örnek-Vitrin markieren.
//    node api/scripts/fix29-ornek-vitrin.js --zeigen     nur anzeigen (Standard)
//    node api/scripts/fix29-ornek-vitrin.js --setzen     setzen (Sicherung der alten Werte als JSON unter /root)
//
//  Auswahl (Punkt 1/8): alle Testdaten-İlanlar (ilanlar.test_verisi) mit mindestens einem Foto – auch pasif und
//  solche, die wegen fehlender Kimlik unsichtbar waren –, AUSSER automatische Tests (Konto 15 und Titel
//  „TEST-% Agent bitte ignorieren“) und außer vom Admin gesperrten/ausgeblendeten (gizli, reddedildi, askida,
//  kaldirildi) sowie satildi. Echte İlanlar (test_verisi=false) werden nie angefasst.
//  Örnek-Süper (Punkt 17): die laufenden Süper-Muster von Konto 15 (Burak: diese ausdrücklich) plus je ein
//  Örnek aus weiteren Hauptkategorien, Ziel 8–10 sichtbare Süper-Karten. Süper ohne Zeitablauf, endet nur
//  durch die Ablösung (lib/ornekVitrin.js).
// ════════════════════════════════════════════════════════════════════════════
process.chdir(require('path').join(__dirname, '..'));
require('dotenv').config({ path: '/etc/kapbeni.env' });
const fs = require('fs');
const { query, pool } = require('../src/db/pool');
const { ORNEK_SUPER_BITIS } = require('../src/lib/ornekVitrin');

const SETZEN = process.argv.includes('--setzen');
const TEST_KONTO = 15;
const SUPER_ZUSATZ_KAT = ['ev-yasam', 'spor-outdoor', 'yapi-market-bahce', 'ofis-kirtasiye', 'hobi-kitap-muzik', 'antika'];

const BASIS = `FROM ilanlar i
  JOIN users u ON u.id=i.user_id
  LEFT JOIN kategoriler k ON k.id=i.kategori_id
  LEFT JOIN kategoriler hk ON hk.id=k.yol[1]
 WHERE COALESCE(i.test_verisi,false)
   AND EXISTS (SELECT 1 FROM ilan_fotograflar f WHERE f.ilan_id=i.id)
   AND i.ilan_durum NOT IN ('gizli','reddedildi','satildi','moderasyonda')
   AND COALESCE(i.yayin_durum,'canli') NOT IN ('askida','kaldirildi')`;

(async () => {
  const { rows: alle } = await query(`SELECT i.id, i.uuid, i.user_id, i.baslik, i.ilan_durum, i.yayin_durum, i.parked, i.son_gecerlilik,
      i.ilan_bitis_tarihi, i.boost_type, i.boost_bitis, i.ornek_vitrin, i.ornek_super, i.created_at,
      hk.slug AS hkat, u.tc_dogrulama_durumu AS tc, u.durum AS udurum,
      (SELECT count(*)::int FROM ilan_fotograflar f WHERE f.ilan_id=i.id) AS foto
    ${BASIS} ORDER BY i.id`);
  const auto = (r) => r.user_id === TEST_KONTO || /^TEST-.*Agent bitte ignorieren/i.test(r.baslik || '');
  const wahl = alle.filter((r) => !auto(r));
  // Örnek-Süper: laufende Süper von Konto 15 + je eines aus weiteren Kategorien
  const k15super = alle.filter((r) => r.user_id === TEST_KONTO && r.boost_type === 'super' && r.boost_bitis && new Date(r.boost_bitis) > new Date());
  // Startseite: Titel ohne „TEST …“/„Test …“-Vermerk bevorzugen (sehen wie echte Muster aus)
  const sauber = (r) => (/\b(test|e2e\d*|fix\d+|zzzz)\b/i.test(r.baslik || '') ? 0 : 1);
  const zusatz = [];
  for (const kat of SUPER_ZUSATZ_KAT) {
    const c = wahl.filter((r) => r.hkat === kat && !['askida', 'banli', 'banlı', 'parked'].includes(r.udurum))
      .sort((a, b) => (b.ilan_durum === 'aktif') - (a.ilan_durum === 'aktif') || sauber(b) - sauber(a) || b.foto - a.foto || b.id - a.id)[0];
    // nur Muster mit sauberem Titel; Ziel 8–10 Örnek-Süper (Plan Punkt 17)
    if (c && sauber(c) && k15super.length + zusatz.length < 10) zusatz.push(c);
  }
  const superIds = new Set([...k15super, ...zusatz].map((r) => r.id));
  const ziel = [...wahl, ...k15super.filter((r) => !wahl.includes(r))];

  const zaehle = (liste, f) => liste.reduce((o, r) => { const k = f(r); o[k] = (o[k] || 0) + 1; return o; }, {});
  console.log(`Kandidaten Testdaten mit Foto: ${alle.length} · davon automatische Tests (Konto ${TEST_KONTO} / TEST-Titel): ${alle.filter(auto).length}`);
  console.log(`→ ornek_vitrin setzen: ${ziel.length} İlanlar (${wahl.length} Muster + ${ziel.length - wahl.length} Süper-Muster von Konto ${TEST_KONTO})`);
  console.log('  nach Konto:', JSON.stringify(zaehle(ziel, (r) => r.user_id)));
  console.log('  nach Zustand:', JSON.stringify(zaehle(ziel, (r) => r.ilan_durum)));
  console.log('  nach Hauptkategorie:', JSON.stringify(zaehle(ziel, (r) => r.hkat || '—')));
  console.log('  Konto ohne geprüfte Kimlik (bisher unsichtbar):', ziel.filter((r) => r.tc !== 'dogrulandi').length);
  console.log('  Konto gesperrt (bleibt unsichtbar):', ziel.filter((r) => ['askida', 'banli', 'banlı', 'parked'].includes(r.udurum)).length);
  console.log(`→ Örnek-Süper: ${superIds.size} (${k15super.length} von Konto ${TEST_KONTO} + ${zusatz.length} Zusatz)`);
  for (const r of ziel.filter((x) => superIds.has(x.id))) console.log(`   #${r.id} ${r.hkat} · ${r.baslik}`);

  if (!SETZEN) { console.log('\nNur Anzeige. Setzen mit --setzen.'); await pool.end(); return; }

  const sicherung = `/root/f29-ornek-vitrin-sicherung-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
  fs.writeFileSync(sicherung, JSON.stringify(ziel, null, 1), { mode: 0o600 });
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    for (const r of ziel) {
      const sup = superIds.has(r.id);
      await c.query(`UPDATE ilanlar SET ornek_vitrin=true, ornek_vitrin_ende_at=NULL,
          -- Plan Punkt 8: auch pasif gesetzte Muster werden sichtbar – außer bei Konten im Löschantrag/gelöscht
          ilan_durum=CASE WHEN $4 THEN ilan_durum ELSE 'aktif' END, parked=CASE WHEN $4 THEN parked ELSE false END, son_gecerlilik=NULL, ilan_bitis_tarihi=NULL,
          yayin_durum=CASE WHEN COALESCE(yayin_durum,'canli')='sona_erdi' THEN 'canli' ELSE yayin_durum END,
          vitrin_ausgleich_at=COALESCE(vitrin_ausgleich_at, now()), vitrin_super_ausgleich_at=COALESCE(vitrin_super_ausgleich_at, now()),
          ornek_super=$2, super_uyari_at=CASE WHEN $2 THEN NULL ELSE super_uyari_at END,
          boost_type=CASE WHEN $2 THEN 'super' ELSE boost_type END,
          boost_bitis=CASE WHEN $2 THEN $3::timestamptz ELSE boost_bitis END
        WHERE id=$1 AND COALESCE(test_verisi,false)`, [r.id, sup, ORNEK_SUPER_BITIS, !sup && ['silme_bekliyor', 'silindi'].includes(r.udurum)]);
    }
    await c.query('COMMIT');
  } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
  const { syncListing } = require('../src/lib/meiliSync');
  for (const r of ziel) await syncListing(String(r.uuid));
  const { rows: [z] } = await query(`SELECT count(*) FILTER (WHERE ornek_vitrin)::int ov, count(*) FILTER (WHERE ornek_super)::int os,
      count(*) FILTER (WHERE ornek_vitrin AND ${require('../src/lib/oeffentlich').oeffentlichSql('ilanlar', { bereich: false })})::int sichtbar
    FROM ilanlar`);
  console.log(`Gesetzt. ornek_vitrin=${z.ov}, ornek_super=${z.os}, davon öffentlich sichtbar (ohne Bereichsfilter)=${z.sichtbar}. Sicherung: ${sicherung}`);
  await pool.end();
})().catch((e) => { console.error(e); process.exit(1); });
