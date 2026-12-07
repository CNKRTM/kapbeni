// ════════════════════════════════════════════════════════════════════════════
//  Örnek-İlanlar für den Süper-Bereich (Stufe D3, 07, 02.12.2026)
//    node api/scripts/ornek-ilanlar.js <fotoordner>   legt 8 Muster-İlanlar an (vorher alte Örnek entfernen)
//    node api/scripts/ornek-ilanlar.js --sil          entfernt alle Örnek-İlanlar samt Dateien und Suchindex
//
//  Regeln:
//  - Eigentümer ist NUR das Testkonto users.id=15 (test_verisi=true). Für users.id=1 wird nie ein Token erzeugt.
//  - Angelegt wird über den normalen Weg POST /api/ilanlar (Multipart, Fotos → lib/bild.js, Medya-Protokoll,
//    Merkmalsprüfung), danach ilanlar.test_verisi=true (Etikett „Örnek“) und boost_type='super'
//    (dieselbe Spalte, die GET /api/ilanlar/boosted liest). Seit Sitzung 21 mit boost_bitis = jetzt + 30 Tage
//    (Süper gilt nur mit Enddatum); vorher blieb boost_kalan_gun NULL → der Boost-Cron
//    (lib/cron.js) zählt nicht herunter. Das normale Ablaufdatum gilt weiter (erneut ausführen = erneuern).
//  - Testkonto ohne T.C. bekommt für die Dauer des Laufs einen Platzhalter (kein Klartext, kein echter HMAC),
//    danach wird der vorige Zustand wiederhergestellt.
//  - Preise sind Beispielwerte; jede Beschreibung sagt, dass es eine Örnek-Anzeige ist.
//  - Fotos: Entwurf-A-Fotos (docs/ui_entwurf/assets/foto), Dateinamen unten.
//  - API-Ziel: ORNEK_API (Standard http://127.0.0.1:3001/api), z. B. 3911 für die Testinstanz.
// ════════════════════════════════════════════════════════════════════════════
require('dotenv').config({ path: '/etc/kapbeni.env' });
const fs = require('fs');
const path = require('path');
const jwt = require('jsonwebtoken');
const { Pool } = require('pg');

const TESTKONTO = 15;
const BASIS = process.env.ORNEK_API || 'http://127.0.0.1:3001/api';
const UPLOAD = path.join(process.env.UPLOAD_DIR || '/var/www/kapbeni/uploads', 'ilanlar');
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
const HINWEIS = '\n\nÖrnek ilan: Bu ilan sitenin görünümünü göstermek için eklenmiş test verisidir, satışta değildir. Fiyat ve bilgiler örnektir.';

// alan_adi → Wert; die tanim_id wird je Kategorie über GET /ilanlar/ozellikler/:id aufgelöst.
const ORNEK = [
  { kat: 469, baslik: 'Havuzlu müstakil villa, 4+1, bahçeli', fiyat: 18500000, pazarlik: true, durum: '', sehir: 'Muğla', ilce: 'Bodrum',
    aciklama: 'Özel havuzlu, geniş bahçeli müstakil villa. Açık mutfak, şömine, kapalı otopark.',
    foto: ['u1564013799919-ab600027ffc6.jpg', 'u1600596542815-ffad4c1539a9.jpg', 'u1600585154340-be6161a56a0c.jpg'],
    oz: { ilan_tipi: 'Satılık', m2_brut: 320, m2_net: 260, oda_sayisi: '4+1', bina_yasi: '5', bulundugu_kat: 'Bahçe katı', kat_sayisi: 2,
      banyo_sayisi: '3', isitma: 'Yerden ısıtma', esyali: 'Hayır', site_icerisinde: 'Hayır', aidat: 0, krediye_uygun: 'Evet',
      tapu_durumu: 'Müstakil tapulu', kimden: 'Sahibinden' } },
  { kat: 466, baslik: 'Kiralık 2+1 daire, metroya yakın', fiyat: 32000, pazarlik: false, durum: '', sehir: 'İstanbul', ilce: 'Kadıköy',
    aciklama: 'Aydınlık, bakımlı 2+1 daire. Metroya ve çarşıya yürüme mesafesinde.',
    foto: ['u1560448204-e02f11c3d0e2.jpg', 'u1502672260266-1c1ef2d93688.jpg', 'u1513694203232-719a280e022f.jpg'],
    oz: { ilan_tipi: 'Kiralık', m2_brut: 105, m2_net: 90, oda_sayisi: '2+1', bina_yasi: '10', bulundugu_kat: '3', kat_sayisi: 6,
      banyo_sayisi: '1', isitma: 'Kombi (doğalgaz)', esyali: 'Hayır', site_icerisinde: 'Hayır', aidat: 750, krediye_uygun: 'Bilmiyorum',
      tapu_durumu: 'Kat mülkiyetli', kimden: 'Sahibinden', depozito: 64000, aylik_kira: 32000 } },
  { kat: 514, baslik: 'Kiralık karavan, 4 kişilik, tam donanımlı', fiyat: 4500, pazarlik: false, durum: '', sehir: 'İzmir', ilce: 'Urla',
    aciklama: 'Mutfak, duş ve yatak bölümü olan 4 kişilik karavan. Teslim öncesi temizlenir.',
    foto: ['u1527786356703-4b100091cd2c.jpg'],
    oz: { fiyat_birimi: 'Günlük', kapasite: 4, min_sure: '3 gün', surucu: 'Sürücüsüz', teslim: 'Benim adresimden alınır', depozito: 15000 } },
  { kat: 563, baslik: 'Üç kişilik kanepe, fabrikadan toptan', fiyat: 14500, pazarlik: false, durum: '', sehir: 'Kayseri', ilce: 'Melikgazi',
    aciklama: 'Kendi atölyemizde üretilen üç kişilik kanepe. Kumaş ve renk seçenekleri için mesaj atın.',
    foto: ['u1555041469-a586c61ea9bc.jpg', 'u1524758631624-e2822e304c36.jpg', 'u1556228453-efd6c1ff04f6.jpg'],
    oz: { min_siparis: 5, satis_birimi: 'Adet', stok_miktari: 40, uretim_yeri: 'Kayseri', urun_durumu: 'Sıfır (yeni üretim)',
      numune: 'Numune gönderilebilir', fason: 'Yapılır', fatura: 'Faturalı', toplu_indirim: '20 adet ve üzeri için fiyat sorun' } },
  { kat: 47, baslik: 'iPhone 13, 128 GB, temiz', fiyat: 21500, pazarlik: true, durum: 'az_kullanilmis', sehir: 'Ankara', ilce: 'Çankaya',
    aciklama: 'Kılıfla kullanıldı, ekranda çizik yok. Şarj aleti ile birlikte.',
    foto: ['u1511707171634-5f897ff02aa9.jpg', 'u1580910051074-3eb694886505.jpg', 'u1556656793-08538906a9f8.jpg'],
    oz: { marka: 'Apple', model: 'iPhone 13', depolama: '128 GB', renk: 'Mavi', garanti: 'Yok', pil_sagligi: 86, kutu_fatura: 'Sadece kutu' } },
  { kat: 16, baslik: 'BMW 3 Serisi 320i, otomatik', fiyat: 1650000, pazarlik: true, durum: 'kullanilmis', sehir: 'Bursa', ilce: 'Nilüfer',
    aciklama: 'Düzenli bakımlı, servis kayıtları mevcut. Ekspertiz için randevu verilir.',
    foto: ['u1502877338535-766e1452684a.jpg', 'u1555215695-3004980ad54e.jpg'],
    oz: { marka: 'BMW', model: '320i', yil: 2019, km: 84000, yakit: 'Benzin', vites: 'Otomatik', renk: 'Mavi', kasa: 'Sedan',
      hasar: 'Var (Boya)', kimden: 'Sahibinden', takas: 'Hayır' } },
  { kat: 87, baslik: 'Dizüstü bilgisayar, 16 GB RAM, 512 GB SSD', fiyat: 27500, pazarlik: false, durum: 'yeni_gibi', sehir: 'İstanbul', ilce: 'Beşiktaş',
    aciklama: 'Ofiste az kullanıldı, pil sağlığı iyi. Orijinal şarj adaptörü ile.',
    foto: ['u1496181133206-80ce9b88a853.jpg', 'u1588872657578-7efd1f1555ed.jpg', 'u1498049794561-7780e7231661.jpg'],
    oz: { marka: 'Lenovo', model: 'ThinkPad' } },
  { kat: 90, baslik: 'Kablosuz kulaklık, gürültü engelleme', fiyat: 4200, pazarlik: true, durum: 'sifir', sehir: 'Antalya', ilce: 'Muratpaşa',
    aciklama: 'Kutusu açılmamış, faturalı. Elden teslim veya kargo.',
    foto: ['u1505740420928-5e560c06d30e.jpg', 'u1585771724684-38269d6639fd.jpg'],
    oz: { marka: 'Sony', model: 'WH-1000XM4' } },
];

async function token() {
  const { rows } = await pool.query('SELECT id, uuid, rol, test_verisi FROM users WHERE id=$1', [TESTKONTO]);
  if (!rows[0] || !rows[0].test_verisi || rows[0].id === 1) throw new Error('Testkonto 15 fehlt oder ist nicht als Test markiert');
  return jwt.sign({ id: rows[0].id, uuid: rows[0].uuid, rol: rows[0].rol, kaynak: 'api', tv: rows[0].token_version || 0 }, process.env.JWT_SECRET, { expiresIn: '15m' });
}

async function tcPlatzhalter() {
  const r = await pool.query(`UPDATE users SET tc_hmac='test-platzhalter-'||id, tc_maske='*********00', tc_dogrulama_durumu='bekliyor', tc_dogrulama_yontemi='test'
    WHERE id=$1 AND test_verisi AND tc_dogrulama_durumu NOT IN ('bekliyor','dogrulandi') RETURNING id`, [TESTKONTO]);
  return async () => { if (r.rowCount) await pool.query(`UPDATE users SET tc_hmac=NULL, tc_maske=NULL, tc_dogrulama_durumu='yok', tc_dogrulama_yontemi=NULL
    WHERE id=$1 AND tc_hmac='test-platzhalter-'||id`, [TESTKONTO]); };
}

async function tanimIds(kat) {
  const r = await fetch(`${BASIS}/ilanlar/ozellikler/${kat}`);
  const d = await r.json();
  const liste = Array.isArray(d) ? d : (d.ozellikler || []);
  return Object.fromEntries(liste.map((t) => [t.alan_adi, t.id]));
}

async function sil() {
  const { rows } = await pool.query('SELECT id, uuid FROM ilanlar WHERE user_id=$1 AND test_verisi', [TESTKONTO]);
  if (!rows.length) { console.log('Keine Örnek-İlanlar vorhanden.'); return 0; }
  const ids = rows.map((r) => r.id), uuids = rows.map((r) => String(r.uuid));
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    await db.query('DELETE FROM medya_isleri WHERE ilan_id = ANY($1::int[])', [ids]);
    // Gebote auf Muster-İlanlar sind gegenstandslos; Belege/Meldungen behalten ihre Zeile ohne Verweis
    // (gleiche Regel wie lib/ilanArsiv.js — die FKs stehen auf NO ACTION).
    await db.query('DELETE FROM teklifler WHERE ilan_id = ANY($1::int[])', [ids]);
    for (const t of ['islemler', 'support_tickets', 'ilan_vitaminler', 'degerlendirmeler', 'odemeler', 'ilan_sikayetler', 'payments'])
      await db.query(`UPDATE ${t} SET ilan_id=NULL WHERE ilan_id = ANY($1::int[])`, [ids]);
    await db.query(`DELETE FROM musteri_olaylari WHERE user_id=$1 AND hedef_tip='ilan' AND hedef_id = ANY($2::text[])`, [TESTKONTO, uuids]);
    // Fotos, Merkmale, Favoriten usw. räumt die DB per CASCADE ab
    await db.query('DELETE FROM ilanlar WHERE id = ANY($1::int[]) AND user_id=$2 AND test_verisi', [ids, TESTKONTO]);
    await db.query('COMMIT');
  } catch (e) { await db.query('ROLLBACK').catch(() => {}); throw e; } finally { db.release(); }
  // Dateien erst nach dem COMMIT (Namensregel <uuid>_…)
  let dateien = 0;
  for (const f of fs.readdirSync(UPLOAD)) if (uuids.some((u) => f.startsWith(u + '_'))) { fs.rmSync(path.join(UPLOAD, f), { force: true }); dateien++; }
  const meiliSync = require('../src/lib/meiliSync');
  for (const u of uuids) await meiliSync.deleteListing(u).catch(() => {});
  console.log(`Entfernt: ${ids.length} Örnek-İlanlar, ${dateien} Dateien, Suchindex bereinigt.`);
  return ids.length;
}

async function anlegen(fotoOrdner) {
  for (const o of ORNEK) for (const f of o.foto) if (!fs.existsSync(path.join(fotoOrdner, f))) throw new Error('Foto fehlt: ' + f);
  await sil();
  const t = await token();
  const zurueck = await tcPlatzhalter();
  const neu = [];
  try {
    for (const o of ORNEK) {
      const ids = await tanimIds(o.kat);
      const oz = {};
      for (const [k, v] of Object.entries(o.oz)) { if (!ids[k]) throw new Error(`Merkmal ${k} fehlt in Kategorie ${o.kat}`); oz[ids[k]] = String(v); }
      const form = new FormData();
      for (const [k, v] of Object.entries({ baslik: o.baslik, aciklama: o.aciklama + HINWEIS, fiyat: String(o.fiyat), durum: o.durum,
        kategori_id: String(o.kat), sehir: o.sehir, ilce: o.ilce, pazarlik: o.pazarlik ? '1' : '0', elden_teslim: '1', kargo_var: o.kat === 16 || o.kat === 469 || o.kat === 466 ? '0' : '1',
        ozellikler: JSON.stringify(oz) })) form.append(k, v);
      for (const f of o.foto) form.append('fotograflar', new Blob([fs.readFileSync(path.join(fotoOrdner, f))], { type: 'image/jpeg' }), f);
      const r = await fetch(`${BASIS}/ilanlar`, { method: 'POST', headers: { Authorization: `Bearer ${t}` }, body: form });
      const d = await r.json().catch(() => ({}));
      if (r.status !== 201) throw new Error(`POST ${o.baslik}: ${r.status} ${d.hata || ''}`);
      neu.push(d.ilan);
      console.log(`+ ${d.ilan.id} ${o.baslik}`);
    }
  } finally { await zurueck(); }
  const ids = neu.map((i) => i.id);
  await pool.query(`UPDATE ilanlar SET test_verisi=true, boost_type='super', boost_bitis=now() + interval '30 days', boost_kalan_gun=30
    WHERE id = ANY($1::int[]) AND user_id=$2`, [ids, TESTKONTO]);
  const meiliSync = require('../src/lib/meiliSync');
  for (const i of neu) await meiliSync.syncListing(String(i.uuid));
  console.log(`Angelegt: ${ids.length} Örnek-İlanlar (test_verisi, boost_type=super), Suchindex aktualisiert.`);
}

(async () => {
  const arg = process.argv[2];
  try {
    if (arg === '--sil') await sil();
    else if (arg) await anlegen(arg);
    else { console.log('Aufruf: node api/scripts/ornek-ilanlar.js <fotoordner> | --sil'); process.exitCode = 2; }
  } catch (e) { console.error('Fehler:', e.message); process.exitCode = 1; }
  finally { await pool.end(); setTimeout(() => process.exit(), 300).unref(); }
})();
