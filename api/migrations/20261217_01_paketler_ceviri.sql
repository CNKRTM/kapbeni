-- P7 Paketler-Texte übersetzbar (Audit 24, 08.12.2026, GO Burak)
-- Neue Spalte paketler.ceviri: Übersetzungen der Paketnamen je Sprache.
-- Aufbau: {"_tr": "<türkischer Name, auf den sich die Übersetzung bezieht>",
--          "de": {"isim": "…"}, "en": {…}, "ar": {…}, "ru": {…}, "uk": {…}, "az": {…}}
-- "_tr" schützt vor veralteten Übersetzungen: Ändert der Admin den türkischen Namen,
-- liefert die API die Übersetzung nicht mehr aus (Rückfall auf den türkischen Namen).
-- Türkisch bleibt in paketler.isim (Standard und Rückfall). Preise und Zahlen unverändert.
BEGIN;

ALTER TABLE paketler ADD COLUMN IF NOT EXISTS ceviri jsonb NOT NULL DEFAULT '{}'::jsonb;

-- Übersetzungen nur für die heute vorhandenen Namen; nur setzen, wenn der Name noch stimmt
UPDATE paketler SET ceviri = jsonb_build_object('_tr', isim,
  'de', jsonb_build_object('isim', 'Privat kostenlos'),
  'en', jsonb_build_object('isim', 'Individual free'),
  'ar', jsonb_build_object('isim', 'فردي مجاني'),
  'ru', jsonb_build_object('isim', 'Частное лицо, бесплатно'),
  'uk', jsonb_build_object('isim', 'Приватна особа, безкоштовно'),
  'az', jsonb_build_object('isim', 'Fərdi pulsuz'))
WHERE isim = 'Bireysel Ücretsiz';

UPDATE paketler SET ceviri = jsonb_build_object('_tr', isim,
  'de', jsonb_build_object('isim', '10er-Paket'),
  'en', jsonb_build_object('isim', 'Pack of 10'),
  'ar', jsonb_build_object('isim', 'باقة 10 إعلانات'),
  'ru', jsonb_build_object('isim', 'Пакет на 10 объявлений'),
  'uk', jsonb_build_object('isim', 'Пакет на 10 оголошень'),
  'az', jsonb_build_object('isim', '10-luq paket'))
WHERE isim = '10''lu Paket';

UPDATE paketler SET ceviri = jsonb_build_object('_tr', isim,
  'de', jsonb_build_object('isim', 'Gewerblich 1 Monat'),
  'en', jsonb_build_object('isim', 'Business 1 month'),
  'ar', jsonb_build_object('isim', 'تجاري – شهر واحد'),
  'ru', jsonb_build_object('isim', 'Компания · 1 месяц'),
  'uk', jsonb_build_object('isim', 'Компанія · 1 місяць'),
  'az', jsonb_build_object('isim', 'Korporativ 1 ay'))
WHERE isim = 'Kurumsal 1 Ay';

UPDATE paketler SET ceviri = jsonb_build_object('_tr', isim,
  'de', jsonb_build_object('isim', 'Gewerblich 3 Monate'),
  'en', jsonb_build_object('isim', 'Business 3 months'),
  'ar', jsonb_build_object('isim', 'تجاري – 3 أشهر'),
  'ru', jsonb_build_object('isim', 'Компания · 3 месяца'),
  'uk', jsonb_build_object('isim', 'Компанія · 3 місяці'),
  'az', jsonb_build_object('isim', 'Korporativ 3 ay'))
WHERE isim = 'Kurumsal 3 Ay';

UPDATE paketler SET ceviri = jsonb_build_object('_tr', isim,
  'de', jsonb_build_object('isim', 'Gewerblich 6 Monate'),
  'en', jsonb_build_object('isim', 'Business 6 months'),
  'ar', jsonb_build_object('isim', 'تجاري – 6 أشهر'),
  'ru', jsonb_build_object('isim', 'Компания · 6 месяцев'),
  'uk', jsonb_build_object('isim', 'Компанія · 6 місяців'),
  'az', jsonb_build_object('isim', 'Korporativ 6 ay'))
WHERE isim = 'Kurumsal 6 Ay';

UPDATE paketler SET ceviri = jsonb_build_object('_tr', isim,
  'de', jsonb_build_object('isim', 'Gewerblich 12 Monate'),
  'en', jsonb_build_object('isim', 'Business 12 months'),
  'ar', jsonb_build_object('isim', 'تجاري – 12 شهرًا'),
  'ru', jsonb_build_object('isim', 'Компания · 12 месяцев'),
  'uk', jsonb_build_object('isim', 'Компанія · 12 місяців'),
  'az', jsonb_build_object('isim', 'Korporativ 12 ay'))
WHERE isim = 'Kurumsal 12 Ay';

COMMIT;
