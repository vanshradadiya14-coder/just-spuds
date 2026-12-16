import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import SmartImage from '../components/SmartImage'
import AllergenLine from '../components/AllergenLine'
import Reveal from '../components/Reveal'
import FulfillmentSwitcher from '../components/FulfillmentSwitcher'
import { MEAL_DEAL, extrasFor, optionPrice } from '../data/menu'
import { getOnlineProductById, getOnlineProducts, getSauces, isProductSoldOut, subscribeMenu } from '../services/menuStore'
import { useCart } from '../hooks/useCart'
import { cx, gbp } from '../utils/format'
import { isOptionSoldOut, subscribeStock } from '../services/orderStore'
import { isGlutenFreeChoice } from '../utils/allergens'
import { useDocumentMeta } from '../hooks/useDocumentMeta'

export default function ProductPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const [product, setProduct] = useState(() => (id ? getOnlineProductById(id) : undefined))

  useDocumentMeta({
    title: product
      ? `${product.name} ${product.calories ? `(${product.calories} kcal, ` : '('}${gbp(product.price)})`
      : 'Product Details',
    description: product
      ? `Order ${product.name} from Just Spuds in Aylesbury. ${product.description} Fresh King Edward potato with custom extras.`
      : undefined,
    noindex: !product,
  })

  const [availableSauces, setAvailableSauces] = useState(() => getSauces())

  useEffect(() => {
    setProduct(id ? getOnlineProductById(id) : undefined)
    return subscribeMenu(() => {
      setProduct(id ? getOnlineProductById(id) : undefined)
      setAvailableSauces(getSauces())
    })
  }, [id])

  const [stockMap, setStockMap] = useState<Record<string, boolean>>({})
  useEffect(() => subscribeStock(setStockMap), [])
  const isOutOfStock = product ? isProductSoldOut(product, stockMap) : false
  const { add, open, fulfilment, storeStatus, kitchenPause, isScheduled } = useCart()

  const [pickedExtras, setExtras] = useState<string[]>([])
  const [pickedSauces, setSauces] = useState<string[]>([])
  const [meal, setMeal] = useState(false)
  const [mealDrink, setMealDrink] = useState<string>(MEAL_DEAL.drinkOptions[0].id)
  const [mealSnack, setMealSnack] = useState<string>(MEAL_DEAL.snackOptions[0].id)
  const [qty, setQty] = useState(1)
  const [notes, setNotes] = useState('')

  // A topping that sells out while this page is open drops off the order.
  const extras = pickedExtras.filter((x) => !isOptionSoldOut('extra', x, stockMap))
  const sauces = pickedSauces.filter((x) => !isOptionSoldOut('sauce', x, stockMap))

  useEffect(() => {
    setExtras([])
    setSauces([])
    setMeal(false)
    setMealDrink(MEAL_DEAL.drinkOptions[0].id)
    setMealSnack(MEAL_DEAL.snackOptions[0].id)
    setQty(1)
    setNotes('')
  }, [id])

  if (!product) {
    return (
      <div className="bg-[#FAF8F4] px-5 pb-32 pt-[160px] text-center">
        <p className="font-editorial text-3xl sm:text-4xl font-extrabold text-[#0E291E]">
          We can&rsquo;t find that dish
        </p>
        <Link
          to="/menu"
          className="mt-6 inline-block rounded-full bg-[#0E291E] px-7 py-3.5 font-editorial text-[13px] font-bold text-white hover:bg-[#183D2E]"
        >
          Back to the menu →
        </Link>
      </div>
    )
  }

  const available = extrasFor(product)
  const chosen = [
    ...available.filter((o) => extras.includes(o.id)),
    ...availableSauces.filter((o) => sauces.includes(o.id)),
  ]
  const unit =
    product.price +
    extras.reduce((n, x) => n + optionPrice(x, product.category), 0) +
    (meal ? MEAL_DEAL.price : 0)

  const related = getOnlineProducts().filter((p) => p.category === product.category && p.id !== product.id).slice(0, 4)
  const toggle = (list: string[], set: (v: string[]) => void, x: string) =>
    set(list.includes(x) ? list.filter((i) => i !== x) : [...list, x])

  return (
    <div className="bg-[#FAF8F4] text-[#0E291E]">
      <div className="pb-24 pt-[116px] sm:pt-[136px]">
        <div className="mx-auto max-w-[1400px] px-5 sm:px-8">
          <nav className="flex items-center gap-2.5 font-editorial text-[12px] font-semibold text-[#5A6560]" aria-label="Breadcrumb">
            <Link to="/menu" className="hover:text-[#0E291E] transition">Menu</Link>
            <span aria-hidden="true">/</span>
            <span className="text-[#0E291E] font-bold">{product.name}</span>
          </nav>

          <div className="mt-8 grid gap-10 lg:grid-cols-[1fr_1.05fr] lg:gap-16">
            {/* Full-Bleed Sticky Dish Photo */}
            <div className="lg:sticky lg:top-28 lg:self-start">
              <div className="relative aspect-[4/3] overflow-hidden rounded-[32px] bg-[#EAE6DC] shadow-[0_24px_56px_-22px_rgba(14,41,30,0.28)]">
                <SmartImage
                  src={product.image}
                  alt={product.name}
                  fallbackLabel={product.name}
                  className="h-full w-full"
                  cover
                />
              </div>
            </div>

            {/* Dish Details & Customiser */}
            <div>
              <div className="flex flex-wrap items-center gap-2">
                {product.vegetarian && (
                  <span className="rounded-full bg-[#EAF3EE] px-3 py-1 font-editorial text-[11px] font-bold text-[#1D5C3E]">
                    Vegetarian
                  </span>
                )}
                {isGlutenFreeChoice(product, chosen) && (
                  <span className="rounded-full bg-[#F5C044]/30 px-3 py-1 font-editorial text-[11px] font-bold text-[#0E291E]">
                    Gluten-Free
                  </span>
                )}
                {product.calories && (
                  <span className="rounded-full border border-[#0E291E]/15 bg-white px-3 py-1 font-editorial text-[11px] font-semibold text-[#4E5C55]">
                    {product.calories} kcal{product.protein ? ` · ${product.protein} protein` : ''}
                  </span>
                )}
              </div>

              <h1 className="mt-4 font-editorial text-[38px] sm:text-[54px] font-extrabold leading-[0.98] tracking-[-0.03em] text-[#0E291E]">
                {product.name}
              </h1>

              <p className="mt-4 max-w-lg font-editorial text-[15px] leading-relaxed text-[#4E5C55]">
                {product.description}
              </p>

              <p className="mt-5 font-editorial text-3xl sm:text-4xl font-extrabold tabular-nums text-[#0E291E]">
                {gbp(product.price)}
              </p>

              <div className="mt-5 max-w-lg">
                <AllergenLine product={product} chosen={chosen} />
              </div>

              {available.length > 0 && (
                <fieldset className="mt-8 rounded-[24px] border border-[#0E291E]/[0.08] bg-white p-5">
                  <legend className="font-editorial text-[11px] font-bold uppercase tracking-[0.16em] text-[#4E5C55] px-1">
                    Extra Toppings &amp; Melts
                  </legend>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {available.map((t) => {
                      const already = product.baseToppings.includes(t.id)
                      const soldOut = isOptionSoldOut('extra', t.id, stockMap)
                      const on = extras.includes(t.id)
                      return (
                        <button
                          key={t.id}
                          type="button"
                          disabled={already || soldOut}
                          aria-pressed={on}
                          onClick={() => toggle(extras, setExtras, t.id)}
                          className={cx(
                            'rounded-xl border px-4 py-2.5 font-editorial text-[12px] font-bold transition-all duration-300 disabled:cursor-not-allowed disabled:opacity-40',
                            on
                              ? 'border-[#0E291E] bg-[#0E291E] text-white'
                              : 'border-[#0E291E]/15 bg-[#FAF8F4] text-[#0E291E] hover:border-[#0E291E]/40',
                          )}
                        >
                          {t.label}
                          <span className={cx('ml-2 tabular-nums', on ? 'text-[#F5C044]' : 'text-[#1D5C3E]')}>
                            {already ? 'Included' : soldOut ? 'Sold out' : `+${gbp(t.price)}`}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                </fieldset>
              )}

              {product.sauces && (
                <fieldset className="mt-5 rounded-[24px] border border-[#0E291E]/[0.08] bg-white p-5">
                  <legend className="font-editorial text-[11px] font-bold uppercase tracking-[0.16em] text-[#4E5C55] px-1">
                    Complimentary House Sauces
                  </legend>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {availableSauces.map((s) => {
                      const on = sauces.includes(s.id)
                      const soldOut = isOptionSoldOut('sauce', s.id, stockMap)
                      return (
                        <button
                          key={s.id}
                          type="button"
                          disabled={soldOut}
                          aria-pressed={on}
                          onClick={() => toggle(sauces, setSauces, s.id)}
                          className={cx(
                            'rounded-full border px-4 py-2 font-editorial text-[12px] font-bold transition-all duration-300 disabled:cursor-not-allowed disabled:opacity-40',
                            on
                              ? 'border-[#0E291E] bg-[#0E291E] text-[#F5C044]'
                              : 'border-[#0E291E]/15 bg-[#FAF8F4] text-[#0E291E] hover:border-[#0E291E]/40',
                          )}
                        >
                          {soldOut ? `Sold out: ${s.label}` : on ? `✓ ${s.label}` : s.label}
                        </button>
                      )
                    })}
                  </div>
                </fieldset>
              )}

              {product.mealEligible && (
                <div className="mt-5 rounded-[24px] border border-[#0E291E]/15 bg-white p-5 space-y-4">
                  <label className="flex cursor-pointer items-start gap-3.5">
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
                    <div className="pt-4 border-t border-[#0E291E]/10 space-y-4">
                      <div>
                        <div className="flex items-center justify-between">
                          <span className="font-editorial text-[11px] font-bold uppercase tracking-[0.14em] text-[#0E291E]">
                            1. Select Cold Drink
                          </span>
                          <span className="font-editorial text-[11px] text-[#5A6560]">Excl. Red Bull &amp; OJ</span>
                        </div>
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
                        <span className="block font-editorial text-[11px] font-bold uppercase tracking-[0.14em] text-[#0E291E]">
                          2. Select Crisps or Chocolate
                        </span>
                        <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-[190px] overflow-y-auto pr-1 no-scrollbar">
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

              <div className="mt-5">
                <FulfillmentSwitcher variant="expanded" showTiming={true} />
              </div>

              <div className="mt-5">
                <label htmlFor="product-notes" className="block font-editorial text-[11px] font-bold uppercase tracking-[0.16em] text-[#4E5C55]">
                  Kitchen Notes / Allergens
                </label>
                <input
                  id="product-notes"
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="e.g. Extra crispy skin, sauce on the side..."
                  className="mt-2 w-full rounded-xl border border-[#0E291E]/15 bg-white px-4 py-2.5 font-editorial text-[13px] text-[#0E291E] placeholder:text-[#5A6560] focus:border-[#1D5C3E] focus:outline-none"
                />
              </div>

              <div className="mt-7 flex items-center gap-3.5 border-t border-[#0E291E]/10 pt-6">
                <div className="flex items-center rounded-full border border-[#0E291E]/15 bg-white">
                  <button
                    type="button"
                    onClick={() => setQty((q) => Math.max(1, q - 1))}
                    aria-label="Decrease quantity"
                    className="grid h-12 w-11 place-items-center text-[#4E5C55] hover:text-[#0E291E] font-bold"
                  >
                    −
                  </button>
                  <span className="min-w-7 text-center font-editorial text-base font-extrabold tabular-nums" aria-live="polite">
                    {qty}
                  </span>
                  <button
                    type="button"
                    onClick={() => setQty((q) => Math.min(99, q + 1))}
                    aria-label="Increase quantity"
                    className="grid h-12 w-11 place-items-center text-[#4E5C55] hover:text-[#0E291E] font-bold"
                  >
                    +
                  </button>
                </div>

                {isOutOfStock ? (
                  <div className="flex-1 rounded-full bg-rose-50 py-4 text-center font-editorial text-[12px] font-bold uppercase tracking-[0.14em] text-rose-700">
                    Sold Out Today
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      add(product, {
                        extras,
                        sauces,
                        meal,
                        mealDrink: meal ? mealDrink : undefined,
                        mealSnack: meal ? mealSnack : undefined,
                        notes: notes.trim() || undefined,
                        qty,
                      })
                      open()
                    }}
                    className="flex-1 flex items-center justify-between rounded-full bg-[#0E291E] px-7 py-4 font-editorial text-[13px] font-bold text-white transition hover:bg-[#183D2E] active:scale-[0.98] shadow-lg"
                  >
                    <span>
                      {(storeStatus.isKitchenPaused || kitchenPause.isPaused || isScheduled)
                        ? (fulfilment === 'delivery' ? 'Add Scheduled Delivery' : 'Add Scheduled Pick Up')
                        : (fulfilment === 'delivery' ? 'Add for Delivery' : 'Add for Pick Up')}
                    </span>
                    <span className="font-editorial text-lg font-extrabold text-[#F5C044] tabular-nums">{gbp(unit * qty)}</span>
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => navigate('/menu')}
                className="mt-6 inline-flex items-center gap-2 font-editorial text-[12px] font-bold text-[#4E5C55] hover:text-[#0E291E] transition"
              >
                ← Back to full menu
              </button>
            </div>
          </div>
        </div>
      </div>

      {related.length > 0 && (
        <section className="border-t border-[#0E291E]/[0.08] bg-[#F2EFE8]/60 py-20 sm:py-24">
          <div className="mx-auto max-w-[1400px] px-5 sm:px-8">
            <Reveal>
              <h2 className="border-b border-[#0E291E]/10 pb-5 font-editorial text-3xl font-extrabold text-[#0E291E]">
                More{' '}
                <span className="font-serif-accent italic font-normal text-[#1D5C3E] text-[36px]">
                  like this
                </span>
              </h2>
            </Reveal>
            <ul className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
              {related.map((p) => (
                <li key={p.id}>
                  <Link to={`/menu/${p.id}`} className="group block">
                    <div className="aspect-[4/3] overflow-hidden rounded-[24px] bg-[#EAE6DC] shadow-sm">
                      <SmartImage
                        src={p.image}
                        alt={p.name}
                        fallbackLabel={p.name}
                        className="h-full w-full"
                        imgClassName="transition-transform duration-700 ease-cine group-hover:scale-[1.06]"
                        cover
                      />
                    </div>
                    <div className="mt-3.5 flex items-baseline justify-between gap-2 px-1">
                      <h3 className="font-editorial text-[17px] font-bold text-[#0E291E] group-hover:text-[#1D5C3E] transition-colors">
                        {p.name}
                      </h3>
                      <span className="font-editorial text-[15px] font-extrabold tabular-nums text-[#0E291E] shrink-0">
                        {gbp(p.price)}
                      </span>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}
    </div>
  )
}
