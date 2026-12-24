// ════════════════════════════════════════════════════════════════════════════
//  Händler-Import: Abarbeitung im Hintergrund, eine Zeile nach der anderen.
//  Jede neue Anzeige läuft durch denselben Handler wie „İlan ver“ (routes/ilanlar.js ilanOlustur) – Verbote,
//  Bildprüfung, Doppelt-Sperre und Grenzen gelten also unverändert. Stunden-/Tagesgrenze erreicht → warten und
//  selbst weitermachen (tekrar_at). Läuft im eigenen Dienst src/aktarimMotoru.js (nur die Testinstanz arbeitet in der API). Gleiche Artikelnummer (sku) → Preis und Bestand der vorhandenen Anzeige ändern.
// ════════════════════════════════════════════════════════════════════════════
const fs = require('fs'); const path = require('path'); const crypto = require('crypto');
const { query, auditLog } = require('../../db/pool');
const { artikel } = require('./esle'); const { bildHolen, bildTyp, MAX: BILD_MAX } = require('./indir');
const schonung = require('./schonung');
const TEST = process.env.KAPBENI_TEST_INSTANZ === '1';
const DIZIN = process.env.AKTARIM_DIR || '/var/lib/kapbeni/aktarim';   // bewusst außerhalb von /uploads (nicht öffentlich)
const fehler = (kod, hata) => Object.assign(new Error(hata || kod), { kod });
// Wartegründe aus dem Handler → Pause in Minuten; ILAN_AKTIF_SINIRI und Pause durch Kap Beni halten den Import an
const WARTEN = { ILAN_SAAT_SINIRI: 10, ILAN_GUN_SINIRI: 60, YENI_HESAP: 10, TEKRAR_SINIRI: 60 };

const dizin = (id) => path.join(DIZIN, String(Number(id)));
const gorselDizin = (uid) => path.join(DIZIN, 'g' + Number(uid));
const dateiName = (n) => crypto.createHash('sha1').update(String(n).split(/[\\/]/).pop().toLowerCase()).digest('hex');

// Große Originale bleiben nicht liegen (Burak 24.12.2026): Angenommene Fotos heißen zuerst „<name>.ham“. Der Dienst verkleinert sie
// gleich auf die Größe, die die Webseite höchstens zeigt (lg_px, Admin › Medya Motoru), und löscht das Original.
const HAM = '.ham';
async function verkleinern(b) {
  const { lg_px } = await require('../medyaAyar').bildAyar();
  return require('sharp')(b).rotate().resize(lg_px, lg_px, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 90 }).toBuffer();
}
async function hamKlein(p) {
  const ziel = p.slice(0, -HAM.length), tmp = `${ziel}.${process.pid}.tmp`;
  try { await fs.promises.writeFile(tmp, await verkleinern(await fs.promises.readFile(p))); await fs.promises.rename(tmp, ziel); }
  catch (e) { await fs.promises.rm(tmp, { force: true }).catch(() => {}); if (e.code === 'ENOENT') return; console.warn('[aktarim] foto unlesbar:', e.message); }   // unlesbar: die Zeile meldet „GORSEL_YOK“
  await fs.promises.rm(p, { force: true }).catch(() => {});
}
/** Bis zu max wartende Originale verkleinern → Anzahl */
async function originaleKlein(max = 10) {
  let n = 0;
  for (const d of await fs.promises.readdir(DIZIN).catch(() => [])) {
    if (!/^g?\d+$/.test(d)) continue;
    for (const f of await fs.promises.readdir(path.join(DIZIN, d)).catch(() => [])) {
      if (!f.endsWith(HAM)) continue; if (n >= max || stopp) return n;
      const c0 = process.cpuUsage(); await hamKlein(path.join(DIZIN, d, f)); n++; if (!TEST) await schonung.schlaf(schonung.pauseNach(cpuMs(c0), 50));
    }
  }
  return n;
}
/** Verbrauchte Rechenzeit in ms; Warten auf KI oder fremde Server belastet uns nicht und zählt daher nicht */
const cpuMs = (c0) => { const c = process.cpuUsage(c0); return (c.user + c.system) / 1000; };

async function bild(ref, akt) {
  if (/^https?:\/\//i.test(ref)) return bildHolen(ref);
  let m = /^kb-gorsel:([0-9a-f-]{36})$/i.exec(ref);
  const lies = async (p) => { await hamKlein(p + HAM); try { return await fs.promises.readFile(p); } catch { throw fehler('GORSEL_YOK'); } };
  if (m) return lies(path.join(gorselDizin(akt.user_id), m[1].toLowerCase()));
  m = /^data:image\/(?:jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(ref);
  if (m) { const b = Buffer.from(m[1], 'base64'); if (b.length > BILD_MAX) throw fehler('GORSEL_BUYUK'); if (!bildTyp(b)) throw fehler('GORSEL_TUR'); return b; }
  if (/\.(jpe?g|png|webp)$/i.test(ref)) { const b = await lies(path.join(dizin(akt.id), dateiName(ref))); if (!bildTyp(b)) throw fehler('GORSEL_TUR'); return b; }
  throw fehler('GORSEL_ADRES');
}

/** Kategorie bestimmen: Wahl des Händlers → vorhandener Name → KI (legt Fehlendes an, lib/yzKategori) */
async function kategori(a, akt) {
  const map = akt.ayar.kategori_map || {}; const pfad = a.kategori.join(' > ');
  if (pfad && map[pfad]) return Number(map[pfad]);
  if (!pfad && map['']) return Number(map['']);
  const yz = require('../yzKategori'); let id = null, sebep = null;
  if (/^\d{1,9}$/.test(String(a.kategori_id || ''))) return Number(a.kategori_id);
  if (pfad) { const v = await yz.vorhandeneSuche([a.kategori[a.kategori.length - 1]], { esik: 0.9 }); if (v) id = v.kat.id; }
  if (!id) {
    try {
      const r = await yz.tani({ metin: { baslik: a.baslik, aciklama: a.aciklama, marka: a.marka, model: a.model, metin: pfad ? `Satıcının kategorisi: ${pfad}` : '' }, userId: akt.user_id, kaynak: 'aktarim' });
      if (r.yasakli) throw fehler('YASAKLI', r.yasakli_grup);
      id = r.kategori?.id || null; sebep = r.kategori_sebep;
      if (!id && r.oneriler?.[0]?.guven >= 0.5) id = r.oneriler[0].id;
    } catch (e) { if (e.kod === 'YASAKLI') throw e; console.warn('[aktarim] kategori:', e.kod || '', e.message); }
  }
  if (!id) throw fehler('KATEGORI', sebep || pfad);
  if (pfad) { akt.ayar.kategori_map = { ...map, [pfad]: id };
    await query(`UPDATE ice_aktarim SET ayar=jsonb_set(ayar,'{kategori_map}',COALESCE(ayar->'kategori_map','{}'::jsonb)||jsonb_build_object($2::text,$3::int)) WHERE id=$1`, [akt.id, pfad, id]); }
  return id;
}

/** Handler von „İlan ver“ ohne HTTP aufrufen */
function anlegen(user, body, puffer, sinirTest = false) {
  return new Promise((ok, nein) => {
    const req = { user, body, toplu: true, headers: TEST && sinirTest ? { 'x-kapbeni-sinir-test': '1' } : {}, get(k) { return this.headers[String(k).toLowerCase()]; }, header: () => undefined, method: 'POST', originalUrl: '/api/ilanlar', ip: null, socket: {}, connection: {}, query: {}, params: {},
      files: { fotograflar: puffer.map((b, i) => ({ fieldname: 'fotograflar', originalname: `${i}.jpg`, mimetype: bildTyp(b), size: b.length, buffer: b })) } };
    const res = { statusCode: 200, headersSent: false, status(s) { this.statusCode = s; return this; }, set() { return this; }, setHeader() {}, on() {}, once() {}, json(j) { this.headersSent = true; ok({ status: this.statusCode, j: j || {} }); return this; } };
    Promise.resolve(require('../../routes/ilanlar').ilanOlustur(req, res)).then(() => { if (!res.headersSent) nein(new Error('cevap yok')); }, nein);
  });
}

function pruefe(a, ay) {
  if (a.baslik.length < 3) throw fehler('BASLIK');
  if (!(a.fiyat > 0) || a.fiyat > 99999999) throw fehler('FIYAT');
  const p = String(a.para || a.paraFiyat || '').toUpperCase();
  if (p && !['TL', 'TRY', '₺', 'TRL'].includes(p)) throw fehler('PARA', p);
  a.durum = a.durum || ay.durum; if (!a.durum) throw fehler('DURUM', a.durumUnbekannt);
  a.sehir = a.sehir || ay.sehir || ''; if (!a.sehir) throw fehler('SEHIR');
  if (a.sehir === ay.sehir) a.ilce = a.ilce || ay.ilce || '';
}

async function zeile(akt, s) {
  const a = akt.kaynak === 'api' ? s.ham : artikel(s.ham, akt.eslestirme); const ay = akt.ayar;
  const fertig = (durum, ek = {}) => query('UPDATE ice_aktarim_satir SET durum=$2, kod=$3, hata=$4, uyari=$5, ilan_id=COALESCE($6,ilan_id), updated_at=now() WHERE id=$1',
    [s.id, durum, ek.kod || null, ek.hata ? String(ek.hata).slice(0, 500) : null, ek.uyari || null, ek.ilanId || null]);
  const { rows: [user] } = await query(`SELECT * FROM users WHERE id=$1 AND durum='aktif' AND hesap_tipi='kurumsal'`, [akt.user_id]);
  if (!user) { await query(`UPDATE ice_aktarim SET durum='duraklatildi', mesaj='HESAP' WHERE id=$1`, [akt.id]); return fertig('bekliyor'); }
  try {
    if (a.sku) {
      const { rows: [v] } = await query(`SELECT i.id, i.uuid, i.ilan_durum, i.fiyat, i.stok_adet FROM firma_urun_eslesme e JOIN ilanlar i ON i.id=e.ilan_id AND i.user_id=e.user_id WHERE e.user_id=$1 AND e.sku=$2`, [user.id, a.sku]);
      if (v) {
        if (v.ilan_durum === 'satildi') return await fertig('atlandi', { kod: 'SATILDI', ilanId: v.id });
        const adet = a.adet == null ? v.stok_adet : a.adet; const { stokKurumsal } = await require('../siteAyar').ilanSinirAyar(query);
        if (a.fiyat != null && !(a.fiyat > 0)) throw fehler('FIYAT');
        const p = String(a.para || a.paraFiyat || '').toUpperCase(); if (a.fiyat != null && p && !['TL', 'TRY', '₺', 'TRL'].includes(p)) throw fehler('PARA', p);
        await query(`UPDATE ilanlar SET fiyat=COALESCE($3,fiyat), stok_adet=CASE WHEN $4>0 THEN $4 ELSE stok_adet END,
            ilan_durum=CASE WHEN $4=0 AND ilan_durum='aktif' THEN 'pasif' ELSE ilan_durum END, paket_durak_at=CASE WHEN $4=0 THEN NULL ELSE paket_durak_at END, updated_at=now() WHERE id=$1 AND user_id=$2`, [v.id, user.id, a.fiyat, Math.min(adet, stokKurumsal)]);
        await require('../meiliSync').syncListing(String(v.uuid)).catch(() => {});
        return await fertig('guncellendi', { ilanId: v.id, uyari: adet === 0 ? 'STOK_YOK' : v.ilan_durum === 'pasif' ? 'PASIF' : null });
      }
    }
    if (a.adet === 0) return await fertig('atlandi', { kod: 'STOK_YOK' });
    pruefe(a, ay);
    const kat = await kategori(a, akt);
    if (!a.gorseller.length) throw fehler('GORSEL');
    const puffer = []; let bildFehler = null;
    for (const g of a.gorseller.slice(0, 8)) { try { puffer.push(await bild(g, akt)); } catch (e) { bildFehler = bildFehler || e.kod || 'GORSEL_YOK'; } }
    if (!puffer.length) throw fehler(bildFehler || 'GORSEL');
    const oz = {}; if (a.marka || a.model) for (const t of await require('../ozellik').tanimlarGetir(kat).catch(() => [])) if ((t.alan_adi === 'marka' || t.alan_adi === 'model') && a[t.alan_adi]) oz[t.id] = a[t.alan_adi];
    const { stokKurumsal } = await require('../siteAyar').ilanSinirAyar(query);
    const r = await anlegen(user, { baslik: a.baslik, aciklama: a.aciklama || a.baslik, fiyat: a.fiyat, durum: a.durum, kategori_id: kat, sehir: a.sehir, ilce: a.ilce, kargo_var: ay.kargo_var === false ? '0' : '1',
      elden_teslim: ay.elden_teslim ? '1' : '0', pazarlik: ay.pazarlik ? '1' : '0', stok_adet: Math.min(a.adet || 1, stokKurumsal), ozellikler: Object.keys(oz).length ? JSON.stringify(oz) : undefined }, puffer, ay.sinir_test === true);
    if (r.status === 201) {
      const id = r.j.ilan.id;
      if (a.sku) await query(`INSERT INTO firma_urun_eslesme(user_id, sku, ilan_id) VALUES($1,$2,$3) ON CONFLICT (user_id, sku) DO UPDATE SET ilan_id=$3, updated_at=now()`, [user.id, a.sku, id]);
      return await fertig('tamam', { ilanId: id, uyari: r.j.kimlik_bekliyor ? 'KIMLIK' : bildFehler ? 'GORSEL_EKSIK' : null });
    }
    const kod = r.j.kod || (r.status === 429 && r.j.limit ? 'YENI_HESAP' : null);
    if (WARTEN[kod]) { await query(`UPDATE ice_aktarim SET mesaj=$2, tekrar_at=now()+$3*interval '1 minute' WHERE id=$1`, [akt.id, kod, WARTEN[kod]]); return await fertig('bekliyor'); }
    if (kod === 'ILAN_AKTIF_SINIRI' || kod === 'ILAN_DURAKLATILDI') { await query(`UPDATE ice_aktarim SET durum='duraklatildi', mesaj=$2 WHERE id=$1`, [akt.id, kod]); return await fertig('bekliyor'); }
    if (kod === 'TEKRAR_ILAN') { const { rows: [i] } = await query('SELECT id FROM ilanlar WHERE uuid=$1 AND user_id=$2', [r.j.ilan?.uuid, user.id]); 
      if (a.sku && r.j.kesin && i) await query(`INSERT INTO firma_urun_eslesme(user_id, sku, ilan_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING`, [user.id, a.sku, i.id]);   // nächster Import aktualisiert
      return await fertig('atlandi', { kod, ilanId: i?.id }); }
    return await fertig('hata', { kod: r.status >= 500 ? 'SUNUCU' : kod || 'RED', hata: r.status >= 500 ? null : r.j.hata });
  } catch (e) {
    if (!e.kod || typeof e.kod !== 'string') console.error('[aktarim] satir', s.id, e.message);
    return fertig('hata', { kod: typeof e.kod === 'string' ? e.kod : 'SUNUCU', hata: e.kod && e.message !== e.kod ? e.message : null });
  }
}

// Fotos, die als Text in der Datei standen (data:…), nicht dauerhaft in der Datenbank lassen
const OHNE_DATEN = `regexp_replace(ham::text, 'data:image/[^"]{100,}', 'data:', 'g')::jsonb`;
async function bitir(akt) {
  const { rows: [z] } = await query(`UPDATE ice_aktarim a SET durum='bitti', bitis_at=now(), mesaj=NULL, tekrar_at=NULL WHERE id=$1 AND durum='isleniyor'
      AND NOT EXISTS (SELECT 1 FROM ice_aktarim_satir s WHERE s.aktarim_id=a.id AND s.durum IN ('bekliyor','isleniyor'))
    RETURNING (SELECT count(*) FILTER (WHERE s.durum IN ('tamam','guncellendi'))::int FROM ice_aktarim_satir s WHERE s.aktarim_id=a.id) ok,
      (SELECT count(*) FILTER (WHERE s.durum IN ('hata','atlandi'))::int FROM ice_aktarim_satir s WHERE s.aktarim_id=a.id) nok,
      (SELECT count(*) FILTER (WHERE s.durum='hata')::int FROM ice_aktarim_satir s WHERE s.aktarim_id=a.id) hata`, [akt.id]);
  if (!z) return;
  await query(`UPDATE ice_aktarim_satir SET ham=${OHNE_DATEN} WHERE aktarim_id=$1 AND durum NOT IN ('hata') AND ham::text LIKE '%data:image/%'`, [akt.id]).catch((e) => console.warn('[aktarim] ham', e.message));
  if (!z.hata) await fs.promises.rm(dizin(akt.id), { recursive: true, force: true }).catch(() => {});   // alles eingestellt: Zwischenbilder weg, sonst 7 Tage für „tekrar“
  await auditLog('aktarim.bitti', 'api', { userId: akt.user_id, hedefTip: 'aktarim', hedefId: akt.id, detay: z }).catch(() => {});
  if (akt.kaynak === 'dosya') await require('../bildirim').gonder({ userId: akt.user_id, tip: 'ice_aktarim', kaynakTip: 'aktarim', kaynakId: akt.id, link: '/#/panel/magaza',
    baslik: 'Toplu yükleme bitti', icerik: `Yayınlanan veya güncellenen: ${z.ok}. Tamamlanamayan: ${z.nok}.` });
}

let laeuft = false, nochmal = false, aktiv = TEST, stopp = false, uhren = [];
const KANAL = 'kb_aktarim';
/** Server zu beschäftigt → Importe warten sichtbar („SUNUCU_YOGUN“). Nur hohe CPU-Last: nach 10 min trotzdem eine Zeile. */
async function abwarten() {
  const seit = Date.now();
  for (;;) {
    const g = stopp ? null : await schonung.grund(); if (!g || (g === 'LAST' && Date.now() - seit > 6e5)) return;
    await query(`UPDATE ice_aktarim SET mesaj='SUNUCU_YOGUN' WHERE durum='isleniyor' AND test_instanz=$1 AND mesaj IS NULL`, [TEST]);
    await schonung.schlaf(TEST ? 1000 : 10000);
  }
}
const BEREIT = `a.durum='isleniyor' AND a.test_instanz=$1 AND (a.tekrar_at IS NULL OR a.tekrar_at<=now())`;
async function tik() {
  if (!aktiv) { if (!stopp) query('SELECT pg_notify($1, $2)', [KANAL, '1']).catch(() => {}); return; }   // API: den Dienst wecken
  if (stopp) return;
  if (laeuft) { nochmal = true; return; }
  laeuft = true;
  try {
    while (!stopp) {
      nochmal = false;
      const { rows: [offen] } = await query(`SELECT 1 FROM ice_aktarim a WHERE ${BEREIT} AND EXISTS (SELECT 1 FROM ice_aktarim_satir s WHERE s.aktarim_id=a.id AND s.durum='bekliyor') LIMIT 1`, [TEST]);
      if (!offen) { await abwarten(); if (await originaleKlein()) continue; if (nochmal) continue; break; }
      await abwarten(); if (stopp) break;
      await originaleKlein(3);
      // reihum zwischen Händlern: der Import, dessen letzte Zeile am längsten her ist
      const { rows: [s] } = await query(`UPDATE ice_aktarim_satir SET durum='isleniyor', updated_at=now() WHERE id=(
          SELECT s.id FROM ice_aktarim a JOIN LATERAL (SELECT id FROM ice_aktarim_satir WHERE aktarim_id=a.id AND durum='bekliyor' ORDER BY sira LIMIT 1) s ON true
          WHERE ${BEREIT}
          ORDER BY (SELECT max(x.updated_at) FROM ice_aktarim_satir x WHERE x.aktarim_id=a.id AND x.durum<>'bekliyor') NULLS FIRST LIMIT 1) RETURNING *`, [TEST]);
      if (!s) { if (nochmal) continue; break; }
      const { rows: [akt] } = await query('SELECT * FROM ice_aktarim WHERE id=$1', [s.aktarim_id]);
      if (akt.mesaj) await query('UPDATE ice_aktarim SET mesaj=NULL, tekrar_at=NULL WHERE id=$1', [akt.id]);
      const c0 = process.cpuUsage(); await zeile(akt, s);
      await bitir(akt);
      if (!TEST) await schonung.schlaf(schonung.pauseNach(cpuMs(c0)));
    }
  } catch (e) { console.error('[aktarim] motor', e.message); }
  finally { laeuft = false; }
}
/** Alte Dateien (Bilder, 7 Tage) und Entwürfe (Rohzeilen, 30 Tage) entfernen */
async function aufraeumen() {
  await query(`UPDATE ice_aktarim_satir s SET ham=${OHNE_DATEN.replace('ham::', 's.ham::')} FROM ice_aktarim a WHERE a.id=s.aktarim_id AND a.durum IN ('bitti','iptal') AND a.created_at < now()-interval '7 days' AND s.ham::text LIKE '%data:image/%'`).catch(() => {});
  await query(`DELETE FROM ice_aktarim WHERE durum='taslak' AND created_at < now()-interval '7 days' AND test_instanz=$1`, [TEST]).catch(() => {});
  await query(`DELETE FROM ice_aktarim WHERE durum IN ('bitti','iptal') AND created_at < now()-interval '180 days'`).catch(() => {});
  for (const d of await fs.promises.readdir(DIZIN).catch(() => [])) { const p = path.join(DIZIN, d); const st = await fs.promises.stat(p).catch(() => null);
    if (st && Date.now() - st.mtimeMs > 7 * 864e5) await fs.promises.rm(p, { recursive: true, force: true }).catch(() => {}); }
}
function starten() {
  aktiv = true; stopp = false; halt(false);
  query(`UPDATE ice_aktarim_satir s SET durum='bekliyor' FROM ice_aktarim a WHERE a.id=s.aktarim_id AND s.durum='isleniyor' AND a.test_instanz=$1`, [TEST]).catch(() => {}).then(tik);
  uhren = [setInterval(tik, TEST ? 3000 : 15000)]; if (!TEST) uhren.push(setInterval(aufraeumen, 6 * 36e5));
  uhren.forEach((u) => u.unref());
}
/** Keine neue Zeile mehr beginnen (Datenbank weg oder Dienst wird beendet) */
function halt(st = true) { uhren.forEach(clearInterval); uhren = []; stopp = st; }
async function anhalten(max = 50000) { halt(); const bis = Date.now() + max; while (laeuft && Date.now() < bis) await schonung.schlaf(100); }
module.exports = { kategori, starten, tik, halt, anhalten, KANAL, dizin, gorselDizin, dateiName, TEST, HAM, originaleKlein };
