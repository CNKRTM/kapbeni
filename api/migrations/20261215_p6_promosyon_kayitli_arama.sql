-- P6 (07.12.2026): Promosyon-E-Mails mit eigenem Schlüssel + Treffer-Benachrichtigung für Kayıtlı aramalar
-- Idempotent. Ändert keine bestehenden Werte (nur neue Spalten mit Standard).
BEGIN;

-- Werbe-E-Mails (ticari ileti, Gesetz 6563 / İYS): nur mit ausdrücklicher Zustimmung → Standard AUS.
-- Reine Info-Mails laufen weiter über users.bildirim_email.
ALTER TABLE users ADD COLUMN IF NOT EXISTS bildirim_promosyon boolean NOT NULL DEFAULT false;
-- Zeitpunkt der letzten Änderung der Zustimmung (Nachweis für İYS)
ALTER TABLE users ADD COLUMN IF NOT EXISTS bildirim_promosyon_at timestamptz;

-- Kayıtlı aramalar: bis wann wurden Treffer schon gemeldet (Cron „kayitli_arama“, lib/cron.js).
-- NULL = noch nie geprüft → der erste Lauf meldet nur Anzeigen nach dem Anlegen der Suche.
ALTER TABLE kayitli_aramalar ADD COLUMN IF NOT EXISTS son_bildirim_at timestamptz;

COMMIT;
