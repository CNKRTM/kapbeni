-- 24.12.2026 (Burak: „Ja, ausblenden“): Compendus-Siegel, Lasche und Security-Slider aus, bis der Anwalt zur
-- Güven Damgası Tebliği m.12 antwortet (genehmigungen.md #23). Wieder an: deger='1'. Wiederholbar.
INSERT INTO site_ayarlari (anahtar, deger) VALUES ('siegel_sichtbar', '0') ON CONFLICT (anahtar) DO NOTHING;
