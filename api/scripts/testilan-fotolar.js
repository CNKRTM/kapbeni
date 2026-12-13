#!/usr/bin/env node
// ════════════════════════════════════════════════════════════════════════════
//  Test-İlanlar der Testkunden bekommen Produkt-Titel und Bild (08-F, 02.12.2026; Bild seit Fix 25 eigenes ÖRNEK-Bild)
//
//    node api/scripts/testilan-fotolar.js            Trockenlauf (zeigt nur an)
//    node api/scripts/testilan-fotolar.js --uygula   ausführen (idempotent)
//
//  - Betrifft nur die 29 Seed-İlanlar mit generierten Platzhaltern („TEST VERİSİ · Görsel“) der Testkunden
//    aus seed-testkunden.js (users.test_verisi=true, nie users.id=1). Gefunden über E-Mail + alter oder neuer Titel.
//  - Jedes İlan wird zu dem Produkt auf dem Foto (Titel, Kategorie, Preis als Musterwert, Zustand, Marke),
//    bekommt ilanlar.test_verisi=true (Etikett „Örnek“) und genau ein eigenes „ÖRNEK“-Bild aus
//    lib/ornekGorsel.js (Fix 25: keine fremden Fotos, kein Download). Bildkette wie beim normalen Upload:
//    lib/bild.js bildVarianten() mit den Medya-Einstellungen (Skalieren, Wasserzeichen, _lg/_sm-WebP),
//    Protokoll in medya_isleri. Die Konten 1, 547 und 548 (ornekGorsel.KORUNAN) werden nie angefasst.
//  - Alte Platzhalterdateien werden nach dem COMMIT entfernt; Meili-Sync je İlan.
//  - Seed-Nachrichten, Ereignis-Titel und das TV-Gebot werden an die neuen Produkte angeglichen.
//  - Ein frischer Seed (seed-testkunden.js) legt dieselben İlanlar gleich mit ÖRNEK-Bildern an.
// ════════════════════════════════════════════════════════════════════════════
require('dotenv').config({ path: '/etc/kapbeni.env' });
const fs = require('fs');
const path = require('path');
const { query, pool } = require('../src/db/pool');
const bild = require('../src/lib/bild');
const medyaAyar = require('../src/lib/medyaAyar');
const { tanimlarGetir } = require('../src/lib/ozellik');

const UYGULA = process.argv.includes('--uygula');
const ornekGorsel = require('../src/lib/ornekGorsel');
const KORUNAN = ornekGorsel.KORUNAN;
const UP = path.join(process.env.UPLOAD_DIR || '/var/www/kapbeni/uploads', 'ilanlar');
const D = '@test.kapbeni.com';
// Index 8 liegt außerhalb der normalen Plätze 0–7 → neuer Dateiname, kein Browser-Cache des Platzhalters
const NR = 8;

const aciklamaYap = (t) => `${t}. Örnek ilan: test verisidir, satışta değildir; fiyat örnektir. ${ornekGorsel.ACIKLAMA_GORSEL}`;

// [E-Mail, alter Titel, neuer Titel, Kategorie-Slug, Preis, Zustand, Motiv (nur Kennung, kein Foto mehr), Marke]
const LISTE = [
  ['ayse.yilmaz', 'IKEA Poäng koltuk', 'Yuva salıncak, bahçe için', 'bahce-mobilyasi', 1200, 'az_kullanilmis', 'schaukel', 'Diğer'],
  ['ayse.yilmaz', 'Chicco bebek arabası', 'Bahçe hamağı, ip örgü', 'bahce-mobilyasi', 2500, 'kullanilmis', 'haengematte', 'Diğer'],
  ['ayse.yilmaz', 'Philips airfryer XL', 'Airfryer XL, yağsız fritöz', 'elektrikli-ev-aletleri', 1650, 'yeni_gibi', 'airfryer', 'Diğer'],
  ['ayse.yilmaz', 'Kışlık mont (M beden)', 'KitchenAid stand mikser', 'elektrikli-ev-aletleri', 9500, 'yeni_gibi', 'kuechenmaschine', 'KitchenAid'],
  ['ayse.yilmaz', 'Bebek oyun halısı', 'Taşınma kolisi, 20 adet', 'ev-gerecler', 400, 'az_kullanilmis', 'karton', 'Diğer'],
  ['mehmet.demir', 'iPhone 15 Pro 256GB sıfır', 'Powerbank 20.000 mAh, sıfır', 'sarj-cihazi', 900, 'sifir', 'powerbank2', 'Diğer'],
  ['mehmet.demir', 'Samsung Galaxy Tab S9', '24" Full HD monitör', 'monitor', 3200, 'kullanilmis', 'monitor', 'Diğer'],
  ['satis.kayaelektronik', 'Lenovo ThinkPad T14 (yenilenmiş)', '15,6" dizüstü bilgisayar (yenilenmiş)', 'dizustu-bilgisayar', 18900, 'yeni_gibi', 'laptop', 'Diğer'],
  ['satis.kayaelektronik', 'Logitech MX Master 3S', 'Bose QuietComfort kulaklık', 'tv-goruntu-ses', 5500, 'az_kullanilmis', 'kopfhoerer', 'Bose'],
  ['satis.kayaelektronik', 'PS5 DualSense kol', 'Kablolu oyun kolu (PC)', 'oyuncu-donanimlari', 450, 'sifir', 'gamepad', 'Trust'],
  ['satis.kayaelektronik', 'Apple Watch SE 2', 'Akıllı saat, kare kasa', 'giyilebilir-teknoloji', 2200, 'sifir', 'smartwatch', 'Diğer'],
  ['satis.kayaelektronik', 'Samsung 55" QLED TV', '32" LCD televizyon', 'televizyon', 6500, 'kullanilmis', 'tv', 'Diğer'],
  ['satis.kayaelektronik', 'Canon EOS 250D kit', 'Sony kablosuz kulaklık', 'bluetooth-kulaklik', 1300, 'sifir', 'kopfhoerer2', 'Sony'],
  ['satis.kayaelektronik', 'Xiaomi robot süpürge', 'Robot süpürge', 'elektrikli-ev-aletleri', 7400, 'sifir', 'saugroboter', 'Diğer'],
  ['satis.kayaelektronik', 'iPad 10. nesil 64GB', 'Powerbank, 4 çıkışlı hızlı şarj', 'sarj-cihazi', 1100, 'sifir', 'powerbank', 'Diğer'],
  ['satis.kayaelektronik', 'JBL Flip 6 hoparlör', 'JBL Charge Bluetooth hoparlör', 'hoparlor-ev-sinema', 3300, 'az_kullanilmis', 'lautsprecher', 'JBL'],
  ['zeynep.arslan', 'Dağ bisikleti 27.5"', 'Elektrikli bisiklet', 'elektrikli-bisiklet', 24000, 'kullanilmis', 'ebike', 'Diğer'],
  ['zeynep.arslan', 'Yoga matı ve blok seti', 'Kamp çadırı, 2 kişilik', 'doga-sporlari', 1800, 'yeni_gibi', 'zelt', 'Diğer'],
  ['emre.celik', 'Akustik gitar Yamaha F310', 'Panasonic akülü matkap', 'elektrikli-el-aletleri', 3900, 'az_kullanilmis', 'schrauber', 'Panasonic'],
  ['emre.celik', 'Harry Potter seti (7 kitap)', 'Büyük boy kargo poşeti, 10 adet', 'ev-gerecler', 150, 'sifir', 'karton2', 'Diğer'],
  ['emre.celik', 'Matkap seti Bosch', 'Makita şarj cihazı (arızalı, parça için)', 'elektrikli-el-aletleri', 250, 'kullanilmis', 'ladegeraet', 'Makita'],
  ['info.denizoto', 'Fren balatası seti (ön)', 'Akü 72Ah (Rombat EFB)', 'oto-yedek-parca', 3100, 'sifir', 'akku', 'Diğer'],
  ['info.denizoto', '17" alüminyum jant takımı', 'DeWalt avuç taşlama', 'elektrikli-el-aletleri', 1900, 'kullanilmis', 'flex', 'DeWalt'],
  ['info.denizoto', 'Oto teyp Android 9"', 'Makita akülü darbeli tornavida', 'elektrikli-el-aletleri', 3400, 'az_kullanilmis', 'makita', 'Makita'],
  ['info.denizoto', 'Motosiklet kaskı LS2', 'Elektrikli scooter', 'paten-kaykay', 8500, 'kullanilmis', 'scooter', 'Diğer'],
  ['burak.sahin', 'Garantili MacBook Pro M3', 'Garantili UE Boom hoparlör, 2 adet', 'hoparlor-ev-sinema', 1500, 'sifir', 'lautsprecher2', 'Ultimate Ears'],
  ['elif.koc', 'Kahve makinesi DeLonghi', 'Espresso makinesi (Lelit)', 'elektrikli-ev-aletleri', 12500, 'yeni_gibi', 'espresso', 'Lelit'],
  ['elif.koc', 'Masa lambası (retro)', 'Elektrikli çim biçme makinesi', 'bahce-makinesi', 3600, 'kullanilmis', 'rasenmaeher', 'Diğer'],
  ['elif.koc', 'Saksı ve bahçe seti', 'Ahşap meyve kasası, 10 adet', 'bahce-dekorasyonu', 350, 'kullanilmis', 'kisten', 'Diğer'],
];

// Seed-Nachrichten, die das alte Produkt nennen [alt, neu]
const MESAJ = [
  ['Merhaba, koltuk hâlâ satılık mı?', 'Merhaba, salıncak hâlâ satılık mı?'],
  ['ThinkPad\'in pil sağlığı nedir?', 'Laptopun pil sağlığı nedir?'],
  ['Tablet için 2.800 olur mu?', 'Monitör için 2.800 olur mu?'],
  ['Balata Corolla 2018\'e uyar mı?', 'Akü Corolla 2018\'e uyar mı?'],
  ['MacBook neden bu kadar ucuz?', 'Hoparlörler neden bu kadar ucuz?'],
];

async function kategorie(slug) {
  const r = (await query('SELECT id FROM kategoriler WHERE slug=$1', [slug])).rows[0];
  if (!r) throw new Error('Kategorie fehlt: ' + slug);
  return r.id;
}

async function eins([mail, alt, titel, slug, fiyat, durum, foto, marka]) {
  const u = (await query('SELECT id FROM users WHERE lower(email)=$1 AND test_verisi=true AND id <> ALL($2::int[])', [mail + D, KORUNAN])).rows[0];
  if (!u) return console.log(`- ${mail}: Testkonto fehlt, übersprungen`);
  const il = (await query('SELECT id, uuid, baslik, ilan_durum FROM ilanlar WHERE user_id=$1 AND baslik = ANY($2::text[]) ORDER BY id LIMIT 1', [u.id, [alt, titel]])).rows[0];
  if (!il) return console.log(`- ${mail}: „${alt}“ nicht gefunden, übersprungen`);
  const katId = await kategorie(slug);
  console.log(`${UYGULA ? '+' : '?'} ${il.id} [${il.ilan_durum}] „${il.baslik}“ → „${titel}“ (${slug}, ${fiyat} TL, ÖRNEK-Bild ${foto})`);
  if (!UYGULA) return;

  const v = await bild.bildVarianten(await ornekGorsel.musterbild(titel, 0, il.id), await medyaAyar.bildAyar());
  // Örnek-Namensregel <uuid>_ornek<n>_lg.webp
  const basis = `${il.uuid}_ornek${NR}`;
  const mTanim = (await tanimlarGetir(katId)).find((t) => t.alan_adi === 'marka');
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    await c.query(`UPDATE ilanlar SET baslik=$3, aciklama=$4, fiyat=$5, durum=$6, kategori_id=$7, test_verisi=true, updated_at=now()
      WHERE id=$1 AND user_id=$2`, [il.id, u.id, titel, aciklamaYap(titel), fiyat, durum, katId]);
    // Merkmale gehörten zur alten Kategorie (Seed setzte nur die Marke)
    await c.query('DELETE FROM ilan_ozellik_degerleri WHERE ilan_id=$1', [il.id]);
    if (mTanim) await c.query('INSERT INTO ilan_ozellik_degerleri(ilan_id,tanim_id,deger) VALUES($1,$2,$3)', [il.id, mTanim.id, marka]);
    await c.query('DELETE FROM ilan_fotograflar WHERE ilan_id=$1', [il.id]);
    await c.query('INSERT INTO ilan_fotograflar(ilan_id,url,sira,ana_foto) VALUES($1,$2,0,true)', [il.id, `/uploads/ilanlar/${basis}_lg.webp`]);
    // Titel in der Kundenakte (Ereignisse dieses İlan) nachziehen
    await c.query(`UPDATE musteri_olaylari SET detay = jsonb_set(detay::jsonb, '{baslik}', to_jsonb($3::text))
      WHERE user_id=$1 AND hedef_tip='ilan' AND hedef_id=$2 AND detay::jsonb ? 'baslik'`, [u.id, String(il.uuid), titel]);
    await c.query('COMMIT');
  } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
  // Dateien erst nach dem COMMIT: neue schreiben, alte Platzhalter (<uuid>_n_lg/_sm.webp) entfernen
  fs.writeFileSync(path.join(UP, `${basis}_lg.webp`), v.lg);
  fs.writeFileSync(path.join(UP, `${basis}_sm.webp`), v.sm);
  for (const f of fs.readdirSync(UP)) if (f.startsWith(il.uuid + '_') && !f.startsWith(basis + '_')) fs.rmSync(path.join(UP, f), { force: true });
  await medyaAyar.bildProtokoll(u.id, il, [v]).catch(() => {});
  await require('../src/lib/meiliSync').syncListing(String(il.uuid)).catch(() => {});
}

async function nachziehen() {
  const test = (await query('SELECT id FROM users WHERE test_verisi=true AND id <> ALL($1::int[])', [KORUNAN])).rows.map((r) => r.id);
  for (const [alt, neu] of MESAJ) {
    const r = UYGULA ? await query(`UPDATE mesajlar SET metin=$2 WHERE metin=$1 AND gonderen_id = ANY($3::int[])`, [alt, neu, test])
      : await query('SELECT 1 FROM mesajlar WHERE metin=$1 AND gonderen_id = ANY($2::int[])', [alt, test]);
    console.log(`${UYGULA ? '~' : '?'} Nachricht „${alt}“ → „${neu}“: ${r.rowCount}`);
  }
  // Gebot auf den Fernseher passt zum neuen Musterpreis (6.500 statt 21.500)
  const tv = UYGULA ? await query(`UPDATE teklifler t SET teklif_fiyat=6000 FROM ilanlar i, users u WHERE t.ilan_id=i.id AND i.user_id=u.id
      AND u.test_verisi AND u.id <> ALL($1::int[]) AND i.baslik='32" LCD televizyon' AND t.teklif_fiyat=20000`, [KORUNAN]) : { rowCount: '-' };
  console.log(`~ Teklif TV 20.000 → 6.000: ${tv.rowCount}`);
}

(async () => {
  try {
    for (const e of LISTE) await eins(e);
    await nachziehen();
    console.log(UYGULA ? 'Fertig.' : 'Trockenlauf – mit --uygula ausführen.');
  } catch (e) { console.error('FEHLER:', e.message); process.exitCode = 1; }
  finally { await pool.end().catch(() => {}); setTimeout(() => process.exit(), 300).unref(); }
})();
