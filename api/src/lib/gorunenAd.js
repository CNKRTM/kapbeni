// ════════════════════════════════════════════════════════════════════════════
//  Name, den ANDERE Nutzer sehen (Sammelliste 4, Punkt 3 – Burak 06.12.2026).
//  Eine Regel für alle Stellen (İlan-Detail/-Liste, Satıcı-Profil, Mesajlar, Değerlendirmeler,
//  Teklifler, Bildirimler, Suche). Der volle Name geht nur raus, wenn der Nutzer unter
//  Hesabım › Kimlik „Adım ve soyadım tam görünsün“ (users.ad_goster) eingeschaltet hat.
//    1. gelöschtes Konto → „Silinmiş Üye“
//    2. Kurumsal mit Firmenname → Firmenname (immer sichtbar)
//    3. Takma ad aktiv → Takma ad (Vorrang vor dem echten Namen)
//    4. ad_goster → „Burak Özarıkan“
//    5. sonst maskiert → „B*** Ö***“ (Anfangsbuchstabe + *** je Namensteil)
//  SQL-Gegenstück: Funktion kb_gorunen_ad(users) (Migration 20261210_01) – gleiche Regeln.
//  In SQL immer `kb_gorunen_ad(<alias>)` mit dem Tabellenalias der users-Zeile verwenden.
// ════════════════════════════════════════════════════════════════════════════

const buyuk = (c) => (c === 'i' ? 'İ' : c === 'ı' ? 'I' : c.toLocaleUpperCase('tr-TR'));

/** „Ali Burak“ → „A*** B***“ */
function maske(t) {
  return String(t || '').trim().split(/\s+/).filter(Boolean).map((w) => buyuk(w[0]) + '***').join(' ');
}

/** Name für andere Nutzer. Erwartet die Spalten ad, soyad, takma_ad, takma_ad_aktif, hesap_tipi, firma_adi, ad_goster (+ silindi_at/durum). */
function gorunenAd(u) {
  if (!u) return 'Üye';
  if (u.silindi_at || u.durum === 'silindi') return 'Silinmiş Üye';
  const firma = String(u.firma_adi || '').trim();
  if (u.hesap_tipi === 'kurumsal' && firma) return firma;
  const takma = String(u.takma_ad || '').trim();
  if (u.takma_ad_aktif && takma) return takma;
  if (u.ad_goster === true) return [u.ad, u.soyad].map((x) => String(x || '').trim()).filter(Boolean).join(' ') || 'Üye';
  return [maske(u.ad), maske(u.soyad)].filter(Boolean).join(' ') || 'Üye';
}

/** SQL-Ausdruck für einen users-Alias, z. B. sql('u') → kb_gorunen_ad(u) */
const sql = (alias) => `kb_gorunen_ad(${alias})`;

module.exports = { gorunenAd, maske, sql };
