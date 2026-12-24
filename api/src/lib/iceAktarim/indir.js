// Händler-Import: Bilder von den Adressen des Händlers holen. SSRF-Schutz: nur http/https auf Port 80/443, jede
// aufgelöste IP geprüft und genau diese IP verbunden (kein DNS-Rebinding), höchstens 3 Umleitungen, 25 MB, 15 s.
const dns = require('dns'); const http = require('http'); const https = require('https'); const net = require('net');
const MAX = 25 * 1024 * 1024;   // Annahme; gespeichert wird nur die verkleinerte Fassung
const sperre = new net.BlockList();
for (const [a, b] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]]) sperre.addSubnet(a, b, 'ipv4');
const oeffentlicheV6 = new net.BlockList(); oeffentlicheV6.addSubnet('2000::', 3, 'ipv6');
for (const [a, b] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]]) sperre.addSubnet(a, b, 'ipv6');
function ipErlaubt(ip) {
  const v = net.isIP(ip); if (v === 4) return !sperre.check(ip, 'ipv4');
  return v === 6 && oeffentlicheV6.check(ip, 'ipv6') && !sperre.check(ip, 'ipv6');
}
const lookup = (host, opt, cb) => dns.lookup(host, { all: true, verbatim: false }, (e, l) => {
  if (e) return cb(e);
  if (!l.length || l.some((x) => !ipErlaubt(x.address))) return cb(Object.assign(new Error('adres'), { kod: 'GORSEL_ADRES' }));
  return opt && opt.all ? cb(null, l) : cb(null, l[0].address, l[0].family);
});
const fehler = (kod) => Object.assign(new Error(kod), { kod });
function einmal(url) {
  return new Promise((ok, nein) => {
    let u; try { u = new URL(url); } catch { return nein(fehler('GORSEL_ADRES')); }
    const ip = u.hostname.replace(/^\[|\]$/g, '');
    if (!/^https?:$/.test(u.protocol) || u.username || u.password || (u.port && !['80', '443'].includes(u.port)) || (net.isIP(ip) && !ipErlaubt(ip))) return nein(fehler('GORSEL_ADRES'));
    const r = (u.protocol === 'https:' ? https : http).get(u, { lookup, agent: false, headers: { 'User-Agent': 'KapBeni-Import/1.0', Accept: 'image/jpeg,image/png,image/webp;q=0.9' } }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) { res.resume(); try { return ok({ weiter: new URL(res.headers.location, u).href }); } catch { return nein(fehler('GORSEL_ADRES')); } }
      if (res.statusCode !== 200) { res.resume(); return nein(fehler('GORSEL_YOK')); }
      if (Number(res.headers['content-length']) > MAX) { r.destroy(); return nein(fehler('GORSEL_BUYUK')); }
      const t = []; let n = 0;
      res.on('data', (d) => { n += d.length; if (n > MAX) { r.destroy(); nein(fehler('GORSEL_BUYUK')); } else t.push(d); });
      res.on('end', () => ok({ puffer: Buffer.concat(t) })); res.on('error', nein);
    });
    const uhr = setTimeout(() => r.destroy(fehler('GORSEL_SURE')), 15000); r.on('close', () => clearTimeout(uhr));
    r.on('error', (e) => nein(e.kod ? e : fehler('GORSEL_YOK')));
  });
}
/** Echter Bildtyp aus den ersten Bytes, sonst null */
function bildTyp(b) {
  if (!b || b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg';
  if (b.readUInt32BE(0) === 0x89504e47) return 'image/png';
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}
async function bildHolen(url) {
  let u = url;
  for (let i = 0; i < 4; i++) { const r = await einmal(u); if (r.puffer) { if (!bildTyp(r.puffer)) throw fehler('GORSEL_TUR'); return r.puffer; } u = r.weiter; }
  throw fehler('GORSEL_ADRES');
}
module.exports = { MAX, bildHolen, bildTyp, ipErlaubt };
