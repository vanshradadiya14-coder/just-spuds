import { Link, useLocation } from 'react-router-dom'
import { motion, AnimatePresence } from 'framer-motion'
import { useCart } from '../hooks/useCart'
import { useCssVarHeight } from '../hooks/useCssVarHeight'
import { useModalOpen } from '../hooks/useModalOpen'
import { gbp, cx } from '../utils/format'

export default function MobileAppDock() {
  const { pathname } = useLocation()
  const {
    count,
    finalTotal,
    open,
    isOpen,
    isOnlineOrderingEnabled,
  } = useCart()
  const isModalActive = useModalOpen()
  const dockRef = useCssVarHeight<HTMLDivElement>('--dock-h')

  if (isOpen || isModalActive) return null

  const isHome = pathname === '/'
  const isMenu = pathname.startsWith('/menu')
  const isBuild = pathname === '/build'
  const isFindUs = pathname === '/find-us'

  return (
    <div ref={dockRef} className="fixed inset-x-0 bottom-0 z-40 block lg:hidden pointer-events-none select-none">
      <div className="relative pointer-events-auto">
        {/* Clean Floating Basket Pill */}
        <AnimatePresence>
          {count > 0 && (
            <motion.div
              initial={{ y: 18, opacity: 0, scale: 0.97 }}
              animate={{ y: 0, opacity: 1, scale: 1 }}
              exit={{ y: 18, opacity: 0, scale: 0.97 }}
              transition={{ type: 'spring', damping: 28, stiffness: 360 }}
              className="px-3.5 pb-2.5"
            >
              <button
                type="button"
                onClick={open}
                className="w-full flex items-center justify-between rounded-full bg-[#101B2D] px-4 py-3 text-white shadow-[0_14px_34px_-8px_rgba(20,17,15,0.5)] border border-white/15 active:scale-[0.98] transition-transform"
              >
                <div className="flex items-center gap-2.5">
                  <span className="grid h-6 min-w-6 px-1.5 place-items-center rounded-full bg-[#F4B43A] text-[11px] font-bold text-[#101B2D]">
                    {count}
                  </span>
                  <span className="font-body text-[11px] font-bold uppercase tracking-[0.16em]">
                    View Bag
                  </span>
                  {!isOnlineOrderingEnabled && (
                    <span className="rounded-full bg-white/10 px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-[#F4B43A]">
                      Preview
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <span className="font-display text-base text-[#F4B43A] tabular-nums">
                    {gbp(finalTotal)}
                  </span>
                  <svg viewBox="0 0 16 16" className="h-3.5 w-3.5 text-white/70" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M6 3l5 5-5 5" />
                  </svg>
                </div>
              </button>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Minimalist Bottom Navigation Bar */}
        <nav
          className="border-t border-[#101B2D]/10 bg-[#FBF8F1]/95 px-2 pt-2 pb-[max(0.55rem,env(safe-area-inset-bottom))] shadow-[0_-6px_24px_rgba(20,17,15,0.05)] backdrop-blur-xl short:hidden"
          aria-label="Mobile Navigation"
        >
          <div className="grid grid-cols-5 items-center">
            <Link
              to="/"
              className={cx(
                'flex flex-col items-center justify-center py-1 transition-all active:scale-90',
                isHome ? 'text-[#101B2D]' : 'text-[#8C8177]',
              )}
            >
              <HomeIcon className={cx('h-[19px] w-[19px] mb-1', isHome ? 'stroke-[2]' : 'stroke-[1.5]')} />
              <span className={cx('font-body text-[9px] uppercase tracking-[0.12em]', isHome ? 'font-bold' : 'font-medium')}>Home</span>
              <span className={cx('mt-1 h-1 w-1 rounded-full transition-opacity', isHome ? 'bg-amber-600 opacity-100' : 'opacity-0')} />
            </Link>

            <Link
              to="/menu"
              className={cx(
                'flex flex-col items-center justify-center py-1 transition-all active:scale-90',
                isMenu ? 'text-[#101B2D]' : 'text-[#8C8177]',
              )}
            >
              <MenuIcon className={cx('h-[19px] w-[19px] mb-1', isMenu ? 'stroke-[2]' : 'stroke-[1.5]')} />
              <span className={cx('font-body text-[9px] uppercase tracking-[0.12em]', isMenu ? 'font-bold' : 'font-medium')}>Menu</span>
              <span className={cx('mt-1 h-1 w-1 rounded-full transition-opacity', isMenu ? 'bg-amber-600 opacity-100' : 'opacity-0')} />
            </Link>

            <Link
              to="/build"
              className={cx(
                'flex flex-col items-center justify-center py-1 transition-all active:scale-90',
                isBuild ? 'text-[#101B2D]' : 'text-[#8C8177]',
              )}
            >
              <BuildIcon className={cx('h-[19px] w-[19px] mb-1', isBuild ? 'stroke-[2]' : 'stroke-[1.5]')} />
              <span className={cx('font-body text-[9px] uppercase tracking-[0.12em]', isBuild ? 'font-bold' : 'font-medium')}>Build</span>
              <span className={cx('mt-1 h-1 w-1 rounded-full transition-opacity', isBuild ? 'bg-amber-600 opacity-100' : 'opacity-0')} />
            </Link>

            <Link
              to="/find-us"
              className={cx(
                'flex flex-col items-center justify-center py-1 transition-all active:scale-90',
                isFindUs ? 'text-[#101B2D]' : 'text-[#8C8177]',
              )}
            >
              <ShopIcon className={cx('h-[19px] w-[19px] mb-1', isFindUs ? 'stroke-[2]' : 'stroke-[1.5]')} />
              <span className={cx('font-body text-[9px] uppercase tracking-[0.12em]', isFindUs ? 'font-bold' : 'font-medium')}>Visit</span>
              <span className={cx('mt-1 h-1 w-1 rounded-full transition-opacity', isFindUs ? 'bg-amber-600 opacity-100' : 'opacity-0')} />
            </Link>

            <button
              type="button"
              onClick={open}
              className="relative flex flex-col items-center justify-center py-1 text-[#5B6472] hover:text-[#101B2D] transition-all active:scale-90"
            >
              <div className="relative mb-1">
                <BagDockIcon className="h-[19px] w-[19px] stroke-[1.5]" />
                {count > 0 && (
                  <span className="absolute -top-1.5 -right-2 grid h-4 min-w-4 px-1 place-items-center rounded-full bg-amber-500 font-body text-[9px] font-bold text-[#101B2D]">
                    {count}
                  </span>
                )}
              </div>
              <span className="font-body text-[9px] uppercase tracking-[0.12em] font-medium">Bag</span>
              <span className="mt-1 h-1 w-1 rounded-full opacity-0" />
            </button>
          </div>
        </nav>
      </div>
    </div>
  )
}

function HomeIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 10.5 12 3l9 7.5V20a1.5 1.5 0 0 1-1.5 1.5H4.5A1.5 1.5 0 0 1 3 20V10.5Z" />
      <path d="M9 21V12h6v9" />
    </svg>
  )
}

function MenuIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 6h16M4 12h16M4 18h10" />
    </svg>
  )
}

function BuildIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3v2.5M8.5 4v2M15.5 4v2" />
      <path d="M4 14.5c0-3.8 3.5-6.5 8-6.5s8 2.7 8 6.5c0 3.6-3.5 6.5-8 6.5s-8-2.9-8-6.5Z" />
      <path d="M8.5 14.5c1.4.8 5.6.8 7 0" />
    </svg>
  )
}

function ShopIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" />
      <circle cx="12" cy="10" r="2.7" />
    </svg>
  )
}

function BagDockIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M6 7h12l-1 13a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2L6 7Z" />
      <path d="M9 9V5a3 3 0 0 1 6 0v4" />
    </svg>
  )
}
