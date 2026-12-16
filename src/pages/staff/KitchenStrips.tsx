import { useEffect, useState, type ReactNode } from 'react'
import { clearEarlierOrders, preorderSlotLabel, type Order } from '../../services/orderStore'
import { cx, gbp } from '../../utils/format'

const itemsText = (o: Order) => o.lines.map((l) => `${l.qty}x ${l.name}`).join(', ')

/** One order per line; a tap opens its full ticket underneath. */
function OrderRows({
  orders,
  label,
  renderCard,
  hideItems = false,
}: {
  orders: Order[]
  label: (o: Order) => ReactNode
  renderCard: (o: Order) => ReactNode
  hideItems?: boolean
}) {
  const [openId, setOpenId] = useState<string | null>(null)
  return (
    <ul className="space-y-2">
      {orders.map((o) => (
        <li key={o.id} className="rounded-xl border border-white/10 bg-black/30">
          <button
            type="button"
            onClick={() => setOpenId(openId === o.id ? null : o.id)}
            aria-expanded={openId === o.id}
            className="flex min-h-[48px] w-full flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-left font-body text-sm text-white hover:bg-white/5"
          >
            {label(o)}
            {!hideItems && <span className="min-w-0 flex-1 truncate text-xs text-white/60">{itemsText(o)}</span>}
            <span className="text-xs font-bold text-[#F7CC63]">{openId === o.id ? 'Close' : 'Open'}</span>
          </button>
          {openId === o.id && <div className={cx('max-w-md', hideItems ? 'p-1 pt-0' : 'p-3 pt-0')}>{renderCard(o)}</div>}
        </li>
      ))}
    </ul>
  )
}

function Strip({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <section className={cx('mb-3 min-w-[280px] flex-1 rounded-2xl border border-white/10 bg-[#0E291E]/80 font-body', open && 'basis-full')}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex min-h-[48px] w-full items-center gap-3 px-4 py-2 text-left"
      >
        <span className="shrink-0 text-sm font-black text-white">{title}</span>
        <span className="min-w-0 flex-1 truncate text-xs text-white/60">{hint}</span>
        <span className="shrink-0 text-xs font-bold text-[#F7CC63]">{open ? 'Hide' : 'Show'}</span>
      </button>
      {open && <div className="space-y-3 border-t border-white/10 p-3">{children}</div>}
    </section>
  )
}

/** Accepted pre-orders that are not due to be started yet. */
export function LaterOrders({ orders, now, renderCard }: { orders: Order[]; now: Date; renderCard: (o: Order) => ReactNode }) {
  if (orders.length === 0) return null
  return (
    <Strip title={`Later (${orders.length})`} hint={`Next: ${preorderSlotLabel(orders[0], now)}, #${orders[0].shortId}`}>
      <OrderRows
        orders={orders}
        renderCard={renderCard}
        label={(o) => (
          <>
            <span className="rounded-lg bg-indigo-500/30 px-2 py-1 text-xs font-black text-indigo-100">{preorderSlotLabel(o, now)}</span>
            <span className="font-black">#{o.shortId}</span>
            <span className="text-xs text-white/80">{o.customer.name}</span>
          </>
        )}
      />
    </Strip>
  )
}

/** Finished tickets, one short line each: they need no room until one has to come back. */
export function CompletedOrders({ orders, renderCard }: { orders: Order[]; renderCard: (o: Order) => ReactNode }) {
  return (
    <OrderRows
      orders={orders}
      renderCard={renderCard}
      hideItems
      label={(o) => (
        <>
          <span className="font-black">#{o.shortId.split('-').pop()}</span>
          <span className="min-w-0 flex-1 truncate text-xs text-white/70">{o.customer.name}</span>
        </>
      )}
    />
  )
}

const isPaidFor = (o: Order) => o.payment.status === 'paid' || o.payment.status === 'refunded'

/** Why an old order cannot simply be cleared, or ''. */
const needsDecision = (o: Order) => (o.status === 'placed' ? 'Not accepted' : isPaidFor(o) ? '' : 'Not paid')

/** Unfinished orders from earlier days, kept off the board but never hidden silently. */
export function EarlierOrders({ orders, actor, renderCard }: { orders: Order[]; actor: string; renderCard: (o: Order) => ReactNode }) {
  const [confirming, setConfirming] = useState(false)
  const [message, setMessage] = useState('')
  useEffect(() => {
    if (!message) return
    const t = setTimeout(() => setMessage(''), 12_000)
    return () => clearTimeout(t)
  }, [message])
  const open = orders.filter(needsDecision)
  const clearable = orders.length - open.length
  if (orders.length === 0 && !message) return null

  const clearAll = () => {
    setConfirming(false)
    setMessage(clearEarlierOrders(orders.map((o) => o.id), actor).message)
  }

  return (
    <Strip title={`Earlier orders (${orders.length})`} hint={open.length > 0 ? `${open.length} not paid or not accepted` : 'From earlier days, not marked as done'}>
      {message && (
        <p role="status" className="rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-sm text-white">
          {message}
        </p>
      )}
      {confirming ? (
        <div role="alertdialog" aria-label="Clear earlier orders" className="flex flex-wrap items-center gap-3 rounded-xl border border-[#F5C044]/50 bg-[#163829] p-3">
          <p className="min-w-0 flex-1 text-sm text-white">
            Mark {clearable} paid order{clearable === 1 ? '' : 's'} as done? No money moves.
            {open.length > 0 && ` ${open.length} not paid or not accepted will stay here.`}
          </p>
          <button type="button" onClick={() => setConfirming(false)} className="min-h-[44px] rounded-xl border border-white/20 bg-white/5 px-4 text-sm font-bold text-white hover:bg-white/10">
            Keep them
          </button>
          <button type="button" onClick={clearAll} className="min-h-[44px] rounded-xl bg-[#F5C044] px-4 text-sm font-black text-ink hover:bg-[#F7CC63]">
            Yes, clear {clearable}
          </button>
        </div>
      ) : (
        clearable > 0 && (
          <button
            type="button"
            onClick={() => {
              setMessage('')
              setConfirming(true)
            }}
            className="min-h-[44px] rounded-xl bg-[#F5C044] px-4 text-sm font-black text-ink hover:bg-[#F7CC63]"
          >
            Clear all
          </button>
        )
      )}
      {/* The ones that need a decision first. */}
      <OrderRows
        orders={[...open, ...orders.filter((o) => !needsDecision(o))]}
        renderCard={renderCard}
        label={(o) => (
          <>
            <span className="text-xs text-white/60">{new Date(o.createdAt).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}</span>
            <span className="font-black">#{o.shortId}</span>
            <span className="text-xs text-white/80">{o.customer.name}</span>
            <span className="text-xs tabular-nums text-white/80">{gbp(o.payment.total)}</span>
            {needsDecision(o) && <span className="rounded-lg bg-rose-500/25 px-2 py-0.5 text-xs font-black text-rose-100">{needsDecision(o)}</span>}
          </>
        )}
      />
    </Strip>
  )
}
