import { SIRKET, tamAdres } from '../../data/sirket'
import { t } from '../../lib/dil'
export default function Hakkimizda() {
  return (
    <div className="kb-wrap kb-legal" style={{ maxWidth: 820 }}>
      <div className="kb-legal-kart">
      <h1 className="text-[clamp(22px,4vw,30px)] font-extrabold tracking-tight text-[var(--ink)] mb-4">{t('Hakkımızda')}</h1>
      <p className="text-[var(--ink2)] leading-relaxed mb-4">
        <strong>Kap Beni</strong>{t(', alıcı ve satıcıları bir araya getiren bir ilan platformudur. Amacımız; insanların ihtiyaç duymadıkları eşyaları kolayca ilana koyabilmesi ve aradıkları ürünlere hızlıca ulaşabilmesidir.')}
      </p>
      <p className="text-[var(--ink2)] leading-relaxed mb-4">
        {t('Kap Beni satışa taraf değildir; ödeme, teslimat veya kargo hizmeti sunmaz. Alıcı ve satıcı mesajlaşarak kendi aralarında anlaşır. Kap Beni’deki tek kontrol, ilan verenin kimlik doğrulamasıdır (T.C. kimlik kartı, yabancı kimlik kartı veya pasaport).')}
      </p>
      <p className="text-[var(--ink2)] leading-relaxed">
        {t('Sorularınız ve önerileriniz için:')}{' '}
        <a href={`mailto:${SIRKET.destekEposta}`} className="text-[var(--color-primary)] underline">{SIRKET.destekEposta}</a>
      </p>
      <div className="mt-6 kb-hs-not">
        <p><strong>{t('İşletmeci:')}</strong> {SIRKET.unvan}</p>
        {SIRKET.vkn && <p><strong>VKN:</strong> <bdi dir="ltr">{SIRKET.vkn}</bdi>{SIRKET.vergiDairesi && <> | {t('Vergi dairesi')}: {SIRKET.vergiDairesi}</>}</p>}
        {/* Fix 21: MERSİS und Ticaret sicil no */}
        {SIRKET.mersis && <p><strong>MERSİS:</strong> <bdi dir="ltr">{SIRKET.mersis}</bdi></p>}
        {SIRKET.ticaretSicilNo && <p><strong>{t('Ticaret sicil no')}:</strong> <bdi dir="ltr">{SIRKET.ticaretSicilNo}</bdi></p>}
        <p><strong>{t('Adres:')}</strong> {tamAdres()}</p>
        <p><strong>{t('İletişim:')}</strong> <bdi dir="ltr">{SIRKET.eposta}</bdi> | <bdi dir="ltr">{SIRKET.telefon}</bdi></p>
      </div>
      </div>
    </div>
  )
}
