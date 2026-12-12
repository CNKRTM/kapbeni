-- Fix 18: Prüfgründe im Admin auf Türkisch (Admin-Sprache)
UPDATE kategoriler SET kontrol_grund = CASE kontrol_grund
  WHEN 'Babynahrung (5996/Säuglingsnahrung)' THEN 'Bebek maması: gıda mevzuatı kontrolü'
  WHEN 'Eintrittskarten (Weiterverkauf prüfen)' THEN 'Etkinlik bileti: yeniden satış kuralları kontrolü'
  WHEN 'Herbizide (Chemikalienrecht)' THEN 'Tarım ilacı: kimyasal mevzuatı kontrolü'
  WHEN 'Medizinbedarf (Tıbbi Cihaz Yönetmeliği)' THEN 'Tıbbi ürün: Tıbbi Cihaz Yönetmeliği kontrolü'
  WHEN 'Milchpumpen (Medizinprodukt?)' THEN 'Göğüs pompası: tıbbi cihaz olabilir, kontrol'
  WHEN 'Polizei-/Sicherheitsbedarf' THEN 'Kolluk / güvenlik ekipmanı: hukuki kontrol'
  ELSE kontrol_grund END
WHERE kontrol;
