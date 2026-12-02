-- ════════════════════════════════════════════════════════════════════════════
--  Stufe G2 (09, 02.12.2026): Kurumsal = „Kayıtlı satıcı“.
--  Pflichtangaben eines gewerblichen Verkäufers (Unvan, Vergi dairesi, VKN/TCKN,
--  MERSİS falls vorhanden, Ticaret/Esnaf sicil + Oda, Adresse, Telefon, E-Posta,
--  KEP falls vorhanden, Yetkili + T.C.). Abzeichen nur bei vollständigen Angaben
--  (users.kayitli_satici, gesetzt von api/src/lib/kurumsal.js). Jede Änderung
--  landet in kurumsal_bilgi_gecmisi. Keine Vorabprüfung von İlanlar.
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;

ALTER TABLE users ADD COLUMN IF NOT EXISTS isletme_turu varchar(10);
ALTER TABLE users ADD COLUMN IF NOT EXISTS ticaret_sicil_no varchar(40);
ALTER TABLE users ADD COLUMN IF NOT EXISTS oda_adi varchar(160);
ALTER TABLE users ADD COLUMN IF NOT EXISTS kep_adresi varchar(160);
ALTER TABLE users ADD COLUMN IF NOT EXISTS isletme_telefon varchar(20);
ALTER TABLE users ADD COLUMN IF NOT EXISTS isletme_eposta varchar(160);
ALTER TABLE users ADD COLUMN IF NOT EXISTS kayitli_satici boolean NOT NULL DEFAULT false;
ALTER TABLE users ADD COLUMN IF NOT EXISTS kayitli_satici_at timestamptz;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='users_isletme_turu_check') THEN
    ALTER TABLE users ADD CONSTRAINT users_isletme_turu_check CHECK (isletme_turu IS NULL OR isletme_turu IN ('sirket','sahis','esnaf'));
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS kurumsal_bilgi_gecmisi (
  id          bigserial PRIMARY KEY,
  user_id     integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  alan        varchar(40) NOT NULL,
  eski        text,
  yeni        text,
  degistiren  varchar(40) NOT NULL DEFAULT 'kullanici',   -- 'kullanici' | 'kayit' | 'admin:<id>' | 'sistem'
  ip          varchar(64),
  created_at  timestamptz NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS kurumsal_bilgi_gecmisi_user_idx ON kurumsal_bilgi_gecmisi(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS users_kayitli_satici_idx ON users(kayitli_satici) WHERE kayitli_satici;

-- Bestand: Kurumsal-Konten ohne Türangabe = Şirket (VKN 10-stellig) bzw. Şahıs (TCKN 11-stellig)
UPDATE users SET isletme_turu = CASE WHEN length(coalesce(vkn,''))=11 THEN 'sahis' ELSE 'sirket' END
 WHERE hesap_tipi='kurumsal' AND isletme_turu IS NULL;

GRANT SELECT, INSERT, UPDATE, DELETE ON kurumsal_bilgi_gecmisi TO sattigitti;
GRANT USAGE, SELECT ON SEQUENCE kurumsal_bilgi_gecmisi_id_seq TO sattigitti;

COMMIT;
