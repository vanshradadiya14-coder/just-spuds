import { useState } from 'react'
import { Link } from 'react-router-dom'
import { SITE, MAPS_SEARCH_URL } from '../data/site'
import { getBusinessDetails } from '../services/menuStore'
import { getOpeningHours } from '../hooks/useOpeningHours'
import { resetCookieChoice } from './CookieConsent'
import AllergenMatrixModal from './AllergenMatrixModal'
import LoyaltyModal from './LoyaltyModal'

// Staff/admin portals are deliberately not linked from the public storefront —
// they're reached directly at /staff and /admin, gated by the PIN screen there.
const NAV = [
  { to: '/', label: 'Home' },
  { to: '/menu', label: 'Full Menu' },
  { to: '/build', label: 'Craft Your Spud' },
  { to: '/track', label: 'Track Order' },
  { to: '/story', label: 'Our Story' },
  { to: '/find-us', label: 'Visit Market Square' },
]

export default function Footer() {
  const [isAllergenOpen, setIsAllergenOpen] = useState(false)
  const [isLoyaltyOpen, setIsLoyaltyOpen] = useState(false)
  const business = getBusinessDetails()
  const socials = [
    { key: 'facebook', label: 'Facebook', href: business.social.facebook },
    { key: 'instagram', label: 'Instagram', href: business.social.instagram },
    { key: 'google', label: 'Google Reviews', href: business.social.googleReviews },
  ].filter((s): s is { key: string; label: string; href: string } => Boolean(s.href))

  return (
    <footer className="on-dark relative overflow-hidden border-t border-white/[0.08] bg-[#12100E] pt-20 pb-14 text-white">
      <div className="mx-auto max-w-[1400px] px-5 sm:px-8">
        {/* Top Editorial Brand Statement */}
        <div className="flex flex-col gap-6 border-b border-white/10 pb-14 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p className="font-body text-[10px] font-semibold uppercase tracking-[0.28em] text-amber-400/90">
              Market Square · Aylesbury · Est. British Craft
            </p>
            <h2 className="mt-3 display display-tight text-[44px] sm:text-[68px] text-white">
              Just <span className="italic text-amber-400">Spuds</span>
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Link
              to="/menu"
              className="rounded-full bg-amber-400 px-7 py-3.5 font-body text-[11px] font-bold uppercase tracking-[0.18em] text-[#12100E] transition hover:bg-amber-300 active:scale-95"
            >
              Order Online →
            </Link>
            <Link
              to="/find-us"
              className="rounded-full border border-white/20 px-6 py-3.5 font-body text-[11px] font-semibold uppercase tracking-[0.18em] text-white/85 transition hover:border-white/45 hover:bg-white/5"
            >
              Visit the Counter
            </Link>
          </div>
        </div>

        {/* Architectural 4-column Grid */}
        <div className="grid gap-12 border-b border-white/10 py-14 sm:grid-cols-2 lg:grid-cols-4">
          {/* Brand Summary */}
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <img
                src="/assets/brand/logo.png"
                alt="Just Spuds"
                className="h-10 w-10 rounded-full object-cover ring-1 ring-amber-400/35"
              />
              <div>
                <p className="font-display text-base text-white">{SITE.name}</p>
                <p className="font-body text-[10px] uppercase tracking-[0.2em] text-white/60">
                  {SITE.tagline}
                </p>
              </div>
            </div>
            <p className="max-w-xs font-body text-[13px] leading-relaxed text-white/55">
              British King Edward &amp; Maris Piper potatoes baked crisp hourly in small batches, split hot, and loaded to order.
            </p>
          </div>

          {/* Navigation */}
          <nav aria-label="Footer">
            <p className="font-body text-[10px] font-semibold uppercase tracking-[0.24em] text-white/60">
              Explore
            </p>
            <ul className="mt-4 space-y-2.5">
              {NAV.map((l) => (
                <li key={l.to}>
                  <Link
                    to={l.to}
                    className="ul-draw font-body text-[13px] text-white/70 transition-colors hover:text-white"
                  >
                    {l.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          {/* Address & Hours */}
          <div>
            <p className="font-body text-[10px] font-semibold uppercase tracking-[0.24em] text-white/60">
              Market Square Kitchen
            </p>
            <address className="mt-4 not-italic font-body text-[13px] leading-relaxed text-white/70">
              {business.addressLines.map((l) => (
                <span key={l} className="block">{l}</span>
              ))}
              <a href={business.phoneHref} className="mt-2 block font-medium text-white hover:text-amber-300 transition-colors">
                {business.phone}
              </a>
              <span className="mt-2 block text-[12px] text-white/60">{getOpeningHours().week}</span>
            </address>
            <a
              href={MAPS_SEARCH_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="ul-draw mt-4 inline-block font-body text-[11px] font-semibold uppercase tracking-[0.18em] text-amber-300"
            >
              Get Directions →
            </a>
          </div>

          {/* Care, Rewards & Social */}
          <div>
            <p className="font-body text-[10px] font-semibold uppercase tracking-[0.24em] text-white/60">
              Kitchen &amp; Club
            </p>
            <ul className="mt-4 space-y-2.5">
              <li>
                <button
                  type="button"
                  onClick={() => setIsLoyaltyOpen(true)}
                  className="ul-draw font-body text-[13px] text-white/70 transition-colors hover:text-amber-300 text-left"
                >
                  The Spud Club Rewards
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => setIsAllergenOpen(true)}
                  className="ul-draw font-body text-[13px] text-white/70 transition-colors hover:text-amber-300 text-left"
                >
                  14 UK Allergens Matrix
                </button>
              </li>
              {socials.map((s) => (
                <li key={s.key}>
                  <a
                    href={s.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="ul-draw font-body text-[13px] text-white/70 transition-colors hover:text-white"
                  >
                    {s.label}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </div>

        {/* Bottom Copyright Strip */}
        <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="font-body text-[11px] tracking-[0.14em] uppercase text-white/60">
            {SITE.tagline}
          </p>
          <p className="font-body text-[11px] text-white/60">
            © {new Date().getFullYear()} {SITE.name} {SITE.town}
            <button
              type="button"
              onClick={resetCookieChoice}
              className="ml-4 underline-offset-4 transition hover:text-white/75 hover:underline"
            >
              Cookie settings
            </button>
          </p>
        </div>
      </div>

      <AllergenMatrixModal isOpen={isAllergenOpen} onClose={() => setIsAllergenOpen(false)} />
      <LoyaltyModal isOpen={isLoyaltyOpen} onClose={() => setIsLoyaltyOpen(false)} />
    </footer>
  )
}
