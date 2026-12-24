// ════════════════════════════════════════════════════════════════════════════
//  Admin „YZ Taksonomi“ und „YZ Kategori Önerileri“ (Paket E, Sammelliste 4 P17/P18, 07.12.2026)
//
//  YZ Taksonomi: Referenz-Taxonomie (yz_taksonomi) durchsuchen, Name/Synonyme/Merkmale bearbeiten,
//  Live-Zuordnung (canli_kategori_id) setzen, eigene Knoten anlegen/löschen (nur kaynak='yz').
//  YZ Kategori Önerileri: automatisch angelegte Unterkategorien (umbenennen, zusammenlegen, löschen),
//  Vorschläge für Unter-/Hauptkategorien (übernehmen, zusammenführen, verwerfen), Schalter der Cloud-Stufe.
//  Rechte: Modul 'kategoriler' (admin/yetki.js, /yz…). Jede Änderung → admin_log/audit_log (auditAdmin).
// ════════════════════════════════════════════════════════════════════════════
const yz = require('../api/src/lib/yzTaksonomi');
const bulut = require('../api/src/lib/yzBulut');

const AYAR_ANAHTAR = ['yz_bulut_aktif', 'yz_bulut_gunluk_limit', 'yz_bulut_aylik_limit', 'yz_bulut_model', 'yz_otomatik_alt_aktif', 'yz_otomatik_alt_gunluk',
  // Fix 8b K5: Schwellen und Bremsen der Kategorie-Neuanlage, Text-Erkennung
  'yz_otomatik_ana_aktif', 'yz_kategori_benzerlik_esik', 'yz_kategori_min_guven', 'yz_kategori_secim_esik', 'yz_kategori_kullanici_gunluk', 'yz_metin_aktif', 'yz_metin_gunluk_limit'];
const MODELLER = ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'];

module.exports = function yzAdmin(app, { db, adminAuth, auditAdmin, hataYanit }) {
  const q = (sql, p) => db.query(sql, p);
  const meili = () => require('../api/src/lib/meiliSync');
  const kYol = async (id) => {
    const { rows } = await q(`WITH RECURSIVE k AS (SELECT id, ad, COALESCE(parent_id, ust_id) ust, 1 t FROM kategoriler WHERE id=$1
      UNION ALL SELECT p.id, p.ad, COALESCE(p.parent_id, p.ust_id), k.t+1 FROM kategoriler p JOIN k ON p.id=k.ust WHERE k.t<5)
      SELECT string_agg(ad, ' › ' ORDER BY t DESC) yol FROM k`, [id]);
    return rows[0]?.yol || null;
  };
  // Inserate (und gespeicherte Suchen) einer Kategorie in eine andere verschieben, Suchindex nachziehen
  async function ilanlariTasi(vonId, nachId) {
    const { rows } = await q('UPDATE ilanlar SET kategori_id=$2 WHERE kategori_id=$1 RETURNING uuid', [vonId, nachId]);
    await q('UPDATE kayitli_aramalar SET kategori_id=$2 WHERE kategori_id=$1', [vonId, nachId]).catch(() => {});
    for (const r of rows) await meili().syncListing(String(r.uuid)).catch(() => {});
    return rows.length;
  }
  // Automatisch angelegte Kategorie entfernen: nur ohne Kinder; Inserate vorher verschieben
  async function kategoriKaldir(id, hedefId) {
    const { rows: [k] } = await q('SELECT id, yz_olusturdu FROM kategoriler WHERE id=$1', [id]);
    if (!k) return { ok: true, tasinan: 0 };
    const { rows: [kind] } = await q('SELECT count(*)::int n FROM kategoriler WHERE COALESCE(parent_id, ust_id)=$1', [id]);
    if (kind.n) {
      // Fix 8b: YZ-Hauptkategorie mit Unterkategorien zusammenführen → Kinder an das Ziel hängen (nur gleiche Ebene)
      const { rows: [lv] } = await q('SELECT (SELECT level FROM kategoriler WHERE id=$1) a, (SELECT level FROM kategoriler WHERE id=$2) b', [id, hedefId]);
      if (!lv || lv.a !== lv.b) { const e = new Error('Alt kategorileri var; hedef aynı seviyede olmalı'); e.status = 409; throw e; }
      const { rows: kinder } = await q('SELECT id, ad FROM kategoriler WHERE COALESCE(parent_id, ust_id)=$1', [id]);
      for (const c of kinder) {
        const { rows: [d] } = await q('SELECT id FROM kategoriler WHERE COALESCE(parent_id, ust_id)=$1 AND lower(ad)=lower($2) LIMIT 1', [hedefId, c.ad]);
        if (d) await kategoriKaldir(c.id, d.id);   // gleiche Unterkategorie beim Ziel → zusammenführen
        else await q('UPDATE kategoriler SET ust_id=$2, parent_id=$2 WHERE id=$1', [c.id, hedefId]);
      }
    }
    const tasinan = await ilanlariTasi(id, hedefId);
    await q('UPDATE yz_taksonomi SET canli_kategori_id=$2, guncelleme=now() WHERE canli_kategori_id=$1', [id, hedefId]);
    await q('UPDATE yz_ogrenme o SET kategori_id=$2 WHERE kategori_id=$1 AND NOT EXISTS (SELECT 1 FROM yz_ogrenme x WHERE x.anahtar=o.anahtar AND x.kategori_id=$2)', [id, hedefId]);
    await q('DELETE FROM yz_ogrenme WHERE kategori_id=$1', [id]);
    // Löschen klappt nur ohne weitere Verweise; sonst nur ausblenden
    try { await q('DELETE FROM kategoriler WHERE id=$1 AND yz_olusturdu', [id]); }
    catch { await q('UPDATE kategoriler SET aktif=false WHERE id=$1', [id]); }
    yz.invalidate();
    return { ok: true, tasinan };
  }

  // Suchindex für alle İlanlar einer Kategorie (samt Unterkategorien) nachziehen
  async function meiliKategorie(id) {
    const { rows } = await q(`WITH RECURSIVE k AS (SELECT id FROM kategoriler WHERE id=$1 UNION ALL
        SELECT c.id FROM kategoriler c JOIN k ON COALESCE(c.parent_id, c.ust_id)=k.id) SELECT i.uuid FROM ilanlar i WHERE i.kategori_id IN (SELECT id FROM k)`, [id]);
    for (const r of rows) await meili().syncListing(String(r.uuid)).catch(() => {});
    return rows.length;
  }

  // ── Übersicht + Einstellungen ────────────────────────────────────────────
  app.get('/admin/api/yz/ozet', adminAuth, async (req, res) => {
    try {
      const [t, o, a, d, k] = await Promise.all([
        q(`SELECT count(*)::int toplam, count(*) FILTER (WHERE canli_kategori_id IS NOT NULL)::int eslesen,
                  count(*) FILTER (WHERE kaynak='yz')::int yz, count(*) FILTER (WHERE NOT aktif)::int pasif FROM yz_taksonomi`),
        q(`SELECT tur, durum, count(*)::int n FROM yz_kategori_onerileri GROUP BY 1,2`),
        q(`SELECT anahtar, deger FROM site_ayarlari WHERE anahtar = ANY($1)`, [AYAR_ANAHTAR]),
        bulut.durum(null),
        q(`SELECT COALESCE(sum(sayi),0)::int bugun, (SELECT COALESCE(sum(sayi),0)::int FROM yz_bulut_kullanim WHERE gun >= date_trunc('month', CURRENT_DATE)) ay
             FROM yz_bulut_kullanim WHERE gun=CURRENT_DATE`),
      ]);
      res.json({ taksonomi: t.rows[0], oneriler: o.rows, ayarlar: Object.fromEntries(a.rows.map((r) => [r.anahtar, r.deger])),
        bulut: { aktif: d.bulut, sebep: d.sebep, anahtar_var: bulut.ANAHTAR_VAR(), kullanim: k.rows[0] }, modeller: MODELLER,
        ogrenme: (await q('SELECT count(*)::int n, COALESCE(sum(sayac),0)::int s FROM yz_ogrenme')).rows[0] });
    } catch (e) { hataYanit(res, e, 'yz-ozet'); }
  });

  app.post('/admin/api/yz/ayarlar', adminAuth, async (req, res) => {
    try {
      const b = req.body || {};
      // Cloud-Stufe (Kosten, KVKK-Auslandsübermittlung): nur Süper Admin
      if (Object.keys(b).some((k) => k.startsWith('yz_bulut_')) && req.admin.rolKod !== 'super_admin') return res.status(403).json({ hata: 'Bulut tanıma ayarlarını yalnız Süper Admin değiştirebilir' });
      const neu = {};
      if ('yz_bulut_aktif' in b) neu.yz_bulut_aktif = b.yz_bulut_aktif === true || b.yz_bulut_aktif === '1' ? '1' : '0';
      for (const k of ['yz_otomatik_alt_aktif', 'yz_otomatik_ana_aktif', 'yz_metin_aktif']) if (k in b) neu[k] = b[k] === true || b[k] === '1' ? '1' : '0';
      for (const [k, min, max] of [['yz_bulut_gunluk_limit', 0, 100], ['yz_bulut_aylik_limit', 0, 100000], ['yz_otomatik_alt_gunluk', 0, 500],
        ['yz_kategori_kullanici_gunluk', 0, 20], ['yz_metin_gunluk_limit', 0, 200]]) {
        if (k in b) { const n = parseInt(b[k], 10); if (!Number.isFinite(n) || n < min || n > max) return res.status(400).json({ hata: `${k}: ${min}–${max}` }); neu[k] = String(n); }
      }
      // Schwellen 0–1 (zwei Nachkommastellen)
      for (const [k, min, max] of [['yz_kategori_benzerlik_esik', 0.5, 0.99], ['yz_kategori_min_guven', 0.5, 0.99], ['yz_kategori_secim_esik', 0.3, 0.95]]) {
        if (k in b) { const n = Number(String(b[k]).replace(',', '.')); if (!Number.isFinite(n) || n < min || n > max) return res.status(400).json({ hata: `${k}: ${min}–${max}` }); neu[k] = n.toFixed(2); }
      }
      if (!Object.keys(neu).length) return res.status(400).json({ hata: 'Değişiklik yok' });
      if ('yz_bulut_model' in b) { if (!MODELLER.includes(b.yz_bulut_model)) return res.status(400).json({ hata: 'Geçersiz model' }); neu.yz_bulut_model = b.yz_bulut_model; }
      const { rows } = await q('SELECT anahtar, deger FROM site_ayarlari WHERE anahtar = ANY($1)', [Object.keys(neu)]);
      for (const [k, v] of Object.entries(neu)) {
        await q(`INSERT INTO site_ayarlari(anahtar, deger) VALUES($1,$2) ON CONFLICT (anahtar) DO UPDATE SET deger=EXCLUDED.deger, guncelleme=now()`, [k, v]);
      }
      yz.ayarSifirla();
      try { require('../api/src/lib/yzKategori').invalidate(); } catch { /* nur Cache */ }
      await auditAdmin('yz.ayarlar', req.admin.id, { hedefTip: 'site_ayarlari', detay: { onceki: Object.fromEntries(rows.map((r) => [r.anahtar, r.deger])), sonraki: neu } });
      res.json({ ok: true });
    } catch (e) { hataYanit(res, e, 'yz-ayarlar'); }
  });

  // ── Taxonomie ────────────────────────────────────────────────────────────
  app.get('/admin/api/yz/taksonomi', adminAuth, async (req, res) => {
    try {
      const w = ['TRUE']; const p = [];
      const ara = String(req.query.q || '').trim();
      if (ara) { p.push('%' + ara + '%'); w.push(`(t.yol ILIKE $${p.length} OR t.slug ILIKE $${p.length} OR array_to_string(t.es_anlamlar,' ') ILIKE $${p.length})`); }
      if (['1', '2', '3', '4'].includes(String(req.query.ebene))) { p.push(+req.query.ebene); w.push(`t.ebene=$${p.length}`); }
      if (req.query.eslesme === 'var') w.push('t.canli_kategori_id IS NOT NULL');
      if (req.query.eslesme === 'yok') w.push('t.canli_kategori_id IS NULL');
      if (['referans', 'yz'].includes(req.query.kaynak)) { p.push(req.query.kaynak); w.push(`t.kaynak=$${p.length}`); }
      const { rows } = await q(`SELECT t.id, t.yol, t.ad, t.slug, t.ebene, t.ust_id, t.es_anlamlar, t.ozellikler, t.canli_kategori_id, t.kaynak, t.aktif,
            k.ad AS canli_ad, k.slug AS canli_slug, k.aktif AS canli_aktif
          FROM yz_taksonomi t LEFT JOIN kategoriler k ON k.id=t.canli_kategori_id
          WHERE ${w.join(' AND ')} ORDER BY t.yol LIMIT 1000`, p);
      res.json(rows);
    } catch (e) { hataYanit(res, e, 'yz-taksonomi'); }
  });

  const liste = (v) => (Array.isArray(v) ? v : String(v || '').split(',')).map((x) => String(x).trim()).filter(Boolean).slice(0, 60).map((x) => x.slice(0, 60));
  app.patch('/admin/api/yz/taksonomi/:id(\\d+)', adminAuth, async (req, res) => {
    try {
      const { rows: [alt] } = await q('SELECT * FROM yz_taksonomi WHERE id=$1', [req.params.id]);
      if (!alt) return res.status(404).json({ hata: 'Düğüm bulunamadı' });
      const b = req.body || {};
      const neu = {};
      if (typeof b.ad === 'string' && b.ad.trim()) neu.ad = b.ad.trim().slice(0, 80);
      if ('es_anlamlar' in b) neu.es_anlamlar = liste(b.es_anlamlar);
      if ('ozellikler' in b) neu.ozellikler = liste(b.ozellikler).map((x) => x.replace(/[^a-z0-9_]/gi, '').toLowerCase()).filter(Boolean);
      if ('aktif' in b) neu.aktif = b.aktif === true;
      if ('canli_kategori_id' in b) {
        if (b.canli_kategori_id === null || b.canli_kategori_id === '') neu.canli_kategori_id = null;
        else {
          const { rows } = await q('SELECT id FROM kategoriler WHERE id=$1', [parseInt(b.canli_kategori_id, 10) || 0]);
          if (!rows[0]) return res.status(400).json({ hata: 'Canlı kategori yok' });
          neu.canli_kategori_id = rows[0].id;
        }
      }
      if (!Object.keys(neu).length) return res.status(400).json({ hata: 'Değişiklik yok' });
      // Pfad bei Umbenennung mitziehen (inkl. Kinder)
      if (neu.ad && neu.ad !== alt.ad) {
        const yeniYol = alt.yol.split(' > ').slice(0, -1).concat(neu.ad).join(' > ');
        const { rows: dup } = await q('SELECT 1 FROM yz_taksonomi WHERE yol=$1 AND id<>$2', [yeniYol, alt.id]);
        if (dup[0]) return res.status(409).json({ hata: 'Aynı yolda düğüm var' });
        await q(`UPDATE yz_taksonomi SET yol = $1 || substr(yol, $2) WHERE yol LIKE $3`, [yeniYol, alt.yol.length + 1, alt.yol + ' > %']);
        neu.yol = yeniYol;
      }
      const sets = Object.keys(neu).map((k, i) => `${k}=$${i + 2}`);
      await q(`UPDATE yz_taksonomi SET ${sets.join(', ')}, guncelleme=now() WHERE id=$1`, [alt.id, ...Object.values(neu)]);
      yz.invalidate();
      await auditAdmin('yz.taksonomi_duzenle', req.admin.id, { hedefTip: 'yz_taksonomi', hedefId: alt.id,
        detay: { yol: alt.yol, onceki: Object.fromEntries(Object.keys(neu).map((k) => [k, alt[k]])), sonraki: neu } });
      res.json({ ok: true });
    } catch (e) { hataYanit(res, e, 'yz-taksonomi-duzenle'); }
  });

  app.post('/admin/api/yz/taksonomi', adminAuth, async (req, res) => {
    try {
      const ad = String(req.body?.ad || '').trim().slice(0, 80);
      const ustId = parseInt(req.body?.ust_id, 10) || null;
      if (yz.norm(ad).length < 2) return res.status(400).json({ hata: 'Ad gerekli' });
      let yol = ad, ebene = 1;
      if (ustId) {
        const { rows: [u] } = await q('SELECT yol, ebene FROM yz_taksonomi WHERE id=$1', [ustId]);
        if (!u) return res.status(400).json({ hata: 'Üst düğüm yok' });
        if (u.ebene >= 4) return res.status(400).json({ hata: 'En fazla 4 seviye' });
        yol = u.yol + ' > ' + ad; ebene = u.ebene + 1;
      }
      let slug = 'yz-' + yz.slugify(ad);
      for (let i = 2; (await q('SELECT 1 FROM yz_taksonomi WHERE slug=$1', [slug])).rows[0] && i < 30; i++) slug = 'yz-' + yz.slugify(ad) + '-' + i;
      const r = await q(`INSERT INTO yz_taksonomi(yol, ad, slug, ebene, ust_id, es_anlamlar, kaynak) VALUES($1,$2,$3,$4,$5,$6,'yz')
                         ON CONFLICT (yol) DO NOTHING RETURNING id`, [yol, ad, slug, ebene, ustId, liste(req.body?.es_anlamlar)]);
      if (!r.rows[0]) return res.status(409).json({ hata: 'Aynı yolda düğüm var' });
      yz.invalidate();
      await auditAdmin('yz.taksonomi_ekle', req.admin.id, { hedefTip: 'yz_taksonomi', hedefId: r.rows[0].id, detay: { yol } });
      res.json({ ok: true, id: r.rows[0].id });
    } catch (e) { hataYanit(res, e, 'yz-taksonomi-ekle'); }
  });

  app.delete('/admin/api/yz/taksonomi/:id(\\d+)', adminAuth, async (req, res) => {
    try {
      const { rows: [t] } = await q('SELECT id, yol, kaynak FROM yz_taksonomi WHERE id=$1', [req.params.id]);
      if (!t) return res.status(404).json({ hata: 'Düğüm bulunamadı' });
      if (t.kaynak !== 'yz') return res.status(409).json({ hata: 'Referans düğümleri silinmez; pasif yapın' });
      await q('DELETE FROM yz_taksonomi WHERE id=$1', [t.id]);
      yz.invalidate();
      await auditAdmin('yz.taksonomi_sil', req.admin.id, { hedefTip: 'yz_taksonomi', hedefId: t.id, detay: { yol: t.yol } });
      res.json({ ok: true });
    } catch (e) { hataYanit(res, e, 'yz-taksonomi-sil'); }
  });

  // Live-Kategorien für Auswahllisten (Pfad)
  app.get('/admin/api/yz/canli-kategoriler', adminAuth, async (req, res) => {
    try {
      const { rows } = await q(`WITH RECURSIVE k AS (
          SELECT id, ad, slug, COALESCE(parent_id, ust_id) ust, ad::text yol, 1 seviye, aktif FROM kategoriler WHERE COALESCE(parent_id, ust_id) IS NULL
          UNION ALL SELECT c.id, c.ad, c.slug, COALESCE(c.parent_id, c.ust_id), k.yol || ' › ' || c.ad, k.seviye+1, c.aktif FROM kategoriler c JOIN k ON COALESCE(c.parent_id, c.ust_id)=k.id WHERE k.seviye<4)
        SELECT id, slug, yol, seviye, aktif FROM k ORDER BY yol`);
      res.json(rows);
    } catch (e) { hataYanit(res, e, 'yz-canli'); }
  });

  // ── Vorschläge / automatisch angelegte Unterkategorien ───────────────────
  app.get('/admin/api/yz/oneriler', adminAuth, async (req, res) => {
    try {
      const w = ['TRUE']; const p = [];
      if (['bekliyor', 'otomatik', 'kabul', 'birlestirildi', 'reddedildi', 'silindi', 'pasif'].includes(req.query.durum)) { p.push(req.query.durum); w.push(`o.durum=$${p.length}`); }
      if (['alt_otomatik', 'alt_oneri', 'ana_oneri', 'ana_otomatik'].includes(req.query.tur)) { p.push(req.query.tur); w.push(`o.tur=$${p.length}`); }
      if (req.query.kaynak === 'aktarim') w.push("o.kaynak='aktarim'");   // Burak 23.12.2026: aus dem Händler-Import
      const { rows } = await q(`SELECT o.*, k.ad AS kategori_ad, k.slug AS kategori_slug, k.aktif AS kategori_aktif, k.ceviriler, k.level AS kategori_level,
            (SELECT string_agg(x.ad, ' › ' ORDER BY array_position(k.yol, x.id)) FROM kategoriler x WHERE x.id = ANY(k.yol)) AS canli_yol,
            k.google_id AS kategori_google_id, k.google_eslesme AS kategori_google_eslesme, COALESCE(array_length(k.es_anlamlar, 1), 0) AS es_sayisi,
            (SELECT count(*)::int FROM kategoriler c WHERE COALESCE(c.parent_id, c.ust_id)=o.kategori_id) AS alt_sayisi,
            (SELECT count(*)::int FROM ilanlar i WHERE i.kategori_id=o.kategori_id) AS ilan_sayisi,
            u.musteri_no, h.ad AS hedef_ad
          FROM yz_kategori_onerileri o LEFT JOIN kategoriler k ON k.id=o.kategori_id LEFT JOIN users u ON u.id=o.user_id
          LEFT JOIN kategoriler h ON h.id=o.hedef_kategori_id
          WHERE ${w.join(' AND ')} ORDER BY (o.durum IN ('bekliyor','otomatik')) DESC, o.olusturma DESC LIMIT 500`, p);
      res.json(rows);
    } catch (e) { hataYanit(res, e, 'yz-oneriler'); }
  });

  const oneriGetir = async (id) => (await q('SELECT * FROM yz_kategori_onerileri WHERE id=$1', [id])).rows[0];
  const karar = (id, durum, adminId, ek = {}) => q(`UPDATE yz_kategori_onerileri SET durum=$2, karar_admin_id=$3, karar_zamani=now(),
      karar_notu=COALESCE($4, karar_notu), hedef_kategori_id=COALESCE($5, hedef_kategori_id), kategori_id=COALESCE($6, kategori_id) WHERE id=$1`,
  [id, durum, adminId, ek.not || null, ek.hedef || null, ek.kategori || null]);

  // Übernehmen: Unter-Vorschlag → Live-Unterkategorie; Haupt-Vorschlag → neue Hauptkategorie (bewusste Admin-Entscheidung)
  app.post('/admin/api/yz/oneriler/:id(\\d+)/kabul', adminAuth, async (req, res) => {
    try {
      const o = await oneriGetir(req.params.id);
      if (!o) return res.status(404).json({ hata: 'Öneri bulunamadı' });
      if (o.durum !== 'bekliyor') return res.status(409).json({ hata: 'Öneri beklemede değil' });
      const ad = String(req.body?.ad || o.ad).trim().slice(0, 60);
      let kat;
      if (o.tur === 'alt_oneri') {
        const r = await yz.altKategoriOlustur({ ad, ustKategoriId: o.ust_kategori_id, taksonomiId: o.taksonomi_id, admin: true, kaynak: 'admin', oneriId: o.id });
        kat = r.kategori;
      } else if (o.tur === 'ana_oneri') {
        const slug0 = yz.slugify(ad);
        const { rows: dup } = await q('SELECT id FROM kategoriler WHERE slug=$1 OR lower(ad)=lower($2)', [slug0, ad]);
        if (dup[0]) return res.status(409).json({ hata: 'Bu adda kategori zaten var' });
        const { rows: [m] } = await q('SELECT COALESCE(max(COALESCE(sort_order, sira)),0)+1 s FROM kategoriler WHERE COALESCE(parent_id, ust_id) IS NULL');
        const { rows: [k] } = await q(`INSERT INTO kategoriler(slug, ad, level, aktif, sira, sort_order, yz_olusturdu, icon)
           VALUES($1,$2,1,true,$3,$3,true,'ti-package') RETURNING id, ad, slug`, [slug0, ad, m.s]);
        kat = k;
        if (o.taksonomi_id) await q('UPDATE yz_taksonomi SET canli_kategori_id=$1 WHERE id=$2', [k.id, o.taksonomi_id]);
        yz.cevirBaslat(k.id, ad, '', null);
        yz.invalidate();
      } else return res.status(409).json({ hata: 'Otomatik oluşturulan kategori zaten canlıda' });
      if (!kat) return res.status(409).json({ hata: 'Kategori oluşturulamadı' });
      await karar(o.id, 'kabul', req.admin.id, { kategori: kat.id });
      await auditAdmin('yz.oneri_kabul', req.admin.id, { hedefTip: 'yz_oneri', hedefId: o.id, detay: { tur: o.tur, ad, kategori_id: kat.id } });
      res.json({ ok: true, kategori_id: kat.id });
    } catch (e) { if (e.message && /Üst kategori|genel|Yasaklı/.test(e.message)) return res.status(400).json({ hata: e.message }); hataYanit(res, e, 'yz-kabul'); }
  });

  // Zusammenführen: in vorhandene Live-Kategorie (bei angelegten: Inserate verschieben, Kategorie entfernen)
  app.post('/admin/api/yz/oneriler/:id(\\d+)/birlestir', adminAuth, async (req, res) => {
    try {
      const o = await oneriGetir(req.params.id);
      if (!o) return res.status(404).json({ hata: 'Öneri bulunamadı' });
      const hedef = parseInt(req.body?.hedef_kategori_id, 10);
      const { rows: [h] } = await q('SELECT id, ad FROM kategoriler WHERE id=$1 AND aktif', [hedef || 0]);
      if (!h) return res.status(400).json({ hata: 'Hedef kategori seçin' });
      if (h.id === o.kategori_id) return res.status(400).json({ hata: 'Hedef aynı kategori' });
      let tasinan = 0;
      if (o.kategori_id && ['otomatik', 'kabul', 'pasif'].includes(o.durum)) tasinan = (await kategoriKaldir(o.kategori_id, h.id)).tasinan;
      else if (o.durum !== 'bekliyor') return res.status(409).json({ hata: 'Bu öneri kapanmış' });
      if (o.taksonomi_id) await q('UPDATE yz_taksonomi SET canli_kategori_id=$1, guncelleme=now() WHERE id=$2', [h.id, o.taksonomi_id]);
      await karar(o.id, 'birlestirildi', req.admin.id, { hedef: h.id, not: req.body?.not ? String(req.body.not).slice(0, 300) : null });
      yz.invalidate();
      await auditAdmin('yz.oneri_birlestir', req.admin.id, { hedefTip: 'yz_oneri', hedefId: o.id, detay: { ad: o.ad, kategori_id: o.kategori_id, hedef: h.id, hedef_ad: h.ad, tasinan } });
      res.json({ ok: true, tasinan });
    } catch (e) { if (e.status) return res.status(e.status).json({ hata: e.message }); hataYanit(res, e, 'yz-birlestir'); }
  });

  app.post('/admin/api/yz/oneriler/:id(\\d+)/reddet', adminAuth, async (req, res) => {
    try {
      const o = await oneriGetir(req.params.id);
      if (!o) return res.status(404).json({ hata: 'Öneri bulunamadı' });
      if (o.durum !== 'bekliyor') return res.status(409).json({ hata: 'Yalnız bekleyen öneriler reddedilir; oluşturulanlar için Sil' });
      await karar(o.id, 'reddedildi', req.admin.id, { not: req.body?.not ? String(req.body.not).slice(0, 300) : null });
      await auditAdmin('yz.oneri_reddet', req.admin.id, { hedefTip: 'yz_oneri', hedefId: o.id, detay: { ad: o.ad, tur: o.tur } });
      res.json({ ok: true });
    } catch (e) { hataYanit(res, e, 'yz-reddet'); }
  });

  // Umbenennen einer angelegten Live-Kategorie (Übersetzung wird neu angestoßen)
  app.post('/admin/api/yz/oneriler/:id(\\d+)/yeniden-adlandir', adminAuth, async (req, res) => {
    try {
      const o = await oneriGetir(req.params.id);
      if (!o || !o.kategori_id) return res.status(404).json({ hata: 'Oluşturulmuş kategori yok' });
      const ad = yz.adHuebsch(req.body?.ad);
      if (yz.norm(ad).length < 3) return res.status(400).json({ hata: 'Ad çok kısa' });
      const { rows: [k] } = await q('SELECT id, ad, COALESCE(parent_id, ust_id) ust FROM kategoriler WHERE id=$1', [o.kategori_id]);
      if (!k) return res.status(404).json({ hata: 'Kategori yok' });
      const { rows: dup } = await q('SELECT 1 FROM kategoriler WHERE COALESCE(parent_id, ust_id)=$1 AND lower(ad)=lower($2) AND id<>$3', [k.ust, ad, k.id]);
      if (dup[0]) return res.status(409).json({ hata: 'Aynı üst kategoride bu ad var' });
      await q('UPDATE kategoriler SET ad=$2, ceviriler=NULL WHERE id=$1', [k.id, ad]);
      await q("UPDATE yz_kategori_onerileri SET ad=$2, ceviri='yok' WHERE id=$1", [o.id, ad]);
      await q("UPDATE yz_taksonomi SET ad=$2, guncelleme=now() WHERE canli_kategori_id=$1 AND kaynak='yz'", [k.id, ad]);
      yz.cevirBaslat(k.id, ad, (await kYol(k.ust)) || '', o.id);
      yz.invalidate();
      await auditAdmin('yz.kategori_yeniden_adlandir', req.admin.id, { hedefTip: 'kategori', hedefId: k.id, detay: { onceki: k.ad, sonraki: ad } });
      res.json({ ok: true });
    } catch (e) { hataYanit(res, e, 'yz-adlandir'); }
  });

  // Fix 8b K5: YZ-Kategorie deaktivieren / wieder aktivieren (İlanlar behalten ihre Kategorie, Index nachgezogen).
  // Eine deaktivierte Kategorie legt die YZ nicht neu an (Ähnlichkeitsprüfung sieht auch inaktive).
  app.post('/admin/api/yz/oneriler/:id(\\d+)/pasif', adminAuth, async (req, res) => {
    try {
      const o = await oneriGetir(req.params.id);
      if (!o || !o.kategori_id) return res.status(404).json({ hata: 'Oluşturulmuş kategori yok' });
      const aktif = req.body?.aktif === true;
      const { rows: [k] } = await q('SELECT id, ad, aktif, yz_olusturdu FROM kategoriler WHERE id=$1', [o.kategori_id]);
      if (!k) return res.status(404).json({ hata: 'Kategori yok' });
      if (!k.yz_olusturdu) return res.status(409).json({ hata: 'Yalnız YZ’nin oluşturduğu kategoriler buradan değiştirilir' });
      await q('UPDATE kategoriler SET aktif=$2 WHERE id=$1', [k.id, aktif]);
      await q(`UPDATE yz_kategori_onerileri SET durum=$2, karar_admin_id=$3, karar_zamani=now() WHERE id=$1`, [o.id, aktif ? 'otomatik' : 'pasif', req.admin.id]);
      yz.invalidate();
      try { require('../api/src/lib/yzKategori').invalidate(); } catch { /* nur Cache */ }
      const n = await meiliKategorie(k.id);
      await auditAdmin(aktif ? 'yz.kategori_aktif' : 'yz.kategori_pasif', req.admin.id, { hedefTip: 'kategori', hedefId: k.id, detay: { ad: k.ad, onceki: k.aktif, sonraki: aktif, ilan: n } });
      res.json({ ok: true, ilan: n });
    } catch (e) { hataYanit(res, e, 'yz-pasif'); }
  });

  // Löschen einer angelegten Kategorie: Inserate gehen in die Elternkategorie
  app.post('/admin/api/yz/oneriler/:id(\\d+)/sil', adminAuth, async (req, res) => {
    try {
      const o = await oneriGetir(req.params.id);
      if (!o || !o.kategori_id) return res.status(404).json({ hata: 'Oluşturulmuş kategori yok' });
      const { rows: [k] } = await q('SELECT id, ad, yz_olusturdu, COALESCE(parent_id, ust_id) ust FROM kategoriler WHERE id=$1', [o.kategori_id]);
      if (!k) { await karar(o.id, 'silindi', req.admin.id); return res.json({ ok: true, tasinan: 0 }); }
      if (!k.yz_olusturdu) return res.status(409).json({ hata: 'Yalnız YZ’nin oluşturduğu kategoriler buradan silinir' });
      if (!k.ust) return res.status(409).json({ hata: 'Ana kategori buradan silinmez' });
      const r = await kategoriKaldir(k.id, k.ust);
      await karar(o.id, 'silindi', req.admin.id, { hedef: k.ust });
      await auditAdmin('yz.kategori_sil', req.admin.id, { hedefTip: 'kategori', hedefId: k.id, detay: { ad: k.ad, ust: k.ust, tasinan: r.tasinan } });
      res.json({ ok: true, tasinan: r.tasinan });
    } catch (e) { if (e.status) return res.status(e.status).json({ hata: e.message }); hataYanit(res, e, 'yz-sil'); }
  });
};
