// ════════════════════════════════════════════════════════════════════════════
//  Fix 31 (Punkt 7, Burak 20.12.2026): Gelöschte Medien gezielt aus dem Cloudflare-Cache nehmen.
//
//  Ohne Purge bleibt ein gelöschtes Foto am Cloudflare-Rand abrufbar, bis der Cache abläuft
//  (beobachtet: max-age 14400 = 4 h), obwohl der Server schon 404 liefert.
//
//  Aktiv nur, wenn für die Zone kapbeni.com ein API-Token mit dem Recht „Cache Purge“ hinterlegt ist:
//    /etc/kapbeni.env  KAPBENI_CF_ZONE_ID=<Zone-ID>  KAPBENI_CF_PURGE_TOKEN=<Token>
//  Fehlt eines davon, tut die Funktion nichts (einmal Hinweis im Log). Es wird kein Token angelegt und
//  keine Cloudflare-Einstellung geändert – nur POST /zones/<id>/purge_cache mit den Datei-Adressen.
//  Die Testinstanz ruft Cloudflare nie auf (außer mit KAPBENI_CF_API_BASE auf einen lokalen Test-Server).
//  Aufruf aus lib/medyaDepo.js sil() für jede gelöschte öffentliche Datei (ilanlar, avatars, slider, site).
// ════════════════════════════════════════════════════════════════════════════
const HOSTS = () => String(process.env.KAPBENI_CF_PURGE_HOSTS || 'kapbeni.com,www.kapbeni.com,test.kapbeni.com')
  .split(',').map((h) => h.trim()).filter(Boolean);
const API = () => (process.env.KAPBENI_CF_API_BASE || 'https://api.cloudflare.com/client/v4').replace(/\/$/, '');
const JE_AUFRUF = 30;   // Cloudflare: höchstens 30 Adressen je purge_cache-Aufruf

let hinweisGegeben = false;

function aktiv() {
  if (!process.env.KAPBENI_CF_ZONE_ID || !process.env.KAPBENI_CF_PURGE_TOKEN) return false;
  if (process.env.KAPBENI_TEST_INSTANZ === '1' && !process.env.KAPBENI_CF_API_BASE) return false;
  return true;
}

/** Schlüssel 'ilanlar/x.webp' → alle öffentlichen Adressen dieser Datei. */
function adressen(keys) {
  const out = [];
  for (const k of keys) for (const h of HOSTS()) out.push(`https://${h}/uploads/${k}`);
  return out;
}

/** Purge für die gegebenen Medien-Schlüssel. Wirft nie; liefert die Zahl der gemeldeten Adressen. */
async function temizle(keys) {
  const liste = [...new Set([keys].flat().filter((k) => typeof k === 'string' && k))];
  if (!liste.length) return 0;
  if (!aktiv()) {
    if (!hinweisGegeben && process.env.KAPBENI_TEST_INSTANZ !== '1') {
      hinweisGegeben = true;
      console.warn('[cdn] Kein Cloudflare-Purge-Token (KAPBENI_CF_ZONE_ID/KAPBENI_CF_PURGE_TOKEN) – gelöschte Medien bleiben bis zum Cache-Ablauf am Rand.');
    }
    return 0;
  }
  const urls = adressen(liste);
  let n = 0;
  for (let i = 0; i < urls.length; i += JE_AUFRUF) {
    const teil = urls.slice(i, i + JE_AUFRUF);
    try {
      const r = await fetch(`${API()}/zones/${encodeURIComponent(process.env.KAPBENI_CF_ZONE_ID)}/purge_cache`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${process.env.KAPBENI_CF_PURGE_TOKEN}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ files: teil }),
        signal: AbortSignal.timeout(10000),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || j.success === false) throw new Error(`HTTP ${r.status}`);
      n += teil.length;
    } catch (e) {
      console.error('[cdn] Purge fehlgeschlagen:', e.message);
    }
  }
  return n;
}

module.exports = { temizle, aktiv, adressen };
