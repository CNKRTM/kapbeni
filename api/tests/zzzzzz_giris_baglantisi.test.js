// Login-Link aus der Mail (Sitzung 24): gültig, abgelaufen, doppelt benutzt, gesperrte Aktion.
// Nur Testkonto users.id=15 (test_verisi). Räumt eigene Links und Log-Zeilen wieder weg.
const test = require('node:test');
const assert = require('node:assert');
const { api, q, pool, TESTKONTO } = require('./_hilfe');
const GB = require('../src/lib/girisBaglantisi');

const ids = [];
async function neu() { const r = await GB.olustur(TESTKONTO, { kaynak: 'test' }); ids.push(r.id); return r; }

test.after(async () => {
  if (ids.length) {
    await q('DELETE FROM giris_baglanti_log WHERE baglanti_id = ANY($1::int[])', [ids]);
    await q('DELETE FROM giris_baglantilari WHERE id = ANY($1::int[])', [ids]);
  }
  await pool.end(); await GB.pool.end().catch(() => {});
});

test('gültiger Link → Link-Sitzung, nur erlaubte Routen', async () => {
  const { token } = await neu();
  const { rows: [h] } = await q('SELECT token_hash FROM giris_baglantilari WHERE id=$1', [ids.at(-1)]);
  assert.notStrictEqual(h.token_hash, token, 'nur Hash gespeichert');
  const r = await api('POST', '/auth/giris-baglantisi', { body: { token } });
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  assert.strictEqual(r.body.kapsam, 'super_kasse');
  const t = r.body.token;
  const ben = await api('GET', '/auth/ben', { token: t });
  assert.strictEqual(ben.status, 200);
  assert.strictEqual((ben.body.user || ben.body).oturum_kapsam, 'super_kasse');
  const sb = await api('GET', '/super/benim', { token: t });
  assert.strictEqual(sb.status, 200);
  // Fix 13: Kontingent einlösen ist ohne Geldfluss → in der Link-Sitzung angeboten (Feld vorhanden, ggf. null)
  assert.ok('kontingent' in sb.body, 'Link-Sitzung: Kontingent-Feld vorhanden');
  assert.strictEqual((await api('GET', '/ilanlar/benim', { token: t })).status, 200);
  // Gesperrt: Ayarlar, Passwort, T.C., Konto löschen, Mail-Anforderung, Bestellübersicht
  for (const [m, p] of [['GET', '/ayarlar'], ['PUT', '/auth/sifre'], ['PUT', '/auth/tc'], ['DELETE', '/users/me'], ['POST', '/super/baglanti-iste'], ['GET', '/mesajlar/konusmalar'], ['GET', '/odeme/siparislerim']]) {
    const x = await api(m, p, { token: t, body: m === 'GET' ? undefined : {} });
    assert.strictEqual(x.status, 403, `${m} ${p} → ${x.status}`);
    assert.strictEqual(x.body.giris_gerekli, true);
  }
  // Fix 13: Kontingent einlösen erlaubt (kein Geldfluss) – ohne gültiges İlan fachlicher Fehler, aber kein 403
  const kk = await api('POST', '/super/kontingent-kullan', { token: t, body: {} });
  assert.notStrictEqual(kk.body.giris_gerekli, true, JSON.stringify(kk.body));   // ggf. Kimlik-Pflicht (403 kimlik), aber keine Link-Sperre
  // Fix 27: „engellendi“ schreibt die Middleware ohne await (Antwort geht vorher raus) – unter Last kurz warten
  let olaylar = [];
  for (let i = 0; i < 30; i++) {
    const { rows: log } = await q(`SELECT olay FROM giris_baglanti_log WHERE baglanti_id=$1`, [ids.at(-1)]);
    olaylar = log.map((l) => l.olay);
    if (olaylar.includes('engellendi')) break;
    await new Promise((res) => setTimeout(res, 100));
  }
  assert.ok(olaylar.includes('istendi') && olaylar.includes('kullanildi') && olaylar.includes('engellendi'), olaylar.join(','));
});

test('zweimal benutzt → 410, protokolliert', async () => {
  const { token } = await neu();
  assert.strictEqual((await api('POST', '/auth/giris-baglantisi', { body: { token } })).status, 200);
  const r2 = await api('POST', '/auth/giris-baglantisi', { body: { token } });
  assert.strictEqual(r2.status, 410);
  assert.match(r2.body.hata, /daha önce kullanıldı/);
  const { rows } = await q(`SELECT 1 FROM giris_baglanti_log WHERE baglanti_id=$1 AND olay='tekrar'`, [ids.at(-1)]);
  assert.strictEqual(rows.length, 1);
});

test('abgelaufen → 410', async () => {
  const { token, id } = await neu();
  await q(`UPDATE giris_baglantilari SET son_kullanma = now() - interval '1 minute' WHERE id=$1`, [id]);
  const r = await api('POST', '/auth/giris-baglantisi', { body: { token } });
  assert.strictEqual(r.status, 410);
  assert.match(r.body.hata, /süresi doldu/);
});

test('ungültig → 400, normaler JWT-Pfad unverändert', async () => {
  const r = await api('POST', '/auth/giris-baglantisi', { body: { token: 'x'.repeat(43) } });
  assert.strictEqual(r.status, 400);
  assert.strictEqual((await api('POST', '/auth/giris-baglantisi', { body: { token: 'kurz' } })).status, 400);
});
