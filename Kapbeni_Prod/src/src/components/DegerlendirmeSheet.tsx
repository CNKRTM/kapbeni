// ════════════════════════════════════════════════════════════════════════════
//  Fenster für Bewertungen (Stufe G1, 09, 02.12.2026): schreiben, beantworten, melden.
//  Optik wie Teklif/Şikayet in Details (kb-ov + kb-sheet), eigener History-Eintrag.
//  Kap Beni ist nur Plattform: der Text erinnert daran, sachlich und ohne persönliche Daten zu schreiben.
// ════════════════════════════════════════════════════════════════════════════
import { useState, useEffect } from 'react'
import { degerlendirmeApi } from '../api'
import { useGeriKapat } from '../lib/geriTusu'
import { t } from '../lib/dil'

export type DgModus =
  | { art: 'yaz'; ilan_uuid: string; baslik: string; karsi_id: string; karsi_ad: string; karsi_rol: 'satici' | 'alici' }
  | { art: 'cevap'; id: number; yorum: string; ad: string }
  | { art: 'sikayet'; id: number }

const NEDENLER: [string, string][] = [
  ['hakaret', 'Hakaret veya küfür içeriyor'], ['yanlis_bilgi', 'Gerçeğe aykırı bilgi'], ['alakasiz', 'İlanla / alışverişle ilgisiz'],
  ['kisisel_veri', 'Kişisel veri içeriyor (telefon, adres…)'], ['sahte', 'Sahte değerlendirme şüphesi'], ['diger', 'Diğer'],
]
const PUAN_ETIKET = ['', 'Çok kötü', 'Kötü', 'Orta', 'İyi', 'Çok iyi']

export default function DegerlendirmeSheet({ modus, onKapat, onTamam }: { modus: DgModus | null; onKapat: () => void; onTamam: () => void }) {
  const offen = modus != null
  const kapat = useGeriKapat(offen, onKapat, { escape: true })
  const [puan, setPuan] = useState(0)
  const [metin, setMetin] = useState('')
  const [neden, setNeden] = useState('')
  const [laeuft, setLaeuft] = useState(false)
  const [hata, setHata] = useState<string | null>(null)
  const [ok, setOk] = useState(false)
  useEffect(() => { if (offen) { setPuan(0); setMetin(''); setNeden(''); setHata(null); setOk(false) } }, [offen])
  if (!modus) return null

  const gonder = async () => {
    setHata(null); setLaeuft(true)
    try {
      if (modus.art === 'yaz') await degerlendirmeApi.yaz({ ilan_uuid: modus.ilan_uuid, degerlendirilen_id: modus.karsi_id, puan, yorum: metin.trim() || undefined })
      else if (modus.art === 'cevap') await degerlendirmeApi.cevap(modus.id, metin.trim())
      else await degerlendirmeApi.sikayet(modus.id, neden, metin.trim() || undefined)
      setOk(true); onTamam()
    } catch (e: any) { setHata(e?.message || t('Kaydedilemedi. Lütfen tekrar deneyin.')) } finally { setLaeuft(false) }
  }
  const bereit = modus.art === 'yaz' ? puan > 0 : modus.art === 'cevap' ? !!metin.trim() : !!neden
  const titel = modus.art === 'yaz' ? (modus.karsi_rol === 'satici' ? t('Satıcıyı değerlendir') : t('Alıcıyı değerlendir'))
    : modus.art === 'cevap' ? t('Değerlendirmeye yanıt ver') : t('Değerlendirmeyi şikayet et')

  return (
    <div className="kb-ov" onClick={kapat}>
      <div className="kb-sheet" role="dialog" aria-modal="true" aria-label={titel} onClick={(e) => e.stopPropagation()}>
        <div className="grab" />
        <button type="button" className="kb-x" aria-label={t('Kapat')} onClick={kapat}><i className="ti ti-x" /></button>
        {ok ? (
          <div className="kb-det-ok">
            <span><i className="ti ti-check" /></span>
            <h3>{modus.art === 'yaz' ? t('Değerlendirmen yayında') : modus.art === 'cevap' ? t('Yanıtın yayında') : t('Şikayetin alındı')}</h3>
            <p>{modus.art === 'sikayet' ? t('Ekibimiz değerlendirmeye bakacak.') : t('Teşekkürler.')}</p>
            <button type="button" className="kb-btn kb-btn-red" onClick={kapat}>{t('Kapat')}</button>
          </div>
        ) : (
          <>
            <h3>{titel}</h3>
            {modus.art === 'yaz' && (
              <>
                <p className="kb-det-sub">{modus.karsi_ad} · {modus.baslik}</p>
                <div className="kb-dg-sterne" role="radiogroup" aria-label={t('Puan')}>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button key={n} type="button" role="radio" aria-checked={puan === n} aria-label={t('{n} yıldız', { n })}
                      className={n <= puan ? 'on' : ''} onClick={() => setPuan(n)}><i className="ti ti-star-filled" /></button>
                  ))}
                  <span>{PUAN_ETIKET[puan] ? t(PUAN_ETIKET[puan]) : t('Puan seç')}</span>
                </div>
              </>
            )}
            {modus.art === 'cevap' && <p className="kb-det-sub">„{modus.yorum || '—'}“ · {modus.ad}</p>}
            {modus.art === 'sikayet' && (
              <div className="kb-det-radio">
                {NEDENLER.map(([v, l]) => (
                  <label key={v} className={neden === v ? 'on' : ''}>
                    <input type="radio" name="dg-neden" value={v} checked={neden === v} onChange={() => setNeden(v)} /><span>{t(l)}</span>
                  </label>
                ))}
              </div>
            )}
            <textarea className="kb-inp kb-ta" rows={3} maxLength={500} value={metin} onChange={(e) => setMetin(e.target.value)}
              placeholder={modus.art === 'yaz' ? t('Kısa yorum (isteğe bağlı) – iletişim, ürünün anlatılana uygunluğu, teslim…') : modus.art === 'cevap' ? t('Yanıtın (bir kez yazılabilir)…') : t('Ek açıklama (isteğe bağlı)…')} />
            <p className="kb-hs-not" style={{ margin: '6px 0 0' }}>
              {modus.art === 'sikayet' ? t('Şikayetler ekibimiz tarafından incelenir.') : t('Herkese açık görünür. Telefon, adres, IBAN gibi kişisel bilgiler yazmayın. Kap Beni yalnızca ilan platformudur, alışverişe taraf değildir.')}
            </p>
            {hata && <p role="alert" className="kb-hs-hata" style={{ marginTop: 8 }}>{hata}</p>}
            <div className="kb-det-mbtn">
              <button type="button" className="kb-btn kb-btn-ghost" onClick={kapat}>{t('Vazgeç')}</button>
              <button type="button" className="kb-btn kb-btn-red" disabled={!bereit || laeuft} onClick={gonder}>{laeuft ? t('Gönderiliyor…') : t('Gönder')}</button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
