// ════════════════════════════════════════════════════════════════════════════
//  Aufklappbare Bewertung (Paket B, Sammelliste 4 Punkt 4, 07.12.2026).
//  Zu: „★ 4,8 (23)“ neben dem Namen. Auf: Verteilung 5→1 als Balken, Schnitt je Teilnote,
//  letzte Kommentare (Datum, Übergabeart, Antwort). Unter 3 Bewertungen Hinweis „az değerlendirme“.
//  Daten nur aus der API (/degerlendirme/kullanici/:id?rol=…), nur sichtbare ('yayinda') Bewertungen.
//  Kap Beni prüft Bewertungen nicht vorab – Hinweis „Değerlendirmeler kullanıcıların kendi görüşüdür.“
// ════════════════════════════════════════════════════════════════════════════
import { useState } from 'react'
import { degerlendirmeApi } from '../../api'
import { t, yerel } from '../../lib/dil'
import { Yildizlar, puanText } from './Puan'
import AcKapat from './AcKapat'

const KRITER: [string, string][] = [
  ['urun', 'Ürün ilandaki gibiydi'], ['iletisim', 'İletişim'], ['guvenilirlik', 'Güvenilirlik (ciddiyet)'],
  ['gonderim', 'Gönderim hızı ve paketleme'], ['zamaninda', 'Buluşmaya zamanında geldi'],
]
const tarih = (iso?: string) => (iso ? new Date(iso).toLocaleDateString(yerel(), { day: '2-digit', month: 'short', year: 'numeric' }) : '')

export default function PuanAcilir({ kullaniciId, rol = 'satici', ort, say, onSikayet }: {
  kullaniciId: string; rol?: 'satici' | 'alici'; ort?: number; say?: number; onSikayet?: (id: number) => void
}) {
  const [acik, setAcik] = useState(false)
  const [veri, setVeri] = useState<any>(null)
  const [hata, setHata] = useState(false)
  if (!say || !ort) return <span className="kb-puan-rol bos">{t('Henüz değerlendirme yok')}</span>
  const ac = () => {
    const neu = !acik
    setAcik(neu)
    if (neu && !veri) degerlendirmeApi.kullanici(kullaniciId, rol).then(setVeri).catch(() => setHata(true))
  }
  const dagilim = veri?.detay?.dagilim || {}
  const toplam = Object.values(dagilim).reduce((a: number, b: any) => a + Number(b || 0), 0) || say
  return (
    <div className="kb-puanac">
      <button type="button" className="kb-puanac-kopf" aria-expanded={acik} onClick={ac}>
        <i className="ti ti-star-filled" /><b>{puanText(ort)}</b><small>({say})</small>
        <span>{rol === 'satici' ? t('Satıcı olarak') : t('Alıcı olarak')}</span>
        {say < 3 && <span className="kb-hs-tag" style={{ marginLeft: 4 }}>{t('az değerlendirme')}</span>}
        <AcKapat acik={acik} className="ms-auto" />
      </button>
      {acik && (
        <div className="kb-puanac-ic">
          {hata ? <p className="kb-hs-not">{t('Değerlendirmeler yüklenemedi.')}</p> : !veri ? <p className="kb-hs-not">{t('Yükleniyor…')}</p> : (
            <>
              <div className="kb-puanac-dag">
                {[5, 4, 3, 2, 1].map((n) => {
                  const c = Number(dagilim[n] || 0)
                  return (
                    <div key={n} className="sat">
                      <span>{n} <i className="ti ti-star-filled" /></span>
                      <span className="bar"><i style={{ width: `${toplam ? Math.round((c / toplam) * 100) : 0}%` }} /></span>
                      <small>{c}</small>
                    </div>
                  )
                })}
              </div>
              {Object.keys(veri.detay?.kriter || {}).length > 0 && (
                <div className="kb-puanac-kr">
                  {KRITER.filter(([k]) => veri.detay.kriter[k]).map(([k, l]) => (
                    <div key={k}><span>{t(l)}</span><Yildizlar puan={veri.detay.kriter[k].ort} /><b>{puanText(veri.detay.kriter[k].ort)}</b></div>
                  ))}
                </div>
              )}
              {(veri.degerlendirmeler || []).slice(0, 10).map((d: any) => (
                <div key={d.id} className="kb-puanac-yorum">
                  <div className="ust">
                    <b><bdi dir="auto">{d.degerlendiren_ad}</bdi></b><Yildizlar puan={Number(d.puan) || 0} />
                    <small>{tarih(d.created_at)}{d.teslim_sekli ? ' · ' + (d.teslim_sekli === 'kargo' ? t('Kargo ile') : t('Elden teslim')) : ''}{d.ilan_baslik ? ' · ' + d.ilan_baslik : ''}</small>
                  </div>
                  {d.yorum && <p dir="auto">{d.yorum}</p>}
                  {d.cevap && <p className="kb-dg-cevap" dir="auto"><i className="ti ti-corner-down-right" /> {d.cevap}</p>}
                  {onSikayet && <button type="button" className="kb-lnk" style={{ fontSize: 12 }} onClick={() => onSikayet(d.id)}>{t('Şikayet et')}</button>}
                </div>
              ))}
              <p className="kb-hs-not" style={{ marginTop: 8 }}>{t('Değerlendirmeler kullanıcıların kendi görüşüdür.')} {t('Kap Beni değerlendirmeleri önceden kontrol etmez; kurallara aykırı olanlar şikayet üzerine kaldırılır.')}</p>
            </>
          )}
        </div>
      )}
    </div>
  )
}
