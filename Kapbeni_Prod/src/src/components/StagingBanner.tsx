// Hinweisleiste fuer den Teststand. kapbeni.com ist seit 08.11.2026 Staging
// (Entscheidung Betreiber); Prod wird spaeter getrennt gebaut. Das Banner
// verschwindet nur in einem Bau mit KAPBENI_ORTAM=prod.
// Testhost test.kapbeni.com (09.12.2026): dort steht das Banner IMMER (auch in einem
// Prod-Bau) plus eine zweite Zeile, dass hier automatische Tests laufen und die
// Sicherheitsabfrage (Turnstile) im Testmodus ist. Die Entscheidung ueber Turnstile
// trifft der Server allein am Host (api/src/lib/host.js), nicht dieses Banner.
import { IST_APP } from '../lib/app'
import { t } from '../lib/dil'

const TEST_HOST = 'test.kapbeni.com'

// In der Android-App kein Website-Hinweis (App-Vertrag 2)
export default function StagingBanner() {
  if (IST_APP) return null
  const testHost = typeof window !== 'undefined' && window.location.hostname.toLowerCase() === TEST_HOST
  if (__KAPBENI_ORTAM__ === 'prod' && !testHost) return null
  return (
    <div className="w-full bg-amber-50 border-b border-amber-200 text-amber-800 text-center text-xs font-semibold py-1.5 px-3" data-testhost={testHost ? '1' : undefined}>
      {t('TEST SUNUCUSU (STAGING) · Burası canlı sistem değildir, ilanlar ve kullanıcılar test amaçlıdır.')}
      {testHost && (
        <span className="block font-normal">
          {t('Otomatik test ortamı (test.kapbeni.com) · Güvenlik doğrulaması test modundadır.')}
        </span>
      )}
    </div>
  )
}
