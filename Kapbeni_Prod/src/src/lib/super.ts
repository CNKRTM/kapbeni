// ════════════════════════════════════════════════════════════════════════════
//  Süper İlan (bezahlte Hervorhebung), Sitzung 21 (07.12.2026, GO Burak).
//  Vertrag: uebergabe/21-super-ilan-plan.md. Preise kommen IMMER vom Server
//  (GET /api/super/fiyatlar); der Client rechnet nur Anzeigewerte (Preis pro Tag,
//  je Süper hafta, Vasıta/Emlak-Faktor). Den Betrag der Bestellung bestimmt der Server.
//  Wahrheit am İlan: boost_type='super' + boost_bitis > jetzt (bzw. Feld `super`).
//  Texte versprechen nur Sichtbarkeit – keine güvence, keine Klick-/Verkaufszahlen.
// ════════════════════════════════════════════════════════════════════════════
import { useEffect, useState } from 'react'
import { ve } from '../api'
import { t, yerel, rtl } from './dil'
import { mitWaehrung, ltrIsole } from './bidi'
import { IST_APP, API_BASE } from './app'

// ── KDV (Sitzung 24, Burak 07.12.2026: „Preise + 20 % KDV“) ──
// Admin-Preise sind NETTO. Brutto je Zeile wie im Server (api/src/lib/kdv.js): netto auf 2 Stellen,
// × 1,2, auf 2 Stellen – in Kuruş gerechnet. Anzeige: brutto groß „· KDV dahil“, „netto + %20 KDV“ klein.
export const KDV_ORANI = 20
const kurus = (tl: number) => Math.round(Number((Number(tl) * 100).toFixed(4)))
/** Brutto (TL) zu einem Netto (TL), je Zeile gerundet */
export function bruttoAusNetto(netto: number, oran = KDV_ORANI): number {
  return Math.round((kurus(netto) * (100 + oran)) / 100) / 100
}
/** Netto × Faktor (Vasıta/Emlak), auf 2 Stellen wie im Server */
export const nettoMitFaktor = (netto: number, faktor: number) => Math.round(netto * (faktor || 1) * 100) / 100
/** Fix 12 (10.12.2026): Preise sind BRUTTO (inkl. KDV, so pflegt sie der Admin). Brutto × Faktor auf 2 Stellen wie im Server. */
export const bruttoMitFaktor = (brutto: number, faktor: number) => Math.round(brutto * (faktor || 1) * 100) / 100

/** Fix 12: Startaktion „İlk 3 ay ücretsiz“ (GET /super/fiyatlar → kampanya). Normalpreis bleibt sichtbar, kein Streichpreis. */
export interface SuperKampanya {
  aktif: boolean
  bitis: string | null
  /** Fix 14: Server-Flag – Preise in der Aktion ausgegraut/dezent (kein Streichpreis) */
  fiyat_gizli?: boolean
  /** Fix 14: Kennung des Hinweises ('yeni_kullanicilar_ucretsiz') */
  hinweis?: string | null
}
/**
 * Fix 14 (10.12.2026, Burak): Solange die Aktion aktiv ist, werden Süper-/Kurumsal-Preise ausgegraut bzw. dezent
 * angezeigt und prominent „Yeni kullanıcılar için ücretsiz“ mit Enddatum. Der Normalpreis bleibt klein als
 * „Kampanya sonrası …“ erkennbar (Preistransparenz), ohne Streichpreis und ohne Prozentangabe.
 * Ältere Server ohne Flag: aktive Aktion zählt als fiyat_gizli.
 */
export const fiyatGizli = (k: SuperKampanya | null | undefined): boolean => !!k?.aktif && k.fiyat_gizli !== false
/** Fix 14: kleiner Text unter dem Hinweis, z. B. „Kampanya 10.03.2027 tarihine kadar geçerlidir.“ */
export function kampanyaBitisMetni(k: SuperKampanya | null | undefined): string {
  return k?.aktif && k.bitis ? t('Kampanya {tarih} tarihine kadar geçerlidir.', { tarih: tarihKisa(k.bitis) }) : ''
}
/** Hinweistext der Aktion, z. B. „Kampanya: ücretsiz (10.03.2027 tarihine kadar)“ */
export function kampanyaMetni(k: SuperKampanya | null | undefined): string {
  if (!k?.aktif) return ''
  return k.bitis ? t('Kampanya: ücretsiz ({tarih} tarihine kadar)', { tarih: tarihKisa(k.bitis) }) : t('Kampanya: ücretsiz')
}

/** Build-Schalter (vite.config.ts, KAPBENI_PLAY=1 → aus): In der Direkt-APK fragt die App
 *  „Süper İlan'a çevirmek ister misiniz?“ und schickt auf Wunsch eine Mail mit Login-Link.
 *  In einer Play-Variante bleibt alles ausgeblendet (Google-Play-Zahlungsregeln). */
export const SUPER_MAIL_APP: boolean = IST_APP && __KB_SUPER_MAIL__

/** Fix 12: fiyat = BRUTTO (KDV dahil, Anzeige), netto nur zur Information */
export interface SuperFiyat { kod: string; gun: number; fiyat: number; netto?: number; ad?: string }
export interface KurumsalFiyat { kod: string; birim: number; ilan_siniri?: number | null; gun: number; fiyat: number; netto?: number; ad?: string }
/** Preis einer Laufzeit für eine bestimmte İlan (Faktor eingerechnet, vom Server) */
export interface IlanSuperFiyat { kod: string; gun: number; netto: number; brutto: number }
export interface SuperFiyatlar {
  /** Anzeigen gleichzeitig ohne Paket; baslangic_donemi = Startphase mit hoher Freimenge */
  firma_ucretsiz?: { sinir: number; baslangic_donemi: boolean }
  /** Startaktion für Firmenkonten (Banner); null = aus. gun = neue Anzeigen pro Tag, sonra = Freimenge danach, sure = Frist in Tagen */
  firma_aktion?: { ilan: number; gun: number; sonra: number; sure: number } | null
  bireysel: SuperFiyat[]
  kurumsal: KurumsalFiyat[]
  /** Faktor je Hauptkategorie (z. B. { vasita: 1, emlak: 1 }) – Form laut Vertrag offen, daher tolerant gelesen */
  kategori_faktor: Record<string, number> | number | null
  /** Fix 12: Startaktion */
  kampanya: SuperKampanya
}
export interface SuperIlan {
  ilan_id: string | number
  uuid?: string
  baslik: string
  resim?: string | null
  fiyat?: number | null
  boost_bitis: string | null
  ilan_durum?: string
  /** öffentlich sichtbar (Backend: oeffentlichSql) – nur solche können Süper werden */
  yayinda?: boolean
  ana_kategori_slug?: string | null
  faktor?: number | null
  /** Standort der İlan – Vorbelegung İl/İlçe der Rechnung, wenn das Profil keinen hat */
  sehir?: string | null
  ilce?: string | null
  /** Sitzung 24: Süper-Preise dieser İlan (netto/brutto je Laufzeit) für die Auswahl in İlanlarım */
  super_fiyatlar?: IlanSuperFiyat[]
}
export interface SuperKontingent { birim_kalan: number; bitis: string | null; birim_toplam?: number }
export interface SuperBenim { ilanlar: SuperIlan[]; kontingent: SuperKontingent | null }

/** Zahl sicher lesen (numeric aus Postgres kommt als Text) */
const sayi = (v: unknown): number => { const n = Number(v); return Number.isFinite(n) ? n : 0 }

// Fix 13 (10.12.2026): Die Preisliste (mit Kampagnen-Status) blieb in der App bis zum Neustart im Modul-Cache.
// Jetzt: kurzer Cache (FIYAT_TTL_MS), beim Öffnen von Paketseite/Kasse frisch (taze → höchstens TAZE_MS alt),
// beim Zurückkehren in App/Tab (resume, visibilitychange) neu laden und SUPER_FIYAT_DEGISTI melden.
// Maßgeblich bleibt der Server: die Kasse rechnet immer über /super/onizleme bzw. /sepet-onizleme.
const FIYAT_TTL_MS = 30_000
const TAZE_MS = 5_000
/** Ereignis: Preisliste/Kampagne neu geladen und geändert → Anzeigen laden über superFiyatlar() neu */
export const SUPER_FIYAT_DEGISTI = 'kapbeni:super-fiyat-degisti'
let fiyatCache: { p: Promise<SuperFiyatlar>; zeit: number; json?: string } | null = null
let wachAktiv = false

/** Öffentliche Preisliste. taze=true (Paketseite, Kasse): höchstens 5 s alt, sonst 30 s. Fehler → nächster Aufruf versucht neu. */
export function superFiyatlar(opt: { taze?: boolean } = {}): Promise<SuperFiyatlar> {
  vordergrundWache()
  const alter = fiyatCache ? Date.now() - fiyatCache.zeit : Infinity
  if (!fiyatCache || alter > (opt.taze ? TAZE_MS : FIYAT_TTL_MS)) {
    const vorher = fiyatCache?.json
    const eintrag: { p: Promise<SuperFiyatlar>; zeit: number; json?: string } = { p: fiyatLaden(), zeit: Date.now() }
    fiyatCache = eintrag
    eintrag.p.then((f) => {
      eintrag.json = JSON.stringify(f)
      // Änderung (z. B. Kampagne an/aus) an alle offenen Anzeigen melden
      if (vorher && vorher !== eintrag.json) { try { window.dispatchEvent(new Event(SUPER_FIYAT_DEGISTI)) } catch { /* alt */ } }
    }).catch(() => { if (fiyatCache === eintrag) fiyatCache = null })
  }
  return fiyatCache.p
}

/** Rückkehr in App/Tab: Preisliste frisch holen (meldet SUPER_FIYAT_DEGISTI nur bei Änderung). Einmal je Seite. */
function vordergrundWache() {
  if (wachAktiv || typeof window === 'undefined') return
  wachAktiv = true
  const neu = () => { if (fiyatCache && Date.now() - fiyatCache.zeit > TAZE_MS) superFiyatlar({ taze: true }).catch(() => {}) }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') neu() })
  // App: visibilitychange kommt in der WebView nicht immer → zusätzlich Capacitor „resume“
  if (IST_APP) import('@capacitor/app').then(({ App }) => App.addListener('resume', neu)).catch(() => {})
}

/** Hook: Preisliste frisch beim Einhängen, neu bei SUPER_FIYAT_DEGISTI (App-Resume, Tab-Rückkehr). */
export function useSuperFiyatlar(): { fiyat: SuperFiyatlar | null; hata: boolean } {
  const [fiyat, setFiyat] = useState<SuperFiyatlar | null>(null)
  const [hata, setHata] = useState(false)
  useEffect(() => {
    let ok = true
    const laden = () => superFiyatlar({ taze: true }).then((f) => { if (ok) { setFiyat(f); setHata(false) } }).catch(() => { if (ok) setHata(true) })
    laden()
    window.addEventListener(SUPER_FIYAT_DEGISTI, laden)
    return () => { ok = false; window.removeEventListener(SUPER_FIYAT_DEGISTI, laden) }
  }, [])
  return { fiyat, hata }
}

function fiyatLaden(): Promise<SuperFiyatlar> {
  return ve.get<any>('/super/fiyatlar').then((d) => ({
      bireysel: (Array.isArray(d?.bireysel) ? d.bireysel : [])
        // Fix 12: fiyat = brutto (Server), netto zur Information
        .map((x: any) => ({ kod: String(x.kod), gun: sayi(x.gun), fiyat: sayi(x.fiyat), netto: sayi(x.netto), ad: x.ad || undefined }))
        .filter((x: SuperFiyat) => x.kod && x.gun > 0 && x.fiyat > 0)
        .sort((a: SuperFiyat, b: SuperFiyat) => a.gun - b.gun),
      kurumsal: (Array.isArray(d?.kurumsal) ? d.kurumsal : [])
        .map((x: any) => ({ kod: String(x.kod), birim: sayi(x.birim), gun: sayi(x.gun) || 30, fiyat: sayi(x.fiyat), netto: sayi(x.netto), ad: x.ad || undefined, ilan_siniri: sayi(x.ilan_siniri) || undefined }))
        .filter((x: KurumsalFiyat) => x.kod && x.birim > 0 && x.fiyat > 0)
        .sort((a: KurumsalFiyat, b: KurumsalFiyat) => a.birim - b.birim),
      firma_ucretsiz: d?.firma_ucretsiz ? { sinir: sayi(d.firma_ucretsiz.sinir), baslangic_donemi: !!d.firma_ucretsiz.baslangic_donemi } : undefined,
      firma_aktion: d?.firma_aktion ? { ilan: sayi(d.firma_aktion.ilan), gun: sayi(d.firma_aktion.gun), sonra: sayi(d.firma_aktion.sonra), sure: sayi(d.firma_aktion.sure) } : null,
      kategori_faktor: d?.kategori_faktor ?? null,
      kampanya: { aktif: !!d?.kampanya?.aktif, bitis: d?.kampanya?.bitis || null,
        // Fix 14: Anzeige-Flags vom Server (fehlen sie, gilt aktiv = ausgegraut)
        fiyat_gizli: d?.kampanya?.fiyat_gizli ?? !!d?.kampanya?.aktif, hinweis: d?.kampanya?.hinweis ?? null },
    }))
}

/** Eigene İlanlar mit Süper-Status + Kontingent (auth). */
export async function superBenim(): Promise<SuperBenim> {
  const d: any = await ve.get<any>('/super/benim')
  const roh: any[] = Array.isArray(d?.ilanlar) ? d.ilanlar : Array.isArray(d) ? d : []
  const k = d?.kontingent
  return {
    ilanlar: roh.map((x) => ({
      ilan_id: x.ilan_id ?? x.id,
      uuid: x.uuid || undefined,
      baslik: x.baslik || '',
      resim: x.resim || x.ana_foto || null,
      fiyat: x.fiyat != null ? sayi(x.fiyat) : null,
      boost_bitis: x.boost_bitis || null,
      ilan_durum: x.ilan_durum || undefined,
      yayinda: typeof x.yayinda === 'boolean' ? x.yayinda : undefined,
      ana_kategori_slug: x.ana_kategori_slug || null,
      faktor: x.faktor != null ? sayi(x.faktor) : null,
      sehir: x.sehir || null,
      ilce: x.ilce || null,
      super_fiyatlar: Array.isArray(x.super_fiyatlar) ? x.super_fiyatlar.map((f: any) => ({ kod: String(f.kod), gun: sayi(f.gun), netto: sayi(f.netto), brutto: sayi(f.brutto) })) : undefined,
    })),
    kontingent: k && sayi(k.birim_kalan) >= 0 ? { birim_kalan: sayi(k.birim_kalan), bitis: k.bitis || null, birim_toplam: k.birim_toplam != null ? sayi(k.birim_toplam) : undefined } : null,
  }
}

/** Fehler mit Serverdaten (hata, alanlar) wie odemeApi.baslat – eigenes fetch, damit die Feldliste ankommt. */
async function postMitDaten(pfad: string, body: unknown): Promise<any> {
  const token = localStorage.getItem('sg_token')
  const r = await fetch(`${API_BASE}${pfad}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  })
  const d = await r.json().catch(() => ({}))
  if (!r.ok) {
    const e: any = new Error(r.status === 401 ? t('Oturumunuz sona ermiş. Lütfen tekrar giriş yapın.') : (d.hata ? t(d.hata) : t('İşlem yapılamadı.')))
    e.daten = d; e.status = r.status
    throw e
  }
  return d
}

export const superApi = {
  /** Beträge vom Server (wie /odeme/paket/onizleme): toplam, faktor, uzatma, mevcut_bitis, gun, birim */
  onizleme: (kod: string, ilanId?: string | number, kupon?: string | null) =>
    ve.get<any>(`/super/onizleme?kod=${encodeURIComponent(kod)}${ilanId != null ? `&ilan_id=${encodeURIComponent(String(ilanId))}` : ''}${kupon ? `&kupon_kodu=${encodeURIComponent(kupon)}` : ''}`),
  /** Bireysel: Süper für eine eigene İlan kaufen → { odeme_url } wie der Paketkauf */
  siparis: (b: { ilan_id: string | number; kod: string; fatura: any; onaylar: any; dil?: string; kupon_kodu?: string }) => postMitDaten('/super/siparis', b),
  /** Kurumsal: Kontingent-Paket kaufen */
  kurumsalSiparis: (b: { kod: string; fatura: any; onaylar: any; dil?: string; kupon_kodu?: string }) => postMitDaten('/super/kurumsal-siparis', b),
  /** 1 Einheit (Vasıta/Emlak ggf. 2) einlösen → 7 Tage Süper */
  kontingentKullan: (ilan_id: string | number) => postMitDaten('/super/kontingent-kullan', { ilan_id }),
  /** Sitzung 24 – Sammelkasse: Zeilen + Kopf (ara_toplam netto, kdv_tutari, toplam brutto) */
  sepetOnizleme: (kalemler: SepetKalem[], kupon?: string | null) =>
    postMitDaten('/super/sepet-onizleme', kupon ? { kalemler, kupon_kodu: kupon } : { kalemler }) as Promise<SepetOzet>,
  /** Sammelkasse: eine Bestellung, eine iyzico-Zahlung → { odeme_url } */
  sepetSiparis: (b: { kalemler: SepetKalem[]; fatura: any; onaylar: any; dil?: string; kupon_kodu?: string }) => postMitDaten('/super/sepet-siparis', b),
  /** App (Direkt-APK): Mail mit Login-Link an die Konto-E-Mail → { ok, eposta } */
  baglantiIste: (ilan_id: string | number) => ve.post<any>('/super/baglanti-iste', { ilan_id }),
}

export interface SepetKalem { ilan_id: string | number; kod: string }
export interface SepetOzet {
  kalemler: { sira: number; ilan_id: number; ilan_uuid: string; baslik: string; kod: string; gun: number; ad: string; netto: number; kdv: number; tutar: number }[]
  kupon_kodu: string | null; kupon?: import('./kupon').KuponBilgi | null; netto_toplam: number; indirim_netto: number; ara_toplam: number; kdv_orani: number; kdv_tutari: number; toplam: number
  /** Fix 12: Startaktion (toplam 0, liste_fiyati = Normalpreis) */
  kampanya?: boolean; liste_fiyati?: number
}

/** Läuft Süper an diesem Datensatz (API-Feld `super` oder boost_type+boost_bitis)? */
export function superAktifMi(d: any): boolean {
  if (!d) return false
  if (d.super === true) return true
  if (d.super === false) return false
  return d.boost_type === 'super' && !!d.boost_bitis && new Date(d.boost_bitis).getTime() > Date.now()
}

/** Verbleibende Tage (aufgerundet), 0 = abgelaufen/kein Süper */
export function kalanGun(bitis?: string | null): number {
  if (!bitis) return 0
  const ms = new Date(bitis).getTime() - Date.now()
  return ms > 0 ? Math.ceil(ms / 86400000) : 0
}

/** Geldbetrag nach Sprache: Intl-Zahl mit immer 2 Nachkommastellen + „ ₺“ (TR „40,80 ₺“, EN „40.80 ₺“).
 *  Fix 3 (Punkt 9): vorher teils „40.8 ₺“ bzw. ganze Beträge ohne Kuruş; jetzt überall gleich (Web und App). */
export function para(n: number): string {
  const x = Number(n)
  if (!Number.isFinite(x)) return '—'
  try {
    // Fix 4: geschütztes Leerzeichen vor ₺ (nie umbrechen), in AR als LTR isoliert (Reihenfolge im RTL-Fließtext)
    return ltrIsole(mitWaehrung(new Intl.NumberFormat(yerel(), { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(x)), rtl())
  } catch { return mitWaehrung(x.toFixed(2)) }
}

/** Datum kurz nach Sprache (z. B. „14 Aralık“) */
export function tarihKisa(d: Date | string): string {
  try { return new Date(d).toLocaleDateString(yerel(), { day: 'numeric', month: 'long' }) } catch { return String(d) }
}

/** Vasıta/Emlak-Faktor aus der Preisliste (höchster Wert für vasita/emlak; 1 = kein Unterschied) */
export function faktorVasitaEmlak(kf: SuperFiyatlar['kategori_faktor']): number {
  if (typeof kf === 'number') return kf > 0 ? kf : 1
  if (!kf || typeof kf !== 'object') return 1
  const werte = Object.entries(kf)
    .filter(([k]) => /vas[iı]ta|emlak|arac|ara[cç]/i.test(k))
    .map(([, v]) => sayi(v)).filter((v) => v > 0)
  const alle = werte.length ? werte : Object.values(kf).map(sayi).filter((v) => v > 0 && v !== 1)
  return alle.length ? Math.max(...alle) : 1
}

/** Faktor für eine bestimmte İlan: vom Server mitgeliefert, sonst aus der Hauptkategorie */
export function ilanFaktor(ilan: SuperIlan | null | undefined, kf: SuperFiyatlar['kategori_faktor']): number {
  if (!ilan) return 1
  if (ilan.faktor && ilan.faktor > 0) return ilan.faktor
  const slug = String(ilan.ana_kategori_slug || '')
  if (slug && kf && typeof kf === 'object' && sayi((kf as any)[slug]) > 0) return sayi((kf as any)[slug])
  return 1
}

// ── Einstieg „Süper yap“ von überall (İlanlarım, Detailseite, Paketseite) ──
// App.tsx hört auf das Ereignis und öffnet die Kasse; so braucht keine Seite neue Props.
export const SUPER_AC = 'kapbeni:super-ac'
export interface SuperAcDetay {
  mod?: 'bireysel' | 'kurumsal' | 'sepet'; ilanId?: string | number; kod?: string; vasitaEmlak?: boolean; sepet?: SepetKalem[]
  /** Fix 13: Vorgang ohne Geldfluss (Kontingent einlösen bzw. Startaktion 0 TL) – nur dann öffnet die Kasse in der App */
  ucretsiz?: boolean
}
/** Fix 13: In der App sind nur Vorgänge ohne Geldfluss erlaubt – Kontingent übrig oder Startaktion aktiv */
export const appUcretsizYol = (hak: number, kampanyaAktif: boolean): boolean => hak > 0 || kampanyaAktif
export function superKasseAc(d: SuperAcDetay = {}): void {
  // Google-Play-Regeln (07.12.2026): In der App wird Süper nicht verkauft und auf keinen anderen
  // Zahlungsweg verwiesen (Server sperrt App-Käufe zusätzlich mit 403). Fix 13: Vorgänge ohne Geldfluss
  // (Kontingent einlösen, Startaktion 0 TL) öffnen die Kasse auch in der App – sie zeigt dort nur diese Wege.
  if (IST_APP && !d.ucretsiz) return
  try { window.dispatchEvent(new CustomEvent<SuperAcDetay>(SUPER_AC, { detail: d })) } catch { /* alt */ }
}
/** Nach Kauf/Einlösung: Listen (İlanlarım, Detail) laden den Süper-Status neu */
export const SUPER_DEGISTI = 'kapbeni:super-degisti'

// ── Fix 27 (Punkt 1): Bildirim/Push „Süper İlan süren bitti / yarın bitiyor“ → direkt verlängern ──
// Link vom Server: /#/ilan/<uuid>?super=uzat. Die Adresse bleibt #/ilan/<uuid> (navZuHash lässt die Query weg);
// der Wunsch „Kasse öffnen“ wird hier gemerkt (Modulvariable + sessionStorage, übersteht Login/Neuaufbau)
// und von SuperSahipKutu bzw. Details einmalig verbraucht.
const UZAT_KEY = 'kb_super_uzat'
let uzatUuid: string | null = null
/** uuid aus einem Link/Hash mit ?super=uzat (z. B. '/#/ilan/<uuid>?super=uzat'), sonst null */
export function superUzatLink(link: string | null | undefined): string | null {
  const h = String(link || '').replace(/^\/+/, '').replace(/^#/, '')
  const [pfad, q] = h.split('?')
  if (!q) return null
  let p: URLSearchParams
  try { p = new URLSearchParams(q) } catch { return null }
  if (p.get('super') !== 'uzat') return null
  const m = /^\/?ilan\/([^/?#]+)$/.exec(pfad)
  if (!m) return null
  try { return decodeURIComponent(m[1]) } catch { return m[1] }
}
/** Ereignis nach superUzatMerke: ist die Detailseite dieses İlan schon offen, öffnet SuperSahipKutu die Kasse erneut */
export const SUPER_UZAT = 'kapbeni:super-uzat'
export function superUzatMerke(uuid: string): void {
  uzatUuid = uuid
  try { sessionStorage.setItem(UZAT_KEY, uuid) } catch { /* privat */ }
  try { window.dispatchEvent(new CustomEvent(SUPER_UZAT, { detail: uuid })) } catch { /* alt */ }
}
/** Steht für dieses İlan ein Verlängern-Wunsch an? peek=true → nicht verbrauchen */
export function superUzatAl(uuid: string, peek = false): boolean {
  let v = uzatUuid
  if (!v) { try { v = sessionStorage.getItem(UZAT_KEY) } catch { /* privat */ } }
  if (!v || v !== uuid) return false
  if (!peek) { uzatUuid = null; try { sessionStorage.removeItem(UZAT_KEY) } catch { /* privat */ } }
  return true
}
