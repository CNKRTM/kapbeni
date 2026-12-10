// ════════════════════════════════════════════════════════════════════════════
//  Ergebnis eines Paketkaufs (#/odeme/sonuc?siparis=KB-…), Etappe 1 Zahlung (07.12.2026).
//  iyzico leitet nach der Zahlung auf /api/odeme/iyzico-callback; der Server prüft dort bei iyzico,
//  verbucht und schickt per 303 hierher. Angezeigt wird nur, was GET /odeme/siparis/:no sagt.
//  Solange die Bestellung noch „beklemede“ ist, wird kurz nachgefragt.
// ════════════════════════════════════════════════════════════════════════════
import { createPortal } from 'react-dom'
import { useEffect, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { odemeApi } from '../api'
import { para } from '../lib/super'
import { t, yerel } from '../lib/dil'
import { urunAdi } from '../lib/urunAdi'   // Fix 8a (E4)

const tl = (n: number) => para(Number(n))   // Fix 3: zentrale Geldformatierung

export default function OdemeSonucModal({ siparisNo, onClose, onHesabim }: { siparisNo: string | null; onClose: () => void; onHesabim: () => void }) {
  const { isLoggedIn } = useAuth()
  const [s, setS] = useState<any>(null)
  const [hata, setHata] = useState<string | null>(null)

  useEffect(() => {
    if (!siparisNo || !isLoggedIn) return
    let aktiv = true; let n = 0
    const laden = () => odemeApi.siparis(siparisNo).then((d) => {
      if (!aktiv) return
      setS(d)
      if (d?.durum === 'beklemede' && n++ < 5) setTimeout(laden, 3000)
    }).catch((e) => aktiv && setHata(e?.message || t('Sipariş bulunamadı.')))
    laden()
    return () => { aktiv = false }
  }, [siparisNo, isLoggedIn])

  const ok = s?.durum === 'odendi'
  // Sitzung 21: Süper-Bestellungen (kalem_tipi 'super' | 'super_kurumsal') mit eigenen Texten
  const istSuper = s?.kalem_tipi === 'super'
  const istSuperKurumsal = s?.kalem_tipi === 'super_kurumsal'
  // Sitzung 24: Sammelkasse (mehrere İlanlar, eine Zahlung)
  const istSepet = s?.kalem_tipi === 'super_sepet'
  // Fix 12: Bestellung der Startaktion (0 TL, ohne Zahlung, ohne Rechnung)
  const kamp = !!s?.kampanya
  const fat = kamp ? t('Kampanya kapsamında ücretsiz, fatura düzenlenmez.') : t('Faturan e-posta adresine gönderilecek.')
  const superBitis = s?.super?.boost_bitis || s?.boost_bitis || null
  const ilanlarim = () => { onClose(); setTimeout(() => window.dispatchEvent(new CustomEvent('kapbeni:git', { detail: '#/panel/ilanlarim' })), 0) }
  // Uhr nur, solange wirklich nachgefragt wird; ohne Bestellnummer gilt der Abbruch (X)
  const bekliyor = (!!siparisNo && isLoggedIn && !s && !hata) || s?.durum === 'beklemede'
  const ikon = ok ? 'ti-circle-check' : bekliyor ? 'ti-clock' : 'ti-circle-x'
  const renk = ok ? 'var(--green)' : bekliyor ? 'var(--ink2)' : 'var(--red)'
  const baslik = !siparisNo ? t('Ödeme tamamlanamadı')
    : !isLoggedIn ? t('Sipariş sonucu')
    : hata ? t('Sipariş bulunamadı')
    : ok ? (kamp ? t('Ücretsiz etkinleştirildi') : t('Ödemen alındı')) : bekliyor ? t('Ödeme kontrol ediliyor…') : t('Ödeme tamamlanamadı')

  return createPortal(
    <div className="kb-ov" onClick={onClose}>
      <div className="kb-sheet" style={{ maxWidth: 480 }} role="dialog" aria-modal="true" aria-label={t('Ödeme sonucu')} onClick={(e) => e.stopPropagation()}>
        <div className="grab" />
        <button type="button" className="kb-x" aria-label={t('Kapat')} onClick={onClose}><i className="ti ti-x" /></button>
        <div className="text-center mt-2">
          <i className={`ti ${ikon}`} style={{ fontSize: 48, color: renk }} />
          <h3 className="mt-2">{baslik}</h3>
        </div>
        {!siparisNo && <p className="text-sm text-[var(--ink2)] text-center">{t('Ödeme işlemi tamamlanmadı veya iptal edildi. Hesabından ücret alınmadıysa paketi yeniden seçebilirsin.')}</p>}
        {siparisNo && !isLoggedIn && <p className="text-sm text-[var(--ink2)] text-center">{t('Sipariş')} <b>{siparisNo}</b> {t('sonucunu görmek için giriş yap.')}</p>}
        {hata && <p className="text-sm text-[var(--ink2)] text-center">{hata}</p>}
        {s && (
          <div className="mt-3 p-4 rounded-[var(--r)]" style={{ background: 'var(--bg)' }}>
            <table className="w-full text-sm"><tbody>
              <tr><td className="text-[var(--ink2)]">{t('Sipariş no')}</td><td className="text-right font-extrabold text-[var(--ink)]"><bdi dir="ltr">{s.siparis_no}</bdi></td></tr>
              <tr><td className="text-[var(--ink2)]">{t('Ürün')}</td><td className="text-right">{urunAdi(s)}</td></tr>
              {Number(s.indirim_netto) > 0 && <tr><td className="text-[var(--ink2)]">{t('Kupon indirimi ({kod})', { kod: s.kupon_kodu || '' })}</td><td className="text-right"><bdi dir="ltr">−{tl(Number(s.indirim_netto))}</bdi> <small className="text-[var(--mute)]">{t('KDV hariç')}</small></td></tr>}
              <tr><td className="text-[var(--ink2)]">{t('Tutar (KDV dahil)')}</td><td className="text-right font-extrabold text-[var(--ink)]">{tl(s.toplam)}</td></tr>
            </tbody></table>
            {s.sandbox && <p className="kb-f-hint mt-2 mb-0">{t('Test ortamı (iyzico Sandbox): gerçek ödeme alınmaz.')}</p>}
          </div>
        )}
        {ok && istSuper && <p className="text-sm text-[var(--ink2)] text-center mt-3">{superBitis
          ? t('İlanın Süper oldu. Bitiş: {tarih}.', { tarih: new Date(superBitis).toLocaleDateString(yerel(), { day: 'numeric', month: 'long' }) })
          : t('İlanın Süper oldu.')} {fat}</p>}
        {ok && istSepet && <p className="text-sm text-[var(--ink2)] text-center mt-3">{t('{n} ilanın Süper oldu.', { n: (s?.kalemler || []).length || 1 })} {fat}</p>}
        {ok && istSuperKurumsal && <p className="text-sm text-[var(--ink2)] text-center mt-3">{t('Süper hakların hesabına tanımlandı. İlanlarım bölümünden kullanabilirsin.')} {fat}</p>}
        {ok && !istSuper && !istSuperKurumsal && !istSepet && <p className="text-sm text-[var(--ink2)] text-center mt-3">{t('Paketin hesabına tanımlandı. Faturan e-posta adresine gönderilecek.')}</p>}
        {s && !ok && !bekliyor && <p className="text-sm text-[var(--ink2)] text-center mt-3">{s.sebep || t('Ödeme tamamlanamadı.')} {istSuper || istSuperKurumsal || istSepet ? t('Tekrar dene.') : t('Paket tanımlanmadı. Dilersen yeniden deneyebilirsin.')}</p>}
        <div className="flex gap-2 mt-4">
          {ok && istSuper && s?.super?.ilan_uuid
            ? <button type="button" className="kb-btn kb-btn-ghost flex-1" onClick={() => { onClose(); setTimeout(() => window.dispatchEvent(new CustomEvent('kapbeni:git', { detail: `#/ilan/${encodeURIComponent(s.super.ilan_uuid)}` })), 0) }}>{t('İlanı gör')}</button>
            : <button type="button" className="kb-btn kb-btn-ghost flex-1" onClick={onClose}>{t('Kapat')}</button>}
          {isLoggedIn && (istSuper || istSuperKurumsal || istSepet
            ? <button type="button" className="kb-btn kb-btn-red flex-1" onClick={ilanlarim}>{t('İlanlarım')}</button>
            : <button type="button" className="kb-btn kb-btn-red flex-1" onClick={onHesabim}>{t('Paketlerim')}</button>)}
        </div>
      </div>
    </div>,
    document.body
  )
}
