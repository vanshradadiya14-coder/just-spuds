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
    title: 'Full Menu — Jacket Potatoes, Wraps, Rice Boxes & Paninis',
    description:
      'Browse our complete Aylesbury menu with live calorie counts, allergen filters, vegetarian & gluten-free options. Customise your potato or upgrade to a meal deal.',
  })

  const [activeCategory, setActiveCategory] = useState<CategoryId | 'ALL'>('ALL')
  const [search, setSearch] = useState('')
  const [activeFilter, setActiveFilter] = useState('all')
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null)
  const { fulfilment, lines } = useCart()

  // Respect ?view=build or #CATEGORY hash when navigating from Home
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
      if (activeFilter === 'gf' && !p.glutenFree) return false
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
    <>
      <PageHeader
        ghost="MENU"
        eyebrow={fulfilment === 'delivery' ? 'Local Delivery · Aylesbury' : 'Store Pick Up · Market Square'}
        title="The Counter"
        titleItalic="freshly baked to order"
        blurb="Piping hot British King Edward spuds, toasted sourdough paninis, crusty baguettes, wraps, and crisp market bowls."
        compactMobile
      />

      {/* Slim Fulfillment & Fast-Reorder Strip */}
      <div id="fulfillment-switcher" className="border-b border-[#101B2D]/[0.08] bg-[#F3EDE0]/65 py-4">
        <div className="mx-auto max-w-[1400px] px-4 sm:px-8 space-y-3">
          <ReorderWidget />
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex-1 max-w-3xl">
              <FulfillmentSwitcher />
            </div>

            {/* Compact Craft Your Own Spud Trigger */}
            <button
              type="button"
              onClick={() => setIsBuilderOpen((prev) => !prev)}
              className={cx(
                'inline-flex items-center justify-between lg:justify-center gap-3 rounded-2xl border px-5 py-3 font-body text-[11px] font-bold uppercase tracking-[0.16em] transition active:scale-[0.98]',
                isBuilderOpen
                  ? 'border-amber-500 bg-[#F4B43A] text-[#101B2D]'
                  : 'border-[#101B2D]/15 bg-[#101B2D] text-white hover:bg-[#1B2C47]',
              )}
            >
              <span>{isBuilderOpen ? 'Close Spud Builder' : 'Craft Your Own Spud'}</span>
              <span className={cx('text-xs transition-transform', isBuilderOpen ? 'rotate-180' : '')}>
                {isBuilderOpen ? '▲' : '→'}
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Collapsible Custom Spud Builder */}
      <AnimatePresence>
        {isBuilderOpen && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.38, ease: [0.16, 1, 0.3, 1] }}
            className="overflow-hidden border-b border-white/10"
          >
            <Builder embedded />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Catalog */}
      <div ref={listTopRef}>
        {/* Search & Dietary Filter Row */}
        <div className="bg-[#FBF8F1] border-b border-[#101B2D]/[0.06]">
          <div className="mx-auto max-w-[1400px] px-4 py-3.5 sm:px-8">
            <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
              <div className="relative flex-1 max-w-sm">
                <svg className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#5B6472]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="11" cy="11" r="7.5" />
                  <path d="m20 20-3.8-3.8" />
                </svg>
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search spuds, fillings, wraps..."
                  className="w-full rounded-full border border-[#101B2D]/15 bg-white py-2 pl-10 pr-8 font-body text-[13px] text-[#101B2D] placeholder:text-[#5B6472] focus:border-amber-600 focus:outline-none"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs text-[#5B6472] hover:text-[#101B2D]"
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
                      'shrink-0 rounded-full px-3.5 py-1.5 font-body text-[11px] font-medium transition-all',
                      activeFilter === f.id
                        ? 'bg-[#101B2D] text-white'
                        : 'border border-[#101B2D]/10 bg-white text-[#4A5568] hover:border-[#101B2D]/30 hover:text-[#101B2D]',
                    )}
                  >
                    {f.label}
                  </button>
                ))}

                <button
                  type="button"
                  onClick={() => setIsAllergenModalOpen(true)}
                  className="shrink-0 rounded-full border border-[#B96A09]/30 bg-amber-50 px-3.5 py-1.5 font-body text-[11px] font-semibold text-amber-900 transition hover:bg-amber-100"
                  title="View Natasha's Law 14 UK Food Allergens Matrix"
                >
                  Allergen Guide
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Sticky Minimalist Category Rail */}
        <div className="sticky top-[var(--header-h)] z-30 border-b border-[#101B2D]/10 bg-[#FBF8F1]/95 backdrop-blur-xl">
          <div className="mx-auto max-w-[1400px] px-4 sm:px-8">
            <div className="no-scrollbar -mx-4 flex items-center gap-1.5 overflow-x-auto px-4 py-2.5 sm:mx-0 sm:px-0">
              <button
                type="button"
                onClick={() => handleCategoryClick('ALL')}
                className={cx(
                  'shrink-0 rounded-full px-4 py-1.5 font-body text-[11px] font-semibold uppercase tracking-[0.14em] transition-all',
                  activeCategory === 'ALL'
                    ? 'bg-[#F4B43A] text-[#101B2D]'
                    : 'text-[#4A5568] hover:bg-white hover:text-[#101B2D]',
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
                    'shrink-0 rounded-full px-4 py-1.5 font-body text-[11px] font-semibold uppercase tracking-[0.14em] transition-all',
                    activeCategory === c.id
                      ? 'bg-[#F4B43A] text-[#101B2D]'
                      : 'text-[#4A5568] hover:bg-white hover:text-[#101B2D]',
                  )}
                >
                  {c.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Menu Sections */}
        <div className="bg-[#FBF8F1] pb-24 pt-7 sm:pt-12 sm:pb-32">
          <div className="mx-auto max-w-[1400px] space-y-12 px-4 sm:space-y-16 sm:px-8">
            {/* Refined Meal Deal Callout Strip */}
            <div className="flex flex-col gap-3 rounded-2xl border border-[#101B2D]/10 bg-white px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-7">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="rounded-full bg-[#F4B43A]/25 px-2.5 py-0.5 font-body text-[10px] font-bold uppercase tracking-[0.16em] text-amber-900">
                  {MEAL_DEAL.saving}
                </span>
                <p className="font-display text-lg text-[#101B2D]">
                  Make any main a Meal Deal <span className="text-[#B96A09]">+{gbp(MEAL_DEAL.price)}</span>
                </p>
                <span className="hidden lg:inline text-[#101B2D]/20">·</span>
                <p className="font-body text-[12px] text-[#4A5568]">
                  Add a chilled drink &amp; crisps or chocolate inside any dish.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setActiveCategory('ALL')
                  requestAnimationFrame(() => document.getElementById('SPUDS')?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
                }}
                className="self-start sm:self-auto shrink-0 font-body text-[11px] font-semibold uppercase tracking-[0.16em] text-[#101B2D] underline underline-offset-4 hover:text-[#B96A09]"
              >
                Choose a main ↓
              </button>
            </div>

            {/* Empty State */}
            {filteredProducts.length === 0 && (
              <div className="rounded-3xl border border-[#101B2D]/10 bg-white py-20 px-6 text-center">
                <p className="display text-3xl text-[#101B2D]">No dishes match that filter</p>
                <p className="mt-2 font-body text-sm text-[#5B6472]">
                  Try clearing your search or dietary tags to see the full counter.
                </p>
                <button
                  type="button"
                  onClick={() => { setSearch(''); setActiveFilter('all'); setActiveCategory('ALL') }}
                  className="mt-6 rounded-full bg-[#101B2D] px-7 py-3 font-body text-[11px] font-semibold uppercase tracking-[0.16em] text-white hover:bg-[#1B2C47]"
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
                    <div className="flex items-end justify-between gap-6 border-b border-[#101B2D]/10 pb-4">
                      <div>
                        <h2 className="display text-[28px] sm:text-[38px] text-[#101B2D]">{cat.label}</h2>
                        {cat.blurb && (
                          <p className="mt-1 font-body text-[12px] sm:text-[13px] text-[#5B6472]">{cat.blurb}</p>
                        )}
                      </div>
                      <span className="hidden font-mono text-[11px] text-[#5B6472] sm:block">
                        {items.length} {items.length === 1 ? 'dish' : 'dishes'}
                      </span>
                    </div>
                  </Reveal>

                  {visual ? (
                    <div className="mt-6">
                      {/* Mobile Clean Horizontal List */}
                      <div className="space-y-3 sm:hidden">
                        {items.map((p) => {
                          const cartQty = getItemCartCount(p.id)
                          const soldOut = isProductSoldOut(p, stockMap)

                          return (
                            <div
                              key={p.id}
                              onClick={() => setSelectedProduct(p)}
                              className="editorial-card relative flex items-center justify-between gap-3.5 rounded-2xl p-3.5 active:scale-[0.99] cursor-pointer"
                            >
                              <div className="flex-1 min-w-0 pr-1">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <h3 className="display text-[17px] text-[#101B2D] leading-snug">
                                    {p.name}
                                  </h3>
                                  {p.popular && (
                                    <span className="rounded-full bg-[#F4B43A]/20 px-2 py-0.5 font-body text-[9px] font-bold uppercase tracking-wider text-amber-900">
                                      Popular
                                    </span>
                                  )}
                                </div>

                                <p className="mt-1 font-body text-[11px] text-[#4A5568] line-clamp-2 leading-relaxed">
                                  {p.description}
                                </p>

                                <div className="mt-2.5 flex items-center gap-2 flex-wrap">
                                  <span className="font-display text-[16px] text-[#101B2D] tabular-nums">
                                    {gbp(p.price)}
                                  </span>
                                  {p.vegetarian && (
                                    <span className="rounded-full bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-emerald-800">
                                      V
                                    </span>
                                  )}
                                  {p.glutenFree && (
                                    <span className="rounded-full bg-amber-50 border border-amber-200 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-amber-900">
                                      GF
                                    </span>
                                  )}
                                  {p.calories && (
                                    <span className="text-[10px] text-[#5B6472]">
                                      {p.calories} kcal
                                    </span>
                                  )}
                                  {cartQty > 0 && (
                                    <span className="rounded-full bg-[#101B2D] px-2 py-0.5 font-body text-[9px] font-bold text-[#F4B43A]">
                                      {cartQty} in bag
                                    </span>
                                  )}
                                </div>
                              </div>

                              <div className="relative h-24 w-24 shrink-0 overflow-hidden rounded-xl bg-[#FBF8F1]">
                                <RevealImage
                                  src={p.image}
                                  alt={p.name}
                                  fallbackLabel={p.name}
                                  className="h-full w-full"
                                  cover
                                />
                                {soldOut ? (
                                  <span className="absolute inset-0 bg-[#101B2D]/75 flex items-center justify-center text-[9px] font-bold uppercase tracking-wider text-white text-center p-1">
                                    Sold Out
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      setSelectedProduct(p)
                                    }}
                                    className="absolute bottom-1.5 right-1.5 grid h-7 w-7 place-items-center rounded-full bg-[#101B2D] text-white shadow-md text-sm font-medium active:scale-90 transition"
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

                      {/* Desktop Gallery Grid */}
                      <ul className="hidden sm:grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
                        {items.map((p, i) => {
                          const cartQty = getItemCartCount(p.id)
                          const soldOut = isProductSoldOut(p, stockMap)

                          return (
                            <li key={p.id}>
                              <div
                                onClick={() => setSelectedProduct(p)}
                                className="editorial-card group cursor-pointer flex h-full flex-col justify-between rounded-[24px] p-3.5 hover:-translate-y-1"
                              >
                                <div>
                                  <div className="relative aspect-[4/3] overflow-hidden rounded-[18px] bg-[#FBF8F1]">
                                    <RevealImage
                                      src={p.image}
                                      alt={p.name}
                                      fallbackLabel={p.name}
                                      className="h-full w-full"
                                      imgClassName="transition-transform duration-[800ms] ease-cine group-hover:scale-[1.06]"
                                      cover
                                      delay={(i % 4) * 0.04}
                                    />

                                    {/* Minimal Dietary Pill */}
                                    <div className="absolute top-2.5 left-2.5 flex items-center gap-1">
                                      {p.vegetarian && (
                                        <span className="rounded-full bg-white/95 px-2 py-0.5 font-body text-[9px] font-bold uppercase tracking-wider text-emerald-800 backdrop-blur-sm shadow-xs">
                                          Veg
                                        </span>
                                      )}
                                      {p.glutenFree && (
                                        <span className="rounded-full bg-white/95 px-2 py-0.5 font-body text-[9px] font-bold uppercase tracking-wider text-amber-900 backdrop-blur-sm shadow-xs">
                                          GF
                                        </span>
                                      )}
                                    </div>

                                    {cartQty > 0 && (
                                      <span className="absolute top-2.5 right-2.5 rounded-full bg-[#101B2D] px-2.5 py-0.5 font-body text-[10px] font-bold text-[#F4B43A] shadow-sm">
                                        {cartQty} in bag
                                      </span>
                                    )}
                                  </div>

                                  <div className="px-1 pt-4">
                                    <div className="flex items-baseline justify-between gap-2">
                                      <h3 className="display text-[19px] leading-tight text-[#101B2D] group-hover:text-[#B96A09] transition-colors">
                                        {p.name}
                                      </h3>
                                      <span className="font-display text-[17px] tabular-nums text-[#101B2D] shrink-0">
                                        {gbp(p.price)}
                                      </span>
                                    </div>
                                    <p className="mt-1.5 font-body text-[12px] leading-relaxed text-[#4A5568] line-clamp-2">
                                      {p.description}
                                    </p>
                                    {p.calories && (
                                      <p className="mt-2 font-body text-[10px] font-medium tracking-wide text-[#5B6472]">
                                        {p.calories} kcal{p.protein ? ` · ${p.protein} protein` : ''}
                                      </p>
                                    )}
                                  </div>
                                </div>

                                <div className="mt-4 pt-3 border-t border-[#101B2D]/[0.07] px-1">
                                  {soldOut ? (
                                    <div className="w-full rounded-full bg-rose-50 py-2.5 text-center font-body text-[10px] font-bold uppercase tracking-[0.16em] text-rose-700">
                                      Sold Out Today
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation()
                                        setSelectedProduct(p)
                                      }}
                                      className="w-full flex items-center justify-between rounded-full bg-[#FBF8F1] border border-[#101B2D]/10 py-2.5 px-4 font-body text-[11px] font-semibold uppercase tracking-[0.14em] text-[#101B2D] transition-all duration-300 group-hover:bg-[#101B2D] group-hover:border-[#101B2D] group-hover:text-white active:scale-[0.98]"
                                    >
                                      <span>Customise</span>
                                      <span className="text-sm leading-none">+</span>
                                    </button>
                                  )}
                                </div>
                              </div>
                            </li>
                          )
                        })}
                      </ul>
                    </div>
                  ) : (
                    /* Drinks & Snacks Menu-Board Style List */
                    <ul className="mt-6 grid grid-cols-1 gap-3 sm:gap-x-10 sm:gap-y-2 sm:grid-cols-2">
                      {items.map((p, i) => {
                        const cartQty = getItemCartCount(p.id)
                        const soldOut = isProductSoldOut(p, stockMap)

                        return (
                          <Reveal as="li" key={p.id} delay={Math.min(i, 5)}>
                            <div
                              onClick={() => !soldOut && setSelectedProduct(p)}
                              className="cursor-pointer flex items-center justify-between gap-4 rounded-2xl border border-[#101B2D]/[0.08] bg-white px-4 py-3.5 transition hover:border-amber-600/35 sm:rounded-xl sm:border-0 sm:border-b sm:bg-transparent sm:px-2 sm:hover:bg-white/70"
                            >
                              <div className="flex-1 min-w-0">
                                <div className="flex items-baseline flex-wrap gap-2">
                                  <span className="display text-[17px] text-[#101B2D]">
                                    {p.name}
                                  </span>
                                  {p.size && <span className="font-body text-[11px] text-[#5B6472]">{p.size}</span>}
                                  {cartQty > 0 && (
                                    <span className="rounded-full bg-[#101B2D] px-2 py-0.5 text-[9px] font-bold text-[#F4B43A]">
                                      {cartQty} in bag
                                    </span>
                                  )}
                                </div>
                                {p.description && p.description.trim().toLowerCase() !== (p.size || '').trim().toLowerCase() && (
                                  <p className="font-body text-[11px] text-[#5B6472] truncate mt-0.5">{p.description}</p>
                                )}
                              </div>

                              <div className="flex items-center gap-3 shrink-0">
                                <span className="font-display text-[16px] tabular-nums text-[#101B2D]">
                                  {gbp(p.price)}
                                </span>
                                {soldOut ? (
                                  <span className="text-[10px] font-semibold uppercase text-rose-700">Out</span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      setSelectedProduct(p)
                                    }}
                                    className="grid h-8 w-8 sm:h-auto sm:w-auto sm:px-3.5 sm:py-1.5 place-items-center rounded-full border border-[#101B2D]/15 bg-white text-[#101B2D] font-body text-[10px] font-semibold uppercase tracking-[0.14em] transition hover:bg-[#101B2D] hover:border-[#101B2D] hover:text-white active:scale-95"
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
              <div className="flex flex-col gap-4 rounded-3xl border border-[#101B2D]/10 bg-white p-6 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h3 className="display text-xl text-[#101B2D]">Also available on delivery apps</h3>
                  <p className="mt-0.5 font-body text-[12px] text-[#5B6472]">
                    Order direct here for best prices, or find us on:
                  </p>
                </div>
                <div className="flex items-center gap-2 sm:min-w-[340px]">
                  {SITE.deliveryPartners.map((partner) => (
                    <a
                      key={partner.name}
                      href={partner.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex-1 rounded-full border border-[#101B2D]/15 bg-[#FBF8F1] py-2.5 text-center font-body text-[11px] font-semibold text-[#101B2D] transition hover:border-[#101B2D] hover:bg-[#101B2D] hover:text-white"
                    >
                      {partner.name}
                    </a>
                  ))}
                </div>
              </div>
            )}

            {/* Allergy Notice */}
            <div className="rounded-2xl border border-[#101B2D]/[0.08] bg-[#F3EDE0]/60 px-6 py-4 text-center">
              <p className="font-body text-[11px] leading-relaxed text-[#4A5568]">{ALLERGY_NOTICE}</p>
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
    </>
  )
}
