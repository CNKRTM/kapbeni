// ════════════════════════════════════════════════════════════════════════════
//  „Kimlik (T.C.)“ – UI A Stufe 4 (Panel, Profil, Ayarlar).
//  Ersetzt Satıcı Doğrulama / Selfie-KYC / Güven Puanı. Die einzige Prüfung bei
//  Kap Beni ist die T.C. kimlik no des Verkäufers (bei Kurumsal die des Yetkili).
//  Ist sie hinterlegt, zeigt die Karte nur die Maske (*********12). Sonst kann
//  sie über PUT /api/auth/tc nachgetragen werden (Stufe 3: Prüfziffer + Alter ≥ 18,
//  gespeichert werden nur Hash und Maske, nie die Nummer im Klartext).
//  GSM-Bestätigung ist optional und nirgends Pflicht.
// ════════════════════════════════════════════════════════════════════════════
import { useState } from 'react'
import { ve } from '../../api'
import { useAuth } from '../../context/AuthContext'
import { tcknGecerli, TCKN_HATA } from '../../lib/dogrula'
import { tcDurumu, tcKayitliMi, TC_METIN, TC_BEKLIYOR_ACIKLAMA } from '../../lib/tcDurum'
import KimlikMobil from './KimlikMobil'
import { t } from '../../lib/dil'

interface Props {
  /** optional: GSM-Bestätigung anbieten (nie Pflicht) */
  onGsm?: () => void
  /** kompakt = ohne Überschrift (z. B. in Ayarlar) */
  kompakt?: boolean
}

const BU_YIL = new Date().getFullYear()
const YILLAR = Array.from({ length: 90 }, (_, i) => String(BU_YIL - 18 - i))

export default function KimlikKart({ onGsm, kompakt = false }: Props) {
  const { user, refreshUser } = useAuth()
  const u = user as any
  // D1: Status vom Server (yok | bekliyor | dogrulandi | hatali); Prüfziffer allein = „doğrulama bekliyor“
  const durum = tcDurumu(u)
  const kayitli = tcKayitliMi(durum)
  const maske: string = u?.tc_maske || ''
  const kurumsal = u?.hesap_tipi === 'kurumsal'
  const gsmOnay = u?.phone_verified === true
  const [acik, setAcik] = useState(false)
  const [tc, setTc] = useState('')
  const [yil, setYil] = useState('')
  const [hata, setHata] = useState<string | null>(null)
  const [laeuft, setLaeuft] = useState(false)
  const [ok, setOk] = useState(false)

  const kaydet = async () => {
    setHata(null)
    const temiz = tc.replace(/\D/g, '')
    if (!tcknGecerli(temiz)) { setHata(t(TCKN_HATA)); return }
    if (!yil) { setHata(t('Doğum yılınızı seçin.')); return }
    setLaeuft(true)
    try {
      await ve.put('/auth/tc', { tc_no: temiz, dogum_yili: yil })
      setTc(''); setAcik(false); setOk(true)
      await refreshUser().catch(() => {})
    } catch (e: any) {
      setHata(e?.message || t('Kaydedilemedi. Lütfen tekrar deneyin.'))
    } finally { setLaeuft(false) }
  }

  return (
    <div className="kb-hs-kart" data-testid="kimlik-kart">
      {!kompakt && <h2><i className="ti ti-id" style={{ color: 'var(--red)' }} /> {t('Kimlik (T.C.)')}</h2>}
      <div className="kb-hs-row">
        <span className="ic"><i className="ti ti-id-badge-2" /></span>
        <div className="tx">
          <b>{kurumsal ? t('Yetkili T.C. kimlik no') : t('T.C. kimlik no')}</b>
          <small>{kayitli ? `${maske || '***********'} · ${durum === 'dogrulandi' ? t('doğrulandı') : t('doğrulama bekliyor')}` : t(TC_METIN[durum])}</small>
        </div>
        {kayitli
          ? (durum === 'dogrulandi'
            ? <span className="kb-hs-tag ok"><i className="ti ti-check" /> {t('Doğrulandı')}</span>
            : <span className="kb-hs-tag" title={t(TC_BEKLIYOR_ACIKLAMA)}><i className="ti ti-clock" /> {t('Doğrulama bekliyor')}</span>)
          : !acik && <button className="kb-btn kb-btn-red kb-btn-sm" onClick={() => { setAcik(true); setOk(false) }}>{t('Ekle')}</button>}
      </div>

      {ok && kayitli && <p className="kb-hs-not" style={{ marginTop: 8 }}>{t('T.C. kimlik numaranız kaydedildi. Durum: doğrulama bekliyor.')}</p>}
      {durum === 'bekliyor' && <p className="kb-hs-not" style={{ marginTop: 8 }}>{t(TC_BEKLIYOR_ACIKLAMA)} {t('İlan vermeye devam edebilirsiniz.')}</p>}

      {!kayitli && acik && (
        <div style={{ marginTop: 4 }}>
          <div className="kb-row2">
            <div className="kb-f">
              <label htmlFor="kk_tc">{t('T.C. kimlik no')}</label>
              <div className="kb-in">
                <input id="kk_tc" inputMode="numeric" autoComplete="off" maxLength={11} value={tc}
                  onChange={(e) => setTc(e.target.value.replace(/\D/g, '').slice(0, 11))} placeholder={t('11 haneli')} />
              </div>
            </div>
            <div className="kb-f">
              <label htmlFor="kk_yil">{t('Doğum yılı')}</label>
              <div className="kb-in">
                <select id="kk_yil" value={yil} onChange={(e) => setYil(e.target.value)}>
                  <option value="">{t('Seçin')}</option>
                  {YILLAR.map((y) => <option key={y} value={y}>{y}</option>)}
                </select>
              </div>
            </div>
          </div>
          {hata && <div className="kb-hs-hata" role="alert">{hata}</div>}
          <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
            <button className="kb-btn kb-btn-ghost kb-btn-sm" onClick={() => { setAcik(false); setHata(null) }} disabled={laeuft}>{t('Vazgeç')}</button>
            <button className="kb-btn kb-btn-red kb-btn-sm" onClick={kaydet} disabled={laeuft}>{laeuft ? t('Kaydediliyor…') : t('Kaydet')}</button>
          </div>
        </div>
      )}

      <p className="kb-hs-not" style={{ marginTop: 10 }}>
        {t('Kap Beni yalnızca ilan platformudur ve satışa taraf değildir. Tek kontrol, ilan veren kişinin T.C. kimlik numarasıdır{ek}. Numara açık olarak saklanmaz ve kimseye gösterilmez.', { ek: kurumsal ? ' ' + t('(kurumsal hesaplarda yetkili kişinin)') : '' })}
      </p>

      {/* Sitzung 17: Kimlik-Kontrolle mit der Android-App (Code-Kopplung, Ergebnis) */}
      <KimlikMobil />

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
