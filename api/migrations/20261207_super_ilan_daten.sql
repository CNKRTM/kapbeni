-- ════════════════════════════════════════════════════════════════════════════
--  Süper İlan – Datenteil (Sitzung 21, 07.12.2026). ÄNDERT DATEN → erst beim Deploy ausführen,
--  VOR dem pm2-Reload der API, NACH 20261207_super_ilan.sql. Vorher /usr/local/sbin/kapbeni-freeze.sh.
--  Trocken testen: sed 's/^COMMIT;/ROLLBACK;/' <datei> | sudo -u postgres psql -d sattigitti_db -v ON_ERROR_STOP=1
--
--  1. boost_bitis aus boost_kalan_gun (Süper ab jetzt „bis Datum“). Muster-İlanlar (test_verisi, Seed
--     ornek-ilanlar.js setzte boost_kalan_gun=NULL = „ohne Ablauf“) bekommen 30 Tage.
--  2. Alte Merker (vitamin_tier zirve/plus, one_cikarildi mit Enddatum in der Zukunft) → Süper bis zu diesem Datum
--     (heute 0 Zeilen; nur der Vollständigkeit halber). Danach werden sie nicht mehr gelesen.
--  3. paketler-Fehler: „Kurumsal 1 Ay“ sure_gun 60 → 30; „Kurumsal 12 Ay“ İlan hakkı 100 → 300 (Vorschlag, über 6 Ay = 150).
--  4. vitamin_paketler deaktivieren und neutral umbenennen (keine letgo-/sahibinden-Begriffe mehr in Admin/Oberfläche).
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;

-- 1. Backfill
UPDATE ilanlar SET boost_type = 'super',
       boost_bitis = now() + make_interval(days => boost_kalan_gun)
 WHERE boost_type IS NOT NULL AND boost_bitis IS NULL AND COALESCE(boost_kalan_gun, 0) > 0;

UPDATE ilanlar SET boost_bitis = now() + interval '30 days', boost_kalan_gun = 30
 WHERE boost_type = 'super' AND boost_bitis IS NULL AND boost_kalan_gun IS NULL AND test_verisi;

-- übrige Boost-Reste ohne Laufzeit sind kein Süper mehr
UPDATE ilanlar SET boost_type = NULL, boost_kalan_gun = 0
 WHERE boost_type IS NOT NULL AND boost_bitis IS NULL;

-- 2. Alte Merker mit Enddatum in der Zukunft übernehmen (nur wenn nicht schon länger Süper)
UPDATE ilanlar SET boost_type = 'super',
       boost_bitis = GREATEST(COALESCE(boost_bitis, now()), COALESCE(one_cikaris_bitis, vitamin_bitis_tarihi AT TIME ZONE 'Europe/Istanbul'))
 WHERE (vitamin_tier IN ('zirve','plus') AND vitamin_bitis_tarihi AT TIME ZONE 'Europe/Istanbul' > now())
    OR (one_cikarildi AND one_cikaris_bitis > now());

-- abgeleitete Resttage (Kompatibilität)
UPDATE ilanlar SET boost_kalan_gun = GREATEST(0, CEIL(EXTRACT(EPOCH FROM (boost_bitis - now())) / 86400))::int
 WHERE boost_type = 'super' AND boost_bitis IS NOT NULL;

-- 3. paketler (nur wenn noch die fehlerhaften Werte drinstehen)
UPDATE paketler SET sure_gun = 30   WHERE isim = 'Kurumsal 1 Ay'  AND hesap_tipi = 'kurumsal' AND sure_gun = 60;
UPDATE paketler SET ilan_hakki = 300 WHERE isim = 'Kurumsal 12 Ay' AND hesap_tipi = 'kurumsal' AND ilan_hakki = 100;

-- 4. vitamin_paketler aus
UPDATE vitamin_paketler SET aktif = false, etiket = NULL,
       ad = 'eski_paket_' || id, aciklama = 'Kullanılmıyor (07.12.2026, yerine Süper İlan)'
 WHERE aktif OR ad NOT LIKE 'eski_paket_%';

COMMIT;
