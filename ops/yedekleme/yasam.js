#!/usr/bin/env node
// ════════════════════════════════════════════════════════════════════════════
//  Lebenszyklus der Sicherungen (Y4) — Portierung von Cankartim lib/backup/lebenszyklus.ts.
//
//  Regeln:
//  - Datum eines Archivs aus dem NAMEN (Istanbul-Wandzeit), nie aus der mtime
//    (die mtime einer Fernkopie ist die Kopierzeit).
//  - Lokal bleibt immer die jüngste Sicherung. Ältere lokale Dateien werden nur
//    freigegeben, wenn ein Zwilling auf NAS oder R2 BEWIESEN ist (Hauptbuch:
//    gleicher Pfad, sha256 zurückgelesen, nicht gelöscht). Das macht der Lauf
//    automatisch („otomatik“).
//  - Fernkopien (NAS/R2) werden NIE automatisch gelöscht, nur über einen vom
//    Süper Admin freigegebenen Plan (Bestätigungswort SİL); beim Ausführen wird
//    jede Zeile erneut gegen das Hauptbuch geprüft.
//  - Selbstheilung: hängende Läufe → hata, .teil/.is-* nach 24 h gefegt,
//    unbewiesene Fernkopien nachgeprüft, fehlende lokale Dateien gemeldet.
//  Aufruf: yasam.js calistir | plan
// ════════════════════════════════════════════════════════════════════════════
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const TZ = 'Europe/Istanbul';
const STANDART = { yerel_gece: 2, yerel_taban: 1, gfs: { gunluk: 30, haftalik: 12, aylik: 12, yillik: 3 }, uploads_gun: 14,
  wal_yerel_gun: 7, wal_harici_gun: 30, freeze_son: 3, kuyruk_alarm_saat: 48 };

// ── reine Funktionen ────────────────────────────────────────────────────────
/** Date → Date, dessen UTC-Felder die Istanbul-Wandzeit sind (zeitzonenfest rechnen). */
function duvarSaati(d = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(d).map((x) => [x.type, x.value]));
  return new Date(Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second));
}
/** Datum aus dem Dateinamen (Wandzeit als UTC). Schreibweisen: …-2026-12-04-0530…, …-2026-12-04-05-30…, …-20261204-053000… */
function archivDatum(ad, yedek = null) {
  const m = ad.match(/(20\d{2})-(\d{2})-(\d{2})-(\d{2})-?(\d{2})(?!\d)/) || ad.match(/(20\d{2})(\d{2})(\d{2})-(\d{2})(\d{2})\d{2}/);
  if (!m) return yedek;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]));
  return Number.isNaN(d.getTime()) || d.getUTCMonth() !== +m[2] - 1 ? yedek : d;
}
const iki = (n) => String(n).padStart(2, '0');
const anahtar = {
  gun: (d) => `${d.getUTCFullYear()}-${iki(d.getUTCMonth() + 1)}-${iki(d.getUTCDate())}`,
  hafta: (d) => { const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())); const t = x.getUTCDay() || 7; x.setUTCDate(x.getUTCDate() + 4 - t);
    const j = new Date(Date.UTC(x.getUTCFullYear(), 0, 1)); return `${x.getUTCFullYear()}-W${iki(Math.ceil(((x - j) / 864e5 + 1) / 7))}`; },
  ay: (d) => `${d.getUTCFullYear()}-${iki(d.getUTCMonth() + 1)}`,
  yil: (d) => String(d.getUTCFullYear()),
};
/** GFS: je Tag/Woche/Monat/Jahr das JÜNGSTE Archiv des Zeitraums. archive: [{ ad, datum }] */
function gfsPlan(archive, gfs = STANDART.gfs) {
  const sirali = [...archive].sort((a, b) => b.datum - a.datum);
  const tut = new Map();
  const al = (tur, adet, etiket) => {
    const gorulen = new Set();
    for (const a of sirali) {
      const k = anahtar[tur](a.datum);
      if (gorulen.has(k)) continue;
      gorulen.add(k);
      if (gorulen.size > adet) break;
      if (!tut.has(a.ad)) tut.set(a.ad, `${etiket} ${k}`);
    }
  };
  al('gun', gfs.gunluk, 'günlük'); al('hafta', gfs.haftalik, 'haftalık'); al('ay', gfs.aylik, 'aylık'); al('yil', gfs.yillik, 'yıllık');
  return { tut, sil: sirali.filter((a) => !tut.has(a.ad)).map((a) => a.ad) };
}
/** WAL: lokaler Name → Pfad der verschlüsselten Fernkopie. */
const walUzakYol = (yerelYol, uzanti) => `pg-pitr/wal/${path.posix.basename(yerelYol)}.${uzanti}`;

/**
 * Aufräumplan (nur Liste). dosyalar: Hauptbuchzeilen (nicht gelöscht) { id, hedef, tur, yol, boyut, sha256, mtime, dogrulandi_at }.
 * Liefert kalemler [{ id, hedef, tur, yol, boyut, sha256, karar:'tut'|'sil', gerekce, otomatik }].
 */
function temizlikPlani(dosyalar, saklama = {}, jetztEcht = new Date(), { walUzanti = 'enc' } = {}) {
  const s = { ...STANDART, ...saklama, gfs: { ...STANDART.gfs, ...(saklama.gfs || {}) } };
  const jetzt = duvarSaati(jetztEcht);
  const gunOnce = (n) => new Date(jetzt.getTime() - n * 864e5);
  const tarih = (r) => archivDatum(path.posix.basename(r.yol), r.mtime ? duvarSaati(new Date(r.mtime)) : jetzt);
  const kalemler = new Map();
  const koy = (r, karar, gerekce, otomatik = false) => kalemler.set(r.id, { id: r.id, hedef: r.hedef, tur: r.tur, yol: r.yol, boyut: Number(r.boyut) || 0,
    sha256: r.sha256, karar, gerekce, otomatik });
  const grup = (hedef, tur) => dosyalar.filter((r) => r.hedef === hedef && r.tur === tur).map((r) => ({ r, ad: r.yol, datum: tarih(r) })).sort((a, b) => b.datum - a.datum);
  const yeniler = (liste, n, etiket) => { liste.slice(0, n).forEach((x) => koy(x.r, 'tut', etiket)); return liste.slice(n); };

  // 1) Fernziele — Löschung nur nach Freigabe
  for (const hedef of ['nas', 'r2']) {
    const full = grup(hedef, 'full');
    const g = gfsPlan(full, s.gfs);
    for (const x of full) g.tut.has(x.ad) ? koy(x.r, 'tut', 'GFS ' + g.tut.get(x.ad)) : koy(x.r, 'sil', `GFS ${s.gfs.gunluk}/${s.gfs.haftalik}/${s.gfs.aylik}/${s.gfs.yillik} dışında`);
    const fr = grup(hedef, 'freeze'); const aylar = new Set();
    fr.forEach((x, i) => { const ay = anahtar.ay(x.datum);
      if (i < s.freeze_son) koy(x.r, 'tut', `son ${s.freeze_son} dondurma`);
      else if (!aylar.has(ay)) koy(x.r, 'tut', `aylık ${ay}`);
      else koy(x.r, 'sil', `dondurma: son ${s.freeze_son} + her ayın en yenisi dışında`);
      aylar.add(ay); });
    for (const x of yeniler(grup(hedef, 'uploads'), 1, 'en yeni uploads')) x.datum < gunOnce(s.uploads_gun) ? koy(x.r, 'sil', `uploads ${s.uploads_gun} günden eski`) : koy(x.r, 'tut', `uploads ${s.uploads_gun} gün içinde`);
    const bazlar = grup(hedef, 'base');
    for (const x of yeniler(bazlar, 1, 'en yeni temel yedek')) x.datum < gunOnce(s.wal_harici_gun) ? koy(x.r, 'sil', `temel yedek ${s.wal_harici_gun} günden eski`) : koy(x.r, 'tut', `temel yedek ${s.wal_harici_gun} gün içinde`);
    const tutulanBaz = bazlar.filter((x) => kalemler.get(x.r.id)?.karar === 'tut').map((x) => x.datum);
    const enEskiBaz = tutulanBaz.length ? new Date(Math.min(...tutulanBaz)) : null;
    for (const x of grup(hedef, 'wal')) {
      const d = x.r.mtime ? duvarSaati(new Date(x.r.mtime)) : jetzt;
      if (enEskiBaz && d < enEskiBaz && d < gunOnce(s.wal_harici_gun)) koy(x.r, 'sil', `WAL ${s.wal_harici_gun} günden ve en eski tutulan temel yedekten eski`);
      else koy(x.r, 'tut', enEskiBaz ? 'zincir için gerekli' : 'temel yedek yok: zincir korunur');
    }
  }
  // 2) Lokal — Freigabe nur mit bewiesenem Zwilling, der im Plan bleibt
  const ikizVar = (r) => {
    const yol = r.tur === 'wal' ? walUzakYol(r.yol, walUzanti) : r.yol;
    return dosyalar.find((z) => z.hedef !== 'yerel' && z.yol === yol && z.dogrulandi_at && (r.tur === 'wal' || z.sha256 === r.sha256)
      && kalemler.get(z.id)?.karar !== 'sil');
  };
  const yerel = (tur, n, etiket, ek = () => true) => {
    for (const x of yeniler(grup('yerel', tur), n, etiket)) {
      if (!ek(x)) { koy(x.r, 'tut', 'yerel saklama süresi içinde'); continue; }
      const ikiz = ikizVar(x.r);
      ikiz ? koy(x.r, 'sil', `yerel serbest: ${ikiz.hedef.toUpperCase()} ikizi doğrulandı (sha256)`, true) : koy(x.r, 'tut', 'kuyruk: harici ikiz kanıtlanmadı');
    }
  };
  yerel('full', s.yerel_gece, 'yerelde tutulan en yeni gece yedeği');
  yerel('uploads', 2, 'yerelde en yeni 2 uploads');
  yerel('base', s.yerel_taban, 'yerelde en yeni temel yedek');
  yerel('freeze', 1, 'yerelde en yeni dondurma');
  yerel('wal', 0, '', (x) => (x.r.mtime ? duvarSaati(new Date(x.r.mtime)) : jetzt) < gunOnce(s.wal_yerel_gun));
  const liste = [...kalemler.values()];
  const silinecek = liste.filter((k) => k.karar === 'sil');
  return { olusturma: jetztEcht.toISOString(), saklama: s, kalemler: liste,
    ozet: { toplam: liste.length, sil: silinecek.length, otomatik: silinecek.filter((k) => k.otomatik).length,
      onay_gerekli: silinecek.filter((k) => !k.otomatik).length, bayt: silinecek.reduce((a, k) => a + k.boyut, 0) } };
}
/** Plankennung aus den zu löschenden Zeilen (gleiches Ergebnis = gleiche Kennung). */
function planKimlik(kalemler) {
  const s = kalemler.filter((k) => k.karar === 'sil').map((k) => `${k.id}:${k.sha256}`).sort().join('|');
  return parseInt(crypto.createHash('sha256').update(s).digest('hex').slice(0, 12), 16);
}

// ── Ausführen (DB + Dateisystem) ────────────────────────────────────────────
/**
 * Löscht die sil-Zeilen. Fernzeilen nur mit planId (freigegebener Plan); lokale nur mit Zwillingsbeweis,
 * der unmittelbar vor dem Löschen erneut aus der DB gelesen wird. Nie außerhalb von kok.
 */
async function uygula({ q, kok, kalemler, planId = null, hedefler = {}, r2, nas, walUzanti = 'enc' }) {
  const sonuc = { silindi: [], atlandi: [] };
  for (const k of kalemler.filter((x) => x.karar === 'sil')) {
    const atla = (neden) => sonuc.atlandi.push({ id: k.id, yol: k.yol, hedef: k.hedef, neden });
    const r = (await q('SELECT * FROM yedek_dosyalari WHERE id=$1', [k.id])).rows[0];
    if (!r || r.silindi_at) { atla('hauptbuch: yok veya zaten silinmiş'); continue; }
    if (r.sha256 !== k.sha256 || r.yol !== k.yol || r.hedef !== k.hedef) { atla('hauptbuch: plan ile uyuşmuyor'); continue; }
    try {
      if (r.hedef === 'yerel') {
        const ikizYol = r.tur === 'wal' ? walUzakYol(r.yol, walUzanti) : r.yol;
        const ikiz = (await q(`SELECT id, hedef FROM yedek_dosyalari WHERE hedef IN ('nas','r2') AND yol=$1 AND dogrulandi_at IS NOT NULL AND silindi_at IS NULL
            AND ($2 OR sha256=$3) LIMIT 1`, [ikizYol, r.tur === 'wal', r.sha256])).rows[0];
        if (!ikiz) { atla('ikiz kanıtı yok: silinmedi'); continue; }
        const p = path.resolve(kok, r.yol);
        if (!p.startsWith(path.resolve(kok) + path.sep)) { atla('yol çalışma klasörü dışında'); continue; }
        fs.rmSync(p, { force: true });
        await q(`UPDATE yedek_dosyalari SET silindi_at=now(), silme_gerekce=$2, plan_id=$3 WHERE id=$1`, [r.id, `${k.gerekce} (ikiz #${ikiz.id})`, planId]);
      } else {
        if (!planId) { atla('harici kopya: onaylı plan olmadan silinmez'); continue; }
        const cfg = hedefler[r.hedef];
        if (!cfg) { atla(r.hedef + ' kapalı'); continue; }
        if (r.hedef === 'r2') await r2.sil(cfg, r.yol); else await nas.sil(cfg, r.yol);
        await q(`UPDATE yedek_dosyalari SET silindi_at=now(), silme_gerekce=$2, plan_id=$3 WHERE id=$1`, [r.id, k.gerekce, planId]);
      }
      sonuc.silindi.push({ id: r.id, hedef: r.hedef, yol: r.yol });
    } catch (e) { atla('hata: ' + e.message); }
  }
  return sonuc;
}

/** Selbstheilung (stündlicher Teil). */
async function iyilestir({ q, kok, hedefler = {}, r2, nas, alarm }) {
  const s = { asili_gecmis: 0, asili_geri: 0, teil: 0, kayip: 0, dogrulandi: 0 };
  s.asili_gecmis = (await q(`UPDATE yedek_gecmisi SET durum='hata', bitis=now(), hata='zaman aşımı: 6 saatten uzun "çalışıyor" (yasam)'
     WHERE durum='calisiyor' AND baslangic < now() - interval '6 hours'`)).rowCount;
  s.asili_geri = (await q(`UPDATE yedek_geri_yukleme SET durum='hata', bitis=now() WHERE durum IN ('bekliyor','calisiyor') AND baslangic < now() - interval '12 hours'`)).rowCount;
  const gez = (d, derinlik = 0) => { let l = []; try { for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory() && e.name.startsWith('.is-')) l.push(p);
    else if (e.isDirectory() && derinlik < 5 && !['pg-wal-arsiv', 'pg-wal-stream'].includes(e.name)) l = l.concat(gez(p, derinlik + 1));
    else if (e.isFile() && e.name.endsWith('.teil')) l.push(p);
  } } catch { /* fehlt */ } return l; };
  for (const p of gez(kok)) {
    try { if (Date.now() - fs.statSync(p).mtimeMs > 864e5) { fs.rmSync(p, { recursive: true, force: true }); s.teil++; } } catch { /* weg */ }
  }
  for (const r of (await q(`SELECT id, yol FROM yedek_dosyalari WHERE hedef='yerel' AND silindi_at IS NULL AND tur <> 'wal'`)).rows) {
    if (!fs.existsSync(path.join(kok, r.yol))) {
      await q(`UPDATE yedek_dosyalari SET silindi_at=now(), silme_gerekce='dosya yerelde yok (yasam tespit etti, silme değil)' WHERE id=$1`, [r.id]);
      s.kayip++;
      if (alarm) await alarm('kayip_dosya', 'uyari', `Yerel yedek dosyası yok: ${r.yol}`);
    }
  }
  for (const r of (await q(`SELECT id, hedef, yol, sha256, boyut FROM yedek_dosyalari WHERE hedef IN ('nas','r2') AND dogrulandi_at IS NULL AND silindi_at IS NULL LIMIT 20`)).rows) {
    const cfg = hedefler[r.hedef]; if (!cfg) continue;
    try {
      const u = r.hedef === 'r2' ? await r2.uzakSha(cfg, r.yol, Number(r.boyut)) : await nas.uzakSha(cfg, r.yol, Number(r.boyut));
      if (u && u.sha256 === r.sha256) { await q('UPDATE yedek_dosyalari SET dogrulandi_at=now() WHERE id=$1', [r.id]); s.dogrulandi++; }
    } catch { /* nächster Lauf */ }
  }
  return s;
}

async function silinmemisler(q) {
  return (await q(`SELECT id, hedef, tur, yol, boyut, sha256, mtime, dogrulandi_at FROM yedek_dosyalari WHERE silindi_at IS NULL`)).rows;
}

async function calistir() {
  const cli = require('./yedek-cli');
  const { query } = require(path.join(__dirname, '..', '..', 'api', 'src', 'db', 'pool'));
  if (!(await cli.aktifMi()) && process.env.YEDEK_ZORLA !== '1') { console.log('pasif (yedek_ayarlari.aktif=false) — nichts getan'); return 0; }
  const kok = await cli.kok(); const hedefler = await cli.hedefler();
  const r2 = require(path.join(__dirname, '..', '..', 'api', 'src', 'lib', 'yedekDepo'));
  const nas = require(path.join(__dirname, '..', '..', 'api', 'src', 'lib', 'nasYedek'));
  const saklama = await cli.ayar('saklama', {});
  // Plattendruck (pitr-izleme.sh → pitr-saklama.sh --druck): kürzere lokale WAL-Frist, Zwillingsbeweis bleibt Pflicht
  if (Number(process.env.YEDEK_WAL_YEREL_GUN) > 0) saklama.wal_yerel_gun = Number(process.env.YEDEK_WAL_YEREL_GUN);
  const walUzanti = (await cli.ayar('sifreleme', {}))?.yontem === 'age' ? 'age' : 'enc';
  const iyi = await iyilestir({ q: query, kok, hedefler, r2, nas, alarm: cli.alarm });
  const plan = temizlikPlani(await silinmemisler(query), saklama, new Date(), { walUzanti });
  // automatisch nur lokale Freigaben
  const oto = await uygula({ q: query, kok, kalemler: plan.kalemler.filter((k) => k.otomatik), hedefler, r2, nas, walUzanti });
  // freigegebener Plan (Admin, SİL) → Fernlöschungen, jede Zeile erneut geprüft
  let onayli = null;
  const kayit = await cli.ayar('silme_plani', null);
  if (kayit && kayit.onay_at && !kayit.uygulandi_at) {
    onayli = await uygula({ q: query, kok, kalemler: kayit.kalemler || [], planId: kayit.plan_id, hedefler, r2, nas, walUzanti });
    await query(`UPDATE yedek_ayarlari SET deger = deger || jsonb_build_object('uygulandi_at', now()::text, 'sonuc', $1::jsonb), updated_at=now() WHERE anahtar='silme_plani'`, [JSON.stringify(onayli)]);
  }
  const durum = { iyilestirme: iyi, otomatik: oto, onayli_plan: onayli, ozet: plan.ozet };
  cli.metaYaz(kok, 'yasam', durum);
  console.log(JSON.stringify(durum));
  return 0;
}

if (require.main === module) {
  const komut = process.argv[2] || 'calistir';
  const { pool } = require(path.join(__dirname, '..', '..', 'api', 'src', 'db', 'pool'));
  const is = komut === 'plan'
    ? (async () => { const { query } = require(path.join(__dirname, '..', '..', 'api', 'src', 'db', 'pool')); const cli = require('./yedek-cli');
      console.log(JSON.stringify(temizlikPlani(await silinmemisler(query), await cli.ayar('saklama', {})), null, 1)); return 0; })()
    : calistir();
  is.then((rc) => rc, (e) => { console.error('[yasam] ' + e.message); return 1; })
    .then(async (rc) => { await pool.end().catch(() => {}); await require(path.join(__dirname, '..', '..', 'api', 'src', 'lib', 'entegrasyon')).kapat().catch(() => {}); process.exit(rc); });
}

module.exports = { duvarSaati, archivDatum, anahtar, gfsPlan, temizlikPlani, planKimlik, uygula, iyilestir, silinmemisler, walUzakYol, STANDART };
