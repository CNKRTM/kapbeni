-- Portalbewertung: Kontolöschung an Compendus Security melden (Status 'geri_al' bis zur Bestätigung). Idempotent.
BEGIN;
ALTER TABLE portal_davetleri DROP CONSTRAINT IF EXISTS portal_davetleri_durum_check;
ALTER TABLE portal_davetleri ADD CONSTRAINT portal_davetleri_durum_check
  CHECK (durum IN ('bekliyor','gonderildi','atlandi','hata','red','geri_al'));
DROP INDEX IF EXISTS portal_davetleri_bekleyen_idx;
CREATE INDEX portal_davetleri_bekleyen_idx ON portal_davetleri (sonraki_at) WHERE durum IN ('bekliyor','geri_al');
COMMIT;
