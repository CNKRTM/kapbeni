import { SIRKET, tamAdres } from '../../data/sirket'
export default function Hakkimizda() {
  return (
    <div className="kb-wrap kb-legal" style={{ maxWidth: 820 }}>
      <div className="kb-legal-kart">
      <h1 className="text-[clamp(22px,4vw,30px)] font-extrabold tracking-tight text-[var(--ink)] mb-4">Hakkımızda</h1>
      <p className="text-[var(--ink2)] leading-relaxed mb-4">
        <strong>Kap Beni</strong>, alıcı ve satıcıları bir araya getiren bir ilan platformudur. Amacımız; insanların ihtiyaç duymadıkları eşyaları kolayca ilana koyabilmesi ve aradıkları ürünlere hızlıca ulaşabilmesidir.
      </p>
      <p className="text-[var(--ink2)] leading-relaxed mb-4">
        Kap Beni satışa taraf değildir; ödeme, teslimat veya kargo hizmeti sunmaz. Alıcı ve satıcı mesajlaşarak kendi aralarında anlaşır. İlan veren kişiden istenen tek bilgi T.C. kimlik numarasıdır.
      </p>
      <p className="text-[var(--ink2)] leading-relaxed">
        Sorularınız ve önerileriniz için:{' '}
        <a href={`mailto:${SIRKET.destekEposta}`} className="text-[var(--color-primary)] underline">{SIRKET.destekEposta}</a>
      </p>
      <div className="mt-6 kb-hs-not">
        <p><strong>İşletmeci:</strong> {SIRKET.unvan}</p>
        {SIRKET.vkn && <p><strong>VKN:</strong> {SIRKET.vkn}{SIRKET.vergiDairesi && <> | {SIRKET.vergiDairesi}</>}</p>}
        <p><strong>Adres:</strong> {tamAdres()}</p>
        <p><strong>İletişim:</strong> {SIRKET.eposta} | {SIRKET.telefon}</p>
      </div>
      </div>
    </div>
  )
}
