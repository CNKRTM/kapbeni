-- Burak 23.12.2026: Satıldı ohne Automatik (Rücknahme „Alıcı vazgeçti“), Händler-Erkennung für Privatkonten,
-- Wechsel zum Firmenkonto mit einmaligem Geschenk. Idempotent. Vorher /usr/local/sbin/kapbeni-freeze.sh.
BEGIN;

-- 1) Satıldı-Frage: dritte Antwort des Verkäufers
ALTER TABLE satildi_sorulari DROP CONSTRAINT IF EXISTS satildi_sorulari_cevap_check;
ALTER TABLE satildi_sorulari ADD CONSTRAINT satildi_sorulari_cevap_check CHECK (cevap IN ('evet','hayir','satista','vazgecti'));

-- 2) Satış kaydı: Rücknahme. iptal_at gesetzt = dieses Paar darf zu dieser Anzeige nicht bewerten (bis zu einem neuen bestätigten Verkauf)
ALTER TABLE satis_kayitlari DROP CONSTRAINT IF EXISTS satis_kayitlari_durum_check;
ALTER TABLE satis_kayitlari ADD CONSTRAINT satis_kayitlari_durum_check CHECK (durum IN ('bekliyor','onaylandi','reddedildi','iptal'));
ALTER TABLE satis_kayitlari ADD COLUMN IF NOT EXISTS iptal_at timestamptz;
ALTER TABLE satis_kayitlari ADD COLUMN IF NOT EXISTS adet integer NOT NULL DEFAULT 1;

-- 3) Händler-Erkennung: ein Stand je Privatkonto
CREATE TABLE IF NOT EXISTS ticari_inceleme (
  user_id       integer PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  durum         varchar(10) NOT NULL CHECK (durum IN ('uyari','engelli','serbest')),
  isaretler     jsonb NOT NULL DEFAULT '{}'::jsonb,        -- gezählte Signale, keine Inhalte
  uyari_at      timestamptz,
  engel_at      timestamptz,
  serbest_bitis timestamptz,                               -- Admin hat geprüft: bis dahin keine Automatik
  itiraz_at     timestamptz,
  itiraz_metin  text,
  admin_id      integer,
  admin_not     text,
  karar_at      timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ticari_inceleme_durum_idx ON ticari_inceleme (durum, updated_at DESC);
ALTER TABLE ticari_inceleme OWNER TO sattigitti;

-- 4) Firmenkonto: Zeitpunkt des Wechsels (sperrt ein neues Privatkonto mit derselben Kimlik)
ALTER TABLE users ADD COLUMN IF NOT EXISTS kurumsal_gecis_at timestamptz;

-- Geschenk einmal je Steuernummer. Nur HMAC der Nummer; bleibt bei Kontolöschung stehen (sonst mehrfach möglich).
CREATE TABLE IF NOT EXISTS kurumsal_hediye (
  vergi_hmac    text PRIMARY KEY,
  user_id       integer REFERENCES users(id) ON DELETE SET NULL,
  kontingent_id integer REFERENCES super_kontingent(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE kurumsal_hediye OWNER TO sattigitti;
DO $$ DECLARE c text; BEGIN
  SELECT conname INTO c FROM pg_constraint WHERE conrelid='super_kontingent'::regclass AND contype='c' AND pg_get_constraintdef(oid) LIKE '%kaynak%';
  IF c IS NOT NULL THEN EXECUTE format('ALTER TABLE super_kontingent DROP CONSTRAINT %I', c); END IF;
END $$;
ALTER TABLE super_kontingent ADD CONSTRAINT super_kontingent_kaynak_check CHECK (kaynak IN ('siparis','admin','hediye'));

-- 5) Jahresgrenze: der Zähler bleibt jetzt 12 Monate (vorher 30 Tage), lib/ilanSinir.js räumt selbst auf
COMMIT;
