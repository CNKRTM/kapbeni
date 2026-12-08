// ════════════════════════════════════════════════════════════════════════════
//  Kupon-Eingabe für die Kassen (SuperKasse, PackagesModal) – 08.12.2026.
//  Ein Feld + „Uygula“ (Großbuchstaben beim Tippen). Gültig → grüner Kasten mit Code, Art und ×.
//  Die Prüfung macht der Aufrufer (onUygula → Server-Vorschau mit kupon_kodu); Fehlertexte über
//  lib/kupon.ts je Code in allen Sprachen. Stil: vorhandene kb-Klassen (kb-f, kb-inp, kb-btn).
// ════════════════════════════════════════════════════════════════════════════
import { useState } from 'react'
import { t } from '../lib/dil'
import { kuponDeger, kuponHataMetni, type KuponBilgi } from '../lib/kupon'

interface Props {
  aktif: KuponBilgi | null
  onUygula: (kod: string) => Promise<void>
  onKaldir: () => void
  para: (n: number) => string
  id?: string
}

export default function KuponAlani({ aktif, onUygula, onKaldir, para, id = 'kupon' }: Props) {
  const [kod, setKod] = useState('')
  const [laeuft, setLaeuft] = useState(false)
  const [hata, setHata] = useState<string | null>(null)

  const uygula = async () => {
    const k = kod.trim()
    if (!k) return
    setLaeuft(true); setHata(null)
    try { await onUygula(k); setKod('') } catch (e: any) {
      setHata(kuponHataMetni(e, para) || e?.message || t('Kupon uygulanamadı.'))
    } finally { setLaeuft(false) }
  }

  if (aktif) {
    return (
      <div className="kb-f">
        <div className="flex items-center gap-2 p-3 rounded-[var(--r)]" style={{ background: 'var(--bg)', boxShadow: 'inset 0 0 0 1.5px var(--green)' }} role="status">
          <i className="ti ti-discount-check text-xl" style={{ color: 'var(--green)' }} aria-hidden="true" />
          <span className="flex-1 min-w-0 text-sm">
            <b style={{ color: 'var(--ink)', letterSpacing: '.06em' }}>{aktif.kod}</b> <span className="text-[var(--ink2)]">({kuponDeger(aktif, para)})</span><br />
            <small className="text-[var(--ink2)]">{t('Kupon uygulandı: −{tutar} (KDV hariç)', { tutar: '⁦' + para(aktif.indirim_netto) + '⁩' })}</small>
          </span>
          <button type="button" className="kb-x kb-x-sm" style={{ position: 'static' }} aria-label={t('Kuponu kaldır')} onClick={() => { onKaldir(); setHata(null) }}>
            <i className="ti ti-x" />
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="kb-f">
      <label htmlFor={id}>{t('Kupon kodu')} <span className="opt">{t('isteğe bağlı')}</span></label>
      <div className="flex gap-2">
        <input id={id} className="kb-inp flex-1 min-w-0" style={{ minHeight: 44, textTransform: 'uppercase', letterSpacing: '.06em' }}
          value={kod} maxLength={50} autoComplete="off" spellCheck={false} placeholder={t('Kupon kodu girin')}
          onChange={(e) => { setKod(e.target.value.toUpperCase().replace(/\s+/g, '')); setHata(null) }}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); uygula() } }} />
        <button type="button" onClick={uygula} disabled={laeuft || !kod.trim()} className="kb-btn kb-btn-ghost disabled:opacity-50">
          {laeuft ? '…' : t('Uygula')}
        </button>
      </div>
      {hata && <p className="kb-f-err mt-1.5 mb-0" role="alert">{hata}</p>}
    </div>
  )
}
