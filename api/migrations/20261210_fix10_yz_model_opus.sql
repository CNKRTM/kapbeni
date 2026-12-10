-- ════════════════════════════════════════════════════════════════════════════
--  Fix-Paket 10 (10.12.2026) – YZ-Modell zurück auf Opus (Burak: „bei Opus bleiben“)
--    - site_ayarlari.yz_bulut_model: Fix 8b (20261210_fix8b_2) hatte es von claude-opus-5-5 auf
--      claude-haiku-5-5 umgestellt (admin_log 3079). Zurück auf claude-opus-5-5, mit admin_log
--      (yontem SISTEM). Die Haiku-Anweisungen in 20261210_fix8b_2 sind auskommentiert, die Standards im
--      Code (lib/yzBulut, lib/yzKategori, Admin-Seite) stehen ebenfalls auf Opus.
--    - Die Moderation (Admin › Entegrasyonlar › Claude, KAPBENI_MOD_MODEL) ist eine eigene Einstellung
--      und bleibt unverändert.
--  Idempotent: schreibt nur, wenn der Wert nicht schon Opus ist.
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;

INSERT INTO site_ayarlari(anahtar, deger) VALUES ('yz_bulut_model', 'claude-opus-5-5')
ON CONFLICT (anahtar) DO NOTHING;

INSERT INTO admin_log(admin_id, modul, aksiyon, olay, hedef_tip, hedef_id, onceki, sonraki, sebep, yontem, yol)
SELECT NULL, 'kategoriler', 'duzenle', 'yz.ayarlar', 'site_ayarlari', 'yz_bulut_model',
       jsonb_build_object('yz_bulut_model', deger),
       jsonb_build_object('yz_bulut_model', 'claude-opus-5-5', 'grund', 'Fix 10: zurück auf Opus (Burak „bei Opus bleiben“)'),
       'Burak 10.12.2026: bei Opus bleiben', 'SISTEM', 'sistem:migration 20261210_fix10_yz_model_opus'
  FROM site_ayarlari WHERE anahtar='yz_bulut_model' AND deger <> 'claude-opus-5-5';
UPDATE site_ayarlari SET deger='claude-opus-5-5' WHERE anahtar='yz_bulut_model' AND deger <> 'claude-opus-5-5';

COMMIT;
