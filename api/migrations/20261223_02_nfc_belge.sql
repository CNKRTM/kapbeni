-- Sitzung 26 (08.12.2026): NFC-Kimlik für alle eMRTD nach ICAO 9303 (fremde Pässe/ID-Karten).
-- Nur eine neue Spalte (idempotent), keine Datenänderung am Bestand.
-- kimlik_belge_hmac: HMAC-SHA256 über Ausstellerstaat + Dokumentnummer (kein Klartext), für die
-- Dublettenprüfung bei Dokumenten ohne TCKN/YKN (eine Person = ein Bireysel-Konto).
ALTER TABLE users ADD COLUMN IF NOT EXISTS kimlik_belge_hmac varchar(64);
CREATE INDEX IF NOT EXISTS users_kimlik_belge_hmac_idx ON users (kimlik_belge_hmac) WHERE kimlik_belge_hmac IS NOT NULL;
