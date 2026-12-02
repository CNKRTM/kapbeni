// Meilisearch-Index „ilanlar“ einmal vollständig neu aufbauen (Stufe B, 07, 02.12.2026).
//   cd /opt/kapbeni/api && node scripts/reindex.js
// Setzt die Index-Einstellungen (Suchfelder, Facetten, Synonyme, Tippfehler), schreibt alle
// öffentlich sichtbaren İlanlar und entfernt Reste, die nicht (mehr) sichtbar sind.
// Wartet, bis Meili alle Aufgaben abgearbeitet hat, und gibt die Dokumentzahl aus.
const { reindexAll } = require('../src/lib/meiliSync')
const { meili } = require('../src/lib/meili')
const { pool } = require('../src/db/pool')

;(async () => {
  const r = await reindexAll()
  if (r.hata) { console.error('Fehler:', r.hata); process.exit(1) }
  for (let i = 0; i < 60; i++) {
    const t = await meili('GET', '/tasks?indexUids=ilanlar&statuses=enqueued,processing&limit=1')
    if (!t.results || !t.results.length) break
    await new Promise((ok) => setTimeout(ok, 1000))
  }
  const fehl = await meili('GET', '/tasks?indexUids=ilanlar&statuses=failed&limit=3')
  const st = await meili('GET', '/indexes/ilanlar/stats')
  console.log(`Sichtbar: ${r.sichtbar}, entfernt: ${r.entfernt}, im Index: ${st.numberOfDocuments}`)
  if (fehl.results && fehl.results.length) console.log('Letzte fehlgeschlagene Aufgaben:', fehl.results.map((x) => `${x.type}: ${x.error && x.error.message}`).join(' | '))
  await pool.end().catch(() => {})
  process.exit(0)
})().catch((e) => { console.error(e.message); process.exit(1) })
