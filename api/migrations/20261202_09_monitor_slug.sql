-- 08-F (02.12.2026): Slug der Kategorie „Monitör“ (id 98) enthielt ein Leerzeichen ('monito r').
-- Damit war #/kategori/monito r nicht sauber verlinkbar. Idempotent.
UPDATE kategoriler SET slug = 'monitor' WHERE id = 98 AND slug = 'monito r'
  AND NOT EXISTS (SELECT 1 FROM kategoriler WHERE slug = 'monitor');
