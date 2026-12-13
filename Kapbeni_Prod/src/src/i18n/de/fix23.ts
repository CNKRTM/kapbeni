// Übersetzungen Fix 23 (13.12.2026: ehrliches Abzeichen für geprüfte Kurumsal-Verkäufer) – Deutsch.
// Schlüssel = türkischer Originaltext (lib/dil.ts). Quellen: components/kb/GuvenRozeti.tsx, components/HizliIlanModal.tsx.
const s: Record<string, string> = {
  "Kimliği doğrulanmış kurumsal satıcı": "Gewerblicher Verkäufer mit geprüfter Identität",
  "Yetkili kişinin kimlik kartı çipi Kap Beni uygulamasıyla okundu ve yüzü eşleşti. Zorunlu ticari bilgiler eksiksiz girildi; vergi numarası yalnızca kontrol hanesiyle denetlenir, resmî kayıtlarla eşleştirilmez. Kap Beni alım-satımın tarafı değildir.": "Der Chip des Personalausweises der verantwortlichen Person wurde mit der Kap-Beni-App gelesen und das Gesicht stimmte überein. Die Pflichtangaben des Unternehmens sind vollständig; die Steuernummer wird nur anhand der Prüfziffer kontrolliert und nicht mit amtlichen Registern abgeglichen. Kap Beni ist nicht Partei des Kaufs.",
  "açıklamaya yazılmaz. Bu tür bilgiler otomatik olarak işaretlenir; iletişim Kap Beni mesajlarıyla olur.": "werden nicht in die Beschreibung geschrieben. Solche Angaben werden automatisch markiert; Kontakt läuft über die Kap-Beni-Nachrichten.",
}
export default s
