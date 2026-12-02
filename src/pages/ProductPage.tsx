import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import SmartImage from '../components/SmartImage'
import ProductStage from '../components/ProductStage'
import Reveal from '../components/Reveal'
import FulfillmentSwitcher from '../components/FulfillmentSwitcher'
import { MEAL_DEAL, extrasFor, optionPrice } from '../data/menu'
import { getOnlineProductById, getOnlineProducts, getSauces, isProductSoldOut, subscribeMenu } from '../services/menuStore'
import { useCart } from '../hooks/useCart'
import { cx, gbp } from '../utils/format'
import { subscribeStock } from '../services/orderStore'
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

  const [extras, setExtras] = useState<string[]>([])
  const [sauces, setSauces] = useState<string[]>([])
  const [meal, setMeal] = useState(false)
  const [mealDrink, setMealDrink] = useState<string>(MEAL_DEAL.drinkOptions[0].id)
  const [mealSnack, setMealSnack] = useState<string>(MEAL_DEAL.snackOptions[0].id)
  const [qty, setQty] = useState(1)
  const [notes, setNotes] = useState('')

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
      <div className="bg-[#FBF8F1] px-5 pb-32 pt-[160px] text-center">
        <p className="display text-4xl text-[#101B2D]">We can&rsquo;t find that dish</p>
        <Link
          to="/menu"
          className="ul-draw mt-6 inline-block font-body text-[11px] font-semibold uppercase tracking-[0.18em] text-[#101B2D]"
        >
          Back to the menu →
        </Link>
      </div>
    )
  }

  const available = extrasFor(product)
  const unit =
    product.price +
    extras.reduce((n, x) => n + optionPrice(x, product.category), 0) +
    (meal ? MEAL_DEAL.price : 0)

  const related = getOnlineProducts().filter((p) => p.category === product.category && p.id !== product.id).slice(0, 4)
  const toggle = (list: string[], set: (v: string[]) => void, x: string) =>
    set(list.includes(x) ? list.filter((i) => i !== x) : [...list, x])

  return (
    <>
      <div className="bg-[#FBF8F1] pb-24 pt-[116px] sm:pt-[136px]">
        <div className="mx-auto max-w-[1400px] px-5 sm:px-8">
          <nav className="flex items-center gap-2.5 font-body text-[11px] uppercase tracking-[0.16em] text-[#5B6472]" aria-label="Breadcrumb">
            <Link to="/menu" className="ul-draw hover:text-[#101B2D]">Menu</Link>
            <span aria-hidden>/</span>
            <span className="text-[#101B2D] font-semibold">{product.name}</span>
          </nav>

          <div className="mt-8 grid gap-10 lg:grid-cols-[1fr_1.05fr] lg:gap-16">
            {/* Sticky Editorial Dish Stage */}
            <div className="lg:sticky lg:top-28 lg:self-start">
              <div className="rounded-[32px] border border-[#101B2D]/[0.08] bg-[#F3EDE0] p-6 sm:p-10">
                <ProductStage
                  src={product.image}
                  alt={product.name}
                  tone="light"
                  parallax={false}
                  className="mx-auto w-[88%] max-w-[500px]"
                />
              </div>
            </div>

            {/* Dish Details & Customiser */}
            <div>
              <div className="flex flex-wrap items-center gap-2">
                {product.vegetarian && (
                  <span className="rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 font-body text-[10px] font-semibold uppercase tracking-[0.14em] text-emerald-800">
                    Vegetarian
                  </span>
                )}
                {product.glutenFree && (
                  <span className="rounded-full bg-amber-50 border border-amber-200 px-3 py-1 font-body text-[10px] font-semibold uppercase tracking-[0.14em] text-amber-900">
                    Gluten-Free
                  </span>
                )}
                {product.calories && (
                  <span className="rounded-full border border-[#101B2D]/15 bg-white px-3 py-1 font-body text-[10px] font-medium text-[#4A5568]">
                    {product.calories} kcal{product.protein ? ` · ${product.protein} protein` : ''}
                  </span>
                )}
              </div>

              <h1 className="mt-4 display display-tight text-[42px] sm:text-[58px] text-[#101B2D]">
                {product.name}
              </h1>

              <p className="mt-4 max-w-lg font-body text-[15px] leading-relaxed text-[#4A5568]">
                {product.description}
              </p>

              <p className="mt-5 font-display text-4xl tabular-nums text-[#101B2D]">
                {gbp(product.price)}
              </p>

              {available.length > 0 && (
                <fieldset className="mt-8 rounded-2xl border border-[#101B2D]/[0.08] bg-white p-5">
                  <legend className="font-body text-[10px] font-bold uppercase tracking-[0.2em] text-[#5B6472] px-1">
                    Extra Toppings &amp; Melts
                  </legend>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {available.map((t) => {
                      const already = product.baseToppings.includes(t.id)
                      const on = extras.includes(t.id)
                      return (
                        <button
                          key={t.id}
                          type="button"
                          disabled={already}
                          aria-pressed={on}
                          onClick={() => toggle(extras, setExtras, t.id)}
                          className={cx(
                            'rounded-xl border px-4 py-2.5 font-body text-[11px] font-semibold transition-all duration-300 disabled:cursor-not-allowed disabled:opacity-40',
                            on
                              ? 'border-[#101B2D] bg-[#101B2D] text-white'
                              : 'border-[#101B2D]/15 bg-[#FBF8F1]/60 text-[#101B2D] hover:border-[#101B2D]/40',
                          )}
                        >
                          {t.label}
                          <span className={cx('ml-2 tabular-nums', on ? 'text-[#F4B43A]' : 'text-[#B96A09]')}>
                            {already ? 'Included' : `+${gbp(t.price)}`}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                </fieldset>
              )}

              {product.sauces && (
                <fieldset className="mt-5 rounded-2xl border border-[#101B2D]/[0.08] bg-white p-5">
                  <legend className="font-body text-[10px] font-bold uppercase tracking-[0.2em] text-[#5B6472] px-1">
                    Complimentary House Sauces
                  </legend>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {availableSauces.map((s) => {
                      const on = sauces.includes(s.id)
                      return (
                        <button
                          key={s.id}
                          type="button"
                          aria-pressed={on}
                          onClick={() => toggle(sauces, setSauces, s.id)}
                          className={cx(
                            'rounded-full border px-4 py-2 font-body text-[11px] font-semibold transition-all duration-300',
                            on
                              ? 'border-[#101B2D] bg-[#101B2D] text-[#F4B43A]'
                              : 'border-[#101B2D]/15 bg-[#FBF8F1]/60 text-[#101B2D] hover:border-[#101B2D]/40',
                          )}
                        >
                          {on ? `✓ ${s.label}` : s.label}
                        </button>
                      )
                    })}
                  </div>
                </fieldset>
              )}

              {product.mealEligible && (
                <div className="mt-5 rounded-2xl border border-amber-500/35 bg-[#FFFDF8] p-5 space-y-4">
                  <label className="flex cursor-pointer items-start gap-3.5">
                    <input
                      type="checkbox"
                      checked={meal}
                      onChange={(e) => setMeal(e.target.checked)}
                      className="mt-0.5 h-5 w-5 rounded accent-[#101B2D]"
                    />
                    <div className="flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-body text-[12px] font-bold uppercase tracking-[0.12em] text-[#101B2D]">
                          {MEAL_DEAL.label} (+{gbp(MEAL_DEAL.price)})
                        </span>
                        <span className="rounded-full bg-[#F4B43A] px-2.5 py-0.5 font-body text-[9px] font-bold uppercase tracking-wider text-[#101B2D]">
                          {MEAL_DEAL.saving}
                        </span>
                      </div>
                      <p className="mt-1 font-body text-[12px] text-[#4A5568]">
                        {MEAL_DEAL.detail}.
                      </p>
                    </div>
                  </label>

                  {meal && (
                    <div className="pt-4 border-t border-[#101B2D]/10 space-y-4">
                      <div>
                        <div className="flex items-center justify-between">
                          <span className="font-body text-[10px] font-bold uppercase tracking-[0.16em] text-[#101B2D]">
                            1. Select Cold Drink
                          </span>
                          <span className="font-body text-[10px] text-[#5B6472]">Excl. Red Bull &amp; OJ</span>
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
                                  'rounded-xl border px-3 py-2 text-left font-body text-[11px] font-semibold transition',
                                  isSelected
                                    ? 'border-[#101B2D] bg-[#101B2D] text-[#F4B43A]'
                                    : 'border-[#101B2D]/15 bg-white text-[#101B2D] hover:border-[#101B2D]/35',
                                )}
                              >
                                {isSelected ? '✓ ' : ''}{drink.name}
                              </button>
                            )
                          })}
                        </div>
                      </div>

                      <div>
                        <span className="block font-body text-[10px] font-bold uppercase tracking-[0.16em] text-[#101B2D]">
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
                                  'flex items-center justify-between rounded-xl border px-3 py-2 text-left font-body text-[11px] font-semibold transition',
                                  isSelected
                                    ? 'border-[#101B2D] bg-[#101B2D] text-[#F4B43A]'
                                    : 'border-[#101B2D]/15 bg-white text-[#101B2D] hover:border-[#101B2D]/35',
                                )}
                              >
                                <span className="truncate pr-1">{isSelected ? '✓ ' : ''}{snack.name}</span>
                                <span className={cx('text-[9px] uppercase shrink-0', isSelected ? 'text-white/60' : 'text-[#5B6472]')}>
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
                <label htmlFor="product-notes" className="block font-body text-[10px] font-bold uppercase tracking-[0.2em] text-[#5B6472]">
                  Kitchen Notes / Allergens
                </label>
                <input
                  id="product-notes"
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="e.g. Extra crispy skin, sauce on the side..."
                  className="mt-2 w-full rounded-xl border border-[#101B2D]/15 bg-white px-4 py-2.5 font-body text-[13px] text-[#101B2D] placeholder:text-[#5B6472] focus:border-amber-600 focus:outline-none"
                />
              </div>

              <div className="mt-7 flex items-center gap-3.5 border-t border-[#101B2D]/10 pt-6">
                <div className="flex items-center rounded-full border border-[#101B2D]/15 bg-white">
                  <button
                    type="button"
                    onClick={() => setQty((q) => Math.max(1, q - 1))}
                    aria-label="Decrease quantity"
                    className="grid h-12 w-11 place-items-center text-[#4A5568] hover:text-[#101B2D] font-semibold"
                  >
                    −
                  </button>
                  <span className="min-w-7 text-center font-body text-base font-bold tabular-nums" aria-live="polite">
                    {qty}
                  </span>
                  <button
                    type="button"
                    onClick={() => setQty((q) => Math.min(99, q + 1))}
                    aria-label="Increase quantity"
                    className="grid h-12 w-11 place-items-center text-[#4A5568] hover:text-[#101B2D] font-semibold"
                  >
                    +
                  </button>
                </div>

                {isOutOfStock ? (
                  <div className="flex-1 rounded-full bg-rose-50 py-4 text-center font-body text-[11px] font-bold uppercase tracking-[0.16em] text-rose-700">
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
                    className="flex-1 flex items-center justify-between rounded-full bg-[#101B2D] px-7 py-4 font-body text-[11px] font-bold uppercase tracking-[0.16em] text-white transition hover:bg-[#1B2C47] active:scale-[0.98]"
                  >
                    <span>
                      {(storeStatus.isKitchenPaused || kitchenPause.isPaused || isScheduled)
                        ? (fulfilment === 'delivery' ? 'Add Scheduled Delivery' : 'Add Scheduled Pick Up')
                        : (fulfilment === 'delivery' ? 'Add for Delivery' : 'Add for Pick Up')}
                    </span>
                    <span className="font-display text-lg text-[#F4B43A] tabular-nums">{gbp(unit * qty)}</span>
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => navigate('/menu')}
                className="ul-draw mt-6 inline-flex items-center gap-2 font-body text-[11px] font-semibold uppercase tracking-[0.18em] text-[#5B6472] hover:text-[#101B2D]"
              >
                ← Back to full menu
              </button>
            </div>
          </div>
        </div>
      </div>

      {related.length > 0 && (
        <section className="border-t border-[#101B2D]/[0.08] bg-[#F3EDE0] py-20 sm:py-24">
          <div className="mx-auto max-w-[1400px] px-5 sm:px-8">
            <Reveal>
              <h2 className="display border-b border-[#101B2D]/10 pb-5 text-3xl text-[#101B2D]">
                More <span className="italic text-[#B96A09]">like this</span>
              </h2>
            </Reveal>
            <ul className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
              {related.map((p) => (
                <li key={p.id}>
                  <Link
                    to={`/menu/${p.id}`}
                    className="editorial-card group block rounded-[22px] p-3 hover:-translate-y-1"
                  >
                    <div className="aspect-[4/3] overflow-hidden rounded-[16px] bg-[#FBF8F1]">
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
                      <h3 className="display text-[17px] text-[#101B2D] group-hover:text-[#B96A09] transition-colors">
                        {p.name}
                      </h3>
                      <span className="font-display text-[15px] tabular-nums text-[#101B2D] shrink-0">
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
    </>
  )
}
