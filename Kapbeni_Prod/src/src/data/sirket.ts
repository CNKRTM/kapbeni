import { useSyncExternalStore } from 'react'

// Betreiber von kapbeni.com — EINZIGE Stelle im Frontend fuer Firmendaten.
// P8 (08.12.2026): Die Werte pflegt der Admin unter Sistem Ayarları (site_ayarlari sirket_*),
// geliefert ueber GET /api/site/genel. Die Werte unten sind nur noch der RUECKFALL (API nicht
// erreichbar oder Schluessel fehlt). sirketYukle() ueberschreibt SIRKET beim Start (Footer ruft es auf).
// Footer, Rechtsseiten, Destek und Cookie-Banner lesen von hier; nie wieder
// Firmendaten von Hand in eine Seite schreiben (bis v1.8 stand an 9 Stellen
// noch der fruehere Betreiber "Tamer Aydın Şahıs İşletmesi").
// Quelle: compendus.com (Impressum/Footer), Stand 2026-11-07.
// Fix 21 (13.12.2026): Firmendaten von Burak (genehmigungen.md „Firmendaten Compendus“, 12.12.2026),
// gleich in site_ayarlari (Migration 20270104_01_fix21_firmendaten.sql). Telefon = Support/Kundenanfragen
// 0(324) 606 05 23 (zugleich Kundendienst-Nummer). Keine Handynummer, keine 0850-Nummer.
//
// odaAdi laut Faaliyet Belgesi (24.12.2026). OFFEN (vom Betreiber zu liefern): naceKodu.
// Solange ein Feld leer ist, blenden Footer und Künye die Zeile aus, statt einen Platzhalter zu zeigen.

export const SIRKET: {
  marka: string; alanAdi: string; unvan: string; kisaUnvan: string; adres: string; ilce: string; il: string
  postaKodu: string; ulke: string; telefon: string; telefonHref: string; eposta: string; destekEposta: string; web: string; kep: string
  vkn: string; vergiDairesi: string; mersis: string; ticaretSicilNo: string; odaAdi: string; naceKodu: string
  naceAciklama: string; etbisKayitNo: string; etbisDogrulamaUrl: string
} = {
  marka: 'Kap Beni',
  alanAdi: 'kapbeni.com',
  unvan: 'COMPENDUS BİLİŞİM TEKNOLOJİLERİ İTHALAT VE İHRACAT LTD. ŞTİ.',
  kisaUnvan: 'Compendus Ltd. Şti.',
  adres: 'Akdeniz Konutları 7, C-Blok, Kat 3, Daire 5',
  ilce: 'Mezitli',
  il: 'Mersin',
  postaKodu: '33210',
  ulke: 'Türkiye',
  telefon: '0(324) 606 05 23',
  telefonHref: 'tel:+903246060523',
  eposta: 'info@compendus.com',
  destekEposta: 'destek@compendus.com',
  web: 'https://compendus.com',
  kep: 'compendusbilisimteknolojileri@hs01.kep.tr',
  vkn: '2111094303',
  vergiDairesi: 'İstiklal',
  mersis: '0211109430300001',
  ticaretSicilNo: '51048',
  // Bagli olunan meslek kurulusu (Kuenye), z. B. die zustaendige Ticaret Odasi
  odaAdi: 'Mersin Ticaret ve Sanayi Odası',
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
}

export const tamAdres = () =>
  `${SIRKET.adres}, ${[SIRKET.postaKodu, SIRKET.ilce].filter(Boolean).join(' ')} / ${SIRKET.il}${SIRKET.ulke ? `, ${SIRKET.ulke}` : ''}`

/** Fix 21: tel:-Link immer international (0(324) 606 05 23 → tel:+903246060523). */
export function telHref(tel: string): string {
  let d = String(tel || '').replace(/[^\d+]/g, '')
  if (d.startsWith('+')) return 'tel:' + d
  if (d.startsWith('00')) return 'tel:+' + d.slice(2)
  if (d.startsWith('0')) d = d.slice(1)
  return 'tel:+90' + d
}

// ── P8: Werte aus dem Admin (Sistem Ayarları) ────────────────────────────────
// Nur diese Felder darf die API ueberschreiben; telefonHref und etbisDogrulamaUrl werden abgeleitet.
type SirketAlan = Exclude<keyof typeof SIRKET, 'marka' | 'alanAdi' | 'ulke' | 'telefonHref' | 'etbisDogrulamaUrl'>
const API_ALANLAR: SirketAlan[] = ['unvan', 'kisaUnvan', 'adres', 'ilce', 'il', 'postaKodu', 'telefon', 'eposta',
  'destekEposta', 'web', 'kep', 'vkn', 'vergiDairesi', 'mersis', 'ticaretSicilNo', 'odaAdi', 'naceKodu', 'naceAciklama', 'etbisKayitNo']
// Pflichtfelder: leer aus der API wird ignoriert (Rueckfall bleibt), damit Footer/Künye nie ohne Unvan/Adres stehen
const PFLICHT = new Set<SirketAlan>(['unvan', 'kisaUnvan', 'adres', 'ilce', 'il', 'telefon', 'eposta', 'destekEposta'])

export type SiteGenel = {
  sirket?: Partial<Record<SirketAlan, string>>
  footer?: { slogan?: Record<string, string> }
  seo?: { baslik?: Record<string, string>; aciklama?: Record<string, string> }
}
let _genel: SiteGenel = {}
let _surum = 0
let _yukleme: Promise<void> | null = null
const _dinleyici = new Set<() => void>()

export function sirketUygula(d: SiteGenel | null | undefined) {
  if (!d || typeof d !== 'object') return
  _genel = d
  const s = d.sirket || {}
  for (const k of API_ALANLAR) {
    const v = s[k]
    if (typeof v !== 'string') continue
    if (!v.trim() && PFLICHT.has(k)) continue
    SIRKET[k] = v.trim()
  }
  SIRKET.telefonHref = telHref(SIRKET.telefon)
  SIRKET.etbisDogrulamaUrl = SIRKET.etbisKayitNo
    ? `https://etbis.ticaret.gov.tr/tr/SiteSorgulamaSonuc?siteId=${encodeURIComponent(SIRKET.etbisKayitNo)}` : ''
  _surum++
  _dinleyici.forEach((f) => { try { f() } catch { /* nie stoeren */ } })
}

/** Laedt /api/site/genel einmal je Seitenaufruf (ohne Token, ohne Fehleranzeige). */
export function sirketYukle(): Promise<void> {
  if (!_yukleme) {
    _yukleme = fetch('/api/site/genel', { headers: { Accept: 'application/json' } })
      .then((r) => (r.ok ? r.json() : null)).then((d) => sirketUygula(d)).catch(() => { /* Rueckfall bleibt */ })
  }
  return _yukleme
}

/** Fuer Komponenten: neu rendern, sobald die Admin-Werte da sind. */
export function useSirketSurum(): number {
  return useSyncExternalStore((f) => { _dinleyici.add(f); return () => { _dinleyici.delete(f) } }, () => _surum, () => _surum)
}

/** Footer-Kurztext / SEO-Text in der aktiven Sprache aus dem Admin; leer = Standardtext der Seite. */
export function siteMetni(alan: 'slogan' | 'seoBaslik' | 'seoAciklama', dil: string): string {
  const o = alan === 'slogan' ? _genel.footer?.slogan : alan === 'seoBaslik' ? _genel.seo?.baslik : _genel.seo?.aciklama
  return (o && typeof o[dil] === 'string' && o[dil]) || ''
}
