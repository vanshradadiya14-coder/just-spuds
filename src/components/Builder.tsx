import { useEffect, useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import Reveal from './Reveal'
import FulfillmentSwitcher from './FulfillmentSwitcher'
import SmartImage from './SmartImage'
import {
  CHEF_PRESETS, NUTRITION_MAP, MEAL_DEAL,
  optionLabel, optionPrice, extrasFor, type CategoryId, type Product, FRESH_SALAD_OPTIONS,
} from '../data/menu'
import { getOnlineProducts, getProductById, getSauces, isProductSoldOut, subscribeMenu } from '../services/menuStore'
import { useCart } from '../hooks/useCart'
import { subscribeStock } from '../services/orderStore'
import { cx, gbp } from '../utils/format'

const ease = [0.16, 1, 0.3, 1] as const

const BUILD_CATEGORIES = [
  { id: 'SPUDS' as CategoryId, label: 'Jacket Spuds' },
  { id: 'WRAPS' as CategoryId, label: 'Toasted Wraps' },
  { id: 'RICE_BOXES' as CategoryId, label: 'Rice Boxes' },
  { id: 'BAGUETTES' as CategoryId, label: 'Baguettes' },
  { id: 'PANINIS' as CategoryId, label: 'Paninis' },
  { id: 'SALADS' as CategoryId, label: 'Salad Bowls' },
]

export default function Builder({ embedded = false }: { embedded?: boolean } = {}) {
  const [allProducts, setAllProducts] = useState<Product[]>(() => getOnlineProducts())
  const [activeCategory, setActiveCategory] = useState<CategoryId>('SPUDS')
  const [baseId, setBaseId] = useState(() => getOnlineProducts().filter((p) => p.category === 'SPUDS')[0]?.id || 'classic-cheddar-beans')
  const [extras, setExtras] = useState<string[]>([])
  const [salads, setSalads] = useState<string[]>([])
  const [sauces, setSauces] = useState<string[]>([])
  const [meal, setMeal] = useState(false)
  const [mealDrink, setMealDrink] = useState<string>(MEAL_DEAL.drinkOptions[0].id)
  const [mealSnack, setMealSnack] = useState<string>(MEAL_DEAL.snackOptions[0].id)
  const [notes, setNotes] = useState('')
  const [activePreset, setActivePreset] = useState<string | null>(null)
  const { add, open, fulfilment } = useCart()

  const [availableSauces, setAvailableSauces] = useState(() => getSauces())

  useEffect(() => {
    return subscribeMenu(() => {
      setAllProducts(getOnlineProducts())
      setAvailableSauces(getSauces())
    })
  }, [])

  const [stockMap, setStockMap] = useState<Record<string, boolean>>({})
  useEffect(() => subscribeStock(setStockMap), [])

  const currentProducts = useMemo(
    () => allProducts.filter((p) => p.category === activeCategory),
    [allProducts, activeCategory],
  )

  const base = getProductById(baseId) || currentProducts[0] || allProducts[0]
  const isOutOfStock = base ? isProductSoldOut(base, stockMap) : false
  const availableExtras = base ? extrasFor(base) : []
  const included = base ? base.baseToppings.filter((t) => t !== 'butter' && t !== 'spud-sauce') : []
  const total =
    (base?.price || 545) +
    extras.reduce((n, id) => n + optionPrice(id, base?.category || 'SPUDS'), 0) +
    (meal ? MEAL_DEAL.price : 0)

  const liveNutrition = useMemo(() => {
    let cal = base.calories ?? 450
    let prot = parseInt(base.protein?.replace(/\D/g, '') ?? '18', 10)
    let carb = parseInt(base.carbs?.replace(/\D/g, '') ?? '65', 10)
    let fat = parseInt(base.fat?.replace(/\D/g, '') ?? '15', 10)

    extras.forEach((extId) => {
      const extraNut = NUTRITION_MAP[extId]
      if (extraNut) {
        cal += extraNut.calories
        prot += extraNut.protein
        carb += extraNut.carbs
        fat += extraNut.fat
      }
    })

    sauces.forEach((sId) => {
      const sObj = availableSauces.find((s) => s.id === sId)
      if (sObj) {
        cal += sObj.calories ?? 25
        prot += sObj.protein ?? 0
        carb += sObj.carbs ?? 2
        fat += sObj.fat ?? 1
      }
    })

    if (meal) {
      cal += 150
      carb += 35
    }

    const dynamicTags: string[] = []
    if (prot >= 28) dynamicTags.push('High Protein')
    if (base.glutenFree && !extras.includes('crispy-onions')) dynamicTags.push('Gluten-Free')
    if (base.vegetarian && !extras.some((e) => e.includes('chicken') || e.includes('tuna') || e.includes('chilli'))) {
      dynamicTags.push('Vegetarian')
    }
    if (cal < 500) dynamicTags.push('Under 500 kcal')

    return { cal, prot, carb, fat, dynamicTags }
  }, [base, extras, sauces, meal, availableSauces])

  const markers = useMemo(
    () => extras.map((id, i) => ({ id, top: `${14 + i * 12}%` })),
    [extras],
  )

  const handleCategoryChange = (cat: CategoryId) => {
    setActiveCategory(cat)
    setActivePreset(null)
    setExtras([])
    setSalads([])
    setSauces([])
    const prods = allProducts.filter((p) => p.category === cat)
    if (prods.length > 0) setBaseId(prods[0].id)
  }

  const toggle = (list: string[], set: (v: string[]) => void, id: string) => {
    setActivePreset(null)
    set(list.includes(id) ? list.filter((x) => x !== id) : [...list, id])
  }

  const categoryPresets = useMemo(
    () => CHEF_PRESETS.filter((p) => (p.category ?? 'SPUDS') === activeCategory),
    [activeCategory],
  )

  const loadPreset = (presetId: string) => {
    const p = CHEF_PRESETS.find((x) => x.id === presetId)
    if (!p) return
    const targetCat = p.category ?? 'SPUDS'
    setActiveCategory(targetCat)
    setActivePreset(p.id)
    setBaseId(p.baseId)
    setExtras(p.extras)
    setSauces(p.sauces)
  }

  const baseNoun =
    activeCategory === 'SPUDS' ? 'jacket spud' :
    activeCategory === 'WRAPS' ? 'toasted wrap' :
    activeCategory === 'RICE_BOXES' ? 'rice box' :
    activeCategory === 'BAGUETTES' ? 'crusty baguette' :
    activeCategory === 'PANINIS' ? 'pressed panini' : 'salad bowl'

  return (
    <section
      id="build"
      className={`on-dark relative overflow-hidden bg-ink-stock text-white ${embedded ? 'pb-24 pt-10 sm:pb-32' : 'py-20 sm:py-28'}`}
    >
      <div className="relative mx-auto max-w-[1400px] px-5 sm:px-8">
        {!embedded && (
          <Reveal>
            <div className="flex flex-col gap-4 border-b border-white/10 pb-8 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <span className="font-body text-[10px] font-semibold uppercase tracking-[0.26em] text-[#F4B43A]">
                  Bespoke Kitchen
                </span>
                <h2 className="mt-3 display display-tight text-[42px] sm:text-[64px] text-white">
                  Build Your Meal{' '}
                  <span className="italic text-[#F4B43A]">your exact way</span>
                </h2>
              </div>
              <p className="max-w-md font-body text-[14px] leading-relaxed text-white/60">
                Fluffy British King Edward spuds, toasted wraps, fragrant rice boxes, and crusty baguettes baked fresh hourly in Market Square.
              </p>
            </div>
          </Reveal>
        )}

        {/* Minimalist Category Tabs */}
        <div className="mt-6 flex flex-wrap items-center gap-2">
          {BUILD_CATEGORIES.map((cat) => {
            const active = activeCategory === cat.id
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => handleCategoryChange(cat.id)}
                className={cx(
                  'rounded-full px-5 py-2.5 font-body text-[11px] font-semibold uppercase tracking-[0.14em] transition-all duration-300',
                  active
                    ? 'bg-[#F4B43A] text-[#101B2D]'
                    : 'border border-white/15 bg-white/[0.03] text-white/70 hover:border-white/30 hover:text-white',
                )}
              >
                {cat.label}
              </button>
            )
          })}
        </div>

        {/* Chef's Quick Presets */}
        {categoryPresets.length > 0 && (
          <div className="mt-8">
            <p className="font-body text-[10px] font-semibold uppercase tracking-[0.22em] text-white/60">
              House Favourite Presets
            </p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {categoryPresets.map((preset) => {
                const active = activePreset === preset.id
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => loadPreset(preset.id)}
                    className={cx(
                      'flex flex-col justify-between rounded-2xl border p-4 text-left transition-all duration-300',
                      active
                        ? 'border-[#F4B43A] bg-[#F4B43A]/15 text-white'
                        : 'border-white/10 bg-white/[0.025] text-white/80 hover:border-white/25 hover:bg-white/[0.05]',
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-display text-[16px] text-white">{preset.name}</span>
                      <span className="rounded-full border border-[#F4B43A]/30 bg-[#F4B43A]/10 px-2 py-0.5 font-body text-[9px] font-semibold uppercase tracking-wider text-[#F4B43A] shrink-0">
                        {preset.badge}
                      </span>
                    </div>
                    <p className="mt-2 font-body text-[11px] leading-relaxed text-white/55">
                      {preset.tagline}
                    </p>
                  </button>
                )
              })}
            </div>
          </div>
        )}

        <div className="mt-10 grid gap-10 lg:grid-cols-[0.95fr_1.15fr] lg:gap-14">
          {/* Left Sticky Photo & Nutrition Card */}
          <div className="lg:sticky lg:top-28 lg:self-start space-y-4">
            <div className="relative aspect-square overflow-hidden rounded-[28px] border border-white/10 bg-[#17253B]">
              <AnimatePresence mode="wait">
                <motion.div
                  key={base.id}
                  initial={{ opacity: 0, scale: 1.03 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.45, ease }}
                  className="absolute inset-0"
                >
                  <SmartImage
                    src={base.image}
                    alt={base.name}
                    fallbackLabel={base.name}
                    className="h-full w-full"
                    cover
                  />
                </motion.div>
              </AnimatePresence>

              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#101B2D]/75 via-transparent to-black/15" />

              {/* Added Extras Callout Pills */}
              <AnimatePresence>
                {markers.map((m) => (
                  <motion.div
                    key={m.id}
                    initial={{ opacity: 0, x: 20 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: 20 }}
                    transition={{ duration: 0.35, ease }}
                    className="absolute right-4 flex items-center gap-2 z-20"
                    style={{ top: m.top }}
                  >
                    <span className="h-px w-4 bg-[#F4B43A]/70" />
                    <span className="rounded-full border border-[#F4B43A]/40 bg-[#101B2D]/90 px-3 py-1 font-body text-[10px] font-semibold uppercase tracking-wider text-[#F4B43A] backdrop-blur-md">
                      + {optionLabel(m.id)}
                    </span>
                  </motion.div>
                ))}
              </AnimatePresence>

              {liveNutrition.dynamicTags.length > 0 && (
                <div className="absolute top-4 left-4 flex flex-wrap gap-1.5 max-w-[72%]">
                  {liveNutrition.dynamicTags.map((tag) => (
                    <span
                      key={tag}
                      className="rounded-full border border-white/15 bg-[#101B2D]/80 px-2.5 py-1 font-body text-[10px] font-semibold uppercase tracking-wider text-amber-200 backdrop-blur-md"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              )}

              {included.length > 0 && (
                <div className="absolute bottom-4 left-4 right-4 rounded-2xl border border-white/10 bg-[#101B2D]/85 px-4 py-3 backdrop-blur-md">
                  <span className="font-body text-[9px] font-semibold uppercase tracking-[0.2em] text-[#F4B43A]">
                    Included in Base
                  </span>
                  <p className="mt-0.5 font-body text-[12px] text-white/80">
                    {included.map(optionLabel).join(' · ')}
                  </p>
                </div>
              )}
            </div>

            {/* Clean Nutrition & Macro Card */}
            <div className="rounded-3xl border border-white/10 bg-[#17253B] p-5">
              <div className="flex items-center justify-between border-b border-white/10 pb-3">
                <span className="font-body text-[10px] font-semibold uppercase tracking-[0.22em] text-white/55">
                  Live Nutrition Estimate
                </span>
                <span className="font-display text-lg text-[#F4B43A] tabular-nums">
                  {liveNutrition.cal} kcal
                </span>
              </div>

              <div className="mt-4 grid grid-cols-3 gap-3 text-center">
                <div className="rounded-2xl border border-white/[0.07] bg-white/[0.02] p-3">
                  <p className="font-body text-[9px] font-semibold uppercase tracking-[0.18em] text-white/60">Protein</p>
                  <p className="mt-1 font-display text-lg text-emerald-400 tabular-nums">{liveNutrition.prot}g</p>
                  <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-white/10">
                    <div className="h-full bg-emerald-400 transition-all duration-300" style={{ width: `${Math.min(100, liveNutrition.prot * 2.5)}%` }} />
                  </div>
                </div>

                <div className="rounded-2xl border border-white/[0.07] bg-white/[0.02] p-3">
                  <p className="font-body text-[9px] font-semibold uppercase tracking-[0.18em] text-white/60">Carbs</p>
                  <p className="mt-1 font-display text-lg text-[#F4B43A] tabular-nums">{liveNutrition.carb}g</p>
                  <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-white/10">
                    <div className="h-full bg-[#F4B43A] transition-all duration-300" style={{ width: `${Math.min(100, liveNutrition.carb)}%` }} />
                  </div>
                </div>

                <div className="rounded-2xl border border-white/[0.07] bg-white/[0.02] p-3">
                  <p className="font-body text-[9px] font-semibold uppercase tracking-[0.18em] text-white/60">Fat</p>
                  <p className="mt-1 font-display text-lg text-white/90 tabular-nums">{liveNutrition.fat}g</p>
                  <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-white/10">
                    <div className="h-full bg-white/50 transition-all duration-300" style={{ width: `${Math.min(100, liveNutrition.fat * 3)}%` }} />
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Right Customiser Panel */}
          <div className="rounded-[28px] border border-white/10 bg-[#17253B] p-6 sm:p-8 space-y-8">
            {/* Step 1: Choose Base */}
            <div>
              <Step n="01" label={`Choose your ${baseNoun} base`} />
              <ul className="mt-4 divide-y divide-white/[0.07] border-y border-white/[0.07] max-h-[290px] overflow-y-auto no-scrollbar pr-1">
                {currentProducts.map((p) => {
                  const selected = baseId === p.id
                  return (
                    <li key={p.id}>
                      <button
                        type="button"
                        onClick={() => { setBaseId(p.id); setExtras([]); setActivePreset(null) }}
                        aria-pressed={selected}
                        className="group flex w-full items-baseline py-3.5 text-left transition"
                      >
                        <span
                          className={cx(
                            'grid h-4 w-4 shrink-0 translate-y-0.5 place-items-center rounded-full border transition-colors',
                            selected ? 'border-[#F4B43A] bg-[#F4B43A]' : 'border-white/30 group-hover:border-white/60',
                          )}
                        >
                          {selected && <span className="h-1.5 w-1.5 rounded-full bg-[#101B2D]" />}
                        </span>
                        <div className="ml-3.5 flex flex-col">
                          <span className={cx('font-display text-[16px] transition-colors', selected ? 'text-[#F4B43A]' : 'text-white/85 group-hover:text-white')}>
                            {p.name}
                          </span>
                          <span className="font-body text-[10px] text-white/60">
                            {p.calories} kcal · {p.protein} protein
                          </span>
                        </div>
                        <span className="leader text-white/15" />
                        <span className={cx('shrink-0 font-display text-[15px] tabular-nums', selected ? 'text-[#F4B43A]' : 'text-white/55')}>
                          {gbp(p.price)}
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            </div>

            {/* Step 2: Extras */}
            {availableExtras.length > 0 && (
              <div>
                <Step n="02" label="Add extra toppings & melts" hint="Freshly grated & slow-cooked" />
                <ul className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {availableExtras.map((t) => {
                    const already = base.baseToppings.includes(t.id)
                    const on = extras.includes(t.id)
                    return (
                      <li key={t.id}>
                        <button
                          type="button"
                          disabled={already}
                          onClick={() => toggle(extras, setExtras, t.id)}
                          aria-pressed={on}
                          className={cx(
                            'flex w-full items-center justify-between gap-2 rounded-2xl border px-4 py-3 text-left transition-all disabled:cursor-not-allowed disabled:opacity-35',
                            on
                              ? 'border-[#F4B43A] bg-[#F4B43A] text-[#101B2D]'
                              : 'border-white/15 bg-white/[0.025] text-white/85 hover:border-white/30',
                          )}
                        >
                          <div>
                            <p className="font-body text-[12px] font-semibold">{t.label}</p>
                            {t.calories && (
                              <p className={cx('font-body text-[10px]', on ? 'text-[#101B2D]/70' : 'text-white/60')}>
                                +{t.calories} kcal · +{t.protein}g protein
                              </p>
                            )}
                          </div>
                          <span className={cx('font-body text-[11px] tabular-nums font-semibold shrink-0', on ? 'text-[#101B2D]' : 'text-[#F4B43A]')}>
                            {already ? 'Included' : `+${gbp(t.price)}`}
                          </span>
                        </button>
                      </li>
                    )
                  })}
                </ul>
              </div>
            )}

            {/* Step 3: Fresh Salad */}
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Step n={availableExtras.length > 0 ? '03' : '02'} label="Fresh salad fillings" hint="Complimentary" />
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSalads(FRESH_SALAD_OPTIONS.map((s) => s.id))}
                    className="rounded-full bg-emerald-600/90 px-3 py-1 font-body text-[10px] font-semibold text-white hover:bg-emerald-500 transition"
                  >
                    All Salad
                  </button>
                  <button
                    type="button"
                    onClick={() => setSalads([])}
                    className="rounded-full border border-white/15 px-3 py-1 font-body text-[10px] font-medium text-white/65 hover:text-white transition"
                  >
                    Clear
                  </button>
                </div>
              </div>
              <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-2">
                {FRESH_SALAD_OPTIONS.map((s) => {
                  const on = salads.includes(s.id)
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => toggle(salads, setSalads, s.id)}
                      className={cx(
                        'rounded-xl border px-3 py-2 text-left font-body text-[11px] font-medium transition-all truncate',
                        on
                          ? 'border-emerald-400 bg-emerald-500 text-[#101B2D] font-semibold'
                          : 'border-white/15 bg-white/[0.025] text-white/75 hover:border-white/30',
                      )}
                    >
                      {on ? '✓ ' : '+ '}{s.label}
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Step 4: Sauces */}
            <div>
              <Step n={availableExtras.length > 0 ? '04' : '03'} label="House sauces & dressings" hint="Complimentary" />
              <div className="mt-4 flex flex-wrap gap-2">
                {availableSauces.map((s) => {
                  const on = sauces.includes(s.id)
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => toggle(sauces, setSauces, s.id)}
                      aria-pressed={on}
                      className={cx(
                        'rounded-full border px-4 py-2 font-body text-[11px] font-semibold transition-all',
                        on
                          ? 'border-[#F4B43A] bg-[#F4B43A] text-[#101B2D]'
                          : 'border-white/15 bg-white/[0.025] text-white/75 hover:border-white/30',
                      )}
                    >
                      {on ? `✓ ${s.label}` : s.label}
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Step 5: Meal Deal */}
            <div>
              <Step n={availableExtras.length > 0 ? '05' : '04'} label="Upgrade to Meal Deal" hint={`+${gbp(MEAL_DEAL.price)}`} />
              <div className="mt-4 rounded-2xl border border-[#F4B43A]/25 bg-[#F4B43A]/[0.05] p-4 sm:p-5">
                <label className="flex cursor-pointer items-start gap-3">
                  <input
                    type="checkbox"
                    checked={meal}
                    onChange={(e) => setMeal(e.target.checked)}
                    className="mt-0.5 h-5 w-5 rounded accent-[#F4B43A]"
                  />
                  <div className="flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-body text-[12px] font-bold uppercase tracking-[0.14em] text-[#F4B43A]">
                        {MEAL_DEAL.label} (+{gbp(MEAL_DEAL.price)})
                      </span>
                      <span className="rounded-full bg-[#F4B43A] px-2.5 py-0.5 font-body text-[9px] font-bold uppercase text-[#101B2D]">
                        {MEAL_DEAL.saving}
                      </span>
                    </div>
                    <p className="mt-1 font-body text-[12px] text-white/65">
                      {MEAL_DEAL.detail}.
                    </p>
                  </div>
                </label>

                {meal && (
                  <div className="mt-4 space-y-4 border-t border-white/10 pt-4">
                    <div>
                      <span className="block font-body text-[10px] font-bold uppercase tracking-[0.16em] text-[#F4B43A]">
                        1. Choose Cold Drink
                      </span>
                      <div className="mt-2 grid grid-cols-2 sm:grid-cols-3 gap-2">
                        {MEAL_DEAL.drinkOptions.map((drink) => {
                          const isSelected = mealDrink === drink.id
                          return (
                            <button
                              key={drink.id}
                              type="button"
                              onClick={() => setMealDrink(drink.id)}
                              className={cx(
                                'rounded-xl border px-3 py-2 text-left font-body text-[11px] font-semibold transition',
                                isSelected
                                  ? 'border-[#F4B43A] bg-[#F4B43A] text-[#101B2D]'
                                  : 'border-white/15 bg-white/[0.03] text-white/80 hover:border-white/30',
                              )}
                            >
                              {isSelected ? '✓ ' : ''}{drink.name}
                            </button>
                          )
                        })}
                      </div>
                    </div>

                    <div>
                      <span className="block font-body text-[10px] font-bold uppercase tracking-[0.16em] text-[#F4B43A]">
                        2. Choose Crisps or Chocolate
                      </span>
                      <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-[175px] overflow-y-auto pr-1 no-scrollbar">
                        {MEAL_DEAL.snackOptions.map((snack) => {
                          const isSelected = mealSnack === snack.id
                          return (
                            <button
                              key={snack.id}
                              type="button"
                              onClick={() => setMealSnack(snack.id)}
                              className={cx(
                                'flex items-center justify-between rounded-xl border px-3 py-2 text-left font-body text-[11px] font-semibold transition',
                                isSelected
                                  ? 'border-[#F4B43A] bg-[#F4B43A] text-[#101B2D]'
                                  : 'border-white/15 bg-white/[0.03] text-white/80 hover:border-white/30',
                              )}
                            >
                              <span className="truncate pr-1">{isSelected ? '✓ ' : ''}{snack.name}</span>
                              <span className={cx('text-[9px] uppercase shrink-0', isSelected ? 'text-[#101B2D]/70' : 'text-white/60')}>
                                {snack.type}
                              </span>
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Notes */}
            <div>
              <label htmlFor="builder-notes" className="block font-body text-[10px] font-semibold uppercase tracking-[0.2em] text-white/60">
                Kitchen Notes / Allergens
              </label>
              <input
                id="builder-notes"
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g. Extra crispy skin, sauce on the side..."
                className="mt-2 w-full rounded-xl border border-white/15 bg-white/[0.03] px-4 py-2.5 font-body text-[13px] text-white placeholder:text-white/60 focus:border-[#F4B43A] focus:outline-none"
              />
            </div>

            {/* Fulfillment & Add Bar */}
            <div className="rounded-2xl border border-white/10 bg-[#101B2D] p-5 space-y-5">
              <FulfillmentSwitcher variant="expanded" showTiming={true} tone="dark" />

              <div className="flex flex-wrap items-center justify-between gap-4 border-t border-white/10 pt-5">
                <div>
                  <p className="font-body text-[10px] font-semibold uppercase tracking-[0.2em] text-white/60">
                    Custom Total
                  </p>
                  <p className="display text-3xl text-[#F4B43A] tabular-nums">{gbp(total)}</p>
                </div>

                <div className="flex items-center gap-3">
                  {(extras.length > 0 || salads.length > 0 || sauces.length > 0 || meal) && (
                    <button
                      type="button"
                      onClick={() => { setExtras([]); setSalads([]); setSauces([]); setMeal(false); setNotes(''); setActivePreset(null) }}
                      className="font-body text-[11px] font-semibold uppercase tracking-[0.16em] text-white/60 transition hover:text-white"
                    >
                      Reset
                    </button>
                  )}
                  {isOutOfStock ? (
                    <div className="rounded-full bg-rose-500/15 border border-rose-400/35 px-7 py-3.5 font-body text-[11px] font-bold uppercase tracking-[0.16em] text-rose-300">
                      {base.name} is sold out today
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        add(base, {
                          extras,
                          salads,
                          sauces,
                          meal,
                          mealDrink: meal ? mealDrink : undefined,
                          mealSnack: meal ? mealSnack : undefined,
                          notes: notes.trim() || undefined,
                        })
                        open()
                      }}
                      className="rounded-full bg-[#F4B43A] px-8 py-4 font-body text-[11px] font-bold uppercase tracking-[0.16em] text-[#101B2D] transition hover:bg-[#F4B43A] active:scale-[0.98]"
                    >
                      {fulfilment === 'delivery' ? `Add for Delivery · ${gbp(total)} →` : `Add for Pick Up · ${gbp(total)} →`}
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}

function Step({ n, label, hint }: { n: string; label: string; hint?: string }) {
  return (
    <div className="flex items-baseline gap-2.5">
      <span className="font-mono text-[11px] text-[#F4B43A]">{n}</span>
      <span className="h-px w-4 bg-[#F4B43A]/40 self-center" aria-hidden />
      <span className="font-body text-[11px] font-semibold uppercase tracking-[0.2em] text-white">
        {label}
      </span>
      {hint && <span className="font-body text-[11px] text-white/60">· {hint}</span>}
    </div>
  )
}
