-- 03.12.2026 (Burak): Emlak und Kiralama zeigen „Yakında“ statt „Yeni“.
-- Nur das Etikett: die Kategorien bleiben aktiv, durchsuchbar und bebuchbar.
-- Idempotent: mehrfaches Ausführen ändert nichts weiter.
ALTER TABLE kategoriler ADD COLUMN IF NOT EXISTS yakinda boolean NOT NULL DEFAULT false;
UPDATE kategoriler SET yakinda = true, yeni = false, yeni_bitis = NULL
 WHERE slug IN ('emlak', 'kiralama') AND (yakinda IS DISTINCT FROM true OR yeni IS DISTINCT FROM false OR yeni_bitis IS NOT NULL);
