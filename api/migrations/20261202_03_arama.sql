-- Stufe B (07, 02.12.2026): Suche über Meilisearch, Facetten, gespeicherte Suchen. Idempotent.
-- Vorher: /usr/local/sbin/kapbeni-freeze.sh
-- 1. arama_log: Suchbegriffe OHNE Personendaten (keine user_id, keine IP) fürs spätere Admin-KPI.
-- 2. kayitli_aramalar.filtreler: alle Filter einer gespeicherten Suche (Kategorie-Slug, İl/İlçe,
--    Durum, özellikler, Sortierung) als JSON; die alten Spalten bleiben für den Altbestand.
-- 3. „Kiralık Araçlar“ (id 21 unter Araba) bekommt die Preiseinheit wie Kiralama (Günlük/Haftalık/Aylık).
BEGIN;

CREATE TABLE IF NOT EXISTS arama_log (
  id             bigserial PRIMARY KEY,
  begriff        varchar(120) NOT NULL,
  treffer_sayisi integer NOT NULL DEFAULT 0,
  zaman          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS arama_log_zaman_idx ON arama_log(zaman);
CREATE INDEX IF NOT EXISTS arama_log_begriff_idx ON arama_log(begriff text_pattern_ops);
GRANT SELECT, INSERT, DELETE ON arama_log TO sattigitti;
GRANT USAGE, SELECT ON SEQUENCE arama_log_id_seq TO sattigitti;

ALTER TABLE kayitli_aramalar ADD COLUMN IF NOT EXISTS filtreler jsonb;
GRANT SELECT, INSERT, UPDATE, DELETE ON kayitli_aramalar TO sattigitti;
GRANT USAGE, SELECT ON SEQUENCE kayitli_aramalar_id_seq TO sattigitti;

DO $$
DECLARE kid int; tid int;
BEGIN
  SELECT id INTO kid FROM kategoriler WHERE slug='kiralik-araclar';
  IF kid IS NOT NULL AND NOT EXISTS (SELECT 1 FROM kategori_ozellik_tanimlari WHERE kategori_id=kid AND alan_adi='fiyat_birimi') THEN
    INSERT INTO kategori_ozellik_tanimlari(kategori_id, alan_adi, etiket, zorunlu, tip, sira)
      VALUES (kid, 'fiyat_birimi', 'Fiyat birimi', true, 'secim', 1) RETURNING id INTO tid;
    INSERT INTO kategori_ozellik_secenekleri(tanim_id, deger, sira)
      VALUES (tid, 'Günlük', 0), (tid, 'Haftalık', 1), (tid, 'Aylık', 2);
  END IF;
END $$;

COMMIT;
