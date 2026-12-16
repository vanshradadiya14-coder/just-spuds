import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useCart } from '../hooks/useCart'
import { useModalOpen } from '../hooks/useModalOpen'
import { useUploadPending } from '../hooks/useUploadPending'
import { getAllActiveCustomerOrders, subscribeOrders, type Order } from '../services/orderStore'

const PLACEMENT = 'fixed z-40 bottom-[calc(max(var(--dock-h,0px),var(--orderbar-h,0px))+var(--consent-h,0px)+10px)]'

function statusLabel(status: Order['status']) {
  switch (status) {
    case 'placed':
      return 'Waiting for the shop'
    case 'accepted':
      return 'Order Confirmed'
    case 'baking':
      return 'Baking Fresh in Oven'
    case 'quality_check':
      return 'Packing Your Order'
    case 'ready_for_pickup':
      return 'Ready for Pick Up'
    case 'ready_for_delivery':
    case 'driver_assigned':
    case 'driver_arrived_at_store':
    case 'order_collected':
      return 'Courier Collecting'
    case 'out_for_delivery':
      return 'Out for Delivery'
    default:
      return 'Preparing Order'
  }
}

export default function ActiveOrderBanner() {
  const { pathname } = useLocation()
  const [activeOrders, setActiveOrders] = useState<Order[]>(() => getAllActiveCustomerOrders())
  const [selectedIndex, setSelectedIndex] = useState(0)
  const [minimized, setMinimized] = useState(false)
  const modalOpen = useModalOpen()
  const { isOpen: isBagOpen } = useCart()

  const isTrackingPage = pathname.startsWith('/track')
  const isInternalPortal = pathname.startsWith('/staff') || pathname.startsWith('/driver') || pathname.startsWith('/admin')

  useEffect(() => {
    const update = () => setActiveOrders(getAllActiveCustomerOrders())
    update()
    return subscribeOrders(update)
  }, [])

  const index = selectedIndex < activeOrders.length ? selectedIndex : 0
  const notSent = useUploadPending(activeOrders[index]?.id)

  if (activeOrders.length === 0 || isTrackingPage || isInternalPortal || modalOpen || isBagOpen) return null

  const order = activeOrders[index]
  const label = notSent ? 'Not sent to the shop yet' : statusLabel(order.status)
  const many = activeOrders.length > 1

  if (minimized) {
    return (
      <div className={`${PLACEMENT} right-3 sm:right-6`}>
        <button
          type="button"
          onClick={() => setMinimized(false)}
          className="flex max-w-[calc(100vw-1.5rem)] items-center gap-2.5 rounded-full border border-white/15 bg-[#0E291E]/95 px-4 py-2.5 text-white shadow-2xl backdrop-blur-xl transition hover:scale-105"
          aria-label={`Show order ${order.shortId} status`}
        >
          <span className="relative flex h-2 w-2 shrink-0">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#F5C044] opacity-75" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-[#F5C044]" />
          </span>
          <span className="truncate font-editorial text-[12px] font-bold text-[#F5C044]">
            {many ? `${activeOrders.length} active orders` : label}
          </span>
        </button>
      </div>
    )
  }

  return (
    <div
      role="status"
      className={`${PLACEMENT} inset-x-3 rounded-2xl border border-white/15 bg-[#0E291E]/95 px-3.5 py-2.5 text-white shadow-[0_18px_40px_-10px_rgba(14,41,30,0.65)] backdrop-blur-xl animate-rise sm:inset-x-auto sm:right-6 sm:w-[370px]`}
    >
      <div className="flex items-center gap-2.5 text-xs">
        <span className="relative ml-0.5 flex h-2 w-2 shrink-0">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#F5C044] opacity-75" />
          <span className="relative inline-flex h-2 w-2 rounded-full bg-[#F5C044]" />
        </span>

        <span className="min-w-0 flex-1 font-editorial leading-tight">
          <span className={`block truncate text-[12px] font-bold ${notSent ? 'text-[#F5C044]' : 'text-white'}`}>{label}</span>
          <span className="block truncate font-mono text-[10px] text-white/65">Order #{order.shortId}</span>
        </span>

        {many && (
          <button
            type="button"
            onClick={() => setSelectedIndex((index + 1) % activeOrders.length)}
            className="shrink-0 rounded-full border border-white/20 px-2.5 py-1.5 font-mono text-[10px] text-white/80 hover:bg-white/10"
            aria-label={`Showing order ${index + 1} of ${activeOrders.length}, show next`}
          >
            {index + 1}/{activeOrders.length}
          </button>
        )}

        <Link
          to={`/track/${order.id}`}
          className="group flex shrink-0 items-center gap-1 rounded-full bg-[#F5C044] px-3.5 py-2 font-editorial text-[11px] font-extrabold text-[#0E291E] transition hover:bg-[#f7cc63]"
        >
          <span>{notSent ? 'Open' : 'Track'}</span>
          <span className="transition-transform group-hover:translate-x-0.5" aria-hidden="true">→</span>
        </Link>

        <button
          type="button"
          onClick={() => setMinimized(true)}
          className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-white/65 transition hover:bg-white/10 hover:text-white"
          aria-label="Minimise order status"
          title="Minimise"
        >
          <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="M4 8h8" />
          </svg>
        </button>
      </div>
    </div>
  )
}
