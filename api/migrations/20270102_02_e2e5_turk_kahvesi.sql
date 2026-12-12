-- E2E5: „Türk kahvesi“ allein (z. B. auf einer Cezve) führte in der Geräte-Stufe zu „Kahve Makinesi“.
-- Synonym auf die Maschine einschränken.
UPDATE yz_taksonomi SET es_anlamlar = array_replace(es_anlamlar, 'turk kahvesi', 'turk kahvesi makinesi'), guncelleme = now()
 WHERE slug = 'kahve-makinesi' AND 'turk kahvesi' = ANY(es_anlamlar);
