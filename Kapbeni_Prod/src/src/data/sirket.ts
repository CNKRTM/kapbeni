// Betreiber von kapbeni.com — EINZIGE Quelle fuer Firmendaten.
// Footer, Rechtsseiten, Destek und Cookie-Banner lesen von hier; nie wieder
// Firmendaten von Hand in eine Seite schreiben (bis v1.8 stand an 9 Stellen
// noch der fruehere Betreiber "Tamer Aydın Şahıs İşletmesi").
// Quelle: compendus.com (Impressum/Footer), Stand 2026-11-07.
//
// OFFEN (vom Betreiber zu liefern, vor dem Ausrollen eintragen):
//   vkn, vergiDairesi, mersis, ticaretSicilNo, kep, odaAdi, etbisKayitNo
// Solange ein Feld leer ist, blenden Footer und Rechtsseiten die Zeile aus,
// statt einen Platzhalter zu zeigen.

export const SIRKET = {
  marka: 'Kap Beni',
  alanAdi: 'kapbeni.com',
  unvan: 'Compendus Bilişim Teknolojileri İthalat ve İhracat Ltd. Şti.',
  kisaUnvan: 'Compendus Ltd. Şti.',
  adres: 'Akdeniz Mah. 39741 Sok., Akdeniz Konutları 7, C Blok K:3 D:5',
  ilce: 'Mezitli',
  il: 'Mersin',
  postaKodu: '33200',
  telefon: '+90 324 60 60 523',
  telefonHref: 'tel:+903246060523',
  eposta: 'info@compendus.com',
  destekEposta: 'destek@kapbeni.com',
  web: 'https://compendus.com',
  kep: 'compendusbilisimteknolojileri@hs01.kep.tr',
  vkn: '',
  vergiDairesi: '',
  mersis: '',
  ticaretSicilNo: '',
  // Bagli olunan meslek kurulusu (Kuenye), z. B. die zustaendige Ticaret Odasi
  odaAdi: '',
  // Faaliyet Kodu: 479114 stammte aus dem Code des früheren Betreibers und war für Compendus nie geprüft.
  // Leer = Zeile im Footer ausgeblendet (Burak 06.12.2026). Erst mit Code laut Vergi levhası wieder eintragen.
  naceKodu: '',
  naceAciklama: '',
  // ETBİS: Kayit muss fuer kapbeni.com selbst unter Compendus bestehen. Der
  // QR/Link einer anderen Seite (z. B. cankartim.com) darf hier NICHT stehen.
  // Eigene ETBIS-Kayit von kapbeni.com (siteId/Kayit-Nr.). Leer = Platzhalter
  // "ETBİS kaydı yapılıyor" in Footer und Kuenye, ohne Logo-Link und ohne QR.
  // Seit 06.12.2026 eingetragen (ETBİS Site Sorgulama: kapbeni.com, Compendus). Wert = ETBİS-siteId.
  etbisKayitNo: '13362607-0f8b-4a8e-80c6-c751b30c0332',
  etbisDogrulamaUrl: 'https://etbis.ticaret.gov.tr/tr/SiteSorgulamaSonuc?siteId=13362607-0f8b-4a8e-80c6-c751b30c0332',
} as const

export const tamAdres = () =>
  `${SIRKET.adres}, ${SIRKET.postaKodu} ${SIRKET.ilce} / ${SIRKET.il}`
