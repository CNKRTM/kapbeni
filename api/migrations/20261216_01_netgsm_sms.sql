-- NetGSM SMS-Anbindung Stufe 1 (08.12.2026): Versandprotokoll + OTP-Grundlage.
-- Idempotent, ändert keine bestehenden Daten (nur neue Tabellen).
-- Telefonnummern werden nie im Klartext gespeichert: telefon_hash = HMAC-SHA256
-- (INTEGRATION_ENCRYPTION_KEY) über die E.164-Nummer, telefon_maske = 5** *** ** 12.
BEGIN;

-- Jeder Versuch über api/src/lib/sms/netgsm.js (auch abgelehnte wegen Limit/fehlender Daten).
-- Dient Rate-Limit (je Nummer/IP) und Fehleranalyse; Zugangsdaten stehen hier nie.
CREATE TABLE IF NOT EXISTS sms_gonderimleri (
  id            bigserial PRIMARY KEY,
  saglayici     varchar(20)  NOT NULL DEFAULT 'netgsm',
  amac          varchar(30)  NOT NULL,              -- test | test_cli | otp_<zweck>
  telefon_hash  varchar(64)  NOT NULL,
  telefon_maske varchar(20),
  ip            varchar(64),
  admin_id      integer REFERENCES admin_users(id) ON DELETE SET NULL,
  user_id       integer REFERENCES users(id) ON DELETE SET NULL,
  basarili      boolean      NOT NULL DEFAULT false,
  kod           varchar(20),                         -- NetGSM-Code (00, 30, 60 …) oder intern (LIMIT, EKSIK, KAPALI, AG)
  aciklama      text,                                -- Klartext zum Code
  job_id        varchar(80),
  sure_ms       integer,
  created_at    timestamptz  NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sms_gonderimleri_tel_idx ON sms_gonderimleri (telefon_hash, created_at DESC);
CREATE INDEX IF NOT EXISTS sms_gonderimleri_ip_idx  ON sms_gonderimleri (ip, created_at DESC);
CREATE INDEX IF NOT EXISTS sms_gonderimleri_zeit_idx ON sms_gonderimleri (created_at DESC);

-- Einmalcodes (Stufe 1: nur Grundlage, noch nirgends eingehängt).
-- kod_hash = HMAC-SHA256(Schlüssel, id-unabhängig: telefon_hash:amac:kod). 3 Min. gültig, max. Versuche.
CREATE TABLE IF NOT EXISTS sms_otp (
  id              bigserial PRIMARY KEY,
  amac            varchar(30)  NOT NULL,             -- z. B. telefon_dogrulama, sifre_sifirlama
  telefon_hash    varchar(64)  NOT NULL,
  user_id         integer REFERENCES users(id) ON DELETE CASCADE,
  kod_hash        varchar(64)  NOT NULL,
  deneme          integer      NOT NULL DEFAULT 0,
  max_deneme      integer      NOT NULL DEFAULT 5,
  son_gecerlilik  timestamptz  NOT NULL,
  durum           varchar(15)  NOT NULL DEFAULT 'acik' CHECK (durum IN ('acik','kullanildi','iptal','gonderilemedi','kilitli')),
  ip              varchar(64),
  gonderim_id     bigint REFERENCES sms_gonderimleri(id) ON DELETE SET NULL,
  created_at      timestamptz  NOT NULL DEFAULT now(),
  kullanildi_at   timestamptz
);
CREATE INDEX IF NOT EXISTS sms_otp_tel_idx ON sms_otp (telefon_hash, amac, created_at DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON sms_gonderimleri, sms_otp TO sattigitti;
GRANT USAGE, SELECT ON SEQUENCE sms_gonderimleri_id_seq, sms_otp_id_seq TO sattigitti;

COMMIT;
