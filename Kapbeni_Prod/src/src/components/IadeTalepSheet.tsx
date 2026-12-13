// ════════════════════════════════════════════════════════════════════════════
//  „İade talep et“ (Fix 24, 13.12.2026): Antrag auf volle Erstattung für ein noch nicht gestartetes bzw.
//  ungenutztes Paket binnen 14 Tagen nach der Zahlung. Server: POST /odeme/siparis/:no/iade-talebi.
//  Nur Antrag – Kap Beni bearbeitet ihn im Admin; Geld fließt nicht automatisch zurück.
// ════════════════════════════════════════════════════════════════════════════
import { useEffect, useRef, useState } from 'react'
import { odemeApi } from '../api'
import { useGeriKapat } from '../lib/geriTusu'
import { para } from '../lib/super'
import { t } from '../lib/dil'
import { urunAdi, type UrunYapi } from '../lib/urunAdi'

export interface TalepSiparis {
  siparis_no: string; urun_adi?: string; urun?: UrunYapi | null; kalem_tipi?: string
  iade_talebi: { mumkun: boolean; tutar: number; son_tarih?: string | null }
}

export default function IadeTalepSheet({ siparis, onKapat, onTamam }: { siparis: TalepSiparis | null; onKapat: () => void; onTamam: () => void }) {
  const offen = siparis != null
  const kapat = useGeriKapat(offen, onKapat, { escape: true })
  const [not, setNot] = useState('')
  const [onay, setOnay] = useState(false)
  const [durum, setDurum] = useState<'' | 'gonderiliyor' | 'ok'>('')
  const [hata, setHata] = useState<string | null>(null)
  const sendet = useRef(false)
  useEffect(() => {
    if (!offen) return
    setNot(''); setOnay(false); setDurum(''); setHata(null); sendet.current = false
  }, [offen])
  if (!siparis) return null
  const it = siparis.iade_talebi
  const gonder = async () => {
    if (!onay || sendet.current) return
    sendet.current = true; setDurum('gonderiliyor'); setHata(null)
    try {
      await odemeApi.iadeTalebi(siparis.siparis_no, { not: not.trim() || undefined, onay: true })
      setDurum('ok'); onTamam()
    } catch (e: any) {
      setHata(e?.message || t('İade talebi gönderilemedi')); setDurum(''); sendet.current = false
      if (e?.status === 409) onTamam()
    }
  }
  return (
    <div className="kb-ov" onClick={durum === 'gonderiliyor' ? undefined : kapat}>
      <div className="kb-sheet" role="dialog" aria-modal="true" aria-label={t('İade talep et')} onClick={(e) => e.stopPropagation()}>
        <div className="grab" />
        <button type="button" className="kb-x" aria-label={t('Kapat')} onClick={kapat} disabled={durum === 'gonderiliyor'}><i className="ti ti-x" /></button>
        {durum === 'ok' ? (
          <div className="kb-det-ok" role="status">
            <span><i className="ti ti-check" /></span>
            <h3>{t('İade talebin alındı')}</h3>
            <p className="kb-hs-not" style={{ margin: '4px 0 12px' }}>
              {t('Talebin işleme alınır. Durumu Siparişlerim bölümünde görebilirsin; onaylanırsa {tutar} ödemede kullandığın karta iade edilir.', { tutar: para(Number(it.tutar) || 0) })}
            </p>
            <button type="button" className="kb-btn kb-btn-red" onClick={kapat}>{t('Kapat')}</button>
          </div>
        ) : (
          <>
            <h3>{t('İade talep et')}</h3>
            <p className="kb-hs-not" style={{ margin: '0 0 10px' }}><bdi dir="auto">{urunAdi(siparis)}</bdi> · <bdi dir="ltr">{siparis.siparis_no}</bdi></p>
            <dl className="kb-iptal-tutar">
              <div className="top"><dt>{t('İade edilecek tutar')}</dt><dd>{para(Number(it.tutar) || 0)}</dd></div>
            </dl>
            <p className="kb-hs-not" style={{ margin: '8px 0 10px' }}>
              {t('Bu paket henüz başlamadığı için ödediğin tutarın tamamı iade edilir. Kesinti yapılmaz.')}{' '}
              {t('İade yapıldığında paket hakların kullanım dışı kalır.')}
            </p>
            <label className="kb-lbl" htmlFor="its-not">{t('Not (isteğe bağlı)')}</label>
            <textarea id="its-not" className="kb-inp kb-ta" rows={2} maxLength={300} value={not} onChange={(e) => setNot(e.target.value)} />
            <label className="kb-iptal-onay">
              <input type="checkbox" checked={onay} onChange={(e) => setOnay(e.target.checked)} />
              <span>{t('Bu sipariş için iade talep ediyorum.')}</span>
            </label>
            {hata && <p role="alert" className="kb-hs-hata" style={{ marginTop: 8 }}>{hata}</p>}
            <div className="kb-det-mbtn">
              <button type="button" className="kb-btn kb-btn-ghost" onClick={kapat} disabled={durum === 'gonderiliyor'}>{t('Vazgeç')}</button>
              <button type="button" className="kb-btn kb-btn-red" disabled={!onay || durum === 'gonderiliyor'} aria-busy={durum === 'gonderiliyor' || undefined} onClick={gonder}>
                {durum === 'gonderiliyor' ? t('Gönderiliyor…') : t('Talebi gönder')}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
