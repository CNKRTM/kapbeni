// ════════════════════════════════════════════════════════════════════════════
//  Sicherungsziel NAS (TrueNAS über Tailscale, Anbieter nas_yedek) — Y3.
//
//  - Kein CIFS-Mount: Transport ist rsync über ssh. Kein Mount kann still
//    sterben; jede Operation hat eine Frist, die mit der Dateigröße wächst.
//  - Nur rsync-Aufrufe (auch Rücklese, Liste, Löschen), damit der Schlüssel auf
//    dem NAS per rrsync auf das Dataset beschränkt werden kann.
//  - Atomar: rsync schreibt in eine versteckte Temp-Datei und benennt erst
//    nach vollständiger Übertragung um. Ein Abbruch hinterlässt nie den echten
//    Namen. „Doğrulandı“ = Datei zurückgeholt, sha256 gleich.
//  - Der SSH-Schlüssel liegt nur als Datei (Standard /root/.ssh/kapbeni_yedek).
// ════════════════════════════════════════════════════════════════════════════
const { execFile } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

async function ayar() {
  if (process.env.YEDEK_NAS_TEST) { try { return JSON.parse(process.env.YEDEK_NAS_TEST); } catch { return null; } }
  try {
    const a = await require('./entegrasyon').ayar('nas_yedek');
    const d = a.degerler;
    if (a.mod !== 'live' || !d.host || !d.kullanici) return null;
    return d;
  } catch { return null; }
}

const frist = (bayt = 0) => 60000 + Math.ceil(bayt / (1024 * 1024)) * 2000;   // NAS-Weg kann über DERP laufen
function calistir(bin, args, ms) {
  return new Promise((ok, red) => {
    execFile(bin, args, { timeout: ms, maxBuffer: 32 * 1024 * 1024, killSignal: 'SIGKILL' }, (e, out, err) => {
      if (e) { const x = new Error(`${bin} ${e.killed ? 'zaman aşımı' : 'rc=' + e.code}: ${String(err || '').trim().slice(-300)}`); x.code = e.code; return red(x); }
      ok(String(out));
    });
  });
}
function relGuvenli(rel) {
  const k = path.posix.normalize(String(rel || '')).replace(/^\/+/, '');
  if (!k || k.startsWith('..') || k.includes('/../') || !/^[A-Za-z0-9._\-/]+$/.test(k)) throw new Error('Geçersiz yol: ' + rel);
  return k;
}
function sshOpt(cfg) {
  const anahtar = cfg.anahtar_dosya || '/root/.ssh/kapbeni_yedek';
  return `ssh -i ${anahtar} -p ${Number(cfg.port) || 22} -o BatchMode=yes -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new -o ConnectTimeout=15 -o ServerAliveInterval=15`;
}
const uzak = (cfg, rel = '') => `${cfg.kullanici}@${cfg.host}:${String(cfg.hedef_yol || '').replace(/\/+$/, '')}${rel ? '/' + rel : ''}`;
const shaDatei = (p) => new Promise((ok, red) => { const h = crypto.createHash('sha256'); fs.createReadStream(p).on('error', red).on('data', (d) => h.update(d)).on('end', () => ok(h.digest('hex'))); });

/** Datei kok/rel nach NAS:hedef_yol/rel (Ordner entstehen über --relative). */
async function gonder(cfg, kok, rel) {
  rel = relGuvenli(rel);
  const yerel = path.join(kok, rel);
  const boyut = fs.statSync(yerel).size;
  await calistir('rsync', ['-t', '--relative', '--chmod=F600,D700', '-e', sshOpt(cfg), `${kok.replace(/\/+$/, '')}/./${rel}`, uzak(cfg) + '/'], frist(boyut));
  return { rel, boyut };
}

/** Rücklese: Datei vom NAS holen und sha256 bilden. null = fehlt. */
async function uzakSha(cfg, rel, boyutTahmin = 0) {
  rel = relGuvenli(rel);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-nas-'));
  try {
    try { await calistir('rsync', ['-e', sshOpt(cfg), uzak(cfg, rel), tmp + '/geri'], frist(boyutTahmin)); }
    catch (e) { if (e.code === 23) return null; throw e; }   // 23 = Datei fehlt
    return { sha256: await shaDatei(tmp + '/geri'), boyut: fs.statSync(tmp + '/geri').size };
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

async function gonderVeDogrula(cfg, kok, rel, shaLokal) {
  const g = await gonder(cfg, kok, rel);
  const u = await uzakSha(cfg, g.rel, g.boyut);
  return { ...g, sha256: shaLokal, sha256_uzak: u ? u.sha256 : null, dogrulandi: !!u && u.sha256 === shaLokal && u.boyut === g.boyut };
}

async function indir(cfg, rel, hedefDosya) {
  rel = relGuvenli(rel);
  await calistir('rsync', ['-e', sshOpt(cfg), uzak(cfg, rel), hedefDosya + '.teil'], frist(1024 ** 3));
  fs.renameSync(hedefDosya + '.teil', hedefDosya);
  return { boyut: fs.statSync(hedefDosya).size, sha256: await shaDatei(hedefDosya) };
}

/** Rekursive Liste unter onek: [{ rel, boyut, mtime }]. */
async function listele(cfg, onek = '') {
  const o = onek ? relGuvenli(onek) : '';
  let out;
  try { out = await calistir('rsync', ['-r', '--list-only', '-e', sshOpt(cfg), uzak(cfg, o) + (o ? '/' : '/')], 120000); }
  catch (e) { if (e.code === 23) return []; throw e; }
  const liste = [];
  for (const z of out.split('\n')) {
    const m = z.match(/^-[rwx-]{9}\s+([\d,.]+)\s+(\d{4}\/\d{2}\/\d{2})\s+(\d{2}:\d{2}:\d{2})\s+(.+)$/);
    if (!m) continue;
    const ad = m[4];
    if (/(^|\/)\.[^/]+\.[A-Za-z0-9]{6}$/.test(ad)) continue;   // rsync-Temp einer laufenden Übertragung
    liste.push({ rel: (o ? o + '/' : '') + ad, boyut: Number(m[1].replace(/[,.]/g, '')), mtime: `${m[2].replace(/\//g, '-')}T${m[3]}Z` });
  }
  return liste;
}

/** Eine Datei löschen (rsync --delete mit Filter, rrsync-verträglich). */
async function sil(cfg, rel) {
  rel = relGuvenli(rel);
  const ordner = path.posix.dirname(rel), ad = path.posix.basename(rel);
  const bos = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-nas-bos-'));
  try {
    await calistir('rsync', ['-r', '--delete', `--include=${ad}`, '--exclude=*', '-e', sshOpt(cfg), bos + '/', uzak(cfg, ordner === '.' ? '' : ordner) + '/'], 120000);
  } finally { fs.rmSync(bos, { recursive: true, force: true }); }
  return true;
}

/** Probe: schreiben, zurücklesen (sha256), löschen. Echte Messung, kein Ping. */
async function yoklama(cfg) {
  const kok = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-nas-probe-'));
  const rel = `_test/probe-${Date.now()}-${process.pid}.txt`;
  try {
    fs.mkdirSync(path.join(kok, '_test'));
    fs.writeFileSync(path.join(kok, rel), 'kapbeni nas probe ' + new Date().toISOString());
    const sha = await shaDatei(path.join(kok, rel));
    const g = await gonderVeDogrula(cfg, kok, rel, sha);
    await sil(cfg, rel);
    if (!g.dogrulandi) throw new Error('Geri okuma başarısız (sha256 eşleşmedi)');
    if (await uzakSha(cfg, rel)) throw new Error('Deneme dosyası silinemedi');
    return `Yazma, sha256 geri okuma ve silme başarılı (${cfg.host})`;
  } finally { fs.rmSync(kok, { recursive: true, force: true }); }
}

// dosyaSha: sha256 einer lokalen Datei (früher aus yedekDepo.js, das mit dem R2-Ziel entfallen ist)
module.exports = { ayar, gonder, uzakSha, gonderVeDogrula, indir, listele, sil, yoklama, relGuvenli, sshOpt, dosyaSha: shaDatei };
