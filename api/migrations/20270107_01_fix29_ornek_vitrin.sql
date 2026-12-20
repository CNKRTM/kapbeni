-- Fix 29 (Burak 20.12.2026): Örnek-Vitrin, Austausch-Automatik, Satıldı-Sichtbarkeit, Satıldı-Rückfrage.
-- Idempotent. Vorher /usr/local/sbin/kapbeni-freeze.sh.
-- Datenänderung an Muster-İlanlar macht NICHT diese Migration, sondern api/scripts/fix29-ornek-vitrin.js (--zeigen / --setzen).
BEGIN;

-- 1) Spalten an ilanlar
ALTER TABLE ilanlar ADD COLUMN IF NOT EXISTS ornek_vitrin boolean NOT NULL DEFAULT false;      -- Muster-İlan im Schaufenster
ALTER TABLE ilanlar ADD COLUMN IF NOT EXISTS ornek_super boolean NOT NULL DEFAULT false;       -- Örnek-Süper ohne Zeitablauf
ALTER TABLE ilanlar ADD COLUMN IF NOT EXISTS ornek_vitrin_ende_at timestamptz;                 -- wann durch echte İlan abgelöst
ALTER TABLE ilanlar ADD COLUMN IF NOT EXISTS vitrin_ausgleich_at timestamptz;                  -- echte İlan für den Austausch gezählt
ALTER TABLE ilanlar ADD COLUMN IF NOT EXISTS vitrin_super_ausgleich_at timestamptz;            -- echtes Süper für den Austausch gezählt

-- Bestand gilt als bereits gezählt: nur İlanlar, die ab jetzt öffentlich werden, lösen eine Örnek ab.
UPDATE ilanlar SET vitrin_ausgleich_at = now() WHERE vitrin_ausgleich_at IS NULL;
UPDATE ilanlar SET vitrin_super_ausgleich_at = now() WHERE vitrin_super_ausgleich_at IS NULL;

CREATE INDEX IF NOT EXISTS ilanlar_ornek_vitrin_idx ON ilanlar (created_at) WHERE ornek_vitrin AND ilan_durum = 'aktif';
CREATE INDEX IF NOT EXISTS ilanlar_vitrin_ausgleich_idx ON ilanlar (id) WHERE vitrin_ausgleich_at IS NULL;

-- 2) Rückfrage „Ürününü sattın mı? / Ürünü aldın mı?“
CREATE TABLE IF NOT EXISTS satildi_sorulari (
  id           serial PRIMARY KEY,
  ilan_id      integer NOT NULL REFERENCES ilanlar(id) ON DELETE CASCADE,
  user_id      integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  rol          varchar(10) NOT NULL CHECK (rol IN ('satici', 'alici')),
  anlass       varchar(10) NOT NULL CHECK (anlass IN ('teklif', 'konusma', 'sure')),
  anlass_ref   text NOT NULL,                       -- z. B. teklif:123, konusma:45, sure:2026-12-20
  karsi_id     integer REFERENCES users(id) ON DELETE SET NULL,   -- Gegenseite (Käufer bzw. Verkäufer)
  sayi         integer NOT NULL DEFAULT 1,          -- 1 = Frage, 2–3 = Erinnerungen
  son_soru_at  timestamptz NOT NULL DEFAULT now(),
  cevap        varchar(10) CHECK (cevap IN ('evet', 'hayir', 'satista')),
  cevap_at     timestamptz,
  kapandi_at   timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (ilan_id, user_id, anlass_ref)
);
CREATE INDEX IF NOT EXISTS satildi_sorulari_offen_idx ON satildi_sorulari (son_soru_at) WHERE kapandi_at IS NULL;
CREATE INDEX IF NOT EXISTS satildi_sorulari_ilan_idx ON satildi_sorulari (ilan_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON satildi_sorulari TO sattigitti;
GRANT USAGE, SELECT ON SEQUENCE satildi_sorulari_id_seq TO sattigitti;

-- 3) Einstellungen (Admin → Sistem Ayarları). Startzeit der Rückfrage: nur Ereignisse danach.
INSERT INTO site_ayarlari (anahtar, deger) VALUES
  ('ornek_vitrin_degisim', '1'),
  ('satildi_ilanlari_goster', '1'),
  ('satildi_gizle_esik', '1000'),
  ('satildi_soru_baslangic', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))
ON CONFLICT (anahtar) DO NOTHING;

COMMIT;
