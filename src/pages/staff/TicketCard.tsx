import { useState, useEffect, useMemo } from 'react'
import { cx, gbp } from '../../utils/format'
import {
  getFirstOrderOfferCheck,
  getOrderPrepTiming,
  getPriceCheck,
  getStatusChangeBlocker,
  isOnKitchenBoard,
  promisedTime,
  recallCompletedOrder,
  refundedPence,
  toggleOrderLineChecked,
  type Order,
  type OrderStatus,
  type StatusChangeOptions,
} from '../../services/orderStore'
import { subscribeDrivers } from '../../services/driverStore'
import { parseKitchenNotes } from '../../utils/kitchenNotes'
import {
  extrasText,
  mealText,
  modifierText,
  saladsText,
  saucesText,
  stationForLine,
  type KitchenStation,
} from '../../utils/lineText'
import { extraItemsEntries, isDriverOnline } from './kitchenBoard'

/** Steps the column and the buttons do not already show. */
const STEP_TEXT: Partial<Record<OrderStatus, string>> = {
  quality_check: 'Checking',
  driver_assigned: 'Driver coming',
  driver_arrived_at_store: 'Driver here',
  out_for_delivery: 'With driver',
  failed_delivery: 'Not delivered',
}

const SOURCE_TEXT: Record<string, string> = { TILL: 'Till', PHONE: 'Phone', STAFF: 'Counter' }

const NOT_SAVED = 'Not saved. This device may be out of storage space. Try again, or tell the manager.'

export default function TicketCard({
  ord,
  handleStatusChange,
  handleOpenRejectModal,
  setPrintingOrder,
  sendOrderToDrivers,
  setFixingOrder,
  stationFilter = 'all',
  onTakePayment,
  actor,
}: {
  ord: Order
  /** `options.paidBy` says how the customer paid the driver: pass it on to updateOrderStatus. */
  handleStatusChange: (orderId: string, nextStatus: OrderStatus, options?: StatusChangeOptions) => unknown
  handleOpenRejectModal: (o: Order) => void
  setPrintingOrder: (o: Order) => void
  sendOrderToDrivers?: (orderId: string) => { ok: boolean; message: string }
  setFixingOrder?: (o: Order) => void
  stationFilter?: 'all' | KitchenStation
  /** On the till: opens the payment screen for this order. Without it the card only says where to pay. */
  onTakePayment?: (o: Order) => void
  /** Who is using this screen, for the order's history. */
  actor?: string
}) {
  const isDelivery = ord.fulfilment === 'delivery'
  const isCancelled = ord.status === 'cancelled'
  const isComplete = ord.status === 'delivered' || ord.status === 'collected'

  // Whole minutes are enough from across the kitchen, so a slow tick will do.
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (isComplete || isCancelled) return
    const interval = setInterval(() => setNow(Date.now()), 10_000)
    return () => clearInterval(interval)
  }, [isComplete, isCancelled])

  const prepTiming = getOrderPrepTiming(ord, new Date(now))
  const placedAt = new Date(ord.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  // A pre-order counts to its slot, not from the day it was placed. A finished ticket counts nothing.
  const timerText =
    isComplete || isCancelled
      ? placedAt
      : prepTiming.targetSlotLabel && !prepTiming.badgeLabel
      ? `Due ${prepTiming.targetSlotLabel}`
      : prepTiming.timerLabel
  const promised = promisedTime(ord, new Date(now))
  const isLate = !isComplete && !isCancelled && prepTiming.isOverdue
  const isWarning = !isComplete && !isCancelled && prepTiming.isWarn
  const isScheduledHold = !isComplete && !isCancelled && prepTiming.isScheduledHold

  const checkedSet = new Set(ord.checkedLineIds || [])
  const checkedCount = ord.lines.filter((l) => checkedSet.has(l.lineId)).length
  const totalLines = ord.lines.length
  const allLinesPlated = totalLines > 0 && checkedCount === totalLines

  const notes = parseKitchenNotes(ord.kitchenNotes)
  // Cashier, till number and discount are no use to a cook; eat in or takeaway is.
  const packing = notes.meta.filter((m) => /^(TAKEAWAY|EAT[ _]?IN)$/i.test(m)).map((m) => (/^T/i.test(m) ? 'Takeaway' : 'Eat in'))
  const idDigits = ord.shortId.split('-').pop() || ord.shortId
  const idPrefix = ord.shortId.slice(0, ord.shortId.length - idDigits.length)
  // This card redraws on a timer; these two read the menu and the order history.
  const priceCheck = useMemo(() => getPriceCheck(ord), [ord])
  const offerCheck = useMemo(() => getFirstOrderOfferCheck(ord), [ord])

  const isRefunded = ord.payment.status === 'refunded'
  const isActive = !isCancelled && !isComplete
  const givenBack = refundedPence(ord)
  const latestExtras = extraItemsEntries(ord).pop()
  const beingMade = ord.status === 'accepted' || ord.status === 'baking' || ord.status === 'quality_check'
  const [notice, setNotice] = useState('')
  useEffect(() => {
    if (!notice) return
    const t = setTimeout(() => setNotice(''), 8000)
    return () => clearTimeout(t)
  }, [notice])
  const tickLine = (lineId: string) => {
    if (isActive && !toggleOrderLineChecked(ord.id, lineId)) setNotice(NOT_SAVED)
  }

  // Starts on what the customer chose at checkout; staff correct it when they paid the other way.
  const [paidByPick, setPaidByPick] = useState<'cash' | 'driver_device' | null>(null)
  const paidBy = paidByPick || (ord.payment.method === 'cash' ? 'cash' : 'driver_device')
  const driverTookPayment = isDelivery && ord.payment.status === 'pending_delivery' && ord.payment.total > 0

  const [driverOnline, setDriverOnline] = useState(false)
  useEffect(() => {
    if (isDelivery && isActive) return subscribeDrivers((all) => setDriverOnline(isDriverOnline(all)))
  }, [isDelivery, isActive])
  const sendToDriverApp = driverOnline && sendOrderToDrivers && (
    <button
      type="button"
      onClick={() => setNotice(sendOrderToDrivers(ord.id).message)}
      className="w-full min-h-[44px] rounded-xl border border-[#F5C044]/40 bg-white/5 font-body text-xs font-bold text-[#F7CC63] hover:bg-white/10"
    >
      Send to driver app
    </button>
  )

  return (
    <div
      key={ord.id}
      className={cx(
        'rounded-3xl border flex flex-col justify-between shadow-2xl transition-all',
        isLate
          ? 'border-red-500 bg-gradient-to-b from-red-950/60 to-[#0E291E] ring-4 ring-red-500/50 shadow-red-950/50'
          : isCancelled
          ? 'border-red-500/40 bg-red-950/20'
          : isScheduledHold
          ? 'border-indigo-400/50 bg-gradient-to-b from-indigo-950/40 to-[#0E291E]'
          : ord.status === 'placed'
          ? 'border-[#F5C044] bg-gradient-to-b from-[#0A1F17]/40 to-[#0E291E] ring-2 ring-[#F5C044]/40'
          : ord.status === 'baking' || ord.status === 'quality_check'
          ? 'border-orange-500/50 bg-gradient-to-b from-orange-950/30 to-[#0E291E]'
          : 'border-white/10 bg-white/[0.04]'
      )}
    >
      {/* Header: what a cook needs from across the kitchen is big, the rest is one quiet line */}
      <div className="p-3 border-b border-white/10 space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div
            title={`Ordered at ${placedAt}`}
            className={cx(
              'px-2.5 py-1 rounded-xl text-lg leading-tight font-black tabular-nums flex items-center gap-2',
              isLate
                ? 'bg-red-600 text-white ring-2 ring-red-400'
                : isScheduledHold
                ? 'bg-indigo-500/30 text-indigo-200 border border-indigo-400/40'
                : isWarning
                ? 'bg-[#D9A430] text-slate-950 ring-1 ring-[#F7CC63]'
                : isActive
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                : 'bg-white/10 text-white/70'
            )}
          >
            <span>{timerText}</span>
            {prepTiming.badgeLabel && <span className="text-xs uppercase font-black">{prepTiming.badgeLabel}</span>}
          </div>
          <span
            className={cx(
              'rounded-xl px-2.5 py-1 font-body text-sm font-black uppercase',
              isDelivery ? 'bg-[#F5C044] text-ink' : 'bg-emerald-400 text-ink'
            )}
          >
            {isDelivery ? 'Delivery' : 'Pick up'}
          </span>
        </div>

        <div>
          <div className="flex items-center gap-x-2 gap-y-1 flex-wrap">
            <span className="font-body text-3xl leading-none text-white font-black tabular-nums whitespace-nowrap">
              <span className="text-sm text-white/60">#{idPrefix}</span>
              {idDigits}
            </span>
            {checkedCount > 0 && isActive && (
              <span className={cx('rounded-lg px-2 py-0.5 font-body text-sm font-black tabular-nums', allLinesPlated ? 'bg-emerald-500 text-slate-950' : 'bg-emerald-500/20 text-emerald-300')}>
                ✓ {checkedCount}/{totalLines}
              </span>
            )}
            {(isCancelled || STEP_TEXT[ord.status]) && (
              <span className={cx('rounded-lg px-2 py-0.5 font-body text-xs font-black uppercase', isCancelled ? 'bg-red-500/30 text-red-200' : 'bg-white/10 text-[#F7CC63]')}>
                {isCancelled ? 'Declined' : STEP_TEXT[ord.status]}
              </span>
            )}
            {ord.isTest && (
              <span className="rounded-lg bg-fuchsia-500 px-2 py-0.5 font-body text-xs font-black uppercase text-white" title="Training order from Simulate rush, not counted anywhere">
                Test
              </span>
            )}
          </div>

          <p className="font-body text-sm text-white/70 mt-1">
            <strong className="text-white">{ord.customer.name}</strong> &bull; {SOURCE_TEXT[ord.source || ''] || 'Website'}
            {ord.customer.phone && <> &bull; {ord.customer.phone}</>}
          </p>
          {ord.isScheduled && <p className="font-body text-sm font-black text-indigo-200 mt-0.5">Pre-order for {ord.scheduledFor || ord.estimatedDeliveryTime}</p>}
          {promised && (
            <p className="font-body text-sm font-black text-[#F7CC63] mt-0.5">
              {isDelivery ? 'Promised at the door' : 'Promised'} {promised.clock}
              {beingMade && (promised.minsLeft > 0 ? ` (${promised.minsLeft} min left)` : ' (due now)')}
            </p>
          )}
          {isDelivery && ord.customer.streetAddress && (
            <p className="font-body text-sm text-[#F7CC63] font-semibold mt-0.5">
              📍 {ord.customer.streetAddress}, {ord.customer.postcode}
            </p>
          )}
        </div>
      </div>

      {/* Body: Allergen Alerts & Food Checklist */}
      <div className="p-3 space-y-3 flex-1">
        {/* Cancellation Notice if Rejected */}
        {isCancelled && ord.cancellation && (
          <div className="rounded-xl border border-red-500/50 bg-red-950/40 p-3 font-body text-xs text-red-200">
            <p className="font-bold uppercase text-red-400 text-[10px]">Reason for Rejection:</p>
            <p className="mt-0.5 font-medium">&ldquo;{ord.cancellation.reason}&rdquo;</p>
            <p className="mt-1 text-[11px] text-white/80 font-bold">
              {ord.cancellation.refundAmount > 0 ? `Give ${gbp(ord.cancellation.refundAmount)} back at the till.` : 'Nothing to give back.'}
            </p>
          </div>
        )}

        {isRefunded && isActive && (
          <div role="alert" className="rounded-xl border-2 border-rose-400 bg-rose-600 p-3 font-body text-sm font-black text-white">
            REFUNDED. Ask the manager before {beingMade ? 'making this' : 'handing it over'}.
          </div>
        )}

        {latestExtras && beingMade && (
          <div className="rounded-xl border-2 border-[#F5C044] bg-[#F5C044]/15 p-2.5 font-body text-xs font-bold text-[#F2EFE8]">
            Extra items added at {latestExtras.timestamp}: {latestExtras.description}
          </div>
        )}

        {!offerCheck.ok && !isCancelled && (
          <div role="alert" className="rounded-xl border-2 border-[#F5C044] bg-[#0A1F17]/60 p-2.5 font-body text-[11px] font-bold text-[#F2EFE8]">
            🎟️ {offerCheck.message}
          </div>
        )}

        {!priceCheck.ok && !isCancelled && (
          <div role="alert" className="rounded-xl border-2 border-red-500 bg-red-950/60 p-2.5 font-body text-[11px] font-bold text-red-100">
            💷 {priceCheck.message}
          </div>
        )}

        {/* Buzzer, table, eat in or takeaway: separate from real instructions */}
        {!isCancelled && (notes.callouts.length > 0 || packing.length > 0) && (
          <div className="flex flex-wrap items-center gap-1.5">
            {notes.callouts.map((c) => (
              <span key={c} className="rounded-lg bg-[#F5C044] px-2.5 py-1 font-body text-base font-black uppercase text-ink">
                {c}
              </span>
            ))}
            {packing.map((m) => (
              <span key={m} className="rounded-lg border border-white/20 bg-white/5 px-2.5 py-1 font-body text-sm font-bold text-white">
                {m}
              </span>
            ))}
          </div>
        )}

        {/* CRITICAL ALLERGEN / INSTRUCTION BOX — only genuine notes go in here */}
        {notes.note && !isCancelled && (
          <div className="rounded-xl border-2 border-[#F5C044] bg-[#F5C044] text-ink p-3 font-body text-lg leading-snug font-black shadow-lg">
            <p className="text-xs uppercase">⚠️ Allergy or note</p>
            <p className="break-words">{notes.note}</p>
          </div>
        )}

        {/* Food Lines List — interactive check-off per item for kitchen assembly */}
        <div className="space-y-2.5 divide-y divide-white/[0.06]">
          {ord.lines.map((l) => {
            const isChecked = checkedSet.has(l.lineId)
            const lineStation = stationForLine(l)
            const isDimmedByStation = stationFilter !== 'all' && lineStation !== stationFilter

            return (
              <div
                key={l.lineId}
                onClick={() => tickLine(l.lineId)}
                role={!isCancelled && !isComplete ? 'button' : undefined}
                tabIndex={!isCancelled && !isComplete ? 0 : undefined}
                onKeyDown={(e) => {
                  if ((e.key === 'Enter' || e.key === ' ') && !isCancelled && !isComplete) {
                    e.preventDefault()
                    tickLine(l.lineId)
                  }
                }}
                title={!isCancelled && !isComplete ? 'Tap to toggle item plated / packed' : undefined}
                className={cx(
                  'pt-2.5 first:pt-0 rounded-xl transition select-none',
                  !isCancelled && !isComplete && 'cursor-pointer hover:bg-white/[0.04] px-2 py-1.5 -mx-2',
                  isChecked && 'opacity-55 bg-emerald-500/[0.06]',
                  isDimmedByStation && 'opacity-35'
                )}
              >
                <div className="flex items-start gap-2 text-xl font-bold text-white leading-tight">
                    {!isCancelled && (
                      <span
                        className={cx(
                          'mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-md border text-sm font-black transition',
                          isChecked
                            ? 'border-emerald-400 bg-emerald-500 text-slate-950'
                            : 'border-white/25 bg-white/5 text-transparent'
                        )}
                      >
                        ✓
                      </span>
                    )}
                    <div className="min-w-0 break-words">
                      <span className="text-[#F5C044] mr-2 text-2xl leading-none font-black tabular-nums">{l.qty}x</span>
                      <span className={cx(isChecked && 'line-through text-emerald-200')}>{l.name}</span>
                    </div>
                </div>

                {/* Leave-offs and swaps from the till ("NO BUTTER", "GARLIC BUTTER") */}
                {l.conversationalModifiers && l.conversationalModifiers.length > 0 && (
                  <div className="mt-1 flex flex-wrap gap-1 pl-8">
                    {l.conversationalModifiers.map((m, i) => (
                      <span
                        key={i}
                        className={`rounded-md px-2 py-0.5 font-body text-base font-black uppercase ${m.type === 'no' ? 'bg-rose-500 text-white' : 'bg-white/15 text-white'}`}
                      >
                        {modifierText(m)}
                      </span>
                    ))}
                  </div>
                )}

                {l.extras && l.extras.length > 0 && (
                  <p className="font-body text-base leading-snug text-[#EFE0B0] mt-1 font-semibold pl-8">
                    + {extrasText(l)}
                  </p>
                )}

                {l.salads && l.salads.length > 0 && (
                  <p className="font-body text-base leading-snug text-emerald-300 font-semibold mt-0.5 pl-8">
                    Salad: {saladsText(l)}
                  </p>
                )}

                {l.sauces && l.sauces.length > 0 && (
                  <p className="font-body text-base leading-snug text-[#F7CC63] font-semibold mt-0.5 pl-8">
                    Sauce: {saucesText(l)}
                  </p>
                )}

                {l.meal && (
                  <div className="mt-1.5 ml-8 inline-flex flex-wrap items-center gap-1.5 rounded-md bg-white/10 px-2.5 py-1 text-base leading-snug font-bold text-[#F7CC63]">
                    <span>Meal:</span>
                    <span>{mealText(l) || 'drink + snack'}</span>
                  </div>
                )}

                {l.notes && (
                  <div className="mt-1 ml-8 rounded-lg bg-red-950/60 border border-red-500/40 px-2 py-0.5 inline-block text-base font-bold text-red-100">
                    ⚠️ {l.notes}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>

      {/* Footer: Action Controls & 1-Click Thermal Print */}
      <div className="p-3 border-t border-white/10 bg-black/20 space-y-2.5">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPrintingOrder(ord)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/20 bg-white/5 min-h-[44px] px-3 font-body text-xs font-bold text-[#F7CC63] hover:bg-white/15"
            >
              <span>🖨️</span>
              <span>Ticket</span>
            </button>
            {setFixingOrder && (
              <button
                type="button"
                onClick={() => setFixingOrder(ord)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#F5C044]/40 bg-[#F5C044]/10 min-h-[44px] px-3 font-body text-xs font-bold text-[#F7CC63] hover:bg-[#F5C044]/20"
                title="Correct this order's step, payment or total"
              >
                <span>🛠️</span>
                <span>Fix</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {ord.payment.promoCode && (
              <span className="rounded-md border border-[#F5C044]/40 bg-[#F5C044]/15 px-2 py-0.5 font-body text-[10px] font-black uppercase tracking-wider text-[#F7CC63] shadow-xs">
                🎟️ {ord.payment.promoCode} (-{gbp(ord.payment.discount || 0)})
              </span>
            )}
            <span className="font-body text-xs font-bold">
              {isRefunded ? (
                <span className="text-rose-300">Refunded {gbp(ord.payment.total)}</span>
              ) : ord.payment.status === 'paid' ? (
                <span className="text-emerald-400">
                  ✓ Paid {gbp(ord.payment.total)}{givenBack > 0 && `, ${gbp(givenBack)} refunded`}
                </span>
              ) : ord.fulfilment === 'delivery' ? (
                <span className="text-[#F5C044]">Driver collects {gbp(ord.payment.total)}</span>
              ) : (
                <span className="text-[#F5C044]">To pay {gbp(ord.payment.total)}</span>
              )}
            </span>
          </div>
        </div>

        {notice && (
          <p role="status" className="rounded-xl border border-[#F5C044]/50 bg-[#163829] p-2.5 font-body text-xs font-bold text-white">
            {notice}
          </p>
        )}

        {/* Completed Order Recall Button */}
        {isComplete && (
          <div className="pt-1">
            <button
              type="button"
              onClick={() => {
                if (!recallCompletedOrder(ord.id, actor)) setNotice(NOT_SAVED)
              }}
              className="w-full min-h-[44px] rounded-xl border border-white/15 bg-white/5 py-2.5 font-body text-xs font-bold text-white/75 hover:bg-white/15 hover:text-white transition flex items-center justify-center gap-1.5"
              title="Marked as done by mistake? This puts the ticket back"
            >
              <span>↩️</span>
              <span>Not done: put it back</span>
            </button>
          </div>
        )}

        {/* 1-Click Ticket Status & Decision Action Bar */}
        {!isCancelled && !isComplete && (
          <div className="space-y-2 pt-1">
            {/* INCOMING NEW ORDER: Mandatory Accept vs Reject Choice */}
            {ord.status === 'placed' && (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => handleStatusChange(ord.id, 'accepted')}
                  className="min-h-[52px] rounded-xl bg-emerald-500 font-body text-base font-black text-slate-950 hover:bg-emerald-400 flex items-center justify-center gap-1.5 transition active:scale-95"
                >
                  <span>✓</span>
                  <span>Accept</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleOpenRejectModal(ord)}
                  className="min-h-[52px] rounded-xl border border-red-500/40 bg-red-950/40 font-body text-base font-bold text-red-200 hover:bg-red-900/60 hover:text-white flex items-center justify-center gap-1.5 transition active:scale-95"
                >
                  <span>✕</span>
                  <span>Decline</span>
                </button>
              </div>
            )}

            {beingMade && (
              <>
                <button
                  type="button"
                  onClick={() => handleStatusChange(ord.id, ord.status === 'accepted' ? 'baking' : isDelivery ? 'out_for_delivery' : 'ready_for_pickup')}
                  className={cx(
                    'w-full min-h-[52px] rounded-xl px-3 font-body text-base font-black transition active:scale-95',
                    ord.status === 'accepted' ? 'bg-orange-500 text-slate-950 hover:bg-orange-400' : 'bg-[#F5C044] text-ink hover:bg-[#F7CC63]',
                  )}
                >
                  {ord.status === 'accepted' ? 'Start baking' : isDelivery ? 'Picked up by driver' : 'Ready for pick up'}
                </button>
                {/* Smaller, and away from the main button. */}
                <div className="flex items-stretch gap-2 font-body text-xs font-bold">
                  {ord.status === 'baking' && (
                    <button
                      type="button"
                      onClick={() => handleStatusChange(ord.id, 'quality_check')}
                      className="flex-1 min-h-[44px] rounded-xl border border-white/15 bg-white/5 px-2 text-white/80 hover:bg-white/10"
                      title="Out of the oven, being checked and bagged"
                    >
                      Check and bag
                    </button>
                  )}
                  {/* Counter sales are often handed over without anyone working through the steps. */}
                  {!isDelivery && ord.source !== 'WEBSITE' && (ord.payment.status === 'paid' || isRefunded) && (
                    <button
                      type="button"
                      onClick={() => handleStatusChange(ord.id, 'collected')}
                      className="flex-1 min-h-[44px] rounded-xl border border-emerald-400/40 bg-emerald-500/10 px-2 text-emerald-200 hover:bg-emerald-500/20"
                    >
                      {isRefunded ? 'Take off the screen' : 'Already handed over'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleOpenRejectModal(ord)}
                    className="ml-auto min-h-[44px] min-w-[44px] rounded-xl border border-red-500/30 bg-red-950/20 text-red-300 hover:bg-red-900/40"
                    title="Cancel this order"
                    aria-label="Cancel this order"
                  >
                    ✕
                  </button>
                </div>
                {ord.status !== 'accepted' && sendToDriverApp}
              </>
            )}

            {/* DIRECT DRIVER PICKUP HANDOVER (if in ready state) */}
            {ord.status === 'ready_for_delivery' && (
              <div className="rounded-2xl border border-[#F5C044]/40 bg-[#D9A430]/10 p-3 text-center space-y-2">
                <div className="flex items-center justify-center gap-2 text-[#F7CC63] font-body text-xs font-bold">
                  <span className="h-2 w-2 rounded-full bg-[#F5C044] animate-pulse" />
                  <span>Hot Food Packed &bull; Waiting for Driver</span>
                </div>
                <button
                  type="button"
                  onClick={() => handleStatusChange(ord.id, 'out_for_delivery')}
                  className="w-full rounded-xl bg-[#F5C044] py-3 font-body text-xs font-black uppercase tracking-wider text-ink shadow hover:bg-[#F7CC63] flex items-center justify-center gap-1.5 transition active:scale-95"
                >
                  <span>🛵</span>
                  <span>Mark as Picked Up by Driver &rarr;</span>
                </button>
              </div>
            )}

            {(ord.status === 'driver_assigned' || ord.status === 'driver_arrived_at_store' || ord.status === 'order_collected') && (
              <div className="rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-center space-y-2 font-body">
                <span className="text-emerald-300 text-xs font-bold block">
                  🛵 Driver at Counter
                </span>
                <button
                  type="button"
                  onClick={() => handleStatusChange(ord.id, 'out_for_delivery')}
                  className="w-full rounded-xl bg-[#F5C044] py-3 text-xs font-black uppercase text-ink shadow hover:bg-[#F7CC63] flex items-center justify-center gap-1.5 transition active:scale-95"
                >
                  <span>📦</span>
                  <span>Hand Food to Driver (Out for Delivery) &rarr;</span>
                </button>
              </div>
            )}

            {ord.status === 'failed_delivery' && (
              <div className="space-y-2 font-body">
                <div className="rounded-xl border border-red-500/50 bg-red-950/50 p-2.5 text-center text-xs font-bold text-red-200">
                  🚨 Delivery Failed: {ord.deliveryDetails?.failedReason || 'Customer unreachable'}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => handleStatusChange(ord.id, 'out_for_delivery')}
                    className="rounded-xl bg-[#F5C044] py-2.5 text-xs font-black uppercase text-ink hover:bg-[#F7CC63]"
                  >
                    🛵 Re-Deliver
                  </button>
                  <button
                    type="button"
                    onClick={() => handleOpenRejectModal(ord)}
                    className="rounded-xl border border-red-500/40 bg-red-950/40 py-2.5 text-xs font-bold uppercase text-red-300 hover:bg-red-900/60"
                  >
                    ✕ Cancel
                  </button>
                </div>
                {sendToDriverApp}
              </div>
            )}

            {/* ORDER IN TRANSIT OR READY ON COUNTER: Staff Marks as Done */}
            {(ord.status === 'out_for_delivery' || ord.status === 'ready_for_pickup') && (
              <div className="space-y-1.5">
                {ord.status === 'ready_for_pickup' && (
                  <button
                    type="button"
                    onClick={() => handleStatusChange(ord.id, 'baking')}
                    className="w-full min-h-[44px] rounded-xl border border-white/10 bg-white/5 font-body text-xs font-bold text-white/70 hover:bg-white/10 hover:text-white"
                    title="Bumped by mistake? Put it back in the oven column"
                  >
                    ↩ Back to oven
                  </button>
                )}
                {/* Only days later, under Earlier orders: nobody came for it and nobody paid. */}
                {ord.status === 'ready_for_pickup' && ord.payment.status === 'pending_store' && !isOnKitchenBoard(ord, new Date(now)) && (
                  <button
                    type="button"
                    onClick={() => handleOpenRejectModal(ord)}
                    className="w-full min-h-[44px] rounded-xl border border-red-500/40 bg-red-950/40 font-body text-xs font-bold text-red-200 hover:bg-red-900/60"
                  >
                    Never collected: cancel
                  </button>
                )}
                {(() => {
                  const blocker = getStatusChangeBlocker(ord, isDelivery ? 'delivered' : 'collected')
                  if (blocker && onTakePayment) {
                    return (
                      <button
                        type="button"
                        onClick={() => onTakePayment(ord)}
                        className="w-full min-h-[48px] rounded-xl bg-[#F5C044] py-3 font-body text-sm font-black text-ink hover:bg-[#F7CC63]"
                      >
                        Unpaid: take payment ({gbp(ord.payment.total)})
                      </button>
                    )
                  }
                  if (blocker) {
                    return (
                      <p className="w-full rounded-xl border border-[#F5C044]/50 bg-[#D9A430]/10 px-3 py-3 text-center font-body text-xs font-bold text-[#F7CC63]">
                        Unpaid: customer pays at the till
                      </p>
                    )
                  }
                  return (
                    <>
                      {driverTookPayment && (
                        <div role="group" aria-label="How the customer paid" className="flex items-center gap-2 font-body text-xs font-bold">
                          <span className="text-white/70">Paid by</span>
                          {([['cash', 'Cash'], ['driver_device', 'Card']] as const).map(([value, text]) => (
                            <button
                              key={value}
                              type="button"
                              onClick={() => setPaidByPick(value)}
                              aria-pressed={paidBy === value}
                              className={cx(
                                'min-h-[44px] flex-1 rounded-xl border',
                                paidBy === value ? 'border-[#F7CC63] bg-[#F5C044] font-black text-ink' : 'border-white/15 bg-white/5 text-white/70 hover:bg-white/10',
                              )}
                            >
                              {paidBy === value && '✓ '}
                              {text}
                            </button>
                          ))}
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => handleStatusChange(ord.id, isDelivery ? 'delivered' : 'collected', driverTookPayment ? { paidBy } : undefined)}
                        className="w-full min-h-[52px] rounded-xl bg-emerald-500 font-body text-base font-black text-slate-950 hover:bg-emerald-400 transition active:scale-95"
                      >
                        <span>{isDelivery ? 'Delivered' : 'Collected'}</span>
                      </button>
                    </>
                  )
                })()}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
