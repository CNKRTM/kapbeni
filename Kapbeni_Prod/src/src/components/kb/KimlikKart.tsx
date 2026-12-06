// ════════════════════════════════════════════════════════════════════════════
//  „Kimlik“ – Karte unter Hesabım › Kimlik (Panel, Profil, Ayarlar).
//  Die einzige Prüfung bei Kap Beni ist die Kimlik des Verkäufers (bei Kurumsal die des Yetkili).
//  Paket A (Sammelliste 4, P3/P14 – 06.12.2026):
//   - Die T.C. wird nirgends angezeigt (auch nicht maskiert) und nicht mehr von Hand eingegeben.
//     Sie kommt nur aus dem Chip der Kimlik in der Kap-Beni-App (KimlikMobil: App-Knopf bzw.
//     6-stelliger Code im Web). Status: „Kimliğin doğrulandı“ oder „Kimlik doğrulama bekliyor“.
//   - Schalter „Adım ve soyadım tam görünsün“ (users.ad_goster, Standard aus = „B*** Ö***“).
//  GSM-Bestätigung ist optional und nirgends Pflicht.
// ════════════════════════════════════════════════════════════════════════════
import { useState } from 'react'
import { ve } from '../../api'
import { useAuth } from '../../context/AuthContext'
import { tcDurumu } from '../../lib/tcDurum'
import { IST_APP, APP_INDIR_URL } from '../../lib/app'
import KimlikMobil from './KimlikMobil'
import { t } from '../../lib/dil'

interface Props {
  /** optional: GSM-Bestätigung anbieten (nie Pflicht) */
  onGsm?: () => void
  /** kompakt = ohne Überschrift (z. B. in Ayarlar) */
  kompakt?: boolean
}

/** „Burak Özarıkan“ → „B*** Ö***“ (Vorschau, gleiche Regel wie der Server) */
const maske = (s: string) => s.trim().split(/\s+/).filter(Boolean)
  .map((w) => (w[0] === 'i' ? 'İ' : w[0] === 'ı' ? 'I' : w[0].toLocaleUpperCase('tr-TR')) + '***').join(' ')

export default function KimlikKart({ onGsm, kompakt = false }: Props) {
  const { user, refreshUser } = useAuth()
  const u = user as any
  const dogrulandi = tcDurumu(u) === 'dogrulandi'
  const kurumsal = u?.hesap_tipi === 'kurumsal'
  const gsmOnay = u?.phone_verified === true
  const [adGoster, setAdGoster] = useState<boolean>(u?.ad_goster === true)
  const [kaydediliyor, setKaydediliyor] = useState(false)
  const [hata, setHata] = useState<string | null>(null)

  const tamAd = [u?.ad, u?.soyad].filter(Boolean).join(' ')
  const onizleme = kurumsal && u?.firma_adi ? u.firma_adi
    : u?.takma_ad_aktif && u?.takma_ad ? u.takma_ad
    : adGoster ? tamAd : [maske(u?.ad || ''), maske(u?.soyad || '')].filter(Boolean).join(' ')

  const adGosterKaydet = async (v: boolean) => {
    setHata(null); setAdGoster(v); setKaydediliyor(true)
    try {
      await ve.patch('/ayarlar', { ad_goster: v })
      await refreshUser().catch(() => {})
    } catch (e: any) {
      setAdGoster(!v)
      setHata(e?.message || t('Kaydedilemedi. Lütfen tekrar deneyin.'))
    } finally { setKaydediliyor(false) }
  }

  return (
    <div className="kb-hs-kart" data-testid="kimlik-kart">
      {!kompakt && <h2><i className="ti ti-id" style={{ color: 'var(--red)' }} /> {t('Kimlik')}</h2>}
      <div className="kb-hs-row">
        <span className="ic"><i className="ti ti-id-badge-2" /></span>
        <div className="tx">
          <b>{kurumsal ? t('Yetkili kişinin kimliği') : t('Kimlik doğrulama')}</b>
          <small>{dogrulandi ? t('Kimliğin doğrulandı ✓') : t('Kimlik doğrulama bekliyor')}</small>
        </div>
        {dogrulandi
          ? <span className="kb-hs-tag ok"><i className="ti ti-check" /> {t('Doğrulandı')}</span>
          : <span className="kb-hs-tag"><i className="ti ti-clock" /> {t('Bekliyor')}</span>}
      </div>

      <p className="kb-hs-not" style={{ marginTop: 10 }}>
        {t('Kap Beni yalnızca ilan platformudur ve satışa taraf değildir. Tek kontrol, ilan verenin kimliğidir{ek}. Kimliğin, kartının çipinden okunur ve yüzünle eşleştirilir; numaran kimseye gösterilmez.', { ek: kurumsal ? ' ' + t('(kurumsal hesaplarda yetkili kişinin)') : '' })}
      </p>
      {!dogrulandi && (
        <p className="kb-hs-not" style={{ marginTop: 6 }}>
          {t('Satın almak ve mesaj yazmak için kimlik gerekmez. İlanların, kimliğin doğrulanınca yayına girer.')}
        </p>
      )}
      {!dogrulandi && !IST_APP && (
        <p className="kb-hs-not" style={{ marginTop: 6 }}>
          <i className="ti ti-device-mobile" /> {t('Kimlik doğrulama Kap Beni uygulamasında yapılır.')}{' '}
          <a href={APP_INDIR_URL} target="_blank" rel="noopener" style={{ color: 'var(--red)', fontWeight: 700 }}>{t('Uygulamayı indir')}</a>
        </p>
      )}

      {/* Kimlik-Kontrolle mit der Android-App (App-Knopf bzw. Code-Kopplung im Web) */}
      <KimlikMobil />

      {/* P3: Namensanzeige für andere Nutzer */}
      <div className="kb-hs-row" style={{ marginTop: 10 }}>
        <span className="ic"><i className="ti ti-user-circle" /></span>
        <div className="tx">
          <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', cursor: 'pointer' }}>
            <input type="checkbox" checked={adGoster} disabled={kaydediliyor} data-testid="ad-goster"
              onChange={(e) => adGosterKaydet(e.target.checked)} style={{ marginTop: 3 }} />
            <b>{t('Adım ve soyadım diğer kullanıcılara tam görünsün')}</b>
          </label>
          <small>
            {t('Kapalıyken adın kısaltılarak gösterilir (ör. B*** Ö***). Takma ad açıksa takma adın, kurumsal hesaplarda firma adı görünür.')}
            {onizleme ? <> {t('Diğerleri seni şöyle görür: {ad}', { ad: onizleme })}</> : null}
          </small>
        </div>
      </div>
      {hata && <div className="kb-hs-hata" role="alert">{hata}</div>}

      {onGsm && (
        <div className="kb-hs-row" style={{ marginTop: 6 }}>
          <span className="ic"><i className="ti ti-device-mobile" /></span>
          <div className="tx">
            <b>{t('Telefon onayı')} <span style={{ color: 'var(--mute)', fontWeight: 600, fontSize: 12 }}>{t('(isteğe bağlı)')}</span></b>
            <small>{gsmOnay ? t('Telefon numaranız onaylı') : t('SMS ile onaylayabilirsiniz, zorunlu değildir')}</small>
          </div>
          {gsmOnay
            ? <span className="kb-hs-tag ok"><i className="ti ti-check" /> {t('Onaylı')}</span>
            : <button className="kb-btn kb-btn-ghost kb-btn-sm" onClick={onGsm}>{t('Onayla')}</button>}
        </div>
      )}
    </div>
  )
}
