// Fix 35 (Burak 22.12.2026): Stückzahl je İlan. Höchstmenge kommt vom Server (Sistem Ayarları, privat/gewerblich).
import { useEffect, useState } from 'react'
import { ve } from '../api'
import { t } from './dil'

let merk: { konto: string; max: number } | null = null

/** Nach dem Wechsel zum Firmenkonto: Höchstmenge neu holen */
export function stokMaxSifirla(): void { merk = null; window.dispatchEvent(new Event('kb-stok-max')) }

/** Höchste erlaubte Stückzahl des angemeldeten Kontos (bis die Antwort da ist: 3). */
export function useStokMax(konto: string | number | null | undefined): number {
  const k = String(konto || '')
  const [max, setMax] = useState(merk && merk.konto === k ? merk.max : 3)
  const [neu, setNeu] = useState(0)
  useEffect(() => { const f = () => setNeu((n) => n + 1); window.addEventListener('kb-stok-max', f); return () => window.removeEventListener('kb-stok-max', f) }, [])
  useEffect(() => {
    if (!k || (merk && merk.konto === k)) { if (merk && merk.konto === k) setMax(merk.max); return }
    let da = true
    ve.get<{ max: number }>('/ilanlar/stok-sinir').then((d) => {
      if (!d?.max) return
      merk = { konto: k, max: d.max }
      if (da) setMax(d.max)
    }).catch(() => { /* Standard; der Server prüft ohnehin */ })
    return () => { da = false }
  }, [k, neu])
  return max
}

/** „7 adet mevcut · 3 satıldı“ – leer bei einem Einzelstück ohne Verkauf */
export function stokText(stok?: number, satilan?: number): string {
  const s = stok ?? 1, v = satilan ?? 0
  if (s <= 1 && v < 1) return ''
  return [s > 0 ? t('{n} adet mevcut', { n: s }) : '', v > 0 ? t('{n} adet satıldı', { n: v }) : ''].filter(Boolean).join(' · ')
}
