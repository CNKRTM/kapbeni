// Selbst-Aktualisierung der App (Burak 24.12.2026): signiertes Oberflächen-Paket aus dist-app/ veröffentlichen.
//   node araclar/app-paket.js yayinla [kanal]   nach `npm run build:app` (macht app-paket.sh)
//   node araclar/app-paket.js geri [kanal]      vorige Fassung mit neuer laufender Nummer erneut veröffentlichen
// Ablage /opt/kapbeni-indir/paket/<kanal>/: manifest.json {veri, imza}, d/<sha256>.gz (Inhalt je Datei, die App lädt nur Geändertes), gecmis/<sira>.json
// Schlüssel: /root/.kapbeni/app-paket.key (EC P-256, 0600, nie ausgeben). Öffentlicher Teil steht in der App (PaketDeposu.kt).
const fs = require('fs'), path = require('path'), crypto = require('crypto'), zlib = require('zlib');
const [, , is, kanal = 'test'] = process.argv; if (!/^(test|store)$/.test(kanal)) throw new Error('Kanal?');
const SRC = path.join(__dirname, '..', 'Kapbeni_Prod', 'src'), DIST = path.join(SRC, 'dist-app');
const KOK = path.join(process.env.PAKET_KOK || '/opt/kapbeni-indir/paket', kanal), D = path.join(KOK, 'd'), G = path.join(KOK, 'gecmis');
const KEY = process.env.PAKET_KEY || '/root/.kapbeni/app-paket.key'; const BEHALTEN = 8;
const schreib = (p, s) => { fs.writeFileSync(p + '.tmp', s); fs.renameSync(p + '.tmp', p); };
const gecmis = () => fs.readdirSync(G).filter((f) => /^\d+\.json$/.test(f)).sort((a, b) => parseInt(b) - parseInt(a));
const lesen = (f) => JSON.parse(JSON.parse(fs.readFileSync(path.join(G, f), 'utf8')).veri);
function veroeffentlichen(m) {
  const veri = JSON.stringify(m), imza = crypto.sign('sha256', Buffer.from(veri), fs.readFileSync(KEY)).toString('base64'), s = JSON.stringify({ veri, imza });
  schreib(path.join(G, m.sira + '.json'), s); schreib(path.join(KOK, 'manifest.json'), s);
  const alle = gecmis(); for (const f of alle.slice(BEHALTEN)) fs.unlinkSync(path.join(G, f));
  const noetig = new Set(alle.slice(0, BEHALTEN).flatMap((f) => lesen(f).dosyalar.map((x) => x[1] + '.gz')));
  for (const f of fs.readdirSync(D)) if (!noetig.has(f)) fs.unlinkSync(path.join(D, f));
  console.log(`App-Paket ${m.surum} (${m.sira}, ab vc ${m.min_kod}, ${m.dosyalar.length} Dateien) auf Kanal ${kanal}`);
}
fs.mkdirSync(D, { recursive: true }); fs.mkdirSync(G, { recursive: true });
const sira = Math.max(Math.floor(Date.now() / 1000), (parseInt(gecmis()[0]) || 0) + 1);
if (is === 'yayinla') {
  const dosyalar = []; let neu = 0;
  (function lauf(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) { lauf(p); continue; }
    const y = path.relative(DIST, p).split(path.sep).join('/'); if (y === 'paket.json') continue;
    if (!/^[A-Za-z0-9._@\/-]+$/.test(y) || y.includes('..')) throw new Error('Dateiname nicht erlaubt: ' + y);
    const b = fs.readFileSync(p), h = crypto.createHash('sha256').update(b).digest('hex'), z = path.join(D, h + '.gz');
    if (!fs.existsSync(z)) { const g = zlib.gzipSync(b, { level: 9 }); schreib(z, g); neu += g.length; }
    dosyalar.push([y, h, b.length]); } })(DIST);
  if (!dosyalar.some((x) => x[0] === 'index.html')) throw new Error('index.html fehlt');
  const m = { kanal, surum: fs.readFileSync(path.join(__dirname, '..', 'VERSION'), 'utf8').trim(), sira, min_kod: JSON.parse(fs.readFileSync(path.join(SRC, 'app-paket.json'), 'utf8')).min_kod, dosyalar };
  fs.writeFileSync(path.join(DIST, 'paket.json'), JSON.stringify(m)); veroeffentlichen(m); console.log(`Neu zu laden: ${(neu / 1048576).toFixed(1)} MB`);
} else if (is === 'geri') {
  const [jetzt, ...alt] = gecmis(); const s = lesen(jetzt).surum, z = alt.find((f) => lesen(f).surum !== s); if (!z) throw new Error('Keine ältere Fassung da');
  veroeffentlichen({ ...lesen(z), sira });
} else throw new Error('yayinla | geri');
