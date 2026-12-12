// Übersetzungen Fix 20 (12.12.2026: Bereiche Araç/Emlak/Kiralama ausgeblendet) – Russisch.
// Schlüssel = türkischer Originaltext (lib/dil.ts). Server-Meldung aus api/src/routes/ilanlar.js (kod bereich_kapali)
// und Kurumsal-Text in AuthModal ohne „galeri, emlak ofisi“.
const s: Record<string, string> = {
  "Bu kategoride şu anda ilan verilemiyor.": "В этой категории сейчас нельзя размещать объявления.",
  "Mağaza, üretici: ticari ilanlar için. Firma bilgileri profilinde gösterilir.": "Магазин, производитель: для коммерческих объявлений. Данные компании отображаются в вашем профиле.",
}
export default s
