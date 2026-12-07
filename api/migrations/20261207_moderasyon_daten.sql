-- NUR VORBEREITET, NICHT AUSGEFÜHRT (Moderasyon, 07.12.2026). Ausführen erst auf Buraks GO,
-- vorher /usr/local/sbin/kapbeni-freeze.sh.
-- 1. Kategorien für Erotik/Sexartikel deaktivieren. Stand 07.12.2026: auf Staging gibt es
--    KEINE solche Kategorie (Abfrage ergab 0 Zeilen) – die Anweisung ist Vorsorge und idempotent.
-- 2. YZ-Verbotsgruppe „Müstehcen ve yasa dışı içerik“ um Sexartikel ergänzen, damit auch die
--    Foto-Erkennung (lib/yzTaksonomi.yasakliKontrol, lib/yzBulut) solche Produkte als verboten
--    meldet. Gehört fachlich zum YZ-Bereich → mit dem YZ-Agenten abstimmen.
BEGIN;

UPDATE kategoriler SET aktif = false
 WHERE aktif IS DISTINCT FROM false
   AND (slug ~* '(^|-)(erotik|erotic|seks|sex|yetiskin|adult|cinsel|sexshop|seks-shop)(-|$)'
        OR ad ~* '(erotik|erotic|seks|sex shop|yetişkin ürün|cinsel ürün|cinsel sağlık ürün)');

UPDATE yz_yasakli
   SET ornekler = (SELECT array_agg(DISTINCT x) FROM unnest(ornekler || ARRAY[
         'seks oyuncağı', 'vibratör, dildo', 'yapay vajina, şişme bebek', 'penis pompası',
         'prezervatif, kayganlaştırıcı jel', 'erotik iç giyim', 'porno yayın'
       ]::text[]) AS x)
 WHERE grup = 'Müstehcen ve yasa dışı içerik';

COMMIT;
