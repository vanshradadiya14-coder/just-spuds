import { useEffect, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { Link } from 'react-router-dom'
import SmartImage from './SmartImage'
import { getOnlineProductById, subscribeMenu } from '../services/menuStore'
import { useCart } from '../hooks/useCart'
import { useOpeningHours } from '../hooks/useOpeningHours'
import { gbp, cx } from '../utils/format'

interface HeroScene {
  id: string
  productId?: string
  shortLabel: string
  titleTop: string
  titleItalic: string
  subtitle: string
  image: string
  fallbackPrice?: number
  linkTo: string
}

const SCENES: HeroScene[] = [
  {
    id: 'classic',
    productId: 'spud-great-british',
    shortLabel: 'Great British Classic',
    titleTop: 'Crispy skin.',
    titleItalic: 'Fluffy potato.',
    subtitle: 'Grade-A British King Edwards baked fresh every hour in Market Square — split steaming hot and loaded your way.',
    image: '/assets/food/spuds/great-british-classic.png',
    fallbackPrice: 695,
    linkTo: '/menu#SPUDS',
  },
  {
    id: 'spud-father',
    productId: 'spud-father',
    shortLabel: 'The Spud Father',
    titleTop: 'Golden melt.',
    titleItalic: 'Loaded high.',
    subtitle: 'Whipped with butter, piled with melted mature cheddar, crisp house slaw, and our golden signature dressing.',
    image: '/assets/food/spuds/spud-father.png',
    fallbackPrice: 695,
    linkTo: '/menu#SPUDS',
  },
  {
    id: 'panini',
    productId: 'panini-pulled-chicken',
    shortLabel: 'Pressed Paninis',
    titleTop: 'Hot pressed.',
    titleItalic: 'Fresh to order.',
    subtitle: 'Sourdough ciabatta paninis, crusty flour-dusted baguettes, wraps, and crisp market salads made fresh all day.',
    image: '/assets/food/panini/panini-feature.png',
    fallbackPrice: 395,
    linkTo: '/menu#PANINIS',
  },
]

export default function Hero() {
  const [active, setActive] = useState(0)
  const [, setTick] = useState(0)
  useEffect(() => subscribeMenu(() => setTick((n) => n + 1)), [])

  // Gentle auto-advance every 9s; resets cleanly whenever the user picks a scene
  useEffect(() => {
    const id = setInterval(() => setActive((i) => (i + 1) % SCENES.length), 9000)
    return () => clearInterval(id)
  }, [active])

  const scene = SCENES[active]
  const { fulfilment, setFulfilment, storeStatus } = useCart()
  const hours = useOpeningHours()

  return (
    <section id="top" className="px-2 pt-2 sm:px-3 sm:pt-3 bg-[#FAF8F4]">
      <div className="on-dark relative min-h-[88svh] sm:min-h-[93svh] w-full overflow-hidden rounded-[28px] sm:rounded-[40px] bg-[#0E291E] text-white flex flex-col justify-end">
        {/* Full-Bleed Edge-to-Edge Steaming Photography */}
        <AnimatePresence mode="sync">
          <motion.div
            key={scene.id}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.75, ease: [0.16, 1, 0.3, 1] }}
            className="absolute inset-0"
          >
            <div className="h-full w-full animate-hero-zoom">
              <SmartImage
                src={scene.image}
                alt={scene.shortLabel}
                className="h-full w-full"
                cover
                eager
              />
            </div>
          </motion.div>
        </AnimatePresence>

        {/* Natural Cinematic Scrim — keeps center food vivid while guaranteeing crisp legible text */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'linear-gradient(180deg, rgba(10,22,16,0.45) 0%, rgba(10,22,16,0.12) 38%, rgba(10,22,16,0.58) 72%, rgba(10,22,16,0.88) 100%)',
          }}
        />
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 hidden lg:block"
          style={{
            background:
              'linear-gradient(90deg, rgba(10,22,16,0.72) 0%, rgba(10,22,16,0.28) 48%, rgba(10,22,16,0.08) 100%)',
          }}
        />

        {/* Bottom-Anchored Editorial Composition */}
        <div className="relative z-10 mx-auto w-full max-w-[1400px] px-5 pb-7 pt-32 sm:px-10 sm:pb-12">
          <div className="flex flex-col gap-8 lg:flex-row lg:items-end lg:justify-between">
            {/* Left: Sculptural Headline & Simple Action Bar */}
            <div className="max-w-2xl">
              {/* Live Open Status & Location Pill */}
              <div className="inline-flex flex-wrap items-center gap-2.5 rounded-full border border-white/20 bg-black/30 px-4 py-1.5 backdrop-blur-md">
                <span
                  className={cx(
                    'h-2 w-2 rounded-full',
                    storeStatus.isOpen ? 'bg-emerald-400 animate-pulse' : 'bg-[#F5C044]',
                  )}
                />
                <span className="font-editorial text-[12px] font-semibold text-white">
                  {storeStatus.isOpen ? `Open now · ${hours.today}` : `Opens ${storeStatus.opensTodayAt}`}
                </span>
                <span className="text-white/40">·</span>
                <span className="font-editorial text-[12px] text-white/80">
                  Market Square, Aylesbury
                </span>
              </div>

              {/* Bold Modern Sans + High-Fashion Italic Serif */}
              <h1 className="mt-5 leading-[0.94]">
                <span className="block font-editorial text-[48px] font-extrabold text-white sm:text-[76px] lg:text-[90px]">
                  {scene.titleTop}
                </span>
                <span className="block font-serif-accent italic text-[58px] text-[#F5C044] sm:text-[92px] lg:text-[108px] -mt-1 sm:-mt-2">
                  {scene.titleItalic}
                </span>
              </h1>

              <p className="mt-4 max-w-lg font-editorial text-[15px] sm:text-[17px] leading-relaxed text-white/85 font-normal">
                {scene.subtitle}
              </p>

              {/* Simple High-Impact Actions + Inline Pick Up / Delivery Switch */}
              <div className="mt-7 flex flex-wrap items-center gap-3">
                <Link
                  to="/menu"
                  className="group inline-flex items-center gap-2.5 rounded-full bg-[#F5C044] px-7 py-3.5 sm:px-8 sm:py-4 font-editorial text-[13px] font-bold text-[#0E291E] shadow-lg transition hover:bg-[#f7cc63] active:scale-[0.98]"
                >
                  <span>Order Now</span>
                  <span className="transition-transform duration-300 group-hover:translate-x-1">→</span>
                </Link>

                <Link
                  to="/build"
                  className="inline-flex items-center gap-2 rounded-full border border-white/30 bg-white/10 px-6 py-3.5 sm:px-7 sm:py-4 font-editorial text-[13px] font-semibold text-white backdrop-blur-md transition hover:bg-white/20 active:scale-[0.98]"
                >
                  Build Your Spud
                </Link>

                {/* Clean Inline Pick Up / Delivery Glass Pill */}
                <div className="inline-flex items-center rounded-full border border-white/20 bg-black/35 p-1 backdrop-blur-md">
                  <button
                    type="button"
                    onClick={() => setFulfilment('pickup')}
                    className={cx(
                      'rounded-full px-3.5 py-2 font-editorial text-[12px] font-semibold transition',
                      fulfilment === 'pickup' ? 'bg-white text-[#0E291E]' : 'text-white/80 hover:text-white',
                    )}
                  >
                    Pick Up · 15m
                  </button>
                  <button
                    type="button"
                    onClick={() => setFulfilment('delivery')}
                    className={cx(
                      'rounded-full px-3.5 py-2 font-editorial text-[12px] font-semibold transition',
                      fulfilment === 'delivery' ? 'bg-white text-[#0E291E]' : 'text-white/80 hover:text-white',
                    )}
                  >
                    Delivery · 30m
                  </button>
                </div>
              </div>
            </div>

            {/* Right: Interactive Cinematic Thumbnail Filmstrip */}
            <div className="flex items-center gap-2.5 sm:gap-3 overflow-x-auto no-scrollbar pb-1 lg:pb-0">
              {SCENES.map((s, idx) => {
                const isSelected = idx === active
                const livePrice = s.productId
                  ? (getOnlineProductById(s.productId)?.price ?? s.fallbackPrice)
                  : s.fallbackPrice
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setActive(idx)}
                    className={cx(
                      'group relative flex shrink-0 items-center gap-3 rounded-2xl border p-2 pr-4 text-left backdrop-blur-xl transition-all duration-300',
                      isSelected
                        ? 'border-[#F5C044] bg-black/55 shadow-lg'
                        : 'border-white/15 bg-black/30 opacity-80 hover:opacity-100 hover:border-white/35',
                    )}
                  >
                    <div className="h-12 w-12 sm:h-14 sm:w-14 shrink-0 overflow-hidden rounded-xl bg-black/40">
                      <SmartImage src={s.image} alt={s.shortLabel} className="h-full w-full" cover eager />
                    </div>
                    <div className="leading-tight">
                      <p className="font-editorial text-[12px] font-bold text-white whitespace-nowrap">
                        {s.shortLabel}
                      </p>
                      {livePrice && (
                        <p className="mt-1 font-editorial text-[12px] font-semibold text-[#F5C044] tabular-nums">
                          {gbp(livePrice)}
                        </p>
                      )}
                    </div>
                  </button>
                )
              })}
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
