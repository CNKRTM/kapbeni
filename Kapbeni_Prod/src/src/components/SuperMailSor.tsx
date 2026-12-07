// ════════════════════════════════════════════════════════════════════════════
//  App (Direkt-APK): Frage „Süper İlan'a çevirmek ister misiniz?“ statt der Kasse (Sitzung 24).
//  Der Knopf ruft POST /api/super/baglanti-iste auf: Der Server schickt an die Konto-E-Mail eine Mail
//  mit Login-Link (einmal, 30 min, nur İlanlarım + Kasse). Danach „E-postanıza bağlantı gönderdik“.
//  Kein Preis, keine Zahlung in der App. Sichtbar nur mit Build-Schalter SUPER_MAIL_APP
//  (Play-Variante: KAPBENI_PLAY=1 → ausgeblendet).
// ════════════════════════════════════════════════════════════════════════════
import { useState } from 'react'
import { t } from '../lib/dil'
import { superApi } from '../lib/super'

export default function SuperMailSor({ ilanId, kompakt = false }: { ilanId: string | number; kompakt?: boolean }) {
  const [durum, setDurum] = useState<'bos' | 'gonderiliyor' | 'gonderildi'>('bos')
  const [eposta, setEposta] = useState('')
  const [hata, setHata] = useState<string | null>(null)

  const iste = async () => {
    setHata(null); setDurum('gonderiliyor')
    try {
      const r: any = await superApi.baglantiIste(ilanId)
      setEposta(r?.eposta || ''); setDurum('gonderildi')
    } catch (e: any) { setHata(e?.message ? t(e.message) : t('İşlem yapılamadı.')); setDurum('bos') }
  }

  if (durum === 'gonderildi') return (
    <div className="kb-spr-sahip" role="status" style={kompakt ? { margin: 0, flex: '1 1 100%' } : undefined}>
      <div className="tx"><b><i className="ti ti-mail-check" /> {t('E-postanıza bağlantı gönderdik')}</b>
        {eposta ? <> {eposta}</> : null}<br /><small>{t('Bağlantı 30 dakika geçerlidir ve yalnızca bir kez kullanılabilir.')}</small></div>
    </div>
  )
  return (
    <div className="kb-spr-sahip" style={kompakt ? { margin: 0, flex: '1 1 100%' } : undefined}>
      <div className="tx"><b>{t("Süper İlan'a çevirmek ister misiniz?")}</b>
        {!kompakt && <>{t('Ana sayfada ve kategorinde öne çıkan alanda gösterilsin.')}</>}
        {hata && <><br /><span className="kb-f-err" role="alert">{hata}</span></>}
      </div>
      <button type="button" className="kb-btn kb-btn-red kb-btn-sm disabled:opacity-60" disabled={durum === 'gonderiliyor'} onClick={iste}>
        <i className="ti ti-mail" /> {durum === 'gonderiliyor' ? t('Gönderiliyor…') : t('E-postama bağlantı gönder')}
      </button>
    </div>
  )
}
