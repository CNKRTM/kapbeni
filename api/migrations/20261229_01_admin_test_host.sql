-- Admin-Testkonto nur über test.kapbeni.com (09.12.2026, Freigabe Burak).
-- sadece_test_host=true: Anmeldung und jede Admin-Anfrage nur, wenn sie über test.kapbeni.com kommt
-- (admin/server.js, Host-Header von nginx, nur über den lokalen Proxy). Auf kapbeni.com abgelehnt.
-- Rolle e2e_test: kleinste Rolle für Agenten-E2E – Zahlungen/Bestellungen/İade/Storno/Rechnungen,
-- admin_log, Kundenbenachrichtigungen und Nutzer ansehen, Storno/İade auslösen (finans:duzenle).
-- Keine Einstellungen/Entegrasyonlar/Secrets (ayarlar), keine Admin-Verwaltung (personel), keine Yedekleme.
-- Idempotent. Auf Prod NIE ein solches Konto anlegen.
BEGIN;
ALTER TABLE admin_users ADD COLUMN IF NOT EXISTS sadece_test_host boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN admin_users.sadece_test_host IS 'Nur über test.kapbeni.com nutzbar (Agenten-E2E, 09.12.2026)';

INSERT INTO admin_roller (kod, ad, aciklama, sistem)
VALUES ('e2e_test', 'E2E Test (yalnızca test.kapbeni.com)',
        'Otomatik test hesabı: ödeme, sipariş, iade/iptal, fatura, işlem günlüğü ve müşterileri görür; iade/iptal başlatabilir. Ayarlar, entegrasyonlar ve personel yönetimi yok.',
        false)
ON CONFLICT (kod) DO NOTHING;

INSERT INTO admin_rol_yetki (rol_id, modul, aksiyon)
SELECT r.id, v.modul, v.aksiyon
  FROM admin_roller r
 CROSS JOIN (VALUES
   ('dashboard', 'oku'),
   ('musteriler', 'oku'),
   ('musteri_detay', 'oku'),   -- Kundenakte inkl. „Müşteriye giden bildirimler“
   ('finans', 'oku'),          -- Siparişler, Ödemeler, Faturalar, İadeler
   ('finans', 'duzenle'),      -- İade/Storno auslösen (muhasebe.js: Y.yetki('finans','duzenle'))
   ('paketler', 'oku'),        -- Muhasebe: Abonelikler, Süper-Bestellungen, Kuponlar (nur lesen)
   ('uygulama', 'oku'),        -- Push-/Benachrichtigungsprotokoll der App (nur lesen)
   ('log', 'oku')              -- İşlem günlüğü (admin_log)
 ) AS v(modul, aksiyon)
 WHERE r.kod = 'e2e_test'
ON CONFLICT DO NOTHING;
COMMIT;
