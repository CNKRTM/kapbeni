// ════════════════════════════════════════════════════════════════════════════
//  Fix 16 (E2E3 #5): Vorschau beim Teilen (Open Graph / Twitter Card) für İlan-Detail und Mağaza.
//
//  Die SPA arbeitet mit Hash-Adressen (/#/ilan/<uuid>); den Teil nach # bekommen Crawler (WhatsApp,
//  Telegram, Facebook, X …) nie zu sehen. Deshalb teilt die SPA jetzt /ilan/<uuid> bzw. /satici/<id>.
//  nginx leitet genau diese Pfade hierher (/api/og/ilan/<id>, /api/og/satici/<id>). Antwort = die normale
//  index.html der SPA mit passenden og:/twitter:-Tags; ein kleines Skript im <head> stellt für Menschen
//  sofort auf /#/ilan/<uuid> um (history.replaceState, kein zweiter Seitenaufruf).
//  - Nur öffentliche İlanlar (lib/oeffentlich) bekommen Titel/Bild; sonst die allgemeinen Tags der Startseite.
//  - og:image = Titelbild (_lg), nach „Arka planı kaldır“ die freigestellte Fassung (lib/bild.anaFotoSql).
//  - Texte Türkisch (Standardsprache); Inhalte der Nutzer werden nicht übersetzt.
//  - Fix 18: İlan-Seiten tragen product:category und JSON-LD Product mit google_product_category =
//    Google-ID des nächsten zugeordneten Knotens im Kategoriepfad (nur die Zahl, kein Google-Name).
// ════════════════════════════════════════════════════════════════════════════
const router = require('express').Router();
const fs = require('fs');
const path = require('path');
const { query } = require('../db/pool');
const { oeffentlichSql } = require('../lib/oeffentlich');
const { anaFotoSql } = require('../lib/bild');

const INDEX = process.env.KAPBENI_SPA_INDEX || path.join(__dirname, '..', '..', '..', 'Kapbeni_Prod', 'src', 'dist', 'index.html');
const HOSTS = new Set(['kapbeni.com', 'test.kapbeni.com']);
const SITE_AD = 'Kap Beni';
const STANDARD = { baslik: 'Kap Beni – Sıfır ve İkinci El İlanlar', aciklama: "Kap Beni – Sıfır ve ikinci el ürünler için ilan platformu", resim: '/og-kapbeni.png' };
const OG_RE = /<!-- og:start -->[\s\S]*?<!-- og:end -->/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

let _cache = { mtime: 0, html: '' };
function indexHtml() {
  try {
    const st = fs.statSync(INDEX);
    if (st.mtimeMs !== _cache.mtime) _cache = { mtime: st.mtimeMs, html: fs.readFileSync(INDEX, 'utf8') };
  } catch { /* alter Stand bleibt */ }
  return _cache.html;
}

const kacis = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const kisa = (s, n) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t; };
const fiyatTL = (n) => { const x = Number(n); return Number.isFinite(x) && x > 0 ? x.toLocaleString('tr-TR', { maximumFractionDigits: 0 }) + ' ₺' : ''; };

function kok(req) {
  const h = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(':')[0].toLowerCase();
  if (HOSTS.has(h)) return `https://${h}`;
  return (process.env.APP_PUBLIC_URL || 'https://kapbeni.com').replace(/\/+$/, '');
}
const mutlak = (k, u) => (!u ? null : /^https:\/\//.test(u) ? u : u.startsWith('/') ? k + u : null);

/** Tags als HTML (alles escaped). */
function etiketler({ baslik, aciklama, resim, url, tur = 'website', urun = null }) {
  const m = [
    ['property', 'og:site_name', SITE_AD], ['property', 'og:type', tur], ['property', 'og:title', baslik],
    ['property', 'og:description', aciklama], ['property', 'og:url', url], ['property', 'og:locale', 'tr_TR'],
    ...(resim ? [['property', 'og:image', resim], ['property', 'og:image:alt', baslik]] : []),
    ['name', 'twitter:card', resim ? 'summary_large_image' : 'summary'], ['name', 'twitter:title', baslik],
    ['name', 'twitter:description', aciklama], ...(resim ? [['name', 'twitter:image', resim]] : []),
    ...(urun && urun.google ? [['property', 'product:category', String(urun.google)]] : []),
  ];
  return '<!-- og:start -->\n    ' + m.map(([a, k, v]) => `<meta ${a}="${k}" content="${kacis(v)}" />`).join('\n    ')
    + `\n    <link rel="canonical" href="${kacis(url)}" />` + (urun ? '\n    ' + jsonLd(urun) : '') + '\n    <!-- og:end -->';
}

/** Fix 18: JSON-LD Product/Offer. „<“ wird maskiert, damit kein Nutzertext das Skript beenden kann. */
function jsonLd(u) {
  const d = { '@context': 'https://schema.org', '@type': 'Product', name: u.ad, ...(u.aciklama ? { description: u.aciklama } : {}),
    ...(u.resim ? { image: [u.resim] } : {}), url: u.url,
    ...(u.google ? { category: String(u.google), additionalProperty: [{ '@type': 'PropertyValue', name: 'google_product_category', value: String(u.google) }] } : {}),
    ...(u.fiyat > 0 ? { offers: { '@type': 'Offer', price: String(u.fiyat), priceCurrency: 'TRY', availability: 'https://schema.org/InStock', url: u.url } } : {}) };
  return `<script type="application/ld+json">${JSON.stringify(d).replace(/</g, '\\u003c')}</script>`;
}

/** index.html mit eigenen Tags, Titel, Beschreibung und Hash-Umleitung. */
function sayfa(req, o, hash) {
  let html = indexHtml();
  if (!html) return null;
  const tags = etiketler(o);
  html = OG_RE.test(html) ? html.replace(OG_RE, tags) : html.replace('</head>', `    ${tags}\n  </head>`);
  html = html.replace(/<title>[\s\S]*?<\/title>/, `<title>${kacis(o.baslik)}</title>`);
  html = html.replace(/<meta name="description" content="[^"]*" \/>/, `<meta name="description" content="${kacis(o.aciklama)}" />`);
  // Menschen: sofort zur Hash-Adresse der SPA (vor dem Laden der App); Crawler lesen nur die Tags
  const ziel = JSON.stringify('/#' + hash).replace(/</g, '\\u003c');
  html = html.replace('<head>', `<head>\n    <script>if(!location.hash){history.replaceState(null,'',${ziel})}</script>`);
  return html;
}

function gonder(res, html) {
  if (!html) return res.status(503).type('text/plain').send('Kap Beni');
  res.set('Cache-Control', 'public, max-age=300');
  // Diese Antwort IST die SPA-Seite (sonst liefert nginx index.html ohne diese Köpfe). helmet-Köpfe der API
  // entfernen, die die Seite verändern: CSP „script-src 'self'“ blockte das Umleitungs-Skript (Fund Kurz-
  // Verifikation 11.12.) und würde Turnstile/externe Bilder sperren; COOP stört Anmelde-Popups.
  for (const k of ['Content-Security-Policy', 'Cross-Origin-Opener-Policy', 'Referrer-Policy', 'Origin-Agent-Cluster']) res.removeHeader(k);
  res.type('html').send(html);
}

router.get('/ilan/:id', async (req, res) => {
  const k = kok(req);
  const id = String(req.params.id || '');
  let o = { ...STANDARD, resim: mutlak(k, STANDARD.resim), url: `${k}/ilan/${encodeURIComponent(id)}` };
  try {
    if (UUID_RE.test(id) || /^\d{1,10}$/.test(id)) {
      const { rows: [i] } = await query(`SELECT i.uuid, i.baslik, i.aciklama, i.fiyat, i.sehir, ${anaFotoSql('i')} AS foto,
          (SELECT z.google_id FROM kategoriler k JOIN kategoriler z ON z.id = ANY(k.yol)
            WHERE k.id = i.kategori_id AND z.google_id IS NOT NULL ORDER BY array_position(k.yol, z.id) DESC LIMIT 1) AS google
        FROM ilanlar i WHERE ${UUID_RE.test(id) ? 'i.uuid=$1::uuid' : 'i.id=$1::int'} AND ${oeffentlichSql('i', { satildi: true })}`, [id]);   // Fix 29: verkaufte bleiben teilbar
      if (i) {
        const teile = [fiyatTL(i.fiyat), i.sehir].filter(Boolean).join(' · ');
        const metin = kisa(i.aciklama, 160);
        o = { tur: 'product', baslik: `${kisa(i.baslik, 90)} | ${SITE_AD}`, aciklama: kisa([teile, metin].filter(Boolean).join(' – '), 200) || STANDARD.aciklama,
          resim: mutlak(k, i.foto) || o.resim, url: `${k}/ilan/${i.uuid}` };
        o.urun = { ad: kisa(i.baslik, 150), aciklama: kisa(i.aciklama, 500), resim: mutlak(k, i.foto), url: o.url,
          fiyat: Number(i.fiyat) || 0, google: i.google || null };
      }
    }
  } catch (e) { console.warn('[og] ilan:', e.message); }
  gonder(res, sayfa(req, o, `/ilan/${id}`));
});

router.get('/satici/:id', async (req, res) => {
  const k = kok(req);
  const id = String(req.params.id || '');
  let o = { ...STANDARD, resim: mutlak(k, STANDARD.resim), url: `${k}/satici/${encodeURIComponent(id)}` };
  try {
    if (UUID_RE.test(id) || /^\d{1,10}$/.test(id)) {
      const { rows: [u] } = await query(`SELECT u.*, (SELECT count(*)::int FROM ilanlar i WHERE i.user_id=u.id AND ${oeffentlichSql('i')}) AS ilan_sayisi,
          (SELECT ${anaFotoSql('i')} FROM ilanlar i WHERE i.user_id=u.id AND ${oeffentlichSql('i')} ORDER BY i.created_at DESC LIMIT 1) AS son_foto
        FROM users u WHERE ${UUID_RE.test(id) ? 'u.uuid=$1::uuid' : 'u.id=$1::int'} AND u.silindi_at IS NULL AND COALESCE(u.durum,'aktif')='aktif'`, [id]);
      if (u) {
        const ad = require('../lib/gorunenAd').gorunenAd(u) || SITE_AD;
        const kurumsal = u.hesap_tipi === 'kurumsal';
        o = { tur: 'profile', baslik: `${kisa(ad, 80)}${kurumsal ? ' – Mağaza' : ''} | ${SITE_AD}`,
          aciklama: kisa(`${kurumsal ? 'Kurumsal satıcı' : 'Satıcı'} · ${u.ilan_sayisi} ilan${u.sehir ? ' · ' + u.sehir : ''} – Kap Beni`, 200),
          resim: mutlak(k, u.avatar_url) || mutlak(k, u.son_foto) || o.resim, url: `${k}/satici/${u.uuid || id}` };
      }
    }
  } catch (e) { console.warn('[og] satici:', e.message); }
  gonder(res, sayfa(req, o, `/satici/${id}`));
});

module.exports = router;
module.exports._test = { etiketler, sayfa, kacis, indexHtml, jsonLd };
