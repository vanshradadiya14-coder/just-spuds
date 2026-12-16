import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { motion, AnimatePresence } from 'framer-motion'
import Hero from '../components/Hero'
import Reveal from '../components/Reveal'
import SmartImage from '../components/SmartImage'
import ItemModal from '../components/ItemModal'
import ReorderWidget from '../components/ReorderWidget'
import { SITE, MAPS_SEARCH_URL } from '../data/site'
import { extrasFor, optionPrice, type CategoryId, type Product } from '../data/menu'
import { getOnlineProductById, getOnlineProducts, isProductSoldOut, subscribeMenu } from '../services/menuStore'
import { getMenuStockOverrides, isOptionSoldOut, subscribeStock } from '../services/orderStore'
import { useCart } from '../hooks/useCart'
import { useOpeningHours } from '../hooks/useOpeningHours'
import { useDocumentMeta } from '../hooks/useDocumentMeta'
import { cx, gbp } from '../utils/format'

const CRAVING_TABS: { id: CategoryId; label: string }[] = [
  { id: 'SPUDS', label: 'Fluffy Spuds' },
  { id: 'WRAPS', label: 'Toasted Wraps' },
  { id: 'RICE_BOXES', label: 'Rice Boxes' },
  { id: 'BAGUETTES', label: 'Baguettes' },
  { id: 'PANINIS', label: 'Paninis' },
  { id: 'SALADS', label: 'Salad Bowls' },
]

export default function HomePage() {
  const { add, applyPromo, open, lines } = useCart()
  const hours = useOpeningHours()

  const [products, setProducts] = useState<Product[]>(() => getOnlineProducts())
  const [stockMap, setStockMap] = useState<Record<string, boolean>>(() => getMenuStockOverrides())
  const [activeCat, setActiveCat] = useState<CategoryId>('SPUDS')
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null)
  const [copiedCode, setCopiedCode] = useState(false)

  // Live interactive spud studio right on the homepage
  const baseSpud = useMemo(
    () => getOnlineProductById('spud-just-a') || products.find((p) => p.category === 'SPUDS'),
    [products],
  )
  const studioExtras = useMemo(
    () => (baseSpud ? extrasFor(baseSpud).slice(0, 6) : []),
    [baseSpud],
  )
  const [pickedExtras, setPickedExtras] = useState<string[]>(['cheese', 'beans'])

  useEffect(() => {
    const unsubMenu = subscribeMenu(() => setProducts(getOnlineProducts()))
    const unsubStock = subscribeStock(setStockMap)
    return () => {
      unsubMenu()
      unsubStock()
    }
  }, [])

  useDocumentMeta({
    title: 'Crispy Skin, Fluffy Jacket Potatoes & Wraps in Aylesbury',
    description:
      'Order piping hot, fluffy British King Edward jacket potatoes, slow-cooked chilli, melted mature cheddar, and meal deals in Market Square, Aylesbury.',
  })

  const availableTabs = useMemo(
    () => CRAVING_TABS.filter((t) => products.some((p) => p.category === t.id)),
    [products],
  )

  const featuredItems = useMemo(
    () => products.filter((p) => p.category === activeCat).slice(0, 4),
    [products, activeCat],
  )

  const getCartQty = (productId: string) =>
    lines.filter((l) => l.productId === productId).reduce((sum, l) => sum + l.qty, 0)

  // Keep only extras that actually exist on baseSpud and are not sold out
  const validPickedExtras = useMemo(
    () => pickedExtras.filter((id) => studioExtras.some((e) => e.id === id) && !isOptionSoldOut('extra', id, stockMap)),
    [pickedExtras, studioExtras, stockMap],
  )

  const studioTotal = useMemo(() => {
    const basePrice = baseSpud?.price ?? 445
    return (
      basePrice +
      validPickedExtras.reduce((sum, id) => sum + optionPrice(id, baseSpud?.category || 'SPUDS'), 0)
    )
  }, [baseSpud, validPickedExtras])

  const toggleExtra = (id: string) => {
    setPickedExtras((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  const handleAddStudioSpud = () => {
    if (!baseSpud) return
    add(baseSpud, { extras: validPickedExtras, qty: 1 })
    open()
  }

  const copyOfferCode = () => {
    navigator.clipboard?.writeText(SITE.offer.code)
    setCopiedCode(true)
    setTimeout(() => setCopiedCode(false), 2000)
  }

  return (
    <div className="bg-[#FAF8F4] text-[#0E291E]">
      {/* CHAPTER 1: Full-Bleed Cinematic Photography Hero */}
      <Hero />

      {/* Returning Customer Quick Reorder */}
      <div className="mx-auto max-w-[1400px] px-4 sm:px-8 pt-6">
        <ReorderWidget />
      </div>

      {/* CHAPTER 2: Live 2-Tap "Fresh From the Oven" Interactive Menu Gallery */}
      <section className="py-16 sm:py-24">
        <div className="mx-auto max-w-[1400px] px-5 sm:px-8">
          <div className="flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
            <div>
              <p className="font-editorial text-[12px] font-bold uppercase tracking-[0.2em] text-[#1D5C3E]">
                Fresh From the Oven
              </p>
              <h2 className="mt-2 font-editorial text-[36px] sm:text-[54px] font-extrabold leading-[0.96] text-[#0E291E]">
                What are you{' '}
                <span className="font-serif-accent italic font-normal text-[#1D5C3E] text-[44px] sm:text-[64px]">
                  craving?
                </span>
              </h2>
            </div>

            <Link
              to="/menu"
              className="ul-draw self-start md:self-auto font-editorial text-[13px] font-bold text-[#0E291E] hover:text-[#1D5C3E] transition"
            >
              See full menu →
            </Link>
          </div>

          {/* Sleek Category Tabs */}
          <div className="no-scrollbar -mx-5 mt-8 flex items-center gap-2 overflow-x-auto px-5 sm:mx-0 sm:px-0">
            {availableTabs.map((tab) => {
              const active = activeCat === tab.id
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveCat(tab.id)}
                  className={cx(
                    'shrink-0 rounded-full px-5 py-2.5 font-editorial text-[13px] font-semibold transition-all duration-300',
                    active
                      ? 'bg-[#0E291E] text-white shadow-sm'
                      : 'bg-white border border-[#0E291E]/10 text-[#4E5C55] hover:border-[#0E291E]/30 hover:text-[#0E291E]',
                  )}
                >
                  {tab.label}
                </button>
              )
            })}
          </div>

          {/* Borderless Gallery Dish Cards — 2-Tap Direct Order */}
          <div className="mt-8 grid grid-cols-2 gap-4 sm:gap-7 lg:grid-cols-4">
            {featuredItems.map((p) => {
              const cartQty = getCartQty(p.id)
              const soldOut = isProductSoldOut(p, stockMap)

              return (
                <div
                  key={p.id}
                  onClick={() => !soldOut && setSelectedProduct(p)}
                  className="group cursor-pointer flex flex-col"
                >
                  {/* Full-Bleed Photo Frame */}
                  <div className="relative aspect-[4/4.2] overflow-hidden rounded-[24px] sm:rounded-[28px] bg-[#EFECE5] shadow-[0_14px_34px_-18px_rgba(14,41,30,0.22)]">
                    <SmartImage
                      src={p.image}
                      alt={p.name}
                      fallbackLabel={p.name}
                      className="h-full w-full"
                      imgClassName="transition-transform duration-700 ease-cine group-hover:scale-[1.07]"
                      cover
                    />

                    {/* Subtle Top Corner Tag */}
                    {(p.vegetarian || cartQty > 0) && (
                      <div className="absolute top-3 left-3 flex items-center gap-1.5">
                        {p.vegetarian && (
                          <span className="rounded-full bg-white/95 px-2.5 py-1 font-editorial text-[10px] font-bold text-[#1D5C3E] shadow-xs">
                            Veg
                          </span>
                        )}
                        {cartQty > 0 && (
                          <span className="rounded-full bg-[#0E291E] px-2.5 py-1 font-editorial text-[10px] font-bold text-[#F5C044] shadow-sm">
                            {cartQty} in bag
                          </span>
                        )}
                      </div>
                    )}

                    {/* Floating Quick-Add Circle */}
                    {soldOut ? (
                      <span className="absolute inset-0 flex items-center justify-center bg-black/55 font-editorial text-xs font-bold uppercase tracking-wider text-white">
                        Sold Out
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          setSelectedProduct(p)
                        }}
                        aria-label={`Customise and add ${p.name}`}
                        className="absolute bottom-3 right-3 grid h-10 w-10 place-items-center rounded-full bg-white text-[#0E291E] shadow-md transition-all duration-300 group-hover:bg-[#0E291E] group-hover:text-[#F5C044] group-hover:scale-105 active:scale-95"
                      >
                        <span className="text-lg font-bold leading-none">+</span>
                      </button>
                    )}
                  </div>

                  {/* Ultra-Clean Caption Below Photo */}
                  <div className="mt-3.5 px-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <h3 className="font-editorial text-[15px] sm:text-[17px] font-bold leading-snug text-[#0E291E] group-hover:text-[#1D5C3E] transition-colors">
                        {p.name}
                      </h3>
                      <span className="font-editorial text-[15px] font-extrabold text-[#0E291E] tabular-nums shrink-0">
                        {gbp(p.price)}
                      </span>
                    </div>
                    <p className="mt-1 font-editorial text-[12px] sm:text-[13px] leading-relaxed text-[#5A6560] line-clamp-2">
                      {p.description}
                    </p>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      </section>

      {/* CHAPTER 3: Creative Interactive "Build Your Fluffy Spud" Pavilion */}
      {baseSpud && (
        <section className="px-2 sm:px-3 py-6">
          <div className="on-dark mx-auto max-w-[1440px] overflow-hidden rounded-[28px] sm:rounded-[44px] bg-ink-stock text-white px-6 py-14 sm:px-12 sm:py-20 lg:px-16">
            <div className="mx-auto grid max-w-[1280px] items-center gap-12 lg:grid-cols-12 lg:gap-16">
              {/* Left: Studio Ceramic Bowl Visual + Live Animated Topping Stack */}
              <div className="lg:col-span-6">
                <div className="relative overflow-hidden rounded-[28px] bg-[#163829] aspect-[4/3.8] shadow-[0_32px_70px_-24px_rgba(0,0,0,0.5)]">
                  <SmartImage
                    src="/assets/food/spuds/chilli-con-carne.png"
                    alt="Custom Fluffy Jacket Potato"
                    className="h-full w-full"
                    cover
                  />
                  <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0E291E]/90 via-transparent to-black/10" />

                  {/* Animated Layer Stack */}
                  <div className="absolute bottom-5 left-5 right-5">
                    <p className="font-editorial text-[11px] font-bold uppercase tracking-[0.18em] text-[#F5C044] mb-2">
                      Your Live Spud Stack
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      <span className="rounded-full bg-white/20 px-3 py-1.5 font-editorial text-[11px] font-semibold text-white backdrop-blur-md">
                        Fluffy King Edward + Butter
                      </span>
                      <AnimatePresence>
                        {validPickedExtras.map((extId) => {
                          const opt = studioExtras.find((e) => e.id === extId)
                          if (!opt) return null
                          return (
                            <motion.span
                              key={extId}
                              initial={{ opacity: 0, scale: 0.85 }}
                              animate={{ opacity: 1, scale: 1 }}
                              exit={{ opacity: 0, scale: 0.85 }}
                              transition={{ duration: 0.2 }}
                              className="rounded-full bg-[#F5C044] px-3 py-1.5 font-editorial text-[11px] font-bold text-[#0E291E]"
                            >
                              + {opt.label}
                            </motion.span>
                          )
                        })}
                      </AnimatePresence>
                    </div>
                  </div>
                </div>
              </div>

              {/* Right: Clean Interactive 1-Tap Builder */}
              <Reveal className="lg:col-span-6">
                <p className="font-editorial text-[12px] font-bold uppercase tracking-[0.2em] text-[#F5C044]">
                  Crafted To Order
                </p>
                <h2 className="mt-3 font-editorial text-[38px] sm:text-[56px] font-extrabold leading-[0.95] text-white">
                  Build your{' '}
                  <span className="font-serif-accent italic font-normal text-[#F5C044] text-[46px] sm:text-[66px]">
                    fluffy spud.
                  </span>
                </h2>
                <p className="mt-4 max-w-md font-editorial text-[15px] leading-relaxed text-white/80">
                  Start with our oven-crisp, butter-whipped King Edward potato ({gbp(baseSpud.price)}) and tap your favourite fillings to order straight away.
                </p>

                {/* Live Topping Chips */}
                <div className="mt-7 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                  {studioExtras.map((opt) => {
                    const active = validPickedExtras.includes(opt.id)
                    const soldOut = isOptionSoldOut('extra', opt.id, stockMap)
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={soldOut}
                        onClick={() => toggleExtra(opt.id)}
                        className={cx(
                          'flex flex-col items-start justify-between rounded-2xl border p-3.5 text-left transition-all active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40',
                          active
                            ? 'border-[#F5C044] bg-[#F5C044] text-[#0E291E]'
                            : 'border-white/15 bg-white/5 text-white hover:border-white/35 hover:bg-white/10',
                        )}
                      >
                        <span className="font-editorial text-[12px] font-bold leading-snug">
                          {active ? '✓ ' : '+ '}{opt.label}
                        </span>
                        <span className={cx('mt-1 font-editorial text-[11px] font-semibold tabular-nums', active ? 'text-[#0E291E]/75' : 'text-[#F5C044]')}>
                          {soldOut ? 'Sold out' : `+${gbp(opt.price)}`}
                        </span>
                      </button>
                    )
                  })}
                </div>

                {/* Live Add-to-Bag CTA */}
                <div className="mt-8 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    disabled={isProductSoldOut(baseSpud, stockMap)}
                    onClick={handleAddStudioSpud}
                    className="rounded-full bg-[#F5C044] px-7 py-4 font-editorial text-[13px] font-bold text-[#0E291E] shadow-lg transition hover:bg-[#f7cc63] active:scale-[0.98] disabled:opacity-50"
                  >
                    Add This Spud · {gbp(studioTotal)} →
                  </button>
                  <Link
                    to="/build"
                    className="rounded-full border border-white/25 px-6 py-4 font-editorial text-[13px] font-semibold text-white transition hover:bg-white/10"
                  >
                    Full Builder (Salads &amp; Sauces)
                  </Link>
                </div>
              </Reveal>
            </div>
          </div>
        </section>
      )}

      {/* CHAPTER 4: Market Square Story + First-Visit Drink Gift */}
      <section className="py-16 sm:py-24">
        <div className="mx-auto max-w-[1400px] px-5 sm:px-8">
          <div className="grid gap-6 lg:grid-cols-12">
            {/* Left: Real Market Square Counter Story Card */}
            <div className="relative overflow-hidden rounded-[32px] bg-[#0E291E] lg:col-span-7 min-h-[420px] sm:min-h-[480px] flex flex-col justify-end">
              <SmartImage
                src="/assets/heritage/just-spuds-today.png"
                alt="Just Spuds counter in Aylesbury Market Square"
                className="absolute inset-0 h-full w-full"
                cover
              />
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0A1E15]/95 via-[#0A1E15]/30 to-transparent" />

              <div className="relative z-10 p-7 sm:p-10 text-white">
                <p className="font-editorial text-[11px] font-bold uppercase tracking-[0.2em] text-[#F5C044]">
                  Shop B, Brook House · {hours.week}
                </p>
                <h2 className="mt-2 font-editorial text-[32px] sm:text-[44px] font-extrabold leading-[0.98]">
                  Baked fresh daily on{' '}
                  <span className="font-serif-accent italic font-normal text-[#F5C044] text-[38px] sm:text-[52px]">
                    Market Square.
                  </span>
                </h2>
                <p className="mt-3 max-w-lg font-editorial text-[14px] leading-relaxed text-white/85">
                  Carrying on Britain&rsquo;s 1851 street-food tradition with 100% British King Edward potatoes roasted in small batches every 20–30 minutes.
                </p>
                <div className="mt-6 flex flex-wrap items-center gap-3">
                  <Link
                    to="/find-us"
                    className="rounded-full bg-white px-6 py-3 font-editorial text-[12px] font-bold text-[#0E291E] transition hover:bg-[#F5C044]"
                  >
                    Visit &amp; Hours →
                  </Link>
                  <Link
                    to="/story"
                    className="rounded-full border border-white/30 bg-black/25 px-5 py-3 font-editorial text-[12px] font-semibold text-white backdrop-blur-md transition hover:bg-white/15"
                  >
                    Our Story
                  </Link>
                  <a
                    href={MAPS_SEARCH_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-editorial text-[12px] font-semibold text-[#F5C044] underline underline-offset-4 hover:text-white ml-1"
                  >
                    Directions
                  </a>
                </div>
              </div>
            </div>

            {/* Right: Crisp First-Visit Complimentary Drink Card */}
            <div className="flex flex-col justify-between rounded-[32px] border border-[#0E291E]/10 bg-[#F3EFE6] p-7 sm:p-10 lg:col-span-5">
              <div>
                <span className="inline-block rounded-full bg-[#0E291E] px-3.5 py-1 font-editorial text-[11px] font-bold text-[#F5C044]">
                  First Visit Gift
                </span>
                <h2 className="mt-4 font-editorial text-[32px] sm:text-[42px] font-extrabold leading-[0.98] text-[#0E291E]">
                  Your first drink&rsquo;s{' '}
                  <span className="font-serif-accent italic font-normal text-[#1D5C3E] text-[38px] sm:text-[50px]">
                    on us.
                  </span>
                </h2>
                <p className="mt-3 font-editorial text-[14px] leading-relaxed text-[#4E5C55]">
                  Enjoy a complimentary barista coffee or thick shake with your first spud order online or at the counter.
                </p>
              </div>

              {/* Clean Drink Pair Preview */}
              <div className="my-7 grid grid-cols-2 gap-3.5">
                <div className="aspect-square overflow-hidden rounded-2xl bg-white p-4 shadow-xs border border-[#0E291E]/5">
                  <SmartImage
                    src="/assets/drinks/coffee/coffee-promo.png"
                    alt="Barista Coffee"
                    className="h-full w-full"
                    cover={false}
                  />
                </div>
                <div className="aspect-square overflow-hidden rounded-2xl bg-white p-4 shadow-xs border border-[#0E291E]/5">
                  <SmartImage
                    src="/assets/drinks/thick-shake/shake-promo.png"
                    alt="Thick Shake"
                    className="h-full w-full"
                    cover={false}
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    applyPromo(SITE.offer.code)
                    open()
                  }}
                  className="flex-1 rounded-full bg-[#0E291E] px-6 py-3.5 font-editorial text-[12px] font-bold text-white transition hover:bg-[#183D2E] active:scale-[0.98]"
                >
                  Apply &amp; Order →
                </button>
                <button
                  type="button"
                  onClick={copyOfferCode}
                  className="rounded-full border border-[#0E291E]/15 bg-white px-5 py-3.5 font-mono text-xs font-bold tracking-[0.16em] text-[#0E291E] hover:border-[#0E291E] transition"
                >
                  {copiedCode ? '✓ COPIED' : SITE.offer.code}
                </button>
              </div>
            </div>
          </div>

          {/* Minimal 3-Fact Kitchen Promise Bar */}
          <div className="mt-10 grid gap-6 border-t border-[#0E291E]/10 pt-10 sm:grid-cols-3">
            <div>
              <p className="font-editorial text-2xl sm:text-3xl font-extrabold text-[#0E291E]">100% British</p>
              <p className="mt-1 font-editorial text-[13px] text-[#5A6560]">
                Grade-A King Edward &amp; Maris Piper potatoes sourced from British farms.
              </p>
            </div>
            <div>
              <p className="font-editorial text-2xl sm:text-3xl font-extrabold text-[#0E291E]">Every 20–30 min</p>
              <p className="mt-1 font-editorial text-[13px] text-[#5A6560]">
                Continuous small-batch oven cycles so every jacket arrives piping hot and crisp.
              </p>
            </div>
            <div>
              <p className="font-editorial text-2xl sm:text-3xl font-extrabold text-[#0E291E]">Topped Your Way</p>
              <p className="mt-1 font-editorial text-[13px] text-[#5A6560]">
                Freshly grated mature cheeses, slow-cooked fillings, crisp salads &amp; free sauces.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Instant Dish Customizer right from Homepage */}
      <ItemModal
        product={selectedProduct}
        isOpen={Boolean(selectedProduct)}
        onClose={() => setSelectedProduct(null)}
      />
    </div>
  )
}
