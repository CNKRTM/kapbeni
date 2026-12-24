// ════════════════════════════════════════════════════════════════════════════
//  Sammel-Upload: schwere Schritte außerhalb des API-Hauptprogramms (eigener Thread mit niedriger Priorität und
//  Speichergrenze). Datei lesen, Vorschau zählen und Zeilen gruppieren würden sonst alle anderen Besucher aufhalten.
//  calistir(gorev, daten) startet den Thread; höchstens ZUGLEICH laufen gleichzeitig, der Rest wartet.
// ════════════════════════════════════════════════════════════════════════════
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const ZUGLEICH = 2, ZEIT_MS = 180000, HEAP_MB = 768;

const GOREV = {
  /** Datei lesen, Entwurf + Zeilen speichern, Bilder ablegen */
  async oku({ pfad, name, ad, userId }) {
    const fs = require('fs'); const path = require('path');
    const { pool, query } = require('../../db/pool'); const { oku } = require('./oku'); const E = require('./esle'); const motor = require('./motor'); const { bildTyp } = require('./indir');
    let d; try { d = oku(fs.readFileSync(pfad), name); } catch (e) { throw Object.assign(new Error('okunamadi'), { kod: typeof e.kod === 'string' ? e.kod : 'BICIM' }); }
    // gleiche Kopfzeile wie früher → gespeicherte Zuordnung und Vorgaben übernehmen
    const { rows: [alt] } = await query(`SELECT eslestirme, ayar FROM ice_aktarim WHERE user_id=$1 AND basliklar=$2 AND durum<>'taslak' ORDER BY id DESC LIMIT 1`, [userId, JSON.stringify(d.basliklar)]);
    const esl = alt ? alt.eslestirme : E.erkenne(d.basliklar); const c = await pool.connect(); let id;
    try {
      await c.query('BEGIN');
      ({ rows: [{ id }] } = await c.query(`INSERT INTO ice_aktarim(user_id, kaynak, ad, bicim, basliklar, eslestirme, ayar, test_instanz) VALUES($1,'dosya',$2,$3,$4,$5,$6,$7) RETURNING id`,
        [userId, ad, d.bicim, JSON.stringify(d.basliklar), JSON.stringify(esl), JSON.stringify(alt ? alt.ayar : { kargo_var: true }), motor.TEST]));
      for (let i = 0; i < d.satirlar.length; i += 500)
        await c.query(`INSERT INTO ice_aktarim_satir(aktarim_id, sira, ham) SELECT $1, $3 + t.o, t.j FROM jsonb_array_elements($2::jsonb) WITH ORDINALITY t(j,o)`, [id, JSON.stringify(d.satirlar.slice(i, i + 500)), i]);
      await c.query('COMMIT');
    } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
    if (d.bilder.size) {
      const v = motor.dizin(id); fs.mkdirSync(v, { recursive: true });
      for (const [n, f] of d.bilder) { try { const b = f(); if (bildTyp(b)) { const p = path.join(v, motor.dateiName(n)); fs.writeFileSync(p + '.neu', b); fs.renameSync(p + '.neu', p + motor.HAM); }   /* erst fertig geschrieben, dann sichtbar */ } catch { /* kaputtes Bild: Zeile meldet es */ } }
    }
    return { id, satir: d.satirlar.length, hatirlandi: !!alt };
  },
  /** Zahlen und Beispiele für die Vorschau */
  async ozetle({ id, eslestirme, ayar }) {
    const { query } = require('../../db/pool'); const E = require('./esle');
    const { rows } = await query('SELECT ham FROM ice_aktarim_satir WHERE aktarim_id=$1 ORDER BY sira', [id]);
    const art = E.gruppiere(rows.map((r) => r.ham), eslestirme).map((x) => ({ ...E.artikel(x.ham, eslestirme), varyant: x.n }));
    const n = (f) => art.filter(f).length; const kat = new Map(); for (const x of art) { const k = x.kategori.join(' > '); kat.set(k, (kat.get(k) || 0) + 1); }
    return { satir: rows.length, urun: art.length, ornekler: art.slice(0, 8).map((x) => ({ ...x, aciklama: x.aciklama.slice(0, 160), gorseller: x.gorseller.map((u) => u.startsWith('data:') ? 'data:' : u) })),
      eksik: { baslik: n((x) => x.baslik.length < 3), fiyat: n((x) => !(x.fiyat > 0)), gorsel: n((x) => !x.gorseller.length), durum: n((x) => !(x.durum || ayar.durum)), sehir: n((x) => !(x.sehir || ayar.sehir)), stok_yok: n((x) => x.adet === 0) },
      kat: [...kat].sort((x, y) => y[1] - x[1]).slice(0, 60) };
  },
  /** Entwurf starten: Varianten zusammenfassen, Zeilen neu schreiben → { ok } */
  async baslat({ id, eslestirme }) {
    const { pool } = require('../../db/pool'); const E = require('./esle'); const c = await pool.connect();
    try {
      await c.query('BEGIN');
      const { rows: [k] } = await c.query(`UPDATE ice_aktarim SET durum='isleniyor', hak_onay_at=now(), baslama_at=now() WHERE id=$1 AND durum='taslak' RETURNING id`, [id]);
      if (!k) { await c.query('ROLLBACK'); return { ok: false }; }
      const { rows } = await c.query('SELECT sira, ham FROM ice_aktarim_satir WHERE aktarim_id=$1 ORDER BY sira', [id]);
      const nr = new Map(rows.map((r) => [r.ham, r.sira])); const g = E.gruppiere(rows.map((r) => r.ham), eslestirme);
      // Zeilennummer = erste Zeile der Gruppe (Reihenfolge bleibt erhalten)
      let i = 0; const gk = eslestirme.grup?.[0], sk = eslestirme.sku?.[0]; const gesehen = new Set(); const nummern = [];
      for (const r of rows) { const key = gk ? r.ham[gk] || (sk && r.ham[sk]) || '' : ''; if (key && gesehen.has(key)) continue; if (key) gesehen.add(key); nummern.push(nr.get(r.ham) || ++i); }
      const neu = g.map((x, j) => { const y = E.artikel(x.ham, eslestirme); return { sira: (nummern[j] || j + 1) + 1, ham: x.ham, baslik: y.baslik, sku: y.sku || null }; });
      await c.query('DELETE FROM ice_aktarim_satir WHERE aktarim_id=$1', [id]);
      for (let a = 0; a < neu.length; a += 500)
        await c.query(`INSERT INTO ice_aktarim_satir(aktarim_id, sira, ham, baslik, sku) SELECT $1, x.sira, x.ham, x.baslik, x.sku FROM jsonb_to_recordset($2::jsonb) x(sira int, ham jsonb, baslik text, sku text)`, [id, JSON.stringify(neu.slice(a, a + 500))]);
      await c.query('COMMIT'); return { ok: true };
    } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
  },
};

if (!isMainThread && workerData?.aktarimGorev) {
  try { require('os').setPriority(0, 10); } catch { /* unter Windows ohne Wirkung */ }   // Linux: gilt nur für diesen Thread
  GOREV[workerData.aktarimGorev](workerData.daten).then((ok) => parentPort.postMessage({ ok }), (e) => parentPort.postMessage({ hata: e.message, kod: typeof e.kod === 'string' ? e.kod : null }))
    .finally(() => require('../../db/pool').pool.end().catch(() => {}));
}

let laufend = 0; const wartend = [];
const weiter = () => { while (laufend < ZUGLEICH && wartend.length) { laufend++; wartend.shift()(); } };
async function calistir(gorev, daten) {
  await new Promise((r) => { wartend.push(r); weiter(); });
  try {
    return await new Promise((ok, nein) => {
      const w = new Worker(__filename, { workerData: { aktarimGorev: gorev, daten }, resourceLimits: { maxOldGenerationSizeMb: HEAP_MB } });
      const uhr = setTimeout(() => { nein(Object.assign(new Error('Zeitgrenze'), { kod: 'COK_SATIR' })); w.terminate(); }, ZEIT_MS);
      w.once('message', (m) => { clearTimeout(uhr); if ('ok' in m) ok(m.ok); else nein(Object.assign(new Error(m.hata), { kod: m.kod })); });
      w.once('error', (e) => { clearTimeout(uhr); nein(Object.assign(new Error(e.message), { kod: e.code === 'ERR_WORKER_OUT_OF_MEMORY' ? 'COK_SATIR' : null })); });
      w.once('exit', () => { clearTimeout(uhr); nein(new Error('Thread ohne Ergebnis beendet')); });
    });
  } finally { laufend--; weiter(); }
}
module.exports = { calistir };
