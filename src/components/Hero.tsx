import { useEffect, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { Link } from 'react-router-dom'
import ProductStage from './ProductStage'
import { SITE } from '../data/site'
import { getOnlineProductById, subscribeMenu } from '../services/menuStore'
import { useCart } from '../hooks/useCart'
import { useOpeningHours } from '../hooks/useOpeningHours'
import { gbp, cx } from '../utils/format'

const ease = [0.16, 1, 0.3, 1] as const
const stage = (i: number) => ({
  initial: { opacity: 0 },
  animate: { opacity: 1 },
  transition: { duration: 0.55, delay: 0.04 + i * 0.06, ease },
})

const SHOWCASE_ITEMS = [
  {
    id: 'spuds',
    productId: 'spud-great-british',
    short: 'Jacket Spuds',
    categoryHash: 'SPUDS',
    name: 'The Great British Classic',
    fallbackPrice: 695,
    note: 'Crisp King Edward skin, fluffy heart, mature cheddar & baked beans',
    image: '/assets/food/spuds/great-british-classic.png',
  },
  {
    id: 'baguettes',
    productId: 'baguette-coronation',
    short: 'Baguettes',
    categoryHash: 'BAGUETTES',
    name: 'Coronation Chicken Baguette',
    fallbackPrice: 425,
    note: 'Flour-dusted crusty baguette, spiced coronation chicken & crisp greens',
    image: '/assets/food/baguette/baguette-feature.png',
  },
  {
    id: 'paninis',
    productId: 'panini-pulled-chicken',
    short: 'Paninis',
    categoryHash: 'PANINIS',
    name: 'Pulled Chicken & Cheese Panini',
    fallbackPrice: 395,
    note: 'Hot-pressed sourdough ciabatta, tender chicken & molten mozzarella',
    image: '/assets/food/panini/panini-feature.png',
  },
  {
    id: 'salads',
    productId: 'salad-chicken',
    short: 'Salad Bowls',
    categoryHash: 'SALADS',
    name: 'Grilled Chicken Salad Bowl',
    fallbackPrice: 549,
    note: 'Crisp market leaves, grilled chicken breast, sweetcorn & vine tomatoes',
    image: '/assets/food/salad/salad-feature.png',
  },
]

const TICKER_ITEMS = [
  'British King Edward Spuds',
  'Oven-Baked Hourly',
  'Mature British Cheddar',
  'Hot-Pressed Ciabatta Paninis',
  'Flour-Dusted Baguettes',
  'Crisp Market Salad Bowls',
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
    <section id="top" className="on-dark relative overflow-hidden bg-ink-stock text-white">
      {/* Subtle architectural top sheen */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 60% 50% at 72% 42%, rgba(232, 156, 25, 0.14), transparent 68%)',
        }}
      />

      <div className="relative mx-auto grid min-h-[calc(100svh-46px)] max-w-[1400px] items-center gap-10 px-5 pb-14 pt-28 sm:px-8 sm:pt-36 lg:grid-cols-[1.08fr_0.92fr] lg:gap-14 lg:pb-16">
        {/* Left: Editorial Copy & Clean Actions */}
        <div className="max-w-xl">
          {/* Live Kitchen Status Pill */}
          <motion.div {...stage(0)} className="flex flex-wrap items-center gap-3">
            <span
              className={cx(
                'inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 font-body text-[10px] font-semibold uppercase tracking-[0.2em]',
                storeStatus.isOpen
                  ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-300'
                  : 'border-amber-400/30 bg-amber-400/10 text-amber-300',
              )}
            >
              <span
                className={cx(
                  'h-1.5 w-1.5 rounded-full',
                  storeStatus.isOpen ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400',
                )}
              />
              {storeStatus.isOpen ? `Open Now · ${hours.today}` : `Opens ${storeStatus.opensTodayAt}`}
            </span>
            <span className="font-body text-[10px] font-medium uppercase tracking-[0.22em] text-white/60">
              {ratingVerified ? `★ ${SITE.stats.rating} · ` : ''}Market Square, Aylesbury
            </span>
          </motion.div>

          {/* Poetic Display Headline */}
          <motion.h1
            {...stage(1)}
            className="mt-7 display display-tight text-[52px] text-white sm:text-[78px] lg:text-[92px]"
          >
            Baked crisp.
            <span className="block italic text-amber-300">Loaded warm.</span>
          </motion.h1>

          {/* Concise Brand Description */}
          <motion.p
            {...stage(2)}
            className="mt-6 max-w-md font-body text-[15px] sm:text-[16px] leading-[1.7] text-white/65"
          >
            Grade-A British King Edward &amp; Maris Piper potatoes oven-baked in small batches all day on historic Market Square — split steaming hot and topped your way.
          </motion.p>

          {/* Clean Primary CTA Pair */}
          <motion.div {...stage(3)} className="mt-9 flex flex-wrap items-center gap-3.5">
            <Link
              to="/menu"
              className="group inline-flex items-center gap-3 rounded-full bg-amber-400 px-8 py-4 font-body text-[11px] font-bold uppercase tracking-[0.18em] text-[#13100E] shadow-[0_14px_34px_-10px_rgba(245,194,73,0.45)] transition-all duration-300 hover:bg-amber-300 active:scale-[0.98]"
            >
              <span>Order Now</span>
              <span className="transition-transform duration-300 group-hover:translate-x-1">→</span>
            </Link>

            <Link
              to="/build"
              className="inline-flex items-center gap-2.5 rounded-full border border-white/20 bg-white/[0.04] px-7 py-4 font-body text-[11px] font-semibold uppercase tracking-[0.18em] text-white/90 transition-all duration-300 hover:border-amber-400/60 hover:bg-white/10 active:scale-[0.98]"
            >
              <span>Craft Your Spud</span>
            </Link>
          </motion.div>

          {/* Subtle Fulfilment Selector Row */}
          <motion.div
            {...stage(4)}
            className="mt-10 flex flex-wrap items-center gap-6 border-t border-white/10 pt-6"
          >
            <button
              type="button"
              onClick={() => setFulfilment('pickup')}
              className="group flex items-center gap-3 text-left transition"
            >
              <span
                className={cx(
                  'grid h-9 w-9 place-items-center rounded-full border transition-all',
                  fulfilment === 'pickup'
                    ? 'border-amber-400 bg-amber-400/15 text-amber-300'
                    : 'border-white/15 bg-white/[0.03] text-white/60 group-hover:border-white/35 group-hover:text-white',
                )}
              >
                <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M6 7h12l-1 13a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2L6 7Z" />
                  <path d="M9 9V5a3 3 0 0 1 6 0v4" />
                </svg>
              </span>
              <div>
                <p className={cx('font-body text-[11px] font-semibold uppercase tracking-[0.14em]', fulfilment === 'pickup' ? 'text-white' : 'text-white/55 group-hover:text-white/85')}>
                  Store Pick Up
                </p>
                <p className="font-body text-[11px] text-white/60">Ready in ~15 mins</p>
              </div>
            </button>

            <span className="h-7 w-px bg-white/10" aria-hidden />

            <button
              type="button"
              onClick={() => setFulfilment('delivery')}
              className="group flex items-center gap-3 text-left transition"
            >
              <span
                className={cx(
                  'grid h-9 w-9 place-items-center rounded-full border transition-all',
                  fulfilment === 'delivery'
                    ? 'border-amber-400 bg-amber-400/15 text-amber-300'
                    : 'border-white/15 bg-white/[0.03] text-white/60 group-hover:border-white/35 group-hover:text-white',
                )}
              >
                <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="5.5" cy="17.5" r="2.5" />
                  <circle cx="18.5" cy="17.5" r="2.5" />
                  <path d="M15 6h-5a2 2 0 0 0-2 2v7h10V9a3 3 0 0 0-3-3Z" />
                </svg>
              </span>
              <div>
                <p className={cx('font-body text-[11px] font-semibold uppercase tracking-[0.14em]', fulfilment === 'delivery' ? 'text-white' : 'text-white/55 group-hover:text-white/85')}>
                  Local Delivery
                </p>
                <p className="font-body text-[11px] text-white/60">25–35 mins · Aylesbury</p>
              </div>
            </button>
          </motion.div>
        </div>

        {/* Right: Sculptural Editorial Dish Pedestal */}
        <motion.div
          initial={{ opacity: 0, scale: 0.96 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 1.0, delay: 0.15, ease }}
          className="relative flex flex-col items-center"
        >
          {/* Decorative circular frame behind food */}
          <div className="relative w-full max-w-[490px]">
            <div
              aria-hidden
              className="pointer-events-none absolute inset-6 rounded-full border border-white/[0.07]"
            />
            <div
              aria-hidden
              className="pointer-events-none absolute inset-12 rounded-full border border-amber-400/[0.12]"
            />

            {/* Rotating Craft Stamp Seal */}
            <div
              aria-hidden
              className="hidden sm:grid pointer-events-none absolute right-2 top-3 z-20 h-24 w-24 place-items-center"
            >
              <svg viewBox="0 0 120 120" className="h-full w-full animate-spin-slow text-amber-300/75">
                <defs>
                  <path id="heroCraftCircle" d="M 60, 60 m -42, 0 a 42,42 0 1,1 84,0 a 42,42 0 1,1 -84,0" />
                </defs>
                <text fontSize="9.2" fontWeight="600" letterSpacing="3.4" fill="currentColor">
                  <textPath href="#heroCraftCircle">
                    FRESH BAKED DAILY · AYLESBURY ·
                  </textPath>
                </text>
              </svg>
              <span className="absolute font-display text-xs italic text-amber-200">11–22</span>
            </div>

            {/* Active Dish Stage */}
            <AnimatePresence mode="wait">
              <motion.div
                key={currentItem.id}
                initial={{ opacity: 0, y: 10, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -8, scale: 0.97 }}
                transition={{ duration: 0.42, ease }}
                className="relative z-10 px-4 pt-2 pb-4"
              >
                <ProductStage
                  src={currentItem.image}
                  alt={currentItem.name}
                  className="mx-auto w-[86%] sm:w-[88%]"
                />
              </motion.div>
            </AnimatePresence>

            {/* Editorial Dish Caption & Switcher Card */}
            <div className="relative z-20 -mt-4 rounded-3xl border border-white/10 bg-[#1B1714]/90 p-4 sm:p-5 backdrop-blur-xl shadow-[0_24px_48px_-16px_rgba(0,0,0,0.7)]">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 font-mono text-[10px] tracking-[0.18em] text-amber-300/85">
                    <span>0{activeTab + 1} / 0{SHOWCASE_ITEMS.length}</span>
                    <span className="text-white/25">·</span>
                    <span className="uppercase">{currentItem.short}</span>
                  </div>
                  <h2 className="mt-1 display text-xl sm:text-2xl text-white truncate">
                    {currentItem.name}
                  </h2>
                  <p className="mt-1 font-body text-[12px] leading-snug text-white/55 line-clamp-1">
                    {currentItem.note}
                  </p>
                </div>

                <Link
                  to={`/menu#${currentItem.categoryHash}`}
                  className="shrink-0 flex flex-col items-end justify-center rounded-2xl border border-amber-400/25 bg-amber-400/10 px-3.5 py-2 text-right transition hover:bg-amber-400 hover:text-[#13100E] group"
                >
                  <span className="font-display text-lg leading-none text-amber-300 group-hover:text-[#13100E] tabular-nums">
                    {gbp(livePrice)}
                  </span>
                  <span className="mt-1 font-body text-[9px] font-semibold uppercase tracking-[0.16em] text-white/65 group-hover:text-[#13100E]">
                    Order →
                  </span>
                </Link>
              </div>

              {/* Clean Minimalist Category Switcher */}
              <div className="mt-4 grid grid-cols-4 gap-1.5 border-t border-white/[0.08] pt-3">
                {SHOWCASE_ITEMS.map((item, idx) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(idx)}
                    className={cx(
                      'rounded-full px-2 py-1.5 font-body text-[10px] font-semibold tracking-[0.06em] transition-all truncate',
                      activeTab === idx
                        ? 'bg-white text-[#13100E]'
                        : 'text-white/55 hover:bg-white/[0.06] hover:text-white',
                    )}
                  >
                    {item.short}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </motion.div>
      </div>

      {/* Quiet Editorial Marquee Strip */}
      <div className="relative border-t border-white/[0.08] bg-[#0D0B09] py-3.5 overflow-hidden">
        <div className="flex animate-marquee whitespace-nowrap gap-10 font-body text-[10px] font-medium uppercase tracking-[0.26em] text-white/60">
          {TICKER_ITEMS.concat(TICKER_ITEMS).map((item, idx) => (
            <span key={idx} className="flex items-center gap-10">
              <span>{item}</span>
              <span className="text-amber-400/50 text-[8px]" aria-hidden>◆</span>
            </span>
          ))}
        </div>
      </div>
    </section>
  )
}
