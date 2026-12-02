import { useEffect, useState } from 'react'
import { Link, NavLink, useLocation } from 'react-router-dom'
import { useCart } from '../hooks/useCart'
import { useCssVarHeight } from '../hooks/useCssVarHeight'
import { useIsScrolled } from '../hooks/useScrollProgress'
import { cx, gbp } from '../utils/format'
import { getCurrentUser, subscribeAuth, hasRole, homePortalForRole, INTERNAL_ROLES, type AuthUser } from '../services/authStore'
import CustomerAuthModal from './CustomerAuthModal'
import ActiveOrderBanner from './ActiveOrderBanner'
import PromoBar from './PromoBar'
import StoreStatusBanner from './StoreStatusBanner'
import CommandPalette from './CommandPalette'
import AllergenMatrixModal from './AllergenMatrixModal'
import LoyaltyModal from './LoyaltyModal'

const LINKS = [
  { to: '/', label: 'Home' },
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

export default function Navbar() {
  const isScrolled = useIsScrolled(32)
  const { pathname } = useLocation()
  const isHome = pathname === '/'
  const solid = isScrolled || !isHome
  const { count, subtotal, open, fulfilment, setFulfilment } = useCart()
  const [menuOpen, setMenuOpen] = useState(false)
  const [isSearchOpen, setIsSearchOpen] = useState(false)
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false)
  const [isAllergenModalOpen, setIsAllergenModalOpen] = useState(false)
  const [isLoyaltyModalOpen, setIsLoyaltyModalOpen] = useState(false)
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(getCurrentUser())
  const portal = portalLinkFor(currentUser?.role)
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
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-full focus:bg-[#13100E] focus:px-5 focus:py-2.5 focus:text-xs focus:font-semibold focus:text-white"
      >
        Skip to content
      </a>

      <header
        ref={headerRef}
        className={cx(
          'on-dark fixed inset-x-0 top-0 z-50 transition-all duration-500 ease-cine',
          solid
            ? 'bg-[#13100E]/95 border-b border-white/[0.08] shadow-[0_8px_30px_-12px_rgba(0,0,0,0.45)] backdrop-blur-xl'
            : 'bg-gradient-to-b from-[#13100E]/85 via-[#13100E]/45 to-transparent backdrop-blur-[2px]',
        )}
      >
        <PromoBar />
        <StoreStatusBanner />
        <nav
          className={cx(
            'mx-auto flex max-w-[1400px] items-center justify-between px-4 transition-all duration-300 sm:px-8',
            solid ? 'h-[60px]' : 'h-[68px]',
          )}
          aria-label="Primary"
        >
          {/* Brand Crest */}
          <Link to="/" className="group flex items-center gap-3">
            <img
              src="/assets/brand/logo.png"
              alt="Just Spuds"
              className={cx(
                'rounded-full object-cover ring-1 ring-amber-400/35 transition-all duration-300 group-hover:ring-amber-300',
                solid ? 'h-8 w-8' : 'h-9 w-9',
              )}
            />
            <div className="flex flex-col leading-none">
              <span className={cx('display whitespace-nowrap text-white tracking-[-0.02em] transition-all duration-300', solid ? 'text-[20px]' : 'text-[22px]', 'tiny:text-[18px]')}>
                Just <span className="italic text-amber-400">Spuds</span>
              </span>
              <span className="hidden sm:block mt-0.5 font-body text-[9px] font-medium uppercase tracking-[0.28em] text-white/60">
                Aylesbury
              </span>
            </div>
          </Link>

          {/* Serene Center Navigation */}
          <ul className="hidden items-center gap-9 lg:flex">
            {LINKS.map((l) => (
              <li key={l.to}>
                <NavLink
                  to={l.to}
                  end={l.to === '/'}
                  className={({ isActive }) =>
                    cx(
                      'ul-draw font-body text-[11px] font-semibold uppercase tracking-[0.2em] transition-colors',
                      isActive ? 'text-amber-300' : 'text-white/70 hover:text-white',
                    )
                  }
                >
                  {l.label}
                </NavLink>
              </li>
            ))}
          </ul>

          {/* Right Utility Cluster — Clean, Quiet, Deliberate */}
          <div className="flex items-center gap-1.5 sm:gap-2.5">
            {/* Minimal Segmented Fulfilment Switch */}
            <div className="hidden md:inline-flex items-center rounded-full border border-white/15 bg-white/[0.05] p-0.5">
              <button
                type="button"
                onClick={() => setFulfilment('pickup')}
                className={cx(
                  'rounded-full px-3 py-1 font-body text-[10px] font-semibold uppercase tracking-[0.12em] transition-all',
                  fulfilment === 'pickup'
                    ? 'bg-white text-[#13100E] shadow-xs'
                    : 'text-white/65 hover:text-white',
                )}
                title="Store Pick Up (Market Square)"
              >
                Pick Up
              </button>
              <button
                type="button"
                onClick={() => setFulfilment('delivery')}
                className={cx(
                  'rounded-full px-3 py-1 font-body text-[10px] font-semibold uppercase tracking-[0.12em] transition-all',
                  fulfilment === 'delivery'
                    ? 'bg-white text-[#13100E] shadow-xs'
                    : 'text-white/65 hover:text-white',
                )}
                title="Home Delivery (Aylesbury)"
              >
                Delivery
              </button>
            </div>

            {/* Search Trigger */}
            <button
              type="button"
              onClick={() => setIsSearchOpen(true)}
              className="grid h-9 w-9 place-items-center rounded-full text-white/75 transition hover:bg-white/10 hover:text-white active:scale-95 tiny:hidden"
              title="Search menu (⌘K)"
              aria-label="Search menu"
            >
              <svg className="h-[17px] w-[17px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="11" cy="11" r="7.5" />
                <path d="m20 20-3.8-3.8" />
              </svg>
            </button>

            {/* Spud Club Rewards Trigger (Desktop) */}
            <button
              type="button"
              onClick={() => setIsLoyaltyModalOpen(true)}
              className="hidden xl:inline-flex items-center gap-1.5 rounded-full border border-white/15 px-3 py-1.5 font-body text-[10px] font-semibold uppercase tracking-[0.14em] text-amber-300/90 transition hover:border-amber-400/50 hover:bg-amber-400/10"
              title="The Spud Club VIP Rewards"
            >
              <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
              </svg>
              <span>Club</span>
            </button>

            {/* Account Button */}
            <button
              type="button"
              onClick={() => setIsAuthModalOpen(true)}
              className="flex h-9 items-center gap-2 rounded-full px-2.5 text-white/80 transition hover:bg-white/10 hover:text-white active:scale-95 tiny:hidden"
              title="Account & Orders"
              aria-label="Customer Account"
            >
              {currentUser?.photoURL ? (
                <img
                  src={currentUser.photoURL}
                  alt={currentUser.name}
                  className="h-6 w-6 rounded-full object-cover ring-1 ring-amber-400/70"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <svg className="h-[17px] w-[17px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
                  <circle cx="12" cy="7" r="4" />
                </svg>
              )}
              {currentUser && (
                <span className="hidden sm:inline font-body text-[11px] font-medium text-white/85 max-w-[76px] truncate">
                  {currentUser.name.split(' ')[0]}
                </span>
              )}
            </button>

            {/* Staff Fast Return Link (Only visible to signed-in staff) */}
            {hasRole(currentUser, INTERNAL_ROLES) && portal && (
              <Link
                to={portal.path}
                className="hidden md:inline-flex items-center gap-1.5 rounded-full border border-amber-400/30 bg-amber-400/10 px-3 py-1.5 font-body text-[10px] font-semibold uppercase tracking-[0.14em] text-amber-300 transition hover:bg-amber-400 hover:text-[#13100E]"
                title="Return to Internal Portal"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                <span>{portal.label}</span>
              </Link>
            )}

            {/* Bag Capsule */}
            <button
              type="button"
              onClick={open}
              className={cx(
                'relative flex items-center gap-2 rounded-full px-3.5 py-2 font-body text-[11px] font-semibold uppercase tracking-[0.14em] transition-all duration-300 active:scale-95',
                count > 0
                  ? 'bg-amber-400 text-[#13100E] shadow-[0_6px_20px_-4px_rgba(245,194,73,0.45)] hover:bg-amber-300'
                  : 'border border-white/20 bg-white/[0.06] text-white hover:border-white/40 hover:bg-white/15',
              )}
              aria-label={count > 0 ? `Bag (${count} items, ${gbp(subtotal)})` : 'Bag'}
            >
              <BagIcon className="h-4 w-4" />
              {count > 0 ? (
                <span className="flex items-center gap-1.5 tabular-nums font-bold">
                  <span className="grid h-[18px] min-w-[18px] px-1 place-items-center rounded-full bg-[#13100E] text-[10px] font-bold text-amber-300">
                    {count}
                  </span>
                  <span className="hidden sm:inline">{gbp(subtotal)}</span>
                </span>
              ) : (
                <span className="hidden sm:inline">Bag</span>
              )}
            </button>

            {/* Mobile Drawer Trigger */}
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              className="grid h-9 w-9 place-items-center rounded-full text-white/90 transition hover:bg-white/10 lg:hidden active:scale-95"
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
      </header>

      {/* Floating Active Order Notification Widget */}
      <ActiveOrderBanner />

      {/* Editorial Mobile Navigation Overlay */}
      <div
        className={cx(
          'on-dark fixed inset-0 z-40 overflow-y-auto bg-[#12100E]/[0.98] px-6 pb-12 pt-[calc(var(--header-h)+28px)] backdrop-blur-2xl transition-all duration-500 ease-cine lg:hidden',
          menuOpen ? 'pointer-events-auto opacity-100' : 'invisible pointer-events-none opacity-0',
        )}
        aria-hidden={!menuOpen}
      >
        <div className="mx-auto flex min-h-full max-w-md flex-col justify-between">
          <ul className="space-y-2 border-y border-white/10 py-6">
            {LINKS.map((l, i) => (
              <li
                key={l.to}
                style={{ transitionDelay: menuOpen ? `${80 + i * 50}ms` : '0ms' }}
                className={cx('transition-all duration-500 ease-cine', menuOpen ? 'translate-y-0 opacity-100' : 'translate-y-4 opacity-0')}
              >
                <Link
                  to={l.to}
                  className="flex items-baseline justify-between py-2.5 text-white transition hover:text-amber-300"
                >
                  <span className="display text-[34px]">{l.label}</span>
                  <span className="font-mono text-xs text-white/30">0{i + 1}</span>
                </Link>
              </li>
            ))}
          </ul>

          <div className="mt-8 space-y-3">
            {/* Fulfilment switcher in mobile drawer */}
            <div className="grid grid-cols-2 gap-2 rounded-full border border-white/15 bg-white/[0.04] p-1">
              <button
                type="button"
                onClick={() => setFulfilment('pickup')}
                className={cx(
                  'rounded-full py-2.5 font-body text-[11px] font-semibold uppercase tracking-[0.14em] transition',
                  fulfilment === 'pickup' ? 'bg-amber-400 text-[#13100E]' : 'text-white/70',
                )}
              >
                Store Pick Up
              </button>
              <button
                type="button"
                onClick={() => setFulfilment('delivery')}
                className={cx(
                  'rounded-full py-2.5 font-body text-[11px] font-semibold uppercase tracking-[0.14em] transition',
                  fulfilment === 'delivery' ? 'bg-amber-400 text-[#13100E]' : 'text-white/70',
                )}
              >
                Home Delivery
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false)
                  setIsLoyaltyModalOpen(true)
                }}
                className="rounded-full border border-white/15 bg-white/[0.05] px-4 py-3 font-body text-[11px] font-semibold uppercase tracking-[0.14em] text-amber-300 transition active:scale-95"
              >
                Spud Club
              </button>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false)
                  setIsAllergenModalOpen(true)
                }}
                className="rounded-full border border-white/15 bg-white/[0.05] px-4 py-3 font-body text-[11px] font-semibold uppercase tracking-[0.14em] text-white/80 transition active:scale-95"
              >
                Allergens
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false)
                  setIsAuthModalOpen(true)
                }}
                className="rounded-full bg-white px-4 py-3 font-body text-[11px] font-bold uppercase tracking-[0.14em] text-[#13100E] transition active:scale-95"
              >
                {currentUser ? currentUser.name.split(' ')[0] : 'Sign In'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false)
                  setIsSearchOpen(true)
                }}
                className="rounded-full border border-white/15 px-4 py-3 font-body text-[11px] font-semibold uppercase tracking-[0.14em] text-white transition active:scale-95"
              >
                Search Menu
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Customer Modals */}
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
