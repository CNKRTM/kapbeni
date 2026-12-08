// ════════════════════════════════════════════════════════════════════════════
//  P10 (08.12.2026): pflegbare Inhalte aus Admin › İçerik.
//  GET /api/duyurular?hedef=web|app → Duyuru-Band, Laufband, „Nasıl çalışır?“.
//  Ein Abruf je Seitenaufruf (geteiltes Promise). Texte kommen in allen Sprachen;
//  metin() nimmt die aktive Sprache, sonst Türkisch. laufband/nasil = null →
//  die Komponenten zeigen ihre eingebauten Texte (Rückfall ohne API).
// ════════════════════════════════════════════════════════════════════════════
import { useEffect, useState } from 'react'
import { ve } from '../api'
import { IST_APP } from './app'
import { aktifDil } from './dil'

export type CokDilli = Partial<Record<'tr' | 'de' | 'en' | 'ar' | 'ru' | 'uk' | 'az', string>>
export interface Duyuru {
  id: number
  tur: 'bilgi' | 'uyari' | 'kampanya'
  baslik: CokDilli
  metin: CokDilli
  link: string | null
  link_metin: CokDilli
  kapatilabilir: boolean
  ornek: boolean
  v: number
}
export interface Icerik {
  duyurular: Duyuru[]
  laufband: { ikon: string; metin: CokDilli }[] | null
  nasil: { ikon: string; baslik: CokDilli; metin: CokDilli }[] | null
}

const LEER: Icerik = { duyurular: [], laufband: null, nasil: null }
let _laden: Promise<Icerik> | null = null

export function icerikYukle(): Promise<Icerik> {
  if (!_laden) {
    _laden = ve.get<Icerik>(`/duyurular?hedef=${IST_APP ? 'app' : 'web'}`)
      .then((d) => ({
        duyurular: Array.isArray(d?.duyurular) ? d.duyurular : [],
        laufband: Array.isArray(d?.laufband) && d.laufband.length ? d.laufband : null,
        nasil: Array.isArray(d?.nasil) && d.nasil.length >= 2 ? d.nasil : null,
      }))
      .catch(() => { _laden = null; return LEER })
  }
  return _laden
}

/** Inhalte als Hook; vor dem Laden leer (Komponenten zeigen dann ihren Rückfall). */
export function useIcerik(): Icerik {
  const [d, setD] = useState<Icerik>(LEER)
  useEffect(() => {
    let ok = true
    icerikYukle().then((x) => { if (ok) setD(x) })
    return () => { ok = false }
  }, [])
  return d
}

/** Text in der aktiven Sprache, sonst Türkisch. */
export const metin = (o: CokDilli | null | undefined): string => (o && (o[aktifDil()] || o.tr)) || ''
