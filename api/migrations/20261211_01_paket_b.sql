-- ════════════════════════════════════════════════════════════════════════════
--  Paket B (Sammelliste 4, Punkte 4, 5, 6, 13) – 07.12.2026
--  P4  Bewertung nach dem Kauf: gegenseitig + blind, Namenswahl, Teilnoten, Übergabe, Erinnerungen
--  P5  Bankdaten des Verkäufers (verschlüsselt), Chat-Nachrichten 'banka' und 'sistem'
--  P6  Gegenangebot (Karşı teklif)
--  P13 Geri bildirim mit angehängtem İlan
--  Idempotent. GRANT an sattigitti (Tabellen + Sequenzen).
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;

-- ── P4: Bewertungen ─────────────────────────────────────────────────────────
ALTER TABLE degerlendirmeler ADD COLUMN IF NOT EXISTS guvenilirlik_puan integer;
ALTER TABLE degerlendirmeler ADD COLUMN IF NOT EXISTS ad_gosterim varchar(12) NOT NULL DEFAULT 'kisaltilmis';
ALTER TABLE degerlendirmeler ADD COLUMN IF NOT EXISTS teslim_sekli varchar(10);
ALTER TABLE degerlendirmeler ADD COLUMN IF NOT EXISTS gorunur_at timestamptz;
UPDATE degerlendirmeler SET gorunur_at = COALESCE(gorunur_at, created_at) WHERE gorunur_at IS NULL;

-- 'bekliyor' = blind: erst sichtbar, wenn beide bewertet haben oder 14 Tage vorbei sind
ALTER TABLE degerlendirmeler DROP CONSTRAINT IF EXISTS degerlendirmeler_durum_chk;
ALTER TABLE degerlendirmeler ADD CONSTRAINT degerlendirmeler_durum_chk
  CHECK (durum IN ('yayinda', 'gizli', 'bekliyor'));
ALTER TABLE degerlendirmeler DROP CONSTRAINT IF EXISTS degerlendirmeler_ad_gosterim_chk;
ALTER TABLE degerlendirmeler ADD CONSTRAINT degerlendirmeler_ad_gosterim_chk
  CHECK (ad_gosterim IN ('adimla', 'kisaltilmis', 'anonim'));
ALTER TABLE degerlendirmeler DROP CONSTRAINT IF EXISTS degerlendirmeler_teslim_chk;
ALTER TABLE degerlendirmeler ADD CONSTRAINT degerlendirmeler_teslim_chk
  CHECK (teslim_sekli IS NULL OR teslim_sekli IN ('elden', 'kargo'));
ALTER TABLE degerlendirmeler DROP CONSTRAINT IF EXISTS degerlendirmeler_teilnoten_chk;
ALTER TABLE degerlendirmeler ADD CONSTRAINT degerlendirmeler_teilnoten_chk CHECK (
  (teslimat_puan IS NULL OR teslimat_puan BETWEEN 1 AND 5) AND (iletisim_puan IS NULL OR iletisim_puan BETWEEN 1 AND 5) AND
  (urun_puan IS NULL OR urun_puan BETWEEN 1 AND 5) AND (guvenilirlik_puan IS NULL OR guvenilirlik_puan BETWEEN 1 AND 5));
CREATE INDEX IF NOT EXISTS degerlendirmeler_bekliyor_idx ON degerlendirmeler (gorunur_at) WHERE durum = 'bekliyor';

-- Satış kaydı: abgeschlossener Verkauf zwischen Verkäufer und Käufer (Satıldı mit Käufer
-- oder „Bu ürünü aldım“ + Bestätigung). Grundlage für Bewertungsfenster und Erinnerungen.
CREATE TABLE IF NOT EXISTS satis_kayitlari (
  id            bigserial PRIMARY KEY,
  ilan_id       integer REFERENCES ilanlar(id) ON DELETE SET NULL,
  ilan_baslik   text,
  satici_id     integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  alici_id      integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  konusma_id    integer REFERENCES konusmalar(id) ON DELETE SET NULL,
  teslim_sekli  varchar(10) NOT NULL DEFAULT 'elden' CHECK (teslim_sekli IN ('elden', 'kargo')),
  kaynak        varchar(10) NOT NULL CHECK (kaynak IN ('satildi', 'aldim')),
  durum         varchar(12) NOT NULL DEFAULT 'bekliyor' CHECK (durum IN ('bekliyor', 'onaylandi', 'reddedildi')),
  created_at    timestamptz NOT NULL DEFAULT now(),
  onay_at       timestamptz,
  kargo_at      timestamptz,
  hatirlatma1_at timestamptz,
  hatirlatma2_at timestamptz,
  test_verisi   boolean NOT NULL DEFAULT false
);
CREATE UNIQUE INDEX IF NOT EXISTS satis_kayitlari_tek ON satis_kayitlari (ilan_id, alici_id);
CREATE INDEX IF NOT EXISTS satis_kayitlari_hatirlatma_idx ON satis_kayitlari (onay_at) WHERE durum = 'onaylandi' AND hatirlatma2_at IS NULL;

-- ── P5: Bankdaten (IBAN verschlüsselt, AES-256-GCM, lib/banka.js) ───────────
CREATE TABLE IF NOT EXISTS banka_bilgileri (
  user_id     integer PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  zarf        jsonb NOT NULL,
  iban_son4   varchar(4) NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE mesajlar DROP CONSTRAINT IF EXISTS mesajlar_tip_check;
ALTER TABLE mesajlar ADD CONSTRAINT mesajlar_tip_check CHECK (tip IN ('metin', 'kargo', 'banka', 'sistem'));

-- ── P6: Gegenangebot ────────────────────────────────────────────────────────
ALTER TABLE teklifler ADD COLUMN IF NOT EXISTS karsi_fiyat numeric(10,2);
ALTER TABLE teklifler ADD COLUMN IF NOT EXISTS karsi_at timestamptz;
CREATE INDEX IF NOT EXISTS teklifler_ilan_alici_idx ON teklifler (ilan_id, alici_id, created_at);

-- ── P13: Geri bildirim mit İlan ─────────────────────────────────────────────
ALTER TABLE geri_bildirimler ADD COLUMN IF NOT EXISTS ilan_id integer REFERENCES ilanlar(id) ON DELETE SET NULL;
ALTER TABLE geri_bildirimler ADD COLUMN IF NOT EXISTS konusma_id integer REFERENCES konusmalar(id) ON DELETE SET NULL;

GRANT SELECT, INSERT, UPDATE, DELETE ON satis_kayitlari, banka_bilgileri TO sattigitti;
GRANT USAGE, SELECT ON SEQUENCE satis_kayitlari_id_seq TO sattigitti;

COMMIT;
