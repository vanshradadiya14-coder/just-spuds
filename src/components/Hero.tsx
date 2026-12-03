import { useEffect, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { Link } from 'react-router-dom'
import SmartImage from './SmartImage'
import { SITE } from '../data/site'
import { getOnlineProductById, subscribeMenu } from '../services/menuStore'
import { useCart } from '../hooks/useCart'
import { useOpeningHours } from '../hooks/useOpeningHours'
import { gbp, cx } from '../utils/format'

const ease = [0.16, 1, 0.3, 1] as const

const SHOWCASE_ITEMS = [
  {
    id: 'spuds',
    productId: 'spud-great-british',
    short: 'Spuds',
    categoryHash: 'SPUDS',
    name: 'The Great British Classic',
    fallbackPrice: 695,
    note: 'Crispy golden skin, steam-fluffy King Edward heart, mature cheddar & baked beans',
    image: '/assets/food/spuds/great-british-classic.png',
  },
  {
    id: 'baguettes',
    productId: 'baguette-coronation',
    short: 'Baguettes',
    categoryHash: 'BAGUETTES',
    name: 'Coronation Chicken Baguette',
    fallbackPrice: 425,
    note: 'Flour-dusted crusty baguette, spiced coronation chicken & crisp market greens',
    image: '/assets/food/baguette/baguette-feature.png',
  },
  {
    id: 'paninis',
    productId: 'panini-pulled-chicken',
    short: 'Paninis',
    categoryHash: 'PANINIS',
    name: 'Pulled Chicken & Cheese Panini',
    fallbackPrice: 395,
    note: 'Hot-pressed sourdough ciabatta, succulent pulled chicken & molten mozzarella',
    image: '/assets/food/panini/panini-feature.png',
  },
  {
    id: 'salads',
    productId: 'salad-chicken',
    short: 'Salads',
    categoryHash: 'SALADS',
    name: 'Grilled Chicken Salad Bowl',
    fallbackPrice: 549,
    note: 'Crisp farm leaves, chargrilled chicken breast, sweetcorn & vine tomatoes',
    image: '/assets/food/salad/salad-feature.png',
  },
]

const TICKER_ITEMS = [
  'Crispy Skin, Fluffy Potato',
  '100% British King Edwards',
  'Oven-Baked Fresh Hourly',
  'Melted Mature British Cheddar',
  'Hot-Pressed Sourdough Paninis',
  'Flour-Dusted Baguettes',
  'Barista Coffee & Thick Shakes',
  'Market Square, Aylesbury',
]

export default function Hero() {
  const [activeTab, setActiveTab] = useState(0)
  const [, setMenuTick] = useState(0)
  useEffect(() => subscribeMenu(() => setMenuTick((n) => n + 1)), [])
  const currentItem = SHOWCASE_ITEMS[activeTab]
  const livePrice = getOnlineProductById(currentItem.productId)?.price ?? currentItem.fallbackPrice
  const { fulfilment, setFulfilment, storeStatus } = useCart()
  const hours = useOpeningHours()
  const ratingVerified = (SITE.stats as { ratingVerified?: boolean }).ratingVerified === true

  return (
    <section id="top" className="relative overflow-hidden bg-[#F5F4F1] text-[#1E1E1C]">
      {/* Sunlit Warm Butter & Linen Gradient Atmosphere */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 65% 55% at 78% 38%, rgba(227, 178, 90, 0.22), transparent 65%), radial-gradient(ellipse 55% 50% at 14% 82%, rgba(234, 232, 227, 0.75), transparent 65%)',
        }}
      />

      {/* grid-cols-1 = minmax(0,1fr): on a phone the column is the screen's width
          (it used to grow to fit the dish switcher and was clipped on the right). */}
      <div className="relative mx-auto grid min-h-[calc(100svh-52px)] max-w-[1400px] grid-cols-1 items-center gap-10 px-5 pb-14 pt-28 sm:px-8 sm:pt-36 lg:grid-cols-[1.06fr_0.94fr] lg:gap-14 lg:pb-16">
        {/* Left: Crisp Sunlit Editorial Copy */}
        <div className="min-w-0 max-w-xl">
          {/* Live Kitchen Badge */}
          <div className="flex flex-wrap items-center gap-3">
            <span
              className={cx(
                'inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 font-body text-[10px] font-bold uppercase tracking-[0.2em]',
                storeStatus.isOpen
                  ? 'border-emerald-700/20 bg-emerald-50 text-emerald-900'
                  : 'border-[#1E1E1C]/15 bg-white text-[#1E1E1C]',
              )}
            >
              <span
                className={cx(
                  'h-1.5 w-1.5 rounded-full',
                  storeStatus.isOpen ? 'bg-emerald-600 animate-pulse' : 'bg-[#C59A45]',
                )}
              />
              {storeStatus.isOpen ? `Open Now · ${hours.today}` : `Opens ${storeStatus.opensTodayAt}`}
            </span>
            <span className="font-body text-[10px] font-semibold uppercase tracking-[0.22em] text-[#6B6862]">
              {ratingVerified ? `★ ${SITE.stats.rating} · ` : ''}Market Square, Aylesbury
            </span>
          </div>

          {/* Appetizing Hero Headline */}
          <h1 className="mt-6 display display-tight text-[50px] text-[#1E1E1C] sm:text-[74px] lg:text-[88px]">
            Crispy Skin.
            <span className="relative mt-1 block italic text-[#9A5B1E]">
              <span className="relative inline-block">
                Fluffy Potato.
                {/* Subtle hand-drawn golden butter underline */}
                <svg
                  aria-hidden
                  viewBox="0 0 320 14"
                  fill="none"
                  className="pointer-events-none absolute -bottom-2 left-0 w-full h-3 text-[#E3B25A]"
                  preserveAspectRatio="none"
                >
                  <path
                    d="M3 10.5C78 3.5 210 2.5 317 9.5"
                    stroke="currentColor"
                    strokeWidth="4.5"
                    strokeLinecap="round"
                  />
                </svg>
              </span>
            </span>
          </h1>

          {/* Concise Mouth-Watering Copy */}
          <p className="mt-6 max-w-md font-body text-[15px] sm:text-[16px] leading-[1.7] text-[#57554F]">
            British King Edward &amp; Maris Piper potatoes oven-baked in small batches all day — split steaming hot, whipped with butter, and stacked high with melted cheddar &amp; fresh fillings.
          </p>

          {/* Clean Primary CTA Pair — side by side, equal width, on a phone */}
          <div className="mt-9 grid grid-cols-2 gap-3 sm:flex sm:flex-wrap sm:items-center sm:gap-3.5">
            <Link
              to="/menu"
              className="group inline-flex items-center justify-center gap-3 rounded-full bg-[#1E1E1C] px-5 sm:px-8 py-4 font-body text-[11px] font-bold uppercase tracking-[0.18em] text-white shadow-[0_16px_34px_-12px_rgba(30, 30, 28,0.45)] transition-all duration-300 hover:bg-[#33322E] active:scale-[0.98]"
            >
              <span>Order now</span>
              <span className="text-[#E3B25A] transition-transform duration-300 group-hover:translate-x-1">→</span>
            </Link>

            <Link
              to="/build"
              className="inline-flex items-center justify-center gap-2.5 rounded-full border border-[#1E1E1C]/20 bg-white px-5 sm:px-7 py-4 font-body text-[11px] font-bold uppercase tracking-[0.18em] text-[#1E1E1C] shadow-xs transition-all duration-300 hover:border-[#1E1E1C] hover:bg-[#EAE8E3] active:scale-[0.98]"
            >
              <span>Build a spud</span>
            </Link>
          </div>

          {/* Crisp Fulfilment Selector Row */}
          <div className="mt-10 flex flex-wrap items-center gap-6 border-t border-[#1E1E1C]/10 pt-6">
            <button
              type="button"
              onClick={() => setFulfilment('pickup')}
              className="group flex items-center gap-3 text-left transition"
            >
              <span
                className={cx(
                  'grid h-10 w-10 place-items-center rounded-full border transition-all',
                  fulfilment === 'pickup'
                    ? 'border-[#1E1E1C] bg-[#1E1E1C] text-[#E3B25A] shadow-sm'
                    : 'border-[#1E1E1C]/15 bg-white text-[#6B6862] group-hover:border-[#1E1E1C]/40 group-hover:text-[#1E1E1C]',
                )}
              >
                <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M6 7h12l-1 13a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2L6 7Z" />
                  <path d="M9 9V5a3 3 0 0 1 6 0v4" />
                </svg>
              </span>
              <div>
                <p className={cx('font-body text-[11px] font-bold uppercase tracking-[0.14em]', fulfilment === 'pickup' ? 'text-[#1E1E1C]' : 'text-[#6B6862] group-hover:text-[#1E1E1C]')}>
                  Store Pick Up
                </p>
                <p className="font-body text-[11px] text-[#6B6862]">Ready in ~15 mins</p>
              </div>
            </button>

            <span className="hidden h-7 w-px bg-[#1E1E1C]/10 sm:block" aria-hidden />

            <button
              type="button"
              onClick={() => setFulfilment('delivery')}
              className="group flex items-center gap-3 text-left transition"
            >
              <span
                className={cx(
                  'grid h-10 w-10 place-items-center rounded-full border transition-all',
                  fulfilment === 'delivery'
                    ? 'border-[#1E1E1C] bg-[#1E1E1C] text-[#E3B25A] shadow-sm'
                    : 'border-[#1E1E1C]/15 bg-white text-[#6B6862] group-hover:border-[#1E1E1C]/40 group-hover:text-[#1E1E1C]',
                )}
              >
                <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="5.5" cy="17.5" r="2.5" />
                  <circle cx="18.5" cy="17.5" r="2.5" />
                  <path d="M15 6h-5a2 2 0 0 0-2 2v7h10V9a3 3 0 0 0-3-3Z" />
                </svg>
              </span>
              <div>
                <p className={cx('font-body text-[11px] font-bold uppercase tracking-[0.14em]', fulfilment === 'delivery' ? 'text-[#1E1E1C]' : 'text-[#6B6862] group-hover:text-[#1E1E1C]')}>
                  Local Delivery
                </p>
                <p className="font-body text-[11px] text-[#6B6862]">25–35 mins · Aylesbury</p>
              </div>
            </button>
          </div>
        </div>

        {/* Right: Sculptural Full-Bleed Arch Gallery Pedestal */}
        <div className="relative flex min-w-0 flex-col items-center">
          <div className="relative w-full max-w-[500px]">
            {/* Rotating Midnight Navy & Gold Brand Stamp */}
            <div
              aria-hidden
              className="hidden sm:grid pointer-events-none absolute -right-4 top-6 z-20 h-24 w-24 place-items-center rounded-full bg-[#1E1E1C] shadow-[0_14px_30px_-8px_rgba(30, 30, 28,0.45)] ring-4 ring-[#F5F4F1]"
            >
              <svg viewBox="0 0 120 120" className="h-full w-full p-1 animate-spin-slow text-[#E3B25A]">
                <defs>
                  <path id="heroCraftCircle" d="M 60, 60 m -42, 0 a 42,42 0 1,1 84,0 a 42,42 0 1,1 -84,0" />
                </defs>
                <text fontSize="9" fontWeight="700" letterSpacing="3.2" fill="currentColor">
                  <textPath href="#heroCraftCircle">
                    CRISPY SKIN · FLUFFY POTATO ·
                  </textPath>
                </text>
              </svg>
              <span className="absolute font-display text-xs italic text-white">Hot</span>
            </div>

            {/* Sculptural Arch Mat Frame with Full-Bleed Studio Food Photography */}
            <div className="rounded-t-[160px] sm:rounded-t-[200px] rounded-b-[32px] bg-white p-2.5 shadow-[0_32px_70px_-24px_rgba(30, 30, 28,0.22)] ring-1 ring-[#1E1E1C]/10">
              <div className="relative aspect-[4/3.6] overflow-hidden rounded-t-[150px] sm:rounded-t-[190px] rounded-b-[24px] bg-[#EAE8E3]">
                <AnimatePresence mode="wait">
                  <motion.div
                    key={currentItem.id}
                    initial={{ opacity: 0, scale: 1.03 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.38, ease }}
                    className="h-full w-full"
                  >
                    <SmartImage
                      src={currentItem.image}
                      alt={currentItem.name}
                      className="h-full w-full"
                      cover
                      eager
                    />
                  </motion.div>
                </AnimatePresence>

                {/* Subtle bottom dark vignette only at base for crispness */}
                <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-[#1E1E1C]/40 to-transparent" />
              </div>

              {/* Clean Integrated Tasting Card & Dish Switcher */}
              <div className="px-3 pt-4 pb-2 sm:px-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 font-mono text-[10px] font-semibold tracking-[0.16em] text-[#9A5B1E]">
                      <span>0{activeTab + 1} / 0{SHOWCASE_ITEMS.length}</span>
                      <span className="text-[#1E1E1C]/25">·</span>
                      <span className="uppercase">{currentItem.short}</span>
                    </div>
                    <h2 className="mt-1 display text-[21px] sm:text-[24px] text-[#1E1E1C] truncate">
                      {currentItem.name}
                    </h2>
                    <p className="mt-0.5 font-body text-[12px] text-[#6B6862] line-clamp-1">
                      {currentItem.note}
                    </p>
                  </div>

                  <Link
                    to={`/menu#${currentItem.categoryHash}`}
                    className="shrink-0 flex flex-col items-end justify-center rounded-2xl bg-[#1E1E1C] px-3.5 py-2 text-right transition hover:bg-[#33322E] group"
                  >
                    <span className="font-display text-lg leading-none text-[#E3B25A] tabular-nums">
                      {gbp(livePrice)}
                    </span>
                    <span className="mt-1 font-body text-[9px] font-bold uppercase tracking-[0.16em] text-white/80 group-hover:text-white">
                      Order →
                    </span>
                  </Link>
                </div>

                {/* Minimal 4-Tab Pill Switcher */}
                <div className="mt-4 grid grid-cols-4 gap-1.5 border-t border-[#1E1E1C]/10 pt-3 [&>button]:min-w-0">
                  {SHOWCASE_ITEMS.map((item, idx) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setActiveTab(idx)}
                      className={cx(
                        'rounded-full px-2 py-1.5 font-body text-[10px] font-bold tracking-[0.04em] transition-all truncate',
                        activeTab === idx
                          ? 'bg-[#1E1E1C] text-white shadow-xs'
                          : 'bg-[#F5F4F1] text-[#57554F] hover:bg-[#EAE8E3] hover:text-[#1E1E1C]',
                      )}
                    >
                      {item.short}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Signature Midnight Navy Marquee Strip */}
      <div className="relative bg-[#1E1E1C] py-3.5 overflow-hidden">
        <div className="flex animate-marquee whitespace-nowrap gap-10 font-body text-[10px] font-semibold uppercase tracking-[0.26em] text-white/85">
          {TICKER_ITEMS.concat(TICKER_ITEMS).map((item, idx) => (
            <span key={idx} className="flex items-center gap-10">
              <span>{item}</span>
              <span className="text-[#E3B25A] text-[8px]" aria-hidden>◆</span>
            </span>
          ))}
        </div>
      </div>
    </section>
  )
}
