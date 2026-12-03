import { useState } from 'react'
import { Link } from 'react-router-dom'
import Reveal from './Reveal'
import { SITE, MAPS_SEARCH_URL, APPLE_MAPS_URL } from '../data/site'
import { useCart } from '../hooks/useCart'
import { useOpeningHours } from '../hooks/useOpeningHours'
import { getBusinessDetails } from '../services/menuStore'

export default function FindUs({ embedded = false }: { embedded?: boolean } = {}) {
  const { open, count, storeStatus } = useCart()
  const hours = useOpeningHours()
  const business = getBusinessDetails()
  const [copied, setCopied] = useState(false)

  const copyAddress = () => {
    const fullAddr = `${SITE.name}, ${SITE.address.line1}, ${SITE.address.line2}, ${SITE.address.town} ${SITE.address.postcode}`
    navigator.clipboard.writeText(fullAddr)
    setCopied(true)
    setTimeout(() => setCopied(false), 2500)
  }

  return (
    <section
      id="find"
      className={`relative overflow-hidden bg-[#F5F4F1] ${embedded ? 'pb-20 pt-12' : 'pb-24 pt-10 sm:pb-32'}`}
    >
      <div className="mx-auto max-w-[1400px] px-5 sm:px-8">
        {/* Live Oven Status Strip */}
        <div className="mb-10 rounded-[28px] bg-[#1E1E1C] p-6 sm:p-8 text-white">
          <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-5">
            <div className="space-y-1.5">
              <div className={`inline-flex items-center gap-2 font-body text-[10px] font-semibold uppercase tracking-[0.22em] ${storeStatus.isOpen ? 'text-emerald-300' : 'text-[#E3B25A]'}`}>
                <span className={`h-1.5 w-1.5 rounded-full ${storeStatus.isOpen ? 'bg-emerald-400 animate-pulse' : 'bg-[#E3B25A]'}`} />
                <span>{storeStatus.isOpen ? SITE.kitchen.statusText : `Kitchen Opens at ${storeStatus.opensTodayAt}`}</span>
              </div>
              <p className="display text-2xl sm:text-3xl text-white">
                {storeStatus.isOpen ? SITE.kitchen.currentBatch : 'Pre-Order For Our Next Fresh Batch'}
              </p>
              <p className="font-body text-[13px] text-white/70">
                {storeStatus.isOpen ? SITE.kitchen.freshnessGuarantee : storeStatus.message}
              </p>
            </div>

            <Link
              to="/menu"
              className="shrink-0 rounded-full bg-[#E3B25A] px-7 py-3.5 font-body text-[11px] font-bold uppercase tracking-[0.18em] text-[#1E1E1C] transition hover:bg-[#E3B25A] active:scale-95"
            >
              {storeStatus.isOpen ? 'Order From This Batch →' : 'Pre-Order Online →'}
            </Link>
          </div>
        </div>

        <div className={`grid gap-6 lg:grid-cols-12 ${embedded ? '' : 'border-t border-[#1E1E1C]/10 pt-14'}`}>
          {/* Card 1: Location & Directions */}
          <Reveal delay={0.5} className="lg:col-span-4">
            <div className="editorial-card flex h-full flex-col justify-between rounded-[26px] p-7">
              <div>
                <div className="inline-flex items-center gap-2 rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 font-body text-[10px] font-semibold uppercase tracking-[0.14em] text-emerald-800">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                  <span>{hours.week}</span>
                </div>

                <address className="mt-5 not-italic font-display text-[22px] leading-snug text-[#1E1E1C]">
                  {SITE.name}<br />
                  {SITE.address.line1}<br />
                  {SITE.address.line2}<br />
                  {SITE.address.town} {SITE.address.postcode}
                </address>

                <p className="mt-3 font-body text-[13px] leading-relaxed text-[#57554F]">
                  Right by Brook House on the cobblestone square, opposite the historic Aylesbury clock tower.
                </p>

                <a
                  href={business.phoneHref}
                  className="mt-4 inline-block font-body text-[13px] font-semibold text-[#1E1E1C] underline underline-offset-4 hover:text-[#9A5B1E]"
                >
                  {business.phone}
                </a>
              </div>

              <div className="mt-7 space-y-2.5">
                <div className="grid grid-cols-2 gap-2">
                  <a
                    href={MAPS_SEARCH_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rounded-full bg-[#1E1E1C] px-4 py-3 text-center font-body text-[10px] font-bold uppercase tracking-[0.16em] text-white transition hover:bg-[#33322E]"
                  >
                    Google Maps
                  </a>
                  <a
                    href={APPLE_MAPS_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rounded-full border border-[#1E1E1C]/15 bg-white px-4 py-3 text-center font-body text-[10px] font-bold uppercase tracking-[0.16em] text-[#1E1E1C] transition hover:bg-[#F5F4F1]"
                  >
                    Apple Maps
                  </a>
                </div>

                <button
                  type="button"
                  onClick={copyAddress}
                  className="w-full rounded-full border border-[#1E1E1C]/10 bg-[#F5F4F1] py-2.5 font-body text-[10px] font-semibold uppercase tracking-[0.16em] text-[#57554F] hover:text-[#1E1E1C] transition"
                >
                  {copied ? '✓ Address Copied' : 'Copy Address for Sat-Nav'}
                </button>
              </div>
            </div>
          </Reveal>

          {/* Card 2: Walking & Parking */}
          <Reveal delay={1} className="lg:col-span-4">
            <div className="editorial-card flex h-full flex-col justify-between rounded-[26px] p-7">
              <div>
                <p className="font-body text-[10px] font-semibold uppercase tracking-[0.22em] text-[#6B6862]">
                  Getting Here
                </p>
                <h2 className="mt-2 display text-[26px] text-[#1E1E1C]">Walking &amp; Parking</h2>

                <ul className="mt-5 divide-y divide-[#1E1E1C]/[0.08] font-body text-[13px]">
                  {SITE.transit.map((t) => (
                    <li key={t.from} className="flex items-center justify-between py-3 gap-2">
                      <span className="text-[#2D3748] font-medium">{t.from}</span>
                      <span className="font-semibold text-[#9A5B1E] text-xs shrink-0">{t.time}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="mt-6 rounded-2xl bg-[#F5F4F1] border border-[#1E1E1C]/[0.07] p-3.5 text-[12px] font-body text-[#57554F]">
                Outdoor seating available right outside on historic Market Square.
              </div>
            </div>
          </Reveal>

          {/* Card 3: Click & Collect + Delivery */}
          <Reveal delay={1.5} className="lg:col-span-4">
            <div className="editorial-card flex h-full flex-col justify-between rounded-[26px] p-7">
              <div>
                <span className="font-body text-[10px] font-semibold uppercase tracking-[0.22em] text-[#9A5B1E]">
                  Zero Waiting Time
                </span>
                <h2 className="mt-2 display text-[26px] text-[#1E1E1C]">Click &amp; Collect</h2>
                <p className="mt-3 font-body text-[13px] leading-relaxed text-[#57554F]">
                  Customise your jacket potato online, choose your collection slot, and pick it up steaming hot from our Market Square counter.
                </p>
              </div>

              <div className="mt-7 space-y-4">
                {count > 0 ? (
                  <button
                    type="button"
                    onClick={open}
                    className="w-full rounded-full bg-[#E3B25A] py-3.5 font-body text-[11px] font-bold uppercase tracking-[0.16em] text-[#1E1E1C] transition hover:bg-[#E3B25A]"
                  >
                    Review Bag ({count}) →
                  </button>
                ) : (
                  <Link
                    to="/menu"
                    className="block w-full rounded-full bg-[#1E1E1C] py-3.5 text-center font-body text-[11px] font-bold uppercase tracking-[0.16em] text-white transition hover:bg-[#33322E]"
                  >
                    Start Fresh Order →
                  </Link>
                )}

                <div className="border-t border-[#1E1E1C]/[0.08] pt-4">
                  <p className="font-body text-[10px] font-semibold uppercase tracking-[0.18em] text-[#6B6862] mb-2 text-center">
                    Also on delivery apps
                  </p>
                  <div className="grid grid-cols-3 gap-1.5">
                    {SITE.deliveryPartners.map((partner) => (
                      <a
                        key={partner.name}
                        href={partner.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="rounded-full border border-[#1E1E1C]/15 bg-[#F5F4F1] py-2 text-center font-body text-[10px] font-semibold text-[#1E1E1C] transition hover:bg-[#1E1E1C] hover:text-white"
                      >
                        {partner.name}
                      </a>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </Reveal>
        </div>
      </div>
    </section>
  )
}
