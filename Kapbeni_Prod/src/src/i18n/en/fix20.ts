// Übersetzungen Fix 20 (12.12.2026: Bereiche Araç/Emlak/Kiralama ausgeblendet) – Englisch.
// Schlüssel = türkischer Originaltext (lib/dil.ts). Server-Meldung aus api/src/routes/ilanlar.js (kod bereich_kapali)
// und Kurumsal-Text in AuthModal ohne „galeri, emlak ofisi“.
const s: Record<string, string> = {
  "Bu kategoride şu anda ilan verilemiyor.": "Listings cannot be posted in this category at the moment.",
  "Mağaza, üretici: ticari ilanlar için. Firma bilgileri profilinde gösterilir.": "Shop, manufacturer: for commercial listings. Company details are shown on your profile.",
}
export default s
