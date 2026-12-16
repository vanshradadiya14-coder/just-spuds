import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { motion, AnimatePresence } from 'framer-motion'
import Reveal from '../components/Reveal'
import RevealImage from '../components/RevealImage'
import PageHeader from '../components/PageHeader'
import ItemModal from '../components/ItemModal'
import Builder from '../components/Builder'
import FulfillmentSwitcher from '../components/FulfillmentSwitcher'
import ReorderWidget from '../components/ReorderWidget'
import AllergenMatrixModal from '../components/AllergenMatrixModal'
import {
  ALLERGY_NOTICE, MEAL_DEAL, type CategoryId, type Product,
} from '../data/menu'
import { getOnlineProducts, isProductSoldOut, subscribeMenu, getCategories } from '../services/menuStore'
import { SITE } from '../data/site'
import { useCart } from '../hooks/useCart'
import { cx, gbp } from '../utils/format'
import { isGlutenFreeChoice } from '../utils/allergens'
import { getMenuStockOverrides, subscribeStock } from '../services/orderStore'
import { useDocumentMeta } from '../hooks/useDocumentMeta'

const VISUAL: CategoryId[] = ['SPUDS', 'WRAPS', 'RICE_BOXES', 'BAGUETTES', 'PANINIS', 'SALADS']

const FILTER_TAGS = [
  { id: 'all', label: 'All' },
  { id: 'veg', label: 'Vegetarian' },
  { id: 'gf', label: 'Gluten-Free' },
  { id: 'protein', label: 'High Protein' },
  { id: 'lowcal', label: 'Under 500 kcal' },
  { id: 'budget', label: 'Under £5' },
  { id: 'popular', label: 'Popular' },
]

export default function MenuPage() {
  const { search: urlSearch, hash } = useLocation()
  const [isBuilderOpen, setIsBuilderOpen] = useState(() => new URLSearchParams(urlSearch).get('view') === 'build')
  const [isAllergenModalOpen, setIsAllergenModalOpen] = useState(false)
  const [products, setProducts] = useState<Product[]>(() => getOnlineProducts())
  const activeCategories = getCategories().filter((c) => products.some((p) => p.category === c.id))

  useDocumentMeta({
    title: 'Full Menu — Fluffy Jacket Potatoes, Wraps, Rice Boxes & Paninis',
    description:
      'Browse our complete Aylesbury menu with live calorie counts, allergen filters, vegetarian & gluten-free options. Customise your potato or upgrade to a meal deal.',
  })

  const [activeCategory, setActiveCategory] = useState<CategoryId | 'ALL'>('ALL')
  const [search, setSearch] = useState('')
  const [activeFilter, setActiveFilter] = useState('all')
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null)
  const { fulfilment, lines } = useCart()

  useEffect(() => {
    const params = new URLSearchParams(urlSearch)
    if (params.get('view') === 'build') setIsBuilderOpen(true)
    if (hash) {
      const targetId = hash.replace('#', '')
      const el = document.getElementById(targetId)
      if (el) {
        requestAnimationFrame(() => el.scrollIntoView({ behavior: 'smooth', block: 'start' }))
      }
    }
  }, [urlSearch, hash])

  const getItemCartCount = (productId: string) =>
    lines.filter((l) => l.productId === productId).reduce((sum, l) => sum + l.qty, 0)

  const listTopRef = useRef<HTMLDivElement>(null)
  const handleCategoryClick = (id: CategoryId | 'ALL') => {
    setActiveCategory(id)
    requestAnimationFrame(() => {
      if (id !== 'ALL') {
        document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
        return
      }
      const top = listTopRef.current
      if (top && top.getBoundingClientRect().top < 0) top.scrollIntoView({ behavior: 'smooth', block: 'start' })
    })
  }

  const [stockMap, setStockMap] = useState<Record<string, boolean>>(() => getMenuStockOverrides())

  useEffect(() => {
    const unsubMenu = subscribeMenu(() => setProducts(getOnlineProducts()))
    const unsubStock = subscribeStock(setStockMap)
    return () => {
      unsubMenu()
      unsubStock()
    }
  }, [])

  const filteredProducts = useMemo(() => {
    return products.filter((p) => {
      if (activeCategory !== 'ALL' && p.category !== activeCategory) return false

      if (search.trim()) {
        const q = search.toLowerCase()
        const matchName = p.name.toLowerCase().includes(q)
        const matchDesc = p.description.toLowerCase().includes(q)
        const matchTags = p.tags?.some((t) => t.toLowerCase().includes(q))
        if (!matchName && !matchDesc && !matchTags) return false
      }

      if (activeFilter === 'veg' && !p.vegetarian) return false
      if (activeFilter === 'gf' && !isGlutenFreeChoice(p)) return false
      if (activeFilter === 'protein') {
        const protNum = parseInt(p.protein?.replace(/\D/g, '') ?? '0', 10)
        if (protNum < 24) return false
      }
      if (activeFilter === 'lowcal' && (p.calories ?? 999) > 500) return false
      if (activeFilter === 'budget' && p.price > 500) return false
      if (activeFilter === 'popular' && !p.popular && p.category !== 'SPUDS') return false

      return true
    })
  }, [products, activeCategory, search, activeFilter])

  return (
    <div className="bg-[#FAF8F4] text-[#0E291E]">
      <PageHeader
        eyebrow={fulfilment === 'delivery' ? 'Local Delivery · Aylesbury' : 'Store Pick Up · Market Square'}
        title="Our menu"
        titleItalic="baked fluffy daily"
        blurb="British King Edward spuds, toasted wraps, fragrant rice boxes, pressed paninis, crusty baguettes and crisp salads."
        badge="Fresh Hourly · 180°C Oven"
        backdropImage="/assets/food/spuds/great-british-classic.png"
        showcaseImages={{
          main: {
            src: '/assets/food/spuds/great-british-classic.png',
            alt: 'The Great British Classic Fluffy Jacket Potato',
            label: 'Fluffy King Edward Spuds',
            sub: 'Crispy skin · Loaded warm',
          },
          topRight: {
            src: '/assets/food/wraps/chicken-periperi-tikka-wrap.png',
            alt: 'Toasted Peri-Peri Chicken Wrap',
          },
          bottomLeft: {
            src: '/assets/food/panini/panini-feature.png',
            alt: 'Hot Pressed Sourdough Paninis',
          },
        }}
        compact
      >
        <div id="fulfillment-switcher" className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex-1 max-w-3xl">
            <FulfillmentSwitcher tone="dark" />
          </div>

          <button
            type="button"
            onClick={() => setIsBuilderOpen((prev) => !prev)}
            className={cx(
              'inline-flex items-center justify-between lg:justify-center gap-3 rounded-full px-6 py-3.5 font-editorial text-[13px] font-extrabold transition active:scale-[0.98] shadow-lg',
              isBuilderOpen
                ? 'bg-white text-[#0E291E] hover:bg-[#FAF8F4]'
                : 'bg-[#F5C044] text-[#0E291E] hover:bg-[#f7cc63]',
            )}
          >
            <span>{isBuilderOpen ? 'Close Spud Builder' : 'Build Your Own Spud'}</span>
            <span className="text-xs">{isBuilderOpen ? '▲' : '→'}</span>
          </button>
        </div>
      </PageHeader>

      {/* Returning Customer Reorder */}
      <div className="mx-auto max-w-[1400px] px-4 sm:px-8 [&:not(:empty)]:pt-4">
        <ReorderWidget />
      </div>

      {/* Collapsible Custom Spud Builder */}
      <AnimatePresence>
        {isBuilderOpen && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.38, ease: [0.16, 1, 0.3, 1] }}
            className="overflow-hidden border-y border-[#0E291E]/10"
          >
            <Builder embedded />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Catalog */}
      <div ref={listTopRef}>
        {/* Search & Dietary Filter Bar */}
        <div className="border-t border-[#0E291E]/[0.07] bg-[#FAF8F4]">
          <div className="mx-auto max-w-[1400px] px-4 py-4 sm:px-8">
            <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
              <div className="relative flex-1 max-w-sm">
                <svg className="absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 text-[#5A6560]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <circle cx="11" cy="11" r="7.5" />
                  <path d="m20 20-3.8-3.8" />
                </svg>
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search spuds, fillings, wraps..."
                  aria-label="Search menu items"
                  className="w-full rounded-full border border-[#0E291E]/15 bg-white py-2.5 pl-11 pr-9 font-editorial text-[13px] text-[#0E291E] placeholder:text-[#5A6560] focus:border-[#1D5C3E] focus:outline-none"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs text-[#5A6560] hover:text-[#0E291E]"
                    aria-label="Clear search"
                  >
                    ✕
                  </button>
                )}
              </div>

              <div className="no-scrollbar -mx-4 flex items-center gap-1.5 overflow-x-auto px-4 sm:mx-0 sm:px-0">
                {FILTER_TAGS.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setActiveFilter(f.id)}
                    className={cx(
                      'shrink-0 rounded-full px-4 py-2 font-editorial text-[12px] font-semibold transition-all',
                      activeFilter === f.id
                        ? 'bg-[#0E291E] text-white'
                        : 'border border-[#0E291E]/10 bg-white text-[#4E5C55] hover:border-[#0E291E]/30 hover:text-[#0E291E]',
                    )}
                  >
                    {f.label}
                  </button>
                ))}

                <button
                  type="button"
                  onClick={() => setIsAllergenModalOpen(true)}
                  className="shrink-0 rounded-full border border-[#1D5C3E]/25 bg-[#EAF3EE] px-4 py-2 font-editorial text-[12px] font-bold text-[#0E291E] transition hover:bg-[#DDECE4]"
                  title="View Natasha's Law 14 UK Food Allergens Matrix"
                >
                  Allergens
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Sticky Minimalist Category Pill Rail */}
        <div className="sticky top-[var(--header-h)] z-30 border-y border-[#0E291E]/[0.08] bg-[#FAF8F4]/95 backdrop-blur-xl">
          <div className="mx-auto max-w-[1400px] px-4 sm:px-8">
            <div className="no-scrollbar -mx-4 flex items-center gap-1.5 overflow-x-auto px-4 py-2.5 sm:mx-0 sm:px-0">
              <button
                type="button"
                onClick={() => handleCategoryClick('ALL')}
                className={cx(
                  'shrink-0 rounded-full px-4 py-2 font-editorial text-[12px] font-bold transition-all',
                  activeCategory === 'ALL'
                    ? 'bg-[#0E291E] text-[#F5C044]'
                    : 'text-[#4E5C55] hover:bg-white hover:text-[#0E291E]',
                )}
              >
                All
              </button>
              {activeCategories.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => handleCategoryClick(c.id)}
                  className={cx(
                    'shrink-0 rounded-full px-4 py-2 font-editorial text-[12px] font-bold transition-all',
                    activeCategory === c.id
                      ? 'bg-[#0E291E] text-[#F5C044]'
                      : 'text-[#4E5C55] hover:bg-white hover:text-[#0E291E]',
                  )}
                >
                  {c.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Menu Sections */}
        <div className="pb-24 pt-8 sm:pt-12 sm:pb-32">
          <div className="mx-auto max-w-[1400px] space-y-14 px-4 sm:space-y-20 sm:px-8">
            {/* 3D Shaded Signature Meal Deal Banner */}
            <div className="showcase-3d-surface relative overflow-hidden flex flex-col gap-4 rounded-[28px] px-6 py-5 text-white sm:flex-row sm:items-center sm:justify-between sm:px-8">
              <div className="relative z-10 flex flex-wrap items-center gap-x-4 gap-y-2">
                <div className="hidden sm:flex items-center -space-x-2.5 shrink-0">
                  <div className="h-11 w-11 overflow-hidden rounded-xl border border-white/25 bg-[#163829] shadow-lg -rotate-6">
                    <RevealImage src="/assets/food/spuds/spud-father.png" alt="Loaded jacket spud" className="h-full w-full" cover />
                  </div>
                  <div className="h-11 w-11 overflow-hidden rounded-xl border border-white/25 bg-[#163829] shadow-lg rotate-6 p-1">
                    <RevealImage src="/assets/drinks/coca-cola.png" alt="Chilled drink can" className="h-full w-full" cover={false} />
                  </div>
                </div>
                <span className="rounded-full bg-[#F5C044] px-3 py-1 font-editorial text-[10px] font-extrabold uppercase tracking-[0.14em] text-[#0E291E]">
                  {MEAL_DEAL.saving}
                </span>
                <p className="font-editorial text-[17px] sm:text-[19px] font-bold text-white">
                  Make any main a Meal Deal{' '}
                  <span className="font-serif-accent italic font-normal text-[#F5C044] text-[22px]">
                    +{gbp(MEAL_DEAL.price)}
                  </span>
                </p>
                <span className="hidden lg:inline text-white/25">·</span>
                <p className="font-editorial text-[13px] text-white/80">
                  Add a chilled drink &amp; crisps or chocolate inside any dish.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setActiveCategory('ALL')
                  requestAnimationFrame(() => document.getElementById('SPUDS')?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
                }}
                className="relative z-10 self-start sm:self-auto shrink-0 rounded-full bg-white/15 border border-white/20 px-5 py-2.5 font-editorial text-[12px] font-bold text-white backdrop-blur-md transition hover:bg-[#F5C044] hover:border-[#F5C044] hover:text-[#0E291E]"
              >
                Choose a main ↓
              </button>
            </div>

            {/* Empty State */}
            {filteredProducts.length === 0 && (
              <div className="rounded-[32px] border border-[#0E291E]/10 bg-white py-20 px-6 text-center">
                <p className="font-editorial text-2xl sm:text-3xl font-extrabold text-[#0E291E]">
                  No dishes match that filter
                </p>
                <p className="mt-2 font-editorial text-sm text-[#4E5C55]">
                  Try clearing your search or dietary tags to see the full counter.
                </p>
                <button
                  type="button"
                  onClick={() => { setSearch(''); setActiveFilter('all'); setActiveCategory('ALL') }}
                  className="mt-6 rounded-full bg-[#0E291E] px-7 py-3.5 font-editorial text-[13px] font-bold text-white hover:bg-[#183D2E]"
                >
                  Reset Filters
                </button>
              </div>
            )}

            {/* Category Lists */}
            {activeCategories.map((cat) => {
              const items = filteredProducts.filter((p) => p.category === cat.id)
              if (!items.length) return null
              const visual = VISUAL.includes(cat.id)

              return (
                <section key={cat.id} id={cat.id} className="scroll-mt-[calc(var(--header-h)+72px)]">
                  <Reveal>
                    <div className="flex items-end justify-between gap-6 border-b border-[#0E291E]/10 pb-4">
                      <div>
                        <h2 className="font-editorial text-[28px] sm:text-[38px] font-extrabold tracking-[-0.03em] text-[#0E291E]">
                          {cat.label}
                        </h2>
                        {cat.blurb && (
                          <p className="mt-1 font-editorial text-[13px] text-[#4E5C55]">{cat.blurb}</p>
                        )}
                      </div>
                      <span className="hidden font-editorial text-[12px] font-semibold text-[#5A6560] sm:block">
                        {items.length} {items.length === 1 ? 'dish' : 'dishes'}
                      </span>
                    </div>
                  </Reveal>

                  {visual ? (
                    <div className="mt-7">
                      {/* Mobile Clean Horizontal Cards */}
                      <div className="space-y-3 sm:hidden">
                        {items.map((p) => {
                          const cartQty = getItemCartCount(p.id)
                          const soldOut = isProductSoldOut(p, stockMap)

                          return (
                            <div
                              key={p.id}
                              onClick={() => setSelectedProduct(p)}
                              className="editorial-card relative flex items-center justify-between gap-3.5 rounded-[22px] p-3.5 active:scale-[0.99] cursor-pointer"
                            >
                              <div className="flex-1 min-w-0 pr-1">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <h3 className="font-editorial text-[16px] font-bold text-[#0E291E] leading-snug">
                                    {p.name}
                                  </h3>
                                  {p.popular && (
                                    <span className="rounded-full bg-[#F5C044]/30 px-2 py-0.5 font-editorial text-[10px] font-bold text-[#0E291E]">
                                      Popular
                                    </span>
                                  )}
                                </div>

                                <p className="mt-1 font-editorial text-[12px] text-[#4E5C55] line-clamp-2 leading-relaxed">
                                  {p.description}
                                </p>

                                <div className="mt-2.5 flex items-center gap-2 flex-wrap">
                                  <span className="font-editorial text-[15px] font-extrabold text-[#0E291E] tabular-nums">
                                    {gbp(p.price)}
                                  </span>
                                  {p.vegetarian && (
                                    <span className="rounded-full bg-[#EAF3EE] px-2 py-0.5 text-[10px] font-bold text-[#1D5C3E]">
                                      V
                                    </span>
                                  )}
                                  {isGlutenFreeChoice(p) && (
                                    <span className="rounded-full bg-[#F5C044]/25 px-2 py-0.5 text-[10px] font-bold text-[#0E291E]">
                                      GF
                                    </span>
                                  )}
                                  {p.calories && (
                                    <span className="text-[11px] text-[#5A6560]">
                                      {p.calories} kcal
                                    </span>
                                  )}
                                  {cartQty > 0 && (
                                    <span className="rounded-full bg-[#0E291E] px-2.5 py-0.5 font-editorial text-[10px] font-bold text-[#F5C044]">
                                      {cartQty} in bag
                                    </span>
                                  )}
                                </div>
                              </div>

                              <div className="relative h-24 w-24 shrink-0 overflow-hidden rounded-[18px] bg-[#F2EFE8]">
                                <RevealImage
                                  src={p.image}
                                  alt={p.name}
                                  fallbackLabel={p.name}
                                  className="h-full w-full"
                                  cover
                                />
                                {soldOut ? (
                                  <span className="absolute inset-0 bg-[#0E291E]/80 flex items-center justify-center text-[10px] font-bold uppercase tracking-wider text-white text-center p-1">
                                    Sold Out
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      setSelectedProduct(p)
                                    }}
                                    className="absolute bottom-1.5 right-1.5 grid h-8 w-8 place-items-center rounded-full bg-white text-[#0E291E] shadow-md text-base font-bold active:scale-90 transition"
                                    aria-label={`Customise and add ${p.name}`}
                                  >
                                    +
                                  </button>
                                )}
                              </div>
                            </div>
                          )
                        })}
                      </div>

                      {/* Desktop Borderless Gallery Grid (mirrors HomePage aesthetic) */}
                      <ul className="hidden sm:grid gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-4">
                        {items.map((p, i) => {
                          const cartQty = getItemCartCount(p.id)
                          const soldOut = isProductSoldOut(p, stockMap)

                          return (
                            <li key={p.id}>
                              <div
                                onClick={() => setSelectedProduct(p)}
                                className="group cursor-pointer flex h-full flex-col"
                              >
                                <div className="relative aspect-[4/3] overflow-hidden rounded-[26px] bg-[#EAE6DC] shadow-[0_14px_34px_-16px_rgba(14,41,30,0.22)]">
                                  <RevealImage
                                    src={p.image}
                                    alt={p.name}
                                    fallbackLabel={p.name}
                                    className="h-full w-full"
                                    imgClassName="transition-transform duration-[800ms] ease-cine group-hover:scale-[1.06]"
                                    cover
                                    delay={(i % 4) * 0.04}
                                  />

                                  {/* Subtle Top Badges */}
                                  <div className="absolute top-3 left-3 flex items-center gap-1.5">
                                    {p.vegetarian && (
                                      <span className="rounded-full bg-white/95 px-2.5 py-1 font-editorial text-[10px] font-bold text-[#1D5C3E] shadow-xs">
                                        Veg
                                      </span>
                                    )}
                                    {isGlutenFreeChoice(p) && (
                                      <span className="rounded-full bg-white/95 px-2.5 py-1 font-editorial text-[10px] font-bold text-[#0E291E] shadow-xs">
                                        GF
                                      </span>
                                    )}
                                  </div>

                                  {cartQty > 0 && (
                                    <span className="absolute top-3 right-3 rounded-full bg-[#0E291E] px-2.5 py-1 font-editorial text-[10px] font-bold text-[#F5C044] shadow-sm">
                                      {cartQty} in bag
                                    </span>
                                  )}

                                  {/* Floating Corner Quick-Add Circle */}
                                  {soldOut ? (
                                    <span className="absolute inset-0 bg-[#0E291E]/75 flex items-center justify-center font-editorial text-xs font-bold uppercase tracking-[0.16em] text-white">
                                      Sold Out Today
                                    </span>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation()
                                        setSelectedProduct(p)
                                      }}
                                      className="absolute bottom-3 right-3 grid h-10 w-10 place-items-center rounded-full bg-white text-[#0E291E] shadow-lg transition-all duration-300 group-hover:bg-[#0E291E] group-hover:text-[#F5C044] group-hover:scale-105 active:scale-95"
                                      aria-label={`Customise ${p.name}`}
                                    >
                                      <span className="text-lg font-bold leading-none">+</span>
                                    </button>
                                  )}
                                </div>

                                <div className="mt-3.5 px-1 flex-1 flex flex-col">
                                  <div className="flex items-baseline justify-between gap-2">
                                    <h3 className="font-editorial text-[18px] font-bold leading-snug text-[#0E291E] group-hover:text-[#1D5C3E] transition-colors">
                                      {p.name}
                                    </h3>
                                    <span className="font-editorial text-[16px] font-extrabold tabular-nums text-[#0E291E] shrink-0">
                                      {gbp(p.price)}
                                    </span>
                                  </div>
                                  <p className="mt-1 font-editorial text-[13px] leading-relaxed text-[#4E5C55] line-clamp-2">
                                    {p.description}
                                  </p>
                                  {p.calories && (
                                    <p className="mt-2 font-editorial text-[11px] font-medium text-[#5A6560]">
                                      {p.calories} kcal{p.protein ? ` · ${p.protein} protein` : ''}
                                    </p>
                                  )}
                                </div>
                              </div>
                            </li>
                          )
                        })}
                      </ul>
                    </div>
                  ) : (
                    /* Drinks & Snacks Clean Cafe Board List */
                    <ul className="mt-6 grid grid-cols-1 gap-3 sm:gap-x-10 sm:gap-y-2 sm:grid-cols-2">
                      {items.map((p, i) => {
                        const cartQty = getItemCartCount(p.id)
                        const soldOut = isProductSoldOut(p, stockMap)

                        return (
                          <Reveal as="li" key={p.id} delay={Math.min(i, 5)}>
                            <div
                              onClick={() => !soldOut && setSelectedProduct(p)}
                              className="cursor-pointer flex items-center justify-between gap-4 rounded-2xl border border-[#0E291E]/[0.08] bg-white px-4 py-3.5 transition hover:border-[#1D5C3E]/30 sm:rounded-xl sm:border-0 sm:border-b sm:bg-transparent sm:px-2 sm:hover:bg-white"
                            >
                              <div className="flex-1 min-w-0">
                                <div className="flex items-baseline flex-wrap gap-2">
                                  <span className="font-editorial text-[16px] font-bold text-[#0E291E]">
                                    {p.name}
                                  </span>
                                  {p.size && <span className="font-editorial text-[12px] text-[#5A6560]">{p.size}</span>}
                                  {cartQty > 0 && (
                                    <span className="rounded-full bg-[#0E291E] px-2 py-0.5 text-[10px] font-bold text-[#F5C044]">
                                      {cartQty} in bag
                                    </span>
                                  )}
                                </div>
                                {p.description && p.description.trim().toLowerCase() !== (p.size || '').trim().toLowerCase() && (
                                  <p className="font-editorial text-[12px] text-[#5A6560] truncate mt-0.5">{p.description}</p>
                                )}
                              </div>

                              <div className="flex items-center gap-3 shrink-0">
                                <span className="font-editorial text-[15px] font-extrabold tabular-nums text-[#0E291E]">
                                  {gbp(p.price)}
                                </span>
                                {soldOut ? (
                                  <span className="text-[11px] font-bold uppercase text-rose-700">Out</span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      setSelectedProduct(p)
                                    }}
                                    className="grid h-8 w-8 sm:h-auto sm:w-auto sm:px-4 sm:py-1.5 place-items-center rounded-full border border-[#0E291E]/15 bg-white text-[#0E291E] font-editorial text-[11px] font-bold transition hover:bg-[#0E291E] hover:border-[#0E291E] hover:text-[#F5C044] active:scale-95"
                                    aria-label={`Add ${p.name}`}
                                  >
                                    <span className="sm:hidden text-sm">+</span>
                                    <span className="hidden sm:inline">Add +</span>
                                  </button>
                                )}
                              </div>
                            </div>
                          </Reveal>
                        )
                      })}
                    </ul>
                  )}
                </section>
              )
            })}

            {/* Delivery Partners */}
            {SITE.deliveryPartners.length > 0 && (
              <div className="flex flex-col gap-4 rounded-[28px] border border-[#0E291E]/10 bg-white p-6 sm:flex-row sm:items-center sm:justify-between sm:p-7">
                <div>
                  <h3 className="font-editorial text-xl font-extrabold text-[#0E291E]">
                    Also available on delivery apps
                  </h3>
                  <p className="mt-1 font-editorial text-[13px] text-[#4E5C55]">
                    Order direct here, or find us on:
                  </p>
                </div>
                <div className="flex items-center gap-2 sm:min-w-[340px]">
                  {SITE.deliveryPartners.map((partner) => (
                    <a
                      key={partner.name}
                      href={partner.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex-1 rounded-full border border-[#0E291E]/15 bg-[#FAF8F4] py-2.5 text-center font-editorial text-[12px] font-bold text-[#0E291E] transition hover:border-[#0E291E] hover:bg-[#0E291E] hover:text-white"
                    >
                      {partner.name}
                    </a>
                  ))}
                </div>
              </div>
            )}

            {/* Allergy Notice */}
            <div className="rounded-2xl border border-[#0E291E]/[0.08] bg-[#F2EFE8]/80 px-6 py-4 text-center">
              <p className="font-editorial text-[12px] leading-relaxed text-[#4E5C55]">{ALLERGY_NOTICE}</p>
            </div>
          </div>
        </div>
      </div>

      <ItemModal
        product={selectedProduct}
        isOpen={Boolean(selectedProduct)}
        onClose={() => setSelectedProduct(null)}
      />

      <AllergenMatrixModal
        isOpen={isAllergenModalOpen}
        onClose={() => setIsAllergenModalOpen(false)}
      />
    </div>
  )
}
