-- Stufe C2 (07, 02.12.2026): İlan ausblenden durch Admin (ilan_durum='gizli'), Hinweise an Kunden.
-- Idempotent. Vorher: /usr/local/sbin/kapbeni-freeze.sh
ALTER TABLE ilanlar ADD COLUMN IF NOT EXISTS gizli_oncesi_durum varchar(30),
  ADD COLUMN IF NOT EXISTS gizli_sebep text,
  ADD COLUMN IF NOT EXISTS gizli_admin_id int,
  ADD COLUMN IF NOT EXISTS gizli_at timestamptz,
  ADD COLUMN IF NOT EXISTS gizli_kaynak varchar(20),
  ADD COLUMN IF NOT EXISTS admin_kontrol_at timestamptz,      -- „Sorun yok“ (Riskli İlanlar)
  ADD COLUMN IF NOT EXISTS admin_kontrol_id int;
ALTER TABLE kullanici_uyarilar ADD COLUMN IF NOT EXISTS okundu_at timestamptz;
CREATE INDEX IF NOT EXISTS kullanici_uyarilar_kullanici ON kullanici_uyarilar(kullanici_id, olusturma_tarihi DESC);
GRANT SELECT, INSERT, UPDATE ON kullanici_uyarilar TO sattigitti;
GRANT USAGE, SELECT ON SEQUENCE kullanici_uyarilar_id_seq TO sattigitti;
