// ════════════════════════════════════════════════════════════════════════════
//  Vitrin: regelkonforme Muster-Slides („Örnek“) + Bereinigung (Stufe C3, 07, 02.12.2026)
//    node api/scripts/seed-vitrin-ornek.js <fotoordner>   legt 5 Örnek-Slides an (idempotent über baslik+ornek),
//                                                         schaltet aktive Slides mit verbotenen Begriffen ab
//    node api/scripts/seed-vitrin-ornek.js --sil          entfernt alle Örnek-Slides samt Bilddateien
//  Texte und Fotos aus dem abgenommenen Entwurf A (docs/ui_entwurf/entwurf-a.html, assets/foto).
//  Bilder: sharp → /uploads/slider/slider_<id>_<zeit>.webp (21:9) und _sm.webp (4:5), wie admin/vitrin.js.
// ════════════════════════════════════════════════════════════════════════════
require('dotenv').config({ path: '/etc/kapbeni.env' });
const path = require('path');
const fs = require('fs');
const sharp = require('sharp');
const { Pool } = require('pg');
const { yasakliBul } = require('../src/lib/yasakliIfadeler');

const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
const ORDNER = path.join(process.env.UPLOAD_DIR || '/var/www/kapbeni/uploads', 'slider');
const ORNEK = [
  { baslik: 'Sıfır mı, ikinci el mi?', alt: 'Bireysel satıcıdan veya galeriden araç ilanlarına göz at, satıcıyla doğrudan yazış.', link: '/kategori/araba', foto: 'u1503376780353-7e6692767b70.jpg' },
  { baslik: 'Yeni evin burada', alt: 'Satılık ve kiralık daire, villa, arsa, işyeri: sahibinden ve kurumsal emlakçıdan.', link: '/kategori/emlak', foto: 'u1600596542815-ffad4c1539a9.jpg' },
  { baslik: 'Güçlü cihaz, uygun fiyat', alt: 'Laptop, konsol, kulaklık: sıfır veya ikinci el.', link: '/kategori/elektronik', foto: 'u1525547719571-a2d4ac8945e2.jpg' },
  { baslik: 'Evine karakter kat', alt: 'Koltuk, berjer, dekorasyon: beğen, kap, senin olsun.', link: '/kategori/ev-yasam', foto: 'u1524758631624-e2822e304c36.jpg' },
  { baslik: 'Yola çıkmaya hazır', alt: 'Bisikletten fitness ekipmanına, sporun her hali.', link: '/kategori/spor-outdoor', foto: 'u1576435728678-68d0fbf94e91.jpg' },
];
const NOT = 'Örnek içerik (Entwurf A, Stufe C3). Gerçek kampanya metniyle değiştirin veya silin.';

function loeschDatei(url) {
  const m = String(url || '').match(/^\/uploads\/slider\/(slider_\d+_\d+)\.webp$/);
  if (m) for (const f of [m[1] + '.webp', m[1] + '_sm.webp']) fs.rmSync(path.join(ORDNER, f), { force: true });
}

async function anlegen(fotoOrdner) {
  fs.mkdirSync(ORDNER, { recursive: true });
  for (const o of ORNEK) if (yasakliBul(o.baslik, o.alt).length) throw new Error('Verbotener Begriff in ' + o.baslik);
  // 1) aktive Slides mit verbotenen Begriffen abschalten (nicht löschen — der Admin kann sie umschreiben)
  const alle = (await pool.query('SELECT id, baslik, alt_baslik, cta_text, aktif FROM hero_slider')).rows;
  for (const s of alle) {
    const y = yasakliBul(s.baslik, s.alt_baslik, s.cta_text);
    if (!y.length || !s.aktif) continue;
    // Nur der Knopftext „Hemen Al“ verletzt die Regel → Text korrigieren statt Slide abschalten
    if (y.length === 1 && y[0] === 'Hemen Al' && !yasakliBul(s.baslik, s.alt_baslik).length) {
      await pool.query("UPDATE hero_slider SET cta_text='Ürünleri Keşfet', guncellendi_at=NOW() WHERE id=$1", [s.id]);
      console.log(`Slide ${s.id}: Knopftext „${s.cta_text}“ → „Ürünleri Keşfet“`);
      continue;
    }
    await pool.query(`UPDATE hero_slider SET aktif=false, guncellendi_at=NOW(),
      aciklama_admin=COALESCE(aciklama_admin||' · ','')||$2 WHERE id=$1`, [s.id, 'Stufe C3 abgeschaltet: ' + y.join(', ')]);
    console.log(`Slide ${s.id} abgeschaltet (${y.join(', ')}): ${s.baslik}`);
  }
  // 2) bestehende Slides nach hinten, Örnek-Slides vorn
  await pool.query('UPDATE hero_slider SET sira=sira+10 WHERE NOT ornek');
  let sira = 1;
  for (const o of ORNEK) {
    const vorh = (await pool.query('SELECT id FROM hero_slider WHERE ornek AND baslik=$1', [o.baslik])).rows[0];
    if (vorh) { await pool.query('UPDATE hero_slider SET sira=$1 WHERE id=$2', [sira++, vorh.id]); console.log('vorhanden:', o.baslik); continue; }
    const quelle = path.join(fotoOrdner, o.foto);
    if (!fs.existsSync(quelle)) throw new Error('Foto fehlt: ' + quelle);
    const r = (await pool.query(`INSERT INTO hero_slider(baslik,alt_baslik,cta_text,cta_link,sira,aktif,ornek,aciklama_admin,guncellendi_at)
      VALUES($1,$2,'İlanları gör',$3,$4,true,true,$5,NOW()) RETURNING id`, [o.baslik, o.alt, o.link, sira++, NOT])).rows[0];
    const roh = fs.readFileSync(quelle);
    const ad = `slider_${r.id}_${Date.now()}`;
    fs.writeFileSync(path.join(ORDNER, ad + '.webp'), await sharp(roh).rotate().resize(1680, 720, { fit: 'cover', position: 'attention' }).webp({ quality: 78 }).toBuffer());
    fs.writeFileSync(path.join(ORDNER, ad + '_sm.webp'), await sharp(roh).rotate().resize(800, 1000, { fit: 'cover', position: 'attention' }).webp({ quality: 74 }).toBuffer());
    await pool.query('UPDATE hero_slider SET gorsel_url=$1 WHERE id=$2', [`/uploads/slider/${ad}.webp`, r.id]);
    console.log('angelegt:', r.id, o.baslik);
  }
}

async function sil() {
  const r = await pool.query('DELETE FROM hero_slider WHERE ornek RETURNING id, gorsel_url');
  r.rows.forEach((x) => loeschDatei(x.gorsel_url));
  console.log('Örnek-Slides entfernt:', r.rowCount);
}

(async () => {
  try {
    const a = process.argv[2];
    if (a === '--sil') await sil();
    else if (a) await anlegen(a);
    else { console.error('Aufruf: seed-vitrin-ornek.js <fotoordner> | --sil'); process.exitCode = 1; }
  } catch (e) { console.error('Fehler:', e.message); process.exitCode = 1; }
  finally { await pool.end(); }
})();
