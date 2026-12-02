import { useState } from 'react'
import { Link } from 'react-router-dom'
import Hero from '../components/Hero'
import NameBand from '../components/NameBand'
import Range from '../components/Range'
import FactsBand from '../components/FactsBand'
import Values from '../components/Values'
import Reveal from '../components/Reveal'
import RevealImage from '../components/RevealImage'
import ReviewsSection from '../components/ReviewsSection'
import BentoGrid from '../components/BentoGrid'
import ReorderWidget from '../components/ReorderWidget'
import { SITE } from '../data/site'
import { useCart } from '../hooks/useCart'
import { useDocumentMeta } from '../hooks/useDocumentMeta'
import { cx } from '../utils/format'

const PREVIEW_TOPPINGS = [
  { id: 'cheddar', label: 'Mature Cheddar' },
  { id: 'chilli', label: 'Slow-Cooked Chilli' },
  { id: 'beans', label: 'Heinz Baked Beans' },
  { id: 'slaw', label: 'Crunchy House Slaw' },
  { id: 'onions', label: 'Crispy Golden Onions' },
  { id: 'garlic', label: 'Garlic Herb Mayo' },
]

export default function HomePage() {
  const { applyPromo, open } = useCart()
  const [picked, setPicked] = useState<string[]>(['cheddar', 'beans', 'garlic'])
  const [copiedCode, setCopiedCode] = useState(false)

  useDocumentMeta({
    title: 'Crispy Skin, Fluffy Jacket Potatoes & Wraps in Aylesbury',
    description:
      'Order piping hot, fluffy British King Edward jacket potatoes, slow-cooked chilli, melted mature cheddar, and meal deals in Market Square, Aylesbury.',
  })

  const togglePreview = (id: string) => {
    setPicked((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  const copyOfferCode = () => {
    navigator.clipboard?.writeText(SITE.offer.code)
    setCopiedCode(true)
    setTimeout(() => setCopiedCode(false), 2000)
  }

  return (
    <>
      <Hero />

      {/* Returning Customer Fast Reorder */}
      <div className="bg-[#FBF8F1]">
        <div className="mx-auto max-w-[1400px] px-5 sm:px-8 pt-6">
          <ReorderWidget />
        </div>
      </div>

      {/* 01 · House Signatures Asymmetric Editorial Bento */}
      <BentoGrid />

      {/* 02 · The Counter Menu Categories */}
      <Range />

      {/* 03 · Midnight Navy Interactive Craft-Your-Spud Studio Preview */}
      <section className="on-dark relative overflow-hidden bg-ink-stock py-24 sm:py-32 text-white">
        <div className="relative mx-auto grid max-w-[1400px] items-center gap-12 px-5 sm:px-8 lg:grid-cols-12 lg:gap-14">
          <Reveal className="lg:col-span-6">
            <div className="flex items-center gap-3">
              <span className="font-mono text-[11px] font-bold text-[#F4B43A]">03</span>
              <span className="h-px w-6 bg-[#F4B43A]/60" aria-hidden />
              <span className="font-body text-[10px] font-bold uppercase tracking-[0.26em] text-[#F4B43A]">
                Bespoke Spud Studio
              </span>
            </div>

            <h2 className="mt-5 display display-tight text-[42px] sm:text-[64px] text-white">
              Stack your fluffy spud <span className="italic text-[#F4B43A]">your exact way</span>
            </h2>

            <p className="mt-5 max-w-lg font-body text-[15px] leading-[1.75] text-white/75">
              Start with a steaming King Edward jacket potato, toasted ciabatta panini, crusty baguette, or crisp salad bowl — then layer melting cheeses, slow-cooked fillings, and complimentary house sauces.
            </p>

            {/* Tactile Interactive Topping Preview Chips */}
            <div className="mt-8">
              <p className="font-body text-[10px] font-bold uppercase tracking-[0.22em] text-white/65">
                Tap toppings to preview your build
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                {PREVIEW_TOPPINGS.map((t) => {
                  const active = picked.includes(t.id)
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => togglePreview(t.id)}
                      className={cx(
                        'rounded-full border px-4 py-2 font-body text-[12px] font-semibold transition-all duration-300 active:scale-95',
                        active
                          ? 'border-[#F4B43A] bg-[#F4B43A] text-[#101B2D]'
                          : 'border-white/20 bg-white/5 text-white/85 hover:border-white/40 hover:text-white',
                      )}
                    >
                      {active ? '✓ ' : '+ '}
                      {t.label}
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="mt-9 flex flex-wrap items-center gap-3.5">
              <Link
                to="/build"
                className="group inline-flex items-center gap-2.5 rounded-full bg-[#F4B43A] px-8 py-4 font-body text-[11px] font-bold uppercase tracking-[0.18em] text-[#101B2D] transition hover:bg-[#f7c45e] active:scale-95"
              >
                <span>Open Spud Builder</span>
                <span className="transition-transform duration-300 group-hover:translate-x-1">→</span>
              </Link>
              <Link
                to="/menu"
                className="rounded-full border border-white/25 px-7 py-4 font-body text-[11px] font-semibold uppercase tracking-[0.18em] text-white transition hover:border-white/55 hover:bg-white/10"
              >
                Browse Menu
              </Link>
            </div>
          </Reveal>

          <div className="lg:col-span-6">
            <div className="relative overflow-hidden rounded-[32px] border border-white/15 bg-[#17253B] p-5 sm:p-6 shadow-[0_32px_70px_-24px_rgba(0,0,0,0.55)]">
              <div className="relative aspect-[5/4] overflow-hidden rounded-[22px] bg-[#101B2D]">
                <RevealImage
                  src="/assets/food/spuds/spud-father.png"
                  alt="Custom Loaded Jacket Potato"
                  fallbackLabel="Craft a spud"
                  className="h-full w-full"
                  cover
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#101B2D]/85 via-transparent to-transparent" />

                {/* Dynamic Preview Tag Stack */}
                <div className="absolute bottom-4 left-4 right-4 flex flex-wrap items-center gap-1.5">
                  <span className="rounded-full bg-white/20 px-3 py-1 font-body text-[10px] font-semibold uppercase tracking-[0.14em] text-white backdrop-blur-md">
                    Fluffy King Edward Base
                  </span>
                  {PREVIEW_TOPPINGS.filter((t) => picked.includes(t.id)).map((t) => (
                    <span
                      key={t.id}
                      className="rounded-full bg-[#F4B43A] px-3 py-1 font-body text-[10px] font-bold text-[#101B2D]"
                    >
                      + {t.label}
                    </span>
                  ))}
                </div>
              </div>

              <div className="mt-5 flex items-center justify-between px-1">
                <div>
                  <p className="font-body text-[10px] font-semibold uppercase tracking-[0.2em] text-white/65">
                    Live Nutrition &amp; Allergens
                  </p>
                  <p className="mt-0.5 font-display text-lg text-white">
                    {picked.length === 0
                      ? 'Pure Oven-Baked Buttered Spud'
                      : `${picked.length} Custom Layer${picked.length === 1 ? '' : 's'} Selected`}
                  </p>
                </div>
                <Link
                  to="/build"
                  className="grid h-11 w-11 place-items-center rounded-full border border-[#F4B43A]/50 text-[#F4B43A] transition hover:bg-[#F4B43A] hover:text-[#101B2D]"
                  aria-label="Open Spud Builder"
                >
                  →
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Craft Pillars & Live Kitchen Facts */}
      <Values />
      <FactsBand />

      {/* Kinetic Editorial Menu Ribbon */}
      <NameBand />

      {/* Artisan First-Visit Voucher Ticket */}
      <section className="relative overflow-hidden bg-[#FBF8F1] py-20 sm:py-28">
        <div className="mx-auto max-w-[1100px] px-5 sm:px-8">
          <Reveal>
            <div className="relative overflow-hidden rounded-[32px] border border-[#101B2D]/15 bg-white shadow-[0_24px_60px_-28px_rgba(16,27,45,0.16)]">
              <div className="grid lg:grid-cols-[1.25fr_0.75fr]">
                {/* Left Ticket Face */}
                <div className="p-8 sm:p-12 lg:p-14">
                  <span className="font-body text-[10px] font-bold uppercase tracking-[0.26em] text-[#B96A09]">
                    First-Time Visitor Invitation
                  </span>
                  <h2 className="mt-3 display display-tight text-[36px] sm:text-[54px] text-[#101B2D]">
                    Your first drink&rsquo;s <span className="italic text-[#B96A09]">on us</span>
                  </h2>
                  <p className="mt-4 max-w-md font-body text-[14px] sm:text-[15px] leading-relaxed text-[#4A5568]">
                    {SITE.offer.body}
                  </p>

                  <div className="mt-8 flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        applyPromo(SITE.offer.code)
                        open()
                      }}
                      className="rounded-full bg-[#101B2D] px-8 py-4 font-body text-[11px] font-bold uppercase tracking-[0.18em] text-white transition hover:bg-[#1B2C47] active:scale-95"
                    >
                      Apply Voucher &amp; Order →
                    </button>
                    <button
                      type="button"
                      onClick={copyOfferCode}
                      className="rounded-full border border-[#101B2D]/15 bg-[#FBF8F1] px-5 py-4 font-mono text-xs font-bold tracking-[0.2em] text-[#101B2D] transition hover:border-[#B96A09]"
                    >
                      {copiedCode ? '✓ COPIED' : SITE.offer.code}
                    </button>
                  </div>
                </div>

                {/* Right Perforated Ticket Stub */}
                <div className="relative flex flex-col justify-between border-t border-dashed border-[#101B2D]/15 bg-[#F3EDE0]/80 p-8 sm:p-10 lg:border-t-0 lg:border-l">
                  <span aria-hidden className="hidden lg:block absolute -left-3.5 -top-3.5 h-7 w-7 rounded-full bg-[#FBF8F1] border border-[#101B2D]/10" />
                  <span aria-hidden className="hidden lg:block absolute -left-3.5 -bottom-3.5 h-7 w-7 rounded-full bg-[#FBF8F1] border border-[#101B2D]/10" />

                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[10px] font-bold uppercase tracking-[0.22em] text-[#4A5568]">
                      Complimentary
                    </span>
                    <span className="font-mono text-[10px] text-[#5B6472]">№ 001</span>
                  </div>

                  <div className="my-6 grid grid-cols-2 gap-3">
                    <div className="aspect-square overflow-hidden rounded-2xl bg-white p-3 border border-[#101B2D]/10">
                      <RevealImage
                        src="/assets/drinks/coffee/coffee-promo.png"
                        alt="Barista Coffee"
                        className="h-full w-full"
                        cover={false}
                      />
                    </div>
                    <div className="aspect-square overflow-hidden rounded-2xl bg-white p-3 border border-[#101B2D]/10">
                      <RevealImage
                        src="/assets/drinks/thick-shake/shake-promo.png"
                        alt="Thick Shake"
                        className="h-full w-full"
                        cover={false}
                      />
                    </div>
                  </div>

                  <div className="border-t border-[#101B2D]/10 pt-4">
                    <p className="font-body text-[10px] font-bold uppercase tracking-[0.2em] text-[#101B2D]">
                      Barista Coffee or Thick Shake
                    </p>
                    <p className="mt-0.5 font-body text-[11px] text-[#5B6472]">
                      Valid on your first online or counter order
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </Reveal>
        </div>
      </section>

      {/* Local Community & Reviews */}
      <ReviewsSection />

      {/* Heritage Story Editorial Spread */}
      <section className="bg-[#FBF8F1] pb-24 pt-10 sm:pb-32">
        <div className="mx-auto max-w-[1400px] px-5 sm:px-8">
          <div className="grid items-center gap-12 border-t border-[#101B2D]/10 pt-20 lg:grid-cols-12 lg:gap-16">
            <div className="lg:col-span-6">
              <RevealImage
                src="/assets/heritage/victorian-potato-seller.png"
                alt="A Victorian street vendor beside a coal-fired baked potato can"
                fallbackLabel="1851"
                className="aspect-[16/10] overflow-hidden rounded-[28px] bg-[#EDE4D8] shadow-[0_24px_50px_-24px_rgba(16,27,45,0.25)]"
                imgClassName="grayscale-[.2]"
              />
            </div>

            <Reveal className="lg:col-span-6">
              <div className="flex items-center gap-3">
                <span className="h-px w-6 bg-[#D98A16]/70" aria-hidden />
                <span className="font-body text-[10px] font-bold uppercase tracking-[0.26em] text-[#B96A09]">
                  A British Classic · Since 1851
                </span>
              </div>
              <h2 className="mt-4 display display-tight text-[38px] sm:text-[56px] text-[#101B2D]">
                The story of the <span className="italic text-[#B96A09]">jacket potato</span>
              </h2>
              <p className="mt-5 max-w-lg font-body text-[15px] leading-[1.75] text-[#4A5568]">
                Long before modern street food, Victorian vendors wheeled coal-fired potato cans across British market squares, serving ten tons of piping-hot potatoes every day. We keep that craft alive — baking fluffy British King Edwards fresh daily in Aylesbury.
              </p>
              <Link
                to="/story"
                className="ul-draw mt-8 inline-flex items-center gap-2 font-body text-[11px] font-bold uppercase tracking-[0.2em] text-[#101B2D] hover:text-[#B96A09] transition-colors"
              >
                <span>Read our heritage</span>
                <span>→</span>
              </Link>
            </Reveal>
          </div>
        </div>
      </section>
    </>
  )
}
