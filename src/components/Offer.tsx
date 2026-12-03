import Reveal from './Reveal'
import RevealImage from './RevealImage'
import { SITE } from '../data/site'
import { useCart } from '../hooks/useCart'

export default function Offer() {
  const { applyPromo, open } = useCart()

  return (
    <section className="on-dark relative overflow-hidden bg-ink-stock py-24 sm:py-32 text-white">
      <div className="relative mx-auto grid max-w-[1400px] items-center gap-12 px-5 sm:px-8 lg:grid-cols-[1.05fr_0.95fr]">
        <Reveal>
          <span className="font-editorial text-[12px] font-bold uppercase tracking-[0.2em] text-[#F5C044]">
            First Visit Invitation
          </span>
          <h2 className="mt-3 font-editorial text-[42px] sm:text-[64px] font-extrabold leading-[0.95] text-white">
            Your first drink&rsquo;s{' '}
            <span className="block font-serif-accent italic font-normal text-[#F5C044] text-[52px] sm:text-[78px]">
              on us
            </span>
          </h2>
          <p className="mt-5 max-w-md font-editorial text-[15px] leading-[1.7] text-white/75">
            {SITE.offer.body}
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-4">
            <button
              type="button"
              onClick={() => {
                applyPromo(SITE.offer.code)
                open()
              }}
              className="rounded-full bg-[#F5C044] px-8 py-4 font-editorial text-[13px] font-extrabold text-[#0E291E] transition hover:bg-[#f7cc63] active:scale-95 shadow-lg"
            >
              Apply Code {SITE.offer.code} →
            </button>
            <span className="font-editorial text-[12px] font-semibold text-white/65">
              {SITE.offer.qualifier}
            </span>
          </div>
        </Reveal>

        <Reveal delay={1}>
          <div className="grid grid-cols-2 gap-4 sm:gap-5">
            <figure>
              <div className="aspect-[4/5] overflow-hidden rounded-[26px] border border-white/10 bg-[#163829] p-6">
                <RevealImage
                  src="/assets/drinks/coffee/coffee-promo.png"
                  alt="Barista Coffee"
                  fallbackLabel="Coffee"
                  className="h-full w-full"
                  cover={false}
                />
              </div>
              <figcaption className="mt-3 font-editorial text-[12px] font-semibold text-white/70">
                Barista Coffee
              </figcaption>
            </figure>
            <figure className="sm:translate-y-7">
              <div className="aspect-[4/5] overflow-hidden rounded-[26px] border border-white/10 bg-[#163829] p-6">
                <RevealImage
                  src="/assets/drinks/thick-shake/shake-promo.png"
                  alt="Thick Shake"
                  fallbackLabel="Thick shakes"
                  className="h-full w-full"
                  cover={false}
                  delay={0.1}
                />
              </div>
              <figcaption className="mt-3 font-editorial text-[12px] font-semibold text-white/70">
                Gourmet Thick Shakes
              </figcaption>
            </figure>
          </div>
        </Reveal>
      </div>
    </section>
  )
}
