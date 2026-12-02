import Reveal from './Reveal'
import RevealImage from './RevealImage'
import { SITE } from '../data/site'
import { useCart } from '../hooks/useCart'

export default function Offer() {
  const { applyPromo, open } = useCart()

  return (
    <section className="on-dark relative overflow-hidden border-t border-white/[0.08] bg-ink-stock py-24 sm:py-32 text-white">
      <div className="relative mx-auto grid max-w-[1400px] items-center gap-12 px-5 sm:px-8 lg:grid-cols-[1.05fr_0.95fr]">
        <Reveal>
          <span className="font-body text-[10px] font-semibold uppercase tracking-[0.26em] text-[#F4B43A]">
            First Visit Invitation
          </span>
          <h2 className="mt-4 display display-tight text-[42px] sm:text-[66px] text-white">
            Your first drink&rsquo;s <span className="block italic text-[#F4B43A]">on us</span>
          </h2>
          <p className="mt-5 max-w-md font-body text-[15px] leading-[1.7] text-white/65">
            {SITE.offer.body}
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-3.5">
            <button
              type="button"
              onClick={() => {
                applyPromo(SITE.offer.code)
                open()
              }}
              className="rounded-full bg-[#F4B43A] px-8 py-4 font-body text-[11px] font-bold uppercase tracking-[0.18em] text-[#101B2D] transition hover:bg-[#F4B43A] active:scale-95"
            >
              Apply Code {SITE.offer.code} →
            </button>
            <span className="font-body text-[10px] uppercase tracking-[0.2em] text-white/60">
              {SITE.offer.qualifier}
            </span>
          </div>
        </Reveal>

        <Reveal delay={1}>
          <div className="grid grid-cols-2 gap-4 sm:gap-5">
            <figure>
              <div className="aspect-[4/5] overflow-hidden rounded-[24px] border border-white/10 bg-[#17253B] p-6">
                <RevealImage
                  src="/assets/drinks/coffee/coffee-promo.png"
                  alt="Barista Coffee"
                  fallbackLabel="Coffee"
                  className="h-full w-full"
                  cover={false}
                />
              </div>
              <figcaption className="mt-3 font-body text-[10px] font-semibold uppercase tracking-[0.22em] text-white/60">
                Barista Coffee
              </figcaption>
            </figure>
            <figure className="sm:translate-y-7">
              <div className="aspect-[4/5] overflow-hidden rounded-[24px] border border-white/10 bg-[#17253B] p-6">
                <RevealImage
                  src="/assets/drinks/thick-shake/shake-promo.png"
                  alt="Thick Shake"
                  fallbackLabel="Thick shakes"
                  className="h-full w-full"
                  cover={false}
                  delay={0.1}
                />
              </div>
              <figcaption className="mt-3 font-body text-[10px] font-semibold uppercase tracking-[0.22em] text-white/60">
                Gourmet Thick Shakes
              </figcaption>
            </figure>
          </div>
        </Reveal>
      </div>
    </section>
  )
}
