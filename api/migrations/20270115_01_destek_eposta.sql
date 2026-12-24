-- Burak 24.12.2026: überall destek@compendus.com, keine Adresse mit @kapbeni.com mehr (auch Absender und Antwortadresse der Mails)
UPDATE site_ayarlari SET deger='destek@compendus.com', guncelleme=now() WHERE anahtar='sirket_destekEposta' AND deger='destek@kapbeni.com';
UPDATE yardim_makaleleri SET icerik=replace(icerik,'destek@kapbeni.com','destek@compendus.com') WHERE icerik LIKE '%destek@kapbeni.com%';
UPDATE entegrasyon_ayarlari SET config=replace(replace(config::text,'noreply@kapbeni.com','destek@compendus.com'),'destek@kapbeni.com','destek@compendus.com')::jsonb
 WHERE config::text LIKE '%@kapbeni.com%';
