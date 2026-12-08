// GSM-Doğrulama (NetGSM OTP Stufe 2, 08.12.2026): Handynummer per echtem SMS-Code bestätigen.
// Schritt 1 Nummer (TR-Mobil, +90 5xx), Schritt 2 Code-Maske components/kb/OtpGiris (6 Felder, Countdown,
// maskierte Nummer, Tekrar Gönder), Schritt 3 fertig. Vorher fester MVP-Code 123456.
// kimlik=true: geöffnet aus dem Kimlik-Ablauf (lib/telefonDogrula.ts) – Hinweis, warum, und nach
// Erfolg geht es direkt mit der Kimlik-Prüfung weiter. Nur Bestätigung der Nummer, keine weitere Prüfung.
import { createPortal } from 'react-dom'
import { useState } from 'react'
import { Smartphone, X, Check } from 'lucide-react'
import TelefonInput from '../components/TelefonInput'
import OtpGiris from '../components/kb/OtpGiris'
import { telefonNormalize, TELEFON_HATA } from '../lib/dogrula'
import { useAuth } from '../context/AuthContext'
import { gsmApi } from '../api'
import { useGeriKapat } from '../lib/geriTusu'
import { t } from '../lib/dil'

interface Props {
  /** ok = Nummer wurde in diesem Fenster bestätigt */
  onClose: (ok?: boolean) => void
  kimlik?: boolean
}

export default function GSMModal({ onClose: onCloseProp, kimlik = false }: Props) {
  const { user, refreshUser } = useAuth()
  const [state, setState] = useState<'phone' | 'code' | 'done'>('phone')
  const fertig = state === 'done'
  // Browser-Zurück schließt das Fenster; X/Escape gehen per history.back() (K, v1.30)
  const onClose = useGeriKapat(true, () => onCloseProp(fertig), { escape: true })
  const [phone, setPhone] = useState(user?.phone && !String(user.phone).startsWith('g-') ? user.phone : '')
  const [kod, setKod] = useState<{ maske: string; sure: number; n: number } | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const sendCode = async () => {
    setError('')
    const np = telefonNormalize(phone)
    if (!np) { setError(t(TELEFON_HATA)); return }
    setLoading(true)
    try {
      const r = await gsmApi.gonder(np)
      setKod((k) => ({ maske: r?.maske || np, sure: r?.sure || 180, n: (k?.n || 0) + 1 }))
      setState('code')
    } catch (e: any) {
      setError(e?.message && e.message !== 'Unauthorized' ? e.message : t('Kod gönderilemedi. Lütfen tekrar deneyin.'))
    } finally {
      setLoading(false)
    }
  }

  const verify = async (code: string) => {
    await gsmApi.dogrula(code)
    await refreshUser().catch(() => {})
    setState('done')
  }

  const tekrar = async () => {
    const r = await gsmApi.gonder()
    setKod((k) => ({ maske: r?.maske || k?.maske || '', sure: r?.sure || 180, n: (k?.n || 0) + 1 }))
  }

  return createPortal(
    <div
      className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-[80] p-4"
      role="dialog" aria-modal="true" aria-label={t('Telefon doğrulama')}
      onClick={onClose}
    >
      <div className="bg-white rounded-3xl w-full max-w-sm shadow-2xl relative max-h-[92vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="p-5 border-b border-gray-100 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Smartphone className="h-5 w-5 text-primary" />
            <h2 className="text-lg font-bold text-gray-900">{state === 'code' ? t('İki adımlı doğrulama') : t('GSM Doğrulama')}</h2>
          </div>
          <button onClick={onClose} className="kb-x" aria-label={t('Kapat')}><X className="h-5 w-5" /></button>
        </div>

        <div className="p-6 space-y-4">
          {state === 'phone' && (
            <>
              {kimlik && (
                <div className="kb-otp-bilgi"><i className="ti ti-id-badge-2" aria-hidden="true" />
                  <span>{t('Kimlik kontrolünden önce cep telefonu numaranı SMS koduyla doğrulaman gerekiyor.')}</span></div>
              )}
              <p className="text-sm text-gray-500">
                {t('Türkiye cep telefonu numarana 6 haneli bir doğrulama kodu göndereceğiz. Kod 3 dakika geçerlidir.')}
              </p>
              <TelefonInput
                value={phone}
                onChange={setPhone}
                hataGoster={false}
                className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:ring-2 focus:ring-primary/25 focus:border-primary outline-none"
              />
              {error && <div className="kb-au-hata" role="alert">{error}</div>}
              <button onClick={sendCode} disabled={loading || !telefonNormalize(phone)} className="kb-btn kb-btn-red kb-ileri kb-au-go">
                {loading ? t('Gönderiliyor…') : t('Kodu Gönder')}
              </button>
            </>
          )}

          {state === 'code' && kod && (
            <>
              <OtpGiris maske={kod.maske} sure={kod.sure} anahtar={kod.n} onDogrula={verify} onTekrar={tekrar} />
              <button onClick={() => { setState('phone'); setError('') }} className="w-full text-xs text-gray-400 hover:text-gray-600">
                {t('Numarayı değiştir')}
              </button>
            </>
          )}

          {state === 'done' && (
            <div className="text-center py-4">
              <div className="w-16 h-16 rounded-full bg-green-100 flex items-center justify-center mx-auto mb-3">
                <Check className="h-8 w-8 text-green-600" />
              </div>
              <p className="font-bold text-gray-900">{t('GSM Doğrulaması Tamamlandı')}</p>
              <p className="text-sm text-gray-500 mt-1">{t('Telefon numaranız başarıyla doğrulandı.')}</p>
              <button onClick={onClose} className="kb-btn kb-btn-red kb-ileri kb-au-go">
                {kimlik ? t('Kimlik kontrolüne devam et') : t('Tamam')}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  )
}
