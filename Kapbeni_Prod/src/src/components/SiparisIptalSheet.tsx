// ════════════════════════════════════════════════════════════════════════════
//  Bestellung selbst stornieren (Fix-Paket 2, Punkt 17, Burak 09.12.2026).
//  Zeigt vor dem Absenden klar: gezahlt / İşlem masrafı (%) / Erstattung. Grund-Auswahl Pflicht, Notiz optional,
//  Häkchen als Bestätigung. Danach dieselbe İade wie im Admin (Server: POST /odeme/siparis/:no/iptal).
//  Süper endet sofort, das İlan bleibt als normales İlan veröffentlicht. Doppelklick: Knopf gesperrt + Server-Sperre.
// ════════════════════════════════════════════════════════════════════════════
import { useEffect, useRef, useState } from 'react'
import { odemeApi } from '../api'
import { useGeriKapat } from '../lib/geriTusu'
import { para } from '../lib/super'
import { t } from '../lib/dil'
import { urunAdi, type UrunYapi } from '../lib/urunAdi'   // Fix 8a (E4)

export interface IptalSiparis {
  siparis_no: string; urun_adi?: string; urun?: UrunYapi | null; kalem_tipi?: string
  iptal: { mumkun: boolean; odenen: number; kesinti_yuzde: number; kesinti: number; iade_tutari: number; son_tarih?: string | null }
}

const SEBEPLER: [string, string][] = [
  ['yanlislikla', 'Yanlışlıkla satın aldım'],
  ['ihtiyac_yok', 'Artık ihtiyacım yok'],
  ['ilan_satildi', 'İlanım satıldı veya kaldırılacak'],
  ['memnun_degil', 'Beklediğim gibi değil'],
  ['diger', 'Diğer'],
]

// Beträge immer mit Kuruş (auch 0,00 ₺ – formatFiyat zeigt bei 0 „Fiyat sorulur“)
const tl = (n: number) => para(Number(n) || 0)   // Fix 3: zentrale Geldformatierung

export default function SiparisIptalSheet({ siparis, onKapat, onTamam }: { siparis: IptalSiparis | null; onKapat: () => void; onTamam: () => void }) {
  const offen = siparis != null
  const kapat = useGeriKapat(offen, onKapat, { escape: true })
  const [sebep, setSebep] = useState('')
  const [not, setNot] = useState('')
  const [onay, setOnay] = useState(false)
  const [durum, setDurum] = useState<'' | 'gonderiliyor' | 'ok'>('')
  const [hata, setHata] = useState<string | null>(null)
  const [ergebnis, setErgebnis] = useState<{ tutar: number; odeme: string } | null>(null)
  const sendet = useRef(false)
  useEffect(() => {
    if (!offen) return
    setSebep(''); setNot(''); setOnay(false); setDurum(''); setHata(null); setErgebnis(null); sendet.current = false
  }, [offen])
  if (!siparis) return null
  const ip = siparis.iptal
  const super_ = (siparis.kalem_tipi || '').startsWith('super')
  const bereit = !!sebep && onay
  const gonder = async () => {
    if (!bereit || sendet.current) return
    sendet.current = true; setDurum('gonderiliyor'); setHata(null)
    try {
      const r = await odemeApi.iptal(siparis.siparis_no, { sebep, not: not.trim() || undefined, onay: true })
      setErgebnis({ tutar: Number(r?.iade?.tutar ?? ip.iade_tutari), odeme: String(r?.iade?.odeme_durum || '') })
      setDurum('ok'); onTamam()
    } catch (e: any) {
      setHata(e?.message || t('İptal başlatılamadı')); setDurum(''); sendet.current = false
      if (e?.status === 409) onTamam()
    }
  }
  return (
    <div className="kb-ov" onClick={durum === 'gonderiliyor' ? undefined : kapat}>
      <div className="kb-sheet" role="dialog" aria-modal="true" aria-label={t('Siparişi iptal et')} onClick={(e) => e.stopPropagation()}>
        <div className="grab" />
        <button type="button" className="kb-x" aria-label={t('Kapat')} onClick={kapat} disabled={durum === 'gonderiliyor'}><i className="ti ti-x" /></button>
        {durum === 'ok' && ergebnis ? (
          <div className="kb-det-ok" role="status">
            <span><i className="ti ti-check" /></span>
            <h3>{t('Siparişin iptal edildi')}</h3>
            <p className="kb-hs-not" style={{ margin: '4px 0 12px' }}>
              {ergebnis.odeme === 'basarili'
                ? t('{tutar} ödeme kuruluşuna iade edildi. Kartına yansıma süresi bankana bağlıdır.', { tutar: tl(ergebnis.tutar) })
                : t('{tutar} iadesi ödeme kuruluşuna iletildi. Durumu Siparişlerim bölümünde görebilirsin.', { tutar: tl(ergebnis.tutar) })}
            </p>
            <button type="button" className="kb-btn kb-btn-red" onClick={kapat}>{t('Kapat')}</button>
          </div>
        ) : (
          <>
            <h3>{t('Siparişi iptal et')}</h3>
            <p className="kb-hs-not" style={{ margin: '0 0 10px' }}><bdi dir="auto">{urunAdi(siparis)}</bdi> · <bdi dir="ltr">{siparis.siparis_no}</bdi></p>
            <dl className="kb-iptal-tutar">
              <div><dt>{t('Ödenen tutar')}</dt><dd>{tl(ip.odenen)}</dd></div>
              <div><dt>{t('İşlem masrafı kesintisi (%{yuzde})', { yuzde: String(ip.kesinti_yuzde) })}</dt><dd>− {tl(ip.kesinti)}</dd></div>
              <div className="top"><dt>{t('İade edilecek tutar')}</dt><dd>{tl(ip.iade_tutari)}</dd></div>
            </dl>
            <p className="kb-hs-not" style={{ margin: '8px 0 10px' }}>
              {t('Kesinti, ödeme kuruluşu ve işlem masrafları içindir ve iade edilmez.')}{' '}
              {super_ ? t('Süper İlan hemen sona erer; ilanın normal ilan olarak yayında kalır.') : t('Paket hakların hesabından kaldırılır.')}
            </p>
            <fieldset className="kb-iptal-sebep">
              <legend className="kb-lbl">{t('İptal sebebi')}</legend>
              {SEBEPLER.map(([k, ad]) => (
                <label key={k}><input type="radio" name="iptal-sebep" value={k} checked={sebep === k} onChange={() => setSebep(k)} /> {t(ad)}</label>
              ))}
            </fieldset>
            <label className="kb-lbl" htmlFor="sis-not" style={{ marginTop: 10 }}>{t('Not (isteğe bağlı)')}</label>
            <textarea id="sis-not" className="kb-inp kb-ta" rows={2} maxLength={300} value={not} onChange={(e) => setNot(e.target.value)} />
            <label className="kb-iptal-onay">
              <input type="checkbox" checked={onay} onChange={(e) => setOnay(e.target.checked)} />
              <span>{t('{tutar} iade edileceğini ve kesintinin iade edilmeyeceğini onaylıyorum.', { tutar: tl(ip.iade_tutari) })}</span>
            </label>
            {hata && <p role="alert" className="kb-hs-hata" style={{ marginTop: 8 }}>{hata}</p>}
            <div className="kb-det-mbtn">
              <button type="button" className="kb-btn kb-btn-ghost" onClick={kapat} disabled={durum === 'gonderiliyor'}>{t('Vazgeç')}</button>
              <button type="button" className="kb-btn kb-btn-red" disabled={!bereit || durum === 'gonderiliyor'} aria-busy={durum === 'gonderiliyor' || undefined} onClick={gonder}>
                {durum === 'gonderiliyor' ? t('İptal ediliyor…') : t('İptal et ve iade al')}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
