import { useEffect, useState } from 'react'
import { getInStoreProducts, getSauces, isProductSoldOut } from '../services/menuStore'
import {
  createManualCounterOrder,
  getMenuStockOverrides,
  isOptionSoldOut,
  soldOutOptions,
  subscribeStock,
  type ManualCounterOrderParams,
  type Order,
  type OrderSource,
} from '../services/orderStore'
import { deliveryCharges } from '../services/deliverySettingsStore'
import { extrasFor, FRESH_SALAD_OPTIONS, isSpudLike, MEAL_DEAL, sellPrice, type Product } from '../data/menu'
import { gbp, cx } from '../utils/format'
import { lineUnitPrice, type CartLine } from '../hooks/useCart'
import { extrasText, mealText, saladsText, saucesText, stationForLine } from '../utils/lineText'

interface CreateManualOrderModalProps {
  isOpen: boolean
  onClose: () => void
  currentActorName?: string
  onOrderCreated?: (newOrder: Order) => void
}

type PayChoice = 'till' | 'driver_cash' | 'driver_card' | 'free'

const PAY_CHOICES: Record<PayChoice, { label: string } & Pick<ManualCounterOrderParams, 'paymentMethod' | 'paymentStatus'>> = {
  till: { label: 'Customer pays at the till', paymentMethod: 'in_store', paymentStatus: 'pending_store' },
  driver_cash: { label: 'Driver collects cash', paymentMethod: 'cash', paymentStatus: 'pending_delivery' },
  driver_card: { label: 'Driver collects by card', paymentMethod: 'driver_device', paymentStatus: 'pending_delivery' },
  free: { label: 'Free, no charge', paymentMethod: 'complimentary', paymentStatus: 'paid' },
}

/** The form only exists while it is open, so the next order never starts with the last customer's details and food. */
export default function CreateManualOrderModal({ isOpen, ...props }: CreateManualOrderModalProps) {
  return isOpen ? <ManualOrderForm {...props} /> : null
}

function ManualOrderForm({
  onClose,
  currentActorName = 'Store Manager',
  onOrderCreated,
}: Omit<CreateManualOrderModalProps, 'isOpen'>) {
  const products: Product[] = getInStoreProducts()
  const [stock, setStock] = useState<Record<string, boolean>>(() => getMenuStockOverrides())
  useEffect(() => subscribeStock(setStock), [])

  const [customerName, setCustomerName] = useState('')
  const [customerPhone, setCustomerPhone] = useState('')
  const [source, setSource] = useState<OrderSource>('PHONE')
  const [fulfilment, setFulfilment] = useState<'pickup' | 'delivery'>('pickup')
  const [streetAddress, setStreetAddress] = useState('')
  const [postcode, setPostcode] = useState('HP20')
  const [pay, setPay] = useState<PayChoice>('till')
  const [notes, setNotes] = useState('')

  // Order lines
  const [selectedProductId, setSelectedProductId] = useState<string>(() => (products.find((p) => !isProductSoldOut(p, stock)) || products[0])?.id || '')
  const [selectedQty, setSelectedQty] = useState<number>(1)
  const [selectedExtras, setSelectedExtras] = useState<string[]>([])
  const [selectedSalads, setSelectedSalads] = useState<string[]>([])
  const [selectedSauces, setSelectedSauces] = useState<string[]>([])
  const [isMealDeal, setIsMealDeal] = useState(false)
  const [mealDrink, setMealDrink] = useState<string>(MEAL_DEAL.drinkOptions[0].id)
  const [mealSnack, setMealSnack] = useState<string>(MEAL_DEAL.snackOptions[0].id)
  const [orderLines, setOrderLines] = useState<CartLine[]>([])

  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [confirmClose, setConfirmClose] = useState(false)

  const activeProd = products.find((p) => p.id === selectedProductId)
  const payChoices: PayChoice[] = fulfilment === 'delivery' ? ['driver_card', 'driver_cash', 'till', 'free'] : ['till', 'free']
  const availableExtras = activeProd ? extrasFor(activeProd) : []
  const availableSauces = activeProd?.sauces ? getSauces() : []
  const hasSalads = activeProd ? isSpudLike(activeProd.category) || ['WRAPS', 'RICE_BOXES', 'BAGUETTES', 'PANINIS', 'SALADS'].includes(activeProd.category) : false

  const toggleItem = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id])

  const handleAddLine = () => {
    const prod = getInStoreProducts().find((p) => p.id === selectedProductId)
    if (!prod) return
    setErrorMessage(null)
    const now = getMenuStockOverrides()
    const gone = [
      ...(isProductSoldOut(prod, now) ? [prod.name] : []),
      ...soldOutOptions([{ extras: selectedExtras, sauces: selectedSauces, salads: selectedSalads }], now),
    ]
    if (gone.length > 0) {
      setErrorMessage(`Sold out: ${gone.join(', ')}.`)
      return
    }

    // Staff are ringing this up at the shop, so it is charged at counter prices.
    const basePrice = sellPrice(prod, 'store')

    const newLine: CartLine = {
      lineId: `${prod.id}-${Date.now()}`,
      productId: prod.id,
      name: prod.name,
      base: basePrice,
      meal: isMealDeal,
      mealDrink: isMealDeal ? mealDrink : undefined,
      mealSnack: isMealDeal ? mealSnack : undefined,
      extras: selectedExtras,
      salads: selectedSalads.length > 0 ? selectedSalads : undefined,
      sauces: selectedSauces,
      image: prod.image,
      category: prod.category,
      station: stationForLine({ category: prod.category }),
      qty: selectedQty,
    }

    setOrderLines((prev) => [...prev, newLine])
    setSelectedQty(1)
    setSelectedExtras([])
    setSelectedSalads([])
    setSelectedSauces([])
    setIsMealDeal(false)
  }

  const handleRemoveLine = (index: number) => {
    setOrderLines((prev) => prev.filter((_, i) => i !== index))
  }

  const getLineTotal = (l: CartLine) => lineUnitPrice(l) * l.qty
  const subtotal = orderLines.reduce((acc, l) => acc + getLineTotal(l), 0)
  // What the order will actually be charged (the same rule the website uses).
  const { deliveryFee, serviceFee } = deliveryCharges(subtotal, fulfilment, orderLines.length > 0)
  const fullPrice = subtotal + deliveryFee + serviceFee
  // Nobody pays for a free order, so it must be worth £0 and not count as takings.
  const discount = pay === 'free' ? fullPrice : 0
  const total = fullPrice - discount

  const handleClose = () => {
    if (orderLines.length > 0) setConfirmClose(true)
    else onClose()
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    setErrorMessage(null)

    if (orderLines.length === 0) {
      setErrorMessage('Please add at least one item to the order.')
      return
    }

    if (fulfilment === 'delivery' && (!streetAddress.trim() || !postcode.trim())) {
      setErrorMessage('Please enter street address and postcode for delivery orders.')
      return
    }

    try {
      const newOrder = createManualCounterOrder(
        {
          customerName: customerName.trim() || 'Counter Customer',
          customerPhone: customerPhone.trim(),
          fulfilment,
          streetAddress: fulfilment === 'delivery' ? streetAddress.trim() : undefined,
          postcode: fulfilment === 'delivery' ? postcode.trim() : undefined,
          lines: orderLines,
          paymentMethod: PAY_CHOICES[pay].paymentMethod,
          paymentStatus: PAY_CHOICES[pay].paymentStatus,
          discount,
          notes: notes.trim() || undefined,
          source,
        },
        currentActorName
      )

      if (onOrderCreated) onOrderCreated(newOrder)
      onClose()
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Error creating order.')
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center [align-items:safe_center] justify-center p-4 bg-black/85 backdrop-blur-md overflow-y-auto">
      <div className="w-full max-w-2xl rounded-3xl border border-white/20 bg-[#0E291E] p-6 sm:p-8 shadow-2xl space-y-6 text-white my-8 font-body">
        {/* Header */}
        <div className="flex items-start justify-between border-b border-white/10 pb-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-2xl">📝</span>
              <h2 className="display text-xl text-white font-bold">
                Create Phone-In / Counter Order
              </h2>
            </div>
            <p className="font-body text-xs text-white/60 mt-1">
              Goes straight to the kitchen screen.
            </p>
          </div>

          <button
            type="button"
            onClick={handleClose}
            className="min-h-[44px] shrink-0 rounded-xl border border-white/10 bg-white/5 px-3 text-white/60 hover:text-white hover:bg-white/10 text-sm"
          >
            ✕ Close
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-6 text-xs">
          {/* CHANNEL & FULFILMENT TOGGLE */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="block text-[11px] uppercase tracking-wider font-bold text-white/70">
                Order Source
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setSource('PHONE')}
                  className={cx(
                    'rounded-xl py-2.5 px-3 font-bold text-center border transition flex items-center justify-center gap-1.5',
                    source === 'PHONE'
                      ? 'bg-[#F5C044] text-ink border-[#F7CC63] font-black shadow'
                      : 'bg-white/5 border-white/10 text-white/70 hover:bg-white/10'
                  )}
                >
                  <span>📞</span> Phone Order
                </button>
                <button
                  type="button"
                  onClick={() => setSource('TILL')}
                  className={cx(
                    'rounded-xl py-2.5 px-3 font-bold text-center border transition flex items-center justify-center gap-1.5',
                    source === 'TILL'
                      ? 'bg-purple-400 text-ink border-purple-300 font-black shadow'
                      : 'bg-white/5 border-white/10 text-white/70 hover:bg-white/10'
                  )}
                >
                  <span>🖥️</span> Counter Walk-In
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-[11px] uppercase tracking-wider font-bold text-white/70">
                Fulfilment Type
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setFulfilment('pickup')
                    setPay('till')
                  }}
                  className={cx(
                    'rounded-xl py-2.5 px-3 font-bold text-center border transition flex items-center justify-center gap-1.5',
                    fulfilment === 'pickup'
                      ? 'bg-emerald-500 text-slate-950 border-emerald-400 font-black shadow'
                      : 'bg-white/5 border-white/10 text-white/70 hover:bg-white/10'
                  )}
                >
                  <span>🛍️</span> Pick Up
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFulfilment('delivery')
                    setPay('driver_card')
                  }}
                  className={cx(
                    'rounded-xl py-2.5 px-3 font-bold text-center border transition flex items-center justify-center gap-1.5',
                    fulfilment === 'delivery'
                      ? 'bg-[#F5C044] text-ink border-[#F7CC63] font-black shadow'
                      : 'bg-white/5 border-white/10 text-white/70 hover:bg-white/10'
                  )}
                >
                  <span>🛵</span> Delivery
                </button>
              </div>
            </div>
          </div>

          {/* CUSTOMER DETAILS */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-[11px] uppercase tracking-wider font-bold text-white/70 mb-1">
                Customer Name
              </label>
              <input
                type="text"
                required
                placeholder="e.g. Sarah Jenkins"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                className="w-full rounded-xl border border-white/20 bg-[#163829] px-3.5 py-2.5 text-xs text-white placeholder:text-white/40 focus:border-[#F5C044] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] uppercase tracking-wider font-bold text-white/70 mb-1">
                Customer Phone{fulfilment === 'pickup' && ' (if they give one)'}
              </label>
              <input
                type="tel"
                required={fulfilment === 'delivery'}
                placeholder="07700 900123"
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                className="w-full rounded-xl border border-white/20 bg-[#163829] px-3.5 py-2.5 text-xs text-white placeholder:text-white/40 focus:border-[#F5C044] focus:outline-none"
              />
            </div>
          </div>

          {/* DELIVERY ADDRESS IF DELIVERY */}
          {fulfilment === 'delivery' && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 rounded-2xl border border-[#F5C044]/20 bg-[#F5C044]/5 p-4">
              <div className="sm:col-span-2">
                <label className="block text-[11px] uppercase tracking-wider font-bold text-[#F7CC63] mb-1">
                  Street Address &amp; House Number
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. 14 High Street, Flat 2"
                  value={streetAddress}
                  onChange={(e) => setStreetAddress(e.target.value)}
                  className="w-full rounded-xl border border-white/20 bg-[#163829] px-3.5 py-2.5 text-xs text-white placeholder:text-white/40 focus:border-[#F5C044] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] uppercase tracking-wider font-bold text-[#F7CC63] mb-1">
                  Postcode
                </label>
                <input
                  type="text"
                  required
                  placeholder="HP20 1SN"
                  value={postcode}
                  onChange={(e) => setPostcode(e.target.value)}
                  className="w-full rounded-xl border border-white/20 bg-[#163829] px-3.5 py-2.5 text-xs font-mono uppercase text-white placeholder:text-white/40 focus:border-[#F5C044] focus:outline-none"
                />
              </div>
            </div>
          )}

          {/* ITEM BUILDER */}
          <div className="rounded-2xl border border-white/10 bg-white/5 p-4 space-y-3">
            <span className="text-[11px] uppercase tracking-wider font-black text-white/80">
              Add Items &amp; Modifiers to Ticket:
            </span>
            <div className="flex flex-col sm:flex-row gap-2">
              <select
                value={selectedProductId}
                onChange={(e) => {
                  setSelectedProductId(e.target.value)
                  setSelectedExtras([])
                  setSelectedSalads([])
                  setSelectedSauces([])
                  setIsMealDeal(false)
                }}
                className="flex-1 rounded-xl border border-white/20 bg-[#163829] px-3 py-2 text-xs text-white focus:border-[#F5C044] focus:outline-none"
              >
                {products.map((p) => {
                  const soldOut = isProductSoldOut(p, stock)
                  return (
                    <option key={p.id} value={p.id} disabled={soldOut}>
                      {p.name} ({soldOut ? 'sold out' : gbp(sellPrice(p, 'store'))})
                    </option>
                  )
                })}
              </select>

              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={selectedQty}
                  onChange={(e) => setSelectedQty(Math.max(1, parseInt(e.target.value) || 1))}
                  className="w-16 rounded-xl border border-white/20 bg-[#163829] px-2 py-2 text-xs text-center font-bold text-white focus:border-[#F5C044] focus:outline-none"
                />
                {activeProd?.mealEligible && (
                  <label className="flex items-center gap-1.5 text-white/80 text-[11px] cursor-pointer whitespace-nowrap font-bold">
                    <input
                      type="checkbox"
                      checked={isMealDeal}
                      onChange={(e) => setIsMealDeal(e.target.checked)}
                      className="rounded border-white/20"
                    />
                    + Meal (+{gbp(MEAL_DEAL.price)})
                  </label>
                )}
                <button
                  type="button"
                  onClick={handleAddLine}
                  className="rounded-xl bg-[#F5C044] px-4 py-2 font-black uppercase text-ink hover:bg-[#F7CC63] transition whitespace-nowrap"
                >
                  + Add
                </button>
              </div>
            </div>

            {/* Optional Toppings / Salads / Sauces / Meal choices */}
            {availableExtras.length > 0 && (
              <div className="space-y-1">
                <span className="text-[10px] font-bold uppercase text-white/50">Paid Extras:</span>
                <div className="flex flex-wrap gap-1.5">
                  {availableExtras.map((ext) => {
                    const active = selectedExtras.includes(ext.id)
                    const soldOut = isOptionSoldOut('extra', ext.id, stock)
                    return (
                      <button
                        key={ext.id}
                        type="button"
                        disabled={soldOut && !active}
                        onClick={() => setSelectedExtras((prev) => toggleItem(prev, ext.id))}
                        className={cx(
                          'min-h-[36px] rounded-lg border px-2.5 py-1 text-[11px] font-bold transition disabled:opacity-40',
                          active ? 'border-[#F7CC63] bg-[#F5C044] text-ink font-black' : 'border-white/10 bg-white/5 text-white/70 hover:text-white'
                        )}
                      >
                        {active ? '✓ ' : '+ '}{ext.label} ({soldOut ? 'sold out' : gbp(ext.price)})
                      </button>
                    )
                  })}
                </div>
              </div>
            )}

            {hasSalads && (
              <div className="space-y-1">
                <span className="text-[10px] font-bold uppercase text-emerald-300/80">🥗 Free Salads:</span>
                <div className="flex flex-wrap gap-1.5">
                  {FRESH_SALAD_OPTIONS.map((sal) => {
                    const active = selectedSalads.includes(sal.id)
                    const soldOut = isOptionSoldOut('salad', sal.id, stock)
                    return (
                      <button
                        key={sal.id}
                        type="button"
                        disabled={soldOut && !active}
                        onClick={() => setSelectedSalads((prev) => toggleItem(prev, sal.id))}
                        className={cx(
                          'min-h-[36px] rounded-lg border px-2.5 py-1 text-[11px] font-bold transition disabled:opacity-40',
                          active ? 'border-emerald-400 bg-emerald-500 text-ink font-black' : 'border-white/10 bg-white/5 text-white/70 hover:text-white'
                        )}
                      >
                        {active ? '✓ ' : '+ '}{sal.label}{soldOut && ' (sold out)'}
                      </button>
                    )
                  })}
                </div>
              </div>
            )}

            {availableSauces.length > 0 && (
              <div className="space-y-1">
                <span className="text-[10px] font-bold uppercase text-[#EFE0B0]/70">🥫 Free Sauces:</span>
                <div className="flex flex-wrap gap-1.5">
                  {availableSauces.map((sau) => {
                    const active = selectedSauces.includes(sau.id)
                    const soldOut = isOptionSoldOut('sauce', sau.id, stock)
                    return (
                      <button
                        key={sau.id}
                        type="button"
                        disabled={soldOut && !active}
                        onClick={() => setSelectedSauces((prev) => toggleItem(prev, sau.id))}
                        className={cx(
                          'min-h-[36px] rounded-lg border px-2.5 py-1 text-[11px] font-bold transition disabled:opacity-40',
                          active ? 'border-[#F7CC63] bg-[#F5C044] text-ink font-black' : 'border-white/10 bg-white/5 text-white/70 hover:text-white'
                        )}
                      >
                        {active ? '✓ ' : '+ '}{sau.label}{soldOut && ' (sold out)'}
                      </button>
                    )
                  })}
                </div>
              </div>
            )}

            {isMealDeal && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                <select
                  value={mealDrink}
                  onChange={(e) => setMealDrink(e.target.value)}
                  className="rounded-xl border border-[#F5C044]/40 bg-[#163829] px-3 py-1.5 text-[11px] text-white"
                >
                  {MEAL_DEAL.drinkOptions.map((d) => (
                    <option key={d.id} value={d.id}>🥤 {d.name}</option>
                  ))}
                </select>
                <select
                  value={mealSnack}
                  onChange={(e) => setMealSnack(e.target.value)}
                  className="rounded-xl border border-[#F5C044]/40 bg-[#163829] px-3 py-1.5 text-[11px] text-white"
                >
                  {MEAL_DEAL.snackOptions.map((s) => (
                    <option key={s.id} value={s.id}>🥨 {s.name}</option>
                  ))}
                </select>
              </div>
            )}

            {/* ORDER LINES LIST */}
            {orderLines.length > 0 ? (
              <div className="divide-y divide-white/10 pt-2">
                {orderLines.map((line, idx) => (
                  <div key={idx} className="py-2 flex items-start justify-between gap-2">
                    <div>
                      <span className="font-bold text-white">{line.qty}x {line.name}</span>
                      {line.meal && <span className="text-[#F5C044] font-bold ml-1.5">(Meal: {mealText(line)})</span>}
                      {line.extras.length > 0 && <p className="text-[10px] text-[#EFE0B0]">+ {extrasText(line)}</p>}
                      {line.salads && line.salads.length > 0 && <p className="text-[10px] text-emerald-300">🥗 {saladsText(line)}</p>}
                      {line.sauces.length > 0 && <p className="text-[10px] text-white/60">🥫 {saucesText(line)}</p>}
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-mono font-bold text-[#F7CC63]">{gbp(getLineTotal(line))}</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveLine(idx)}
                        className="text-red-400 hover:text-red-300 font-bold"
                      >
                        ✕
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-[11px] text-white/40 italic pt-1">
                No items added yet. Choose an item above.
              </p>
            )}
          </div>

          {/* PAYMENT: money at the counter only counts when the till takes it */}
          <fieldset>
            <legend className="block text-[11px] uppercase tracking-wider font-bold text-white/70 mb-1">
              Payment
            </legend>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {payChoices.map((id) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setPay(id)}
                  aria-pressed={pay === id}
                  className={cx(
                    'min-h-[48px] rounded-xl px-3 py-2 text-left font-bold border transition',
                    pay === id ? 'bg-[#F5C044] text-ink border-[#F7CC63] font-black' : 'bg-white/5 border-white/10 text-white/70 hover:bg-white/10'
                  )}
                >
                  {pay === id && '✓ '}
                  {PAY_CHOICES[id].label}
                </button>
              ))}
            </div>
            {pay === 'till' && (
              <p className="mt-2 text-xs text-[#F7CC63]">
                {fulfilment === 'delivery' ? 'Take the payment before it goes out: on the till, Orders > Open.' : 'The order waits on the till under Orders > Open.'}
              </p>
            )}
          </fieldset>

          {/* KITCHEN NOTES */}
          <div>
            <label className="block text-[11px] uppercase tracking-wider font-bold text-white/70 mb-1">
              Kitchen Instructions / Notes
            </label>
            <input
              type="text"
              placeholder="e.g. Extra hot, no butter, call on arrival"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full rounded-xl border border-white/20 bg-[#163829] px-3.5 py-2.5 text-xs text-white placeholder:text-white/40 focus:border-[#F5C044] focus:outline-none"
            />
          </div>

          {/* Next to the button, so it is seen without scrolling up. */}
          {errorMessage && (
            <div role="alert" className="rounded-xl border border-red-400 bg-red-950/60 p-3 text-sm font-bold text-red-100">
              {errorMessage}
            </div>
          )}

          {confirmClose && (
            <div role="alertdialog" aria-label="Discard this order?" className="flex flex-wrap items-center gap-3 rounded-xl border border-[#F5C044]/50 bg-[#163829] p-3">
              <p className="min-w-0 flex-1 text-sm font-bold text-white">Discard this order? It has not been sent.</p>
              <button type="button" onClick={() => setConfirmClose(false)} className="min-h-[44px] rounded-xl bg-[#F5C044] px-4 font-black text-ink hover:bg-[#F7CC63]">
                Keep editing
              </button>
              <button type="button" onClick={onClose} className="min-h-[44px] rounded-xl border border-red-400/60 bg-red-950/40 px-4 font-bold text-red-100 hover:bg-red-900/60">
                Discard
              </button>
            </div>
          )}

          {/* TOTAL & SUBMIT */}
          <div className="flex items-center justify-between border-t border-white/10 pt-4">
            <div>
              <p className="text-xs text-white/60">Total:</p>
              <p className="text-xl font-bold font-mono text-[#F5C044]">{gbp(total)}</p>
            </div>

            <div className="flex gap-3">
              <button
                type="button"
                onClick={handleClose}
                className="rounded-xl border border-white/20 bg-white/5 px-4 py-2.5 font-bold text-white hover:bg-white/10 transition"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl bg-[#F5C044] px-6 py-2.5 font-black uppercase text-ink hover:bg-[#F7CC63] transition shadow-lg active:scale-95"
              >
                Send to kitchen
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  )
}
