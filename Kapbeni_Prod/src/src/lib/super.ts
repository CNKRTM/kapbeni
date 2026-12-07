// ════════════════════════════════════════════════════════════════════════════
//  Süper İlan (bezahlte Hervorhebung), Sitzung 21 (07.12.2026, GO Burak).
//  Vertrag: uebergabe/21-super-ilan-plan.md. Preise kommen IMMER vom Server
//  (GET /api/super/fiyatlar); der Client rechnet nur Anzeigewerte (Preis pro Tag,
//  je Süper hafta, Vasıta/Emlak-Faktor). Den Betrag der Bestellung bestimmt der Server.
//  Wahrheit am İlan: boost_type='super' + boost_bitis > jetzt (bzw. Feld `super`).
//  Texte versprechen nur Sichtbarkeit – keine güvence, keine Klick-/Verkaufszahlen.
// ════════════════════════════════════════════════════════════════════════════
import { ve } from '../api'
import { t, yerel } from './dil'
import { IST_APP } from './app'

export interface SuperFiyat { kod: string; gun: number; fiyat: number; ad?: string }
export interface KurumsalFiyat { kod: string; birim: number; gun: number; fiyat: number; ad?: string }
export interface SuperFiyatlar {
  bireysel: SuperFiyat[]
  kurumsal: KurumsalFiyat[]
  /** Faktor je Hauptkategorie (z. B. { vasita: 1, emlak: 1 }) – Form laut Vertrag offen, daher tolerant gelesen */
  kategori_faktor: Record<string, number> | number | null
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
}
export interface SuperKontingent { birim_kalan: number; bitis: string | null; birim_toplam?: number }
export interface SuperBenim { ilanlar: SuperIlan[]; kontingent: SuperKontingent | null }

/** Zahl sicher lesen (numeric aus Postgres kommt als Text) */
const sayi = (v: unknown): number => { const n = Number(v); return Number.isFinite(n) ? n : 0 }

let fiyatCache: Promise<SuperFiyatlar> | null = null
/** Öffentliche Preisliste; einmal je Seitenaufruf geladen (Fehler → nächster Aufruf versucht neu). */
export function superFiyatlar(): Promise<SuperFiyatlar> {
  if (!fiyatCache) {
    fiyatCache = ve.get<any>('/super/fiyatlar').then((d) => ({
      bireysel: (Array.isArray(d?.bireysel) ? d.bireysel : [])
        .map((x: any) => ({ kod: String(x.kod), gun: sayi(x.gun), fiyat: sayi(x.fiyat), ad: x.ad || undefined }))
        .filter((x: SuperFiyat) => x.kod && x.gun > 0 && x.fiyat > 0)
        .sort((a: SuperFiyat, b: SuperFiyat) => a.gun - b.gun),
      kurumsal: (Array.isArray(d?.kurumsal) ? d.kurumsal : [])
        .map((x: any) => ({ kod: String(x.kod), birim: sayi(x.birim), gun: sayi(x.gun) || 30, fiyat: sayi(x.fiyat), ad: x.ad || undefined }))
        .filter((x: KurumsalFiyat) => x.kod && x.birim > 0 && x.fiyat > 0)
        .sort((a: KurumsalFiyat, b: KurumsalFiyat) => a.birim - b.birim),
      kategori_faktor: d?.kategori_faktor ?? null,
    })).catch((e) => { fiyatCache = null; throw e })
  }
  return fiyatCache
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
    })),
    kontingent: k && sayi(k.birim_kalan) >= 0 ? { birim_kalan: sayi(k.birim_kalan), bitis: k.bitis || null, birim_toplam: k.birim_toplam != null ? sayi(k.birim_toplam) : undefined } : null,
  }
}

/** Fehler mit Serverdaten (hata, alanlar) wie odemeApi.baslat – eigenes fetch, damit die Feldliste ankommt. */
async function postMitDaten(pfad: string, body: unknown): Promise<any> {
  const token = localStorage.getItem('sg_token')
  const r = await fetch(`/api${pfad}`, {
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
  onizleme: (kod: string, ilanId?: string | number) =>
    ve.get<any>(`/super/onizleme?kod=${encodeURIComponent(kod)}${ilanId != null ? `&ilan_id=${encodeURIComponent(String(ilanId))}` : ''}`),
  /** Bireysel: Süper für eine eigene İlan kaufen → { odeme_url } wie der Paketkauf */
  siparis: (b: { ilan_id: string | number; kod: string; fatura: any; onaylar: any }) => postMitDaten('/super/siparis', b),
  /** Kurumsal: Kontingent-Paket kaufen */
  kurumsalSiparis: (b: { kod: string; fatura: any; onaylar: any }) => postMitDaten('/super/kurumsal-siparis', b),
  /** 1 Einheit (Vasıta/Emlak ggf. 2) einlösen → 7 Tage Süper */
  kontingentKullan: (ilan_id: string | number) => postMitDaten('/super/kontingent-kullan', { ilan_id }),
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

/** TL-Betrag nach Sprache (Intl, Währung TRY); ganze Beträge ohne Nachkommastellen */
export function para(n: number): string {
  const ganz = Math.abs(n - Math.round(n)) < 0.005
  try {
    return new Intl.NumberFormat(yerel(), { style: 'currency', currency: 'TRY', minimumFractionDigits: ganz ? 0 : 2, maximumFractionDigits: ganz ? 0 : 2 }).format(n)
  } catch { return `${n} ₺` }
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
export interface SuperAcDetay { mod?: 'bireysel' | 'kurumsal'; ilanId?: string | number; kod?: string; vasitaEmlak?: boolean }
export function superKasseAc(d: SuperAcDetay = {}): void {
  // Google-Play-Regeln (07.12.2026): In der App wird Süper nicht verkauft und auf keinen anderen
  // Zahlungsweg verwiesen. Die Kasse öffnet sich dort nie (Server sperrt App-Käufe zusätzlich mit 403).
  if (IST_APP) return
  try { window.dispatchEvent(new CustomEvent<SuperAcDetay>(SUPER_AC, { detail: d })) } catch { /* alt */ }
}
/** Nach Kauf/Einlösung: Listen (İlanlarım, Detail) laden den Süper-Status neu */
export const SUPER_DEGISTI = 'kapbeni:super-degisti'
