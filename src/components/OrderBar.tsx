import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useCart } from '../hooks/useCart'
import { useModalOpen } from '../hooks/useModalOpen'
import { cx, gbp } from '../utils/format'

/**
 * Floating Velvet Botanical Green desktop order capsule. Appears smoothly once items are in the bag.
 */
export default function OrderBar() {
  const { count, finalTotal, open, bump, isOpen, fulfilment } = useCart()
  const { pathname } = useLocation()
  const [pulse, setPulse] = useState(false)

  useEffect(() => {
    if (bump === 0) return
    setPulse(true)
    const t = setTimeout(() => setPulse(false), 520)
    return () => clearTimeout(t)
  }, [bump])

  const isModalActive = useModalOpen()
  const empty = count === 0

  useEffect(() => {
    const root = document.documentElement
    root.style.setProperty('--orderbar-h', empty ? '0px' : '92px')
    return () => {
      root.style.removeProperty('--orderbar-h')
    }
  }, [empty])

  if (isOpen || isModalActive) return null

  return (
    <div className="hidden lg:block pointer-events-none fixed inset-x-0 bottom-0 z-30 px-6 pb-5">
      <div
        className={cx(
          'pointer-events-auto mx-auto flex max-w-2xl items-center gap-4 rounded-full border border-white/15 bg-[#0E291E]/95 px-5 py-2.5 text-white shadow-[0_24px_54px_-16px_rgba(14,41,30,0.65)] backdrop-blur-xl transition-all duration-500 ease-cine',
          empty ? 'translate-y-[150%] opacity-0' : 'translate-y-0 opacity-100',
          pulse && 'scale-[1.02]',
        )}
      >
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid h-7 min-w-7 px-1.5 place-items-center rounded-full bg-[#F5C044] font-editorial text-[12px] font-extrabold text-[#0E291E]">
            {count}
          </span>
          <div className="leading-tight">
            <p className="font-editorial text-[12px] font-bold text-white">
              {fulfilment === 'delivery' ? 'Home Delivery' : 'Store Pick Up'}
            </p>
            <p className="font-editorial text-[11px] text-white/70">
              {count === 1 ? '1 item in your bag' : `${count} items in your bag`}
            </p>
          </div>
        </div>

        <span className="ml-auto shrink-0 font-editorial text-lg font-extrabold text-[#F5C044] tabular-nums">
          {gbp(finalTotal)}
        </span>

        {pathname !== '/menu' && (
          <Link
            to="/menu"
            className="shrink-0 rounded-full border border-white/20 px-4 py-2 font-editorial text-[12px] font-semibold text-white/85 transition hover:border-white/45 hover:text-white"
          >
            Menu
          </Link>
        )}

        <button
          type="button"
          onClick={open}
          className="shrink-0 rounded-full bg-[#F5C044] px-6 py-2.5 font-editorial text-[12px] font-extrabold text-[#0E291E] transition hover:bg-[#f7cc63] active:scale-95"
        >
          View Bag →
        </button>
      </div>
    </div>
  )
}
