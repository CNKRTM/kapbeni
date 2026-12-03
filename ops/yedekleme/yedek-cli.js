#!/usr/bin/env node
// ════════════════════════════════════════════════════════════════════════════
//  Yedekleme: Node-Helfer für die Shell-Skripte (Y1–Y8).
//
//  Die Skripte entschlüsseln keine Zugangsdaten selbst: R2/NAS-Zugänge liest
//  dieser Helfer über entegrasyon.ayar() (r2_yedek, nas_yedek). Er schreibt
//  yedek_gecmisi, yedek_dosyalari (Hauptbuch), yedek_olaylari und
//  yedek_geri_yukleme. Ausgaben enthalten nie Geheimnisse.
//
//  Testschalter (nur Testläufe, nie in /etc/kapbeni.env):
//    YEDEK_ZORLA=1  aktif-mi gilt als aktiv      YEDEK_TEST=1  Zeilen test_verisi, keine Mail
//    YEDEK_KOK=…    anderer Arbeitsordner         YEDEK_R2_TEST / YEDEK_NAS_TEST  Fake-Ziele
// ════════════════════════════════════════════════════════════════════════════
const fs = require('fs');
const path = require('path');
const API = path.join(__dirname, '..', '..', 'api');
const { pool, query } = require(path.join(API, 'src', 'db', 'pool'));
const entegrasyon = require(path.join(API, 'src', 'lib', 'entegrasyon'));
const r2 = require(path.join(API, 'src', 'lib', 'yedekDepo'));
const nas = require(path.join(API, 'src', 'lib', 'nasYedek'));

const TEST = process.env.YEDEK_TEST === '1';
const ZORLA = process.env.YEDEK_ZORLA === '1';

async function ayar(anahtar, yedek = null) {
  const { rows } = await query('SELECT deger FROM yedek_ayarlari WHERE anahtar=$1', [anahtar]);
  return rows[0] ? rows[0].deger : yedek;
}
async function kok() { return process.env.YEDEK_KOK || (await ayar('hedefler', {}))?.yerel?.kok || '/var/backups/kapbeni'; }
async function aktifMi() { return (await ayar('aktif', false)) === true; }

/** Aktive Fernziele: Schalter in yedek_ayarlari.hedefler UND Integration live + vollständig. */
async function hedefler() {
  const h = await ayar('hedefler', {});
  const r2Cfg = await r2.ayar(), nasCfg = await nas.ayar();
  const testmodus = !!(process.env.YEDEK_R2_TEST || process.env.YEDEK_NAS_TEST);
  return {
    r2: r2Cfg && (h?.r2?.aktif === true || (testmodus && !!process.env.YEDEK_R2_TEST)) ? r2Cfg : null,
    nas: nasCfg && (h?.nas?.aktif === true || (testmodus && !!process.env.YEDEK_NAS_TEST)) ? nasCfg : null,
  };
}

// ── Hauptbuch ────────────────────────────────────────────────────────────────
async function dosyaKaydet({ hedef, tur, yol, boyut, sha256, gecmisId = null, dogrulandi = false, mtime = null }) {
  await query(`INSERT INTO yedek_dosyalari(hedef,tur,yol,boyut,sha256,gecmis_id,dogrulandi_at,mtime,test_verisi)
      VALUES($1,$2,$3,$4,$5,$6,CASE WHEN $7 THEN now() END,COALESCE($8::timestamptz,now()),$9)
    ON CONFLICT (hedef,yol) DO UPDATE SET boyut=EXCLUDED.boyut, sha256=EXCLUDED.sha256, gecmis_id=COALESCE(EXCLUDED.gecmis_id,yedek_dosyalari.gecmis_id),
      dogrulandi_at=CASE WHEN $7 THEN now() ELSE NULL END, mtime=EXCLUDED.mtime, silindi_at=NULL, silme_gerekce=NULL`,
  [hedef, tur, yol, boyut, sha256, gecmisId, !!dogrulandi, mtime, TEST]);
}
async function hedefDurum(gecmisId, hedef, durum) {
  if (!gecmisId) return;
  await query(`UPDATE yedek_gecmisi SET hedefler = hedefler || jsonb_build_object($2::text, $3::jsonb) WHERE id=$1`, [gecmisId, hedef, JSON.stringify(durum)]);
}

/** Datei an alle aktiven Ziele liefern und zurücklesen. Rückgabe { ok, hedefler }. */
async function hedefGonder(gecmisId, tur, rel, sha, { yerelsiz = false } = {}) {
  const k = await kok();
  const yerel = path.join(k, rel);
  const boyut = fs.statSync(yerel).size;
  if (!yerelsiz) await dosyaKaydet({ hedef: 'yerel', tur, yol: rel, boyut, sha256: sha, gecmisId, dogrulandi: true });
  if (!yerelsiz) await hedefDurum(gecmisId, 'yerel', { durum: 'dogrulandi', yol: yerel, sha256_uzak: sha, dogrulandi_at: new Date().toISOString(), dayanak: 'yerel sha256' });
  const h = await hedefler(); const sonuc = { yerel: 'dogrulandi' }; let ok = true;
  for (const [ad, cfg] of Object.entries(h)) {
    if (!cfg) { sonuc[ad] = 'kapali'; await hedefDurum(gecmisId, ad, { durum: 'kapali' }); continue; }
    let erg = null, hata = null;
    for (let deneme = 1; deneme <= 2 && !erg?.dogrulandi; deneme++) {
      try { erg = ad === 'r2' ? await r2.yukleVeDogrula(cfg, yerel, rel) : await nas.gonderVeDogrula(cfg, k, rel, sha); }
      catch (e) { hata = e.message; erg = null; }
    }
    if (erg?.dogrulandi) {
      await dosyaKaydet({ hedef: ad, tur, yol: rel, boyut, sha256: erg.sha256_uzak, gecmisId, dogrulandi: true });
      await hedefDurum(gecmisId, ad, { durum: 'dogrulandi', yol: rel, sha256_uzak: erg.sha256_uzak, dogrulandi_at: new Date().toISOString(), dayanak: 'hedeften geri okundu, sha256 eşit' });
      sonuc[ad] = 'dogrulandi';
    } else {
      ok = false;
      const m = hata || `sha256 eşleşmedi (uzak ${erg?.sha256_uzak || 'yok'})`;
      await hedefDurum(gecmisId, ad, { durum: 'hata', yol: rel, hata: m, sha256_uzak: erg?.sha256_uzak || null });
      sonuc[ad] = 'hata: ' + m;
    }
  }
  return { ok, hedefler: sonuc };
}

/** Sicherung holen: lokal → NAS → R2 (oder nur `tercih`), sha256 gegen das Hauptbuch. */
async function getir(rel, hedefDosya, { tercih = null } = {}) {
  const { rows } = await query(`SELECT hedef, sha256, boyut FROM yedek_dosyalari WHERE yol=$1 AND silindi_at IS NULL ORDER BY hedef`, [rel]);
  const soll = rows.find((r) => r.sha256)?.sha256;
  if (!soll) throw new Error('Hauptbuch kennt keinen sha256 für ' + rel);
  const k = await kok(); const h = await hedefler();
  const sira = (tercih ? [tercih] : ['yerel', 'nas', 'r2']);
  const denemeler = [];
  for (const q of sira) {
    try {
      let erg;
      if (q === 'yerel') { const p = path.join(k, rel); if (!fs.existsSync(p)) throw new Error('yok'); fs.copyFileSync(p, hedefDosya); erg = { sha256: await r2.dosyaSha(hedefDosya) }; }
      else if (q === 'nas') { if (!h.nas) throw new Error('kapalı'); erg = await nas.indir(h.nas, rel, hedefDosya); }
      else if (q === 'r2') { if (!h.r2) throw new Error('kapalı'); erg = await r2.indir(h.r2, rel, hedefDosya); }
      if (erg.sha256 !== soll) { fs.rmSync(hedefDosya, { force: true }); throw new Error('sha256 eşleşmedi'); }
      return { kaynak: q, sha256: erg.sha256 };
    } catch (e) { denemeler.push(`${q}: ${e.message}`); }
  }
  throw new Error('Yedek alınamadı: ' + denemeler.join('; '));
}

// ── Alarme ──────────────────────────────────────────────────────────────────
async function alarm(tip, seviye, mesaj) {
  const { rows } = await query(`INSERT INTO yedek_olaylari(tip,seviye,mesaj,test) VALUES($1,$2,$3,$4)
     ON CONFLICT (tip) WHERE cozuldu_at IS NULL DO UPDATE SET son=now(), adet=yedek_olaylari.adet+1, mesaj=EXCLUDED.mesaj, seviye=EXCLUDED.seviye
     RETURNING id, mail_at, adet`, [tip, seviye, String(mesaj).slice(0, 1000), TEST]);
  const z = rows[0];
  if (seviye === 'bilgi') return z;
  const b = await ayar('bildirim', {});
  const bekle = (Number(b?.cooldown_dk) || 120) * 60000;
  if (TEST || !b?.eposta || (z.mail_at && Date.now() - new Date(z.mail_at).getTime() < bekle)) return z;
  try {
    const { sendMail } = require(path.join(API, 'src', 'utils', 'mailer'));
    const r = await sendMail({ to: b.eposta, subject: `[Kap Beni Yedekleme] ${seviye === 'kritik' ? 'KRİTİK' : 'Uyarı'}: ${tip}`,
      text: `${mesaj}\n\nAdmin → Sistem → Yedekleme\n(Bu tür için ${b.cooldown_dk || 120} dk içinde tekrar e-posta gönderilmez.)` });
    if (r?.gonderildi) await query('UPDATE yedek_olaylari SET mail_at=now() WHERE id=$1', [z.id]);
  } catch (e) { console.error('[yedek] mail', e.message); }
  return z;
}
async function alarmCoz(tip) { await query('UPDATE yedek_olaylari SET cozuldu_at=now() WHERE tip=$1 AND cozuldu_at IS NULL', [tip]); }

function metaOku(k, ad) { try { return JSON.parse(fs.readFileSync(path.join(k, 'meta', ad + '.json'), 'utf8')); } catch { return null; } }
function metaYaz(k, ad, obj) {
  const d = path.join(k, 'meta'); fs.mkdirSync(d, { recursive: true });
  const p = path.join(d, ad + '.json'); fs.writeFileSync(p + '.tmp', JSON.stringify({ ...obj, zaman: new Date().toISOString() }, null, 1)); fs.renameSync(p + '.tmp', p);
}

/** Feste Regeln (alle 10 min aus pitr-izleme.sh). „Ungemessen“ ist nicht rot; vor Rot eine zweite Messung. */
async function alarmKontrol() {
  const k = await kok(); const h = await hedefler(); const s = await ayar('saklama', {}); const sonuc = [];
  const kural = async (tip, kosul, seviye, mesaj) => { if (kosul) { await alarm(tip, seviye, mesaj); sonuc.push(tip); } else await alarmCoz(tip); };
  // 1) letzte verifizierte Nachtsicherung
  const { rows: g } = await query(`SELECT bitis FROM yedek_gecmisi WHERE tur='gece' AND durum='basarili' AND NOT test_verisi ORDER BY bitis DESC LIMIT 1`);
  const saat = g[0] ? (Date.now() - new Date(g[0].bitis).getTime()) / 3600000 : null;
  await kural('gece_eski', saat == null || saat > 26, saat == null ? 'uyari' : 'kritik',
    saat == null ? 'Henüz başarılı gece yedeği yok' : `Son doğrulanmış gece yedeği ${Math.round(saat)} saat önce (> 26 saat)`);
  // 2/3) Zielproben (zweimal messen)
  for (const [ad, cfg] of Object.entries(h)) {
    if (!cfg) { await alarmCoz(ad + '_yoklama'); continue; }
    let hata = null;
    for (let i = 0; i < 2; i++) {
      try { ad === 'r2' ? await r2.baglantiTesti(cfg) : await nas.yoklama(cfg); hata = null; break; }
      catch (e) { hata = e.message; await new Promise((r) => setTimeout(r, 3000)); }
    }
    metaYaz(k, ad + '-yoklama', { ok: !hata, mesaj: hata || 'ok' });
    await kural(ad + '_yoklama', !!hata, 'kritik', `${ad.toUpperCase()} yoklaması başarısız: ${hata}`);
  }
  // 4) Warteschlange: lokale Vollsicherung ohne bewiesenen Zwilling
  const aktifHedef = Object.entries(h).filter(([, c]) => c).map(([a]) => a);
  if (aktifHedef.length) {
    const { rows: q } = await query(`SELECT y.yol, extract(epoch from now()-y.ctime)/3600 AS saat FROM yedek_dosyalari y
       WHERE y.hedef='yerel' AND y.tur IN ('full','base','freeze') AND y.silindi_at IS NULL AND NOT y.test_verisi
         AND NOT EXISTS (SELECT 1 FROM yedek_dosyalari z WHERE z.yol=y.yol AND z.hedef = ANY($1) AND z.dogrulandi_at IS NOT NULL AND z.sha256=y.sha256 AND z.silindi_at IS NULL)
       ORDER BY y.ctime LIMIT 1`, [aktifHedef]);
    const lim = Number(s?.kuyruk_alarm_saat) || 48;
    await kural('kuyruk', q[0] && q[0].saat > lim, 'kritik', q[0] ? `${q[0].yol} ${Math.round(q[0].saat)} saattir harici hedefte doğrulanmadı (> ${lim} sa)` : '');
  }
  // 5–8) Platte/PITR aus der Messung von pitr-izleme.sh
  const p = metaOku(k, 'pitr-izleme');
  if (p) {
    await kural('disk', p.frei_mb < p.stufen?.warn_mb, p.frei_mb < p.stufen?.notausgang_mb ? 'kritik' : 'uyari', `Yerel disk: ${p.frei_mb} MB boş (eşik ${p.stufen?.warn_mb} MB)`);
    await kural('arsiv_hata', p.archive_mode === 'on' && p.archive_hata === true, 'kritik', `archive_command başarısız (failed_count ${p.failed})`);
    await kural('slot_lost', p.slot === 'lost', 'kritik', 'Replikasyon slotu kayıp (max_slot_wal_keep_size): akışta boşluk, yeni temel yedek gerekli');
    await kural('acil_cikis', p.acil_cikis === 'aktif', 'kritik', 'PITR acil çıkış aktif: archive_command=/bin/true, zincir kesik');
    await kural('wal_eski', p.archive_mode === 'on' && p.alter_min > 120, 'uyari', `Son WAL arşivi ${p.alter_min} dk önce`);
  }
  // 9) Monatstest
  const { rows: t } = await query(`SELECT durum, bitis FROM yedek_geri_yukleme WHERE tur='aylik_test' AND NOT test_verisi ORDER BY baslangic DESC LIMIT 1`);
  if (!t[0]) await kural('aylik_test', true, 'bilgi', 'Aylık geri yükleme testi henüz ölçülmedi');
  else {
    const gun = (Date.now() - new Date(t[0].bitis || 0).getTime()) / 864e5;
    await kural('aylik_test', t[0].durum === 'hata' || gun > 35, 'kritik', t[0].durum === 'hata' ? 'Son aylık geri yükleme testi başarısız' : `Son aylık test ${Math.round(gun)} gün önce (> 35)`);
  }
  metaYaz(k, 'alarm-kontrol', { acik: sonuc });
  return { acik: sonuc };
}

// ── Wiederherstellungs-Aufträge ─────────────────────────────────────────────
async function geriAdim(id, ad, durum, mesaj = '') {
  await query(`UPDATE yedek_geri_yukleme SET durum=CASE WHEN durum='bekliyor' THEN 'calisiyor' ELSE durum END,
      adimlar = adimlar || jsonb_build_array(jsonb_build_object('ad',$2::text,'durum',$3::text,'mesaj',$4::text,'zaman',now()))
    WHERE id=$1`, [id, ad, durum, String(mesaj).slice(0, 500)]);
}

/** Smoke über eine zweite API mit DATABASE_URL auf sattigitti_geri (nie die Live-DB). */
async function smoke(port) {
  const { spawn } = require('child_process');
  const { Pool } = require(path.join(API, 'node_modules', 'pg'));
  const canli = process.env.DATABASE_URL;
  const u = new URL(canli); u.pathname = '/sattigitti_geri';
  if (u.pathname === new URL(canli).pathname) throw new Error('Smoke-DB = Live-DB');
  // Isolieren: in der Wegwerf-DB Meili/R2/Resend auf tot stellen, Nachholen der Cron-Jobs unterdrücken.
  const gp = new Pool({ connectionString: u.toString(), max: 1 });
  try {
    await gp.query(`UPDATE entegrasyon_ayarlari SET config = COALESCE(config,'{}'::jsonb) || '{"host":"http://127.0.0.1:9"}'::jsonb WHERE provider='meilisearch'`);
    await gp.query(`UPDATE entegrasyon_ayarlari SET mod='disabled', aktif=false WHERE provider IN ('r2','r2_yedek','resend','smtp','nas_yedek')`);
    await gp.query(`UPDATE cron_kayit SET son_calisma=now()`).catch(() => {});
  } finally { await gp.end(); }
  const env = { ...process.env, DATABASE_URL: u.toString(), API_PORT: String(port), MEILI_HOST: 'http://127.0.0.1:9' };
  delete env.YEDEK_R2_TEST; delete env.YEDEK_NAS_TEST;
  const kind = spawn(process.execPath, [path.join(API, 'src', 'index.js')], { cwd: API, env, detached: true, stdio: 'ignore' });
  const taban = `http://127.0.0.1:${port}/api`;
  const erg = {};
  try {
    let hazir = false;
    for (let i = 0; i < 60 && !hazir; i++) { await new Promise((r) => setTimeout(r, 500)); try { hazir = (await fetch(taban + '/health')).ok; } catch { /* startet */ } }
    if (!hazir) throw new Error('İkinci API açılmadı (port ' + port + ')');
    for (const yol of ['/health', '/ilanlar', '/kategoriler']) {
      const r = await fetch(taban + yol, { signal: AbortSignal.timeout(10000) });
      erg[yol] = r.status;
    }
  } finally { try { process.kill(-kind.pid, 'SIGTERM'); } catch { /* weg */ } }
  return { port, durum: erg, ok: Object.values(erg).every((s) => s === 200) };
}

// ── Kommandozeile ───────────────────────────────────────────────────────────
const KOMUTLAR = {
  async 'aktif-mi'() { const a = await aktifMi(); console.log(a ? 'aktif' : ZORLA ? 'zorla' : 'pasif'); return a || ZORLA ? 0 : 3; },
  async ayar([anahtar]) { console.log(JSON.stringify(await ayar(anahtar))); },
  async kok() { console.log(await kok()); },
  /** Pfade/Verfahren der Verschlüsselung als Shell-Zuweisungen (keine Schlüssel). */
  async 'sifreleme-env'() {
    const s = await ayar('sifreleme', {});
    const v = { YONTEM: process.env.YEDEK_YONTEM || s.yontem || 'openssl', ANAHTAR_DOSYA: process.env.YEDEK_ANAHTAR_DOSYA || s.anahtar_dosya || '',
      ALICILAR_DOSYA: s.alicilar_dosya || '', KIMLIK_DOSYA: process.env.YEDEK_KIMLIK_DOSYA || s.kimlik_dosya || '' };
    for (const [a, w] of Object.entries(v)) console.log(`${a}='${String(w).replace(/'/g, '')}'`);
  },
  async 'hedefler-env'() { const h = await hedefler(); console.log(`NAS_AKTIF=${h.nas ? 1 : 0}\nR2_AKTIF=${h.r2 ? 1 : 0}`); },
  async 'kayit-ac'([tur, dosya]) {
    const { rows } = await query(`INSERT INTO yedek_gecmisi(tur,dosya,test_verisi) VALUES($1,$2,$3) RETURNING id`, [tur, dosya || null, TEST]);
    console.log(rows[0].id);
  },
  async 'kayit-kapat'([id, durum, json]) {
    const d = json ? JSON.parse(json) : {};
    await query(`UPDATE yedek_gecmisi SET durum=$2, bitis=now(), dosya=COALESCE($3,dosya), yerel_yol=COALESCE($4,yerel_yol), boyut=COALESCE($5,boyut),
        sha256=COALESCE($6,sha256), hata=$7, detay=COALESCE($8::jsonb,detay), sifreli=COALESCE($9,sifreli) WHERE id=$1`,
    [id, durum, d.dosya || null, d.yerel_yol || null, d.boyut ?? null, d.sha256 || null, d.hata || null, d.detay ? JSON.stringify(d.detay) : null, d.sifreli ?? null]);
  },
  async 'hedef-gonder'([id, tur, rel, sha, secenek]) {
    const r = await hedefGonder(id === '0' ? null : Number(id), tur, rel, sha, { yerelsiz: secenek === 'yerelsiz' });
    console.log(JSON.stringify(r)); return r.ok ? 0 : 4;
  },
  async 'dosya-kaydet'([hedef, tur, rel, boyut, sha, gecmisId, dogrulandi]) {
    await dosyaKaydet({ hedef, tur, yol: rel, boyut: Number(boyut), sha256: sha, gecmisId: gecmisId && gecmisId !== '0' ? Number(gecmisId) : null, dogrulandi: dogrulandi === '1' });
  },
  async getir([rel, hedefDosya, tercih]) { console.log(JSON.stringify(await getir(rel, hedefDosya, { tercih: tercih || null }))); },
  async 'r2-listele'([onek]) { const h = await hedefler(); if (!h.r2) throw new Error('R2 kapalı'); console.log(JSON.stringify(await r2.listele(h.r2, onek || ''))); },
  async 'nas-listele'([onek]) { const h = await hedefler(); if (!h.nas) throw new Error('NAS kapalı'); console.log(JSON.stringify(await nas.listele(h.nas, onek || ''))); },
  async 'nas-yoklama'() { const c = await nas.ayar(); if (!c) throw new Error('NAS yapılandırılmadı'); console.log(await nas.yoklama(c)); },
  async 'r2-yoklama'() { const c = await r2.ayar(); if (!c) throw new Error('R2 yapılandırılmadı'); console.log(await r2.baglantiTesti(c)); },
  async alarm([tip, seviye, ...m]) { await alarm(tip, seviye, m.join(' ')); },
  async 'alarm-coz'([tip]) { await alarmCoz(tip); },
  async 'alarm-kontrol'() { console.log(JSON.stringify(await alarmKontrol())); },
  async 'geri-ac'([tur, kaynak, hedefZaman, adminId]) {
    const { rows } = await query(`INSERT INTO yedek_geri_yukleme(tur,kaynak,hedef_db,hedef_zaman,durum,admin_id,test_verisi) VALUES($1,$2,'sattigitti_geri',$3,'calisiyor',$4,$5) RETURNING id`,
      [tur, kaynak || null, hedefZaman || null, adminId ? Number(adminId) : null, TEST]);
    console.log(rows[0].id);
  },
  async 'geri-adim'([id, ad, durum, ...m]) { await geriAdim(Number(id), ad, durum, m.join(' ')); },
  async 'geri-kapat'([id, durum, json]) {
    await query(`UPDATE yedek_geri_yukleme SET durum=$2, bitis=now(), ozet=COALESCE($3::jsonb, ozet) WHERE id=$1`, [id, durum, json || null]);
  },
  /** „Doğrula“ (Admin): alle Hauptbuchzeilen eines Laufs erneut zurücklesen. Nur lesend am Ziel. */
  async dogrula([id]) {
    const k = await kok(); const h = await hedefler(); const sonuc = {};
    for (const r of (await query('SELECT * FROM yedek_dosyalari WHERE gecmis_id=$1 AND silindi_at IS NULL', [id])).rows) {
      let u = null, hata = null;
      try {
        if (r.hedef === 'yerel') { const p = path.join(k, r.yol); u = fs.existsSync(p) ? { sha256: await r2.dosyaSha(p) } : null; }
        else if (!h[r.hedef]) throw new Error('hedef kapalı');
        else u = r.hedef === 'r2' ? await r2.uzakSha(h.r2, r.yol, Number(r.boyut)) : await nas.uzakSha(h.nas, r.yol, Number(r.boyut));
      } catch (e) { hata = e.message; }
      const ok = !!u && u.sha256 === r.sha256;
      if (!hata) await query('UPDATE yedek_dosyalari SET dogrulandi_at=CASE WHEN $2 THEN now() ELSE NULL END WHERE id=$1', [r.id, ok]);
      await hedefDurum(Number(id), r.hedef, hata ? { durum: 'bekliyor', yol: r.yol, hata } : ok
        ? { durum: 'dogrulandi', yol: r.yol, sha256_uzak: u.sha256, dogrulandi_at: new Date().toISOString(), dayanak: 'yeniden geri okundu (Doğrula)' }
        : { durum: 'hata', yol: r.yol, sha256_uzak: u ? u.sha256 : null, hata: u ? 'sha256 eşleşmedi' : 'dosya hedefte yok' });
      sonuc[r.hedef] = hata ? 'olculemedi: ' + hata : ok ? 'dogrulandi' : 'hata';
    }
    console.log(JSON.stringify(sonuc));
    const kotu = Object.entries(sonuc).filter(([, x]) => x === 'hata').map(([k]) => k);
    if (kotu.length) { await alarm('dogrula_hata', 'kritik', `Yedek #${id}: ${kotu.join(', ')} kopyası sha256 ile eşleşmiyor veya yok (Doğrula)`); return 4; }
    return 0;
  },
  async smoke([port]) { const r = await smoke(Number(port) || 3911); console.log(JSON.stringify(r)); return r.ok ? 0 : 5; },
  async 'meta-yaz'([ad, json]) { metaYaz(await kok(), ad, JSON.parse(json || '{}')); },
};

if (require.main === module) {
  const [komut, ...arg] = process.argv.slice(2);
  const f = KOMUTLAR[komut];
  if (!f) { console.error('Komutlar: ' + Object.keys(KOMUTLAR).join(', ')); process.exit(2); }
  f(arg).then((rc) => rc || 0, (e) => { console.error('[yedek-cli] ' + komut + ': ' + e.message); return 1; })
    .then(async (rc) => { await pool.end().catch(() => {}); await entegrasyon.kapat().catch(() => {}); process.exit(rc); });
}

module.exports = { ayar, kok, aktifMi, hedefler, dosyaKaydet, hedefGonder, getir, alarm, alarmCoz, alarmKontrol, geriAdim, smoke, metaOku, metaYaz };
