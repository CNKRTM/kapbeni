-- NetGSM SMS-OTP Stufe 2 (08.12.2026): echte Handynummer-Bestätigung per SMS-Code.
-- telefon_dogrulanan = die E.164-Nummer, die per SMS-Code bestätigt wurde (stimmt sie nicht mehr
-- mit users.phone überein, gilt die Nummer als unbestätigt – jede Nummernänderung entwertet sie).
-- telefon_dogrulama_zamani = Zeitpunkt der Bestätigung. Ältere phone_verified/telefon_dogrulandi-Werte
-- stammen aus dem alten Festcode (123456) und zählen für die Kimlik-Prüfung NICHT.
BEGIN;
ALTER TABLE users ADD COLUMN IF NOT EXISTS telefon_dogrulanan varchar(20);
ALTER TABLE users ADD COLUMN IF NOT EXISTS telefon_dogrulama_zamani timestamptz;
-- Abfrage „offene Codes je Nummer/Zweck“ und Missbrauchssperre (gesperrte Codes der letzten 24 h)
CREATE INDEX IF NOT EXISTS sms_otp_durum_idx ON sms_otp (telefon_hash, durum, created_at DESC);
COMMIT;
