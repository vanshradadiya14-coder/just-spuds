import { useEffect, useState } from 'react'
import { getCustomerPlacedOrderIds, subscribeOrders, type Order } from '../services/orderStore'
import { useCart } from '../hooks/useCart'
import { gbp } from '../utils/format'

function findOwnLatestOrder(orders: Order[]): Order | null {
  const ownIds = getCustomerPlacedOrderIds()
  if (ownIds.length === 0) return null

  const own = orders.filter((o) => ownIds.includes(o.id))
  if (own.length === 0) return null

  return [...own].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  )[0] ?? null
}

export default function ReorderWidget() {
  const { reorder } = useCart()
  const [lastOrder, setLastOrder] = useState<Order | null>(null)

  useEffect(() => {
    return subscribeOrders((orders) => {
      setLastOrder(findOwnLatestOrder(orders))
    })
  }, [])

  if (!lastOrder || !lastOrder.lines || lastOrder.lines.length === 0) {
    return null
  }

  return (
    <div className="editorial-card rounded-[26px] p-4 sm:p-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-4">
          <div className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-[#EAF3EE] text-[#1D5C3E]">
            <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
              <path d="M3 3v5h5" />
            </svg>
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-editorial text-[11px] font-bold uppercase tracking-[0.18em] text-[#1D5C3E]">
                Welcome Back
              </span>
              <span className="text-[#0E291E]/25">·</span>
              <span className="font-mono text-[11px] text-[#5A6560]">
                Order #{lastOrder.shortId}
              </span>
            </div>
            <p className="mt-0.5 flex min-w-0 items-baseline gap-2 font-editorial text-[13px] text-[#0E291E]">
              <span className="truncate font-semibold">{lastOrder.lines.map((l) => `${l.qty}× ${l.name}`).join(', ')}</span>
              <strong className="shrink-0 font-editorial text-base font-extrabold text-[#1D5C3E] tabular-nums">
                {gbp(lastOrder.payment.total)}
              </strong>
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => reorder(lastOrder.lines)}
          className="rounded-full bg-[#0E291E] px-6 py-3 font-editorial text-[12px] font-bold text-white transition hover:bg-[#183D2E] active:scale-95 shrink-0"
        >
          Reorder Favourite →
        </button>
      </div>
    </div>
  )
}
