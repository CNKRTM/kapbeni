// Fix 35: Stückzahl mit Minus/Plus und direkter Eingabe (İlan ver, İlanlarım, „Kaç adet satıldı?“).
import { useEffect, useRef, useState } from 'react'
import { ve } from '../../api'
import { t } from '../../lib/dil'
import { stokText } from '../../lib/stok'

export default function AdetSec({ deger, max, onDegis, etiket, kompakt = false, kilitli = false }: {
  deger: number; max: number; onDegis: (n: number) => void; etiket?: string; kompakt?: boolean; kilitli?: boolean
}) {
  const [metin, setMetin] = useState(String(deger))
  useEffect(() => { setMetin(String(deger)) }, [deger])
  const setze = (n: number) => onDegis(Math.min(Math.max(1, n), Math.max(1, max)))
  return (
    <span className={`kb-adet${kompakt ? ' kucuk' : ''}`} role="group" aria-label={etiket || t('Adet')} data-testid="adet-sec">
      <button type="button" aria-label={t('Adedi azalt')} disabled={kilitli || deger <= 1} onClick={() => setze(deger - 1)}><i className="ti ti-minus" aria-hidden="true" /></button>
      <input inputMode="numeric" autoComplete="off" aria-label={etiket || t('Adet')} value={metin} disabled={kilitli} maxLength={5}
        onChange={(e) => { const z = e.target.value.replace(/\D/g, ''); setMetin(z); if (Number(z) >= 1) setze(Number(z)) }}
        onBlur={() => setMetin(String(deger))} />
      <button type="button" aria-label={t('Adedi artır')} disabled={kilitli || deger >= max} onClick={() => setze(deger + 1)}><i className="ti ti-plus" aria-hidden="true" /></button>
    </span>
  )
}

/** Zeile unter dem eigenen İlan: Stückzahl sehen und ändern; speichert kurz nach der letzten Änderung. */
export function StokSatir({ uuid, stok, satilan, max, onKaydedildi }: {
  uuid: string; stok: number; satilan: number; max: number; onKaydedildi: (stok: number) => void
}) {
  const [n, setN] = useState(stok)
  const [hata, setHata] = useState('')
  const uhr = useRef<number>()
  const stand = useRef(stok)
  useEffect(() => { stand.current = stok; setN(stok) }, [stok])
  useEffect(() => () => window.clearTimeout(uhr.current), [])
  const degis = (x: number) => {
    setN(x); setHata('')
    window.clearTimeout(uhr.current)
    uhr.current = window.setTimeout(async () => {
      try {
        const r = await ve.patch<{ stok_adet: number }>(`/ilanlar/${uuid}/stok`, { adet: x })
        onKaydedildi(r.stok_adet)
      } catch (e: any) { setN(stand.current); setHata(e?.message || t('İşlem yapılamadı. Lütfen tekrar deneyin.')) }
    }, 500)
  }
  return (
    <div className="kb-stok-satir" data-testid="stok-satir">
      <span className="ad">{t('Adet')}{satilan > 0 && <small>{stokText(0, satilan)}</small>}</span>
      <AdetSec deger={n} max={Math.max(max, stok)} onDegis={degis} kompakt />
      {hata && <span className="hata" role="alert">{hata}</span>}
    </div>
  )
}
