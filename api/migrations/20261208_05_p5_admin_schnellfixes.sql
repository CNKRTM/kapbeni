-- P5 Admin-Schnellfixes (08.12.2026)
-- 1) Destek: Ungelesen-Markierung im Admin (Kundennachrichten nach admin_okundu_at gelten als neu)
-- 2) Muhasebe-Recht einschränken: sensible Teile der Kundenakte (Zeitleiste, IP & Cihaz, Belgeler,
--    Notlar, Uyarılar, Favoriler, Engeller, Şikayetler, Dışa aktar) bekommen das eigene Modul
--    'musteri_detay'. Rollen, die bisher musteriler:oku hatten, behalten den Zugriff – außer Muhasebe.
BEGIN;

ALTER TABLE support_tickets ADD COLUMN IF NOT EXISTS admin_okundu_at timestamptz;
-- Bestand: bereits beantwortete/geschlossene Tickets nicht als neu markieren
UPDATE support_tickets SET admin_okundu_at = COALESCE(updated_at, NOW())
 WHERE admin_okundu_at IS NULL AND durum IN ('cevaplandi', 'kapali');

-- admin, moderator: lesen + bearbeiten (Notiz, Belge-Prüfung wie bisher über musteriler:duzenle)
INSERT INTO admin_rol_yetki (rol_id, modul, aksiyon)
SELECT r.id, 'musteri_detay', a.aksiyon
  FROM admin_roller r CROSS JOIN (VALUES ('oku'), ('duzenle')) AS a(aksiyon)
 WHERE r.kod IN ('admin', 'moderator')
ON CONFLICT DO NOTHING;
-- destek: nur lesen (hatte bisher nur musteriler:oku)
INSERT INTO admin_rol_yetki (rol_id, modul, aksiyon)
SELECT r.id, 'musteri_detay', 'oku' FROM admin_roller r WHERE r.kod = 'destek'
ON CONFLICT DO NOTHING;
-- muhasebe: ausdrücklich ohne musteri_detay (falls jemand es per Matrix gesetzt hätte)
DELETE FROM admin_rol_yetki WHERE modul = 'musteri_detay' AND rol_id IN (SELECT id FROM admin_roller WHERE kod = 'muhasebe');

GRANT SELECT, INSERT, UPDATE ON support_tickets TO sattigitti;
GRANT SELECT, INSERT, UPDATE, DELETE ON admin_rol_yetki TO sattigitti;

COMMIT;
