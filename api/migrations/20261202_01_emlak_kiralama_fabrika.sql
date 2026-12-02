-- 2026-12-02: Neue Hauptkategorien Emlak (Platz 2), Kiralama (Platz 3), Fabrika Satışı (letzter Platz)
-- samt Gruppen (Ebene 2), Unterpunkten (Ebene 3) und özellikler (kategori_ozellik_tanimlari/_secenekleri).
-- Quelle: docs/ui_entwurf/assets/kb-kat.js (yeni:true), KATEGORI_VORSCHLAG_EMLAK.md, Masken in entwurf-a-ilan-ver.html.
-- Idempotent: mehrfach ausfuehrbar (ON CONFLICT / NOT EXISTS / IF NOT EXISTS). Erzeugt per Skript.
-- Hinweise: alan_adi 'durum' wird von lib/ozellik.js ausgefiltert (Zustand = ilanlar.durum), daher 'urun_durumu'.
--           Der Preis selbst steht in ilanlar.fiyat (Kiralama: Einheit in fiyat_birimi; Fabrika: Toptan birim fiyat je satis_birimi).
BEGIN;

ALTER TABLE kategoriler ADD COLUMN IF NOT EXISTS yeni boolean DEFAULT false;

-- Bestehende Hauptkategorien (ausser Araba) um 2 nach hinten schieben, nur beim ersten Lauf.
UPDATE kategoriler SET sira = sira + 2, sort_order = sort_order + 2
 WHERE COALESCE(parent_id, ust_id) IS NULL AND COALESCE(level,1) = 1
   AND slug NOT IN ('araba','emlak','kiralama','fabrika-satisi')
   AND NOT EXISTS (SELECT 1 FROM kategoriler WHERE slug = 'emlak');

-- Hauptkategorien
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, ikon, icon, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'emlak', 'Emlak', NULL, NULL, 1, 'ti-building', 'ti-building', x.n, x.n, true, false, true FROM (SELECT 2 AS n) x
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ikon = EXCLUDED.ikon, icon = EXCLUDED.icon, yeni = true, level = 1;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, ikon, icon, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'kiralama', 'Kiralama', NULL, NULL, 1, 'ti-key', 'ti-key', x.n, x.n, true, false, true FROM (SELECT 3 AS n) x
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ikon = EXCLUDED.ikon, icon = EXCLUDED.icon, yeni = true, level = 1;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, ikon, icon, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'fabrika-satisi', 'Fabrika Satışı', NULL, NULL, 1, 'ti-building-factory-2', 'ti-building-factory-2', x.n, x.n, true, false, true FROM (SELECT (SELECT COALESCE(MAX(COALESCE(sort_order,sira)),0)+1 FROM kategoriler WHERE COALESCE(parent_id,ust_id) IS NULL AND slug<>'fabrika-satisi') AS n) x
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ikon = EXCLUDED.ikon, icon = EXCLUDED.icon, yeni = true, level = 1;

-- Ebene 2/3: Emlak
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'emlak-konut', 'Konut', p.id, p.id, 2, 1, 1, true, false, false FROM kategoriler p WHERE p.slug = 'emlak'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'emlak-konut-satilik-daire', 'Satılık Daire', p.id, p.id, 3, 1, 1, true, false, false FROM kategoriler p WHERE p.slug = 'emlak-konut'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'emlak-konut-kiralik-daire', 'Kiralık Daire', p.id, p.id, 3, 2, 2, true, false, false FROM kategoriler p WHERE p.slug = 'emlak-konut'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'emlak-konut-satilik-mustakil-ev', 'Satılık Müstakil Ev', p.id, p.id, 3, 3, 3, true, false, false FROM kategoriler p WHERE p.slug = 'emlak-konut'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'emlak-konut-kiralik-mustakil-ev', 'Kiralık Müstakil Ev', p.id, p.id, 3, 4, 4, true, false, false FROM kategoriler p WHERE p.slug = 'emlak-konut'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'emlak-konut-villa', 'Villa', p.id, p.id, 3, 5, 5, true, false, false FROM kategoriler p WHERE p.slug = 'emlak-konut'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'emlak-konut-yazlik', 'Yazlık', p.id, p.id, 3, 6, 6, true, false, false FROM kategoriler p WHERE p.slug = 'emlak-konut'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'emlak-konut-rezidans', 'Rezidans', p.id, p.id, 3, 7, 7, true, false, false FROM kategoriler p WHERE p.slug = 'emlak-konut'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'emlak-konut-ciftlik-evi', 'Çiftlik Evi', p.id, p.id, 3, 8, 8, true, false, false FROM kategoriler p WHERE p.slug = 'emlak-konut'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'emlak-konut-kosk-konak', 'Köşk & Konak', p.id, p.id, 3, 9, 9, true, false, false FROM kategoriler p WHERE p.slug = 'emlak-konut'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'emlak-konut-gunluk-kiralik', 'Günlük Kiralık', p.id, p.id, 3, 10, 10, true, false, false FROM kategoriler p WHERE p.slug = 'emlak-konut'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'emlak-konut-devren-konut', 'Devren Konut', p.id, p.id, 3, 11, 11, true, false, false FROM kategoriler p WHERE p.slug = 'emlak-konut'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'emlak-isyeri', 'İşyeri', p.id, p.id, 2, 2, 2, true, false, false FROM kategoriler p WHERE p.slug = 'emlak'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'emlak-isyeri-satilik-isyeri', 'Satılık İşyeri', p.id, p.id, 3, 1, 1, true, false, false FROM kategoriler p WHERE p.slug = 'emlak-isyeri'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'emlak-isyeri-kiralik-isyeri', 'Kiralık İşyeri', p.id, p.id, 3, 2, 2, true, false, false FROM kategoriler p WHERE p.slug = 'emlak-isyeri'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'emlak-isyeri-dukkan-magaza', 'Dükkan & Mağaza', p.id, p.id, 3, 3, 3, true, false, false FROM kategoriler p WHERE p.slug = 'emlak-isyeri'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'emlak-isyeri-ofis-buro', 'Ofis & Büro', p.id, p.id, 3, 4, 4, true, false, false FROM kategoriler p WHERE p.slug = 'emlak-isyeri'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'emlak-isyeri-depo-antrepo', 'Depo & Antrepo', p.id, p.id, 3, 5, 5, true, false, false FROM kategoriler p WHERE p.slug = 'emlak-isyeri'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'emlak-isyeri-fabrika-atolye', 'Fabrika & Atölye', p.id, p.id, 3, 6, 6, true, false, false FROM kategoriler p WHERE p.slug = 'emlak-isyeri'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'emlak-isyeri-plaza-kati', 'Plaza Katı', p.id, p.id, 3, 7, 7, true, false, false FROM kategoriler p WHERE p.slug = 'emlak-isyeri'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'emlak-isyeri-restoran-kafe', 'Restoran & Kafe', p.id, p.id, 3, 8, 8, true, false, false FROM kategoriler p WHERE p.slug = 'emlak-isyeri'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'emlak-isyeri-devren-isyeri', 'Devren İşyeri', p.id, p.id, 3, 9, 9, true, false, false FROM kategoriler p WHERE p.slug = 'emlak-isyeri'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'emlak-arsa', 'Arsa', p.id, p.id, 2, 3, 3, true, false, false FROM kategoriler p WHERE p.slug = 'emlak'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'emlak-arsa-satilik-arsa', 'Satılık Arsa', p.id, p.id, 3, 1, 1, true, false, false FROM kategoriler p WHERE p.slug = 'emlak-arsa'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'emlak-arsa-kiralik-arsa', 'Kiralık Arsa', p.id, p.id, 3, 2, 2, true, false, false FROM kategoriler p WHERE p.slug = 'emlak-arsa'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'emlak-arsa-imarli-arsa-konut', 'İmarlı Arsa (Konut)', p.id, p.id, 3, 3, 3, true, false, false FROM kategoriler p WHERE p.slug = 'emlak-arsa'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'emlak-arsa-imarli-arsa-ticari', 'İmarlı Arsa (Ticari)', p.id, p.id, 3, 4, 4, true, false, false FROM kategoriler p WHERE p.slug = 'emlak-arsa'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'emlak-arsa-imarli-arsa-sanayi', 'İmarlı Arsa (Sanayi)', p.id, p.id, 3, 5, 5, true, false, false FROM kategoriler p WHERE p.slug = 'emlak-arsa'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'emlak-arsa-tarla', 'Tarla', p.id, p.id, 3, 6, 6, true, false, false FROM kategoriler p WHERE p.slug = 'emlak-arsa'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'emlak-arsa-bag-bahce', 'Bağ & Bahçe', p.id, p.id, 3, 7, 7, true, false, false FROM kategoriler p WHERE p.slug = 'emlak-arsa'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'emlak-arsa-zeytinlik', 'Zeytinlik', p.id, p.id, 3, 8, 8, true, false, false FROM kategoriler p WHERE p.slug = 'emlak-arsa'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'emlak-arsa-hisseli-arsa', 'Hisseli Arsa', p.id, p.id, 3, 9, 9, true, false, false FROM kategoriler p WHERE p.slug = 'emlak-arsa'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'emlak-komple-bina', 'Komple Bina', p.id, p.id, 2, 4, 4, true, false, false FROM kategoriler p WHERE p.slug = 'emlak'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'emlak-komple-bina-satilik-bina', 'Satılık Bina', p.id, p.id, 3, 1, 1, true, false, false FROM kategoriler p WHERE p.slug = 'emlak-komple-bina'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'emlak-komple-bina-kiralik-bina', 'Kiralık Bina', p.id, p.id, 3, 2, 2, true, false, false FROM kategoriler p WHERE p.slug = 'emlak-komple-bina'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'emlak-komple-bina-devren-bina', 'Devren Bina', p.id, p.id, 3, 3, 3, true, false, false FROM kategoriler p WHERE p.slug = 'emlak-komple-bina'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'emlak-turistik-tesis', 'Turistik Tesis', p.id, p.id, 2, 5, 5, true, false, false FROM kategoriler p WHERE p.slug = 'emlak'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'emlak-turistik-tesis-otel', 'Otel', p.id, p.id, 3, 1, 1, true, false, false FROM kategoriler p WHERE p.slug = 'emlak-turistik-tesis'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'emlak-turistik-tesis-pansiyon', 'Pansiyon', p.id, p.id, 3, 2, 2, true, false, false FROM kategoriler p WHERE p.slug = 'emlak-turistik-tesis'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'emlak-turistik-tesis-apart-otel', 'Apart Otel', p.id, p.id, 3, 3, 3, true, false, false FROM kategoriler p WHERE p.slug = 'emlak-turistik-tesis'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'emlak-turistik-tesis-butik-otel', 'Butik Otel', p.id, p.id, 3, 4, 4, true, false, false FROM kategoriler p WHERE p.slug = 'emlak-turistik-tesis'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'emlak-turistik-tesis-kamp-alani', 'Kamp Alanı', p.id, p.id, 3, 5, 5, true, false, false FROM kategoriler p WHERE p.slug = 'emlak-turistik-tesis'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'emlak-turistik-tesis-tatil-koyu', 'Tatil Köyü', p.id, p.id, 3, 6, 6, true, false, false FROM kategoriler p WHERE p.slug = 'emlak-turistik-tesis'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'emlak-devre-mulk', 'Devre Mülk', p.id, p.id, 2, 6, 6, true, false, false FROM kategoriler p WHERE p.slug = 'emlak'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'emlak-devre-mulk-satilik-devre-mulk', 'Satılık Devre Mülk', p.id, p.id, 3, 1, 1, true, false, false FROM kategoriler p WHERE p.slug = 'emlak-devre-mulk'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'emlak-devre-mulk-kiralik-devre-mulk', 'Kiralık Devre Mülk', p.id, p.id, 3, 2, 2, true, false, false FROM kategoriler p WHERE p.slug = 'emlak-devre-mulk'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;

-- Ebene 2/3: Kiralama
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'kiralama-arac-kiralama', 'Araç Kiralama', p.id, p.id, 2, 1, 1, true, false, false FROM kategoriler p WHERE p.slug = 'kiralama'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'kiralama-arac-kiralama-otomobil', 'Otomobil', p.id, p.id, 3, 1, 1, true, false, false FROM kategoriler p WHERE p.slug = 'kiralama-arac-kiralama'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'kiralama-arac-kiralama-suv-pick-up', 'SUV & Pick-up', p.id, p.id, 3, 2, 2, true, false, false FROM kategoriler p WHERE p.slug = 'kiralama-arac-kiralama'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'kiralama-arac-kiralama-minibus-panelvan', 'Minibüs & Panelvan', p.id, p.id, 3, 3, 3, true, false, false FROM kategoriler p WHERE p.slug = 'kiralama-arac-kiralama'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'kiralama-arac-kiralama-karavan', 'Karavan', p.id, p.id, 3, 4, 4, true, false, false FROM kategoriler p WHERE p.slug = 'kiralama-arac-kiralama'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'kiralama-arac-kiralama-motosiklet-scooter', 'Motosiklet & Scooter', p.id, p.id, 3, 5, 5, true, false, false FROM kategoriler p WHERE p.slug = 'kiralama-arac-kiralama'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'kiralama-arac-kiralama-klasik-luks-arac', 'Klasik & Lüks Araç', p.id, p.id, 3, 6, 6, true, false, false FROM kategoriler p WHERE p.slug = 'kiralama-arac-kiralama'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'kiralama-ev-konut-kiralama', 'Ev & Konut Kiralama', p.id, p.id, 2, 2, 2, true, false, false FROM kategoriler p WHERE p.slug = 'kiralama'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'kiralama-ev-konut-kiralama-gunluk-kiralik', 'Günlük Kiralık', p.id, p.id, 3, 1, 1, true, false, false FROM kategoriler p WHERE p.slug = 'kiralama-ev-konut-kiralama'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'kiralama-ev-konut-kiralama-haftalik-kiralik', 'Haftalık Kiralık', p.id, p.id, 3, 2, 2, true, false, false FROM kategoriler p WHERE p.slug = 'kiralama-ev-konut-kiralama'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'kiralama-ev-konut-kiralama-sezonluk-yazlik', 'Sezonluk / Yazlık', p.id, p.id, 3, 3, 3, true, false, false FROM kategoriler p WHERE p.slug = 'kiralama-ev-konut-kiralama'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'kiralama-ev-konut-kiralama-villa-kiralama', 'Villa Kiralama', p.id, p.id, 3, 4, 4, true, false, false FROM kategoriler p WHERE p.slug = 'kiralama-ev-konut-kiralama'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'kiralama-ev-konut-kiralama-bungalov-dag-evi', 'Bungalov & Dağ Evi', p.id, p.id, 3, 5, 5, true, false, false FROM kategoriler p WHERE p.slug = 'kiralama-ev-konut-kiralama'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'kiralama-ev-konut-kiralama-ogrenci-evi', 'Öğrenci Evi', p.id, p.id, 3, 6, 6, true, false, false FROM kategoriler p WHERE p.slug = 'kiralama-ev-konut-kiralama'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'kiralama-tekne-yat-kiralama', 'Tekne & Yat Kiralama', p.id, p.id, 2, 3, 3, true, false, false FROM kategoriler p WHERE p.slug = 'kiralama'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'kiralama-tekne-yat-kiralama-gulet', 'Gulet', p.id, p.id, 3, 1, 1, true, false, false FROM kategoriler p WHERE p.slug = 'kiralama-tekne-yat-kiralama'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'kiralama-tekne-yat-kiralama-motoryat', 'Motoryat', p.id, p.id, 3, 2, 2, true, false, false FROM kategoriler p WHERE p.slug = 'kiralama-tekne-yat-kiralama'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'kiralama-tekne-yat-kiralama-yelkenli', 'Yelkenli', p.id, p.id, 3, 3, 3, true, false, false FROM kategoriler p WHERE p.slug = 'kiralama-tekne-yat-kiralama'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'kiralama-tekne-yat-kiralama-surat-teknesi', 'Sürat Teknesi', p.id, p.id, 3, 4, 4, true, false, false FROM kategoriler p WHERE p.slug = 'kiralama-tekne-yat-kiralama'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'kiralama-tekne-yat-kiralama-mavi-yolculuk', 'Mavi Yolculuk', p.id, p.id, 3, 5, 5, true, false, false FROM kategoriler p WHERE p.slug = 'kiralama-tekne-yat-kiralama'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'kiralama-tekne-yat-kiralama-balik-teknesi', 'Balık Teknesi', p.id, p.id, 3, 6, 6, true, false, false FROM kategoriler p WHERE p.slug = 'kiralama-tekne-yat-kiralama'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'kiralama-otobus-minibus', 'Otobüs & Minibüs', p.id, p.id, 2, 4, 4, true, false, false FROM kategoriler p WHERE p.slug = 'kiralama'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'kiralama-otobus-minibus-otobus', 'Otobüs', p.id, p.id, 3, 1, 1, true, false, false FROM kategoriler p WHERE p.slug = 'kiralama-otobus-minibus'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'kiralama-otobus-minibus-midibus', 'Midibüs', p.id, p.id, 3, 2, 2, true, false, false FROM kategoriler p WHERE p.slug = 'kiralama-otobus-minibus'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'kiralama-otobus-minibus-minibus', 'Minibüs', p.id, p.id, 3, 3, 3, true, false, false FROM kategoriler p WHERE p.slug = 'kiralama-otobus-minibus'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'kiralama-otobus-minibus-vip-arac', 'VIP Araç', p.id, p.id, 3, 4, 4, true, false, false FROM kategoriler p WHERE p.slug = 'kiralama-otobus-minibus'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'kiralama-otobus-minibus-personel-ogrenci-servisi', 'Personel & Öğrenci Servisi', p.id, p.id, 3, 5, 5, true, false, false FROM kategoriler p WHERE p.slug = 'kiralama-otobus-minibus'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'kiralama-is-makinesi-vinc', 'İş Makinesi & Vinç', p.id, p.id, 2, 5, 5, true, false, false FROM kategoriler p WHERE p.slug = 'kiralama'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'kiralama-is-makinesi-vinc-ekskavator', 'Ekskavatör', p.id, p.id, 3, 1, 1, true, false, false FROM kategoriler p WHERE p.slug = 'kiralama-is-makinesi-vinc'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'kiralama-is-makinesi-vinc-kepce-beko-loder', 'Kepçe & Beko Loder', p.id, p.id, 3, 2, 2, true, false, false FROM kategoriler p WHERE p.slug = 'kiralama-is-makinesi-vinc'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'kiralama-is-makinesi-vinc-vinc', 'Vinç', p.id, p.id, 3, 3, 3, true, false, false FROM kategoriler p WHERE p.slug = 'kiralama-is-makinesi-vinc'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'kiralama-is-makinesi-vinc-forklift', 'Forklift', p.id, p.id, 3, 4, 4, true, false, false FROM kategoriler p WHERE p.slug = 'kiralama-is-makinesi-vinc'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'kiralama-is-makinesi-vinc-platform-manlift', 'Platform & Manlift', p.id, p.id, 3, 5, 5, true, false, false FROM kategoriler p WHERE p.slug = 'kiralama-is-makinesi-vinc'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'kiralama-is-makinesi-vinc-kamyon-damperli', 'Kamyon & Damperli', p.id, p.id, 3, 6, 6, true, false, false FROM kategoriler p WHERE p.slug = 'kiralama-is-makinesi-vinc'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'kiralama-alet-ekipman', 'Alet & Ekipman', p.id, p.id, 2, 6, 6, true, false, false FROM kategoriler p WHERE p.slug = 'kiralama'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'kiralama-alet-ekipman-yapi-aletleri', 'Yapı Aletleri', p.id, p.id, 3, 1, 1, true, false, false FROM kategoriler p WHERE p.slug = 'kiralama-alet-ekipman'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'kiralama-alet-ekipman-bahce-makineleri', 'Bahçe Makineleri', p.id, p.id, 3, 2, 2, true, false, false FROM kategoriler p WHERE p.slug = 'kiralama-alet-ekipman'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'kiralama-alet-ekipman-temizlik-makineleri', 'Temizlik Makineleri', p.id, p.id, 3, 3, 3, true, false, false FROM kategoriler p WHERE p.slug = 'kiralama-alet-ekipman'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'kiralama-alet-ekipman-jenerator', 'Jeneratör', p.id, p.id, 3, 4, 4, true, false, false FROM kategoriler p WHERE p.slug = 'kiralama-alet-ekipman'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'kiralama-alet-ekipman-iskele', 'İskele', p.id, p.id, 3, 5, 5, true, false, false FROM kategoriler p WHERE p.slug = 'kiralama-alet-ekipman'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'kiralama-etkinlik-organizasyon', 'Etkinlik & Organizasyon', p.id, p.id, 2, 7, 7, true, false, false FROM kategoriler p WHERE p.slug = 'kiralama'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'kiralama-etkinlik-organizasyon-cadir', 'Çadır', p.id, p.id, 3, 1, 1, true, false, false FROM kategoriler p WHERE p.slug = 'kiralama-etkinlik-organizasyon'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'kiralama-etkinlik-organizasyon-ses-isik', 'Ses & Işık', p.id, p.id, 3, 2, 2, true, false, false FROM kategoriler p WHERE p.slug = 'kiralama-etkinlik-organizasyon'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'kiralama-etkinlik-organizasyon-masa-sandalye', 'Masa & Sandalye', p.id, p.id, 3, 3, 3, true, false, false FROM kategoriler p WHERE p.slug = 'kiralama-etkinlik-organizasyon'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'kiralama-etkinlik-organizasyon-sahne-podyum', 'Sahne & Podyum', p.id, p.id, 3, 4, 4, true, false, false FROM kategoriler p WHERE p.slug = 'kiralama-etkinlik-organizasyon'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'kiralama-kamera-elektronik-kiralama', 'Kamera & Elektronik Kiralama', p.id, p.id, 2, 8, 8, true, false, false FROM kategoriler p WHERE p.slug = 'kiralama'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;

-- Ebene 2/3: Fabrika Satışı
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'fabrika-satisi-tekstil-hazir-giyim', 'Tekstil & Hazır Giyim', p.id, p.id, 2, 1, 1, true, false, false FROM kategoriler p WHERE p.slug = 'fabrika-satisi'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'fabrika-satisi-tekstil-hazir-giyim-kadin', 'Kadın', p.id, p.id, 3, 1, 1, true, false, false FROM kategoriler p WHERE p.slug = 'fabrika-satisi-tekstil-hazir-giyim'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'fabrika-satisi-tekstil-hazir-giyim-erkek', 'Erkek', p.id, p.id, 3, 2, 2, true, false, false FROM kategoriler p WHERE p.slug = 'fabrika-satisi-tekstil-hazir-giyim'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'fabrika-satisi-tekstil-hazir-giyim-cocuk', 'Çocuk', p.id, p.id, 3, 3, 3, true, false, false FROM kategoriler p WHERE p.slug = 'fabrika-satisi-tekstil-hazir-giyim'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'fabrika-satisi-tekstil-hazir-giyim-ic-giyim', 'İç Giyim', p.id, p.id, 3, 4, 4, true, false, false FROM kategoriler p WHERE p.slug = 'fabrika-satisi-tekstil-hazir-giyim'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'fabrika-satisi-tekstil-hazir-giyim-parti-mal', 'Parti Mal', p.id, p.id, 3, 5, 5, true, false, false FROM kategoriler p WHERE p.slug = 'fabrika-satisi-tekstil-hazir-giyim'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'fabrika-satisi-ayakkabi-canta', 'Ayakkabı & Çanta', p.id, p.id, 2, 2, 2, true, false, false FROM kategoriler p WHERE p.slug = 'fabrika-satisi'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'fabrika-satisi-mobilya', 'Mobilya', p.id, p.id, 2, 3, 3, true, false, false FROM kategoriler p WHERE p.slug = 'fabrika-satisi'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'fabrika-satisi-ev-tekstili', 'Ev Tekstili', p.id, p.id, 2, 4, 4, true, false, false FROM kategoriler p WHERE p.slug = 'fabrika-satisi'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'fabrika-satisi-yapi-malzemesi', 'Yapı Malzemesi', p.id, p.id, 2, 5, 5, true, false, false FROM kategoriler p WHERE p.slug = 'fabrika-satisi'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'fabrika-satisi-makine-ekipman', 'Makine & Ekipman', p.id, p.id, 2, 6, 6, true, false, false FROM kategoriler p WHERE p.slug = 'fabrika-satisi'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'fabrika-satisi-ambalaj', 'Ambalaj', p.id, p.id, 2, 7, 7, true, false, false FROM kategoriler p WHERE p.slug = 'fabrika-satisi'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'fabrika-satisi-elektrik-aydinlatma', 'Elektrik & Aydınlatma', p.id, p.id, 2, 8, 8, true, false, false FROM kategoriler p WHERE p.slug = 'fabrika-satisi'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;
INSERT INTO kategoriler (slug, ad, ust_id, parent_id, level, sira, sort_order, aktif, e_devlet_gerekli, yeni)
SELECT 'fabrika-satisi-stok-fazlasi-toptan-parti', 'Stok Fazlası & Toptan Parti', p.id, p.id, 2, 9, 9, true, false, false FROM kategoriler p WHERE p.slug = 'fabrika-satisi'
ON CONFLICT (slug) DO UPDATE SET ad = EXCLUDED.ad, ust_id = EXCLUDED.ust_id, parent_id = EXCLUDED.parent_id, level = EXCLUDED.level, sira = EXCLUDED.sira, sort_order = EXCLUDED.sort_order;

-- özellikler: emlak-konut
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'ilan_tipi', 'İlan tipi', true, 'secim', 1 FROM kategoriler k WHERE k.slug = 'emlak-konut'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'ilan_tipi');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Satılık',0), ('Kiralık',1), ('Devren',2), ('Günlük Kiralık',3)) AS v(deger, sira)
 WHERE k.slug = 'emlak-konut' AND t.alan_adi = 'ilan_tipi'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'm2_brut', 'm² (brüt)', true, 'sayi', 2 FROM kategoriler k WHERE k.slug = 'emlak-konut'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'm2_brut');
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'm2_net', 'm² (net)', true, 'sayi', 3 FROM kategoriler k WHERE k.slug = 'emlak-konut'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'm2_net');
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'oda_sayisi', 'Oda sayısı', true, 'secim', 4 FROM kategoriler k WHERE k.slug = 'emlak-konut'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'oda_sayisi');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Stüdyo (1+0)',0), ('1+1',1), ('2+1',2), ('3+1',3), ('4+1',4), ('5+1',5), ('6+ oda',6)) AS v(deger, sira)
 WHERE k.slug = 'emlak-konut' AND t.alan_adi = 'oda_sayisi'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'bina_yasi', 'Bina yaşı', true, 'secim', 5 FROM kategoriler k WHERE k.slug = 'emlak-konut'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'bina_yasi');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('0 (yeni)',0), ('1',1), ('2',2), ('3',3), ('4',4), ('5',5), ('6',6), ('7',7), ('8',8), ('9',9), ('10',10), ('11',11), ('12',12), ('13',13), ('14',14), ('15',15), ('16',16), ('17',17), ('18',18), ('19',19), ('20',20), ('21',21), ('22',22), ('23',23), ('24',24), ('25',25), ('26',26), ('27',27), ('28',28), ('29',29), ('30',30), ('31',31), ('32',32), ('33',33), ('34',34), ('35',35), ('36',36), ('37',37), ('38',38), ('39',39), ('40',40), ('40+',41)) AS v(deger, sira)
 WHERE k.slug = 'emlak-konut' AND t.alan_adi = 'bina_yasi'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'bulundugu_kat', 'Bulunduğu kat', true, 'secim', 6 FROM kategoriler k WHERE k.slug = 'emlak-konut'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'bulundugu_kat');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Bodrum',0), ('Bahçe katı',1), ('Giriş',2), ('Yüksek giriş',3), ('1',4), ('2',5), ('3',6), ('4',7), ('5',8), ('6',9), ('7',10), ('8',11), ('9',12), ('10',13), ('11',14), ('12',15), ('13',16), ('14',17), ('15',18), ('16',19), ('17',20), ('18',21), ('19',22), ('20',23), ('21',24), ('22',25), ('23',26), ('24',27), ('25',28), ('26',29), ('27',30), ('28',31), ('29',32), ('30',33), ('Çatı katı',34), ('Müstakil',35)) AS v(deger, sira)
 WHERE k.slug = 'emlak-konut' AND t.alan_adi = 'bulundugu_kat'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'kat_sayisi', 'Binadaki kat sayısı', false, 'sayi', 7 FROM kategoriler k WHERE k.slug = 'emlak-konut'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'kat_sayisi');
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'banyo_sayisi', 'Banyo sayısı', false, 'secim', 8 FROM kategoriler k WHERE k.slug = 'emlak-konut'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'banyo_sayisi');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Yok',0), ('1',1), ('2',2), ('3',3), ('4+',4)) AS v(deger, sira)
 WHERE k.slug = 'emlak-konut' AND t.alan_adi = 'banyo_sayisi'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'isitma', 'Isıtma', true, 'secim', 9 FROM kategoriler k WHERE k.slug = 'emlak-konut'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'isitma');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Kombi (doğalgaz)',0), ('Merkezi',1), ('Merkezi (pay ölçer)',2), ('Yerden ısıtma',3), ('Klima',4), ('Soba',5), ('Isı pompası',6), ('Yok',7)) AS v(deger, sira)
 WHERE k.slug = 'emlak-konut' AND t.alan_adi = 'isitma'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'esyali', 'Eşyalı', false, 'secim', 10 FROM kategoriler k WHERE k.slug = 'emlak-konut'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'esyali');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Evet',0), ('Hayır',1)) AS v(deger, sira)
 WHERE k.slug = 'emlak-konut' AND t.alan_adi = 'esyali'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'site_icerisinde', 'Site içerisinde', false, 'secim', 11 FROM kategoriler k WHERE k.slug = 'emlak-konut'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'site_icerisinde');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Evet',0), ('Hayır',1)) AS v(deger, sira)
 WHERE k.slug = 'emlak-konut' AND t.alan_adi = 'site_icerisinde'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'aidat', 'Aidat (₺ / ay)', false, 'sayi', 12 FROM kategoriler k WHERE k.slug = 'emlak-konut'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'aidat');
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'krediye_uygun', 'Krediye uygun', false, 'secim', 13 FROM kategoriler k WHERE k.slug = 'emlak-konut'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'krediye_uygun');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Evet',0), ('Hayır',1), ('Bilmiyorum',2)) AS v(deger, sira)
 WHERE k.slug = 'emlak-konut' AND t.alan_adi = 'krediye_uygun'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'tapu_durumu', 'Tapu durumu', true, 'secim', 14 FROM kategoriler k WHERE k.slug = 'emlak-konut'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'tapu_durumu');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Kat mülkiyetli',0), ('Kat irtifaklı',1), ('Hisseli tapu',2), ('Müstakil tapulu',3), ('Arsa tapulu',4), ('Kooperatif',5)) AS v(deger, sira)
 WHERE k.slug = 'emlak-konut' AND t.alan_adi = 'tapu_durumu'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'kimden', 'Kimden', true, 'secim', 15 FROM kategoriler k WHERE k.slug = 'emlak-konut'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'kimden');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Sahibinden',0), ('Emlak ofisinden',1), ('İnşaat firmasından',2)) AS v(deger, sira)
 WHERE k.slug = 'emlak-konut' AND t.alan_adi = 'kimden'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'depozito', 'Depozito (₺)', false, 'sayi', 16 FROM kategoriler k WHERE k.slug = 'emlak-konut'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'depozito');
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'aylik_kira', 'Aylık kira (₺, devren)', false, 'sayi', 17 FROM kategoriler k WHERE k.slug = 'emlak-konut'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'aylik_kira');

-- özellikler: emlak-isyeri
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'ilan_tipi', 'İlan tipi', true, 'secim', 1 FROM kategoriler k WHERE k.slug = 'emlak-isyeri'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'ilan_tipi');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Satılık',0), ('Kiralık',1), ('Devren',2), ('Günlük Kiralık',3)) AS v(deger, sira)
 WHERE k.slug = 'emlak-isyeri' AND t.alan_adi = 'ilan_tipi'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'm2_brut', 'm² (brüt)', true, 'sayi', 2 FROM kategoriler k WHERE k.slug = 'emlak-isyeri'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'm2_brut');
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'm2_net', 'm² (net)', true, 'sayi', 3 FROM kategoriler k WHERE k.slug = 'emlak-isyeri'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'm2_net');
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'oda_sayisi', 'Oda / bölüm sayısı', false, 'secim', 4 FROM kategoriler k WHERE k.slug = 'emlak-isyeri'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'oda_sayisi');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Stüdyo (1+0)',0), ('1+1',1), ('2+1',2), ('3+1',3), ('4+1',4), ('5+1',5), ('6+ oda',6)) AS v(deger, sira)
 WHERE k.slug = 'emlak-isyeri' AND t.alan_adi = 'oda_sayisi'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'bina_yasi', 'Bina yaşı', true, 'secim', 5 FROM kategoriler k WHERE k.slug = 'emlak-isyeri'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'bina_yasi');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('0 (yeni)',0), ('1',1), ('2',2), ('3',3), ('4',4), ('5',5), ('6',6), ('7',7), ('8',8), ('9',9), ('10',10), ('11',11), ('12',12), ('13',13), ('14',14), ('15',15), ('16',16), ('17',17), ('18',18), ('19',19), ('20',20), ('21',21), ('22',22), ('23',23), ('24',24), ('25',25), ('26',26), ('27',27), ('28',28), ('29',29), ('30',30), ('31',31), ('32',32), ('33',33), ('34',34), ('35',35), ('36',36), ('37',37), ('38',38), ('39',39), ('40',40), ('40+',41)) AS v(deger, sira)
 WHERE k.slug = 'emlak-isyeri' AND t.alan_adi = 'bina_yasi'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'bulundugu_kat', 'Bulunduğu kat', false, 'secim', 6 FROM kategoriler k WHERE k.slug = 'emlak-isyeri'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'bulundugu_kat');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Bodrum',0), ('Bahçe katı',1), ('Giriş',2), ('Yüksek giriş',3), ('1',4), ('2',5), ('3',6), ('4',7), ('5',8), ('6',9), ('7',10), ('8',11), ('9',12), ('10',13), ('11',14), ('12',15), ('13',16), ('14',17), ('15',18), ('16',19), ('17',20), ('18',21), ('19',22), ('20',23), ('21',24), ('22',25), ('23',26), ('24',27), ('25',28), ('26',29), ('27',30), ('28',31), ('29',32), ('30',33), ('Çatı katı',34), ('Müstakil',35)) AS v(deger, sira)
 WHERE k.slug = 'emlak-isyeri' AND t.alan_adi = 'bulundugu_kat'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'kat_sayisi', 'Binadaki kat sayısı', false, 'sayi', 7 FROM kategoriler k WHERE k.slug = 'emlak-isyeri'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'kat_sayisi');
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'banyo_sayisi', 'Banyo sayısı', false, 'secim', 8 FROM kategoriler k WHERE k.slug = 'emlak-isyeri'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'banyo_sayisi');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Yok',0), ('1',1), ('2',2), ('3',3), ('4+',4)) AS v(deger, sira)
 WHERE k.slug = 'emlak-isyeri' AND t.alan_adi = 'banyo_sayisi'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'isitma', 'Isıtma', true, 'secim', 9 FROM kategoriler k WHERE k.slug = 'emlak-isyeri'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'isitma');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Kombi (doğalgaz)',0), ('Merkezi',1), ('Merkezi (pay ölçer)',2), ('Yerden ısıtma',3), ('Klima',4), ('Soba',5), ('Isı pompası',6), ('Yok',7)) AS v(deger, sira)
 WHERE k.slug = 'emlak-isyeri' AND t.alan_adi = 'isitma'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'esyali', 'Eşyalı', false, 'secim', 10 FROM kategoriler k WHERE k.slug = 'emlak-isyeri'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'esyali');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Evet',0), ('Hayır',1)) AS v(deger, sira)
 WHERE k.slug = 'emlak-isyeri' AND t.alan_adi = 'esyali'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'site_icerisinde', 'Site içerisinde', false, 'secim', 11 FROM kategoriler k WHERE k.slug = 'emlak-isyeri'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'site_icerisinde');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Evet',0), ('Hayır',1)) AS v(deger, sira)
 WHERE k.slug = 'emlak-isyeri' AND t.alan_adi = 'site_icerisinde'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'aidat', 'Aidat (₺ / ay)', false, 'sayi', 12 FROM kategoriler k WHERE k.slug = 'emlak-isyeri'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'aidat');
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'krediye_uygun', 'Krediye uygun', false, 'secim', 13 FROM kategoriler k WHERE k.slug = 'emlak-isyeri'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'krediye_uygun');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Evet',0), ('Hayır',1), ('Bilmiyorum',2)) AS v(deger, sira)
 WHERE k.slug = 'emlak-isyeri' AND t.alan_adi = 'krediye_uygun'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'tapu_durumu', 'Tapu durumu', true, 'secim', 14 FROM kategoriler k WHERE k.slug = 'emlak-isyeri'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'tapu_durumu');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Kat mülkiyetli',0), ('Kat irtifaklı',1), ('Hisseli tapu',2), ('Müstakil tapulu',3), ('Arsa tapulu',4), ('Kooperatif',5)) AS v(deger, sira)
 WHERE k.slug = 'emlak-isyeri' AND t.alan_adi = 'tapu_durumu'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'kimden', 'Kimden', true, 'secim', 15 FROM kategoriler k WHERE k.slug = 'emlak-isyeri'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'kimden');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Sahibinden',0), ('Emlak ofisinden',1), ('İnşaat firmasından',2)) AS v(deger, sira)
 WHERE k.slug = 'emlak-isyeri' AND t.alan_adi = 'kimden'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'depozito', 'Depozito (₺)', false, 'sayi', 16 FROM kategoriler k WHERE k.slug = 'emlak-isyeri'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'depozito');
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'aylik_kira', 'Aylık kira (₺, devren)', false, 'sayi', 17 FROM kategoriler k WHERE k.slug = 'emlak-isyeri'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'aylik_kira');

-- özellikler: emlak-arsa
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'ilan_tipi', 'İlan tipi', true, 'secim', 1 FROM kategoriler k WHERE k.slug = 'emlak-arsa'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'ilan_tipi');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Satılık',0), ('Kiralık',1)) AS v(deger, sira)
 WHERE k.slug = 'emlak-arsa' AND t.alan_adi = 'ilan_tipi'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'm2', 'Alan (m²)', true, 'sayi', 2 FROM kategoriler k WHERE k.slug = 'emlak-arsa'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'm2');
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'imar_durumu', 'İmar durumu', true, 'secim', 3 FROM kategoriler k WHERE k.slug = 'emlak-arsa'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'imar_durumu');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Konut',0), ('Ticari',1), ('Konut + Ticari',2), ('Sanayi',3), ('Turizm',4), ('Tarla',5), ('Bağ & Bahçe',6), ('Zeytinlik',7), ('İmarsız',8), ('Diğer',9)) AS v(deger, sira)
 WHERE k.slug = 'emlak-arsa' AND t.alan_adi = 'imar_durumu'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'ada_no', 'Ada no', false, 'metin', 4 FROM kategoriler k WHERE k.slug = 'emlak-arsa'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'ada_no');
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'parsel_no', 'Parsel no', false, 'metin', 5 FROM kategoriler k WHERE k.slug = 'emlak-arsa'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'parsel_no');
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'gabari', 'Gabari (m)', false, 'metin', 6 FROM kategoriler k WHERE k.slug = 'emlak-arsa'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'gabari');
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'kaks', 'KAKS (emsal)', false, 'metin', 7 FROM kategoriler k WHERE k.slug = 'emlak-arsa'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'kaks');
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'tapu_durumu', 'Tapu durumu', true, 'secim', 8 FROM kategoriler k WHERE k.slug = 'emlak-arsa'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'tapu_durumu');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Müstakil tapulu',0), ('Hisseli tapu',1), ('Tahsis',2), ('Zilyetlik',3)) AS v(deger, sira)
 WHERE k.slug = 'emlak-arsa' AND t.alan_adi = 'tapu_durumu'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'krediye_uygun', 'Krediye uygun', false, 'secim', 9 FROM kategoriler k WHERE k.slug = 'emlak-arsa'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'krediye_uygun');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Evet',0), ('Hayır',1), ('Bilmiyorum',2)) AS v(deger, sira)
 WHERE k.slug = 'emlak-arsa' AND t.alan_adi = 'krediye_uygun'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'takas', 'Takas', false, 'secim', 10 FROM kategoriler k WHERE k.slug = 'emlak-arsa'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'takas');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Evet',0), ('Hayır',1)) AS v(deger, sira)
 WHERE k.slug = 'emlak-arsa' AND t.alan_adi = 'takas'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'kimden', 'Kimden', true, 'secim', 11 FROM kategoriler k WHERE k.slug = 'emlak-arsa'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'kimden');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Sahibinden',0), ('Emlak ofisinden',1), ('İnşaat firmasından',2)) AS v(deger, sira)
 WHERE k.slug = 'emlak-arsa' AND t.alan_adi = 'kimden'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);

-- özellikler: emlak-komple-bina
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'ilan_tipi', 'İlan tipi', true, 'secim', 1 FROM kategoriler k WHERE k.slug = 'emlak-komple-bina'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'ilan_tipi');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Satılık',0), ('Kiralık',1), ('Devren',2), ('Günlük Kiralık',3)) AS v(deger, sira)
 WHERE k.slug = 'emlak-komple-bina' AND t.alan_adi = 'ilan_tipi'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'm2_brut', 'm² (brüt)', true, 'sayi', 2 FROM kategoriler k WHERE k.slug = 'emlak-komple-bina'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'm2_brut');
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'm2_net', 'm² (net)', true, 'sayi', 3 FROM kategoriler k WHERE k.slug = 'emlak-komple-bina'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'm2_net');
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'oda_sayisi', 'Oda / bölüm sayısı', false, 'secim', 4 FROM kategoriler k WHERE k.slug = 'emlak-komple-bina'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'oda_sayisi');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Stüdyo (1+0)',0), ('1+1',1), ('2+1',2), ('3+1',3), ('4+1',4), ('5+1',5), ('6+ oda',6)) AS v(deger, sira)
 WHERE k.slug = 'emlak-komple-bina' AND t.alan_adi = 'oda_sayisi'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'bina_yasi', 'Bina yaşı', true, 'secim', 5 FROM kategoriler k WHERE k.slug = 'emlak-komple-bina'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'bina_yasi');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('0 (yeni)',0), ('1',1), ('2',2), ('3',3), ('4',4), ('5',5), ('6',6), ('7',7), ('8',8), ('9',9), ('10',10), ('11',11), ('12',12), ('13',13), ('14',14), ('15',15), ('16',16), ('17',17), ('18',18), ('19',19), ('20',20), ('21',21), ('22',22), ('23',23), ('24',24), ('25',25), ('26',26), ('27',27), ('28',28), ('29',29), ('30',30), ('31',31), ('32',32), ('33',33), ('34',34), ('35',35), ('36',36), ('37',37), ('38',38), ('39',39), ('40',40), ('40+',41)) AS v(deger, sira)
 WHERE k.slug = 'emlak-komple-bina' AND t.alan_adi = 'bina_yasi'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'bulundugu_kat', 'Bulunduğu kat', false, 'secim', 6 FROM kategoriler k WHERE k.slug = 'emlak-komple-bina'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'bulundugu_kat');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Bodrum',0), ('Bahçe katı',1), ('Giriş',2), ('Yüksek giriş',3), ('1',4), ('2',5), ('3',6), ('4',7), ('5',8), ('6',9), ('7',10), ('8',11), ('9',12), ('10',13), ('11',14), ('12',15), ('13',16), ('14',17), ('15',18), ('16',19), ('17',20), ('18',21), ('19',22), ('20',23), ('21',24), ('22',25), ('23',26), ('24',27), ('25',28), ('26',29), ('27',30), ('28',31), ('29',32), ('30',33), ('Çatı katı',34), ('Müstakil',35)) AS v(deger, sira)
 WHERE k.slug = 'emlak-komple-bina' AND t.alan_adi = 'bulundugu_kat'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'kat_sayisi', 'Binadaki kat sayısı', false, 'sayi', 7 FROM kategoriler k WHERE k.slug = 'emlak-komple-bina'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'kat_sayisi');
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'banyo_sayisi', 'Banyo sayısı', false, 'secim', 8 FROM kategoriler k WHERE k.slug = 'emlak-komple-bina'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'banyo_sayisi');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Yok',0), ('1',1), ('2',2), ('3',3), ('4+',4)) AS v(deger, sira)
 WHERE k.slug = 'emlak-komple-bina' AND t.alan_adi = 'banyo_sayisi'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'isitma', 'Isıtma', true, 'secim', 9 FROM kategoriler k WHERE k.slug = 'emlak-komple-bina'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'isitma');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Kombi (doğalgaz)',0), ('Merkezi',1), ('Merkezi (pay ölçer)',2), ('Yerden ısıtma',3), ('Klima',4), ('Soba',5), ('Isı pompası',6), ('Yok',7)) AS v(deger, sira)
 WHERE k.slug = 'emlak-komple-bina' AND t.alan_adi = 'isitma'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'esyali', 'Eşyalı', false, 'secim', 10 FROM kategoriler k WHERE k.slug = 'emlak-komple-bina'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'esyali');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Evet',0), ('Hayır',1)) AS v(deger, sira)
 WHERE k.slug = 'emlak-komple-bina' AND t.alan_adi = 'esyali'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'site_icerisinde', 'Site içerisinde', false, 'secim', 11 FROM kategoriler k WHERE k.slug = 'emlak-komple-bina'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'site_icerisinde');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Evet',0), ('Hayır',1)) AS v(deger, sira)
 WHERE k.slug = 'emlak-komple-bina' AND t.alan_adi = 'site_icerisinde'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'aidat', 'Aidat (₺ / ay)', false, 'sayi', 12 FROM kategoriler k WHERE k.slug = 'emlak-komple-bina'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'aidat');
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'krediye_uygun', 'Krediye uygun', false, 'secim', 13 FROM kategoriler k WHERE k.slug = 'emlak-komple-bina'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'krediye_uygun');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Evet',0), ('Hayır',1), ('Bilmiyorum',2)) AS v(deger, sira)
 WHERE k.slug = 'emlak-komple-bina' AND t.alan_adi = 'krediye_uygun'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'tapu_durumu', 'Tapu durumu', true, 'secim', 14 FROM kategoriler k WHERE k.slug = 'emlak-komple-bina'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'tapu_durumu');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Kat mülkiyetli',0), ('Kat irtifaklı',1), ('Hisseli tapu',2), ('Müstakil tapulu',3), ('Arsa tapulu',4), ('Kooperatif',5)) AS v(deger, sira)
 WHERE k.slug = 'emlak-komple-bina' AND t.alan_adi = 'tapu_durumu'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'kimden', 'Kimden', true, 'secim', 15 FROM kategoriler k WHERE k.slug = 'emlak-komple-bina'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'kimden');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Sahibinden',0), ('Emlak ofisinden',1), ('İnşaat firmasından',2)) AS v(deger, sira)
 WHERE k.slug = 'emlak-komple-bina' AND t.alan_adi = 'kimden'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'depozito', 'Depozito (₺)', false, 'sayi', 16 FROM kategoriler k WHERE k.slug = 'emlak-komple-bina'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'depozito');
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'aylik_kira', 'Aylık kira (₺, devren)', false, 'sayi', 17 FROM kategoriler k WHERE k.slug = 'emlak-komple-bina'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'aylik_kira');

-- özellikler: emlak-turistik-tesis
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'ilan_tipi', 'İlan tipi', true, 'secim', 1 FROM kategoriler k WHERE k.slug = 'emlak-turistik-tesis'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'ilan_tipi');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Satılık',0), ('Kiralık',1), ('Devren',2), ('Günlük Kiralık',3)) AS v(deger, sira)
 WHERE k.slug = 'emlak-turistik-tesis' AND t.alan_adi = 'ilan_tipi'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'm2_brut', 'm² (brüt)', true, 'sayi', 2 FROM kategoriler k WHERE k.slug = 'emlak-turistik-tesis'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'm2_brut');
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'm2_net', 'm² (net)', true, 'sayi', 3 FROM kategoriler k WHERE k.slug = 'emlak-turistik-tesis'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'm2_net');
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'oda_sayisi', 'Oda / bölüm sayısı', false, 'secim', 4 FROM kategoriler k WHERE k.slug = 'emlak-turistik-tesis'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'oda_sayisi');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Stüdyo (1+0)',0), ('1+1',1), ('2+1',2), ('3+1',3), ('4+1',4), ('5+1',5), ('6+ oda',6)) AS v(deger, sira)
 WHERE k.slug = 'emlak-turistik-tesis' AND t.alan_adi = 'oda_sayisi'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'bina_yasi', 'Bina yaşı', true, 'secim', 5 FROM kategoriler k WHERE k.slug = 'emlak-turistik-tesis'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'bina_yasi');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('0 (yeni)',0), ('1',1), ('2',2), ('3',3), ('4',4), ('5',5), ('6',6), ('7',7), ('8',8), ('9',9), ('10',10), ('11',11), ('12',12), ('13',13), ('14',14), ('15',15), ('16',16), ('17',17), ('18',18), ('19',19), ('20',20), ('21',21), ('22',22), ('23',23), ('24',24), ('25',25), ('26',26), ('27',27), ('28',28), ('29',29), ('30',30), ('31',31), ('32',32), ('33',33), ('34',34), ('35',35), ('36',36), ('37',37), ('38',38), ('39',39), ('40',40), ('40+',41)) AS v(deger, sira)
 WHERE k.slug = 'emlak-turistik-tesis' AND t.alan_adi = 'bina_yasi'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'bulundugu_kat', 'Bulunduğu kat', false, 'secim', 6 FROM kategoriler k WHERE k.slug = 'emlak-turistik-tesis'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'bulundugu_kat');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Bodrum',0), ('Bahçe katı',1), ('Giriş',2), ('Yüksek giriş',3), ('1',4), ('2',5), ('3',6), ('4',7), ('5',8), ('6',9), ('7',10), ('8',11), ('9',12), ('10',13), ('11',14), ('12',15), ('13',16), ('14',17), ('15',18), ('16',19), ('17',20), ('18',21), ('19',22), ('20',23), ('21',24), ('22',25), ('23',26), ('24',27), ('25',28), ('26',29), ('27',30), ('28',31), ('29',32), ('30',33), ('Çatı katı',34), ('Müstakil',35)) AS v(deger, sira)
 WHERE k.slug = 'emlak-turistik-tesis' AND t.alan_adi = 'bulundugu_kat'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'kat_sayisi', 'Binadaki kat sayısı', false, 'sayi', 7 FROM kategoriler k WHERE k.slug = 'emlak-turistik-tesis'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'kat_sayisi');
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'banyo_sayisi', 'Banyo sayısı', false, 'secim', 8 FROM kategoriler k WHERE k.slug = 'emlak-turistik-tesis'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'banyo_sayisi');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Yok',0), ('1',1), ('2',2), ('3',3), ('4+',4)) AS v(deger, sira)
 WHERE k.slug = 'emlak-turistik-tesis' AND t.alan_adi = 'banyo_sayisi'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'isitma', 'Isıtma', true, 'secim', 9 FROM kategoriler k WHERE k.slug = 'emlak-turistik-tesis'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'isitma');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Kombi (doğalgaz)',0), ('Merkezi',1), ('Merkezi (pay ölçer)',2), ('Yerden ısıtma',3), ('Klima',4), ('Soba',5), ('Isı pompası',6), ('Yok',7)) AS v(deger, sira)
 WHERE k.slug = 'emlak-turistik-tesis' AND t.alan_adi = 'isitma'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'esyali', 'Eşyalı', false, 'secim', 10 FROM kategoriler k WHERE k.slug = 'emlak-turistik-tesis'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'esyali');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Evet',0), ('Hayır',1)) AS v(deger, sira)
 WHERE k.slug = 'emlak-turistik-tesis' AND t.alan_adi = 'esyali'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'site_icerisinde', 'Site içerisinde', false, 'secim', 11 FROM kategoriler k WHERE k.slug = 'emlak-turistik-tesis'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'site_icerisinde');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Evet',0), ('Hayır',1)) AS v(deger, sira)
 WHERE k.slug = 'emlak-turistik-tesis' AND t.alan_adi = 'site_icerisinde'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'aidat', 'Aidat (₺ / ay)', false, 'sayi', 12 FROM kategoriler k WHERE k.slug = 'emlak-turistik-tesis'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'aidat');
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'krediye_uygun', 'Krediye uygun', false, 'secim', 13 FROM kategoriler k WHERE k.slug = 'emlak-turistik-tesis'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'krediye_uygun');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Evet',0), ('Hayır',1), ('Bilmiyorum',2)) AS v(deger, sira)
 WHERE k.slug = 'emlak-turistik-tesis' AND t.alan_adi = 'krediye_uygun'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'tapu_durumu', 'Tapu durumu', true, 'secim', 14 FROM kategoriler k WHERE k.slug = 'emlak-turistik-tesis'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'tapu_durumu');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Kat mülkiyetli',0), ('Kat irtifaklı',1), ('Hisseli tapu',2), ('Müstakil tapulu',3), ('Arsa tapulu',4), ('Kooperatif',5)) AS v(deger, sira)
 WHERE k.slug = 'emlak-turistik-tesis' AND t.alan_adi = 'tapu_durumu'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'kimden', 'Kimden', true, 'secim', 15 FROM kategoriler k WHERE k.slug = 'emlak-turistik-tesis'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'kimden');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Sahibinden',0), ('Emlak ofisinden',1), ('İnşaat firmasından',2)) AS v(deger, sira)
 WHERE k.slug = 'emlak-turistik-tesis' AND t.alan_adi = 'kimden'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'depozito', 'Depozito (₺)', false, 'sayi', 16 FROM kategoriler k WHERE k.slug = 'emlak-turistik-tesis'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'depozito');
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'aylik_kira', 'Aylık kira (₺, devren)', false, 'sayi', 17 FROM kategoriler k WHERE k.slug = 'emlak-turistik-tesis'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'aylik_kira');

-- özellikler: emlak-devre-mulk
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'ilan_tipi', 'İlan tipi', true, 'secim', 1 FROM kategoriler k WHERE k.slug = 'emlak-devre-mulk'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'ilan_tipi');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Satılık',0), ('Kiralık',1), ('Devren',2), ('Günlük Kiralık',3)) AS v(deger, sira)
 WHERE k.slug = 'emlak-devre-mulk' AND t.alan_adi = 'ilan_tipi'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'm2_brut', 'm² (brüt)', true, 'sayi', 2 FROM kategoriler k WHERE k.slug = 'emlak-devre-mulk'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'm2_brut');
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'm2_net', 'm² (net)', true, 'sayi', 3 FROM kategoriler k WHERE k.slug = 'emlak-devre-mulk'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'm2_net');
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'oda_sayisi', 'Oda sayısı', true, 'secim', 4 FROM kategoriler k WHERE k.slug = 'emlak-devre-mulk'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'oda_sayisi');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Stüdyo (1+0)',0), ('1+1',1), ('2+1',2), ('3+1',3), ('4+1',4), ('5+1',5), ('6+ oda',6)) AS v(deger, sira)
 WHERE k.slug = 'emlak-devre-mulk' AND t.alan_adi = 'oda_sayisi'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'bina_yasi', 'Bina yaşı', true, 'secim', 5 FROM kategoriler k WHERE k.slug = 'emlak-devre-mulk'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'bina_yasi');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('0 (yeni)',0), ('1',1), ('2',2), ('3',3), ('4',4), ('5',5), ('6',6), ('7',7), ('8',8), ('9',9), ('10',10), ('11',11), ('12',12), ('13',13), ('14',14), ('15',15), ('16',16), ('17',17), ('18',18), ('19',19), ('20',20), ('21',21), ('22',22), ('23',23), ('24',24), ('25',25), ('26',26), ('27',27), ('28',28), ('29',29), ('30',30), ('31',31), ('32',32), ('33',33), ('34',34), ('35',35), ('36',36), ('37',37), ('38',38), ('39',39), ('40',40), ('40+',41)) AS v(deger, sira)
 WHERE k.slug = 'emlak-devre-mulk' AND t.alan_adi = 'bina_yasi'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'bulundugu_kat', 'Bulunduğu kat', true, 'secim', 6 FROM kategoriler k WHERE k.slug = 'emlak-devre-mulk'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'bulundugu_kat');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Bodrum',0), ('Bahçe katı',1), ('Giriş',2), ('Yüksek giriş',3), ('1',4), ('2',5), ('3',6), ('4',7), ('5',8), ('6',9), ('7',10), ('8',11), ('9',12), ('10',13), ('11',14), ('12',15), ('13',16), ('14',17), ('15',18), ('16',19), ('17',20), ('18',21), ('19',22), ('20',23), ('21',24), ('22',25), ('23',26), ('24',27), ('25',28), ('26',29), ('27',30), ('28',31), ('29',32), ('30',33), ('Çatı katı',34), ('Müstakil',35)) AS v(deger, sira)
 WHERE k.slug = 'emlak-devre-mulk' AND t.alan_adi = 'bulundugu_kat'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'kat_sayisi', 'Binadaki kat sayısı', false, 'sayi', 7 FROM kategoriler k WHERE k.slug = 'emlak-devre-mulk'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'kat_sayisi');
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'banyo_sayisi', 'Banyo sayısı', false, 'secim', 8 FROM kategoriler k WHERE k.slug = 'emlak-devre-mulk'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'banyo_sayisi');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Yok',0), ('1',1), ('2',2), ('3',3), ('4+',4)) AS v(deger, sira)
 WHERE k.slug = 'emlak-devre-mulk' AND t.alan_adi = 'banyo_sayisi'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'isitma', 'Isıtma', true, 'secim', 9 FROM kategoriler k WHERE k.slug = 'emlak-devre-mulk'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'isitma');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Kombi (doğalgaz)',0), ('Merkezi',1), ('Merkezi (pay ölçer)',2), ('Yerden ısıtma',3), ('Klima',4), ('Soba',5), ('Isı pompası',6), ('Yok',7)) AS v(deger, sira)
 WHERE k.slug = 'emlak-devre-mulk' AND t.alan_adi = 'isitma'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'esyali', 'Eşyalı', false, 'secim', 10 FROM kategoriler k WHERE k.slug = 'emlak-devre-mulk'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'esyali');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Evet',0), ('Hayır',1)) AS v(deger, sira)
 WHERE k.slug = 'emlak-devre-mulk' AND t.alan_adi = 'esyali'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'site_icerisinde', 'Site içerisinde', false, 'secim', 11 FROM kategoriler k WHERE k.slug = 'emlak-devre-mulk'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'site_icerisinde');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Evet',0), ('Hayır',1)) AS v(deger, sira)
 WHERE k.slug = 'emlak-devre-mulk' AND t.alan_adi = 'site_icerisinde'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'aidat', 'Aidat (₺ / ay)', false, 'sayi', 12 FROM kategoriler k WHERE k.slug = 'emlak-devre-mulk'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'aidat');
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'krediye_uygun', 'Krediye uygun', false, 'secim', 13 FROM kategoriler k WHERE k.slug = 'emlak-devre-mulk'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'krediye_uygun');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Evet',0), ('Hayır',1), ('Bilmiyorum',2)) AS v(deger, sira)
 WHERE k.slug = 'emlak-devre-mulk' AND t.alan_adi = 'krediye_uygun'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'tapu_durumu', 'Tapu durumu', true, 'secim', 14 FROM kategoriler k WHERE k.slug = 'emlak-devre-mulk'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'tapu_durumu');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Kat mülkiyetli',0), ('Kat irtifaklı',1), ('Hisseli tapu',2), ('Müstakil tapulu',3), ('Arsa tapulu',4), ('Kooperatif',5)) AS v(deger, sira)
 WHERE k.slug = 'emlak-devre-mulk' AND t.alan_adi = 'tapu_durumu'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'kimden', 'Kimden', true, 'secim', 15 FROM kategoriler k WHERE k.slug = 'emlak-devre-mulk'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'kimden');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Sahibinden',0), ('Emlak ofisinden',1), ('İnşaat firmasından',2)) AS v(deger, sira)
 WHERE k.slug = 'emlak-devre-mulk' AND t.alan_adi = 'kimden'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'depozito', 'Depozito (₺)', false, 'sayi', 16 FROM kategoriler k WHERE k.slug = 'emlak-devre-mulk'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'depozito');
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'aylik_kira', 'Aylık kira (₺, devren)', false, 'sayi', 17 FROM kategoriler k WHERE k.slug = 'emlak-devre-mulk'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'aylik_kira');

-- özellikler: kiralama-arac-kiralama
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'fiyat_birimi', 'Fiyat birimi', true, 'secim', 1 FROM kategoriler k WHERE k.slug = 'kiralama-arac-kiralama'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'fiyat_birimi');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Günlük',0), ('Haftalık',1), ('Aylık',2)) AS v(deger, sira)
 WHERE k.slug = 'kiralama-arac-kiralama' AND t.alan_adi = 'fiyat_birimi'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'kapasite', 'Kapasite (kişi)', true, 'sayi', 2 FROM kategoriler k WHERE k.slug = 'kiralama-arac-kiralama'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'kapasite');
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'min_sure', 'En az kiralama süresi', true, 'secim', 3 FROM kategoriler k WHERE k.slug = 'kiralama-arac-kiralama'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'min_sure');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('1 gün',0), ('2 gün',1), ('3 gün',2), ('1 hafta',3), ('1 ay',4)) AS v(deger, sira)
 WHERE k.slug = 'kiralama-arac-kiralama' AND t.alan_adi = 'min_sure'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'surucu', 'Sürücü', true, 'secim', 4 FROM kategoriler k WHERE k.slug = 'kiralama-arac-kiralama'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'surucu');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Sürücülü',0), ('Sürücüsüz',1), ('İkisi de olur',2)) AS v(deger, sira)
 WHERE k.slug = 'kiralama-arac-kiralama' AND t.alan_adi = 'surucu'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'teslim', 'Teslim yeri', false, 'secim', 5 FROM kategoriler k WHERE k.slug = 'kiralama-arac-kiralama'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'teslim');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Adresime teslim',0), ('Benim adresimden alınır',1), ('Havalimanı / iskele',2)) AS v(deger, sira)
 WHERE k.slug = 'kiralama-arac-kiralama' AND t.alan_adi = 'teslim'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'depozito', 'Depozito (₺)', false, 'sayi', 6 FROM kategoriler k WHERE k.slug = 'kiralama-arac-kiralama'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'depozito');

-- özellikler: kiralama-ev-konut-kiralama
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'fiyat_birimi', 'Fiyat birimi', true, 'secim', 1 FROM kategoriler k WHERE k.slug = 'kiralama-ev-konut-kiralama'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'fiyat_birimi');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Günlük',0), ('Haftalık',1), ('Aylık',2)) AS v(deger, sira)
 WHERE k.slug = 'kiralama-ev-konut-kiralama' AND t.alan_adi = 'fiyat_birimi'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'oda_sayisi', 'Oda sayısı', true, 'secim', 2 FROM kategoriler k WHERE k.slug = 'kiralama-ev-konut-kiralama'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'oda_sayisi');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Stüdyo (1+0)',0), ('1+1',1), ('2+1',2), ('3+1',3), ('4+1',4), ('5+ oda',5)) AS v(deger, sira)
 WHERE k.slug = 'kiralama-ev-konut-kiralama' AND t.alan_adi = 'oda_sayisi'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'kapasite', 'Kaç kişi kalabilir?', true, 'sayi', 3 FROM kategoriler k WHERE k.slug = 'kiralama-ev-konut-kiralama'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'kapasite');
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'min_sure', 'En az kiralama süresi', true, 'secim', 4 FROM kategoriler k WHERE k.slug = 'kiralama-ev-konut-kiralama'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'min_sure');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('1 gün',0), ('2 gün',1), ('3 gün',2), ('1 hafta',3), ('1 ay',4)) AS v(deger, sira)
 WHERE k.slug = 'kiralama-ev-konut-kiralama' AND t.alan_adi = 'min_sure'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'teslim', 'Giriş / çıkış', false, 'secim', 5 FROM kategoriler k WHERE k.slug = 'kiralama-ev-konut-kiralama'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'teslim');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Giriş 14:00 · çıkış 11:00',0), ('Esnek',1), ('Anahtar teslimi',2)) AS v(deger, sira)
 WHERE k.slug = 'kiralama-ev-konut-kiralama' AND t.alan_adi = 'teslim'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'evcil_hayvan', 'Evcil hayvan', false, 'secim', 6 FROM kategoriler k WHERE k.slug = 'kiralama-ev-konut-kiralama'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'evcil_hayvan');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Kabul edilir',0), ('Kabul edilmez',1)) AS v(deger, sira)
 WHERE k.slug = 'kiralama-ev-konut-kiralama' AND t.alan_adi = 'evcil_hayvan'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'depozito', 'Depozito (₺)', false, 'sayi', 7 FROM kategoriler k WHERE k.slug = 'kiralama-ev-konut-kiralama'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'depozito');

-- özellikler: kiralama-tekne-yat-kiralama
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'fiyat_birimi', 'Fiyat birimi', true, 'secim', 1 FROM kategoriler k WHERE k.slug = 'kiralama-tekne-yat-kiralama'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'fiyat_birimi');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Günlük',0), ('Haftalık',1), ('Aylık',2)) AS v(deger, sira)
 WHERE k.slug = 'kiralama-tekne-yat-kiralama' AND t.alan_adi = 'fiyat_birimi'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'kapasite', 'Kapasite (kişi)', true, 'sayi', 2 FROM kategoriler k WHERE k.slug = 'kiralama-tekne-yat-kiralama'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'kapasite');
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'min_sure', 'En az kiralama süresi', true, 'secim', 3 FROM kategoriler k WHERE k.slug = 'kiralama-tekne-yat-kiralama'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'min_sure');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('1 gün',0), ('2 gün',1), ('3 gün',2), ('1 hafta',3), ('1 ay',4)) AS v(deger, sira)
 WHERE k.slug = 'kiralama-tekne-yat-kiralama' AND t.alan_adi = 'min_sure'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'surucu', 'Kaptan / mürettebat', true, 'secim', 4 FROM kategoriler k WHERE k.slug = 'kiralama-tekne-yat-kiralama'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'surucu');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Kaptanlı',0), ('Mürettebatlı',1), ('Kaptansız (belgeli)',2)) AS v(deger, sira)
 WHERE k.slug = 'kiralama-tekne-yat-kiralama' AND t.alan_adi = 'surucu'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'teslim', 'Teslim yeri', false, 'secim', 5 FROM kategoriler k WHERE k.slug = 'kiralama-tekne-yat-kiralama'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'teslim');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Adresime teslim',0), ('Benim adresimden alınır',1), ('Havalimanı / iskele',2)) AS v(deger, sira)
 WHERE k.slug = 'kiralama-tekne-yat-kiralama' AND t.alan_adi = 'teslim'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'depozito', 'Depozito (₺)', false, 'sayi', 6 FROM kategoriler k WHERE k.slug = 'kiralama-tekne-yat-kiralama'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'depozito');

-- özellikler: kiralama-otobus-minibus
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'fiyat_birimi', 'Fiyat birimi', true, 'secim', 1 FROM kategoriler k WHERE k.slug = 'kiralama-otobus-minibus'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'fiyat_birimi');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Günlük',0), ('Haftalık',1), ('Aylık',2)) AS v(deger, sira)
 WHERE k.slug = 'kiralama-otobus-minibus' AND t.alan_adi = 'fiyat_birimi'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'kapasite', 'Kapasite (kişi)', true, 'sayi', 2 FROM kategoriler k WHERE k.slug = 'kiralama-otobus-minibus'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'kapasite');
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'min_sure', 'En az kiralama süresi', true, 'secim', 3 FROM kategoriler k WHERE k.slug = 'kiralama-otobus-minibus'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'min_sure');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('1 gün',0), ('2 gün',1), ('3 gün',2), ('1 hafta',3), ('1 ay',4)) AS v(deger, sira)
 WHERE k.slug = 'kiralama-otobus-minibus' AND t.alan_adi = 'min_sure'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'surucu', 'Sürücü', true, 'secim', 4 FROM kategoriler k WHERE k.slug = 'kiralama-otobus-minibus'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'surucu');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Sürücülü',0), ('Sürücüsüz',1), ('İkisi de olur',2)) AS v(deger, sira)
 WHERE k.slug = 'kiralama-otobus-minibus' AND t.alan_adi = 'surucu'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'teslim', 'Teslim yeri', false, 'secim', 5 FROM kategoriler k WHERE k.slug = 'kiralama-otobus-minibus'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'teslim');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Adresime teslim',0), ('Benim adresimden alınır',1), ('Havalimanı / iskele',2)) AS v(deger, sira)
 WHERE k.slug = 'kiralama-otobus-minibus' AND t.alan_adi = 'teslim'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'depozito', 'Depozito (₺)', false, 'sayi', 6 FROM kategoriler k WHERE k.slug = 'kiralama-otobus-minibus'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'depozito');

-- özellikler: kiralama-is-makinesi-vinc
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'fiyat_birimi', 'Fiyat birimi', true, 'secim', 1 FROM kategoriler k WHERE k.slug = 'kiralama-is-makinesi-vinc'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'fiyat_birimi');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Günlük',0), ('Haftalık',1), ('Aylık',2)) AS v(deger, sira)
 WHERE k.slug = 'kiralama-is-makinesi-vinc' AND t.alan_adi = 'fiyat_birimi'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'kapasite', 'Kapasite (kişi)', false, 'sayi', 2 FROM kategoriler k WHERE k.slug = 'kiralama-is-makinesi-vinc'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'kapasite');
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'min_sure', 'En az kiralama süresi', true, 'secim', 3 FROM kategoriler k WHERE k.slug = 'kiralama-is-makinesi-vinc'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'min_sure');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('1 gün',0), ('2 gün',1), ('3 gün',2), ('1 hafta',3), ('1 ay',4)) AS v(deger, sira)
 WHERE k.slug = 'kiralama-is-makinesi-vinc' AND t.alan_adi = 'min_sure'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'surucu', 'Operatör', true, 'secim', 4 FROM kategoriler k WHERE k.slug = 'kiralama-is-makinesi-vinc'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'surucu');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Sürücülü',0), ('Sürücüsüz',1), ('İkisi de olur',2)) AS v(deger, sira)
 WHERE k.slug = 'kiralama-is-makinesi-vinc' AND t.alan_adi = 'surucu'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'teslim', 'Teslim yeri', false, 'secim', 5 FROM kategoriler k WHERE k.slug = 'kiralama-is-makinesi-vinc'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'teslim');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Adresime teslim',0), ('Benim adresimden alınır',1), ('Havalimanı / iskele',2)) AS v(deger, sira)
 WHERE k.slug = 'kiralama-is-makinesi-vinc' AND t.alan_adi = 'teslim'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'depozito', 'Depozito (₺)', false, 'sayi', 6 FROM kategoriler k WHERE k.slug = 'kiralama-is-makinesi-vinc'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'depozito');

-- özellikler: kiralama-alet-ekipman
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'fiyat_birimi', 'Fiyat birimi', true, 'secim', 1 FROM kategoriler k WHERE k.slug = 'kiralama-alet-ekipman'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'fiyat_birimi');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Günlük',0), ('Haftalık',1), ('Aylık',2)) AS v(deger, sira)
 WHERE k.slug = 'kiralama-alet-ekipman' AND t.alan_adi = 'fiyat_birimi'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'kapasite', 'Kapasite (kişi)', false, 'sayi', 2 FROM kategoriler k WHERE k.slug = 'kiralama-alet-ekipman'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'kapasite');
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'min_sure', 'En az kiralama süresi', true, 'secim', 3 FROM kategoriler k WHERE k.slug = 'kiralama-alet-ekipman'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'min_sure');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('1 gün',0), ('2 gün',1), ('3 gün',2), ('1 hafta',3), ('1 ay',4)) AS v(deger, sira)
 WHERE k.slug = 'kiralama-alet-ekipman' AND t.alan_adi = 'min_sure'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'teslim', 'Teslim yeri', false, 'secim', 4 FROM kategoriler k WHERE k.slug = 'kiralama-alet-ekipman'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'teslim');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Adresime teslim',0), ('Benim adresimden alınır',1), ('Havalimanı / iskele',2)) AS v(deger, sira)
 WHERE k.slug = 'kiralama-alet-ekipman' AND t.alan_adi = 'teslim'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'depozito', 'Depozito (₺)', false, 'sayi', 5 FROM kategoriler k WHERE k.slug = 'kiralama-alet-ekipman'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'depozito');

-- özellikler: kiralama-etkinlik-organizasyon
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'fiyat_birimi', 'Fiyat birimi', true, 'secim', 1 FROM kategoriler k WHERE k.slug = 'kiralama-etkinlik-organizasyon'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'fiyat_birimi');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Günlük',0), ('Haftalık',1), ('Aylık',2)) AS v(deger, sira)
 WHERE k.slug = 'kiralama-etkinlik-organizasyon' AND t.alan_adi = 'fiyat_birimi'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'kapasite', 'Kapasite (kişi)', false, 'sayi', 2 FROM kategoriler k WHERE k.slug = 'kiralama-etkinlik-organizasyon'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'kapasite');
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'min_sure', 'En az kiralama süresi', true, 'secim', 3 FROM kategoriler k WHERE k.slug = 'kiralama-etkinlik-organizasyon'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'min_sure');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('1 gün',0), ('2 gün',1), ('3 gün',2), ('1 hafta',3), ('1 ay',4)) AS v(deger, sira)
 WHERE k.slug = 'kiralama-etkinlik-organizasyon' AND t.alan_adi = 'min_sure'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'teslim', 'Teslim yeri', false, 'secim', 4 FROM kategoriler k WHERE k.slug = 'kiralama-etkinlik-organizasyon'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'teslim');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Adresime teslim',0), ('Benim adresimden alınır',1), ('Havalimanı / iskele',2)) AS v(deger, sira)
 WHERE k.slug = 'kiralama-etkinlik-organizasyon' AND t.alan_adi = 'teslim'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'depozito', 'Depozito (₺)', false, 'sayi', 5 FROM kategoriler k WHERE k.slug = 'kiralama-etkinlik-organizasyon'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'depozito');

-- özellikler: kiralama-kamera-elektronik-kiralama
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'fiyat_birimi', 'Fiyat birimi', true, 'secim', 1 FROM kategoriler k WHERE k.slug = 'kiralama-kamera-elektronik-kiralama'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'fiyat_birimi');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Günlük',0), ('Haftalık',1), ('Aylık',2)) AS v(deger, sira)
 WHERE k.slug = 'kiralama-kamera-elektronik-kiralama' AND t.alan_adi = 'fiyat_birimi'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'kapasite', 'Kapasite (kişi)', false, 'sayi', 2 FROM kategoriler k WHERE k.slug = 'kiralama-kamera-elektronik-kiralama'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'kapasite');
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'min_sure', 'En az kiralama süresi', true, 'secim', 3 FROM kategoriler k WHERE k.slug = 'kiralama-kamera-elektronik-kiralama'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'min_sure');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('1 gün',0), ('2 gün',1), ('3 gün',2), ('1 hafta',3), ('1 ay',4)) AS v(deger, sira)
 WHERE k.slug = 'kiralama-kamera-elektronik-kiralama' AND t.alan_adi = 'min_sure'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'teslim', 'Teslim yeri', false, 'secim', 4 FROM kategoriler k WHERE k.slug = 'kiralama-kamera-elektronik-kiralama'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'teslim');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Adresime teslim',0), ('Benim adresimden alınır',1), ('Havalimanı / iskele',2)) AS v(deger, sira)
 WHERE k.slug = 'kiralama-kamera-elektronik-kiralama' AND t.alan_adi = 'teslim'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'depozito', 'Depozito (₺)', false, 'sayi', 5 FROM kategoriler k WHERE k.slug = 'kiralama-kamera-elektronik-kiralama'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'depozito');

-- özellikler: fabrika-satisi
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'min_siparis', 'Minimum sipariş', true, 'sayi', 1 FROM kategoriler k WHERE k.slug = 'fabrika-satisi'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'min_siparis');
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'satis_birimi', 'Satış birimi', true, 'secim', 2 FROM kategoriler k WHERE k.slug = 'fabrika-satisi'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'satis_birimi');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Adet',0), ('Koli',1), ('Kg',2), ('Metre',3), ('m²',4), ('Palet',5)) AS v(deger, sira)
 WHERE k.slug = 'fabrika-satisi' AND t.alan_adi = 'satis_birimi'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'stok_miktari', 'Stok miktarı', false, 'sayi', 3 FROM kategoriler k WHERE k.slug = 'fabrika-satisi'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'stok_miktari');
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'uretim_yeri', 'Üretim yeri', true, 'metin', 4 FROM kategoriler k WHERE k.slug = 'fabrika-satisi'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'uretim_yeri');
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'urun_durumu', 'Ürün durumu', true, 'secim', 5 FROM kategoriler k WHERE k.slug = 'fabrika-satisi'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'urun_durumu');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Sıfır (yeni üretim)',0), ('Stok fazlası',1), ('Defolu / 2. kalite',2)) AS v(deger, sira)
 WHERE k.slug = 'fabrika-satisi' AND t.alan_adi = 'urun_durumu'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'numune', 'Numune', false, 'secim', 6 FROM kategoriler k WHERE k.slug = 'fabrika-satisi'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'numune');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Numune gönderilebilir',0), ('Numune yok',1)) AS v(deger, sira)
 WHERE k.slug = 'fabrika-satisi' AND t.alan_adi = 'numune'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'fason', 'Özel üretim (fason)', false, 'secim', 7 FROM kategoriler k WHERE k.slug = 'fabrika-satisi'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'fason');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Yapılır',0), ('Yapılmaz',1)) AS v(deger, sira)
 WHERE k.slug = 'fabrika-satisi' AND t.alan_adi = 'fason'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'fatura', 'Fatura', false, 'secim', 8 FROM kategoriler k WHERE k.slug = 'fabrika-satisi'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'fatura');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Faturalı',0), ('Faturasız',1)) AS v(deger, sira)
 WHERE k.slug = 'fabrika-satisi' AND t.alan_adi = 'fatura'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'toplu_indirim', 'Toplu alım indirimi', false, 'metin', 9 FROM kategoriler k WHERE k.slug = 'fabrika-satisi'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'toplu_indirim');

-- Araba > Araba (id 16, slug araba-araba): fehlende Felder aus der Maske, Yakıt/Vites wie in der Maske Pflicht
-- (in Araba gibt es am 02.12.2026 keine İlanlar, Bearbeiten alter İlanlar bricht also nicht).
-- özellikler: araba-araba
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'kimden', 'Kimden', true, 'secim', 9 FROM kategoriler k WHERE k.slug = 'araba-araba'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'kimden');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Sahibinden',0), ('Galeriden',1), ('Yetkili bayiden',2)) AS v(deger, sira)
 WHERE k.slug = 'araba-araba' AND t.alan_adi = 'kimden'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'takas', 'Takas', false, 'secim', 10 FROM kategoriler k WHERE k.slug = 'araba-araba'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'takas');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Evet',0), ('Hayır',1)) AS v(deger, sira)
 WHERE k.slug = 'araba-araba' AND t.alan_adi = 'takas'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);

UPDATE kategori_ozellik_tanimlari t SET zorunlu = true FROM kategoriler k
 WHERE k.id = t.kategori_id AND k.slug = 'araba-araba' AND t.alan_adi IN ('yakit','vites') AND t.zorunlu IS DISTINCT FROM true;

-- Telefon: Pil sağlığı und Kutu/fatura fuer die Handy-Gruppen (optional; bestehende Pflichtangaben unveraendert,
-- damit bestehende Telefon-İlanlar beim Bearbeiten nicht an neuen Pflichtfeldern scheitern).
-- özellikler: iphone-ios
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'pil_sagligi', 'Pil sağlığı (%)', false, 'sayi', 5 FROM kategoriler k WHERE k.slug = 'iphone-ios'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'pil_sagligi');
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'kutu_fatura', 'Kutu / fatura', false, 'secim', 6 FROM kategoriler k WHERE k.slug = 'iphone-ios'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'kutu_fatura');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Kutu + fatura',0), ('Sadece kutu',1), ('Yok',2)) AS v(deger, sira)
 WHERE k.slug = 'iphone-ios' AND t.alan_adi = 'kutu_fatura'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);

-- özellikler: android-telefon
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'pil_sagligi', 'Pil sağlığı (%)', false, 'sayi', 5 FROM kategoriler k WHERE k.slug = 'android-telefon'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'pil_sagligi');
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'kutu_fatura', 'Kutu / fatura', false, 'secim', 6 FROM kategoriler k WHERE k.slug = 'android-telefon'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'kutu_fatura');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Kutu + fatura',0), ('Sadece kutu',1), ('Yok',2)) AS v(deger, sira)
 WHERE k.slug = 'android-telefon' AND t.alan_adi = 'kutu_fatura'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);

-- özellikler: diger-cep
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'pil_sagligi', 'Pil sağlığı (%)', false, 'sayi', 5 FROM kategoriler k WHERE k.slug = 'diger-cep'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'pil_sagligi');
INSERT INTO kategori_ozellik_tanimlari (kategori_id, alan_adi, etiket, zorunlu, tip, sira)
SELECT k.id, 'kutu_fatura', 'Kutu / fatura', false, 'secim', 6 FROM kategoriler k WHERE k.slug = 'diger-cep'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari t WHERE t.kategori_id = k.id AND t.alan_adi = 'kutu_fatura');
INSERT INTO kategori_ozellik_secenekleri (tanim_id, deger, sira)
SELECT t.id, v.deger, v.sira FROM kategori_ozellik_tanimlari t JOIN kategoriler k ON k.id = t.kategori_id
  CROSS JOIN (VALUES ('Kutu + fatura',0), ('Sadece kutu',1), ('Yok',2)) AS v(deger, sira)
 WHERE k.slug = 'diger-cep' AND t.alan_adi = 'kutu_fatura'
   AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_secenekleri s WHERE s.tanim_id = t.id AND s.deger = v.deger);

GRANT SELECT, INSERT, UPDATE, DELETE ON kategoriler, kategori_ozellik_tanimlari, kategori_ozellik_secenekleri TO sattigitti;
GRANT USAGE, SELECT ON SEQUENCE kategoriler_id_seq, kategori_ozellik_tanimlari_id_seq, kategori_ozellik_secenekleri_id_seq TO sattigitti;

COMMIT;
