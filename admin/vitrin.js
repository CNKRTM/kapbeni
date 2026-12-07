// ════════════════════════════════════════════════════════════════════════════
//  Express-Admin: Vitrin / Slider (Stufe C3, 07, 02.12.2026)
//
//  Die Slides erscheinen ganz oben auf der Startseite (components/kb/KbHero.tsx,
//  GET /api/slider). Hier: anlegen, bearbeiten, Bild hochladen (sharp → WebP
//  1680×720 (21:9, Desktop) + _sm 800×1000 (4:5, Handy)), Reihenfolge, An/Aus, Zeitraum, Ziel (Kategorie,
//  İlan ver, alle İlanlar). Texte mit verbotenen Begriffen (lib/yasakliIfadeler.js)
//  lehnt der Server ab — auch beim Wieder-Einschalten alter Slides.
//  Rechte: Modul „vitrin“ (admin/yetki.js), Löschen = sil.
//
//  P1 (07.12.2026): hero_slider ist die EINZIGE Quelle des Sliders (KbHero zeigt genau die aktiven
//  Zeilen in sira-Reihenfolge). Neu je Slide: kategori_slug (Hauptkategorie), etiket (Label, leer =
//  Kategoriename), zweiter Knopf cta2_text/cta2_link und ceviri = Übersetzungen je Sprache
//  {de:{baslik,alt_baslik,etiket,cta_text,cta2_text}, en:…}. Türkisch bleibt in den Spalten (Rückfall).
// ════════════════════════════════════════════════════════════════════════════
const path = require('path');
const fs = require('fs');
const multer = require(path.join(__dirname, '..', 'api', 'node_modules', 'multer'));
const sharp = require(path.join(__dirname, '..', 'api', 'node_modules', 'sharp'));
const { yasakliBul } = require('../api/src/lib/yasakliIfadeler');

const UP = process.env.UPLOAD_DIR || '/var/www/kapbeni/uploads';
const ORDNER = path.join(UP, 'slider');
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024, files: 1 },
  fileFilter: (req, f, cb) => cb(null, ['image/jpeg', 'image/png', 'image/webp'].includes(f.mimetype)) });
const HEX = /^#[0-9a-f]{6}$/i;
const DILLER = ['de', 'en', 'ar', 'ru', 'uk', 'az'];
// Felder je Sprache mit Höchstlänge (Übersetzungen dürfen etwas länger sein als das Türkische)
const CEV_ALAN = { baslik: 120, alt_baslik: 240, etiket: 60, cta_text: 40, cta2_text: 40 };
const SLUG = /^[a-z0-9-]{1,80}$/;
const LINK = /^(\/kategori\/[a-z0-9-]{1,80}(\?[a-z0-9_=&%-]{1,100})?|\/ilan-ver|\/ilanlar)$/i;   // Kategorie optional mit Filter (?kelime=…)

module.exports = function vitrinKur(app, { db, adminAuth, Y, hataYanit }) {
  const q = (sql, p) => db.query(sql, p);
  fs.mkdirSync(ORDNER, { recursive: true });

  // multer-Fehler (zu groß) als 400 statt 500
  const mitBild = (req, res, next) => upload.single('gorsel')(req, res, (e) => {
    if (e) return res.status(400).json({ hata: e.code === 'LIMIT_FILE_SIZE' ? 'Görsel en fazla 8 MB olabilir' : 'Görsel yüklenemedi' });
    next();
  });

  function durum(s) {
    const jetzt = Date.now();
    if (!s.aktif) return 'kapali';
    if (s.baslangic_tarihi && new Date(s.baslangic_tarihi).getTime() > jetzt) return 'planli';
    if (s.bitis_tarihi && new Date(s.bitis_tarihi).getTime() < jetzt) return 'bitti';
    return 'yayinda';
  }

  // Übersetzungen aus dem Formular (JSON-Text oder Objekt) säubern: nur bekannte Sprachen/Felder, leere weg
  function ceviriSaeubern(roh) {
    let o = roh;
    if (typeof o === 'string') { try { o = JSON.parse(o || '{}'); } catch { return { hata: 'Çeviriler okunamadı' }; } }
    if (!o || typeof o !== 'object' || Array.isArray(o)) return { hata: 'Çeviriler okunamadı' };
    const c = {};
    for (const d of DILLER) {
      const v = o[d]; if (!v || typeof v !== 'object') continue;
      const z = {};
      for (const [k, max] of Object.entries(CEV_ALAN)) { const t = String(v[k] ?? '').trim().slice(0, max); if (t) z[k] = t; }
      if (Object.keys(z).length) c[d] = z;
    }
    return { c };
  }
  const cevMetin = (c) => Object.values(c || {}).flatMap((v) => Object.values(v || {}));

  // Eingaben prüfen; liefert {hata} oder {w: Werte}
  function pruefen(b, alt = {}) {
    const t = (k, max) => (b[k] === undefined ? (alt[k] ?? null) : (String(b[k]).trim().slice(0, max) || null));
    const w = {
      baslik: t('baslik', 80), alt_baslik: t('alt_baslik', 160), cta_text: t('cta_text', 30), cta_link: t('cta_link', 100),
      bg_renk_1: t('bg_renk_1', 7), bg_renk_2: t('bg_renk_2', 7), aciklama_admin: t('aciklama_admin', 500),
      baslangic_tarihi: b.baslangic_tarihi === undefined ? alt.baslangic_tarihi ?? null : (b.baslangic_tarihi || null),
      bitis_tarihi: b.bitis_tarihi === undefined ? alt.bitis_tarihi ?? null : (b.bitis_tarihi || null),
      ornek: b.ornek === undefined ? !!alt.ornek : ['true', '1', 'on', true].includes(b.ornek),
      kategori_slug: t('kategori_slug', 80), etiket: t('etiket', 60), cta2_text: t('cta2_text', 30), cta2_link: t('cta2_link', 100),
      ceviri: alt.ceviri || {},
    };
    if (b.ceviri !== undefined) { const r = ceviriSaeubern(b.ceviri); if (r.hata) return { hata: r.hata }; w.ceviri = r.c; }
    if (w.kategori_slug && !SLUG.test(w.kategori_slug)) return { hata: 'Geçersiz kategori' };
    if (w.cta2_link && !LINK.test(w.cta2_link)) return { hata: 'Geçersiz hedef bağlantı (2. düğme)' };
    if (w.cta2_link && !w.cta2_text) return { hata: '2. düğme için metin girin' };
    if (!w.cta2_link) w.cta2_text = null;
    if (!w.baslik) return { hata: 'Başlık zorunludur' };
    if (w.cta_link && !LINK.test(w.cta_link)) return { hata: 'Geçersiz hedef bağlantı' };
    for (const k of ['bg_renk_1', 'bg_renk_2']) if (w[k] && !HEX.test(w[k])) return { hata: 'Renk #RRGGBB biçiminde olmalı' };
    for (const k of ['baslangic_tarihi', 'bitis_tarihi']) if (w[k] && isNaN(new Date(w[k]).getTime())) return { hata: 'Geçersiz tarih' };
    if (w.baslangic_tarihi && w.bitis_tarihi && new Date(w.bitis_tarihi) < new Date(w.baslangic_tarihi)) return { hata: 'Bitiş, başlangıçtan önce olamaz' };
    const yas = yasakliBul(w.baslik, w.alt_baslik, w.cta_text, w.cta2_text, w.etiket, ...cevMetin(w.ceviri));
    if (yas.length) return { hata: 'Bu ifadeler kullanılamaz: ' + yas.join(', '), yasakli: yas };
    return { w };
  }

  async function bildSpeichern(id, file) {
    if (!file) return null;
    let lg, sm;
    try {
      // Desktop 21:9 (wie .kb-slider ab 700 px), Handy 4:5 mit eigenem Bildausschnitt
      lg = await sharp(file.buffer).rotate().resize(1680, 720, { fit: 'cover', position: 'attention' }).webp({ quality: 78 }).toBuffer();
      sm = await sharp(file.buffer).rotate().resize(800, 1000, { fit: 'cover', position: 'attention' }).webp({ quality: 74 }).toBuffer();
    } catch { const e = new Error('Görsel okunamadı'); e.status = 400; throw e; }
    const ad = `slider_${id}_${Date.now()}`;
    fs.writeFileSync(path.join(ORDNER, ad + '.webp'), lg);
    fs.writeFileSync(path.join(ORDNER, ad + '_sm.webp'), sm);
    require('../api/src/lib/medyaDepo').spiegle(`slider/${ad}.webp`, `slider/${ad}_sm.webp`);   // v1.64
    return `/uploads/slider/${ad}.webp`;
  }
  function bildLoeschen(url) {
    const m = String(url || '').match(/^\/uploads\/slider\/(slider_\d+_\d+)\.webp$/);
    if (!m) return;   // nur eigene Dateien, keine fremden Pfade
    for (const f of [m[1] + '.webp', m[1] + '_sm.webp']) fs.rmSync(path.join(ORDNER, f), { force: true });
    require('../api/src/lib/medyaDepo').sil([`slider/${m[1]}.webp`, `slider/${m[1]}_sm.webp`], { yerel: false }).catch(() => {});
  }

  app.get('/admin/api/vitrin', adminAuth, async (req, res) => {
    try {
      const { rows } = await q(`SELECT s.*, COALESCE(a.ad_soyad, a.email) guncelleyen_ad FROM hero_slider s
        LEFT JOIN admin_users a ON a.id=s.guncelleyen ORDER BY s.sira, s.id`);
      const kat = (await q(`SELECT slug, ad, ceviriler, COALESCE(yakinda,false) yakinda FROM kategoriler WHERE ust_id IS NULL ORDER BY sira, ad`)).rows;
      res.json({ slaytlar: rows.map((s) => ({ ...s, durum: durum(s), yasakli: yasakliBul(s.baslik, s.alt_baslik, s.cta_text, s.cta2_text, s.etiket, ...cevMetin(s.ceviri)) })), kategoriler: kat, diller: DILLER });
    } catch (e) { hataYanit(res, e, 'vitrin'); }
  });

  app.post('/admin/api/vitrin', adminAuth, mitBild, async (req, res) => {
    try {
      const p = pruefen(req.body || {});
      if (p.hata) return res.status(400).json(p);
      const w = p.w;
      const sira = (await q('SELECT COALESCE(max(sira),0)+1 s FROM hero_slider')).rows[0].s;
      const aktif = ['true', '1', 'on', true].includes(req.body?.aktif);
      const r = (await q(`INSERT INTO hero_slider(baslik,alt_baslik,cta_text,cta_link,bg_renk_1,bg_renk_2,sira,aktif,baslangic_tarihi,bitis_tarihi,ornek,aciklama_admin,guncelleyen,guncellendi_at,
          kategori_slug,etiket,cta2_text,cta2_link,ceviri)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,NOW(),$14,$15,$16,$17,$18) RETURNING *`,
        [w.baslik, w.alt_baslik, w.cta_text, w.cta_link, w.bg_renk_1, w.bg_renk_2, sira, aktif, w.baslangic_tarihi, w.bitis_tarihi, w.ornek, w.aciklama_admin, req.admin.id,
          w.kategori_slug, w.etiket, w.cta2_text, w.cta2_link, JSON.stringify(w.ceviri)])).rows[0];
      const url = await bildSpeichern(r.id, req.file).catch((e) => { throw e; });
      if (url) await q('UPDATE hero_slider SET gorsel_url=$1 WHERE id=$2', [url, r.id]);
      await Y.adminLog(req, { olay: 'vitrin.olustur', hedefTip: 'slider', hedefId: r.id, hedefOzet: w.baslik, sonraki: { ...w, aktif, gorsel: !!url } });
      res.status(201).json({ ok: true, id: r.id });
    } catch (e) { if (e.status === 400) return res.status(400).json({ hata: e.message }); hataYanit(res, e, 'vitrin'); }
  });

  app.put('/admin/api/vitrin/:id', adminAuth, mitBild, async (req, res) => {
    try {
      if (!/^\d+$/.test(req.params.id)) return res.status(400).json({ hata: 'Geçersiz id' });
      const alt = (await q('SELECT * FROM hero_slider WHERE id=$1', [req.params.id])).rows[0];
      if (!alt) return res.status(404).json({ hata: 'Slayt bulunamadı' });
      const p = pruefen(req.body || {}, alt);
      if (p.hata) return res.status(400).json(p);
      const w = p.w;
      let url = alt.gorsel_url;
      if (req.file) url = await bildSpeichern(alt.id, req.file);
      else if (['true', '1'].includes(req.body?.gorsel_sil)) url = null;
      await q(`UPDATE hero_slider SET baslik=$1,alt_baslik=$2,cta_text=$3,cta_link=$4,bg_renk_1=$5,bg_renk_2=$6,baslangic_tarihi=$7,bitis_tarihi=$8,
        ornek=$9,aciklama_admin=$10,gorsel_url=$11,guncelleyen=$12,guncellendi_at=NOW(),
        kategori_slug=$14,etiket=$15,cta2_text=$16,cta2_link=$17,ceviri=$18 WHERE id=$13`,
        [w.baslik, w.alt_baslik, w.cta_text, w.cta_link, w.bg_renk_1, w.bg_renk_2, w.baslangic_tarihi, w.bitis_tarihi, w.ornek, w.aciklama_admin, url, req.admin.id, alt.id,
          w.kategori_slug, w.etiket, w.cta2_text, w.cta2_link, JSON.stringify(w.ceviri)]);
      if (url !== alt.gorsel_url) bildLoeschen(alt.gorsel_url);
      await Y.adminLog(req, { olay: 'vitrin.duzenle', hedefTip: 'slider', hedefId: alt.id, hedefOzet: w.baslik,
        onceki: { baslik: alt.baslik, alt_baslik: alt.alt_baslik, cta_link: alt.cta_link, cta2_link: alt.cta2_link, kategori_slug: alt.kategori_slug, gorsel_url: alt.gorsel_url, ceviri: alt.ceviri }, sonraki: { ...w, gorsel_url: url } });
      res.json({ ok: true });
    } catch (e) { if (e.status === 400) return res.status(400).json({ hata: e.message }); hataYanit(res, e, 'vitrin'); }
  });

  app.patch('/admin/api/vitrin/:id/aktif', adminAuth, async (req, res) => {
    try {
      if (!/^\d+$/.test(req.params.id)) return res.status(400).json({ hata: 'Geçersiz id' });
      const s = (await q('SELECT * FROM hero_slider WHERE id=$1', [req.params.id])).rows[0];
      if (!s) return res.status(404).json({ hata: 'Slayt bulunamadı' });
      const aktif = req.body?.aktif === true;
      if (aktif) {
        const yas = yasakliBul(s.baslik, s.alt_baslik, s.cta_text, s.cta2_text, s.etiket, ...cevMetin(s.ceviri));
        if (yas.length) return res.status(400).json({ hata: 'Önce metni düzeltin. Bu ifadeler kullanılamaz: ' + yas.join(', '), yasakli: yas });
      }
      await q('UPDATE hero_slider SET aktif=$1, guncelleyen=$2, guncellendi_at=NOW() WHERE id=$3', [aktif, req.admin.id, s.id]);
      await Y.adminLog(req, { olay: aktif ? 'vitrin.ac' : 'vitrin.kapat', hedefTip: 'slider', hedefId: s.id, hedefOzet: s.baslik, onceki: { aktif: s.aktif }, sonraki: { aktif } });
      res.json({ ok: true });
    } catch (e) { hataYanit(res, e, 'vitrin'); }
  });

  app.post('/admin/api/vitrin/sira', adminAuth, async (req, res) => {
    try {
      const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(Number).filter((x) => Number.isInteger(x) && x > 0) : [];
      if (!ids.length || ids.length > 200) return res.status(400).json({ hata: 'Geçersiz sıra' });
      await q(`UPDATE hero_slider h SET sira=x.n FROM unnest($1::int[]) WITH ORDINALITY AS x(id, n) WHERE h.id=x.id`, [ids]);
      await Y.adminLog(req, { olay: 'vitrin.sira', hedefTip: 'slider', sonraki: { ids } });
      res.json({ ok: true });
    } catch (e) { hataYanit(res, e, 'vitrin'); }
  });

  app.delete('/admin/api/vitrin/:id', adminAuth, async (req, res) => {
    try {
      if (!/^\d+$/.test(req.params.id)) return res.status(400).json({ hata: 'Geçersiz id' });
      const s = (await q('DELETE FROM hero_slider WHERE id=$1 RETURNING *', [req.params.id])).rows[0];
      if (!s) return res.status(404).json({ hata: 'Slayt bulunamadı' });
      bildLoeschen(s.gorsel_url);
      await Y.adminLog(req, { olay: 'vitrin.sil', hedefTip: 'slider', hedefId: s.id, hedefOzet: s.baslik, onceki: { baslik: s.baslik, alt_baslik: s.alt_baslik, cta_link: s.cta_link } });
      res.json({ ok: true });
    } catch (e) { hataYanit(res, e, 'vitrin'); }
  });
};
module.exports.ORDNER = ORDNER;
