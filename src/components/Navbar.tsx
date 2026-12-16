import { useEffect, useState } from 'react'
import { Link, NavLink, useLocation } from 'react-router-dom'
import { useCart } from '../hooks/useCart'
import { useCssVarHeight } from '../hooks/useCssVarHeight'
import { useIsScrolled } from '../hooks/useScrollProgress'
import { useUnusedVouchers } from '../hooks/useUnusedVouchers'
import { LOGO_SMALL } from '../data/webpImages'
import { cx, gbp } from '../utils/format'
import { getCurrentUser, subscribeAuth, hasRole, homePortalForRole, INTERNAL_ROLES, type AuthUser } from '../services/authStore'
import CustomerAuthModal from './CustomerAuthModal'
import ActiveOrderBanner from './ActiveOrderBanner'
import StoreStatusBanner from './StoreStatusBanner'
import PromoBar from './PromoBar'
import CommandPalette from './CommandPalette'
import AllergenMatrixModal from './AllergenMatrixModal'
import LoyaltyModal from './LoyaltyModal'

const LINKS = [
  { to: '/menu', label: 'Menu' },
  { to: '/build', label: 'Build' },
  { to: '/story', label: 'Story' },
  { to: '/find-us', label: 'Visit' },
]

const PORTAL_LINKS: Record<string, { label: string }> = {
  '/admin': { label: 'Admin' },
  '/staff': { label: 'Kitchen' },
  '/pos': { label: 'Till' },
  '/driver': { label: 'Driver' },
}

function portalLinkFor(role?: AuthUser['role']) {
  const path = homePortalForRole(role)
  return path && PORTAL_LINKS[path] ? { path, ...PORTAL_LINKS[path] } : null
}

const DARK_HERO_ROUTES = ['/', '/menu', '/build', '/story', '/find-us']

export default function Navbar() {
  const isScrolled = useIsScrolled(60)
  const { pathname } = useLocation()
  const isHeroTransparent = DARK_HERO_ROUTES.includes(pathname) && !isScrolled
  const { count, subtotal, open, fulfilment, setFulfilment } = useCart()
  const [menuOpen, setMenuOpen] = useState(false)
  const [isSearchOpen, setIsSearchOpen] = useState(false)
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false)
  const [isAllergenModalOpen, setIsAllergenModalOpen] = useState(false)
  const [isLoyaltyModalOpen, setIsLoyaltyModalOpen] = useState(false)
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(getCurrentUser())
  const portal = portalLinkFor(currentUser?.role)
  const voucherCount = useUnusedVouchers().length
  const headerRef = useCssVarHeight<HTMLElement>('--header-h')

  useEffect(() => { setMenuOpen(false) }, [pathname])
  useEffect(() => {
    document.body.style.overflow = menuOpen ? 'hidden' : ''
    return () => { document.body.style.overflow = '' }
  }, [menuOpen])

  useEffect(() => {
    return subscribeAuth((user) => setCurrentUser(user))
  }, [])

  return (
    <>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-full focus:bg-[#0E291E] focus:px-5 focus:py-2.5 focus:text-xs focus:font-semibold focus:text-white"
      >
        Skip to content
      </a>

      <header ref={headerRef} className="fixed inset-x-0 top-0 z-50 pointer-events-none">
        <div className="pointer-events-auto">
          <StoreStatusBanner />
          <PromoBar />
        </div>

        {/* Floating Sculptural Pill Navbar */}
        <div className="mx-auto max-w-[1400px] px-3 pt-3 sm:px-6 sm:pt-4">
          <nav
            aria-label="Primary"
            className={cx(
              'pointer-events-auto flex h-[58px] sm:h-[64px] items-center justify-between rounded-full px-3 sm:px-5 transition-all duration-500 ease-cine backdrop-blur-xl',
              isHeroTransparent
                ? 'bg-black/35 border border-white/20 text-white shadow-[0_12px_36px_-12px_rgba(0,0,0,0.45)]'
                : 'bg-white/95 border border-[#0E291E]/10 text-[#0E291E] shadow-[0_14px_34px_-14px_rgba(14,41,30,0.18)]',
            )}
          >
            {/* Brand */}
            <Link to="/" className="group flex items-center gap-1.5 min-[400px]:gap-2.5 pl-0.5">
              <img
                src={LOGO_SMALL}
                alt="Just Spuds"
                className="h-9 w-9 rounded-full object-cover ring-1 ring-white/25 transition-transform duration-300 group-hover:scale-105"
              />
              <span className="font-editorial text-[15px] min-[400px]:text-[18px] sm:text-[20px] font-extrabold tracking-[-0.03em] whitespace-nowrap">
                Just{' '}
                <span className={cx('font-serif-accent italic font-normal text-[19px] min-[400px]:text-[23px] sm:text-[25px]', isHeroTransparent ? 'text-[#F5C044]' : 'text-[#0E291E]')}>
                  Spuds
                </span>
              </span>
            </Link>

            {/* Center Minimalist Links */}
            <ul className="hidden items-center gap-1 lg:flex">
              {LINKS.map((l) => (
                <li key={l.to}>
                  <NavLink
                    to={l.to}
                    className={({ isActive }) =>
                      cx(
                        'rounded-full px-4 py-2 font-editorial text-[13px] font-semibold transition-all',
                        isHeroTransparent
                          ? isActive
                            ? 'bg-white/20 text-white'
                            : 'text-white/85 hover:bg-white/10 hover:text-white'
                          : isActive
                          ? 'bg-[#0E291E] text-white'
                          : 'text-[#0E291E]/75 hover:bg-[#0E291E]/5 hover:text-[#0E291E]',
                      )
                    }
                  >
                    {l.label}
                  </NavLink>
                </li>
              ))}
            </ul>

            {/* Right Clean Utility Controls */}
            <div className="flex items-center gap-1 sm:gap-2">
              <button
                type="button"
                onClick={() => setIsSearchOpen(true)}
                className={cx(
                  'grid h-9 w-9 place-items-center rounded-full transition active:scale-95 tiny:hidden',
                  isHeroTransparent
                    ? 'text-white/85 hover:bg-white/15 hover:text-white'
                    : 'text-[#0E291E]/75 hover:bg-[#0E291E]/5 hover:text-[#0E291E]',
                )}
                title="Search menu (⌘K)"
                aria-label="Search menu"
              >
                <svg className="h-[17px] w-[17px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <circle cx="11" cy="11" r="7.5" />
                  <path d="m20 20-3.8-3.8" />
                </svg>
              </button>

              <button
                type="button"
                onClick={() => setIsAuthModalOpen(true)}
                className={cx(
                  'grid h-9 w-9 place-items-center rounded-full transition active:scale-95 tiny:hidden',
                  isHeroTransparent
                    ? 'text-white/85 hover:bg-white/15 hover:text-white'
                    : 'text-[#0E291E]/75 hover:bg-[#0E291E]/5 hover:text-[#0E291E]',
                )}
                title="Account & Orders"
                aria-label="Account"
              >
                {currentUser?.photoURL ? (
                  <img
                    src={currentUser.photoURL}
                    alt={currentUser.name}
                    className="h-6 w-6 rounded-full object-cover ring-1 ring-[#F5C044]"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <svg className="h-[17px] w-[17px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
                    <circle cx="12" cy="7" r="4" />
                  </svg>
                )}
              </button>

              {/* Staff Fast Return */}
              {hasRole(currentUser, INTERNAL_ROLES) && portal && (
                <Link
                  to={portal.path}
                  className={cx(
                    'hidden md:inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 font-editorial text-[11px] font-bold transition',
                    isHeroTransparent
                      ? 'bg-[#F5C044]/20 text-[#F5C044] hover:bg-[#F5C044] hover:text-[#0E291E]'
                      : 'bg-emerald-50 text-emerald-900 hover:bg-[#0E291E] hover:text-white',
                  )}
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                  <span>{portal.label}</span>
                </Link>
              )}

              {/* Bag Pill */}
              <button
                type="button"
                onClick={open}
                className={cx(
                  'relative flex items-center gap-2 rounded-full px-4 py-2 font-editorial text-[12px] font-bold transition-all duration-300 active:scale-95',
                  count > 0
                    ? 'bg-[#F5C044] text-[#0E291E] shadow-sm hover:bg-[#f7cc63]'
                    : isHeroTransparent
                    ? 'bg-white text-[#0E291E] hover:bg-[#F5C044]'
                    : 'bg-[#0E291E] text-white hover:bg-[#183D2E]',
                )}
                aria-label={count > 0 ? undefined : 'Bag'}
              >
                <BagIcon className="h-4 w-4" />
                {count > 0 ? (
                  <span className="flex items-center gap-1.5 tabular-nums">
                    <span className="sr-only">Open bag, </span>
                    <span>{count}</span>
                    <span className="sr-only"> items</span>
                    <span className="hidden sm:inline opacity-40" aria-hidden="true">·</span>
                    <span className="hidden sm:inline">{gbp(subtotal)}</span>
                  </span>
                ) : (
                  <span className="hidden sm:inline">Bag</span>
                )}
              </button>

              {/* Mobile Hamburger */}
              <button
                type="button"
                onClick={() => setMenuOpen((v) => !v)}
                className={cx(
                  'grid h-9 w-9 place-items-center rounded-full transition lg:hidden active:scale-95',
                  isHeroTransparent ? 'text-white hover:bg-white/15' : 'text-[#0E291E] hover:bg-[#0E291E]/5',
                )}
                aria-label={menuOpen ? 'Close menu' : 'Open menu'}
                aria-expanded={menuOpen}
              >
                <span className="relative block h-3 w-4">
                  <span className={cx('absolute left-0 h-[1.5px] w-full bg-current transition-all duration-300', menuOpen ? 'top-[5px] rotate-45' : 'top-0')} />
                  <span className={cx('absolute left-0 top-[5px] h-[1.5px] w-full bg-current transition-all duration-300', menuOpen && 'opacity-0')} />
                  <span className={cx('absolute left-0 h-[1.5px] w-full bg-current transition-all duration-300', menuOpen ? 'top-[5px] -rotate-45' : 'top-[10px]')} />
                </span>
              </button>
            </div>
          </nav>
        </div>
      </header>

      <ActiveOrderBanner />

      {/* Mobile Velvet Forest Drawer */}
      <div
        className={cx(
          'on-dark fixed inset-0 z-40 overflow-y-auto bg-[#0E291E]/[0.98] px-6 pb-12 pt-[calc(var(--header-h)+28px)] backdrop-blur-2xl transition-all duration-500 ease-cine lg:hidden',
          menuOpen ? 'pointer-events-auto opacity-100' : 'invisible pointer-events-none opacity-0',
        )}
        aria-hidden={!menuOpen}
      >
        <div className="mx-auto flex min-h-full max-w-md flex-col justify-between">
          <ul className="space-y-1 border-y border-white/15 py-6">
            {[{ to: '/', label: 'Home' }, ...LINKS].map((l, i) => (
              <li key={l.to}>
                <Link
                  to={l.to}
                  className="flex items-baseline justify-between py-3 text-white transition hover:text-[#F5C044]"
                >
                  <span className="font-editorial text-[32px] font-bold">{l.label}</span>
                  <span className="font-mono text-xs text-white/60">0{i + 1}</span>
                </Link>
              </li>
            ))}
          </ul>

          <div className="mt-8 space-y-3">
            <div className="grid grid-cols-2 gap-2 rounded-full border border-white/15 bg-white/5 p-1">
              <button
                type="button"
                onClick={() => setFulfilment('pickup')}
                className={cx(
                  'rounded-full py-2.5 font-editorial text-xs font-bold transition',
                  fulfilment === 'pickup' ? 'bg-[#F5C044] text-[#0E291E]' : 'text-white/80',
                )}
              >
                Pick Up
              </button>
              <button
                type="button"
                onClick={() => setFulfilment('delivery')}
                className={cx(
                  'rounded-full py-2.5 font-editorial text-xs font-bold transition',
                  fulfilment === 'delivery' ? 'bg-[#F5C044] text-[#0E291E]' : 'text-white/80',
                )}
              >
                Delivery
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => { setMenuOpen(false); setIsLoyaltyModalOpen(true) }}
                className="rounded-full border border-white/15 bg-white/5 px-4 py-3 font-editorial text-xs font-semibold text-[#F5C044]"
              >
                Spud Club{voucherCount > 0 && ` · ${voucherCount} ${voucherCount === 1 ? 'voucher' : 'vouchers'}`}
              </button>
              <button
                type="button"
                onClick={() => { setMenuOpen(false); setIsAllergenModalOpen(true) }}
                className="rounded-full border border-white/15 bg-white/5 px-4 py-3 font-editorial text-xs font-semibold text-white/85"
              >
                Allergens
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => { setMenuOpen(false); setIsAuthModalOpen(true) }}
                className="rounded-full bg-white px-4 py-3 font-editorial text-xs font-bold text-[#0E291E]"
              >
                {currentUser ? currentUser.name.split(' ')[0] : 'Sign In'}
              </button>
              <button
                type="button"
                onClick={() => { setMenuOpen(false); setIsSearchOpen(true) }}
                className="rounded-full border border-white/20 px-4 py-3 font-editorial text-xs font-semibold text-white"
              >
                Search Menu
              </button>
            </div>
          </div>
        </div>
      </div>

      <CustomerAuthModal isOpen={isAuthModalOpen} onClose={() => setIsAuthModalOpen(false)} />
      <CommandPalette isOpen={isSearchOpen} onOpen={() => setIsSearchOpen(true)} onClose={() => setIsSearchOpen(false)} />
      <AllergenMatrixModal isOpen={isAllergenModalOpen} onClose={() => setIsAllergenModalOpen(false)} />
      <LoyaltyModal isOpen={isLoyaltyModalOpen} onClose={() => setIsLoyaltyModalOpen(false)} />
    </>
  )
}

export function BagIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" className={className} fill="none" aria-hidden="true">
      <path d="M4 6h12l-1 11.5a1.5 1.5 0 0 1-1.5 1.4h-7A1.5 1.5 0 0 1 5 17.5L4 6Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M7.2 8V5.4a2.8 2.8 0 0 1 5.6 0V8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  )
}
