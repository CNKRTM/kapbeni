-- 24.12.2026: Kammer von Compendus laut Faaliyet Belgesi der MTSO vom 29.01.2026 (Unterlagen von Burak). Überschreibt keinen Admin-Wert.
INSERT INTO site_ayarlari (anahtar, deger) VALUES ('sirket_odaAdi', 'Mersin Ticaret ve Sanayi Odası')
ON CONFLICT (anahtar) DO UPDATE SET deger=EXCLUDED.deger, guncelleme=now() WHERE site_ayarlari.deger='';
