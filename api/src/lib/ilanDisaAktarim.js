// ════════════════════════════════════════════════════════════════════════════
//  Fix 22 (13.12.2026, GO Burak): „İlanlarımı indir“ – kostenloser Export der eigenen İlanlar
//  für alle Nutzer (Bireysel und Kurumsal), Web und App.
//
//  Hintergrund: Datenmitnahme (Rekabet Kurulu 23-39/754-263 gegen sahibinden). Kap Beni behindert den
//  Wechsel der Kunden nicht (genehmigungen.md, „Entscheidung Burak 13.12.2026: Datenmitnahme“).
//
//  Ergebnis: ZIP mit
//    ilanlar.json  – alle eigenen İlanlar (Titel, Beschreibung, Preis, Währung, Kategoriepfad mit den
//                    eigenen Kap-Beni-Namen, Eigenschaften, Zustand, İl/İlçe, Datum, Status, Fotoliste)
//    ilanlar.csv   – dieselben Zeilen flach, UTF-8 mit BOM (Excel erkennt so Umlaute/Türkisch), „;“ getrennt
//    ilanlar/<İlan-No>-<Titel>/foto-01.jpg …  – die eigenen Fotos, größte vorhandene Fassung (1200 px)
//                    foto-01-filigransiz.jpg … – dieselben Fotos ohne Kap-Beni-Zeichen (nur 480 px, siehe unten)
//
//  Fotos: Kap Beni bewahrt das hochgeladene Original NICHT auf (lib/bild.js). Es gibt nur
//    _lg (1200 px, mit Kap-Beni-Zeichen 14 %) und _sm (480 px, ohne Zeichen). Beide werden als JPEG geliefert,
//    damit andere Plattformen sie annehmen (WebP wird nicht überall akzeptiert).
//
//  Schutz:
//    - nur angemeldet (authMiddleware), nur eigene İlanlar (user_id = req.user.id), Link-Sitzungen aus der
//      Mail kommen nicht hierher (lib/girisBaglantisi IZINLI),
//    - keine Daten anderer Personen: keine Nachrichten, Teklifler, Bewertungen, keine Käufer-IDs,
//    - höchstens LIMIT_GUN (3) Aufträge je Konto in 24 h,
//    - Download über einen Zufalls-Link (Token, in der DB nur SHA-256), gültig GECERLILIK_DK Minuten,
//      danach wird die Datei gelöscht (temizle(), auch beim Start und alle 60 s),
//    - admin_log ohne Inhalt (nur Zähler, Größe, Dauer, IP).
// ════════════════════════════════════════════════════════════════════════════
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const { pool } = require('../db/pool');
const { ZipYazici } = require('./zipYaz');

const DIZIN = () => process.env.KAPBENI_DISA_AKTARIM_DIZIN || '/var/lib/kapbeni/ilan-disa-aktarim';
const UPLOAD = () => process.env.UPLOAD_DIR || '/var/www/kapbeni/uploads';
const LIMIT_GUN = 3;                 // Aufträge je Konto in 24 h (Burak: „z. B. 3 pro Tag“)
const GECERLILIK_DK = 15;            // Link gültig ab „hazır“
const MAX_ILAN = 5000;               // Schutz gegen ausufernde Läufe
const MAX_FOTO_JE_ILAN = 20;
const HATA_SURE_DK = 30;             // hängengebliebene Aufträge (Neustart) gelten danach als Fehler

const URUN_DURUMU = {
  sifir: 'Sıfır', yeni_gibi: 'Yeni gibi', az_kullanilmis: 'Az kullanılmış', kullanilmis: 'Kullanılmış', ikinci_el: 'Kullanılmış',
};

/** Status für Menschen (Türkisch, wie in Hesabım). Rohwerte stehen zusätzlich in der JSON. */
function durumMetni(ilanDurum, yayinDurum) {
  if (yayinDurum === 'kaldirildi') return 'Yayından kaldırıldı';
  if (yayinDurum === 'sona_erdi') return 'Süresi doldu';
  return ({
    aktif: 'Yayında', pasif: 'Yayında değil', satildi: 'Satıldı', askida: 'Askıda',
    kimlik_bekliyor: 'Kimlik bekleniyor', moderasyonda: 'İncelemede',
  })[ilanDurum] || String(ilanDurum || '');
}

const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

/** Ordner-/Dateiname: Türkische Buchstaben bleiben (UTF-8 im ZIP), verbotene Zeichen weg, kurz. */
function dosyaAdi(s, max = 50) {
  const t = String(s || '').normalize('NFC').replace(/[\u0000-\u001f<>:"/\\|?*\u007f]+/g, ' ')
    .replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '');
  return (t.slice(0, max).trim() || 'ilan');
}

/** CSV-Feld (RFC 4180, Trenner „;“ für Excel mit türkischer/deutscher Ländereinstellung). */
function csvAlan(v) {
  if (v == null) return '';
  let s = String(v);
  // Formel-Injektion in Excel verhindern (=, +, -, @ am Anfang)
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[;"\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

/** '/uploads/ilanlar/x_lg.webp' → absoluter Pfad oder null (nur eigene Ablage unter uploads/ilanlar). */
function yerelDosya(url) {
  if (!url || typeof url !== 'string') return null;
  const u = url.split('?')[0];
  if (!/^\/uploads\/ilanlar\/[A-Za-z0-9._-]+$/.test(u)) return null;
  const p = path.join(UPLOAD(), u.replace(/^\/uploads\//, ''));
  return fs.existsSync(p) ? p : null;
}
/** Kleine Fassung ohne Zeichen (Namensregel aus lib/bild.js kleinUrl). */
function kucukUrl(url) {
  const u = String(url || '').split('?')[0];
  if (/_lg\.webp$/.test(u)) return u.replace(/_lg\.webp$/, '_sm.webp');
  if (/_sm\.webp$/.test(u)) return null;
  return /\.webp$/.test(u) ? u.replace(/\.webp$/, '_sm.webp') : null;
}

const jpeg = (p) => sharp(p).rotate().flatten({ background: '#ffffff' }).jpeg({ quality: 92 }).toBuffer();

/** Alle Daten der eigenen İlanlar (nur Felder des Kontos, keine Fremddaten). */
async function verilerOku(userId, dil = 'tr') {
  const { rows: ilanlar } = await pool.query(
    `SELECT i.id, i.uuid, i.ilan_no, i.ilan_numarasi, i.baslik, i.aciklama, i.fiyat, i.durum, i.ilan_durum, i.yayin_durum,
            i.sehir, i.ilce, i.kategori_id, i.created_at, i.updated_at, i.teslimat_elden, i.teslimat_kargo,
            k.yol AS kat_yol
       FROM ilanlar i LEFT JOIN kategoriler k ON k.id = i.kategori_id
      WHERE i.user_id = $1
      ORDER BY i.created_at DESC, i.id DESC
      LIMIT $2`, [userId, MAX_ILAN]);
  if (!ilanlar.length) return [];
  const ids = ilanlar.map((r) => r.id);
  const katIds = [...new Set(ilanlar.flatMap((r) => (r.kat_yol && r.kat_yol.length ? r.kat_yol : (r.kategori_id ? [r.kategori_id] : []))))];
  const [{ rows: katlar }, { rows: ozler }, { rows: fotolar }] = await Promise.all([
    pool.query('SELECT id, ad, ceviriler FROM kategoriler WHERE id = ANY($1)', [katIds]),
    pool.query(`SELECT v.ilan_id, t.etiket, t.ceviriler, v.deger, t.sira
                  FROM ilan_ozellik_degerleri v JOIN kategori_ozellik_tanimlari t ON t.id = v.tanim_id
                 WHERE v.ilan_id = ANY($1) ORDER BY v.ilan_id, t.sira, t.id`, [ids]),
    pool.query(`SELECT ilan_id, url FROM ilan_fotograflar WHERE ilan_id = ANY($1) ORDER BY ilan_id, ana_foto DESC NULLS LAST, sira, id`, [ids]),
  ]);
  const kat = new Map(katlar.map((k) => [k.id, k]));
  const ceviri = (o, tr) => (dil !== 'tr' && o && typeof o[dil] === 'string' && o[dil].trim()) ? o[dil].trim() : tr;
  const ozMap = new Map(); for (const o of ozler) { if (!ozMap.has(o.ilan_id)) ozMap.set(o.ilan_id, []); ozMap.get(o.ilan_id).push(o); }
  const fotoMap = new Map(); for (const f of fotolar) { if (!fotoMap.has(f.ilan_id)) fotoMap.set(f.ilan_id, []); fotoMap.get(f.ilan_id).push(f.url); }

  return ilanlar.map((r) => {
    const yol = (r.kat_yol && r.kat_yol.length ? r.kat_yol : (r.kategori_id ? [r.kategori_id] : [])).map((id) => kat.get(id)).filter(Boolean);
    return {
      _id: r.id,
      ilan_no: r.ilan_numarasi ? String(r.ilan_numarasi) : (r.ilan_no ? String(r.ilan_no) : null),
      baslik: r.baslik,
      aciklama: r.aciklama || '',
      fiyat: r.fiyat != null ? Number(r.fiyat) : null,
      para_birimi: 'TRY',
      kategori_yolu: yol.map((k) => k.ad),
      kategori_yolu_dil: dil !== 'tr' ? yol.map((k) => ceviri(k.ceviriler, k.ad)) : undefined,
      ozellikler: (ozMap.get(r.id) || []).map((o) => ({ ad: o.etiket, ad_dil: dil !== 'tr' ? ceviri(o.ceviriler, o.etiket) : undefined, deger: o.deger })),
      urun_durumu: URUN_DURUMU[r.durum] || r.durum || null,
      urun_durumu_kod: r.durum || null,
      il: r.sehir || null,
      ilce: r.ilce || null,
      teslimat: { elden: !!r.teslimat_elden, kargo: !!r.teslimat_kargo },
      olusturma_tarihi: r.created_at ? new Date(r.created_at).toISOString() : null,
      guncelleme_tarihi: r.updated_at ? new Date(r.updated_at).toISOString() : null,
      durum: durumMetni(r.ilan_durum, r.yayin_durum),
      durum_kod: { ilan: r.ilan_durum, yayin: r.yayin_durum },
      _fotolar: (fotoMap.get(r.id) || []).slice(0, MAX_FOTO_JE_ILAN),
    };
  });
}

/** Den Export bauen (läuft im Hintergrund nach POST). Rückgabe: Zähler. */
async function olustur(isId, userId, dil) {
  const t0 = Date.now();
  fs.mkdirSync(DIZIN(), { recursive: true, mode: 0o700 });
  const dosya = `ilanlar-${isId}-${crypto.randomBytes(8).toString('hex')}.zip`;
  const tam = path.join(DIZIN(), dosya);
  const zip = new ZipYazici(tam);
  let fotoSay = 0; let eksik = 0;
  try {
    const liste = await verilerOku(userId, dil);
    const json = []; const csv = [];
    const kullanilan = new Set();
    for (const ilan of liste) {
      let klasor = `ilanlar/${dosyaAdi(`${ilan.ilan_no || ilan._id}-${ilan.baslik}`)}`;
      while (kullanilan.has(klasor)) klasor += '_';
      kullanilan.add(klasor);
      const fotoKayit = [];
      let n = 0;
      for (const url of ilan._fotolar) {
        const buyuk = yerelDosya(url);
        if (!buyuk) { eksik++; continue; }
        n++;
        const ad = `foto-${String(n).padStart(2, '0')}`;
        const kayit = { dosya: `${klasor}/${ad}.jpg`, filigran: true, filigransiz_dosya: null };
        try { zip.ekle(kayit.dosya, await jpeg(buyuk)); fotoSay++; } catch { eksik++; n--; continue; }
        const kucuk = yerelDosya(kucukUrl(url));
        if (kucuk) {
          try { const ad2 = `${klasor}/${ad}-filigransiz.jpg`; zip.ekle(ad2, await jpeg(kucuk)); kayit.filigransiz_dosya = ad2; } catch { /* nur die große Fassung */ }
        }
        fotoKayit.push(kayit);
      }
      const { _id, _fotolar, ...temiz } = ilan;
      // Fix 22.1: Ordner gibt es nur, wenn Fotos darin liegen
      const satir = { ...temiz, klasor: fotoKayit.length ? klasor : null, fotograflar: fotoKayit };
      json.push(satir);
      csv.push([
        satir.ilan_no, satir.baslik, satir.aciklama, satir.fiyat != null ? satir.fiyat.toFixed(2) : '', satir.para_birimi,
        satir.kategori_yolu.join(' > '), satir.ozellikler.map((o) => `${o.ad}: ${o.deger}`).join(' | '), satir.urun_durumu || '',
        satir.il || '', satir.ilce || '', satir.olusturma_tarihi || '', satir.guncelleme_tarihi || '', satir.durum,
        fotoKayit.length, satir.klasor || '',
      ].map(csvAlan).join(';'));
    }
    const kopf = ['ilan_no', 'baslik', 'aciklama', 'fiyat', 'para_birimi', 'kategori_yolu', 'ozellikler', 'urun_durumu',
      'il', 'ilce', 'olusturma_tarihi', 'guncelleme_tarihi', 'durum', 'foto_sayisi', 'klasor'].join(';');
    zip.ekle('ilanlar.csv', '\ufeff' + [kopf, ...csv].join('\r\n') + '\r\n', { sikistir: true });
    zip.ekle('ilanlar.json', JSON.stringify({
      kaynak: 'kapbeni.com',
      olusturma: new Date().toISOString(),
      aciklama: 'Kap Beni hesabınızdaki ilanların kopyası. Fotoğraflar: foto-NN.jpg (1200 px, Kap Beni filigranlı), foto-NN-filigransiz.jpg (480 px, filigransız). Kap Beni orijinal yüklemeleri saklamaz.',
      ilan_sayisi: json.length,
      ilanlar: json,
    }, null, 2), { sikistir: true });
    const boyut = zip.bitir();
    return { dosya, ilanSay: json.length, fotoSay, eksik, boyut, ms: Date.now() - t0 };
  } catch (e) {
    zip.iptal();
    try { fs.unlinkSync(tam); } catch { /* egal */ }
    throw e;
  }
}

/** Auftrag anlegen (Rate-Limit prüfen) und im Hintergrund bauen.
 *  Rückgabe { id, durum, url }: url enthält das Zufalls-Token (in der DB nur SHA-256). Der Link liefert
 *  die Datei, sobald der Auftrag „hazir“ ist, bis GECERLILIK_DK Minuten danach. */
async function baslat(user, { dil = 'tr', kaynak = 'web', ip = null, userAgent = null } = {}) {
  await temizle().catch(() => {});
  const token = crypto.randomBytes(32).toString('base64url');
  const url = `/api/ilan-disa-aktarim/indir/${token}`;
  // Laufender Auftrag → denselben zurückgeben, mit neuem Token (Doppelklick, App-Neustart)
  const { rows: lauf } = await pool.query(
    `UPDATE ilan_disa_aktarim SET token_hash=$3
      WHERE id = (SELECT id FROM ilan_disa_aktarim WHERE user_id=$1 AND durum='hazirlaniyor'
                   AND created_at > now() - make_interval(mins => $2) ORDER BY id DESC LIMIT 1)
      RETURNING id`, [user.id, HATA_SURE_DK, sha(token)]);
  if (lauf[0]) return { id: Number(lauf[0].id), durum: 'hazirlaniyor', url };
  const { rows: say } = await pool.query(
    `SELECT count(*)::int n, min(created_at) ilk FROM ilan_disa_aktarim WHERE user_id=$1 AND created_at > now() - interval '24 hours'`, [user.id]);
  if (say[0].n >= LIMIT_GUN) {
    const tekrar = new Date(new Date(say[0].ilk).getTime() + 24 * 3600e3);
    const e = new Error('limit'); e.kod = 'disa_aktarim_limit'; e.tekrar = tekrar.toISOString(); throw e;
  }
  const { rows } = await pool.query(
    `INSERT INTO ilan_disa_aktarim(user_id, kaynak, token_hash) VALUES($1,$2,$3) RETURNING id`,
    [user.id, kaynak === 'app' ? 'app' : 'web', sha(token)]);
  const id = Number(rows[0].id);
  setImmediate(() => { calistir(id, user, dil, ip, userAgent).catch(() => {}); });
  return { id, durum: 'hazirlaniyor', url };
}

async function calistir(id, user, dil, ip, userAgent) {
  try {
    const r = await olustur(id, user.id, dil);
    await pool.query(
      `UPDATE ilan_disa_aktarim SET durum='hazir', dosya=$2, ilan_sayisi=$3, foto_sayisi=$4, boyut=$5,
              hazir_at=now(), son_gecerlilik=now() + make_interval(mins => $6) WHERE id=$1`,
      [id, r.dosya, r.ilanSay, r.fotoSay, r.boyut, GECERLILIK_DK]);
    await require('./sistemLog').yaz({
      olay: 'ilan.disa_aktarim', modul: 'ilanlar', aksiyon: 'olustur', hedefTip: 'user', hedefId: user.id,
      hedefOzet: user.musteri_no || null,
      sonraki: { is_id: id, ilan_sayisi: r.ilanSay, foto_sayisi: r.fotoSay, eksik_foto: r.eksik, boyut_kb: Math.round(r.boyut / 1024), sure_ms: r.ms },
      yontem: 'MUSTERI', kaynak: 'ilan_disa_aktarim', ip, userAgent,
    });
  } catch (e) {
    console.error('[ilanDisaAktarim]', id, e.message);
    await pool.query(`UPDATE ilan_disa_aktarim SET durum='hata', hata=$2 WHERE id=$1`, [id, String(e.message || e).slice(0, 200)]).catch(() => {});
  }
}

/** Status eines eigenen Auftrags (ohne Token). */
async function durum(userId, id) {
  const { rows } = await pool.query(
    `SELECT id, durum, ilan_sayisi, foto_sayisi, boyut, son_gecerlilik, created_at FROM ilan_disa_aktarim WHERE id=$1 AND user_id=$2`, [id, userId]);
  const r = rows[0];
  if (!r) return null;
  let d = r.durum;
  if (d === 'hazirlaniyor' && Date.now() - new Date(r.created_at).getTime() > HATA_SURE_DK * 60e3) d = 'hata';
  if (d === 'hazir' && (!r.son_gecerlilik || new Date(r.son_gecerlilik) <= new Date())) d = 'silindi';
  const cevap = { id: Number(r.id), durum: d };
  if (d === 'hazir') Object.assign(cevap, {
    son_gecerlilik: new Date(r.son_gecerlilik).toISOString(),
    ilan_sayisi: r.ilan_sayisi, foto_sayisi: r.foto_sayisi, boyut: Number(r.boyut),
  });
  return cevap;
}

/** Download-Datei zu einem Token (ohne Anmeldung). null = ungültig/abgelaufen, { bekliyor:true } = noch im Bau. */
async function indirBul(token) {
  if (!token || !/^[A-Za-z0-9_-]{30,60}$/.test(token)) return null;
  const { rows } = await pool.query(
    `SELECT id, user_id, durum, dosya, son_gecerlilik, silindi_at, indirildi_at, created_at FROM ilan_disa_aktarim WHERE token_hash=$1`, [sha(token)]);
  const r = rows[0];
  if (!r || r.silindi_at) return null;
  if (r.durum === 'hazirlaniyor' && Date.now() - new Date(r.created_at).getTime() < HATA_SURE_DK * 60e3) return { bekliyor: true };
  if (r.durum !== 'hazir' || !r.dosya || !r.son_gecerlilik || new Date(r.son_gecerlilik) <= new Date()) return null;
  const tam = path.join(DIZIN(), path.basename(r.dosya));
  if (!fs.existsSync(tam)) return null;
  return { id: Number(r.id), userId: r.user_id, tam, boyut: fs.statSync(tam).size, ilkKez: !r.indirildi_at };
}

async function indirildi(id) {
  await pool.query('UPDATE ilan_disa_aktarim SET indirildi_at=COALESCE(indirildi_at, now()) WHERE id=$1', [id]);
}

/** Abgelaufene Dateien löschen, hängengebliebene Aufträge beenden. Wirft nie. */
async function temizle() {
  try {
    await pool.query(`UPDATE ilan_disa_aktarim SET durum='hata', hata='zaman_asimi'
                       WHERE durum='hazirlaniyor' AND created_at < now() - make_interval(mins => $1)`, [HATA_SURE_DK]);
    const { rows } = await pool.query(
      `SELECT id, dosya FROM ilan_disa_aktarim
        WHERE silindi_at IS NULL AND (durum='hata' OR (durum='hazir' AND son_gecerlilik <= now()))`);
    for (const r of rows) {
      if (r.dosya) { try { fs.unlinkSync(path.join(DIZIN(), path.basename(r.dosya))); } catch { /* schon weg */ } }
      await pool.query(`UPDATE ilan_disa_aktarim SET silindi_at=now(), token_hash=NULL,
                               durum=CASE WHEN durum='hazir' THEN 'silindi' ELSE durum END WHERE id=$1`, [r.id]);
    }
    // Waisen (Datei ohne offenen Auftrag, z. B. nach Absturz beim Bauen) älter als 1 h
    let dateien = []; try { dateien = fs.readdirSync(DIZIN()); } catch { /* Ordner fehlt noch */ }
    if (dateien.length) {
      const { rows: offen } = await pool.query(`SELECT dosya FROM ilan_disa_aktarim WHERE silindi_at IS NULL AND dosya IS NOT NULL`);
      const behalten = new Set(offen.map((o) => o.dosya));
      for (const d of dateien) {
        const p = path.join(DIZIN(), d);
        try { if (!behalten.has(d) && Date.now() - fs.statSync(p).mtimeMs > 3600e3) fs.unlinkSync(p); } catch { /* egal */ }
      }
    }
    return rows.length;
  } catch (e) { console.error('[ilanDisaAktarim.temizle]', e.message); return 0; }
}

let _zamanlayici = null;
function zamanlayiciBaslat() {
  if (_zamanlayici) return;
  _zamanlayici = setInterval(() => { temizle(); }, 60e3);
  _zamanlayici.unref();
  setTimeout(() => { temizle(); }, 5e3).unref();
}

module.exports = { baslat, durum, indirBul, indirildi, temizle, zamanlayiciBaslat, verilerOku, olustur, csvAlan, dosyaAdi,
  LIMIT_GUN, GECERLILIK_DK, DIZIN };
