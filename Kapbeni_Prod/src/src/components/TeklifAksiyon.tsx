// ════════════════════════════════════════════════════════════════════════════
//  Fenster rund um Teklifler (Paket B, Sammelliste 4 Punkt 6, 07.12.2026)
//  - TutarSheet: Betrag eingeben – Karşı teklif (Verkäufer) oder Yeni teklif (Käufer nach Ablehnung).
//  - KabulSheet: „Kabul edildi“ antippen → nächste Schritte (Chat öffnen, Satıldı markieren,
//    Bankdaten im Chat senden, später Bewertung). Kap Beni ist nicht Partei des Verkaufs.
// ════════════════════════════════════════════════════════════════════════════
import { useEffect, useState } from 'react'
import { teklifApi } from '../api'
import { useGeriKapat } from '../lib/geriTusu'
import { formatFiyat } from './ProductCard'
import { t } from '../lib/dil'
import { eksikAlanaGit } from '../lib/ileri'

/** Sprung zu einer SPA-Adresse über App.tsx (Ereignis „kapbeni:git“). */
export const git = (link: string) => window.dispatchEvent(new CustomEvent('kapbeni:git', { detail: link }))

export function TutarSheet({ offen, titel, text, min, onGonder, onKapat }: {
  offen: boolean; titel: string; text: string; min: number; onGonder: (tutar: number) => Promise<void>; onKapat: () => void
}) {
  const kapat = useGeriKapat(offen, onKapat, { escape: true })
  const [wert, setWert] = useState('')
  const [laeuft, setLaeuft] = useState(false)
  const [hata, setHata] = useState<string | null>(null)
  useEffect(() => { if (offen) { setWert(''); setHata(null) } }, [offen])
  if (!offen) return null
  const zahl = Number(String(wert).replace(/\./g, '').replace(',', '.'))
  const gonder = async () => {
    if (!Number.isFinite(zahl) || zahl <= min) { setHata(t('Tutar {min} üzerinde olmalı.', { min: formatFiyat(min) })); return }
    setLaeuft(true); setHata(null)
    try { await onGonder(zahl); kapat() } catch (e: any) { setHata(e?.message || t('İşlem yapılamadı.')) } finally { setLaeuft(false) }
  }
  return (
    <div className="kb-ov" onClick={kapat}>
      <div className="kb-sheet" role="dialog" aria-modal="true" aria-label={titel} onClick={(e) => e.stopPropagation()}>
        <div className="grab" />
        <button type="button" className="kb-x" aria-label={t('Kapat')} onClick={kapat}><i className="ti ti-x" /></button>
        <h3>{titel}</h3>
        <p className="kb-hs-not" style={{ margin: '0 0 10px' }}>{text}</p>
        <label className="kb-lbl" htmlFor="tk-tutar">{t('Tutar (₺)')}</label>
        <input id="tk-tutar" className="kb-inp" inputMode="decimal" autoComplete="off" value={wert} onChange={(e) => setWert(e.target.value)}
          placeholder={t('{min} üzeri', { min: formatFiyat(min) })} onKeyDown={(e) => { if (e.key === 'Enter') gonder() }} />
        {hata && <p role="alert" className="kb-hs-hata" style={{ marginTop: 8 }}>{hata}</p>}
        <div className="kb-det-mbtn">
          <button type="button" className="kb-btn kb-btn-ghost" onClick={kapat}>{t('Vazgeç')}</button>
          <button type="button" className={`kb-btn kb-btn-red kb-ileri${wert ? '' : ' eksik'}`} aria-disabled={!wert || undefined} disabled={laeuft}
            onClick={() => (wert ? gonder() : eksikAlanaGit(document.getElementById('tk-tutar')))}>{laeuft ? t('Gönderiliyor…') : t('Gönder')}</button>
        </div>
      </div>
    </div>
  )
}

export function KabulSheet({ teklif, rol, onKapat, onSatildi }: {
  teklif: any | null; rol: 'alici' | 'satici'; onKapat: () => void; onSatildi?: (tk: any) => void
}) {
  const offen = teklif != null
  const kapat = useGeriKapat(offen, onKapat, { escape: true })
  const [laeuft, setLaeuft] = useState(false)
  const [hata, setHata] = useState<string | null>(null)
  useEffect(() => { if (offen) setHata(null) }, [offen])
  if (!teklif) return null
  const fiyat = Number(teklif.karsi_fiyat && teklif.status === 'kabul' && teklif.karsi_at ? teklif.karsi_fiyat : teklif.teklif_fiyat) || 0
  const sohbet = async () => {
    setLaeuft(true); setHata(null)
    try { const r = await teklifApi.konusma(teklif.id); kapat(); window.setTimeout(() => git(`/#/mesajlar/${r.konusma_id}`), 50) }
    catch (e: any) { setHata(e?.message || t('Konuşma açılamadı.')) } finally { setLaeuft(false) }
  }
  return (
    <div className="kb-ov" onClick={kapat}>
      <div className="kb-sheet" role="dialog" aria-modal="true" aria-label={t('Teklif kabul edildi')} onClick={(e) => e.stopPropagation()}>
        <div className="grab" />
        <button type="button" className="kb-x" aria-label={t('Kapat')} onClick={kapat}><i className="ti ti-x" /></button>
        <h3>{t('Teklif kabul edildi')}</h3>
        <p className="kb-det-sub"><bdi dir="auto">{teklif.baslik}</bdi> · <b>{formatFiyat(fiyat)}</b>{teklif.karsi_ad ? <> · <bdi dir="auto">{teklif.karsi_ad}</bdi></> : null}</p>
        <ol className="kb-tk-adim">
          <li><b>{t('Mesajlaşın')}</b><span>{t('Teslim şeklini (elden veya kargo) ve ödemeyi karşı tarafla kendiniz kararlaştırırsınız.')}</span></li>
          {rol === 'satici'
            ? <li><b>{t('Banka bilgilerini gönder (isteğe bağlı)')}</b><span>{t('Sohbette banka simgesiyle Hesabım’da kayıtlı IBAN bilgini kart olarak gönderebilirsin.')}</span></li>
            : <li><b>{t('Ödeme')}</b><span>{t('Satıcı isterse banka bilgilerini sohbette kart olarak gönderir. Ürünü görmeden ödeme yapmayın.')}</span></li>}
          {rol === 'satici'
            ? <li><b>{t('Satıldı olarak işaretle')}</b><span>{t('Alıcıyı seçersen ikiniz de birbirinizi değerlendirebilirsiniz.')}</span></li>
            : <li><b>{t('Ürünü aldın mı?')}</b><span>{t('Sohbette “Bu ürünü aldım” diyebilirsin; satıcı onaylayınca değerlendirme açılır.')}</span></li>}
          <li><b>{t('Değerlendirin')}</b><span>{t('Alışverişten sonra birbirinizi 1–5 yıldızla değerlendirin.')}</span></li>
        </ol>
        {hata && <p role="alert" className="kb-hs-hata" style={{ marginTop: 8 }}>{hata}</p>}
        <div className="kb-det-mbtn">
          {rol === 'satici' && onSatildi && !teklif.satildi_bu_aliciya && teklif.ilan_durum === 'aktif' && (
            <button type="button" className="kb-btn kb-btn-ghost" onClick={() => { kapat(); window.setTimeout(() => onSatildi(teklif), 50) }}>
              <i className="ti ti-circle-check" /> {t('Satıldı')}
            </button>
          )}
          <button type="button" className="kb-btn kb-btn-red kb-ileri" disabled={laeuft} onClick={sohbet}><i className="ti ti-message-circle" /> {t('Mesajlara git')}</button>
        </div>
        <p className="kb-hs-not" style={{ marginTop: 8 }}>{t('Kap Beni ödeme almaz ve satışa taraf değildir.')}</p>
      </div>
    </div>
  )
}
