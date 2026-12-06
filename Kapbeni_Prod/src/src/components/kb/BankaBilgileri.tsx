// ════════════════════════════════════════════════════════════════════════════
//  Hesabım › Banka bilgilerim (Paket B, Sammelliste 4 Punkt 5, 07.12.2026)
//  IBAN (TR-Prüfziffer schon im Browser), Hesap sahibi fest aus der Kimlik (Kurumsal: Firmenname),
//  Açıklama-Vorlage mit {ilan}. Nur mit geprüfter Kimlik. Roter Hinweis: Kap Beni zieht nichts ein.
//  Im Chat schickt der Verkäufer daraus nach abgeschlossenem Deal die Karte „Banka bilgileri“.
// ════════════════════════════════════════════════════════════════════════════
import { useEffect, useState } from 'react'
import { bankaApi, type BankaBilgi } from '../../api'
import OnayModal from '../OnayModal'
import { t } from '../../lib/dil'

const temiz = (s: string) => s.replace(/[\s-]+/g, '').toUpperCase()
/** Gleiche Prüfung wie api/src/lib/banka.js (mod 97). */
export function ibanGecerli(s: string): boolean {
  const i = temiz(s)
  if (!/^TR\d{24}$/.test(i)) return false
  const umg = (i.slice(4) + i.slice(0, 4)).replace(/[A-Z]/g, (ch) => String(ch.charCodeAt(0) - 55))
  let rest = 0
  for (const z of umg) rest = (rest * 10 + Number(z)) % 97
  return rest === 1
}
const gruppe = (s: string) => temiz(s).replace(/(.{4})/g, '$1 ').trim()

export const BANKA_HINWEIS = 'Bu bilgiler yalnızca alıcının sana kendi bankasından ödeme yapması içindir. Kap Beni bu hesaptan para çekmez, ödeme almaz ve satışa taraf değildir.'

export default function BankaBilgileri({ onKimlik }: { onKimlik?: () => void }) {
  const [d, setD] = useState<BankaBilgi | null>(null)
  const [hata, setHata] = useState<string | null>(null)
  const [iban, setIban] = useState('')
  const [aciklama, setAciklama] = useState('')
  const [laeuft, setLaeuft] = useState(false)
  const [ok, setOk] = useState(false)
  const [silOnay, setSilOnay] = useState(false)
  const laden = () => bankaApi.oku().then((x) => { setD(x); setIban(x.iban || ''); setAciklama(x.aciklama || 'Kap Beni – {ilan}') }).catch(() => setHata(t('Banka bilgileri yüklenemedi.')))
  useEffect(() => { laden() }, [])
  if (!d) return <div className="kb-bos">{hata || t('Yükleniyor…')}</div>
  const gueltig = ibanGecerli(iban)
  const kaydet = async () => {
    if (!gueltig) { setHata(t('Geçerli bir TR IBAN girin (TR ile başlayan 26 karakter).')); return }
    setLaeuft(true); setHata(null); setOk(false)
    try { await bankaApi.kaydet(temiz(iban), aciklama.trim()); setOk(true); laden() }
    catch (e: any) { setHata(e?.message || t('Banka bilgileri kaydedilemedi.')) } finally { setLaeuft(false) }
  }
  return (
    <div className="kb-hs-kart kb-banka">
      <p className="kb-banka-uyari" role="note"><i className="ti ti-alert-triangle" aria-hidden="true" /> {t(BANKA_HINWEIS)}</p>
      {!d.uygun ? (
        <div className="kb-hs-row">
          <span className="ic"><i className="ti ti-id" /></span>
          <div className="tx"><b>{t('Önce kimliğini doğrula')}</b><small>{t('Banka bilgileri yalnızca kimliği doğrulanmış satıcılar için kullanılabilir. Hesap sahibi adı kimliğinden alınır.')}</small></div>
          {onKimlik && <button className="kb-btn kb-btn-red kb-btn-sm" onClick={onKimlik}>{t('Kimlik')}</button>}
        </div>
      ) : (
        <>
          <div className="kb-f">
            <label htmlFor="bk-sahip">{d.kurumsal ? t('Hesap sahibi (ticari unvan)') : t('Hesap sahibi (kimliğindeki ad soyad)')}</label>
            <input id="bk-sahip" className="kb-inp" value={d.hesap_sahibi} readOnly aria-readonly="true" />
            <small className="kb-hs-not">{d.kurumsal ? t('Kurumsal hesaplarda şirket adına açılmış IBAN kullanın.') : t('Ad soyad değiştirilemez; alıcının bankası gönderim öncesi bu adı gösterir.')}</small>
          </div>
          <div className="kb-f">
            <label htmlFor="bk-iban">IBAN</label>
            <input id="bk-iban" className="kb-inp" inputMode="text" autoComplete="off" maxLength={34} value={iban}
              onChange={(e) => { setIban(gruppe(e.target.value)); setOk(false) }} placeholder="TR00 0000 0000 0000 0000 0000 00"
              aria-invalid={!!iban && !gueltig} />
            {iban && !gueltig && <small className="kb-hs-hata" style={{ display: 'block' }}>{t('IBAN geçersiz (kontrol hanesi tutmuyor veya eksik).')}</small>}
          </div>
          <div className="kb-f">
            <label htmlFor="bk-acik">{t('Açıklama (ödeme açıklaması)')}</label>
            <input id="bk-acik" className="kb-inp" maxLength={140} value={aciklama} onChange={(e) => setAciklama(e.target.value)} />
            <small className="kb-hs-not">{t('{ilan} sohbette ilan başlığıyla değiştirilir.')}</small>
          </div>
          {hata && <p role="alert" className="kb-hs-hata">{hata}</p>}
          {ok && <p className="kb-hs-not" role="status" style={{ color: 'var(--green)' }}><i className="ti ti-check" /> {t('Kaydedildi.')}</p>}
          <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
            <button className="kb-btn kb-btn-red kb-btn-sm" disabled={laeuft || !gueltig} onClick={kaydet}>{laeuft ? t('Kaydediliyor…') : t('Kaydet')}</button>
            {d.kayitli && <button className="kb-btn kb-btn-ghost kb-btn-sm" onClick={() => setSilOnay(true)}><i className="ti ti-trash" /> {t('Sil')}</button>}
          </div>
          <p className="kb-hs-not" style={{ marginTop: 10 }}>{t('Anlaşma sağlandığında (kabul edilen teklif veya satıldı) sohbette banka simgesiyle bu bilgileri alıcıya kart olarak gönderebilirsin. IBAN şifrelenerek saklanır; istediğin zaman silebilirsin.')}</p>
        </>
      )}
      <OnayModal offen={silOnay} titel={t('Banka bilgilerini sil')} icon="trash" gefaehrlich bestaetigen={t('Sil')}
        text={t('Kayıtlı IBAN silinir. Daha önce sohbette gönderilen kartlar yazışmada kalır.')}
        onAbbrechen={() => setSilOnay(false)}
        onBestaetigen={async () => { try { await bankaApi.sil(); setSilOnay(false); setIban(''); laden() } catch (e: any) { setHata(e?.message || t('Silinemedi.')); setSilOnay(false) } }} />
    </div>
  )
}
