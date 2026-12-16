import { useState } from 'react'
import { Link } from 'react-router-dom'
import { SITE, MAPS_SEARCH_URL } from '../data/site'
import { getBusinessDetails } from '../services/menuStore'
import { getOpeningHours } from '../hooks/useOpeningHours'
import { useUnusedVouchers } from '../hooks/useUnusedVouchers'
import { resetCookieChoice } from './CookieConsent'
import AllergenMatrixModal from './AllergenMatrixModal'
import LoyaltyModal from './LoyaltyModal'

const NAV = [
  { to: '/menu', label: 'Menu' },
  { to: '/build', label: 'Build a Spud' },
  { to: '/track', label: 'Track Order' },
  { to: '/story', label: 'Our Story' },
  { to: '/find-us', label: 'Visit Us' },
]

export default function Footer() {
  const [isAllergenOpen, setIsAllergenOpen] = useState(false)
  const [isLoyaltyOpen, setIsLoyaltyOpen] = useState(false)
  const voucherCount = useUnusedVouchers().length
  const business = getBusinessDetails()
  const reviewUrl = business.social.googleReviews || 'https://maps.google.com/?q=Just+Spuds+Aylesbury'
  const socials = [
    { key: 'facebook', label: 'Facebook', href: business.social.facebook },
    { key: 'instagram', label: 'Instagram', href: business.social.instagram },
  ].filter((s): s is { key: string; label: string; href: string } => Boolean(s.href))

  return (
    <footer className="px-2 pb-2 sm:px-3 sm:pb-3 bg-[#FAF8F4]">
      <div className="on-dark overflow-hidden rounded-[28px] sm:rounded-[40px] bg-[#0E291E] px-6 pt-16 pb-10 sm:px-12 sm:pt-20 text-white">
        <div className="mx-auto max-w-[1360px]">
          {/* Oversized Minimalist Brand Wordmark */}
          <div className="flex flex-col gap-6 border-b border-white/15 pb-12 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <p className="font-editorial text-[12px] font-semibold uppercase tracking-[0.22em] text-[#F5C044]">
                Market Square · Aylesbury
              </p>
              <h2 className="mt-2 font-editorial text-[48px] sm:text-[76px] lg:text-[92px] font-extrabold leading-[0.9] tracking-[-0.04em] text-white">
                Just <span className="font-serif-accent italic font-normal text-[#F5C044]">Spuds</span>
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <Link
                to="/menu"
                className="rounded-full bg-[#F5C044] px-7 py-3.5 font-editorial text-[13px] font-bold text-[#0E291E] transition hover:bg-[#f7cc63]"
              >
                Order Fresh →
              </Link>
              <a
                href={reviewUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-full border border-white/25 px-6 py-3.5 font-editorial text-[13px] font-semibold text-white transition hover:bg-white/10"
              >
                ★ Leave a Review
              </a>
            </div>
          </div>

          {/* Clean Single-Row Info Grid */}
          <div className="grid gap-10 py-12 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <p className="font-editorial text-[11px] font-bold uppercase tracking-[0.2em] text-white/60">
                Explore
              </p>
              <ul className="mt-4 space-y-2.5">
                {NAV.map((l) => (
                  <li key={l.to}>
                    <Link to={l.to} className="ul-draw font-editorial text-[14px] text-white/85 hover:text-[#F5C044] transition">
                      {l.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>

            <div>
              <p className="font-editorial text-[11px] font-bold uppercase tracking-[0.2em] text-white/60">
                Kitchen Counter
              </p>
              <address className="mt-4 not-italic font-editorial text-[14px] leading-relaxed text-white/85">
                {business.addressLines.map((l) => (
                  <span key={l} className="block">{l}</span>
                ))}
                <a href={business.phoneHref} className="mt-2 block font-semibold text-white hover:text-[#F5C044]">
                  {business.phone}
                </a>
              </address>
            </div>

            <div>
              <p className="font-editorial text-[11px] font-bold uppercase tracking-[0.2em] text-white/60">
                Opening Hours
              </p>
              <p className="mt-4 font-editorial text-[14px] text-white/85">{getOpeningHours().week}</p>
              <a
                href={MAPS_SEARCH_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="ul-draw mt-3 inline-block font-editorial text-[13px] font-semibold text-[#F5C044]"
              >
                Get Directions →
              </a>
            </div>

            <div>
              <p className="font-editorial text-[11px] font-bold uppercase tracking-[0.2em] text-white/60">
                Club &amp; Care
              </p>
              <ul className="mt-4 space-y-2.5">
                <li>
                  <button
                    type="button"
                    onClick={() => setIsLoyaltyOpen(true)}
                    className="ul-draw font-editorial text-[14px] text-white/85 hover:text-[#F5C044] text-left"
                  >
                    The Spud Club Rewards{voucherCount > 0 && ` (${voucherCount} to use)`}
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => setIsAllergenOpen(true)}
                    className="ul-draw font-editorial text-[14px] text-white/85 hover:text-[#F5C044] text-left"
                  >
                    14 UK Allergens Matrix
                  </button>
                </li>
                {socials.map((s) => (
                  <li key={s.key}>
                    <a href={s.href} target="_blank" rel="noopener noreferrer" className="ul-draw font-editorial text-[14px] text-white/85 hover:text-white">
                      {s.label}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <div className="flex flex-col gap-3 border-t border-white/15 pt-7 sm:flex-row sm:items-center sm:justify-between">
            <p className="font-editorial text-[12px] text-white/65">{SITE.tagline}</p>
            <p className="font-editorial text-[12px] text-white/65">
              © {new Date().getFullYear()} {SITE.name} {SITE.town}
              <button
                type="button"
                onClick={resetCookieChoice}
                className="ml-4 underline-offset-4 hover:text-white hover:underline"
              >
                Cookie settings
              </button>
            </p>
          </div>
        </div>
      </div>

      <AllergenMatrixModal isOpen={isAllergenOpen} onClose={() => setIsAllergenOpen(false)} />
      <LoyaltyModal isOpen={isLoyaltyOpen} onClose={() => setIsLoyaltyOpen(false)} />
    </footer>
  )
}
