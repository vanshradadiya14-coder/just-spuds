import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import Reveal from './Reveal'
import RevealImage from './RevealImage'
import { getOnlineProductById, getOnlineProducts, subscribeMenu } from '../services/menuStore'
import { gbp } from '../utils/format'

export default function BentoGrid() {
  const [, setMenuTick] = useState(0)
  useEffect(() => subscribeMenu(() => setMenuTick((n) => n + 1)), [])

  const spudFatherPrice = getOnlineProductById('spud-father')?.price ?? 695
  const paniniBaguetteItems = getOnlineProducts().filter((p) => p.category === 'PANINIS' || p.category === 'BAGUETTES')
  const toastedFrom = paniniBaguetteItems.length
    ? paniniBaguetteItems.reduce((min, p) => Math.min(min, p.price), Infinity)
    : 395

  return (
    <section className="relative overflow-hidden bg-[#FAF8F4] py-20 sm:py-28 text-[#0E291E]">
      <div className="mx-auto max-w-[1400px] px-5 sm:px-8">
        {/* Editorial Section Header */}
        <Reveal>
          <div className="flex flex-col gap-5 border-b border-[#0E291E]/10 pb-8 md:flex-row md:items-end md:justify-between">
            <div>
              <div className="flex items-center gap-3">
                <span className="font-mono text-[11px] font-bold text-[#1D5C3E]">01</span>
                <span className="h-px w-6 bg-[#D9A430]/60" aria-hidden />
                <span className="font-body text-[10px] font-bold uppercase tracking-[0.26em] text-[#5A6560]">
                  House Signatures
                </span>
              </div>
              <h2 className="mt-4 display display-tight text-[38px] sm:text-[58px] text-[#0E291E]">
                Fluffy heart,{' '}
                <span className="italic text-[#1D5C3E]">crispy golden skin</span>
              </h2>
            </div>

            <Link
              to="/menu"
              className="ul-draw self-start md:self-auto font-body text-[11px] font-bold uppercase tracking-[0.2em] text-[#0E291E] hover:text-[#1D5C3E] transition-colors"
            >
              Explore full menu →
            </Link>
          </div>
        </Reveal>

        {/* Clean Asymmetric Editorial Bento */}
        <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-12">
          {/* Card 1: The Spud Father Hero Feature */}
          <Reveal className="sm:col-span-2 lg:col-span-7">
            <Link
              to="/menu#SPUDS"
              className="group relative flex h-full min-h-[400px] sm:min-h-[450px] flex-col justify-between overflow-hidden rounded-[28px] bg-[#0E291E] p-7 sm:p-9 text-white shadow-[0_24px_50px_-24px_rgba(14, 41, 30,0.35)]"
            >
              <RevealImage
                src="/assets/food/spuds/spud-father.png"
                alt="The Spud Father Loaded Potato"
                className="absolute inset-0 h-full w-full"
                imgClassName="opacity-90 transition-transform duration-[900ms] ease-cine group-hover:scale-[1.06]"
                cover
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#0E291E]/95 via-[#0E291E]/30 to-black/10" />

              <div className="relative z-10 flex items-center justify-between">
                <span className="rounded-full bg-[#0E291E]/80 px-3.5 py-1.5 font-body text-[10px] font-bold uppercase tracking-[0.2em] text-[#F5C044] backdrop-blur-md">
                  House Signature
                </span>
                <span className="rounded-full bg-white px-3.5 py-1 font-display text-lg text-[#0E291E] shadow-sm tabular-nums">
                  {gbp(spudFatherPrice)}
                </span>
              </div>

              <div className="relative z-10 mt-auto max-w-md">
                <p className="font-body text-[10px] font-bold uppercase tracking-[0.22em] text-[#F5C044]">
                  Heavyweight Favourite
                </p>
                <h3 className="mt-2 display text-[34px] sm:text-[44px] leading-[0.96] text-white">
                  The Spud Father
                </h3>
                <p className="mt-3 font-body text-[13px] sm:text-[14px] leading-relaxed text-white/85 line-clamp-2">
                  Giant oven-roasted British jacket potato split hot and stacked high with melted cheddar, crisp house slaw, and signature dressing.
                </p>
                <span className="mt-5 inline-flex items-center gap-2 font-body text-[11px] font-bold uppercase tracking-[0.18em] text-[#F5C044]">
                  <span>Order this spud</span>
                  <span className="transition-transform duration-300 group-hover:translate-x-1">→</span>
                </span>
              </div>
            </Link>
          </Reveal>

          {/* Card 2: British Produce Midnight Navy Card */}
          <Reveal delay={1} className="sm:col-span-1 lg:col-span-5">
            <div className="flex h-full min-h-[400px] sm:min-h-[450px] flex-col justify-between rounded-[28px] bg-[#0E291E] p-7 sm:p-9 text-white shadow-[0_24px_50px_-24px_rgba(14, 41, 30,0.35)]">
              <div className="flex items-center justify-between border-b border-white/15 pb-5">
                <span className="font-body text-[10px] font-bold uppercase tracking-[0.24em] text-[#F5C044]">
                  100% British Produce
                </span>
                <span className="font-mono text-[11px] text-white/65">HP20 1SN</span>
              </div>

              <div className="my-auto py-8">
                <h3 className="display text-[32px] sm:text-[40px] leading-[1.02] text-white">
                  King Edward &amp; <span className="italic text-[#F5C044]">Maris Piper</span>
                </h3>
                <p className="mt-4 font-body text-[14px] leading-[1.75] text-white/75">
                  Chosen strictly for their naturally crisp skin and steam-fluffy heart. Oven-roasted fresh in continuous small batches throughout the day on Aylesbury Market Square.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-6 border-t border-white/15 pt-5">
                <div>
                  <p className="font-display text-2xl text-[#F5C044]">20–30m</p>
                  <p className="mt-1 font-body text-[10px] uppercase tracking-[0.18em] text-white/65">
                    Fresh Oven Cycle
                  </p>
                </div>
                <div>
                  <p className="font-display text-2xl text-white">11–22</p>
                  <p className="mt-1 font-body text-[10px] uppercase tracking-[0.18em] text-white/65">
                    Open Daily
                  </p>
                </div>
              </div>
            </div>
          </Reveal>

          {/* Card 3: Hot-Pressed Paninis & Baguettes */}
          <Reveal delay={1.5} className="sm:col-span-1 lg:col-span-6">
            <Link
              to="/menu#PANINIS"
              className="group relative flex h-full min-h-[320px] flex-col justify-between overflow-hidden rounded-[28px] bg-[#0E291E] p-7 sm:p-8 text-white"
            >
              <RevealImage
                src="/assets/food/panini/panini-feature.png"
                alt="Toasted Pulled Chicken Panini"
                className="absolute inset-0 h-full w-full"
                imgClassName="opacity-85 transition-transform duration-[900ms] ease-cine group-hover:scale-[1.06]"
                cover
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#0E291E]/95 via-[#0E291E]/30 to-transparent" />

              <div className="relative z-10 flex items-center justify-between">
                <span className="rounded-full bg-[#0E291E]/80 px-3 py-1 font-body text-[10px] font-bold uppercase tracking-[0.18em] text-white backdrop-blur-md">
                  Hot Pressed
                </span>
                <span className="rounded-full bg-white px-3 py-1 font-body text-[11px] font-bold text-[#0E291E] shadow-xs">
                  From {gbp(toastedFrom)}
                </span>
              </div>

              <div className="relative z-10 mt-auto">
                <h3 className="display text-[26px] sm:text-[32px] leading-tight text-white">
                  Toasted Paninis &amp; Baguettes
                </h3>
                <p className="mt-2 max-w-md font-body text-[13px] leading-relaxed text-white/85 line-clamp-2">
                  Grill-marked sourdough ciabatta with molten mozzarella, and flour-dusted baguettes packed fresh to order.
                </p>
              </div>
            </Link>
          </Reveal>

          {/* Card 4: Market Square Heritage */}
          <Reveal delay={2} className="sm:col-span-2 lg:col-span-6">
            <Link
              to="/story"
              className="group relative flex h-full min-h-[320px] flex-col justify-between overflow-hidden rounded-[28px] bg-[#0E291E] p-7 sm:p-8 text-white"
            >
              <RevealImage
                src="/assets/heritage/aylesbury-market.png"
                alt="Aylesbury Market Square"
                className="absolute inset-0 h-full w-full"
                imgClassName="opacity-75 transition-transform duration-[900ms] ease-cine group-hover:scale-[1.06]"
                cover
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#0E291E]/95 via-[#0E291E]/35 to-transparent" />

              <div className="relative z-10 flex items-center justify-between">
                <span className="rounded-full bg-[#0E291E]/80 px-3 py-1 font-body text-[10px] font-bold uppercase tracking-[0.18em] text-[#F5C044] backdrop-blur-md">
                  Since 1239
                </span>
                <span className="rounded-full bg-white/15 px-3 py-1 font-body text-[11px] text-white backdrop-blur-md">
                  Market Square, Aylesbury
                </span>
              </div>

              <div className="relative z-10 mt-auto flex items-end justify-between gap-4">
                <div>
                  <h3 className="display text-[26px] sm:text-[32px] leading-tight text-white">
                    Britain&rsquo;s Original Street Food
                  </h3>
                  <p className="mt-2 max-w-md font-body text-[13px] leading-relaxed text-white/85 line-clamp-2">
                    From Victorian coal-fired potato carts to our modern kitchen on historic Market Square.
                  </p>
                </div>
                <span className="hidden sm:grid h-10 w-10 shrink-0 place-items-center rounded-full border border-white/30 text-white transition group-hover:bg-[#F5C044] group-hover:border-[#F5C044] group-hover:text-[#0E291E]">
                  →
                </span>
              </div>
            </Link>
          </Reveal>
        </div>
      </div>
    </section>
  )
}
