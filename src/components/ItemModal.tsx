import { useState, useEffect, useMemo } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import SmartImage from './SmartImage'
import AllergenLine from './AllergenLine'
import {
  type Product, MEAL_DEAL, extrasFor, optionPrice, NUTRITION_MAP, FRESH_SALAD_OPTIONS,
} from '../data/menu'
import { getSauces, isProductSoldOut, subscribeMenu } from '../services/menuStore'
import { useCart } from '../hooks/useCart'
import { isOptionSoldOut, subscribeStock, type StockOptionKind } from '../services/orderStore'
import { cx, gbp } from '../utils/format'
import { isGlutenFreeChoice } from '../utils/allergens'

interface ItemModalProps {
  product: Product | null
  isOpen: boolean
  onClose: () => void
}

export default function ItemModal({ product, isOpen, onClose }: ItemModalProps) {
  const { add, open, fulfilment, setFulfilment, storeStatus, kitchenPause, isScheduled } = useCart()

  const [availableSauces, setAvailableSauces] = useState(() => getSauces())
  const [pickedExtras, setExtras] = useState<string[]>([])
  const [pickedSalads, setSalads] = useState<string[]>([])
  const [pickedSauces, setSauces] = useState<string[]>([])
  const [meal, setMeal] = useState(false)
  const [qty, setQty] = useState(1)
  const [notes, setNotes] = useState('')

  useEffect(() => {
    return subscribeMenu(() => setAvailableSauces(getSauces()))
  }, [])

  const [stockMap, setStockMap] = useState<Record<string, boolean>>({})
  useEffect(() => subscribeStock(setStockMap), [])

  // A topping that sells out while this is open drops off the order.
  const isSoldOut = (kind: StockOptionKind, id: string) => isOptionSoldOut(kind, id, stockMap)
  const extras = pickedExtras.filter((id) => !isSoldOut('extra', id))
  const salads = pickedSalads.filter((id) => !isSoldOut('salad', id))
  const sauces = pickedSauces.filter((id) => !isSoldOut('sauce', id))

  const [mealDrink, setMealDrink] = useState<string>(MEAL_DEAL.drinkOptions[0].id)
  const [mealSnack, setMealSnack] = useState<string>(MEAL_DEAL.snackOptions[0].id)

  useEffect(() => {
    if (product) {
      setExtras([])
      setSalads([])
      setSauces([])
      setMeal(false)
      setMealDrink(MEAL_DEAL.drinkOptions[0].id)
      setMealSnack(MEAL_DEAL.snackOptions[0].id)
      setQty(1)
      setNotes('')
    }
  }, [product])

  useEffect(() => {
    if (isOpen) document.body.style.overflow = 'hidden'
    else document.body.style.overflow = ''
    return () => { document.body.style.overflow = '' }
  }, [isOpen])

  const availableExtras = product ? extrasFor(product) : []

  const liveMacros = useMemo(() => {
    if (!product) return { cal: 0, prot: 0, carb: 0, fat: 0 }
    let cal = product.calories ?? 450
    let prot = parseInt(product.protein?.replace(/\D/g, '') ?? '20', 10)
    let carb = parseInt(product.carbs?.replace(/\D/g, '') ?? '60', 10)
    let fat = parseInt(product.fat?.replace(/\D/g, '') ?? '15', 10)

    extras.forEach((extId) => {
      const extraNut = NUTRITION_MAP[extId]
      if (extraNut) {
        cal += extraNut.calories
        prot += extraNut.protein
        carb += extraNut.carbs
        fat += extraNut.fat
      }
    })

    if (meal) {
      cal += 150
      carb += 35
    }

    return { cal, prot, carb, fat }
  }, [product, extras, meal])

  if (!product) return null

  const unitPrice =
    product.price +
    extras.reduce((n, x) => n + optionPrice(x, product.category), 0) +
    (meal ? MEAL_DEAL.price : 0)

  const totalPrice = unitPrice * qty
  const chosen = [
    ...availableExtras.filter((o) => extras.includes(o.id)),
    ...FRESH_SALAD_OPTIONS.filter((o) => salads.includes(o.id)),
    ...availableSauces.filter((o) => sauces.includes(o.id)),
  ]

  const toggleExtra = (id: string) =>
    setExtras((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))

  const toggleSalad = (id: string) =>
    setSalads((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))

  const toggleSauce = (id: string) =>
    setSauces((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))

  const handleAddToCart = () => {
    add(product, {
      extras,
      salads,
      sauces,
      meal,
      mealDrink: meal ? mealDrink : undefined,
      mealSnack: meal ? mealSnack : undefined,
      notes: notes.trim() || undefined,
      qty,
    })
    onClose()
    open()
  }

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          className="fixed inset-0 z-[200] flex items-center [align-items:safe_center] justify-center p-3 sm:p-6 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-label={product.name}
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-[#0E291E]/75 backdrop-blur-sm"
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 18 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 18 }}
            transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
            className="relative w-full max-w-xl overflow-hidden rounded-[32px] bg-[#FAF8F4] text-[#0E291E] shadow-2xl z-10 my-auto max-h-[92vh] flex flex-col border border-[#0E291E]/10"
          >
            {/* Close Button */}
            <button
              type="button"
              onClick={onClose}
              className="absolute right-4 top-4 z-20 grid h-9 w-9 place-items-center rounded-full bg-black/55 text-white backdrop-blur-md transition hover:bg-[#0E291E]"
              aria-label="Close dialog"
            >
              <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <path d="M4 4l8 8M12 4l-8 8" />
              </svg>
            </button>

            <div className="overflow-y-auto flex-1 no-scrollbar">
              {/* Full-Bleed Food Photo Header */}
              <div className="relative aspect-[16/10] w-full overflow-hidden bg-[#0E291E]">
                <SmartImage
                  src={product.image}
                  alt={product.name}
                  fallbackLabel={product.name}
                  className="h-full w-full"
                  cover
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#0E291E]/90 via-[#0E291E]/25 to-transparent" />
                <div className="absolute bottom-4 left-5 right-5 flex items-end justify-between gap-4 text-white">
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5 mb-2">
                      {product.vegetarian && (
                        <span className="rounded-full bg-[#1D5C3E] px-2.5 py-0.5 font-editorial text-[10px] font-bold text-white">
                          Vegetarian
                        </span>
                      )}
                      {isGlutenFreeChoice(product, chosen) && (
                        <span className="rounded-full bg-[#F5C044] px-2.5 py-0.5 font-editorial text-[10px] font-bold text-[#0E291E]">
                          Gluten-Free
                        </span>
                      )}
                      <span className="rounded-full bg-black/45 px-2.5 py-0.5 font-editorial text-[11px] font-medium text-white backdrop-blur-sm">
                        {liveMacros.cal} kcal · {liveMacros.prot}g protein
                      </span>
                    </div>
                    <h2 className="font-editorial text-[24px] sm:text-[30px] font-extrabold leading-tight text-white">
                      {product.name}
                    </h2>
                  </div>

                  <span className="font-editorial text-2xl font-extrabold text-[#F5C044] tabular-nums shrink-0">
                    {gbp(product.price)}
                  </span>
                </div>
              </div>

              <div className="p-5 sm:p-6 space-y-5">
                <p className="font-editorial text-[14px] leading-relaxed text-[#4E5C55]">
                  {product.description}
                </p>

                <AllergenLine product={product} chosen={chosen} />

                {/* Extras Selection */}
                {availableExtras.length > 0 && (
                  <fieldset className="rounded-[22px] border border-[#0E291E]/[0.08] bg-white p-4">
                    <legend className="font-editorial text-[11px] font-bold uppercase tracking-[0.16em] text-[#4E5C55] px-1">
                      Extra Toppings &amp; Melts
                    </legend>
                    <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
                      {availableExtras.map((t) => {
                        const already = product.baseToppings.includes(t.id)
                        const soldOut = isSoldOut('extra', t.id)
                        const isSelected = extras.includes(t.id)
                        return (
                          <button
                            key={t.id}
                            type="button"
                            disabled={already || soldOut}
                            onClick={() => toggleExtra(t.id)}
                            className={cx(
                              'flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-left transition-all',
                              isSelected
                                ? 'border-[#0E291E] bg-[#0E291E] text-white'
                                : 'border-[#0E291E]/10 bg-[#FAF8F4] text-[#0E291E] hover:border-[#0E291E]/35',
                              (already || soldOut) && 'opacity-40 cursor-not-allowed',
                            )}
                          >
                            <span className="font-editorial text-[12px] font-semibold">
                              {isSelected ? '✓ ' : '+ '}{t.label}
                            </span>
                            <span className={cx('font-editorial text-[11px] tabular-nums font-bold', isSelected ? 'text-[#F5C044]' : 'text-[#1D5C3E]')}>
                              {already ? 'Included' : soldOut ? 'Sold out' : `+${gbp(t.price)}`}
                            </span>
                          </button>
                        )
                      })}
                    </div>
                  </fieldset>
                )}

                {/* Fresh Salad Selection */}
                {['SPUDS', 'WRAPS', 'RICE_BOXES', 'BAGUETTES', 'PANINIS', 'SALADS'].includes(product.category) && (
                  <fieldset className="rounded-[22px] border border-[#0E291E]/[0.08] bg-white p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <legend className="font-editorial text-[11px] font-bold uppercase tracking-[0.16em] text-[#1D5C3E]">
                        Fresh Salad · Complimentary
                      </legend>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setSalads(FRESH_SALAD_OPTIONS.filter((s) => !isSoldOut('salad', s.id)).map((s) => s.id))}
                          className="rounded-full bg-[#1D5C3E] px-3 py-1 font-editorial text-[10px] font-bold text-white hover:bg-[#0E291E] transition"
                        >
                          All Salad
                        </button>
                        <button
                          type="button"
                          onClick={() => setSalads([])}
                          className="rounded-full border border-[#0E291E]/15 bg-[#FAF8F4] px-3 py-1 font-editorial text-[10px] font-semibold text-[#4E5C55] hover:text-[#0E291E] transition"
                        >
                          Clear
                        </button>
                      </div>
                    </div>
                    <div className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {FRESH_SALAD_OPTIONS.map((s) => {
                        const isSelected = salads.includes(s.id)
                        const soldOut = isSoldOut('salad', s.id)
                        return (
                          <button
                            key={s.id}
                            type="button"
                            disabled={soldOut}
                            onClick={() => toggleSalad(s.id)}
                            className={cx(
                              'rounded-xl border px-2.5 py-2 text-left font-editorial text-[11px] font-semibold transition-all truncate disabled:cursor-not-allowed disabled:opacity-40',
                              isSelected
                                ? 'border-[#1D5C3E] bg-[#1D5C3E] text-white'
                                : 'border-[#0E291E]/10 bg-[#FAF8F4] text-[#0E291E] hover:border-[#0E291E]/30',
                            )}
                          >
                            {soldOut ? 'Sold out: ' : isSelected ? '✓ ' : '+ '}{s.label}
                          </button>
                        )
                      })}
                    </div>
                  </fieldset>
                )}

                {/* Signature Sauces */}
                {product.sauces && (
                  <fieldset className="rounded-[22px] border border-[#0E291E]/[0.08] bg-white p-4">
                    <legend className="font-editorial text-[11px] font-bold uppercase tracking-[0.16em] text-[#4E5C55] px-1">
                      Complimentary House Sauces
                    </legend>
                    <div className="mt-2.5 flex flex-wrap gap-2">
                      {availableSauces.map((s) => {
                        const isSelected = sauces.includes(s.id)
                        const soldOut = isSoldOut('sauce', s.id)
                        return (
                          <button
                            key={s.id}
                            type="button"
                            disabled={soldOut}
                            onClick={() => toggleSauce(s.id)}
                            className={cx(
                              'rounded-full border px-3.5 py-1.5 font-editorial text-[11px] font-bold transition-all disabled:cursor-not-allowed disabled:opacity-40',
                              isSelected
                                ? 'border-[#0E291E] bg-[#0E291E] text-[#F5C044]'
                                : 'border-[#0E291E]/15 bg-[#FAF8F4] text-[#0E291E] hover:border-[#0E291E]/35',
                            )}
                          >
                            {soldOut ? `Sold out: ${s.label}` : isSelected ? `✓ ${s.label}` : s.label}
                          </button>
                        )
                      })}
                    </div>
                  </fieldset>
                )}

                {/* Meal Deal Upgrade */}
                {product.mealEligible && (
                  <div className="rounded-[22px] border border-[#0E291E]/15 bg-white p-4 space-y-4">
                    <label className="flex cursor-pointer items-start gap-3">
                      <input
                        type="checkbox"
                        checked={meal}
                        onChange={(e) => setMeal(e.target.checked)}
                        className="mt-0.5 h-5 w-5 rounded accent-[#0E291E]"
                      />
                      <div className="flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-editorial text-[13px] font-bold text-[#0E291E]">
                            {MEAL_DEAL.label} (+{gbp(MEAL_DEAL.price)})
                          </span>
                          <span className="rounded-full bg-[#F5C044] px-2.5 py-0.5 font-editorial text-[10px] font-extrabold text-[#0E291E]">
                            {MEAL_DEAL.saving}
                          </span>
                        </div>
                        <p className="mt-1 font-editorial text-[12px] text-[#4E5C55]">
                          {MEAL_DEAL.detail}.
                        </p>
                      </div>
                    </label>

                    {meal && (
                      <div className="pt-3 border-t border-[#0E291E]/10 space-y-4">
                        <div>
                          <div className="flex items-center justify-between">
                            <span className="font-editorial text-[11px] font-bold uppercase tracking-[0.12em] text-[#0E291E]">
                              1. Choose Cold Drink
                            </span>
                            <span className="font-editorial text-[11px] text-[#5A6560]">
                              Excl. Red Bull &amp; OJ
                            </span>
                          </div>
                          <div className="mt-2 grid grid-cols-2 sm:grid-cols-3 gap-1.5">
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
                                      ? 'border-[#0E291E] bg-[#0E291E] text-[#F5C044]'
                                      : 'border-[#0E291E]/15 bg-[#FAF8F4] text-[#0E291E] hover:border-[#0E291E]/35',
                                  )}
                                >
                                  {isSelected ? '✓ ' : ''}{drink.name}
                                </button>
                              )
                            })}
                          </div>
                        </div>

                        <div>
                          <span className="block font-editorial text-[11px] font-bold uppercase tracking-[0.12em] text-[#0E291E]">
                            2. Choose Crisps or Chocolate
                          </span>
                          <div className="mt-2 grid grid-cols-2 gap-1.5 max-h-[175px] overflow-y-auto pr-1 no-scrollbar">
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
                                      ? 'border-[#0E291E] bg-[#0E291E] text-[#F5C044]'
                                      : 'border-[#0E291E]/15 bg-[#FAF8F4] text-[#0E291E] hover:border-[#0E291E]/35',
                                  )}
                                >
                                  <span className="truncate pr-1">{isSelected ? '✓ ' : ''}{snack.name}</span>
                                  <span className={cx('text-[9px] uppercase shrink-0', isSelected ? 'text-white/65' : 'text-[#5A6560]')}>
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
                )}

                {/* Compact Pick Up vs Delivery */}
                <div className="grid grid-cols-2 gap-2 rounded-full border border-[#0E291E]/10 bg-white p-1.5">
                  <button
                    type="button"
                    onClick={() => setFulfilment('pickup')}
                    className={cx(
                      'rounded-full py-2.5 px-3 text-center font-editorial text-[12px] font-bold transition',
                      fulfilment === 'pickup'
                        ? 'bg-[#0E291E] text-white'
                        : 'text-[#4E5C55] hover:text-[#0E291E]',
                    )}
                  >
                    Store Pick Up · ~15m
                  </button>
                  <button
                    type="button"
                    onClick={() => setFulfilment('delivery')}
                    className={cx(
                      'rounded-full py-2.5 px-3 text-center font-editorial text-[12px] font-bold transition',
                      fulfilment === 'delivery'
                        ? 'bg-[#0E291E] text-white'
                        : 'text-[#4E5C55] hover:text-[#0E291E]',
                    )}
                  >
                    Delivery · 25–35m
                  </button>
                </div>

                {/* Notes */}
                <div>
                  <label htmlFor="notes" className="block font-editorial text-[11px] font-bold uppercase tracking-[0.16em] text-[#4E5C55]">
                    Kitchen Notes / Allergens
                  </label>
                  <input
                    id="notes"
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="e.g. Extra crispy skin, sauce on the side..."
                    className="mt-2 w-full rounded-xl border border-[#0E291E]/15 bg-white px-4 py-2.5 font-editorial text-[13px] text-[#0E291E] placeholder:text-[#5A6560] focus:border-[#1D5C3E] focus:outline-none"
                  />
                </div>
              </div>
            </div>

            {/* Bottom Sticky Action Bar */}
            <div className="sticky bottom-0 shrink-0 z-30 border-t border-[#0E291E]/10 bg-white px-5 py-4 flex items-center gap-3.5">
              <div className="flex items-center rounded-full border border-[#0E291E]/15 bg-[#FAF8F4]">
                <button
                  type="button"
                  onClick={() => setQty((q) => Math.max(1, q - 1))}
                  className="grid h-11 w-10 place-items-center text-base font-bold text-[#4E5C55] hover:text-[#0E291E]"
                  aria-label="Decrease quantity"
                >
                  −
                </button>
                <span className="min-w-6 text-center font-editorial text-sm font-extrabold tabular-nums">{qty}</span>
                <button
                  type="button"
                  onClick={() => setQty((q) => Math.min(20, q + 1))}
                  className="grid h-11 w-10 place-items-center text-base font-bold text-[#4E5C55] hover:text-[#0E291E]"
                  aria-label="Increase quantity"
                >
                  +
                </button>
              </div>

              {isProductSoldOut(product, stockMap) ? (
                <div className="flex-1 rounded-full bg-rose-50 py-3.5 px-6 font-editorial text-[12px] font-bold uppercase tracking-[0.12em] text-rose-700 text-center">
                  Sold Out Today
                </div>
              ) : (
                <button
                  type="button"
                  onClick={handleAddToCart}
                  className="flex-1 rounded-full bg-[#0E291E] py-3.5 px-6 font-editorial text-[13px] font-bold text-white transition hover:bg-[#183D2E] active:scale-[0.98] flex items-center justify-between shadow-lg"
                >
                  <span>
                    {(storeStatus.isKitchenPaused || kitchenPause.isPaused || isScheduled)
                      ? (fulfilment === 'delivery' ? 'Add Scheduled Delivery' : 'Add Scheduled Pick Up')
                      : (fulfilment === 'delivery' ? 'Add for Delivery' : 'Add for Pick Up')}
                  </span>
                  <span className="font-editorial text-base font-extrabold text-[#F5C044] tabular-nums">{gbp(totalPrice)}</span>
                </button>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  )
}
