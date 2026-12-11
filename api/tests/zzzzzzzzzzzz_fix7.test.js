// ════════════════════════════════════════════════════════════════════════════
//  Fix-Paket 7 (09.12.2026) – Glocke mit Produktbild für „Favorilerime benzer Süper İlanlar“.
//
//  - GET /bildirimler liefert für die Typen benzer_super/oneri über kaynak_id das Titelbild des İlan
//    als kleine Variante (_sm), aber nur solange das İlan öffentlich ist
//  - nicht öffentliches oder gelöschtes İlan → kein Bild, ilan_kapali=true
//  - andere Typen bleiben unverändert (keine neuen Felder)
//  - SPA: Vorschaubild statt Icon, eigenes Rückfall-Icon, Hinweis in 7 Sprachen
//  Die Glocken-Einträge legt der Test direkt per SQL beim Testkonto 641 an (gelesen, ohne Push) und
//  löscht sie am Ende wieder. Referenzierte İlanlar werden nur gelesen, nie verändert.
// ════════════════════════════════════════════════════════════════════════════
require('dotenv').config({ path: '/etc/kapbeni.env' });
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { q, pool, api, tokenFuer } = require('./_hilfe');
const { oeffentlichSql } = require('../src/lib/oeffentlich');
const { kleinUrl } = require('../src/lib/bild');

const ROOT = path.join(__dirname, '..', '..');
const SRC = path.join(ROOT, 'Kapbeni_Prod', 'src', 'src');
const lies = (...p) => fs.readFileSync(path.join(...p), 'utf8');
const ALICI = 641;   // e2e2-alici (test_verisi)
const MARKE = 'FIX7-TEST';
const angelegt = [];

async function eintrag(tip, kaynakId, kaynakTip = 'ilan') {
  const { rows: [r] } = await q(`INSERT INTO bildirimler(user_id, tip, baslik, icerik, link, okundu, kaynak_tip, kaynak_id)
    VALUES($1,$2,$3,$4,$5,true,$6,$7) RETURNING id`, [ALICI, tip, MARKE, MARKE, '/#/ilan/fix7-test', kaynakTip, kaynakId]);
  angelegt.push(r.id);
  return r.id;
}

test.after(async () => {
  if (angelegt.length) await q('DELETE FROM bildirimler WHERE id = ANY($1::int[]) AND user_id=$2', [angelegt, ALICI]);
  const { rows: [r] } = await q('SELECT count(*)::int n FROM bildirimler WHERE user_id=$1 AND baslik=$2', [ALICI, MARKE]);
  assert.strictEqual(r.n, 0, 'Testeinträge weggeräumt');
  await pool.end(); await require('../src/db/pool').pool.end().catch(() => {});
});

test('GET /bildirimler: öffentliches İlan → Vorschau _sm, nicht öffentlich/gelöscht → kein Bild + ilan_kapali', async () => {
  // Irgendein öffentliches İlan mit eigenem Foto (nur gelesen)
  const { rows: [oef] } = await q(`SELECT i.id, f.url FROM ilanlar i
      JOIN LATERAL (SELECT url FROM ilan_fotograflar WHERE ilan_id=i.id ORDER BY ana_foto DESC, sira, id LIMIT 1) f ON true
     WHERE ${oeffentlichSql('i')} AND f.url LIKE '/uploads/ilanlar/%.webp' ORDER BY i.id DESC LIMIT 1`);
  // Ein nicht öffentliches İlan (pasif o. ä.)
  const { rows: [kapali] } = await q(`SELECT i.id FROM ilanlar i WHERE NOT ${oeffentlichSql('i')} ORDER BY i.id DESC LIMIT 1`);
  const { rows: [mx] } = await q('SELECT COALESCE(max(id),0)::int + 100000 AS id FROM ilanlar');

  const idKapali = kapali ? await eintrag('benzer_super', kapali.id) : null;
  const idGeloescht = await eintrag('benzer_super', mx.id);
  const idOneri = await eintrag('oneri', mx.id);
  const idMesaj = await eintrag('mesaj', oef ? oef.id : mx.id);
  const idOef = oef ? await eintrag('benzer_super', oef.id) : null;

  const tok = await tokenFuer(ALICI);
  const r = await api('GET', '/bildirimler?limit=50', { token: tok });
  assert.strictEqual(r.status, 200);
  const nach = new Map(r.body.bildirimler.map((b) => [b.id, b]));

  if (oef) {
    const b = nach.get(idOef);
    assert.ok(b, 'Eintrag öffentlich in der Liste');
    assert.strictEqual(b.resim, kleinUrl(oef.url), 'kleine Variante');
    assert.match(b.resim, /_sm\.webp$/);
    assert.strictEqual(b.ilan_kapali, false);
  }
  if (kapali) {
    const b = nach.get(idKapali);
    assert.ok(b);
    assert.strictEqual(b.resim, null, 'nicht öffentlich: kein Bild');
    assert.strictEqual(b.ilan_kapali, true);
  }
  for (const id of [idGeloescht, idOneri]) {
    const b = nach.get(id);
    assert.ok(b);
    assert.strictEqual(b.resim, null, 'gelöscht: kein Bild');
    assert.strictEqual(b.ilan_kapali, true);
  }
  const m = nach.get(idMesaj);
  assert.ok(m);
  // Fix 16: Glocke zeigt für jede İlan-bezogene Meldung (Nachricht, Teklif, Bewertung) das Produktbild; Sperre nur bei Öneriler
  assert.ok(!('ilan_kapali' in m), 'Nachricht ohne Sperrfeld');
  assert.ok(m.resim === null || /_sm\.webp$|^https?:/.test(m.resim), 'Nachricht: Produktbild oder null: ' + m.resim);
  // keine internen Hilfsspalten nach außen
  for (const b of r.body.bildirimler) assert.ok(!Object.keys(b).some((k) => k.startsWith('_')), 'keine _-Felder');
});

test('Eintrag 1277 (İlan 1115, nicht mehr öffentlich) zeigt kein Bild – nur gelesen', async () => {
  const { rows: [b] } = await q("SELECT user_id, tip, kaynak_id FROM bildirimler WHERE id=1277");
  if (!b) return;   // Bestand kann fehlen – dann nichts zu prüfen
  const { rows: [i] } = await q(`SELECT ${oeffentlichSql('i')} AS acik FROM ilanlar i WHERE i.id=$1`, [b.kaynak_id]);
  if (i && i.acik) return;   // 1115 wieder öffentlich – Fall gilt nicht mehr
  // 642 wird nur gelesen (kein Schreibzugriff); tokenFuer prüft test_verisi
  const tok = await tokenFuer(b.user_id);
  const r = await api('GET', '/bildirimler?limit=50', { token: tok });
  assert.strictEqual(r.status, 200);
  const e = r.body.bildirimler.find((x) => x.id === 1277);
  if (!e) return;   // nicht mehr unter den neuesten 50
  assert.strictEqual(e.resim, null);
  assert.strictEqual(e.ilan_kapali, true);
});

test('SPA: Vorschaubild statt Icon, Rückfall-Icon, Hinweis statt totem Link', () => {
  const z = lies(SRC, 'components', 'BildirimZili.tsx');
  assert.match(z, /benzer_super:\s*'ti-sparkles'/, 'eigenes Icon als Rückfall');
  assert.match(z, /oneri:\s*'ti-sparkles'/);
  assert.match(z, /data-testid="bildirim-resim"/);
  assert.match(z, /onError=\{\(\) => setKaputt\(true\)\}/, 'kaputtes Bild → Icon');
  assert.match(z, /b\.link && !b\.ilan_kapali/, 'kein Sprung bei nicht öffentlichem İlan');
  assert.match(z, /data-testid="bildirim-ilan-kapali"/);
  assert.match(z, /text-start/, 'RTL: logische Ausrichtung');
  const a = lies(SRC, 'api', 'index.ts');
  assert.match(a, /resim\?: string \| null/);
  assert.match(a, /ilan_kapali\?: boolean/);
});

test('Hinweis in 7 Sprachen (TR = Schlüssel, 6 Übersetzungsdateien)', () => {
  const KEY = 'Bu ilan artık yayında değil. Satılmış ya da yayından kaldırılmış olabilir.';
  assert.ok(lies(SRC, 'components', 'BildirimZili.tsx').includes(`t('${KEY}')`));
  for (const d of ['de', 'en', 'ar', 'ru', 'uk', 'az']) {
    const s = lies(SRC, 'i18n', d, 'fix7.ts');
    const m = s.match(new RegExp(`"${KEY.replace(/[.]/g, '\\.')}":\\s*"([^"]+)"`));
    assert.ok(m && m[1].trim() && m[1] !== KEY, `Übersetzung ${d}`);
  }
});
