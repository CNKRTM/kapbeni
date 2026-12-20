-- Fix 27 (Punkt 1, 20.12.2026): Bildirimler „Süper İlan süren yarın bitiyor / bitti“ führten auf die allgemeine
-- Preisseite (/#/paketler?tip=bireysel). Neue Meldungen verlinken das İlan (/#/ilan/<uuid>?super=uzat, lib/superIlan.js);
-- hier die vorhandenen Meldungen umbiegen. Nur diese zwei Typen, nur mit İlan-Bezug und nur der alte Link.
-- Keine neuen Tabellen/Sequenzen → kein GRANT nötig. Vorher /usr/local/sbin/kapbeni-freeze.sh.
BEGIN;
UPDATE bildirimler b
   SET link = '/#/ilan/' || i.uuid::text || '?super=uzat'
  FROM ilanlar i
 WHERE b.tip IN ('super_yarin', 'super_bitti')
   AND b.kaynak_tip = 'ilan'
   AND b.kaynak_id = i.id
   AND b.link = '/#/paketler?tip=bireysel';
COMMIT;
