import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Link, useNavigate } from 'react-router-dom'
import SmartImage from './SmartImage'
import CheckoutModal from './CheckoutModal'
import OnlineOrderingPausedModal from './OnlineOrderingPausedModal'
import { useCart, lineUnitPrice } from '../hooks/useCart'
import { useUnusedVouchers } from '../hooks/useUnusedVouchers'
import { optionLabel, MEAL_DEAL } from '../data/menu'
import { gbp, cx } from '../utils/format'
import { getScheduleDates, getScheduleTimes } from '../utils/scheduling'
import { getBusinessDetails, getProducts, getRedeemablePromo, isListedOnline, isProductSoldOut } from '../services/menuStore'
import { getMenuStockOverrides } from '../services/orderStore'
import {
  validateStreetAddress,
  verifyPostcodeOnline,
  type LivePostcodeLookupResult,
} from '../services/customerVerification'

const ease = [0.16, 1, 0.3, 1] as const

const QUICK_PAIRINGS = [
  { id: 'cold-coca-cola', name: 'Coca Cola Can', icon: '🥤' },
  { id: 'hot-latte', name: 'Barista Latte', icon: '☕' },
  { id: 'snack-ready-salted', name: 'Ready Salted Crisps', icon: '🥔' },
  { id: 'snack-dairy-milk', name: 'Cadbury Dairy Milk', icon: '🍫' },
]

export default function CartDrawer() {
  const {
    lines, isOpen, close, remove, setQty, toggleMeal, rawSubtotal, discount,
    promoCode, applyPromo, removePromo, fulfilment, setFulfilment,
    timingMode, setTimingMode, scheduleDate, setScheduleDate, scheduleTime, setScheduleTime,
    formattedScheduledTime, isScheduled, kitchenPause,
    deliveryAddress, setDeliveryAddress, deliveryFee, freeDeliveryThreshold,
    postcodeValidation, minOrderPence, isMinOrderMet, storeStatus,
    finalTotal, serviceFee, kitchenNotes, setKitchenNotes, count, add, updateMeal,
    isOnlineOrderingEnabled, orderingPausedTitle, orderingPausedMessage,
  } = useCart()

  const [livePostcode, setLivePostcode] = useState<LivePostcodeLookupResult | null>(null)
  const [checkingPostcode, setCheckingPostcode] = useState(false)

  useEffect(() => {
    if (!deliveryAddress.postcode.trim() || !postcodeValidation.canDeliver) {
      setLivePostcode(null)
      setCheckingPostcode(false)
      return
    }
    let cancelled = false
    setCheckingPostcode(true)
    const timer = setTimeout(() => {
      void verifyPostcodeOnline(deliveryAddress.postcode).then((res) => {
        if (!cancelled) {
          setLivePostcode(res)
          setCheckingPostcode(false)
        }
      })
    }, 280)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [deliveryAddress.postcode, postcodeValidation.canDeliver])

  const streetValidation = validateStreetAddress(deliveryAddress.street, deliveryAddress.postcode)

  // "No postcode yet", "invalid/non-existent postcode", and "postcode outside area" need distinct states.
  const postcodeNotFound = fulfilment === 'delivery' && (livePostcode?.status === 'not_found' || livePostcode?.status === 'too_far')
  const needsPostcode =
    fulfilment === 'delivery' &&
    (!deliveryAddress.postcode.trim() || Boolean(postcodeValidation.isIncomplete) || postcodeNotFound)
  const outsideArea = fulfilment === 'delivery' && Boolean(postcodeValidation.isOutsideArea)
  const tooFar = fulfilment === 'delivery' && livePostcode?.status === 'too_far'
  const needsStreet = fulfilment === 'delivery' && !needsPostcode && !outsideArea && !streetValidation.valid
  const navigate = useNavigate()
  const postcodeRef = useRef<HTMLInputElement>(null)
  const streetRef = useRef<HTMLInputElement>(null)
  /** Scroll a basket field into view and put the cursor in it. */
  const focusField = (el: HTMLInputElement | null) => {
    if (!el) return
    el.scrollIntoView({ behavior: 'smooth', block: 'center' })
    window.setTimeout(() => el.focus({ preventScroll: true }), 350)
  }

  const [inputCode, setInputCode] = useState('')
  const [promoError, setPromoError] = useState<string | null>(null)
  const [isCheckoutOpen, setCheckoutOpen] = useState(false)
  const [isPausedModalOpen, setPausedModalOpen] = useState(false)

  const vouchers = useUnusedVouchers()
  // A voucher stays on the basket when items come out again, but below its minimum it does nothing.
  const voucherShort = promoCode ? Math.max(0, (getRedeemablePromo(promoCode)?.minOrderPence || 0) - rawSubtotal) : 0
  const products = isOpen ? new Map(getProducts().map((p) => [p.id, p])) : null
  const stock = getMenuStockOverrides()

  // Free delivery progress
  const freeDeliveryRemaining = Math.max(0, freeDeliveryThreshold - rawSubtotal)
  const freeDeliveryProgress = Math.min(100, Math.round((rawSubtotal / freeDeliveryThreshold) * 100))

  useEffect(() => {
    if (!isOpen) return
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = '' }
  }, [isOpen])

  useEffect(() => {
    // Escape closes only the top window; checkout closes itself.
    if (!isOpen || isCheckoutOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (isPausedModalOpen) setPausedModalOpen(false)
      else close()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [isOpen, isCheckoutOpen, isPausedModalOpen, close])

  const handleApplyPromo = (code = inputCode) => {
    if (!code.trim()) return
    const res = applyPromo(code)
    if (!res.ok) {
      setPromoError(res.message)
    } else {
      setPromoError(null)
      setInputCode('')
    }
  }

  const checkout = () => {
    if (!isOnlineOrderingEnabled) {
      setPausedModalOpen(true)
      return
    }
    setCheckoutOpen(true)
  }

  return (
    <>
    <AnimatePresence>
      {isOpen && (
        <div key="drawer" className="fixed inset-0 z-[80]" role="dialog" aria-modal="true" aria-label="Your order">
          <motion.button
            type="button" aria-label="Close order"
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            transition={{ duration: 0.35 }} onClick={close}
            className="absolute inset-0 bg-ink/75 backdrop-blur-sm"
          />

          <motion.aside
            initial={{ x: '100%' }} animate={{ x: 0 }} exit={{ x: '100%' }}
            transition={{ duration: 0.48, ease }}
            // Sideways phones: the whole bag scrolls as one page, so the checkout
            // button is never pushed below the screen by a pinned footer.
            className="absolute inset-y-0 right-0 flex w-full max-w-lg flex-col bg-[#FAF8F4] text-[#0E291E] border-l border-[#0E291E]/10 shadow-2xl short:overflow-y-auto"
          >
            {/* Header */}
            <header className="flex items-center justify-between border-b border-[#0E291E]/10 bg-white px-6 py-4">
              <div className="flex items-center gap-2.5">
                <h2 className="display text-[26px] text-[#0E291E]">
                  Your Bag
                </h2>
                {count > 0 && (
                  <span className="grid h-6 min-w-6 px-1.5 place-items-center rounded-full bg-[#0E291E] font-body text-[11px] font-bold text-[#F5C044]">
                    {count}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={close}
                aria-label="Close order"
                className="grid h-9 w-9 place-items-center rounded-full border border-[#0E291E]/10 bg-[#FAF8F4] text-[#0E291E] transition hover:bg-[#0E291E] hover:text-white"
              >
                <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" aria-hidden="true">
                  <path d="M2 2l12 12M14 2L2 14" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                </svg>
              </button>
            </header>

            {/* Home Delivery vs Store Pick Up Switcher Tabs */}
            <div className="border-b border-[#0E291E]/[0.08] bg-white px-6 py-3">
              <div className="grid grid-cols-2 gap-1.5 rounded-full border border-[#0E291E]/10 bg-[#FAF8F4] p-1">
                <button
                  type="button"
                  onClick={() => setFulfilment('pickup')}
                  className={`flex items-center justify-center gap-2 rounded-full py-2 text-center font-body text-[11px] font-semibold uppercase tracking-[0.12em] transition-all ${
                    fulfilment === 'pickup'
                      ? 'bg-[#0E291E] text-white shadow-xs'
                      : 'text-[#4E5C55] hover:text-[#0E291E]'
                  }`}
                >
                  <span>Store Pick Up</span>
                </button>

                <button
                  type="button"
                  onClick={() => setFulfilment('delivery')}
                  className={`flex items-center justify-center gap-2 rounded-full py-2 text-center font-body text-[11px] font-semibold uppercase tracking-[0.12em] transition-all ${
                    fulfilment === 'delivery'
                      ? 'bg-[#0E291E] text-white shadow-xs'
                      : 'text-[#4E5C55] hover:text-[#0E291E]'
                  }`}
                >
                  <span>Home Delivery</span>
                </button>
              </div>
            </div>

            {/* Timing & Schedule Mode Sub-Bar */}
            <div className="border-b border-ink/10 bg-[#FAF8F4]/60 px-6 py-2">
              <div className="flex items-center justify-between gap-2">
                <div className="inline-flex rounded-xl bg-ink/5 p-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      if (storeStatus.isKitchenPaused || kitchenPause.isPaused) return
                      setTimingMode('asap')
                    }}
                    className={cx(
                      'px-3 py-1 rounded-lg font-body text-[10px] font-bold transition-all',
                      timingMode === 'asap' && !storeStatus.isKitchenPaused && !kitchenPause.isPaused
                        ? 'bg-[#F5C044] text-ink shadow-xs font-black'
                        : (storeStatus.isKitchenPaused || kitchenPause.isPaused)
                        ? 'text-slate-400 opacity-50 cursor-not-allowed'
                        : 'text-slate-600 hover:text-ink'
                    )}
                  >
                    ⚡ ASAP
                  </button>
                  <button
                    type="button"
                    onClick={() => setTimingMode('scheduled')}
                    className={cx(
                      'px-3 py-1 rounded-lg font-body text-[10px] font-bold transition-all flex items-center justify-center gap-1',
                      timingMode === 'scheduled' || storeStatus.isKitchenPaused || kitchenPause.isPaused
                        ? 'bg-[#F5C044] text-ink shadow-xs font-black'
                        : 'text-slate-600 hover:text-ink'
                    )}
                  >
                    <span>📅 Schedule</span>
                  </button>
                </div>
                <div className="text-right">
                  <span className="font-body text-[10px] font-bold text-[#0E291E] bg-[#F2EFE8]/90 px-2 py-0.5 rounded-md">
                    {isScheduled ? `📅 ${formattedScheduledTime}` : (fulfilment === 'delivery' ? '🛵 ~25-35m' : '🛍️ ~15m')}
                  </span>
                </div>
              </div>

              {/* Scheduled Pickers in Drawer */}
              {(timingMode === 'scheduled' || storeStatus.isKitchenPaused || kitchenPause.isPaused) && (
                getScheduleDates(fulfilment).length ? (
                  <div className="mt-2 grid grid-cols-2 gap-2 pt-2 border-t border-ink/5 animate-fadeIn">
                    <select
                      value={scheduleDate}
                      onChange={(e) => setScheduleDate(e.target.value)}
                      aria-label="Pre-order day"
                      className="w-full rounded-lg border border-ink/15 bg-white px-2 py-1.5 font-body text-[11px] font-bold text-ink focus:border-[#D9A430] focus:outline-none shadow-xs"
                    >
                      {getScheduleDates(fulfilment).map((d) => (
                        <option key={d} value={d}>{d}</option>
                      ))}
                    </select>
                    <select
                      value={scheduleTime}
                      onChange={(e) => setScheduleTime(e.target.value)}
                      aria-label="Pre-order time"
                      className="w-full rounded-lg border border-ink/15 bg-white px-2 py-1.5 font-body text-[11px] font-bold text-ink focus:border-[#D9A430] focus:outline-none shadow-xs"
                    >
                      {getScheduleTimes(scheduleDate, fulfilment).map((t) => (
                        <option key={t} value={t}>{t}</option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <p className="mt-2 border-t border-ink/5 pt-2 font-body text-[11px] text-[#0E291E]">
                    No pre-order slots are open this week — please call the shop.
                  </p>
                )
              )}
            </div>

            {/* Free delivery tracker */}
            {lines.length > 0 && fulfilment === 'delivery' && (
              <div className="border-b border-ink/10 bg-[#FAF8F4]/70 px-6 py-2.5">
                <div className="flex items-center justify-between text-[11px] font-body font-bold text-ink">
                  <span>
                    {freeDeliveryRemaining > 0 ? (
                      <>🛵 Add <strong className="text-[#1D5C3E]">{gbp(freeDeliveryRemaining)}</strong> for <strong>FREE Home Delivery</strong></>
                    ) : (
                      <span className="text-emerald-700">🎉 FREE Home Delivery Unlocked!</span>
                    )}
                  </span>
                  <span className="tabular-nums font-black text-[#1D5C3E]">{freeDeliveryProgress}%</span>
                </div>
                <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-[#E2DDD2]/60">
                  <div
                    className="h-full bg-gradient-to-r from-[#F5C044] to-[#1D5C3E] transition-all duration-500"
                    style={{ width: `${freeDeliveryProgress}%` }}
                  />
                </div>
              </div>
            )}

            {lines.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-4 px-8 text-center">
                <div className="grid h-16 w-16 place-items-center rounded-full border border-[#0E291E]/10 bg-white text-[#0E291E]">
                  <svg viewBox="0 0 24 24" className="h-7 w-7" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M6 7h12l-1 13a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2L6 7Z" />
                    <path d="M9 9V5a3 3 0 0 1 6 0v4" />
                  </svg>
                </div>
                <p className="display text-3xl text-[#0E291E]">Your bag is empty</p>
                <p className="max-w-xs font-body text-[13px] leading-relaxed text-[#4E5C55]">
                  Choose a freshly baked British spud, toasted sourdough panini, or crisp salad from the counter.
                </p>

                <Link
                  to="/menu"
                  onClick={close}
                  className="mt-2 rounded-full bg-[#0E291E] px-8 py-3.5 font-body text-[11px] font-bold uppercase tracking-[0.18em] text-white transition hover:bg-[#183D2E]"
                >
                  Explore Menu →
                </Link>
              </div>
            ) : (
              <>
                <div className="flex-1 overflow-y-auto px-6 py-4 space-y-5 short:flex-none short:overflow-visible">
                  {/* Items List */}
                  <ul className="divide-y divide-ink/10">
                    {lines.map((l) => {
                      const isMealEligible = l.meal || Boolean(products?.get(l.productId)?.mealEligible)
                      return (
                        <li key={l.lineId} className="py-4 space-y-3">
                          <div className="flex gap-4">
                            <div className="h-16 w-16 shrink-0 overflow-hidden rounded-2xl bg-[#FAF8F4] border border-ink/5">
                              <SmartImage src={l.image} alt="" className="h-full w-full" cover />
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-start justify-between">
                                <p className="display text-[17px] text-ink leading-tight">{l.name}</p>
                                <span className="font-body text-sm font-bold tabular-nums text-ink">
                                  {gbp(lineUnitPrice(l) * l.qty)}
                                </span>
                              </div>
                              
                              {(l.extras.length > 0 || (l.salads && l.salads.length > 0) || l.sauces.length > 0 || l.meal) && (
                                <div className="mt-1 space-y-0.5 font-body text-[11px] leading-snug text-slate-500">
                                  {(l.extras.length > 0 || l.sauces.length > 0) && (
                                    <p>
                                      {[...l.extras.map(optionLabel), ...l.sauces.map(optionLabel)].join(' · ')}
                                    </p>
                                  )}
                                  {l.salads && l.salads.length > 0 && (
                                    <p className="text-emerald-800 font-medium">
                                      🥗 Salads: {l.salads.map(optionLabel).join(', ')}
                                    </p>
                                  )}
                                  {l.meal && (
                                    <p className="text-[#1D5C3E] font-semibold flex items-center gap-1">
                                      <span>⚡ Meal Deal:</span>
                                      <span>
                                        {MEAL_DEAL.drinkOptions.find((d) => d.id === l.mealDrink)?.name || 'Can of Drink'} + {MEAL_DEAL.snackOptions.find((s) => s.id === l.mealSnack)?.name || 'Snack'}
                                      </span>
                                    </p>
                                  )}
                                </div>
                              )}

                              <div className="mt-3 flex items-center justify-between">
                                <div className="flex items-center rounded-full border border-ink/15 bg-white">
                                  <button
                                    type="button"
                                    onClick={() => setQty(l.lineId, l.qty - 1)}
                                    aria-label={`Decrease ${l.name}`}
                                    className="grid h-7 w-7 place-items-center text-slate-500 hover:text-ink font-bold"
                                  >
                                    −
                                  </button>
                                  <span className="min-w-6 text-center font-body text-xs font-bold">{l.qty}</span>
                                  <button
                                    type="button"
                                    onClick={() => setQty(l.lineId, l.qty + 1)}
                                    aria-label={`Increase ${l.name}`}
                                    className="grid h-7 w-7 place-items-center text-slate-500 hover:text-ink font-bold"
                                  >
                                    +
                                  </button>
                                </div>

                                <button
                                  type="button"
                                  onClick={() => remove(l.lineId)}
                                  className="font-body text-[10px] font-bold uppercase tracking-wider text-red-500 hover:underline"
                                >
                                  Remove
                                </button>
                              </div>
                            </div>
                          </div>

                          {/* Interactive Meal Deal Upgrade & Customizer */}
                          {isMealEligible && (
                            <div className="mt-2">
                              {!l.meal ? (
                                <button
                                  type="button"
                                  onClick={() => toggleMeal(l.lineId)}
                                  className="flex w-full items-center justify-between rounded-2xl border border-dashed border-[#F5C044] bg-[#FAF8F4]/50 p-3 text-left transition hover:bg-[#F2EFE8]/50 shadow-xs"
                                >
                                  <div className="flex items-center gap-2.5">
                                    <span className="text-xl">⚡</span>
                                    <div>
                                      <p className="font-body text-xs font-bold text-ink">
                                        Upgrade to Meal Deal (+{gbp(MEAL_DEAL.price)})
                                      </p>
                                      <p className="font-body text-[10px] text-slate-500">
                                        Adds any can of drink + crisps or chocolate
                                      </p>
                                    </div>
                                  </div>
                                  <span className="rounded-full bg-[#F5C044] px-3 py-1 font-body text-[10px] font-black uppercase text-ink shadow-sm">
                                    + Add Deal
                                  </span>
                                </button>
                              ) : (
                                <div className="rounded-2xl border border-[#F5C044]/80 bg-gradient-to-br from-[#FAF8F4] to-[#F2EFE8]/40 p-3.5 space-y-2.5 shadow-sm">
                                  <div className="flex items-center justify-between border-b border-[#E2DDD2]/60 pb-2">
                                    <div className="flex items-center gap-1.5">
                                      <span className="grid h-5 w-5 place-items-center rounded-full bg-[#D9A430] text-white text-[11px] font-black">✓</span>
                                      <span className="font-body text-xs font-bold text-[#0E291E]">
                                        Meal Deal Active (+{gbp(MEAL_DEAL.price)})
                                      </span>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => toggleMeal(l.lineId)}
                                      className="font-body text-[10px] font-bold text-red-600 hover:underline uppercase tracking-wider"
                                    >
                                      Remove
                                    </button>
                                  </div>

                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                                    {/* Drink Selector */}
                                    <div>
                                      <label className="block font-body text-[10px] font-bold uppercase text-[#0E291E] mb-1 flex items-center gap-1">
                                        <span>🥤</span> Choose Drink:
                                      </label>
                                      <select
                                        value={l.mealDrink || MEAL_DEAL.drinkOptions[0].id}
                                        onChange={(e) => updateMeal(l.lineId, e.target.value, l.mealSnack || MEAL_DEAL.snackOptions[0].id)}
                                        className="w-full rounded-xl border border-[#F5C044] bg-white px-2.5 py-1.5 font-body text-xs font-semibold text-ink focus:border-[#D9A430] focus:outline-none shadow-xs"
                                      >
                                        {MEAL_DEAL.drinkOptions.map((d) => (
                                          <option key={d.id} value={d.id}>
                                            {d.name}
                                          </option>
                                        ))}
                                      </select>
                                    </div>

                                    {/* Snack / Chocolate Selector */}
                                    <div>
                                      <label className="block font-body text-[10px] font-bold uppercase text-[#0E291E] mb-1 flex items-center gap-1">
                                        <span>🍫</span> Choose Snack / Crisps:
                                      </label>
                                      <select
                                        value={l.mealSnack || MEAL_DEAL.snackOptions[0].id}
                                        onChange={(e) => updateMeal(l.lineId, l.mealDrink || MEAL_DEAL.drinkOptions[0].id, e.target.value)}
                                        className="w-full rounded-xl border border-[#F5C044] bg-white px-2.5 py-1.5 font-body text-xs font-semibold text-ink focus:border-[#D9A430] focus:outline-none shadow-xs"
                                      >
                                        {MEAL_DEAL.snackOptions.map((s) => (
                                          <option key={s.id} value={s.id}>
                                            {s.name} ({s.type})
                                          </option>
                                        ))}
                                      </select>
                                    </div>
                                  </div>
                                </div>
                              )}
                            </div>
                          )}
                        </li>
                      )
                    })}
                  </ul>

                  {/* Add More Food Prompt */}
                  <div className="flex items-center justify-between bg-[#FAF8F4] border border-ink/10 rounded-2xl p-3.5">
                    <div>
                      <p className="font-body text-xs font-bold text-ink">Hungry for more?</p>
                      <p className="font-body text-[11px] text-slate-500">Browse hot paninis, baguettes &amp; salads</p>
                    </div>
                    <button
                      type="button"
                      onClick={close}
                      className="rounded-full bg-ink px-4 py-2 font-body text-[10px] font-bold uppercase tracking-wider text-white hover:bg-[#1D4433] transition shadow-sm"
                    >
                      + Add Items
                    </button>
                  </div>

                  {/* Home Delivery Address Details (Conditional) */}
                  {fulfilment === 'delivery' && (
                    <div className="rounded-2xl border border-[#F5C044]/40 bg-[#FAF8F4]/50 p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="font-body text-[11px] font-bold uppercase tracking-wider text-ink flex items-center gap-1.5">
                          <span>🏠</span>
                          <span>Delivery Address Verification</span>
                        </span>
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                            postcodeNotFound
                              ? 'text-red-800 bg-red-100'
                              : postcodeValidation.canDeliver
                              ? 'text-emerald-800 bg-emerald-100'
                              : 'text-[#1D5C3E] bg-[#E2DDD2]/80'
                          }`}
                        >
                          {postcodeNotFound
                            ? (livePostcode?.status === 'too_far' ? 'Too Far to Deliver' : 'Invalid Postcode')
                            : checkingPostcode
                            ? 'Verifying…'
                            : postcodeValidation.canDeliver
                            ? postcodeValidation.zone?.name
                            : 'Zone Check'}
                        </span>
                      </div>

                      <div className="space-y-2">
                        {/* Postcode first so we can verify zone & suggest street */}
                        <div>
                          <label htmlFor="bag-postcode" className="block font-body text-[10px] font-bold uppercase text-slate-600 mb-1">
                            1. Aylesbury Postcode *
                          </label>
                          <input
                            id="bag-postcode"
                            type="text"
                            ref={postcodeRef}
                            value={deliveryAddress.postcode}
                            onChange={(e) => setDeliveryAddress((prev) => ({ ...prev, postcode: e.target.value.toUpperCase() }))}
                            placeholder="Full postcode (e.g. HP19 8EQ)"
                            autoComplete="postal-code"
                            className={cx(
                              'w-full rounded-xl border bg-white px-3 py-2 font-body text-xs uppercase text-ink placeholder:normal-case placeholder:text-steel focus:outline-none',
                              postcodeNotFound
                                ? 'border-red-400 focus:border-red-500'
                                : postcodeValidation.canDeliver
                                ? 'border-emerald-400 focus:border-emerald-500'
                                : 'border-ink/15 focus:border-[#D9A430]',
                            )}
                          />
                        </div>

                        {/* Live Postcode Validation Feedback */}
                        {deliveryAddress.postcode && (
                          <div
                            className={cx(
                              'rounded-xl p-2 text-[11px] font-body flex items-start gap-1.5',
                              postcodeNotFound
                                ? 'bg-red-50 text-red-800 border border-red-200'
                                : postcodeValidation.canDeliver
                                ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                : 'bg-[#F2EFE8] text-[#0E291E] border border-[#F5C044]',
                            )}
                          >
                            <span>{postcodeNotFound ? '❌' : postcodeValidation.canDeliver ? '✓' : 'ℹ️'}</span>
                            <span>
                              {checkingPostcode
                                ? 'Checking Royal Mail / Ordnance Survey postcode directory…'
                                : livePostcode?.message || postcodeValidation.message}
                            </span>
                          </div>
                        )}

                        {/* Street suggestion chip from live lookup */}
                        {livePostcode?.suggestedStreets && livePostcode.suggestedStreets.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-body text-[10px] font-bold text-emerald-800">📍 Verified street for {livePostcode.postcode}:</span>
                            {livePostcode.suggestedStreets.map((st) => (
                              <button
                                key={st}
                                type="button"
                                onClick={() => {
                                  const numMatch = deliveryAddress.street.trim().match(/^(\d+[a-zA-Z]?)\b/)
                                  const nextStreet = numMatch ? `${numMatch[1]} ${st}` : st
                                  setDeliveryAddress((prev) => ({ ...prev, street: nextStreet }))
                                }}
                                className="rounded-lg border border-emerald-300 bg-emerald-100/80 px-2 py-0.5 font-body text-[10px] font-bold text-emerald-900 hover:bg-emerald-200 transition"
                              >
                                + Use &ldquo;{st}&rdquo;
                              </button>
                            ))}
                          </div>
                        )}

                        {/* Street & Door Number Input */}
                        <div>
                          <label htmlFor="bag-street" className="block font-body text-[10px] font-bold uppercase text-slate-600 mb-1">
                            2. House No. or Name &amp; Street *
                          </label>
                          <input
                            id="bag-street"
                            type="text"
                            ref={streetRef}
                            value={deliveryAddress.street}
                            onChange={(e) => setDeliveryAddress((prev) => ({ ...prev, street: e.target.value }))}
                            placeholder="e.g. 14 Oxford Road, or Rose Dene, Church Lane"
                            autoComplete="street-address"
                            className={cx(
                              'w-full rounded-xl border bg-white px-3 py-2 font-body text-xs text-ink placeholder:text-steel focus:outline-none',
                              deliveryAddress.street.trim()
                                ? streetValidation.valid
                                  ? 'border-emerald-400 focus:border-emerald-500'
                                  : 'border-[#F5C044] focus:border-[#D9A430]'
                                : 'border-ink/15 focus:border-[#D9A430]',
                            )}
                          />
                          {deliveryAddress.street.trim() && (
                            <p
                              className={cx(
                                'mt-1 font-body text-[10px] font-semibold flex items-center gap-1',
                                streetValidation.valid ? 'text-emerald-700' : 'text-[#1D5C3E]',
                              )}
                            >
                              <span>{streetValidation.valid ? '✓' : '⚠️'}</span>
                              <span>{streetValidation.message}</span>
                            </p>
                          )}
                        </div>

                        {/* Delivery Instructions & Preset Chips */}
                        <div className="space-y-1.5 pt-1">
                          <input
                            type="text"
                            value={deliveryAddress.instructions || ''}
                            onChange={(e) => setDeliveryAddress((prev) => ({ ...prev, instructions: e.target.value }))}
                            aria-label="Note for the driver"
                            placeholder="Delivery notes (e.g. Ring buzzer 4B, leave in safe place)"
                            className="w-full rounded-xl border border-ink/15 bg-white px-3 py-2 font-body text-xs text-ink placeholder:text-steel focus:border-[#D9A430] focus:outline-none"
                          />
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {['🚪 Leave at door', '🤝 Hand to me', '🔔 Ring buzzer', '📦 Leave in porch'].map((preset) => (
                              <button
                                key={preset}
                                type="button"
                                onClick={() => setDeliveryAddress((prev) => ({ ...prev, instructions: preset }))}
                                className="rounded-lg border border-ink/10 bg-white px-2 py-1 font-body text-[10px] font-medium text-slate-700 hover:bg-[#F2EFE8] hover:text-ink transition"
                              >
                                {preset}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Estimated Pick Up Time (Conditional) */}
                  {fulfilment === 'pickup' && (
                    <div className="rounded-2xl border border-ink/10 bg-[#FAF8F4]/60 p-4">
                      <p className="font-body text-[11px] font-bold uppercase tracking-wider text-ink">🕒 Store Pick Up</p>
                      <p className="mt-1.5 font-body text-xs text-ink">
                        {isScheduled ? (
                          <>Ready for <strong>{formattedScheduledTime}</strong></>
                        ) : (
                          <>Ready in about <strong>15 minutes</strong> once the kitchen accepts it.</>
                        )}
                        {!isScheduled && (
                          <button
                            type="button"
                            onClick={() => setTimingMode('scheduled')}
                            className="ml-1.5 font-bold text-[#1D5C3E] underline hover:text-ink"
                          >
                            Pick a later time
                          </button>
                        )}
                      </p>
                      <p className="mt-1.5 font-body text-[10px] text-slate-500">
                        📍 Pick up at: {getBusinessDetails().address}
                      </p>
                    </div>
                  )}

                  {/* Frequently Ordered Together / Quick 1-Tap Add Carousel */}
                  <div className="rounded-2xl border border-ink/10 bg-[#FAF8F4]/60 p-4">
                    <span className="block font-body text-[11px] font-bold uppercase tracking-wider text-ink">
                      🥤 Complete Your Order (1-Tap Add)
                    </span>
                    <div className="mt-3 grid grid-cols-2 gap-2">
                      {QUICK_PAIRINGS.map((item) => {
                        const prod = products?.get(item.id)
                        if (!prod || !isListedOnline(prod) || isProductSoldOut(prod, stock)) return null
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => add(prod)}
                            className="flex items-center justify-between rounded-xl border border-ink/10 bg-white p-2.5 text-left transition hover:border-[#F5C044] hover:bg-[#FAF8F4]/40 shadow-xs"
                          >
                            <div className="min-w-0 pr-1">
                              <p className="font-body text-[11px] font-bold text-ink truncate">{item.icon} {item.name}</p>
                              <p className="font-body text-[10px] text-[#1D5C3E] font-bold">{gbp(prod.price)}</p>
                            </div>
                            <span className="grid h-6 w-6 place-items-center rounded-full bg-[#F5C044] text-xs font-black text-ink shrink-0">
                              +
                            </span>
                          </button>
                        )
                      })}
                    </div>
                  </div>

                  {/* Promo Code Input */}
                  <div className="rounded-2xl border border-ink/10 bg-[#FAF8F4]/60 p-4">
                    <span className="block font-body text-[11px] font-bold uppercase tracking-wider text-ink">
                      🎁 Voucher Code
                    </span>
                    {promoCode ? (
                      <div className="mt-2 flex items-center justify-between gap-2 rounded-xl bg-emerald-50 border border-emerald-300 p-2.5">
                        <span className="min-w-0 font-body text-xs font-bold text-emerald-800">
                          {voucherShort > 0
                            ? `Add ${gbp(voucherShort)} more to use “${promoCode}”, or remove it`
                            : `✓ Code “${promoCode}” applied (-${gbp(discount)})`}
                        </span>
                        <button
                          type="button"
                          onClick={removePromo}
                          className="font-body text-[10px] font-bold text-red-600 hover:underline"
                        >
                          Remove
                        </button>
                      </div>
                    ) : (
                      <div className="mt-2 flex gap-2">
                        <input
                          type="text"
                          value={inputCode}
                          onChange={(e) => { setInputCode(e.target.value); setPromoError(null) }}
                          aria-label="Voucher code"
                          placeholder="e.g. FIRSTSPUD"
                          className="flex-1 rounded-xl border border-ink/15 bg-white px-3 py-2 font-body text-xs uppercase text-ink placeholder:normal-case focus:border-[#D9A430] focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => handleApplyPromo()}
                          className="rounded-xl bg-ink px-4 py-2 font-body text-xs font-bold uppercase tracking-wider text-white hover:bg-[#1D4433]"
                        >
                          Apply
                        </button>
                      </div>
                    )}
                    {!promoCode && vouchers.length > 0 && (
                      <div className="mt-2.5 space-y-1.5">
                        <p className="font-body text-[11px] font-semibold text-slate-600">Your Spud Club vouchers</p>
                        {vouchers.map((v) => (
                          <button
                            key={v.code}
                            type="button"
                            onClick={() => handleApplyPromo(v.code)}
                            className="flex w-full items-center justify-between gap-2 rounded-xl border border-[#F5C044] bg-white px-3 py-2.5 text-left font-body text-xs font-bold text-ink hover:bg-[#F5C044]/10"
                          >
                            <span className="min-w-0">
                              <span className="block truncate">{v.title}</span>
                              {v.minOrderPence > 0 && (
                                <span className="block text-[10px] font-medium text-slate-500">Basket of {gbp(v.minOrderPence)} or more</span>
                              )}
                            </span>
                            <span className="shrink-0 text-[#1D5C3E]">Use</span>
                          </button>
                        ))}
                      </div>
                    )}
                    {promoError && (
                      <p role="alert" className="mt-1.5 font-body text-[11px] text-red-600">{promoError}</p>
                    )}
                  </div>

                  {/* Kitchen Special Notes */}
                  <div className="rounded-2xl border border-ink/10 bg-[#FAF8F4]/60 p-4">
                    <label htmlFor="kitchen-notes" className="block font-body text-[11px] font-bold uppercase tracking-wider text-ink">
                      📝 Kitchen or Allergen Notes
                    </label>
                    <textarea
                      id="kitchen-notes"
                      rows={2}
                      value={kitchenNotes}
                      onChange={(e) => setKitchenNotes(e.target.value)}
                      placeholder="e.g. Extra crispy skin, butter on the side, allergies..."
                      className="mt-2 w-full rounded-xl border border-ink/15 bg-white p-2.5 font-body text-xs text-ink placeholder:text-steel focus:border-[#D9A430] focus:outline-none"
                    />
                  </div>

                  {/* Delivery Partner Apps Pill */}
                  <div className="rounded-2xl border border-ink/10 bg-[#FAF8F4]/40 p-3 text-center">
                    <p className="font-body text-[10px] text-slate-500">
                      Also available on <strong>Deliveroo</strong>, <strong>Uber Eats</strong>, and <strong>Just Eat</strong>
                    </p>
                  </div>
                </div>

                {/* Footer / Checkout */}
                <footer className="border-t border-ink/10 bg-white px-6 py-5 shadow-2xl">
                  <div className="space-y-1.5 text-xs font-body">
                    <div className="flex justify-between text-steel">
                      <span>Items Subtotal</span>
                      <span>{gbp(rawSubtotal)}</span>
                    </div>

                    {discount > 0 && (
                      <div className="flex justify-between text-emerald-600 font-bold">
                        <span>Voucher{promoCode ? ` ${promoCode}` : ''}</span>
                        <span>-{gbp(discount)}</span>
                      </div>
                    )}

                    {fulfilment === 'delivery' && (
                      <div className="flex justify-between text-ink font-medium">
                        <span>Delivery Fee</span>
                        <span className={deliveryFee === 0 ? 'text-emerald-600 font-bold' : ''}>
                          {deliveryFee === 0 ? 'FREE' : gbp(deliveryFee)}
                        </span>
                      </div>
                    )}

                    {serviceFee > 0 && (
                      <div className="flex justify-between text-steel">
                        <span>Packaging &amp; Service</span>
                        <span>{gbp(serviceFee)}</span>
                      </div>
                    )}

                    <div className="flex items-baseline justify-between pt-1 border-t border-ink/10">
                      <div>
                        <span className="font-bold uppercase tracking-wider text-ink text-sm">Total</span>
                        <span className="ml-2 font-body text-[10px] text-slate-500">
                          ({fulfilment === 'delivery' ? 'Home Delivery' : 'Pick Up'})
                        </span>
                      </div>
                      <span className="display text-3xl text-ink font-bold">{gbp(finalTotal)}</span>
                    </div>
                  </div>

                  {/* Delivery Boundary / Minimum Order Warnings */}
                  {fulfilment === 'delivery' && !isMinOrderMet && (
                    <div className="mt-2.5 rounded-xl border border-[#F5C044] bg-[#FAF8F4] p-2.5 text-[#0E291E] text-xs font-body">
                      <p className="font-bold">⚠️ Min. Delivery is {gbp(minOrderPence)}</p>
                      <p className="text-[10px] mt-0.5 text-[#1D5C3E]">
                        Add {gbp(minOrderPence - rawSubtotal)} more for home delivery, or switch to Store Pick Up.
                      </p>
                    </div>
                  )}

                  {tooFar && (
                    <div className="mt-2.5 rounded-xl border border-[#F5C044] bg-[#FAF8F4] p-2.5 text-[#0E291E] text-xs font-body">
                      <p className="font-bold">📍 Too far to deliver</p>
                      <p className="text-[11px] mt-0.5 text-[#1D5C3E]">{livePostcode?.message}</p>
                    </div>
                  )}

                  {needsPostcode && !tooFar && (
                    <div className="mt-2.5 rounded-xl border border-[#F5C044] bg-[#FAF8F4] p-2.5 text-[#0E291E] text-xs font-body">
                      <p className="font-bold">📍 Where are we delivering?</p>
                      <p className="text-[10px] mt-0.5 text-[#1D5C3E]">Tap the button below to add your postcode, so we can check we deliver to you.</p>
                    </div>
                  )}

                  {outsideArea && (
                    <div className="mt-2.5 rounded-xl border border-[#F5C044] bg-[#FAF8F4] p-2.5 text-[#0E291E] text-xs font-body">
                      <p className="font-bold">📍 Outside Delivery Area</p>
                      <p className="text-[10px] mt-0.5 text-[#1D5C3E]">
                        We deliver to Aylesbury postcodes (HP17-HP22). Switch to Store Pick Up to order!
                      </p>
                    </div>
                  )}

                  {(storeStatus.isKitchenPaused || kitchenPause.isPaused) && !isScheduled && (
                    <div className="mt-2.5 rounded-2xl border border-rose-400 bg-rose-950 p-3 text-xs font-body shadow-sm text-rose-100">
                      <p className="font-bold text-white flex items-center gap-1.5">
                        <span>⏸️ Live Orders Temporarily Paused</span>
                      </p>
                      <p className="text-[11px] mt-1 text-white/85 leading-snug">
                        {storeStatus.pauseReason || 'Staff have temporarily paused instant live orders to catch up with tickets.'}
                        {storeStatus.pauseResumeTime ? ` Auto-resumes at ~${storeStatus.pauseResumeTime}.` : ''}
                      </p>
                      <button
                        type="button"
                        onClick={() => setTimingMode('scheduled')}
                        className="mt-2 text-[11px] font-bold text-[#F5C044] underline hover:text-[#E2DDD2]"
                      >
                        📅 Tap here to select a scheduled pre-order time slot →
                      </button>
                    </div>
                  )}

                  {!storeStatus.isOpen && !storeStatus.isKitchenPaused && !kitchenPause.isPaused && !isScheduled && (
                    <div className="mt-2.5 rounded-2xl border border-[#F5C044] bg-[#0E291E] p-3 text-xs font-body shadow-sm text-[#F2EFE8]">
                      <p className="font-bold text-white flex items-center gap-1.5">
                        <span>🌙 Kitchen hours today: {storeStatus.opensTodayAt} – {storeStatus.closingTime}</span>
                      </p>
                      <p className="text-[11px] mt-1 text-white/85 leading-snug">
                        {storeStatus.message}
                      </p>
                      <button
                        type="button"
                        onClick={() => setTimingMode('scheduled')}
                        className="mt-2 text-[11px] font-bold text-[#F5C044] underline hover:text-[#E2DDD2]"
                      >
                        📅 Tap here to schedule a pre-order slot →
                      </button>
                    </div>
                  )}

                  {!isOnlineOrderingEnabled && (
                    <div className="mt-2.5 rounded-2xl border border-[#F5C044]/40 bg-[#0E291E] p-3 text-xs font-body shadow-sm text-[#F2EFE8]">
                      <p className="font-bold text-[#F5C044] flex items-center gap-1.5">
                        <span>📢 {orderingPausedTitle}</span>
                      </p>
                      <p className="text-[11px] mt-1 text-white/90 leading-snug">
                        {orderingPausedMessage}
                      </p>
                      <button
                        type="button"
                        onClick={() => setPausedModalOpen(true)}
                        className="mt-2 text-[11px] font-bold text-[#F5C044] underline hover:text-[#E2DDD2]"
                      >
                        📍 View Store Location &amp; Hours →
                      </button>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      if (!isOnlineOrderingEnabled) {
                        setPausedModalOpen(true)
                        return
                      }
                      // The button says "Switch to Store Pick Up" here, so do exactly that
                      // (it used to be greyed out and did nothing).
                      if (outsideArea || tooFar) {
                        setFulfilment('pickup')
                        return
                      }
                      // The button is never a dead grey button: it takes the customer to
                      // whatever is missing (the postcode / street box sits down inside the
                      // scrolling basket and was easy to miss — "the button doesn't work").
                      if (needsPostcode || postcodeNotFound) {
                        focusField(postcodeRef.current)
                        return
                      }
                      if (needsStreet) {
                        focusField(streetRef.current)
                        return
                      }
                      if (fulfilment === 'delivery' && !isMinOrderMet) {
                        close()
                        navigate('/menu')
                        return
                      }
                      if ((storeStatus.isKitchenPaused || kitchenPause.isPaused) && !isScheduled) {
                        setTimingMode('scheduled')
                      }
                      checkout()
                    }}
                    className="mt-4 w-full rounded-full bg-[#0E291E] py-4 font-body text-[11px] font-bold uppercase tracking-[0.18em] text-white transition-all duration-300 hover:bg-[#183D2E] active:scale-[0.98] disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    {!isOnlineOrderingEnabled
                      ? 'Online Ordering Launching Soon →'
                      : outsideArea || tooFar
                      ? 'Switch to Store Pick Up'
                      : postcodeNotFound
                      ? 'Enter a Valid UK Postcode'
                      : needsPostcode
                      ? 'Enter Full Postcode to Deliver'
                      : needsStreet
                      ? 'Enter House & Street Name'
                      : fulfilment === 'delivery' && !isMinOrderMet
                      ? `Add ${gbp(minOrderPence - rawSubtotal)} to Deliver`
                      : (storeStatus.isKitchenPaused || kitchenPause.isPaused) && !isScheduled
                      ? 'Schedule Pre-Order Slot'
                      : !storeStatus.isOpen && !isScheduled
                      ? 'Pick Scheduled Time Slot'
                      : `Proceed to Checkout · ${gbp(finalTotal)} →`}
                  </button>
                </footer>
              </>
            )}
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
      {/* Outside AnimatePresence: inside it, a closed checkout kept an invisible sheet over the page. */}
      <CheckoutModal isOpen={isCheckoutOpen} onClose={() => setCheckoutOpen(false)} />
      <OnlineOrderingPausedModal
        isOpen={isPausedModalOpen}
        onClose={() => setPausedModalOpen(false)}
        title={orderingPausedTitle}
        message={orderingPausedMessage}
      />
    </>
  )
}

