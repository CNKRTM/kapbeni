// Länderfreigabe (Compendus, Burak 23.12.2026: „nur beobachten“). Der Baustein compendus-geo.mjs ist unverändert von
// https://security.compendus.com/assets/geo/compendus-geo.mjs; die Regel (off/watch/on, Länder, Ausnahmen) kommt aus dem Panel.
// Die Adresse COMPENDUS_GEO_URL enthält einen Schlüssel und steht nur in /etc/kapbeni.env. Fehlt sie, kommt jeder durch.
// nginx fragt für statische Seiten /_geo ab (ops/nginx/ulke-kapisi.conf), die API läuft direkt durch diese Middleware.
// Testinstanz: abgeschaltet, damit sie keine Zählung an das Panel meldet.
const url = process.env.KAPBENI_TEST_INSTANZ === '1' ? '' : (process.env.COMPENDUS_GEO_URL || '').trim();
let kapi = null;
if (url) {
  // Fehlertext nie mit Adresse ausgeben (Schlüssel)
  const log = (m) => console.error(String(m).split(url).join('[adres]'));
  import('./compendus-geo.mjs')
    .then(({ compendusGeo }) => { kapi = compendusGeo({ url, cacheFile: '/var/lib/kapbeni/compendus-geo.json', log }); })
    .catch((e) => log('[ulke] init skipped: ' + e.message));
}
module.exports = (req, res, next) => (kapi ? kapi(req, res, next) : next());
