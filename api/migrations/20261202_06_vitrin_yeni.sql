-- Stufe C3 (07, 02.12.2026): Vitrin/Slider im Admin, Yeni-Etikett mit Ablaufdatum.
-- Idempotent. Vorher: /usr/local/sbin/kapbeni-freeze.sh
ALTER TABLE hero_slider ADD COLUMN IF NOT EXISTS ornek boolean NOT NULL DEFAULT false,   -- Musterinhalt, als „Örnek“ gekennzeichnet
  ADD COLUMN IF NOT EXISTS aciklama_admin text,                                           -- interne Notiz, nie öffentlich
  ADD COLUMN IF NOT EXISTS guncelleyen int,
  ADD COLUMN IF NOT EXISTS guncellendi_at timestamptz;

ALTER TABLE kategoriler ADD COLUMN IF NOT EXISTS yeni_bitis date;   -- „Yeni“ gilt bis einschließlich dieses Tages; NULL = unbegrenzt
-- Bestehende Yeni-Kategorien (Emlak, Kiralama, Fabrika Satışı, seit 02.12.2026): 60 Tage
UPDATE kategoriler SET yeni_bitis = DATE '2026-12-02' + 60 WHERE COALESCE(yeni,false) AND yeni_bitis IS NULL;

GRANT SELECT, INSERT, UPDATE, DELETE ON hero_slider TO sattigitti;
GRANT USAGE, SELECT ON SEQUENCE hero_slider_id_seq TO sattigitti;
GRANT SELECT, UPDATE ON kategoriler TO sattigitti;
