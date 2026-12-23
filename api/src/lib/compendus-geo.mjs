// Compendus Länderfreigabe — Baustein für Node/Express (ab Node 18), ohne weitere Pakete.
//   import { compendusGeo } from './compendus-geo.mjs';
//   app.use(compendusGeo({ url: process.env.COMPENDUS_GEO_URL, cacheFile: './compendus-geo.json' }));   // vor allen Routen
// Die Regel kommt aus dem Compendus-Security-Panel und wird jede Minute abgeholt. Ist das Panel nicht erreichbar, gilt die
// letzte bekannte Regel weiter; gab es noch keine, wird niemand gesperrt. Ohne Länderangabe (kein Cloudflare) wird nie gesperrt.
// Gezählt werden Besucher je Land und Tag. Die IP-Adresse bleibt dabei nur als Prüfwert mit täglich neuem Zufallsschlüssel im
// Arbeitsspeicher; gemeldet wird nur die Zahl je Land.
import net from 'node:net';
import fs from 'node:fs';
import crypto from 'node:crypto';

const BOT = /bot|crawl|spider|slurp|preview|monitor|scan|curl|wget|python|java\/|go-http|axios|node-fetch|headless/i;

const PAGE = `<!doctype html><html lang="tr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Erişim yok</title>
<body style="font:16px/1.6 system-ui,sans-serif;max-width:560px;margin:12vh auto;padding:0 20px;color:#16202c"><h1 style="font-size:22px">Bu site bulunduğunuz ülkeden açılamıyor.</h1>
<p>VPN kullanıyorsanız kapatıp yeniden deneyin.</p><p lang="en">This website is not available in your country. If you use a VPN, please turn it off and try again.</p>
<p lang="de">Diese Webseite ist in Ihrem Land nicht verfügbar. Falls Sie ein VPN nutzen, schalten Sie es bitte aus.</p></body></html>`;

export function compendusGeo({ url, cacheFile = null, intervalMs = 60000, fetchFn = fetch, log = () => {} } = {}) {
  let rule = null, allowed = new Set(), nets = new net.BlockList(), blocked = {}, visits = {};
  let day = '', salt = '', seen = new Set();
  const own = ip => { const v = net.isIP(ip); return !!v && nets.check(ip, v === 6 ? 'ipv6' : 'ipv4'); };   // Google/Apple
  function count(country, ip, ua) {
    if (!rule || rule.mode === 'off' || !/^[A-Z][A-Z0-9]$/.test(country) || country === 'XX' || !net.isIP(ip) || !ua || BOT.test(ua) || own(ip)) return;
    const d = new Date().toISOString().slice(0, 10);
    if (d !== day) { day = d; salt = crypto.randomBytes(16).toString('hex'); seen = new Set(); }
    const h = crypto.createHash('sha256').update(salt + ip + '|' + ua).digest('base64').slice(0, 16);
    if (seen.has(h) || seen.size >= 200000) return;
    seen.add(h); visits[country] = (visits[country] || 0) + 1;
  }
  const apply = r => {
    if (!r || !Number.isInteger(r.version) || !['off', 'watch', 'on'].includes(r.mode) || !Array.isArray(r.countries) || (r.mode !== 'off' && !r.countries.length)) return false;
    const bl = new net.BlockList();
    for (const c of r.allowCidrs || []) { try { const [ip, b] = c.split('/'); bl.addSubnet(ip, +b, net.isIP(ip) === 6 ? 'ipv6' : 'ipv4'); } catch { /* Eintrag überspringen */ } }
    rule = r; allowed = new Set(r.countries); nets = bl; return true;
  };
  if (cacheFile) { try { apply(JSON.parse(fs.readFileSync(cacheFile, 'utf8'))); } catch { /* noch keine Datei */ } }

  async function sync() {
    if (!url) return;
    let sent = {}, sentV = {};
    try {
      const res = await fetchFn(url, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const r = await res.json(), old = rule && JSON.stringify(rule);
      if (!apply(r)) throw new Error('Regel ungültig');
      if (cacheFile && JSON.stringify(r) !== old) { fs.writeFileSync(cacheFile + '.tmp', JSON.stringify(r)); fs.renameSync(cacheFile + '.tmp', cacheFile); }
      sent = blocked; blocked = {}; sentV = visits; visits = {};
      const rep = await fetchFn(url + '/report', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ version: rule.version, mode: rule.mode, blocked: sent, visits: sentV }), signal: AbortSignal.timeout(8000) });
      if (!rep.ok) throw new Error('Rückmeldung HTTP ' + rep.status);
      sent = {}; sentV = {};
    } catch (e) {
      for (const [c, n] of Object.entries(sent)) blocked[c] = (blocked[c] || 0) + n;
      for (const [c, n] of Object.entries(sentV)) visits[c] = (visits[c] || 0) + n;
      log('compendus-geo: ' + (e && e.message || e));
    }
  }

  const isFree = (country, ip, path) => {
    if (!rule || rule.mode === 'off') return true;
    if (!/^[A-Z][A-Z0-9]$/.test(country) || country === 'XX' || allowed.has(country)) return true;
    if ((rule.exempt || []).some(x => x.endsWith('/') ? path.startsWith(x) : path === x)) return true;
    return own(ip);
  };
  function mw(req, res, next) {
    const country = String(req.headers['cf-ipcountry'] || '').toUpperCase(), path = String(req.originalUrl || req.url).split('?')[0];
    count(country, String(req.headers['cf-connecting-ip'] || ''), String(req.headers['user-agent'] || ''));
    if (isFree(country, String(req.headers['cf-connecting-ip'] || ''), path)) return next();
    blocked[country] = (blocked[country] || 0) + 1;
    if (rule.mode !== 'on') return next();
    res.statusCode = 403; res.setHeader('Cache-Control', 'no-store'); res.setHeader('X-Compendus-Geo', 'blocked');
    if (/^\/api\//.test(path)) { res.setHeader('Content-Type', 'application/json; charset=utf-8'); return res.end(JSON.stringify({ ok: false, error: 'country_blocked', message: 'Bu hizmet bulunduğunuz ülkede kullanılamıyor.' })); }
    res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.end(PAGE);
  }
  const timer = url ? setInterval(sync, intervalMs) : null; if (timer) timer.unref();
  mw.sync = sync; mw.stop = () => clearInterval(timer); mw.ready = sync();
  return mw;
}
