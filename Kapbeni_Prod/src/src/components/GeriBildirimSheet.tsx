// ════════════════════════════════════════════════════════════════════════════
//  „Geri bildirim ver“ als eigenes Fenster (Paket B, Sammelliste 4 Punkt 13, 07.12.2026).
//  Aus einem İlan oder Chat heraus: Konu fest mit dem Artikel (Titel + İlan-Nr.), İlan wird angehängt.
//  Ohne Vorgabe (Hesabım): Konu frei, mit Vorschlägen (letzte Artikel/Unterhaltungen) als Auswahlliste.
//  Rückmeldung geht an das Kap-Beni-Team, nicht an den Verkäufer.
// ════════════════════════════════════════════════════════════════════════════
import { useEffect, useState } from 'react'
import { geriBildirimApi } from '../api'
import { useGeriKapat } from '../lib/geriTusu'
import { useAuth } from '../context/AuthContext'
import { t } from '../lib/dil'
import { eksikAlanaGit } from '../lib/ileri'

export interface GbVorgabe { konu?: string; ilan_uuid?: string; konusma_id?: number | string; kategori?: string }

/** Konu-Text für ein İlan: „Titel (İlan no 123456)“ – max. 100 Zeichen wie in der DB. */
export const ilanKonu = (baslik?: string, no?: string | number | null) =>
  `${String(baslik || '').slice(0, 70)}${no ? ` (${t('İlan no')} ${no})` : ''}`.slice(0, 100)

export default function GeriBildirimSheet({ vorgabe, onKapat }: { vorgabe: GbVorgabe | null; onKapat: () => void }) {
  const offen = vorgabe != null
  const kapat = useGeriKapat(offen, onKapat, { escape: true })
  const { user } = useAuth()
  const [kategori, setKategori] = useState('oneri')
  const [konu, setKonu] = useState('')
  const [secim, setSecim] = useState('')
  const [metin, setMetin] = useState('')
  const [durum, setDurum] = useState<'' | 'gonderiliyor' | 'ok' | 'hata'>('')
  const [oneriler, setOneriler] = useState<{ ilan_uuid: string; konusma_id: number; konu: string }[]>([])
  const fest = !!vorgabe?.ilan_uuid
  useEffect(() => {
    if (!offen) return
    setKategori(vorgabe?.kategori || (fest ? 'ilan' : 'oneri')); setKonu(vorgabe?.konu || ''); setMetin(''); setDurum(''); setSecim('')
    if (!fest && user) geriBildirimApi.oneriler().then((d) => setOneriler(d?.oneriler || [])).catch(() => setOneriler([]))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offen])
  if (!offen) return null
  const gewaehlt = oneriler.find((o) => o.ilan_uuid === secim)
  const gonder = async () => {
    if (!metin.trim()) return
    setDurum('gonderiliyor')
    try {
      await geriBildirimApi.gonder({ kategori, konu: konu.trim() || undefined, metin: metin.trim(), email: (user as any)?.email,
        ilan_uuid: vorgabe?.ilan_uuid || gewaehlt?.ilan_uuid, konusma_id: vorgabe?.konusma_id || gewaehlt?.konusma_id })
      setDurum('ok')
    } catch { setDurum('hata') }
  }
  return (
    <div className="kb-ov" onClick={kapat}>
      <div className="kb-sheet" role="dialog" aria-modal="true" aria-label={t('Geri bildirim ver')} onClick={(e) => e.stopPropagation()}>
        <div className="grab" />
        <button type="button" className="kb-x" aria-label={t('Kapat')} onClick={kapat}><i className="ti ti-x" /></button>
        {durum === 'ok' ? (
          <div className="kb-det-ok">
            <span><i className="ti ti-check" /></span>
            <h3>{t('Geri bildiriminiz iletildi. Teşekkürler!')}</h3>
            <button type="button" className="kb-btn kb-btn-red" onClick={kapat}>{t('Kapat')}</button>
          </div>
        ) : (
          <>
            <h3>{t('Geri bildirim ver')}</h3>
            <p className="kb-hs-not" style={{ margin: '0 0 10px' }}>{t('Geri bildirimin Kap Beni ekibine gider, satıcıya veya alıcıya gönderilmez.')}</p>
            <label className="kb-lbl" htmlFor="gbs-k">{t('Kategori')}</label>
            <select id="gbs-k" className="kb-inp" value={kategori} onChange={(e) => setKategori(e.target.value)}>
              {fest && <option value="ilan">{t('Bu ilan hakkında')}</option>}
              <option value="oneri">{t('Öneri')}</option><option value="hata">{t('Hata bildirimi')}</option>
              <option value="tesekkur">{t('Teşekkür')}</option><option value="sikayet">{t('Şikayet')}</option>
            </select>
            <label className="kb-lbl" htmlFor="gbs-konu" style={{ marginTop: 10 }}>{t('Konu')}</label>
            {fest ? (
              <div className="kb-gb-fest" id="gbs-konu"><i className="ti ti-paperclip" aria-hidden="true" /> {konu}</div>
            ) : (
              <>
                {oneriler.length > 0 && (
                  <select className="kb-inp" aria-label={t('İlan seç (isteğe bağlı)')} value={secim}
                    onChange={(e) => { setSecim(e.target.value); const o = oneriler.find((x) => x.ilan_uuid === e.target.value); if (o) setKonu(o.konu) }}
                    style={{ marginBottom: 6 }}>
                    <option value="">{t('İlan seç (isteğe bağlı)')}</option>
                    {oneriler.map((o) => <option key={o.ilan_uuid} value={o.ilan_uuid}>{o.konu}</option>)}
                  </select>
                )}
                <input id="gbs-konu" className="kb-inp" maxLength={100} value={konu} onChange={(e) => setKonu(e.target.value)} placeholder={t('Kısa başlık')} />
              </>
            )}
            <label className="kb-lbl" htmlFor="gbs-m" style={{ marginTop: 10 }}>{t('Mesajınız')}</label>
            <textarea id="gbs-m" className="kb-inp kb-ta" rows={4} maxLength={2000} value={metin} onChange={(e) => setMetin(e.target.value)} />
            {durum === 'hata' && <p role="alert" className="kb-hs-hata" style={{ marginTop: 8 }}>{t('Geri bildirim gönderilemedi. Lütfen tekrar deneyin.')}</p>}
            <div className="kb-det-mbtn">
              <button type="button" className="kb-btn kb-btn-ghost" onClick={kapat}>{t('Vazgeç')}</button>
              <button type="button" className={`kb-btn kb-btn-red kb-ileri${metin.trim() ? '' : ' eksik'}`} aria-disabled={!metin.trim() || undefined} disabled={durum === 'gonderiliyor'}
                onClick={() => (metin.trim() ? gonder() : eksikAlanaGit(document.getElementById('gbs-m')))}>{durum === 'gonderiliyor' ? t('Gönderiliyor…') : t('Gönder')}</button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
