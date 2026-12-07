// ════════════════════════════════════════════════════════════════════════════
//  DEMO · Kimlik kontrolü (Burak 04.12.2026): 10× aufs Kap-Beni-Logo tippen (nur in der App).
//  Echte Prüfung (Chip, Canlılık, Gesicht) ohne Konto, nur zum Testen. Der Server speichert
//  nichts und ändert kein Konto; auf Prod ist der Demo-Weg abgeschaltet.
// ════════════════════════════════════════════════════════════════════════════
import { useState } from 'react'
import { kimlikDemoBaslat } from '../../lib/kimlikAkis'
import { iptalMi, type KimlikSonuc } from '../../lib/app'
import { t } from '../../lib/dil'

export default function KimlikDemo({ onKapat }: { onKapat: () => void }) {
  const [laeuft, setLaeuft] = useState(false)
  const [hata, setHata] = useState<string | null>(null)
  const [sonuc, setSonuc] = useState<KimlikSonuc | null>(null)

  const baslat = async () => {
    setHata(null); setSonuc(null); setLaeuft(true)
    try {
      setSonuc(await kimlikDemoBaslat())
    } catch (e: any) {
      if (!iptalMi(e)) setHata(e?.message || t('Demo başlatılamadı.'))
    } finally { setLaeuft(false) }
  }

  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center" role="dialog" aria-modal="true" aria-label={t('Demo kimlik kontrolü')}>
      <div className="absolute inset-0 bg-black/50" onClick={onKapat} />
      <div className="kb-sheet relative z-10 w-full bg-white rounded-t-[20px] p-5" data-testid="kimlik-demo">
        <div className="flex items-center justify-between gap-2 mb-2">
          <span className="kb-demo-etk">DEMO</span>
          <button type="button" className="kb-x" onClick={onKapat} aria-label={t('Kapat')}><i className="ti ti-x" /></button>
        </div>
        <h2 className="text-lg font-extrabold">{t('Kimlik kontrolü (test)')}</h2>
        <p className="text-sm text-[var(--ink2)] mt-1">
          {t('Sadece test içindir: hesap gerekmez ve sonuç hiçbir hesaba kaydedilmez. Çip, canlılık ve yüz kontrolü gerçek olarak yapılır.')}
        </p>
        {hata && <div className="kb-hs-hata mt-3" role="alert">{hata}</div>}
        {sonuc && (
          <div className="mt-3">
            <p className={`font-bold ${sonuc.durum === 'dogrulandi' ? 'text-green-700' : 'text-[var(--red)]'}`}>
              {sonuc.durum === 'dogrulandi' ? t('Onaylandı · {rozet}', { rozet: sonuc.rozet || '' }) : t('Kontrol tamamlanamadı')}
            </p>
            <ul className="mt-2 space-y-1 text-sm">
              {sonuc.kontroller.map((k) => (
                <li key={k.ad} className="flex gap-2">
                  <i className={`ti ${k.ok === true ? 'ti-circle-check text-green-600' : k.ok === false ? 'ti-circle-x text-[var(--red)]' : 'ti-circle-minus text-[var(--mute)]'}`} />
                  <span><b>{t(k.ad)}</b>{k.aciklama ? ` · ${t(k.aciklama)}` : ''}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        <button type="button" className="kb-btn kb-btn-red w-full mt-4" onClick={baslat} disabled={laeuft}>
          {laeuft ? t('Başlatılıyor…') : sonuc ? t('Yeniden dene') : t('Demo kontrolünü başlat')}
        </button>
      </div>
    </div>
  )
}
