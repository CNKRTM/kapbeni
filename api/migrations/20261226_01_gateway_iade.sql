-- v1.102.2 (08.12.2026): İade über das CNKRT-Gateway nach den verbindlichen Antworten (uebergabe/37-gateway-antworten.md,
-- Nachtrag „POST /odeme/:id/iade“). Nur additiv, idempotent.
-- gateway_belge: Rohwert „belge“ aus der Gateway-Antwort bzw. iade.tamam (e_arsiv_iptal | iade_faturasi | manuel | yok),
-- damit nichts verloren geht, auch wenn belge_aksiyon nur e_arsiv_iptal | manuel | gerekmez kennt.
ALTER TABLE siparis_iadeleri ADD COLUMN IF NOT EXISTS gateway_belge varchar(20);
