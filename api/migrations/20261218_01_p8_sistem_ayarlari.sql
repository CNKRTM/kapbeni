-- P8 Sistem Ayarları (08.12.2026)
-- 1) Firmendaten aus Kapbeni_Prod/src/src/data/sirket.ts (Stand v1.91.0) einmalig nach site_ayarlari übernehmen.
--    Nur Werte, die dort schon standen – nichts erfunden. Leere Felder (VKN, Vergi dairesi, MERSİS, Ticaret sicil,
--    Oda, NACE) bleiben leer, bis Burak sie liefert. ON CONFLICT DO NOTHING: vorhandene Admin-Werte bleiben.
-- 2) Stundenbremse für neue Konten mit den bisherigen festen Werten (lib/dolandiricilik.js).
-- 3) Fehler aus P5: kullanici_uyarilar.neden war varchar(255), „Uyarı/Bildirim gönder“ erlaubt 1000 Zeichen,
--    Askıya alma 500 → längere Texte endeten mit 500. Jetzt text (ohne Datenumschreiben).
BEGIN;

INSERT INTO site_ayarlari(anahtar, deger) VALUES
  ('sirket_unvan',          'Compendus Bilişim Teknolojileri İthalat ve İhracat Ltd. Şti.'),
  ('sirket_kisaUnvan',      'Compendus Ltd. Şti.'),
  ('sirket_adres',          'Akdeniz Mah. 39741 Sok., Akdeniz Konutları 7, C Blok K:3 D:5'),
  ('sirket_ilce',           'Mezitli'),
  ('sirket_il',             'Mersin'),
  ('sirket_postaKodu',      '33200'),
  ('sirket_telefon',        '+90 324 60 60 523'),
  ('sirket_eposta',         'info@compendus.com'),
  ('sirket_destekEposta',   'destek@kapbeni.com'),
  ('sirket_web',            'https://compendus.com'),
  ('sirket_kep',            'compendusbilisimteknolojileri@hs01.kep.tr'),
  ('sirket_vkn',            ''),
  ('sirket_vergiDairesi',   ''),
  ('sirket_mersis',         ''),
  ('sirket_ticaretSicilNo', ''),
  ('sirket_odaAdi',         ''),
  ('sirket_naceKodu',       ''),
  ('sirket_naceAciklama',   ''),
  ('sirket_etbisKayitNo',   '13362607-0f8b-4a8e-80c6-c751b30c0332'),
  ('limit_yeni_gun',        '7'),
  ('limit_ilan_saat',       '3'),
  ('limit_mesaj_saat',      '30'),
  ('limit_konusma_saat',    '10'),
  ('limit_teklif_saat',     '10')
ON CONFLICT (anahtar) DO NOTHING;

ALTER TABLE kullanici_uyarilar ALTER COLUMN neden TYPE text;

GRANT SELECT, INSERT, UPDATE, DELETE ON site_ayarlari, kullanici_uyarilar TO sattigitti;
GRANT USAGE, SELECT ON SEQUENCE kullanici_uyarilar_id_seq TO sattigitti;

COMMIT;
