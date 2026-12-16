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
import { isOptionSoldOut, subscribeStock, type StockOptionKind } from '../services/orderStore'
import { cx, gbp } from '../utils/format'
import { isGlutenFreeChoice } from '../utils/allergens'
import AllergenLine from './AllergenLine'

const ease = [0.16, 1, 0.3, 1] as const

const BUILD_CATEGORIES = [
  { id: 'SPUDS' as CategoryId, label: 'Fluffy Spuds' },
  { id: 'WRAPS' as CategoryId, label: 'Toasted Wraps' },
  { id: 'RICE_BOXES' as CategoryId, label: 'Rice Boxes' },
  { id: 'BAGUETTES' as CategoryId, label: 'Baguettes' },
  { id: 'PANINIS' as CategoryId, label: 'Paninis' },
  { id: 'SALADS' as CategoryId, label: 'Salad Bowls' },
]

export default function Builder({ embedded = false }: { embedded?: boolean } = {}) {
  const [allProducts, setAllProducts] = useState<Product[]>(() => getOnlineProducts())
  const [activeCategory, setActiveCategory] = useState<CategoryId>('SPUDS')
  const [baseId, setBaseId] = useState(() => getOnlineProducts().filter((p) => p.category === 'SPUDS')[0]?.id || 'spud-great-british')
  const [pickedExtras, setExtras] = useState<string[]>([])
  const [pickedSalads, setSalads] = useState<string[]>([])
  const [pickedSauces, setSauces] = useState<string[]>([])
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

  // Sold-out toppings drop off, also ones picked earlier or loaded by a preset.
  const { extras, salads, sauces } = useMemo(() => {
    const inStock = (kind: StockOptionKind, ids: string[]) => ids.filter((id) => !isOptionSoldOut(kind, id, stockMap))
    return { extras: inStock('extra', pickedExtras), salads: inStock('salad', pickedSalads), sauces: inStock('sauce', pickedSauces) }
  }, [pickedExtras, pickedSalads, pickedSauces, stockMap])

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
    const chosen = [
      ...extrasFor(base).filter((o) => extras.includes(o.id)),
      ...FRESH_SALAD_OPTIONS.filter((o) => salads.includes(o.id)),
      ...availableSauces.filter((o) => sauces.includes(o.id)),
    ]
    if (isGlutenFreeChoice(base, chosen)) dynamicTags.push('Gluten-Free')
    if (base.vegetarian && chosen.every((o) => /^veg/i.test(o.dietary || ''))) dynamicTags.push('Vegetarian')
    if (cal < 500) dynamicTags.push('Under 500 kcal')

    return { cal, prot, carb, fat, dynamicTags, chosen }
  }, [base, extras, salads, sauces, meal, availableSauces])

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
            <div className="flex flex-col gap-4 border-b border-white/15 pb-8 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <span className="font-editorial text-[12px] font-bold uppercase tracking-[0.2em] text-[#F5C044]">
                  Bespoke Kitchen
                </span>
                <h2 className="mt-2 font-editorial text-[40px] sm:text-[60px] font-extrabold leading-[0.95] text-white">
                  Build Your Meal{' '}
                  <span className="font-serif-accent italic font-normal text-[#F5C044] text-[48px] sm:text-[72px]">
                    your exact way
                  </span>
                </h2>
              </div>
              <p className="max-w-md font-editorial text-[14px] leading-relaxed text-white/75">
                Fluffy British King Edward spuds, toasted wraps, fragrant rice boxes, and crusty baguettes baked fresh hourly in Market Square.
              </p>
            </div>
          </Reveal>
        )}

        {/* Category Pills */}
        <div className="mt-6 flex flex-wrap items-center gap-2">
          {BUILD_CATEGORIES.map((cat) => {
            const active = activeCategory === cat.id
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => handleCategoryChange(cat.id)}
                className={cx(
                  'rounded-full px-5 py-2.5 font-editorial text-[13px] font-bold transition-all duration-300',
                  active
                    ? 'bg-[#F5C044] text-[#0E291E] shadow-sm'
                    : 'border border-white/15 bg-white/5 text-white/80 hover:border-white/35 hover:text-white',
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
            <p className="font-editorial text-[11px] font-bold uppercase tracking-[0.2em] text-white/65">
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
                      'flex flex-col justify-between rounded-[22px] border p-4 text-left transition-all duration-300',
                      active
                        ? 'border-[#F5C044] bg-[#F5C044]/15 text-white'
                        : 'border-white/10 bg-[#163829] text-white/85 hover:border-white/30 hover:bg-[#1B4433]',
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-editorial text-[15px] font-bold text-white">{preset.name}</span>
                      <span className="rounded-full bg-[#F5C044]/20 px-2.5 py-0.5 font-editorial text-[10px] font-bold text-[#F5C044] shrink-0">
                        {preset.badge}
                      </span>
                    </div>
                    <p className="mt-2 font-editorial text-[12px] leading-relaxed text-white/70">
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
            <div className="relative aspect-square overflow-hidden rounded-[32px] border border-white/15 bg-[#163829] shadow-2xl">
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

              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0E291E]/85 via-transparent to-black/20" />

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
                    <span className="h-px w-4 bg-[#F5C044]/75" />
                    <span className="rounded-full border border-[#F5C044]/40 bg-[#0E291E]/90 px-3 py-1 font-editorial text-[11px] font-bold text-[#F5C044] backdrop-blur-md">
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
                      className="rounded-full border border-white/15 bg-[#0E291E]/85 px-3 py-1 font-editorial text-[10px] font-bold text-[#F5C044] backdrop-blur-md"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              )}

              {included.length > 0 && (
                <div className="absolute bottom-4 left-4 right-4 rounded-2xl border border-white/15 bg-[#0E291E]/90 px-4 py-3 backdrop-blur-md">
                  <span className="font-editorial text-[10px] font-bold uppercase tracking-[0.18em] text-[#F5C044]">
                    Included in Base
                  </span>
                  <p className="mt-0.5 font-editorial text-[12px] text-white/85">
                    {included.map(optionLabel).join(' · ')}
                  </p>
                </div>
              )}
            </div>

            {/* Nutrition & Macro Card */}
            <div className="rounded-[26px] border border-white/10 bg-[#163829] p-5">
              <div className="flex items-center justify-between border-b border-white/10 pb-3">
                <span className="font-editorial text-[11px] font-bold uppercase tracking-[0.18em] text-white/70">
                  Live Nutrition Estimate
                </span>
                <span className="font-editorial text-lg font-extrabold text-[#F5C044] tabular-nums">
                  {liveNutrition.cal} kcal
                </span>
              </div>

              <div className="mt-4 grid grid-cols-3 gap-3 text-center">
                <div className="rounded-2xl border border-white/10 bg-[#0E291E]/60 p-3">
                  <p className="font-editorial text-[10px] font-bold uppercase tracking-[0.14em] text-white/65">Protein</p>
                  <p className="mt-1 font-editorial text-lg font-extrabold text-emerald-300 tabular-nums">{liveNutrition.prot}g</p>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                    <div className="h-full bg-emerald-400 transition-all duration-300" style={{ width: `${Math.min(100, liveNutrition.prot * 2.5)}%` }} />
                  </div>
                </div>

                <div className="rounded-2xl border border-white/10 bg-[#0E291E]/60 p-3">
                  <p className="font-editorial text-[10px] font-bold uppercase tracking-[0.14em] text-white/65">Carbs</p>
                  <p className="mt-1 font-editorial text-lg font-extrabold text-[#F5C044] tabular-nums">{liveNutrition.carb}g</p>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                    <div className="h-full bg-[#F5C044] transition-all duration-300" style={{ width: `${Math.min(100, liveNutrition.carb)}%` }} />
                  </div>
                </div>

                <div className="rounded-2xl border border-white/10 bg-[#0E291E]/60 p-3">
                  <p className="font-editorial text-[10px] font-bold uppercase tracking-[0.14em] text-white/65">Fat</p>
                  <p className="mt-1 font-editorial text-lg font-extrabold text-white tabular-nums">{liveNutrition.fat}g</p>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                    <div className="h-full bg-white/60 transition-all duration-300" style={{ width: `${Math.min(100, liveNutrition.fat * 3)}%` }} />
                  </div>
                </div>
              </div>
            </div>

            <AllergenLine product={base} chosen={liveNutrition.chosen} />
          </div>

          {/* Right Customiser Panel */}
          <div className="rounded-[32px] border border-white/10 bg-[#163829] p-6 sm:p-8 space-y-8">
            {/* Step 1: Choose Base */}
            <div>
              <Step n="01" label={`Choose your ${baseNoun} base`} />
              <ul className="mt-4 divide-y divide-white/10 border-y border-white/10 max-h-[290px] overflow-y-auto no-scrollbar pr-1">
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
                            selected ? 'border-[#F5C044] bg-[#F5C044]' : 'border-white/35 group-hover:border-white/70',
                          )}
                        >
                          {selected && <span className="h-1.5 w-1.5 rounded-full bg-[#0E291E]" />}
                        </span>
                        <div className="ml-3.5 flex flex-col">
                          <span className={cx('font-editorial text-[15px] font-bold transition-colors', selected ? 'text-[#F5C044]' : 'text-white/90 group-hover:text-white')}>
                            {p.name}
                          </span>
                          <span className="font-editorial text-[11px] text-white/65">
                            {p.calories} kcal · {p.protein} protein
                          </span>
                        </div>
                        <span className="leader text-white/20" />
                        <span className={cx('shrink-0 font-editorial text-[15px] font-bold tabular-nums', selected ? 'text-[#F5C044]' : 'text-white/75')}>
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
                    const soldOut = isOptionSoldOut('extra', t.id, stockMap)
                    const on = extras.includes(t.id)
                    return (
                      <li key={t.id}>
                        <button
                          type="button"
                          disabled={already || soldOut}
                          onClick={() => toggle(extras, setExtras, t.id)}
                          aria-pressed={on}
                          className={cx(
                            'flex w-full items-center justify-between gap-2 rounded-2xl border px-4 py-3 text-left transition-all disabled:cursor-not-allowed disabled:opacity-35',
                            on
                              ? 'border-[#F5C044] bg-[#F5C044] text-[#0E291E]'
                              : 'border-white/15 bg-white/5 text-white/90 hover:border-white/35',
                          )}
                        >
                          <div>
                            <p className="font-editorial text-[13px] font-bold">{t.label}</p>
                            {t.calories && (
                              <p className={cx('font-editorial text-[11px]', on ? 'text-[#0E291E]/75' : 'text-white/65')}>
                                +{t.calories} kcal · +{t.protein}g protein
                              </p>
                            )}
                          </div>
                          <span className={cx('font-editorial text-[12px] tabular-nums font-bold shrink-0', on ? 'text-[#0E291E]' : 'text-[#F5C044]')}>
                            {already ? 'Included' : soldOut ? 'Sold out' : `+${gbp(t.price)}`}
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
                    onClick={() => setSalads(FRESH_SALAD_OPTIONS.filter((s) => !isOptionSoldOut('salad', s.id, stockMap)).map((s) => s.id))}
                    className="rounded-full bg-emerald-400 px-3 py-1 font-editorial text-[11px] font-bold text-[#0E291E] hover:bg-emerald-300 transition"
                  >
                    All Salad
                  </button>
                  <button
                    type="button"
                    onClick={() => setSalads([])}
                    className="rounded-full border border-white/20 px-3 py-1 font-editorial text-[11px] font-semibold text-white/75 hover:text-white transition"
                  >
                    Clear
                  </button>
                </div>
              </div>
              <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-2">
                {FRESH_SALAD_OPTIONS.map((s) => {
                  const on = salads.includes(s.id)
                  const soldOut = isOptionSoldOut('salad', s.id, stockMap)
                  return (
                    <button
                      key={s.id}
                      type="button"
                      disabled={soldOut}
                      onClick={() => toggle(salads, setSalads, s.id)}
                      className={cx(
                        'rounded-xl border px-3 py-2 text-left font-editorial text-[11px] font-semibold transition-all truncate disabled:cursor-not-allowed disabled:opacity-35',
                        on
                          ? 'border-emerald-300 bg-emerald-400 text-[#0E291E] font-bold'
                          : 'border-white/15 bg-white/5 text-white/80 hover:border-white/35',
                      )}
                    >
                      {soldOut ? 'Sold out: ' : on ? '✓ ' : '+ '}{s.label}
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
                  const soldOut = isOptionSoldOut('sauce', s.id, stockMap)
                  return (
                    <button
                      key={s.id}
                      type="button"
                      disabled={soldOut}
                      onClick={() => toggle(sauces, setSauces, s.id)}
                      aria-pressed={on}
                      className={cx(
                        'rounded-full border px-4 py-2 font-editorial text-[12px] font-bold transition-all disabled:cursor-not-allowed disabled:opacity-35',
                        on
                          ? 'border-[#F5C044] bg-[#F5C044] text-[#0E291E]'
                          : 'border-white/15 bg-white/5 text-white/85 hover:border-white/35',
                      )}
                    >
                      {soldOut ? `Sold out: ${s.label}` : on ? `✓ ${s.label}` : s.label}
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Step 5: Meal Deal */}
            <div>
              <Step n={availableExtras.length > 0 ? '05' : '04'} label="Upgrade to Meal Deal" hint={`+${gbp(MEAL_DEAL.price)}`} />
              <div className="mt-4 rounded-2xl border border-[#F5C044]/30 bg-[#0E291E]/60 p-4 sm:p-5">
                <label className="flex cursor-pointer items-start gap-3">
                  <input
                    type="checkbox"
                    checked={meal}
                    onChange={(e) => setMeal(e.target.checked)}
                    className="mt-0.5 h-5 w-5 rounded accent-[#F5C044]"
                  />
                  <div className="flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-editorial text-[13px] font-bold text-[#F5C044]">
                        {MEAL_DEAL.label} (+{gbp(MEAL_DEAL.price)})
                      </span>
                      <span className="rounded-full bg-[#F5C044] px-2.5 py-0.5 font-editorial text-[10px] font-extrabold text-[#0E291E]">
                        {MEAL_DEAL.saving}
                      </span>
                    </div>
                    <p className="mt-1 font-editorial text-[12px] text-white/75">
                      {MEAL_DEAL.detail}.
                    </p>
                  </div>
                </label>

                {meal && (
                  <div className="mt-4 space-y-4 border-t border-white/15 pt-4">
                    <div>
                      <span className="block font-editorial text-[11px] font-bold uppercase tracking-[0.14em] text-[#F5C044]">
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
                                'rounded-xl border px-3 py-2 text-left font-editorial text-[11px] font-bold transition',
                                isSelected
                                  ? 'border-[#F5C044] bg-[#F5C044] text-[#0E291E]'
                                  : 'border-white/15 bg-white/5 text-white/85 hover:border-white/35',
                              )}
                            >
                              {isSelected ? '✓ ' : ''}{drink.name}
                            </button>
                          )
                        })}
                      </div>
                    </div>

                    <div>
                      <span className="block font-editorial text-[11px] font-bold uppercase tracking-[0.14em] text-[#F5C044]">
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
                                'flex items-center justify-between rounded-xl border px-3 py-2 text-left font-editorial text-[11px] font-bold transition',
                                isSelected
                                  ? 'border-[#F5C044] bg-[#F5C044] text-[#0E291E]'
                                  : 'border-white/15 bg-white/5 text-white/85 hover:border-white/35',
                              )}
                            >
                              <span className="truncate pr-1">{isSelected ? '✓ ' : ''}{snack.name}</span>
                              <span className={cx('text-[9px] uppercase shrink-0', isSelected ? 'text-[#0E291E]/70' : 'text-white/65')}>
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
              <label htmlFor="builder-notes" className="block font-editorial text-[11px] font-bold uppercase tracking-[0.18em] text-white/70">
                Kitchen Notes / Allergens
              </label>
              <input
                id="builder-notes"
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g. Extra crispy skin, sauce on the side..."
                className="mt-2 w-full rounded-xl border border-white/15 bg-[#0E291E]/70 px-4 py-2.5 font-editorial text-[13px] text-white placeholder:text-white/55 focus:border-[#F5C044] focus:outline-none"
              />
            </div>

            {/* Fulfillment & Add Bar */}
            <div className="rounded-[24px] border border-white/15 bg-[#0E291E] p-5 space-y-5">
              <FulfillmentSwitcher variant="expanded" showTiming={true} tone="dark" />

              <div className="flex flex-wrap items-center justify-between gap-4 border-t border-white/15 pt-5">
                <div>
                  <p className="font-editorial text-[11px] font-bold uppercase tracking-[0.18em] text-white/65">
                    Custom Total
                  </p>
                  <p className="font-editorial text-3xl font-extrabold text-[#F5C044] tabular-nums">{gbp(total)}</p>
                </div>

                <div className="flex items-center gap-3">
                  {(extras.length > 0 || salads.length > 0 || sauces.length > 0 || meal) && (
                    <button
                      type="button"
                      onClick={() => { setExtras([]); setSalads([]); setSauces([]); setMeal(false); setNotes(''); setActivePreset(null) }}
                      className="font-editorial text-[12px] font-bold text-white/70 transition hover:text-white"
                    >
                      Reset
                    </button>
                  )}
                  {isOutOfStock ? (
                    <div className="rounded-full bg-rose-500/20 border border-rose-400/35 px-7 py-3.5 font-editorial text-[12px] font-bold text-rose-200">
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
                      className="rounded-full bg-[#F5C044] px-8 py-4 font-editorial text-[13px] font-extrabold text-[#0E291E] transition hover:bg-[#f7cc63] active:scale-[0.98] shadow-lg"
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
      <span className="font-mono text-[11px] font-bold text-[#F5C044]">{n}</span>
      <span className="h-px w-4 bg-[#F5C044]/40 self-center" aria-hidden="true" />
      <span className="font-editorial text-[12px] font-bold uppercase tracking-[0.16em] text-white">
        {label}
      </span>
      {hint && <span className="font-editorial text-[12px] text-white/65">· {hint}</span>}
    </div>
  )
}
