const router = require('express').Router();
const multer = require('multer');
const sharp = require('sharp');
const path = require('path');
const fs = require('fs');
const { query, pool, auditLog } = require('../db/pool');
const { authMiddleware, tcGerekli } = require('../middleware/auth');
const dlLib = require('../lib/dolandiricilik');
const ai = require('../services/ai.service');
const jwt = require('jsonwebtoken');
const meiliSync = require('../lib/meiliSync');
// Stufe B: eine Definition von „öffentlich sichtbar“ fuer Liste, Suche und Index
const { oeffentlichSql, oeffentlichListe, oeffentlichDetay, listeSql, listeSichtbarSql, satildiSiraSql } = require('../lib/oeffentlich');
// Fix 20: Bereiche Araç/Emlak/Kiralama per Admin-Schalter ausgeblendet → keine neuen İlanlar dort
const bereich = require('../lib/bereich');
const BEREICH_RED = { hata: 'Bu kategoride şu anda ilan verilemiyor.', kod: 'bereich_kapali' };
// P4: oeffentlichListe/oeffentlichDetay = Feld-Whitelist fuer fremde Betrachter (keine ai_*, gizli_*, admin_kontrol_*, alici_id …)
const { superSql } = require('../lib/superIlan');   // Sitzung 21: Süper = boost_type='super' AND boost_bitis > now()
// Zustand (4 Stufen) und Kategorie-Merkmale/Marke — Auftragssammlung M
const ozellik = require('../lib/ozellik');
const videoLib = require('../lib/video');
const videoSuper = require('../lib/videoSuper');   // Fix-Paket 8a (K6): Video nur für Süper İlan
const bildLib = require('../lib/bild');
const olay = require('../lib/olay');
const ilanSinir = require('../lib/ilanSinir');   // Fix 35: Stückzahl, Doppelt-Sperre, Grenzen
const ticari = require('../lib/ticari');
// Einstellungen (Groessen/Qualitaet) und Job-Protokoll der Medien-Engine
const medyaAyar = require('../lib/medyaAyar');
const medyaIs = require('../lib/medyaIs');
const medyaDepo = require('../lib/medyaDepo');
require('dotenv').config({ path: '/etc/kapbeni.env' });

// Bilder und Video kommen im selben Formular, brauchen aber verschiedene
// Grenzen. multer kennt nur eine gemeinsame fileSize-Schranke, deshalb steht
// sie hier auf dem groesseren Wert (Video) und die engere Bildgrenze wird
// weiter unten je Datei geprueft.
const FOTO_MAX = 8;
const FOTO_BYTE = 10 * 1024 * 1024;   // 10 MB je Bild
const VIDEO_BYTE = 20 * 1024 * 1024;  // 20 MB, ein Video je Inserat
const VIDEO_TYPEN = { 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mp4' };
// Bilder brauchen dieselbe Schranke wie Video. Ohne sie kommt z.B. ein
// iPhone-HEIC durch (der accept-Dialog laesst sich per Dateien-App umgehen)
// und sharp bricht ab — das installierte libvips hat keinen HEVC-Decoder.
// Weil der INSERT vor der Bildschleife laeuft, stuende dann ein Inserat ohne
// jedes Foto in der DB, waehrend der Verkaeufer einen 500er sieht.
// YZ-Test Y3 (07.12.2026): HEIC/HEIF werden jetzt angenommen und vor sharp per ImageMagick
// nach JPEG umgewandelt (lib/bildFormat.js). Entscheidend ist der Inhalt (erste Bytes), nicht der Typ.
const bildFormat = require('../lib/bildFormat');
const FOTO_TYPEN = bildFormat.ERLAUBTE_TYPEN;

// Videos duerfen jetzt groesser ankommen als sie am Ende sein sollen — was
// darueber liegt, wird heruntergerechnet statt abgelehnt (lib/video.js).
// 90 MB: Cloudflare Free laesst hoechstens 100 MB je Anfrage durch (Umzug 03.12.2026),
// nginx begrenzt die ganze Anfrage auf 95M, das Formular prueft Fotos+Video <= 94 MB.
const VIDEO_ANNAHME_BYTE = 90 * 1024 * 1024;   // so viel nimmt der Server an
const VIDEO_ZIEL_BYTE = videoLib.ZIEL_BYTE;     // 20 MB — darueber wird umgerechnet
const TMP_DIR = `${process.env.UPLOAD_DIR}/tmp`;

// Stufe A (07, 02.12.2026): Kiralama hat einen festen Preis + Einheit, keine Wahl
// Sabit/Pazarlık und damit kein Teklif.
// Kiralama-Hauptkategorie und die alte Unterkategorie „Kiralık Araçlar“ unter Araba (keine Umleitung, Punkt 5)
const KIRALAMA_SLUGS = new Set(['kiralama', 'kiralik-araclar']);
async function kiralamaMi(kategoriId) {
  if (kategoriId == null || kategoriId === '' || isNaN(Number(kategoriId))) return false;
  // Fix 18: ganze Kette über kategoriler.yol (bis 4 Ebenen)
  const { rows } = await query(`SELECT z.slug FROM kategoriler k JOIN kategoriler z ON z.id = ANY(k.yol) WHERE k.id=$1`, [Number(kategoriId)]);
  return rows.some((r) => KIRALAMA_SLUGS.has(r.slug));
}
// Formularwert (Text aus multipart) -> boolean; fehlt er, gilt der Standard.
const jaNein = (v, standard) => (v === undefined || v === null || v === '' ? standard
  : ['1', 'true', 'evet', 'on'].includes(String(v).toLowerCase()));

// Bilder bleiben im Arbeitsspeicher (klein, sharp arbeitet ohnehin auf Puffern).
// Das VIDEO geht auf die Platte: bei memoryStorage laege eine 100-MB-Datei
// vollstaendig im RAM des einen API-Prozesses, und die Maschine hat knapp 3 GB.
// ffmpeg braucht ohnehin einen Dateipfad.
const speicherImRam = multer.memoryStorage();
const speicherAufPlatte = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, `${process.env.UPLOAD_DIR}/tmp`),
  filename: (_req, file, cb) =>
    cb(null, `roh_${Date.now()}_${Math.round(Math.random() * 1e6)}${path.extname(file.originalname || '') || '.bin'}`),
});
const storage = {
  _handleFile(req, file, cb) {
    const ziel = file.fieldname === 'video' ? speicherAufPlatte : speicherImRam;
    return ziel._handleFile(req, file, cb);
  },
  _removeFile(req, file, cb) {
    const ziel = file.fieldname === 'video' ? speicherAufPlatte : speicherImRam;
    return ziel._removeFile(req, file, cb);
  },
};
const upload = multer({ storage, limits: { fileSize: VIDEO_ANNAHME_BYTE, files: FOTO_MAX + 1 } });
const ilanFelder = upload.fields([
  { name: 'fotograflar', maxCount: FOTO_MAX },
  { name: 'video', maxCount: 1 },
]);
// multer bricht schon vor dem Handler ab, wenn eine Datei zu gross ist oder zu
// viele kommen. Ohne diesen Mantel landet der Fehler in der allgemeinen
// Fehlerbehandlung und der Verkaeufer sieht einen 500er ohne Grund.
const MULTER_TEXT = {
  LIMIT_FILE_SIZE: 'Dosya çok büyük. Fotoğraf en fazla 10MB, video en fazla 90MB olabilir.',
  LIMIT_FILE_COUNT: `En fazla ${FOTO_MAX} fotoğraf ve 1 video yükleyebilirsiniz.`,
  LIMIT_UNEXPECTED_FILE: `En fazla ${FOTO_MAX} fotoğraf ve 1 video yükleyebilirsiniz.`,
};
/** Nutzer-ID aus einem mitgeschickten Bearer-Token lesen, ohne die Route
 *  auth-pflichtig zu machen. Kein Token oder ein ungueltiges: null.
 *  Gebraucht fuer Routen, die oeffentlich sind, dem Eigentuemer aber mehr
 *  zeigen duerfen als allen anderen. */
function optionalerNutzer(req) {
  try {
    const t = (req.headers.authorization || '').split(' ')[1];
    if (!t) return null;
    const d = jwt.verify(t, process.env.JWT_SECRET);
    return d && d.kaynak === 'api' && d.id != null ? Number(d.id) : null;
  } catch { return null; }
}

/** Groesse und Format der hochgeladenen Dateien pruefen — VOR jedem Schreiben.
 *  Rueckgabe: Fehlertext (tuerkisch) oder null, wenn alles in Ordnung ist. */
async function medienPruefen(fotos, video, ergebnis = {}) {
  const zuGross = fotos.find(f => f.size > FOTO_BYTE);
  if (zuGross) return `Fotoğraf çok büyük: ${zuGross.originalname} (maks 10MB)`;
  const falsch = fotos.find(f => !FOTO_TYPEN.has(f.mimetype || '') || !bildFormat.formatErkennen(f.buffer));
  if (falsch) return `Fotoğraf biçimi desteklenmiyor: ${falsch.originalname}. JPEG, PNG, WebP, AVIF veya HEIC yükleyin.`;
  // HEIC → JPEG (sharp kann HEVC nicht lesen); Puffer und Typ werden ersetzt, bevor irgendetwas geschrieben wird
  for (const f of fotos) {
    if (bildFormat.formatErkennen(f.buffer) !== 'heic') continue;
    try {
      const l = await bildFormat.lesbarMachen(f.buffer);
      f.buffer = l.buffer; f.mimetype = l.mime; f.size = l.buffer.length;
    } catch (e) {
      console.error('[bild] heic nicht lesbar:', e.message);
      return `HEIC fotoğrafı işlenemedi: ${f.originalname}. Lütfen fotoğrafı JPEG olarak kaydedip tekrar deneyin.`;
    }
  }
  if (video && !VIDEO_TYPEN[video.mimetype])
    return 'Video biçimi desteklenmiyor. MP4, WebM veya MOV yükleyin.';
  if (video) {
    // Inhalt pruefen, nicht nur den mitgeschickten Typ — sonst wird eine
    // beliebige kleine Datei als Video abgelegt und das Inserat trotzdem
    // als erfolgreich gemeldet.
    try { ergebnis.probe = await videoLib.pruefen(video.path); }
    catch (e) {
      console.error('[video] ungueltige Datei:', e.message);
      return 'Video dosyası okunamadı. Lütfen geçerli bir video yükleyin.';
    }
    // Hoechstens 60 s (Auftragssammlung J; Admin kann kuerzer einstellen).
    // Kleine Toleranz, weil Container-Dauern oft 60,02 s o. ae. melden.
    const max = (await medyaAyar.ayarlar()).video_max_sn;
    if (ergebnis.probe.dauer > max + 0.5)
      return `Video en fazla ${max} saniye olabilir (yüklenen: ${Math.round(ergebnis.probe.dauer)} sn). Lütfen videoyu kısaltın.`;
  }
  return null;
}

// Video: seit v1.28 nicht mehr im API-Prozess umgerechnet, sondern als Job
// fuer kapbeni-media angelegt (lib/medyaIs.js, src/medyaMotoru.js).

/**
 * Bilddateien eines Inserats von der Platte raeumen.
 *
 * Zwei Schranken, beide notwendig:
 *
 * 1. Der Dateiname MUSS mit der uuid des Inserats beginnen. Die Route POST /
 *    uebernimmt das Feld `foto_url` unveraendert als Fotozeile — dort kann
 *    also jede Zeichenkette stehen, auch der Pfad einer Datei, die einem
 *    fremden Inserat gehoert. Ohne diese Pruefung liesse sich mit einem
 *    eigenen Wegwerf-Inserat die Bilddatei eines fremden Inserats loeschen.
 *
 * 2. Kein anderer Datensatz darf dieselbe URL noch fuehren.
 *
 * `path.basename` faltet zusaetzlich jeden Pfadanteil weg, ein Ausbruch aus
 * dem Upload-Verzeichnis ist damit ausgeschlossen.
 */
async function dateienEntfernen(urls, uuid) {
  const dir = `${process.env.UPLOAD_DIR}/ilanlar`;
  let weg = 0;
  // Zu jedem Bild gehoert seit v1.27 die kleine Variante (Namensregel
  // bildLib.kleinUrl) — sie geht mit, sonst blieben _sm-Waisen liegen. Die
  // Nutzungspruefung gilt fuer das Paar: fuehrt ein anderer Datensatz die
  // grosse URL noch, bleibt auch die kleine liegen.
  const alle = [];
  for (const u of urls) {
    if (!u || typeof u !== 'string') continue;
    if (uuid && !path.basename(u).startsWith(`${uuid}_`)) continue;   // fremde Datei
    // Fix 8b K8: auch das aufbewahrte Original einer freigestellten Fassung gilt als „in Benutzung“
    // Fix 17: ebenso eine vorgemerkte freigestellte Fassung (arka_plan_bekleyen_url)
    const { rows } = await query('SELECT 1 FROM ilan_fotograflar WHERE url=$1 OR orijinal_url=$1 OR arka_plan_bekleyen_url=$1 LIMIT 1', [u]);
    if (rows.length) continue;                                         // noch in Benutzung
    alle.push(u);
    const k = bildLib.kleinUrl(u); if (k && k !== u) alle.push(k);
  }
  for (const u of alle) {
    const name = path.basename(u);
    const ziel = path.join(dir, name);
    if (path.dirname(ziel) !== dir) continue;
    try { if (fs.existsSync(ziel)) { fs.unlinkSync(ziel); weg++; } } catch { /* schon weg */ }
  }
  await medyaDepo.sil(alle.map((u) => `ilanlar/${path.basename(u)}`), { yerel: false });   // v1.64: auch aus R2
  return weg;
}

const ilanUpload = (req, res, next) => ilanFelder(req, res, (err) => {
  if (!err) {
    // Die Rohdatei des Videos liegt im Zwischenverzeichnis. Bei Erfolg raeumt
    // videoUebernehmen() sie ab — aber bei jedem frueheren Abbruch (ungueltiges
    // Format, zu viele Fotos, Rechtefehler) laeuft die Funktion nie. Deshalb
    // haengt das Aufraeumen am Ende der Anfrage, egal wie sie ausgeht.
    const roh = ((req.files && req.files.video) || [])[0];
    if (roh && roh.path) {
      res.on('finish', () => {
        try { if (fs.existsSync(roh.path)) fs.unlinkSync(roh.path); } catch { /* schon weg */ }
      });
    }
    return next();
  }
  const text = MULTER_TEXT[err.code];
  if (text) return res.status(400).json({ hata: text });
  return res.status(400).json({ hata: 'Dosya yüklenemedi.' });
});

// Tüm aktif ilanlar (filtreli) + kategori sayfası
router.get('/', async (req, res) => {
  try {
    const { kategori, kategori_slug, alt_kategori, il, ilce, fiyat_min, fiyat_max, min_fiyat, max_fiyat,
      q, kelime, ilan_tarihi, satici_puani, plus_ilan, videolu, ucretsiz_kargo,
      elden_al, kuponlu, durum, siralama='varsayilan', sayfa=1, sehir } = req.query;
    // Seitengroesse hoechstens 48; weitere Seiten ueber `sayfa` (Stufe B: kein festes Gesamtlimit mehr)
    const limit = Math.max(1, Math.min(+(req.query.limit||24) || 24, 48));
    const offset = (Math.max(1,+sayfa)-1)*limit;
    const slug = kategori_slug || kategori;
    // Fix 29: verkaufte İlanlar mit Schild „Satıldı“ (solange sichtbar geschaltet), immer hinter den verfügbaren
    const where = [listeSichtbarSql('i') + listeSql('i')]; const params=[]; let p=1;
    // Fix 18: Kategorie samt aller Unterkategorien (bis Ebene 4) über den Pfad kategoriler.yol
    if (slug) { where.push(`k.yol @> ARRAY[(SELECT id FROM kategoriler WHERE slug=$${p})]`); params.push(slug); p++; }
    if (alt_kategori){ where.push(`k.yol @> ARRAY[(SELECT id FROM kategoriler WHERE slug=$${p})]`); params.push(alt_kategori); p++; }
    if (il){ where.push(`i.sehir ILIKE $${p}`); params.push('%'+(await ilAd(il))+'%'); p++; }
    else if (sehir){ where.push(`i.sehir ILIKE $${p}`); params.push('%'+sehir+'%'); p++; }
    if (ilce){ where.push(`i.ilce ILIKE $${p}`); params.push('%'+ilce+'%'); p++; }
    const fmin=fiyat_min||min_fiyat, fmax=fiyat_max||max_fiyat;
    if (fmin){ where.push(`i.fiyat>=$${p}`); params.push(fmin); p++; }
    if (fmax){ where.push(`i.fiyat<=$${p}`); params.push(fmax); p++; }
    const kw=kelime||q;
    if (kw){ where.push(`(i.baslik ILIKE $${p} OR i.aciklama ILIKE $${p})`); params.push('%'+kw+'%'); p++; }
    const tarihMap={'24saat':'1 day','3gun':'3 days','7gun':'7 days','15gun':'15 days'};
    if (tarihMap[ilan_tarihi]){ where.push(`i.created_at >= NOW() - INTERVAL '${tarihMap[ilan_tarihi]}'`); }
    if (satici_puani){ where.push(`u.puan >= $${p}`); params.push(satici_puani); p++; }
    if (plus_ilan==='true') where.push(superSql('i'));   // alter Parametername, heute = nur Süper-İlanlar
    if (videolu==='true') where.push(videoSuper.videoSql('i'));   // K6: nur sichtbare Videos (Süper)
    // P4: Filter cuzdan_guvende entfernt (Altlast, Kap Beni ist am Verkauf nicht beteiligt)
    if (ucretsiz_kargo==='true') where.push("i.ucretsiz_kargo=true");
    if (elden_al==='true') where.push("i.elden_al_kartla_ode=true");
    if (kuponlu==='true') where.push("i.kuponlu=true");
    if (durum && ozellik.DURUM_KODLARI.includes(String(durum))){ where.push(`i.durum=$${p}`); params.push(durum); p++; }
    // Marke aus den Kategorie-Merkmalen (EAV), Gross-/Kleinschreibung egal.
    if (req.query.marka){ where.push(`EXISTS (SELECT 1 FROM ilan_ozellik_degerleri v JOIN kategori_ozellik_tanimlari t ON t.id=v.tanim_id
        WHERE v.ilan_id=i.id AND t.alan_adi='marka' AND lower(v.deger)=lower($${p}))`); params.push(String(req.query.marka)); p++; }
    const order = {
      'en-yeni':'i.created_at DESC', 'en-dusuk':'i.fiyat ASC', 'en-yuksek':'i.fiyat DESC',
      'en-cok-goruntulenen':'i.goruntulenme DESC',
    }[siralama] || `(${superSql('i')}) DESC, i.created_at DESC`;
    const orderTam = `${satildiSiraSql('i')}, ${order}`;
    const baseFrom = `FROM ilanlar i JOIN users u ON u.id=i.user_id LEFT JOIN kategoriler k ON k.id=i.kategori_id WHERE ${where.join(' AND ')}`;
    const sel = `SELECT i.*, ${superSql('i')} AS super, k.ad as kategori_ad, k.slug as kategori_slug, kb_gorunen_ad(u) as ad, NULL::text as soyad,
      ${require('../lib/degerlendirme').kartPuanSql('i')},
      (SELECT url FROM ilan_fotograflar WHERE ilan_id=i.id AND ana_foto=true LIMIT 1) as ana_foto,
      -- Kategorie-Merkmale je İlan (alan_adi -> Wert) fuer die Fachfilter der Ergebnisseite (UI A Stufe 2)
      (SELECT json_object_agg(t.alan_adi, v.deger) FROM ilan_ozellik_degerleri v
         JOIN kategori_ozellik_tanimlari t ON t.id=v.tanim_id WHERE v.ilan_id=i.id) as ozellik_degerleri ${baseFrom}`;
    const { rows } = await query(`${sel} ORDER BY ${orderTam} LIMIT $${p} OFFSET $${p+1}`, [...params, limit, offset]);
    const { rows: cnt } = await query(`SELECT COUNT(*)::int as t ${baseFrom}`, params);
    // Süper-Streifen der Kategorieseite (Namen zirve/plus nur noch aus Kompatibilität, beide = echte Süper-İlanlar)
    let zirve=[], plus=[];
    if (slug) {
      const stripFrom = `FROM ilanlar i JOIN users u ON u.id=i.user_id LEFT JOIN kategoriler k ON k.id=i.kategori_id
        WHERE ${oeffentlichSql('i')}${listeSql('i')} AND k.yol @> ARRAY[(SELECT id FROM kategoriler WHERE slug=$1)]`;
      const stripSel = `SELECT i.uuid,i.baslik,i.fiyat,i.sehir,i.durum,true AS super,(SELECT url FROM ilan_fotograflar WHERE ilan_id=i.id AND ana_foto=true LIMIT 1) as ana_foto`;
      zirve = (await query(`${stripSel} ${stripFrom} AND ${superSql('i')} ORDER BY RANDOM() LIMIT 20`,[slug])).rows;
      plus  = zirve.slice(0, 10);
    }
    res.json({ toplam: cnt[0].t, sayfa:+sayfa, limit, ilanlar: rows.map(oeffentlichListe), zirve_ilanlar: zirve, plus_ilanlar: plus });
  } catch(e){ res.status(500).json({ hata: e.message }); }
});

async function ilAd(kodOrAd){
  if(/^\d+$/.test(kodOrAd)){ const {rows}=await query('SELECT ad FROM iller WHERE kod=$1',[+kodOrAd]); return rows[0]?.ad||''; }
  return kodOrAd;
}

// Kategori sidebar sayıları (alt kategoriler + ilan sayısı)
router.get('/kategori-sayilar', async (req,res)=>{
  try{
    const slug=req.query.slug;
    const { rows } = await query(`
      SELECT alt.id, alt.ad, alt.slug, COUNT(i.id)::int as ilan_sayisi
      FROM kategoriler alt
      LEFT JOIN kategoriler d ON d.yol @> ARRAY[alt.id]
      LEFT JOIN ilanlar i ON i.kategori_id=d.id AND ${oeffentlichSql('i')}
      WHERE alt.ust_id=(SELECT id FROM kategoriler WHERE slug=$1) AND alt.aktif=true
      GROUP BY alt.id, alt.ad, alt.slug ORDER BY alt.sira`,[slug]);
    res.json(rows);
  }catch(e){ res.status(500).json({hata:e.message}); }
});

// Fix 35: höchste Stückzahl je İlan für dieses Konto (privat/gewerblich, Sistem Ayarları)
router.get('/stok-sinir', authMiddleware, async (req, res) => {
  try {
    const a = await require('../lib/siteAyar').ilanSinirAyar(query);
    res.json({ max: ilanSinir.kurumsalMi(req.user) ? a.stokKurumsal : a.stokBireysel });
  } catch (e) { console.error('[stok-sinir]', e.message); res.status(500).json({ hata: 'İşlem yapılamadı' }); }
});

// Kendi ilanlarım
router.get('/benim', authMiddleware, async (req, res) => {
  try {
    const filtre = req.query.filtre; // aktif | suresi-dolmus
    let cond = 'i.user_id=$1'; const p=[req.user.id];
    if (filtre==='suresi-dolmus') cond += " AND (i.ilan_durum='pasif' OR i.bitis_tarihi < NOW())";
    else if (filtre==='aktif') cond += " AND i.ilan_durum='aktif' AND (i.bitis_tarihi IS NULL OR i.bitis_tarihi >= NOW())";
    const { rows } = await query(`SELECT i.*, ${superSql('i')} AS super, k.ad as kategori_ad,
      (SELECT z.slug FROM kategoriler z WHERE z.id=k.yol[1]) AS ana_slug,   -- Fix 35: Stückzahl nur bei Waren
      (SELECT url FROM ilan_fotograflar WHERE ilan_id=i.id AND ana_foto=true LIMIT 1) as ana_foto
      FROM ilanlar i LEFT JOIN kategoriler k ON k.id=i.kategori_id WHERE ${cond} ORDER BY i.created_at DESC`, p);
    // K6: Eigentümer sieht, ob sein Video wegen fehlendem Süper ausgeblendet ist (super_aktif, video_gizli, video_silinme_tarihi)
    res.json({ ilanlar: rows.map((r) => ({ ...r, ...videoSuper.eigentuemerFelder(r) })) });
  } catch(e){ res.status(500).json({ hata: e.message }); }
});

// Eigene beendete İlanlar aus dem Archiv (UI A Stufe 4, Panel „İlanlarım › Arşiv“).
// Nur Textfelder: die Archivbilder sind bewusst nie oeffentlich (/uploads/archiv → 404).
router.get('/benim/arsiv', authMiddleware, async (req, res) => {
  try {
    const { rows } = await query(`SELECT id, ilan_uuid, baslik, fiyat, kategori_ad, sehir, ilce, grund,
        ilan_created_at, created_at FROM ilan_arsiv WHERE user_id=$1 ORDER BY created_at DESC LIMIT 100`, [req.user.id]);
    res.json({ ilanlar: rows });
  } catch (e) { console.error('[benim/arsiv]', e.message); res.status(500).json({ hata: 'Arşiv yüklenemedi' }); }
});

// Tek ilan detay
router.get('/:uuid', async (req, res) => {
  try {
    // Ungueltige Kennung (kein UUID, kein numerischer Wert) fuehrt in Postgres
    // sonst zu 22P02 -> 500 mit roher Fehlermeldung. Geteilte kaputte Links
    // sollen ein sauberes 404 bekommen.
    {
      const k = String(req.params.uuid || '');
      const istUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(k);
      if (!istUuid && !/^\d+$/.test(k)) return res.status(404).json({ hata: 'İlan bulunamadı' });
    }
    const { rows } = await query(
      `SELECT i.*, ${superSql('i')} AS super, k.ad as kategori_ad, k.slug as kategori_slug,
              -- Paket A (P3): Name nur über kb_gorunen_ad (maskiert, Takma ad, Firma)
              u.id as satici_id, kb_gorunen_ad(u) as ad, NULL::text as soyad, u.puan as satici_puan,
              u.toplam_satis, u.avatar_url, u.hesap_tipi, u.firma_adi,
              -- D1: T.C. gilt nur als geprueft bei Status 'dogrulandi' (Amtsabgleich/KYC-Anbieter);
              -- Pruefziffer allein = 'bekliyor'. VKN wird nicht ausgeliefert (Şahıs şirketi = T.C.).
              (u.tc_dogrulama_durumu='dogrulandi') as satici_tc_dogrulandi,
              -- Paket A (P14): nach außen nur „doğrulandı“ oder nichts (kein „T.C. girildi“)
              CASE WHEN u.tc_dogrulama_durumu='dogrulandi' THEN 'dogrulandi' ELSE 'yok' END as satici_tc_durumu,
              u.uuid as satici_uuid, u.musteri_no as satici_musteri_no, u.musteri_no,
              u.created_at as satici_kayit_tarihi,
              -- Sammelliste 2, Punkt 10: Nummer nur, wenn der Verkäufer „Telefonla aranmak istiyorum“ gewählt hat
              CASE WHEN u.telefon_aranabilir THEN u.phone END as satici_telefon,
              (u.hesap_tipi='kurumsal' AND u.kayitli_satici) as satici_kayitli_satici,
              -- G1: Bewertungen je Rolle (nur 'yayinda', denormalisiert)
              u.satici_puan_ort, u.satici_puan_say, u.alici_puan_ort, u.alici_puan_say,
              kc.durum as satici_kyc,
              -- Stufe A: T.C. nur hinterlegt (Hash vorhanden) — ohne den Hash selbst auszuliefern
              (u.tc_dogrulama_durumu='dogrulandi') as satici_tc_kayitli,
              (SELECT COUNT(*)::int FROM ilanlar x WHERE x.user_id=u.id AND ${oeffentlichSql('x')}) as satici_aktif_ilan,
              (SELECT z.slug FROM kategoriler z WHERE z.id = k.yol[1]) as ana_kategori_slug,
              -- Fix 18: Pfad bis Ebene 4 über kategoriler.yol
              (SELECT string_agg(z.ad, ' › ' ORDER BY array_position(k.yol, z.id)) FROM kategoriler z WHERE z.id = ANY(k.yol)) as kategori_yolu,
              EXISTS (SELECT 1 FROM kategoriler z WHERE z.id = ANY(k.yol) AND z.slug='kiralik-araclar') as kiralik_arac,
              -- Fix 18: Google-Kategorie (nur intern, structured data) = nächster zugeordneter Knoten im Pfad
              (SELECT z.google_id FROM kategoriler z WHERE z.id = ANY(k.yol) AND z.google_id IS NOT NULL ORDER BY array_position(k.yol, z.id) DESC LIMIT 1) as google_kategori_id
       FROM ilanlar i
       JOIN users u ON u.id=i.user_id
       LEFT JOIN kategoriler k ON k.id=i.kategori_id
       LEFT JOIN kyc_results kc ON kc.user_id=u.id
       WHERE ${/^\d+$/.test(String(req.params.uuid)) ? "i.id=$1::int" : "i.uuid=$1"}`, [req.params.uuid] /* Stufe E: numerische Kennung = id statt 22P02/500 */
    );
    if (!rows[0]) return res.status(404).json({ hata: 'İlan bulunamadı' });

    // Ein zurueckgezogenes Inserat darf nicht weiter oeffentlich abrufbar sein.
    // Der Eigentuemer muss es aber laden koennen — die Bearbeiten-Maske holt
    // sich ihre Anfangswerte genau hier. Deshalb Token optional auswerten:
    // ohne Token bleibt es bei 404, statt die Route auth-pflichtig zu machen.
    //
    // WICHTIG: nur ausdruecklich zurueckgezogene Zustaende sperren, NICHT
    // "alles ausser aktif". 'askida' setzt POST /api/islemler/satin-al beim
    // Kauf, 'satildi' der Abschluss — der Kaeufer muss das gekaufte Objekt
    // aus Chat, Link und Favoriten weiter ansehen koennen. 'moderasyonda'
    // betrifft frisch angelegte Inserate. Eine Sperre auf !== 'aktif' nahm
    // genau diesen Leuten die Seite weg.
    const VERBORGEN = ['pasif', 'gizli', 'kimlik_bekliyor'];   // gizli = vom Admin ausgeblendet (Stufe C2); kimlik_bekliyor = Paket A (P15)
    const betrachter = optionalerNutzer(req);
    const istEigentuemer = betrachter != null && betrachter === rows[0].user_id;
    if (VERBORGEN.includes(rows[0].ilan_durum) && !istEigentuemer)
      return res.status(404).json({ hata: 'İlan bulunamadı' });
    // Paket 26-K: İlanlar von Konten ohne geprüfte Kimlik sind öffentlich unsichtbar (lib/oeffentlich.js), auch per Direktlink
    // Fix 29: Örnek-Vitrin ist ausgenommen (Schild „Örnek“, kein Kimlik-Häkchen, gesperrt für Mesaj/Teklif/Kauf)
    if (!istEigentuemer && !rows[0].ornek_vitrin && rows[0].satici_tc_durumu !== 'dogrulandi' && require('../services/tcDogrulama').zorunlu())
      return res.status(404).json({ hata: 'İlan bulunamadı' });
    // Fix 20: İlanlar ausgeblendeter Bereiche sind öffentlich unsichtbar, auch per Direktlink (Eigentümer sieht sie)
    if (!istEigentuemer && bereich.gizliId(rows[0].kategori_id)) return res.status(404).json({ hata: 'İlan bulunamadı' });

    const { rows: foto } = await query('SELECT * FROM ilan_fotograflar WHERE ilan_id=$1 ORDER BY sira', [rows[0].id]);
    const ozellikler = await ozellik.ilanOzellikleri(rows[0].id);
    // Eigene Aufrufe nicht mitzaehlen — sonst faelscht schon das Oeffnen der
    // eigenen Bearbeiten-Maske die Aufrufzahl des eigenen Inserats.
    // ?medya=1: Nachfrage der Detailseite nach dem Video-Status (v1.33.5) — kein neuer Aufruf
    if (!istEigentuemer && !req.query.medya) await query('UPDATE ilanlar SET goruntulenme=goruntulenme+1 WHERE id=$1', [rows[0].id]);
    // Fix 8b K8: das Original vor dem Freistellen sieht nur der Eigentümer (kann Privates im Hintergrund zeigen)
    // Fix 17: vorgemerkte Fassung (Weiß vor dem Süper) ebenso nur für den Eigentümer
    const fotoListe = istEigentuemer ? foto : foto.map(({ orijinal_url, arka_plan_at, arka_plan_bekleyen_url, arka_plan_bekleyen_at, ...f }) => f);
    const antwort = { ...rows[0], fotograflar: fotoListe, ozellikler, durum_etiket: ozellik.DURUM_ETIKET[rows[0].durum] || null };
    // Fehlertext der Medien-Engine sieht nur der Eigentuemer.
    if (!istEigentuemer) delete antwort.video_hata;
    delete antwort.video_is_id;
    // G1: gewählter Käufer ist intern; Altwert users.puan (Standard 5.00) nie als Bewertung zeigen
    delete antwort.alici_id; delete antwort.satici_puan;
    // K6: Eigentümer bekommt den Video-Zustand (Video bleibt für ihn sichtbar, mit Hinweis video_gizli)
    if (istEigentuemer) Object.assign(antwort, videoSuper.eigentuemerFelder(antwort));
    // P4: Fremde Betrachter bekommen nur die öffentliche Feldliste; der Eigentümer weiter alles (Bearbeiten-Maske).
    res.json(istEigentuemer ? antwort : oeffentlichDetay(antwort));
  } catch(e) { res.status(500).json({ hata: e.message }); }
});

// Benzer ilanlar — "Related Items" der Detailseite.
//
// Die Auswahl passiert hier und nicht im Browser: das Frontend haelt nur die
// gerade sichtbare Seite an Inseraten, eine clientseitige Auswahl waere also
// auf genau diese Teilmenge beschraenkt und damit je nach Einstiegspunkt
// unterschiedlich. Zwei getrennte Listen, damit die Oberflaeche ehrlich
// bleibt und "aus derselben Kategorie" nicht mit Auffuellern vermischt wird:
//   ilanlar       — dieselbe Kategorie samt Unterkategorien
//   diger_ilanlar — Auffueller aus anderen Kategorien, nur wenn oben zu wenig
router.get('/:uuid/benzer', async (req, res) => {
  try {
    const k = String(req.params.uuid || '');
    const istUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(k);
    if (!istUuid && !/^\d+$/.test(k)) return res.status(404).json({ hata: 'İlan bulunamadı' });
    const limit = Math.min(Math.max(+(req.query.limit || 12), 1), 24);

    const { rows: ziel } = await query(
      `SELECT i.id, i.kategori_id, k.ad AS kategori_ad, k.slug AS kategori_slug, k.ust_id
       FROM ilanlar i LEFT JOIN kategoriler k ON k.id=i.kategori_id WHERE ${istUuid ? "i.uuid=$1" : "i.id=$1::int"}`, [k]); // Stufe E: numerisch = id
    if (!ziel[0]) return res.status(404).json({ hata: 'İlan bulunamadı' });
    const z = ziel[0];

    // Reihenfolge wie in der Kategorieliste: bezahlte Platzierung zuerst, dann neu.
    // E-Fix #5: test_verisi (Örnek-Abzeichen), created_at, pazarlik, Merkmale (Preiseinheit) wie in der Liste
    const SEL = `SELECT i.uuid, i.baslik, i.fiyat, i.sehir, i.ilce, i.durum, ${superSql('i')} AS super,
        i.test_verisi, i.ornek_vitrin, i.ilan_durum, i.created_at, i.pazarlik, ${videoSuper.videoSql('i')} AS has_video, (SELECT json_object_agg(t.alan_adi, v.deger) FROM ilan_ozellik_degerleri v
          JOIN kategori_ozellik_tanimlari t ON t.id=v.tanim_id WHERE v.ilan_id=i.id) AS ozellik_degerleri,
        k.ad AS kategori_ad, k.slug AS kategori_slug,
        (SELECT url FROM ilan_fotograflar WHERE ilan_id=i.id AND ana_foto=true LIMIT 1) AS ana_foto,
        (SELECT url FROM ilan_fotograflar WHERE ilan_id=i.id ORDER BY sira LIMIT 1) AS ilk_foto,
        ${require('../lib/degerlendirme').kartPuanSql('i')}
      FROM ilanlar i LEFT JOIN kategoriler k ON k.id=i.kategori_id
      WHERE ${listeSichtbarSql('i')}${listeSql('i')} AND i.id <> $1`;
    const ORD = `ORDER BY ${satildiSiraSql('i')}, (${superSql('i')}) DESC,
        i.created_at DESC LIMIT $%L%`;

    let gleich = [];
    if (z.kategori_id) {
      // Kategorie selbst + alle Unterkategorien (Fix 18: über kategoriler.yol, bis Ebene 4).
      gleich = (await query(
        `${SEL} AND i.kategori_id IN (SELECT id FROM kategoriler WHERE yol @> ARRAY[$2::int])
         ${ORD.replace('$%L%', '$3')}`, [z.id, z.kategori_id, limit])).rows;
    }

    // Auffueller nur, wenn die Kategorie zu duenn besetzt ist.
    let diger = [];
    const fehlt = limit - gleich.length;
    if (fehlt > 0) {
      // COALESCE, weil `NOT IN` bei kategori_id IS NULL zu NULL ausgewertet wird
      // und ein Inserat ohne Kategorie sonst still aus dem Auffueller fiele.
      diger = (await query(
        `${SEL} AND ($2::int IS NULL OR COALESCE(i.kategori_id, -1) NOT IN (
             SELECT id FROM kategoriler WHERE yol @> ARRAY[$2::int]))
         ${ORD.replace('$%L%', '$3')}`, [z.id, z.kategori_id, fehlt])).rows;
    }

    const norm = r => require('../lib/oeffentlich').ornekMaske({ ...r, ana_foto: r.ana_foto || r.ilk_foto || null, ilk_foto: undefined });   // Fix 29: Örnek ohne Puan
    res.json({
      kategori: z.kategori_id ? { id: z.kategori_id, ad: z.kategori_ad, slug: z.kategori_slug } : null,
      ilanlar: gleich.map(norm),
      diger_ilanlar: diger.map(norm),
    });
  } catch(e) { console.error('[ilanlar/benzer]', e.message); res.status(500).json({ hata: 'Benzer ilanlar yüklenemedi' }); }
});

// Yeni ilan — AI moderasyon entegre
// UI A Stufe 3: einzige Pruefung vor dem Veroeffentlichen ist die hinterlegte T.C. kimlik no
// (vorher kycGerekli = Selfie-KYC, sobald KYC_ENABLED gesetzt war).
// Paket A (P15): keine T.C.-Sperre mehr beim Speichern (die Nummer kommt nur noch aus dem Chip).
// Ohne geprüfte Kimlik wird das İlan als 'kimlik_bekliyor' gespeichert und erst nach der Prüfung veröffentlicht.
// Auch der Händler-Import ruft genau diesen Handler auf (lib/iceAktarim/motor.js, req.toplu=true)
const ilanOlustur = async (req, res) => {
  if (require('./auth').appIstemci(req) && !(await require('../lib/appKanit').izin(query, req, res))) return;   // Fix 35
  let kayitId = null, angelegt = false;   // Fix 35: Zählung des Vorgangs, wird bei Fehlschlag zurückgenommen
  try {
    const { baslik, aciklama, fiyat, durum, kategori_id, sehir, ilce, kargo_var, elden_teslim, kargo_ucreti, foto_url } = req.body;
    // Pazarlık payı (Spalte ilanlar.pazarlik, Stufe 3): '1'/'true' = ja
    // Stufe A: Sabit fiyat -> kein Teklif (teklife_acik = pazarlik); Kiralama immer fester Preis.
    // Fix 20: ausgeblendete Bereiche (Araç, Emlak, Kiralama; Admin-Schalter) nehmen keine neuen İlanlar an
    if (await bereich.kategoriBereich(kategori_id)) return res.status(403).json(BEREICH_RED);
    const kiralama = await kiralamaMi(kategori_id);
    const pazarlik = !kiralama && jaNein(req.body.pazarlik, false);
    // Teslim şekli (elden/kargo): vorher kam jeder Text als true an ("0" !== false)
    const eldenTeslim = jaNein(elden_teslim, true), kargoVar = jaNein(kargo_var, true);
    if (!eldenTeslim && !kargoVar) return res.status(400).json({ hata: 'En az bir teslim şekli seçin.' });
    const fotoDateien = (req.files && req.files.fotograflar) || [];
    const videoDatei = ((req.files && req.files.video) || [])[0] || null;
    // K6: ein neues İlan hat nie ein aktives Süper → Video erst nach dem Süper-Kauf über „İlanı düzenle“
    if (videoDatei && !(await videoSuper.yuklemeIzni(null))) return res.status(403).json(videoSuper.YUKLEME_RED);
    // G3: neue Konten (< 7 Tage) höchstens 3 İlanlar je Stunde
    const lim = await dlLib.limit({ query }, req.user.id, 'ilan');
    if (lim) return res.status(429).json({ hata: lim.hata, limit: lim.limit });
    // Moderasyon (07.12.2026): Sexartikel/Küfür im Text → 422 (kod yasakli_urun | kufur), nichts wird angelegt
    const modRed = await require('../lib/moderasyon').ilanKontrol(query, { userId: req.user.id, baslik, aciklama });
    if (modRed) return res.status(modRed.status).json(modRed.govde);

    // Vor dem Anlegen pruefen, sonst stuende ein Inserat ohne Bilder in der DB.
    const pruefung = {};
    const medienFehler = await medienPruefen(fotoDateien, videoDatei, pruefung);
    if (medienFehler) return res.status(400).json({ hata: medienFehler });
    // Verbotene Produkte (Burak 22.12.2026): harte Sperre aus Text + Titelfoto. Nichts wird
    // angelegt; die Felder bleiben beim Kunden. Verbotene Ware (Tabak, Waffen …) darf nicht online.
    const yasakRed = await require('../lib/yasakliUrun').kontrol(query,
      { baslik, aciklama, cover: fotoDateien[0]?.buffer });
    if (yasakRed) {
      await auditLog('ilan.yasakli_red', 'api', { userId: req.user.id, detay: { grup: yasakRed.grup, kaynak: yasakRed.kaynak, baslik } }).catch(() => {});
      olay.kaydet(req, { userId: req.user.id, olay: 'ilan_yasakli_red', detay: { grup: yasakRed.grup, kaynak: yasakRed.kaynak, baslik } });
      const r = require('../lib/yasakliUrun').redGovde(yasakRed.grup);
      return res.status(r.status).json(r.govde);
    }
    // Zustand und Merkmale VOR dem Anlegen pruefen (Auftragssammlung M).
    if (durum !== undefined && durum !== '' && !ozellik.DURUM_KODLARI.includes(String(durum)))
      return res.status(400).json({ hata: 'Geçersiz ürün durumu.' });
    let ozellikListe = [];
    try { ozellikListe = await ozellik.ozellikleriPruefe(kategori_id, req.body.ozellikler); }
    catch (e) { if (e instanceof ozellik.OzellikHatasi) return res.status(400).json({ hata: e.message }); throw e; }
    // KI-Moderation (Claude Haiku, services/ai.service.js) — seit Stufe C2 KEINE Vorabprüfung mehr
    // (Regel: Kap Beni prüft İlanlar nicht vorab). Das İlan geht sofort live; das KI-Ergebnis
    // (ai_score/ai_karar/ai_not) wird nur gespeichert und markiert es im Admin unter „Riskli İlanlar“.
    // Bilder VOR dem Anlegen in beide Groessen bringen (v1.27). Das Dekodieren
    // durch sharp ist zugleich die Inhaltspruefung: eine Datei, die nur
    // vorgibt ein Bild zu sein, scheitert hier — und es entsteht kein Inserat.
    // Frueher lief die Bildschleife NACH dem INSERT; ein sharp-Abbruch liess
    // ein Inserat ohne Fotos zurueck (Geister-Inserat).
    // Fix 35: Stückzahl, dann gleicher Artikel im eigenen Konto (409 → „Stückzahl erhöhen“), dann Grenzen/Tempo.
    // Alles VOR der teuren Fotoverarbeitung, damit ein Bot keine Rechenzeit bindet.
    const stok = await ilanSinir.stokOku(query, req.user, req.body.stok_adet);
    if (stok.hata) return res.status(400).json(stok.govde);
    const izler = [];
    for (const f of fotoDateien) izler.push(await dlLib.fotoIzi(f.buffer));   // G3: SHA-256 + dHash des Originals
    const tekrar = await ilanSinir.tekrarBul(query, req, { baslik, kategoriId: kategori_id, izler });
    const farkli = jaNein(req.body.farkli_urun, false);
    if (tekrar && (tekrar.kesin || !farkli)) return res.status(409).json({ kod: 'TEKRAR_ILAN', kesin: tekrar.kesin, ilan: tekrar.ilan,
      hata: 'Bu ürün için zaten bir ilanın var. Yeni ilan açmak yerine adedini artırabilirsin.' });
    if (ilanSinir.etkin(req)) await ticari.degerlendir(req.user);   // vorher: Hinweis → Sperre, wenn die Wartezeit vorbei ist
    const vorgang = await ilanSinir.rezerve(pool, req, { tekrarOnay: !!tekrar });
    if (vorgang.red) return res.status(vorgang.red.status).json(vorgang.red.govde);
    kayitId = vorgang.id;
    const bilder = [];
    try {
      for (const [n, f] of fotoDateien.entries()) {
        const v = await bildLib.bildVarianten(f.buffer, await medyaAyar.bildAyar());
        v.iz = izler[n];
        bilder.push(v);
      }
    } catch (e) {
      console.error('[bild] nicht lesbar:', e.message);
      await medyaAyar.bildFehlerProtokoll(req.user.id, fotoDateien, e).catch(() => {});
      return res.status(400).json({ hata: 'Fotoğraf işlenemedi. Dosya bozuk ya da desteklenmeyen bir biçimde olabilir. Lütfen başka bir fotoğraf deneyin.' });
    }
    // foto_url (ohne Datei) nur als echte Adresse uebernehmen — vorher ging
    // jeder Freitext als Bildpfad durch (Backlog: ilan_fotograflar ids 11/13).
    const fotoUrlGueltig = typeof foto_url === 'string' && /^(https:\/\/|\/uploads\/ilanlar\/)[^\s"'<>]{1,480}$/.test(foto_url);
    const ai_sonuc = await ai.moderasyonYap(baslik, aciklama||'', fiyat);
    const kimlikBekleme = require('../lib/kimlikBekleme');
    const ilan_durum = kimlikBekleme.dogrulandiMi(req.user) ? 'aktif' : 'kimlik_bekliyor';
    // Inserat, Merkmale und Fotozeilen in EINER Transaktion; Dateien erst nach dem COMMIT.
    const db = await pool.connect();
    let rows; const dateien = []; let videoJob = null;
    try {
      await db.query('BEGIN');
      ({ rows } = await db.query(
      `INSERT INTO ilanlar(user_id,kategori_id,baslik,aciklama,fiyat,durum,ilan_durum,
        sehir,ilce,kargo_var,elden_teslim,kargo_ucreti,ai_score,ai_karar,ai_not,pazarlik,teklife_acik,test_verisi,stok_adet)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19) RETURNING *`,
      // durum '' = Kategorie ohne Zustand (Emlak/Kiralama/Fabrika, Stufe 3) -> NULL; fehlt das Feld, bleibt der alte Standard
      [req.user.id, kategori_id, baslik, aciklama, fiyat, durum === '' ? null : (durum||'kullanilmis'), ilan_durum,
       sehir, ilce, kargoVar, eldenTeslim, kargo_ucreti||0,
       ai_sonuc.skor, ai_sonuc.hata ? 'hata' : (ai_sonuc.onaylandi ? 'onaylandi' : 'reddedildi'), ai_sonuc.sebep, pazarlik, pazarlik,
       // E2E 1: İlanlar von Testkonten tragen automatisch „Örnek“ (vorher nur über Seeds gesetzt)
       !!req.user.test_verisi, stok.adet]
      ));
      const ilanNeu = rows[0];
      if (ozellikListe.length) await ozellik.ozellikleriYaz(db, ilanNeu.id, ozellikListe);
      // Reihenfolge im Formular = Reihenfolge in der Galerie, das erste ist das Titelbild.
      for (let i = 0; i < bilder.length; i++) {
        const basis = `${ilanNeu.uuid}_${i}`;
        dateien.push([`${basis}_lg.webp`, bilder[i].lg], [`${basis}_sm.webp`, bilder[i].sm]);
        await db.query('INSERT INTO ilan_fotograflar(ilan_id,url,sira,ana_foto,sha256,dhash) VALUES($1,$2,$3,$4,$5,$6)',
          [ilanNeu.id, `/uploads/ilanlar/${basis}_lg.webp`, i, i===0, bilder[i].iz?.sha256 || null, bilder[i].iz?.dhash || null]);
      }
      if (!bilder.length && fotoUrlGueltig)
        await db.query('INSERT INTO ilan_fotograflar(ilan_id,url,sira,ana_foto) VALUES($1,$2,0,true)', [ilanNeu.id, foto_url]);
      // Video als Job fuer kapbeni-media (asynchron). Bis es fertig ist, zeigt
      // die Detailseite „Medya işleniyor…".
      if (videoDatei) videoJob = await medyaIs.videoJobAnlegen(db, { ilan: ilanNeu, userId: req.user.id, datei: videoDatei, probe: pruefung.probe });
      await db.query('COMMIT');
    } catch (e) {
      await db.query('ROLLBACK').catch(() => {});
      throw e;
    } finally { db.release(); }
    const ilan = rows[0]; angelegt = true;
    const uploadDir = `${process.env.UPLOAD_DIR}/ilanlar`;
    for (const [name, daten] of dateien) fs.writeFileSync(`${uploadDir}/${name}`, daten);
    medyaDepo.spiegle(dateien.map(([name]) => `ilanlar/${name}`));   // v1.64: R2 im Hintergrund
    await medyaAyar.bildProtokoll(req.user.id, ilan, bilder).catch(() => {});
    // Rohvideo erst nach dem COMMIT ins Engine-Verzeichnis (has_video setzt
    // die Engine, sobald das umgerechnete Video da ist).
    if (videoJob) { await medyaIs.nachCommit(videoJob); ilan.video_durum = 'isleniyor'; delete ilan.video_is_id; }
    await auditLog('ilan.olustur', 'api', { userId: req.user.id, hedefTip:'ilan', hedefId: ilan.id, detay: { ai_sonuc } });
    olay.kaydet(req, { userId: req.user.id, olay: 'ilan_olustur', hedefTip: 'ilan', hedefId: ilan.uuid,
      detay: { baslik: ilan.baslik, fiyat: ilan.fiyat, ilan_durum, ai_skor: ai_sonuc.skor ?? null } });
    // Suchindex sofort nachziehen (samt Marke/Zustand), nicht erst beim naechsten Neustart.
    if (ilan_durum === 'aktif') await meiliSync.syncListing(ilan.uuid);
    // Sprache für die Info-Mail „İlanınız yayında“ merken (Versand später im Cron, lib/ilanYayindaMail.js)
    require('../lib/ilanYayindaMail').dilKaydet(req);
    // G3: gleiche Fotos bei İlanlar anderer Konten → Risiko-Markierung (nur Admin)
    if (bilder.length) await dlLib.fotoTekrarKontrol({ query }, ilan.id, req.user.id);
    // Moderasyon: Fotos im Hintergrund durch Claude einstufen (Nacktheit/Sexartikel → 'moderasyonda')
    if (bilder.length) require('../lib/moderasyon').gorselArkaPlan(query, { ilan, userId: req.user.id, puffer: bilder.map(b => b.sm) });
    // Paket A (P15): wartendes İlan → Eintrag für Erinnerungen/Löschfrist
    let bekleme = null;
    if (ilan_durum === 'kimlik_bekliyor') bekleme = await kimlikBekleme.kaydet(req.user.id, ilan).catch(() => null);
    const tic = ilanSinir.etkin(req) ? await ticari.degerlendir(req.user) : null;
    // ai_sonuc geht nicht mehr an den Kunden (interne Markierung)
    res.status(201).json({ ilan, firma_oneri: !!(tic && tic.yeni) || undefined, kimlik_bekliyor: ilan_durum === 'kimlik_bekliyor', silme_tarihi: bekleme?.silme_tarihi || null,
      mesaj: ilan_durum === 'aktif' ? 'İlanınız yayında!' : 'İlanınız kaydedildi. Kimliğiniz doğrulanınca otomatik olarak yayına girer.' });
  } catch(e) { res.status(500).json({ hata: e.message }); }
  finally { if (kayitId && !angelegt) await ilanSinir.serbest(query, kayitId); }
};
router.post('/', authMiddleware, ilanUpload, ilanOlustur);
router.ilanOlustur = ilanOlustur;

// İlanı güncelle (sahip) — Titel, Beschreibung, Preis, Kategorie, Zustand,
// Ort sowie Fotos und Video.
//
// Fotos werden als ZIELZUSTAND uebergeben, nicht als Einzelbefehle: das Feld
// `behalten` enthaelt die URLs der Bestandsbilder, die bleiben sollen, in der
// gewuenschten Reihenfolge; alles andere wird entfernt. Neue Dateien kommen
// wie beim Anlegen als `fotograflar` und werden hinten angehaengt. So kann die
// Maske einfach ihre Liste schicken, ohne Reihenfolge und Loeschungen einzeln
// nachzuhalten — und ein abgebrochener Aufruf hinterlaesst keinen Halbzustand.
//
// Die KI-Moderation laeuft hier bewusst NICHT erneut: sie ist ausgefallen
// (410) und wuerde ueber ihren freundlichen Rueckfallwert ohnehin nur alles
// durchwinken. Siehe Backlog in CLAUDE.md.
router.put('/:uuid', authMiddleware, ilanUpload, async (req, res) => {
  try {
    const { rows } = await query('SELECT * FROM ilanlar WHERE uuid=$1 AND user_id=$2', [req.params.uuid, req.user.id]);
    if (!rows[0]) return res.status(404).json({ hata: 'İlan bulunamadı' });
    const ilan = rows[0];

    const neueFotos = (req.files && req.files.fotograflar) || [];
    const videoDatei = ((req.files && req.files.video) || [])[0] || null;
    // K6: Video nur bei aktivem Süper (vor ffprobe, nichts wird geschrieben)
    if (videoDatei && !(await videoSuper.yuklemeIzni(ilan))) return res.status(403).json(videoSuper.YUKLEME_RED);
    const pruefung = {};
    const medienFehler = await medienPruefen(neueFotos, videoDatei, pruefung);
    if (medienFehler) return res.status(400).json({ hata: medienFehler });

    // Zielzustand der Galerie. `sirala` ist die vollstaendige Wunschreihenfolge:
    // je Eintrag entweder die URL eines Bestandsbildes oder "#yeni:N" als
    // Platzhalter fuer die N-te Datei aus `fotograflar`. So kann die Maske ein
    // neues Foto auch VOR ein bestehendes schieben — mit einer reinen
    // Behalten-Liste landeten neue Bilder immer am Ende und die Anzeige waere
    // eine andere als das Ergebnis.
    const { rows: bestand } = await query('SELECT * FROM ilan_fotograflar WHERE ilan_id=$1 ORDER BY sira', [ilan.id]);
    const nachUrl = new Map(bestand.map(f => [f.url, f]));

    let wunsch;
    const roh = req.body.sirala;
    if (roh == null) {
      // Kein Wunsch mitgeschickt: Bestand behalten, Neue hinten anhaengen.
      wunsch = [...bestand.map(f => f.url), ...neueFotos.map((_, n) => `#yeni:${n}`)];
    } else {
      try { wunsch = typeof roh === 'string' ? JSON.parse(roh) : roh; }
      catch { return res.status(400).json({ hata: 'Fotoğraf listesi okunamadı.' }); }
      if (!Array.isArray(wunsch)) return res.status(400).json({ hata: 'Fotoğraf listesi okunamadı.' });
    }

    // Auf gueltige Eintraege eindampfen. Eine fremde URL wird verworfen, sonst
    // liesse sich ueber das Feld ein Bild eines anderen Inserats einhaengen.
    const ziel = [];
    const gesehen = new Set();
    for (const e of wunsch) {
      if (typeof e !== 'string') continue;
      const m = /^#yeni:(\d+)$/.exec(e);
      if (m) {
        // Ueber die ZAHL entdoppeln, nicht ueber die Zeichenkette: "#yeni:0"
        // und "#yeni:00" meinen dieselbe Datei und haetten sonst zwei
        // Fotozeilen auf denselben Pfad erzeugt.
        const n = Number(m[1]);
        const schluessel = `#yeni:${n}`;
        if (n >= 0 && n < neueFotos.length && !gesehen.has(schluessel)) { gesehen.add(schluessel); ziel.push({ neu: n }); }
      } else if (nachUrl.has(e) && !gesehen.has(e)) {
        gesehen.add(e); ziel.push({ vorhanden: nachUrl.get(e) });
      }
    }
    // Mitgeschickte Dateien, die in der Liste fehlen, hinten anhaengen —
    // besser als sie stillschweigend zu verwerfen.
    for (let n = 0; n < neueFotos.length; n++)
      if (!gesehen.has(`#yeni:${n}`)) ziel.push({ neu: n });

    if (ziel.length > FOTO_MAX)
      return res.status(400).json({ hata: `En fazla ${FOTO_MAX} fotoğraf yükleyebilirsiniz.` });
    if (ziel.length === 0)
      return res.status(400).json({ hata: 'En az 1 fotoğraf gerekli.' });

    // ── Textfelder: nur uebernehmen, was mitgeschickt wurde ──
    // Leere oder fehlende Felder werden nicht uebernommen — so kann die Maske
    // Teilaenderungen schicken, ohne unbeteiligte Spalten zu leeren.
    const feld = (wert) => (wert === undefined || wert === null || wert === '' ? null : wert);
    const b = req.body;
    const setzen = []; const werte = []; let p = 1;
    const dazu = (spalte, wert) => { if (wert !== null) { setzen.push(`${spalte}=$${p++}`); werte.push(wert); } };
    dazu('baslik', feld(b.baslik));
    dazu('aciklama', feld(b.aciklama));
    // Grenzen hier pruefen statt Postgres in einen 500er mit rohem Fehlertext
    // laufen zu lassen. baslik ist varchar(200), durum varchar(20).
    if (b.baslik !== undefined && String(b.baslik).length > 200)
      return res.status(400).json({ hata: 'Başlık en fazla 200 karakter olabilir.' });
    // Moderasyon (07.12.2026): geänderter Text gegen Sexartikel/Küfür prüfen (wie beim Anlegen)
    if (feld(b.baslik) !== null || feld(b.aciklama) !== null) {
      const modRed = await require('../lib/moderasyon').ilanKontrol(query, { userId: req.user.id, kaynak: 'ilan_duzenle',
        baslik: feld(b.baslik) ?? ilan.baslik, aciklama: feld(b.aciklama) ?? ilan.aciklama, ilanUuid: ilan.uuid, ilanId: ilan.id });
      if (modRed) return res.status(modRed.status).json(modRed.govde);
    }
    // Verbotene Produkte (Burak 22.12.2026): auch beim Bearbeiten Text + ggf. neues Titelfoto prüfen.
    {
      const yeniKapak = ziel[0] && ziel[0].neu !== undefined ? neueFotos[ziel[0].neu]?.buffer : null;
      const yasakRed = await require('../lib/yasakliUrun').kontrol(query,
        { baslik: feld(b.baslik) ?? ilan.baslik, aciklama: feld(b.aciklama) ?? ilan.aciklama, cover: yeniKapak });
      if (yasakRed) {
        await auditLog('ilan.yasakli_red', 'api', { userId: req.user.id, hedefTip: 'ilan', hedefId: ilan.id, detay: { grup: yasakRed.grup, kaynak: yasakRed.kaynak, duzenle: true } }).catch(() => {});
        olay.kaydet(req, { userId: req.user.id, olay: 'ilan_yasakli_red', hedefTip: 'ilan', hedefId: ilan.uuid, detay: { grup: yasakRed.grup, kaynak: yasakRed.kaynak, duzenle: true } });
        const r = require('../lib/yasakliUrun').redGovde(yasakRed.grup);
        return res.status(r.status).json(r.govde);
      }
    }
    if (b.durum !== undefined && b.durum !== '' && !ozellik.DURUM_KODLARI.includes(String(b.durum)))
      return res.status(400).json({ hata: 'Geçersiz ürün durumu.' });
    // Merkmale: mitgeschickt -> komplett ersetzen; nur Kategorie geaendert ->
    // Werte entfernen, die zur neuen Kategorie nicht mehr gehoeren.
    const zielKategorie = (b.kategori_id !== undefined && b.kategori_id !== '' && !isNaN(Number(b.kategori_id)))
      ? Number(b.kategori_id) : ilan.kategori_id;
    // Fix 20: kein Wechsel IN einen ausgeblendeten Bereich (bestehende İlanlar dort bleiben bearbeitbar)
    if (zielKategorie !== ilan.kategori_id && await bereich.kategoriBereich(zielKategorie)) return res.status(403).json(BEREICH_RED);
    let ozellikListe = null;
    if (b.ozellikler !== undefined) {
      try { ozellikListe = await ozellik.ozellikleriPruefe(zielKategorie, b.ozellikler); }
      catch (e) { if (e instanceof ozellik.OzellikHatasi) return res.status(400).json({ hata: e.message }); throw e; }
    }
    const gueltigeTanime = zielKategorie !== ilan.kategori_id
      ? (await ozellik.tanimlarGetir(zielKategorie)).map(t => t.id) : null;
    if (b.fiyat !== undefined && b.fiyat !== '') {
      const f = Number(b.fiyat);
      if (isNaN(f) || f <= 0) return res.status(400).json({ hata: 'Lütfen geçerli bir fiyat girin.' });
      if (f > 99999999.99) return res.status(400).json({ hata: 'Fiyat çok yüksek.' });
      dazu('fiyat', f);
    }
    if (b.kategori_id !== undefined && b.kategori_id !== '' && !isNaN(Number(b.kategori_id))) dazu('kategori_id', Number(b.kategori_id));
    dazu('durum', feld(b.durum));
    if (feld(b.stok_adet) !== null && ilan.ilan_durum !== 'satildi') {   // Fix 35
      const st = await ilanSinir.stokOku(query, req.user, b.stok_adet);
      if (st.hata) return res.status(400).json(st.govde);
      dazu('stok_adet', st.adet);
    }
    // Pazarlık payı nur aendern, wenn mitgeschickt (Stufe 3)
    // Stufe A: teklife_acik folgt immer pazarlik; Kiralama (auch nach Kategoriewechsel) = fester Preis.
    {
      const kiralama = await kiralamaMi(zielKategorie);
      if (b.pazarlik !== undefined || kiralama) {
        const pz = !kiralama && jaNein(b.pazarlik, !!ilan.pazarlik);
        dazu('pazarlik', pz); dazu('teklife_acik', pz);
      }
    }
    // Teslim şekli nur aendern, wenn mitgeschickt
    if (b.elden_teslim !== undefined || b.kargo_var !== undefined) {
      const el = jaNein(b.elden_teslim, ilan.elden_teslim !== false), kg = jaNein(b.kargo_var, ilan.kargo_var !== false);
      if (!el && !kg) return res.status(400).json({ hata: 'En az bir teslim şekli seçin.' });
      dazu('elden_teslim', el); dazu('kargo_var', kg);
    }
    dazu('sehir', feld(b.sehir));
    // ilce darf ausdruecklich geleert werden, deshalb nicht ueber dazu()
    if (b.ilce !== undefined) { setzen.push(`ilce=$${p++}`); werte.push(b.ilce || null); }

    // ── Bilder ZUERST umwandeln, bevor irgendetwas geloescht wird ──
    //
    // Ein frueherer Entwurf loeschte die Bestandsfotos samt Dateien und liess
    // sharp erst danach laufen. Brach sharp ab (etwa bei einer Datei, die nur
    // vorgibt ein Bild zu sein — der MIME-Typ kommt aus dem Multipart-Header
    // des Clients und ist frei setzbar), waren die alten Bilder unwiederbringlich
    // weg, die neuen nie entstanden, und das Inserat stand ohne jedes Bild
    // weiter oeffentlich da. Deshalb: erst in den Speicher umwandeln, und nur
    // wenn das fuer ALLE neuen Bilder geklappt hat, wird geschrieben.
    const stempel = Date.now();
    const fertige = new Map();   // Index der neuen Datei -> { fname, daten }
    try {
      for (const z of ziel) {
        if (z.vorhanden) continue;
        const v = await bildLib.bildVarianten(neueFotos[z.neu].buffer, await medyaAyar.bildAyar());
        v.iz = await dlLib.fotoIzi(neueFotos[z.neu].buffer);
        fertige.set(z.neu, { fname: `${ilan.uuid}_${stempel}_${z.neu}_lg.webp`, daten: v.lg,
                             fnameSm: `${ilan.uuid}_${stempel}_${z.neu}_sm.webp`, datenSm: v.sm, v });
      }
    } catch (e) {
      await medyaAyar.bildFehlerProtokoll(req.user.id, neueFotos, e, ilan).catch(() => {});
      return res.status(400).json({ hata: 'Fotoğraf işlenemedi. Dosya bozuk ya da desteklenmeyen bir biçimde olabilir. Lütfen başka bir fotoğraf deneyin.' });
    }

    // ── Video: ersetzen, entfernen oder unveraendert lassen ──
    const videoEntfernen = String(b.video_kaldir || '') === '1';
    const alteVideoUrl = ilan.video_url;
    const uploadDir = `${process.env.UPLOAD_DIR}/ilanlar`;
    const altesPoster = ilan.video_poster_url;
    let neueVideoUrl = alteVideoUrl;
    // Neues Video: das bisherige bleibt sichtbar, bis die Engine das neue
    // fertig hat (sie tauscht dann aus und raeumt das alte ab). Entfernen
    // wirkt sofort und macht einen noch laufenden Job wirkungslos.
    if (!videoDatei && videoEntfernen) {
      neueVideoUrl = null;
      setzen.push('video_url=NULL', 'has_video=false', 'video_poster_url=NULL', 'video_durum=NULL', 'video_hata=NULL', 'video_is_id=NULL');
    }
    let videoJob = null;
    // updated_at ist immer dabei, das UPDATE laeuft also in jedem Fall.
    setzen.push('updated_at=NOW()');
    werte.push(ilan.id);

    // ── Datenbank in EINER Transaktion ──
    // Ohne sie konnten zwei gleichzeitige Aenderungen ein Inserat ohne
    // Titelbild und mit Luecken in der Reihenfolge hinterlassen.
    const behaltenIds = new Set(ziel.filter(z => z.vorhanden).map(z => z.vorhanden.id));
    const entfallen = bestand.filter(f => !behaltenIds.has(f.id));
    const verbindung = await pool.connect();
    try {
      await verbindung.query('BEGIN');
      // Zeile sperren, damit ein paralleler PUT wartet statt dazwischenzugehen.
      await verbindung.query('SELECT id FROM ilanlar WHERE id=$1 FOR UPDATE', [ilan.id]);
      await verbindung.query(`UPDATE ilanlar SET ${setzen.join(', ')} WHERE id=$${p}`, werte);
      if (ozellikListe) await ozellik.ozellikleriYaz(verbindung, ilan.id, ozellikListe);
      else if (gueltigeTanime)
        await verbindung.query('DELETE FROM ilan_ozellik_degerleri WHERE ilan_id=$1 AND NOT (tanim_id = ANY($2::int[]))', [ilan.id, gueltigeTanime]);
      if (videoDatei) videoJob = await medyaIs.videoJobAnlegen(verbindung, { ilan, userId: req.user.id, datei: videoDatei, probe: pruefung.probe });
      if (entfallen.length)
        await verbindung.query('DELETE FROM ilan_fotograflar WHERE id = ANY($1::int[])', [entfallen.map(f => f.id)]);
      for (let i = 0; i < ziel.length; i++) {
        if (ziel[i].vorhanden) {
          await verbindung.query('UPDATE ilan_fotograflar SET sira=$1, ana_foto=$2 WHERE id=$3',
            [i, i === 0, ziel[i].vorhanden.id]);
        } else {
          const f = fertige.get(ziel[i].neu);
          await verbindung.query('INSERT INTO ilan_fotograflar(ilan_id,url,sira,ana_foto,sha256,dhash) VALUES($1,$2,$3,$4,$5,$6)',
            [ilan.id, `/uploads/ilanlar/${f.fname}`, i, i === 0, f.v.iz?.sha256 || null, f.v.iz?.dhash || null]);
        }
      }
      await verbindung.query('COMMIT');
    } catch (e) {
      await verbindung.query('ROLLBACK').catch(() => {});
      // Die Rohdatei raeumt ilanUpload am Ende der Anfrage ab.
      throw e;
    } finally {
      verbindung.release();
    }

    // ── Dateien erst nach dem COMMIT anfassen ──
    for (const f of fertige.values()) {
      fs.writeFileSync(`${uploadDir}/${f.fname}`, f.daten);
      fs.writeFileSync(`${uploadDir}/${f.fnameSm}`, f.datenSm);
      medyaDepo.spiegle(`ilanlar/${f.fname}`, `ilanlar/${f.fnameSm}`);
    }
    if (fertige.size) await medyaAyar.bildProtokoll(req.user.id, ilan, [...fertige.values()].map(f => f.v)).catch(() => {});
    if (videoJob) await medyaIs.nachCommit(videoJob);
    // Fix 8b K8: mit dem Foto geht auch sein aufbewahrtes Original
    if (entfallen.length) await dateienEntfernen(entfallen.flatMap(f => [f.url, f.orijinal_url, f.arka_plan_bekleyen_url].filter(Boolean)), ilan.uuid);
    if (alteVideoUrl && alteVideoUrl !== neueVideoUrl) await dateienEntfernen([alteVideoUrl, altesPoster].filter(Boolean), ilan.uuid);

    await meiliSync.syncListing(ilan.uuid);
    if (fertige.size) await dlLib.fotoTekrarKontrol({ query }, ilan.id, req.user.id);
    // Moderasyon: neue Fotos im Hintergrund einstufen
    if (fertige.size) require('../lib/moderasyon').gorselArkaPlan(query, { ilan, userId: req.user.id, puffer: [...fertige.values()].map(f => f.datenSm) });
    await auditLog('ilan.guncelle', 'api', { userId: req.user.id, hedefTip: 'ilan', hedefId: ilan.id });
    olay.kaydet(req, { userId: req.user.id, olay: 'ilan_duzenle', hedefTip: 'ilan', hedefId: ilan.uuid, detay: { baslik: ilan.baslik } });
    const { rows: neu } = await query('SELECT * FROM ilanlar WHERE id=$1', [ilan.id]);
    const { rows: fotoNeu } = await query('SELECT * FROM ilan_fotograflar WHERE ilan_id=$1 ORDER BY sira', [ilan.id]);
    res.json({ ilan: { ...neu[0], fotograflar: fotoNeu }, mesaj: 'İlan güncellendi' });
  } catch(e) { res.status(500).json({ hata: e.message }); }
});

// ── Fix 8b K8: „Arka planı kaldır“ (nur Süper İlan) ─────────────────────────
// Das Freistellen selbst läuft auf dem Gerät (App: ML Kit, Web: MediaPipe im Browser); hierher kommt nur
// das fertige Bild mit hellem Hintergrund. Fotos gehen dafür an keinen fremden Dienst.
// - POST /:uuid/fotograflar/:fotoId/arka-plan  (multipart „foto“): nur Eigentümer UND aktives Süper,
//   sonst 403 arka_plan_super_gerekli. url → neue Fassung, orijinal_url hält das Original (beim zweiten
//   Freistellen bleibt das erste Original, die vorige freigestellte Fassung wird gelöscht).
// - POST /:uuid/fotograflar/:fotoId/orijinal: Original zurückholen (Eigentümer, auch ohne Süper).
const arkaPlanUpload = multer({ storage: speicherImRam, limits: { fileSize: FOTO_BYTE, files: 1 } }).single('foto');
const ARKA_PLAN_RED = { hata: "Arka planı kaldırma, Süper İlan'a özeldir.", kod: 'arka_plan_super_gerekli' };
async function arkaPlanFoto(req, res) {
  if (!/^[0-9a-f-]{36}$/i.test(String(req.params.uuid)) || !/^\d{1,10}$/.test(String(req.params.fotoId))) {
    res.status(404).json({ hata: 'Fotoğraf bulunamadı.' }); return null;
  }
  const { rows } = await query(`SELECT i.id, i.uuid, i.user_id, i.baslik, ${superSql('i')} AS super_aktif,
      f.id AS foto_id, f.url, f.orijinal_url, f.arka_plan_bekleyen_url, f.sira, f.ana_foto
    FROM ilanlar i JOIN ilan_fotograflar f ON f.ilan_id=i.id
    WHERE i.uuid=$1 AND i.user_id=$2 AND f.id=$3`, [req.params.uuid, req.user.id, Number(req.params.fotoId)]);
  if (!rows[0]) { res.status(404).json({ hata: 'Fotoğraf bulunamadı.' }); return null; }
  return rows[0];
}
router.post('/:uuid/fotograflar/:fotoId/arka-plan', authMiddleware, (req, res, next) => arkaPlanUpload(req, res, (err) => {
  if (err) return res.status(400).json({ hata: err.code === 'LIMIT_FILE_SIZE' ? 'Fotoğraf çok büyük (maks 10MB).' : 'Dosya yüklenemedi.' });
  next();
}), async (req, res) => {
  try {
    const z = await arkaPlanFoto(req, res); if (!z) return;
    // Server-Sperre: nur bei aktivem Süper (EINZIGE Wahrheit superSql), vor jeder Bildverarbeitung.
    // Fix 17: mit bekleyen=1 (Weiß schon beim Einstellen gewählt, Süper folgt erst, z. B. Kauf nach dem
    // Veröffentlichen) wird die Fassung nur vorgemerkt (202) und beim Aktivieren des Süper übernommen
    // (superIlan.superUzat). Öffentlich bleibt bis dahin das Original; ohne bekleyen weiter 403.
    const bekleyen = !z.super_aktif && ['1', 'true'].includes(String((req.body || {}).bekleyen ?? req.query.bekleyen ?? ''));
    if (!z.super_aktif && !bekleyen) return res.status(403).json(ARKA_PLAN_RED);
    const f = req.file;
    if (!f || !f.buffer || !FOTO_TYPEN.has(f.mimetype || '') || !['jpeg', 'png', 'webp'].includes(bildFormat.formatErkennen(f.buffer)))
      return res.status(400).json({ hata: 'Fotoğraf biçimi desteklenmiyor. JPEG, PNG veya WebP yükleyin.' });
    let v;
    // Fix 16 (E2E3): Die SPA (Web und App) stellt immer das gespeicherte _lg frei, und das trägt schon das
    // Wasserzeichen (auf dem Produkt bleibt es erhalten). Ein zweites Zeichen hier ergab ein doppeltes
    // (versetzt, wenn ML Kit in anderer Größe liefert) → _lg ohne neues Zeichen; _sm wie immer ohne.
    // Fix 17: beim Einstellen stellt das Gerät die eigene Originaldatei frei (ohne Zeichen) → yerel=1 bekommt das Zeichen hier
    const yerelQuelle = ['1', 'true'].includes(String((req.body || {}).yerel ?? ''));
    try { v = await bildLib.bildVarianten(f.buffer, await medyaAyar.bildAyar(), { zeichen: yerelQuelle }); }
    catch { return res.status(400).json({ hata: 'Fotoğraf işlenemedi. Lütfen tekrar deneyin.' }); }
    const basis = `${z.uuid}_${Date.now()}_ap${z.foto_id}`;
    const url = `/uploads/ilanlar/${basis}_lg.webp`;
    const dir = `${process.env.UPLOAD_DIR}/ilanlar`;
    fs.writeFileSync(`${dir}/${basis}_lg.webp`, v.lg);
    fs.writeFileSync(`${dir}/${basis}_sm.webp`, v.sm);
    if (bekleyen) {
      // Fix 17: nur vormerken (öffentliche url unverändert); eine ältere Vormerkung wird ersetzt
      const { rows: [vm] } = await query(`UPDATE ilan_fotograflar SET arka_plan_bekleyen_url=$1, arka_plan_bekleyen_at=now()
        WHERE id=$2 AND url=$3 RETURNING *`, [url, z.foto_id, z.url]);
      if (!vm) {
        for (const n of [`${basis}_lg.webp`, `${basis}_sm.webp`]) { try { fs.unlinkSync(`${dir}/${n}`); } catch { /* weg */ } }
        return res.status(409).json({ hata: 'Fotoğraf bu sırada değişti. Lütfen sayfayı yenileyin.' });
      }
      medyaDepo.spiegle(`ilanlar/${basis}_lg.webp`, `ilanlar/${basis}_sm.webp`);
      if (z.arka_plan_bekleyen_url) await dateienEntfernen([z.arka_plan_bekleyen_url], z.uuid);
      // Süper könnte inzwischen aktiv geworden sein (Rennen mit Einlösen/Zahlung) → gleich übernehmen
      const { rows: [jetzt] } = await query(`SELECT ${superSql('i')} AS s FROM ilanlar i WHERE i.id=$1`, [z.id]);
      if (jetzt && jetzt.s) {
        const c = await pool.connect();
        try { await c.query('BEGIN'); const ap = await require('../lib/arkaPlanBekleyen').uygula(c, z.id); await c.query('COMMIT');
          require('../lib/arkaPlanBekleyen').sonraSil(ap.frei, z.uuid); } catch { await c.query('ROLLBACK').catch(() => {}); } finally { c.release(); }
        if (z.ana_foto) await meiliSync.syncListing(z.uuid);
      }
      const { rows: [son] } = await query('SELECT * FROM ilan_fotograflar WHERE id=$1', [z.foto_id]);
      await auditLog('ilan.arka_plan_bekleyen', 'api', { userId: req.user.id, hedefTip: 'ilan', hedefId: z.id, detay: { foto_id: z.foto_id, uygulandi: !!(jetzt && jetzt.s) } });
      return res.status(jetzt && jetzt.s ? 200 : 202).json({ foto: son, bekleyen: !(jetzt && jetzt.s), mesaj: jetzt && jetzt.s ? 'Arka plan kaldırıldı.' : 'Beyaz arka plan Süper İlan başlayınca uygulanır.' });
    }
    const orijinal = z.orijinal_url || z.url;
    const { rows: [neu] } = await query(`UPDATE ilan_fotograflar SET url=$1, orijinal_url=$2, arka_plan_at=now(),
        arka_plan_bekleyen_url=NULL, arka_plan_bekleyen_at=NULL
      WHERE id=$3 AND url=$4 RETURNING *`, [url, orijinal, z.foto_id, z.url]);
    if (!neu) {   // parallel geändert → eigene Dateien wieder weg
      for (const n of [`${basis}_lg.webp`, `${basis}_sm.webp`]) { try { fs.unlinkSync(`${dir}/${n}`); } catch { /* weg */ } }
      return res.status(409).json({ hata: 'Fotoğraf bu sırada değişti. Lütfen sayfayı yenileyin.' });
    }
    medyaDepo.spiegle(`ilanlar/${basis}_lg.webp`, `ilanlar/${basis}_sm.webp`);
    // vorige freigestellte Fassung (nicht das Original) aufräumen
    if (z.orijinal_url && z.url !== z.orijinal_url) await dateienEntfernen([z.url], z.uuid);
    if (z.arka_plan_bekleyen_url) await dateienEntfernen([z.arka_plan_bekleyen_url], z.uuid);   // Fix 17: alte Vormerkung
    await medyaAyar.bildProtokoll(req.user.id, { id: z.id, uuid: z.uuid }, [v]).catch(() => {});
    if (z.ana_foto) await meiliSync.syncListing(z.uuid);
    await auditLog('ilan.arka_plan', 'api', { userId: req.user.id, hedefTip: 'ilan', hedefId: z.id, detay: { foto_id: z.foto_id } });
    olay.kaydet(req, { userId: req.user.id, olay: 'ilan_duzenle', hedefTip: 'ilan', hedefId: z.uuid, detay: { baslik: z.baslik, arka_plan: true } });
    res.json({ foto: neu, mesaj: 'Arka plan kaldırıldı.' });
  } catch (e) {
    console.error('[ilanlar] arka-plan:', e.message);
    res.status(500).json({ hata: 'Fotoğraf kaydedilemedi.' });
  }
});
router.post('/:uuid/fotograflar/:fotoId/orijinal', authMiddleware, async (req, res) => {
  try {
    const z = await arkaPlanFoto(req, res); if (!z) return;
    // Fix 17: nur vorgemerkt (Süper noch nicht aktiv) → Vormerkung verwerfen, Foto bleibt im Original
    if (!z.orijinal_url && z.arka_plan_bekleyen_url) {
      const { rows: [vm] } = await query(`UPDATE ilan_fotograflar SET arka_plan_bekleyen_url=NULL, arka_plan_bekleyen_at=NULL
        WHERE id=$1 AND arka_plan_bekleyen_url=$2 RETURNING *`, [z.foto_id, z.arka_plan_bekleyen_url]);
      if (!vm) return res.status(409).json({ hata: 'Fotoğraf bu sırada değişti. Lütfen sayfayı yenileyin.' });
      await dateienEntfernen([z.arka_plan_bekleyen_url], z.uuid);
      return res.json({ foto: vm, mesaj: 'Orijinal fotoğraf geri yüklendi.' });
    }
    if (!z.orijinal_url) return res.status(400).json({ hata: 'Bu fotoğrafın kayıtlı bir orijinali yok.' });
    const { rows: [neu] } = await query(`UPDATE ilan_fotograflar SET url=orijinal_url, orijinal_url=NULL, arka_plan_at=NULL,
        arka_plan_bekleyen_url=NULL, arka_plan_bekleyen_at=NULL
      WHERE id=$1 AND url=$2 RETURNING *`, [z.foto_id, z.url]);
    if (!neu) return res.status(409).json({ hata: 'Fotoğraf bu sırada değişti. Lütfen sayfayı yenileyin.' });
    await dateienEntfernen([z.url, z.arka_plan_bekleyen_url].filter(Boolean), z.uuid);
    if (z.ana_foto) await meiliSync.syncListing(z.uuid);
    await auditLog('ilan.arka_plan_geri', 'api', { userId: req.user.id, hedefTip: 'ilan', hedefId: z.id, detay: { foto_id: z.foto_id } });
    res.json({ foto: neu, mesaj: 'Orijinal fotoğraf geri yüklendi.' });
  } catch (e) {
    console.error('[ilanlar] orijinal:', e.message);
    res.status(500).json({ hata: 'Fotoğraf geri yüklenemedi.' });
  }
});

// İlanı sil (sahip) — endgueltig, mit Archiv (Auftragssammlung G, v1.23).
//
// Frueher (bis v1.22) wurden Zeile UND Bilddateien geloescht. Jetzt laeuft der
// eine Loeschweg lib/ilanArsiv.js: Snapshot in ilan_arsiv, Bilder werden nach
// uploads/archiv/<musteri_no>/<uuid>/ verschoben (nicht oeffentlich). Alle
// Sicherungen von frueher bleiben dort erhalten: Besitzpruefung (404 statt 403),
// 409 bei laufender Transaktion, Belege behalten ihre Zeile (ilan_id=NULL),
// Gebote gehen mit, Dateien erst nach dem COMMIT, Meili-Delete, audit_log.
router.delete('/:uuid', authMiddleware, async (req, res) => {
  try {
    const ip = olay.istemciIp(req);
    const r = await require('../lib/ilanArsiv').ilanSilVeArsivle({
      uuid: req.params.uuid, sahipId: req.user.id, grund: 'silindi', kaynak: 'kullanici', ip,
      audit: { kaynak: 'api', userId: req.user.id } });
    if (!r.ok) return res.status(r.status).json({ hata: r.hata });
    olay.kaydet(req, { userId: req.user.id, olay: 'ilan_sil', hedefTip: 'ilan', hedefId: req.params.uuid, detay: { arsiv_id: r.arsiv_id } });
    res.json({ mesaj: 'İlan silindi' });
  } catch(e) {
    // Rohe SQL-Meldungen gehoeren nicht zum Aufrufer.
    console.error('[ilanlar] DELETE:', e.message);
    res.status(500).json({ hata: 'İlan silinemedi.' });
  }
});

// AI açıklama önerisi
router.post('/ai/aciklama-oner', authMiddleware, async (req, res) => {
  const { baslik, durum, fiyat } = req.body;
  const aciklama = await ai.aciklamaOner(baslik, durum, fiyat);
  res.json({ aciklama });
});

// AI fiyat önerisi
router.post('/ai/fiyat-oner', authMiddleware, async (req, res) => {
  const { urun, durum } = req.body;
  const fiyat = await ai.fiyatOner(urun, durum);
  res.json(fiyat);
});

// Satıldı işaretle
// Akzeptiert die numerische id ODER die uuid (das Panel kennt nur die uuid, v1.34.0).
// Nur aktive Inserate; danach aus dem Suchindex und als Ereignis in die Kundenakte.
// G1: optional `alici_id` (uuid) = Käufer aus den Gesprächs-/Teklif-Partnern dieses İlan;
// beide dürfen sich danach gegenseitig bewerten (lib/degerlendirme.js). Kap Beni prüft den Verkauf nicht.
const ALICI_ADAY_SQL = `
  SELECT DISTINCT ON (u.id) u.id, u.uuid, u.ad, u.soyad, u.takma_ad, u.takma_ad_aktif, u.hesap_tipi, u.firma_adi, u.ad_goster, x.kaynak
    FROM (SELECT k.alici_id AS uid, 'mesaj' AS kaynak, 2 AS prio FROM konusmalar k
           WHERE k.ilan_id=$1 AND EXISTS (SELECT 1 FROM mesajlar m WHERE m.konusma_id=k.id AND m.gonderen_id=k.alici_id)
          UNION ALL
          SELECT t.alici_id, 'teklif', CASE WHEN t.status='kabul' THEN 1 ELSE 3 END FROM teklifler t WHERE t.ilan_id=$1) x
    JOIN users u ON u.id=x.uid AND u.silindi_at IS NULL
   WHERE u.id<>$2 ORDER BY u.id, x.prio`;
const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
router.get('/:id/alici-adaylari', authMiddleware, async (req, res) => {
  try {
    const k = String(req.params.id || '');
    const istUuid = uuidRe.test(k);
    if (!istUuid && !/^\d{1,10}$/.test(k)) return res.status(404).json({ hata:'İlan bulunamadı' });
    const { rows: il } = await query(`SELECT id FROM ilanlar WHERE ${istUuid ? 'uuid' : 'id'}=$1 AND user_id=$2`, [k, req.user.id]);
    if (!il[0]) return res.status(404).json({ hata:'İlan bulunamadı' });
    const dgLib = require('../lib/degerlendirme');
    const { rows } = await query(ALICI_ADAY_SQL, [il[0].id, req.user.id]);
    res.json({ adaylar: rows.map((r) => ({ id: r.uuid, ad: dgLib.kisaAd(r), kaynak: r.kaynak })) });
  } catch (e) { console.error('[alici-adaylari]', e.message); res.status(500).json({ hata: 'Yüklenemedi' }); }
});
router.put('/:id/satildi', authMiddleware, async (req, res) => {
  try {
    const k = String(req.params.id || '');
    const istUuid = uuidRe.test(k);
    if (!istUuid && !/^\d{1,10}$/.test(k)) return res.status(404).json({ hata:'İlan bulunamadı' });
    const { rows: il } = await query(`SELECT id FROM ilanlar WHERE ${istUuid ? 'uuid' : 'id'}=$1 AND user_id=$2 AND ilan_durum='aktif'`, [k, req.user.id]);
    if (!il[0]) return res.status(404).json({ hata:'İlan bulunamadı veya yayında değil' });
    let alici = null;
    const aliciKey = String((req.body && req.body.alici_id) || '');
    if (aliciKey) {
      const { rows: ad } = await query(ALICI_ADAY_SQL, [il[0].id, req.user.id]);
      alici = ad.find((a) => a.uuid === aliciKey) || null;
      if (!alici) return res.status(400).json({ hata: 'Alıcı yalnızca bu ilan için sizinle mesajlaşan veya teklif veren kişilerden seçilebilir.', alan: 'alici_id' });
    }
    // Fix 35: adet = verkaufte Menge; fehlt sie (alte App), gilt alles als verkauft
    let adet = null;
    if (req.body && req.body.adet !== undefined && req.body.adet !== null && req.body.adet !== '') {
      if (!/^\d{1,5}$/.test(String(req.body.adet)) || Number(req.body.adet) < 1) return res.status(400).json({ hata: 'Adet en az 1 olmalı.', alan: 'adet' });
      adet = Number(req.body.adet);
    }
    const satis = await require('../lib/satis').satisDus(query, { ilanId: il[0].id, aliciId: alici ? alici.id : null, adet });
    if (!satis) return res.status(409).json({ hata: 'Bu kadar adet kalmadı. Sayfayı yenileyip tekrar dene.', kod: 'STOK_YETERSIZ' });
    const rows = [satis];
    if (ilanSinir.etkin(req)) ticari.degerlendir(req.user);
    // Fix 29: verkaufte İlanlar bleiben mit Schild „Satıldı“ im Index; offene Satıldı-Fragen zum İlan schließen
    await meiliSync.syncListing(String(rows[0].uuid));
    await require('../lib/satildiSoru').ilanKapat(rows[0].id).catch(() => {});
    await auditLog('ilan.satildi', 'api', { userId: req.user.id, hedefTip:'ilan', hedefId: rows[0].id, detay: { ...(alici ? { alici_id: alici.id } : {}), adet: adet ?? undefined, kalan: satis.stok_adet } });
    olay.kaydet(req, { userId: req.user.id, olay: 'ilan_satildi', hedefTip: 'ilan', hedefId: rows[0].uuid, detay: { baslik: rows[0].baslik, fiyat: rows[0].fiyat, alici: !!alici } });
    if (alici) {
      // Paket B (P4): Satış kaydı mit Übergabeart → Bewertungsfenster 30 Tage + Erinnerungen (Elden 2 Std., Kargo 3 Tage)
      const teslim = (req.body && req.body.teslim_sekli) === 'kargo' ? 'kargo' : 'elden';
      await require('../lib/degerlendirme').satisKaydet({ ilanId: rows[0].id, saticiId: req.user.id, aliciId: alici.id, teslim, kaynak: 'satildi', durum: 'onaylandi', adet: satis.satis_adet })
        .catch((e) => console.warn('[satildi] satis_kaydi:', e.message));
      await require('../lib/bildirim').gonder({ userId: alici.id, tip: 'satis', kaynakTip: 'ilan', kaynakId: rows[0].id,
        baslik: 'Satıcıyı değerlendirebilirsin',
        icerik: `"${require('../lib/bildirim').kisalt(rows[0].baslik, 60)}" satıldı olarak işaretlendi ve alıcı olarak seçildin.`,
        link: '/#/panel/degerlendirmeler' });
    }
    res.json({ ok:true, alici_secildi: !!alici, kapandi: satis.kapandi, stok_adet: satis.stok_adet, satilan_adet: satis.satilan_adet });
  } catch (e) { console.error('[satildi]', e.message); res.status(500).json({ hata: 'İşlem yapılamadı' }); }
});
// Fix 35: verfügbare Stückzahl in Hesabım ändern (Plus/Minus). Null Stück geht nur über „Satıldı“.
router.patch('/:uuid/stok', authMiddleware, async (req, res) => {
  try {
    if (!uuidRe.test(req.params.uuid)) return res.status(404).json({ hata: 'İlan bulunamadı' });
    const st = await ilanSinir.stokOku(query, req.user, req.body?.adet ?? 'x');
    if (st.hata) return res.status(400).json(st.govde);
    const { rows: [r] } = await query(`UPDATE ilanlar SET stok_adet=$3, updated_at=now() WHERE uuid=$1 AND user_id=$2
      AND ilan_durum IN ('aktif','pasif','kimlik_bekliyor') RETURNING uuid, baslik, stok_adet, satilan_adet`, [req.params.uuid, req.user.id, st.adet]);
    if (!r) return res.status(404).json({ hata: 'İlan bulunamadı veya adedi değiştirilemez' });
    olay.kaydet(req, { userId: req.user.id, olay: 'ilan_stok', hedefTip: 'ilan', hedefId: r.uuid, detay: { baslik: r.baslik, adet: r.stok_adet } });
    res.json({ ok: true, stok_adet: r.stok_adet, satilan_adet: r.satilan_adet });
  } catch (e) { console.error('[stok]', e.message); res.status(500).json({ hata: 'İşlem yapılamadı' }); }
});
// „Alıcı vazgeçti“ (Burak 23.12.2026): Verkauf zurücknehmen, Anzeige mit einem Tipp wieder online (lib/satis.js satisGeri)
async function eigenesIlan(req) {
  const k = String(req.params.id || '');
  if (!uuidRe.test(k) && !/^\d{1,9}$/.test(k)) return null;
  return (await query(`SELECT id, uuid, baslik FROM ilanlar WHERE ${uuidRe.test(k) ? 'uuid' : 'id'}=$1 AND user_id=$2`, [k, req.user.id])).rows[0] || null;
}
router.get('/:id/satislar', authMiddleware, async (req, res) => {
  try {
    const il = await eigenesIlan(req);
    if (!il) return res.status(404).json({ hata: 'İlan bulunamadı' });
    const g = await require('../lib/satis').geriAlinabilir({ query }, il.id);
    const ad = require('../lib/degerlendirme').kisaAd;
    res.json({ alicilar: g.alicilar.map((a) => ({ id: a.uuid, ad: ad(a), adet: a.adet })), alicisiz: g.alicisiz });
  } catch (e) { console.error('[satislar]', e.message); res.status(500).json({ hata: 'Yüklenemedi' }); }
});
router.put('/:id/alici-vazgecti', authMiddleware, async (req, res) => {
  try {
    const il = await eigenesIlan(req);
    if (!il) return res.status(404).json({ hata: 'İlan bulunamadı' });
    const satisLib = require('../lib/satis');
    const g = await satisLib.geriAlinabilir({ query }, il.id);
    const key = String(req.body?.alici_id || '');
    // Ohne Angabe: genau ein Käufer und nichts ohne Käufer → der ist gemeint
    const kisi = key ? g.alicilar.find((a) => a.uuid === key) : (g.alicilar.length === 1 && !g.alicisiz ? g.alicilar[0] : null);
    if (key && !kisi) return res.status(400).json({ hata: 'Bu alıcı için geri alınacak bir satış yok.', alan: 'alici_id' });
    const adet = /^\d{1,5}$/.test(String(req.body?.adet ?? '')) ? Number(req.body.adet) : 1;
    const r = await satisLib.satisGeri(pool, { ilanId: il.id, saticiId: req.user.id, aliciId: kisi ? kisi.alici_id : null, adet });
    if (!r) return res.status(409).json({ hata: 'Geri alınacak bir satış yok. Sayfayı yenileyip tekrar dene.' });
    await meiliSync.syncListing(String(r.uuid));
    if (kisi) await satisLib.aliciyaBildir({ ilanId: r.id, aliciId: kisi.alici_id, baslik: r.baslik });
    await auditLog('ilan.alici_vazgecti', 'api', { userId: req.user.id, hedefTip: 'ilan', hedefId: r.id, detay: { alici_id: kisi?.alici_id, adet: r.geri_adet } });
    olay.kaydet(req, { userId: req.user.id, olay: 'ilan_satis_geri', hedefTip: 'ilan', hedefId: r.uuid, detay: { baslik: r.baslik, adet: r.geri_adet, alici: !!kisi } });
    res.json({ ok: true, ilan_durum: r.ilan_durum, stok_adet: r.stok_adet, satilan_adet: r.satilan_adet });
  } catch (e) { console.error('[alici-vazgecti]', e.message); res.status(500).json({ hata: 'İşlem yapılamadı' }); }
});
// Yeniden yayınla (+30 gün)
router.put('/:id/yeniden', authMiddleware, async (req, res) => {
  // Stufe B: ungueltige Kennung → 404 statt unbehandeltem Fehler; Suchindex nachziehen
  // Stufe E: auch uuid (Hesabım kennt nur die uuid)
  const k = String(req.params.id || '');
  const istUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(k);
  if (!istUuid && !/^\d{1,10}$/.test(k)) return res.status(404).json({ hata:'İlan bulunamadı' });
  try {
    // Paket A (P15): ohne geprüfte Kimlik geht auch ein zurückgeholtes İlan nicht live, sondern wartet.
    const kimlikBekleme = require('../lib/kimlikBekleme');
    const sinirRed = await ilanSinir.aktifSinir(query, req);   // Fix 35: Obergrenze gilt auch hier
    if (sinirRed) return res.status(sinirRed.status).json(sinirRed.govde);
    // 23.12.2026: Verkauftes erneut anbieten zählt bei Privatkonten wie eine neue Anzeige (sonst liefe die 12-Monats-Grenze leer).
    // „Alıcı vazgeçti“ (PUT /:id/alici-vazgecti) zählt nicht.
    let buchung = null;
    if (!ilanSinir.kurumsalMi(req.user)) {
      const { rows: [v] } = await query(`SELECT ilan_durum FROM ilanlar WHERE ${istUuid ? 'uuid' : 'id'}=$1 AND user_id=$2`, [k, req.user.id]);
      if (v && v.ilan_durum === 'satildi') {
        buchung = await ilanSinir.rezerve(pool, req);
        if (buchung.red) return res.status(buchung.red.status).json(buchung.red.govde);
      }
    }
    const ziel = kimlikBekleme.dogrulandiMi(req.user) ? 'aktif' : 'kimlik_bekliyor';
    const { rows } = await query(`UPDATE ilanlar SET ilan_durum=$3, stok_adet=GREATEST(stok_adet,1), bitis_tarihi=NOW()+INTERVAL '30 days' WHERE ${istUuid ? 'uuid' : 'id'}=$1 AND user_id=$2 AND ilan_durum IN ('pasif','satildi') RETURNING id, uuid, baslik`,[k, req.user.id, ziel]);
    // Stufe C2: nur pasif/satildi dürfen zurück — vorher konnte der Eigentümer ein vom Admin
    // ausgeblendetes (gizli), abgelehntes oder wartendes İlan selbst wieder freischalten.
    if(!rows[0]) { await ilanSinir.serbest(query, buchung?.id); return res.status(404).json({ hata:'İlan bulunamadı veya yeniden yayınlanamaz' }); }
    if (ziel === 'kimlik_bekliyor') {
      const kb = await kimlikBekleme.kaydet(req.user.id, rows[0]);
      return res.json({ ok: true, kimlik_bekliyor: true, silme_tarihi: kb?.silme_tarihi || null,
        mesaj: 'İlanın kimliğin doğrulanınca yayına girer.' });
    }
    await meiliSync.syncListing(String(rows[0].uuid));
    await auditLog('ilan.yeniden_yayin', 'api', { userId: req.user.id, hedefTip:'ilan', hedefId: rows[0].id });
    olay.kaydet(req, { userId: req.user.id, olay: 'ilan_yeniden', hedefTip: 'ilan', hedefId: rows[0].uuid, detay: { baslik: rows[0].baslik } });
    res.json({ ok:true });
  } catch (e) { console.error('[ilanlar/yeniden]', e.message); res.status(500).json({ hata:'İşlem yapılamadı' }); }
});
// Stufe E: Yayından kaldır (Eigentümer, aktif → pasif). Vorher gab es dafür keine Route,
// Hesabım hatte nur Düzenle/Satıldı. Zurück über PUT /:id/yeniden.
router.put('/:id/pasif', authMiddleware, async (req, res) => {
  const k = String(req.params.id || '');
  const istUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(k);
  if (!istUuid && !/^\d{1,10}$/.test(k)) return res.status(404).json({ hata:'İlan bulunamadı' });
  try {
    const { rows } = await query(`UPDATE ilanlar SET ilan_durum='pasif' WHERE ${istUuid ? 'uuid' : 'id'}=$1 AND user_id=$2 AND ilan_durum='aktif' RETURNING id, uuid, baslik`, [k, req.user.id]);
    if (!rows[0]) return res.status(404).json({ hata:'İlan bulunamadı veya yayında değil' });
    await meiliSync.deleteListing(String(rows[0].uuid));
    await auditLog('ilan.pasif', 'api', { userId: req.user.id, hedefTip:'ilan', hedefId: rows[0].id });
    olay.kaydet(req, { userId: req.user.id, olay: 'ilan_pasif', hedefTip: 'ilan', hedefId: rows[0].uuid, detay: { baslik: rows[0].baslik } });
    res.json({ ok:true });
  } catch (e) { console.error('[ilanlar/pasif]', e.message); res.status(500).json({ hata:'İşlem yapılamadı' }); }
});

// Kategori-Attribute (dynamische Özellikler) — inkl. Ana-Kategorie-Attribute (Parent-Walk)
router.get('/ozellikler/:kategori_id', async (req, res) => {
  try {
    // Gemeinsame Logik mit POST/PUT (lib/ozellik.js): Elternkette, ohne "durum",
    // tiefere Ebene gewinnt bei gleichem alan_adi. `serbest` = freie Eingabe (Marke).
    const tan = await ozellik.tanimlarGetir(req.params.kategori_id);
    res.json(tan.map(t => ({ id: t.id, kategori_id: t.kategori_id, alan_adi: t.alan_adi, etiket: t.etiket,
      zorunlu: t.zorunlu, tip: t.tip, sira: t.sira, secenekler: t.secenekler, serbest: t.serbest, ceviriler: t.ceviriler || null })));
  } catch(e){ res.status(500).json({ hata: e.message }); }
});

// ── Overnight: İlan Uzatma ──────────────────────────────

// POST /:uuid/uzat – İlan süresini 30 gün uzat
router.post('/:uuid/uzat', authMiddleware, async (req, res) => {
  try {
    const r = await query('SELECT * FROM ilanlar WHERE uuid=$1 AND user_id=$2', [req.params.uuid, req.user.id]);
    if (!r.rows.length) return res.status(404).json({ error: 'İlan bulunamadı.' });
    const ilan = r.rows[0];
    if (['gizli', 'reddedildi', 'moderasyonda', 'kimlik_bekliyor'].includes(ilan.ilan_durum)) return res.status(409).json({ error: 'Bu ilan uzatılamaz.' });
    if ((ilan.uzatma_sayisi || 0) >= (ilan.max_uzatma || 10))
      return res.status(400).json({ error: 'Maksimum uzatma sınırına ulaşıldı.' });
    // Stufe C2: Basis ist das spätere von heute und dem alten Ablauf (vorher: alter, längst
    // vergangener Ablauf + 30 Tage → sofort wieder abgelaufen). Ein vom Admin gesetztes
    // yayin_durum (askida/kaldirildi) bleibt; nur sona_erdi wird wieder canli.
    const alt = ilan.son_gecerlilik ? new Date(ilan.son_gecerlilik) : null;
    const yeni = new Date(Math.max(Date.now(), alt ? alt.getTime() : 0));
    yeni.setDate(yeni.getDate() + 30);
    await query(`UPDATE ilanlar SET son_gecerlilik=$1, uzatma_sayisi=COALESCE(uzatma_sayisi,0)+1,
       yayin_durum=CASE WHEN COALESCE(yayin_durum,'canli') IN ('askida','kaldirildi') THEN yayin_durum ELSE 'canli' END,
       hatirlama_gonderildi=false WHERE uuid=$2`, [yeni, req.params.uuid]);
    await meiliSync.syncListing(String(req.params.uuid));
    // Fix 29 (Punkt 11): bei Verlängerung einmal fragen „Ürününü sattın mı?“ (je Tag und İlan höchstens einmal)
    require('../lib/satildiSoru').sureSor(ilan.id, 'uzat').catch(() => {});
    res.json({ ok: true, son_gecerlilik: yeni, uzatma_sayisi: (ilan.uzatma_sayisi||0)+1 });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// P4 (07.12.2026): alte Admin-Routen /admin/:uuid/durum und /admin/all abgeschaltet.
// Sie prüften nur users.rol='admin' und schrieben kein admin_log; aufgerufen hat sie niemand mehr.
// Yayın-Steuerung läuft über den Admin (:3002, Rollen + admin_log).
router.all(['/admin/:uuid/durum', '/admin/all'], (req, res) =>
  res.status(410).json({ hata: 'Bu uç nokta kaldırıldı. Yönetim paneli kullanılıyor.' }));

module.exports = router;
