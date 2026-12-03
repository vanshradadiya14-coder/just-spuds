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
      className={`relative overflow-hidden bg-[#FAF8F4] ${embedded ? 'pb-20 pt-8' : 'pb-24 pt-10 sm:pb-32'}`}
    >
      <div className="mx-auto max-w-[1400px] px-5 sm:px-8">
        {/* Live Oven Status Strip */}
        <div className="mb-10 rounded-[32px] bg-[#0E291E] p-6 sm:p-9 text-white shadow-xl">
          <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-5">
            <div className="space-y-1.5">
              <div className={`inline-flex items-center gap-2 font-editorial text-[11px] font-bold uppercase tracking-[0.18em] ${storeStatus.isOpen ? 'text-emerald-300' : 'text-[#F5C044]'}`}>
                <span className={`h-2 w-2 rounded-full ${storeStatus.isOpen ? 'bg-emerald-400 animate-pulse' : 'bg-[#F5C044]'}`} />
                <span>{storeStatus.isOpen ? SITE.kitchen.statusText : `Kitchen Opens at ${storeStatus.opensTodayAt}`}</span>
              </div>
              <p className="font-editorial text-2xl sm:text-3xl font-extrabold text-white">
                {storeStatus.isOpen ? SITE.kitchen.currentBatch : 'Pre-Order For Our Next Fresh Batch'}
              </p>
              <p className="font-editorial text-[14px] text-white/75">
                {storeStatus.isOpen ? SITE.kitchen.freshnessGuarantee : storeStatus.message}
              </p>
            </div>

            <Link
              to="/menu"
              className="shrink-0 rounded-full bg-[#F5C044] px-7 py-3.5 font-editorial text-[13px] font-extrabold text-[#0E291E] transition hover:bg-[#f7cc63] active:scale-95 shadow-lg"
            >
              {storeStatus.isOpen ? 'Order From This Batch →' : 'Pre-Order Online →'}
            </Link>
          </div>
        </div>

        <div className={`grid gap-6 lg:grid-cols-12 ${embedded ? '' : 'border-t border-[#0E291E]/10 pt-14'}`}>
          {/* Card 1: Location & Directions */}
          <Reveal delay={0.5} className="lg:col-span-4">
            <div className="editorial-card flex h-full flex-col justify-between rounded-[28px] p-7">
              <div>
                <div className="inline-flex items-center gap-2 rounded-full bg-[#EAF3EE] px-3.5 py-1.5 font-editorial text-[11px] font-bold text-[#1D5C3E]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#1D5C3E]" />
                  <span>{hours.week}</span>
                </div>

                <address className="mt-5 not-italic font-editorial text-[22px] font-extrabold leading-snug text-[#0E291E]">
                  {SITE.name}<br />
                  {SITE.address.line1}<br />
                  {SITE.address.line2}<br />
                  {SITE.address.town} {SITE.address.postcode}
                </address>

                <p className="mt-3 font-editorial text-[14px] leading-relaxed text-[#4E5C55]">
                  Right by Brook House on the cobblestone square, opposite the historic Aylesbury clock tower.
                </p>

                <a
                  href={business.phoneHref}
                  className="mt-4 inline-block font-editorial text-[14px] font-bold text-[#0E291E] underline underline-offset-4 hover:text-[#1D5C3E]"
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
                    className="rounded-full bg-[#0E291E] px-4 py-3 text-center font-editorial text-[12px] font-bold text-white transition hover:bg-[#183D2E]"
                  >
                    Google Maps
                  </a>
                  <a
                    href={APPLE_MAPS_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rounded-full border border-[#0E291E]/15 bg-white px-4 py-3 text-center font-editorial text-[12px] font-bold text-[#0E291E] transition hover:bg-[#FAF8F4]"
                  >
                    Apple Maps
                  </a>
                </div>

                <button
                  type="button"
                  onClick={copyAddress}
                  className="w-full rounded-full border border-[#0E291E]/10 bg-[#FAF8F4] py-2.5 font-editorial text-[12px] font-semibold text-[#4E5C55] hover:text-[#0E291E] transition"
                >
                  {copied ? '✓ Address Copied' : 'Copy Address for Sat-Nav'}
                </button>
              </div>
            </div>
          </Reveal>

          {/* Card 2: Walking & Parking */}
          <Reveal delay={1} className="lg:col-span-4">
            <div className="editorial-card flex h-full flex-col justify-between rounded-[28px] p-7">
              <div>
                <p className="font-editorial text-[11px] font-bold uppercase tracking-[0.2em] text-[#1D5C3E]">
                  Getting Here
                </p>
                <h2 className="mt-2 font-editorial text-[26px] font-extrabold text-[#0E291E]">
                  Walking &amp; Parking
                </h2>

                <ul className="mt-5 divide-y divide-[#0E291E]/[0.08] font-editorial text-[13px]">
                  {SITE.transit.map((t) => (
                    <li key={t.from} className="flex items-center justify-between py-3 gap-2">
                      <span className="text-[#0E291E] font-semibold">{t.from}</span>
                      <span className="font-bold text-[#1D5C3E] text-xs shrink-0">{t.time}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="mt-6 rounded-2xl bg-[#FAF8F4] border border-[#0E291E]/[0.07] p-3.5 text-[12px] font-editorial text-[#4E5C55]">
                Outdoor seating available right outside on historic Market Square.
              </div>
            </div>
          </Reveal>

          {/* Card 3: Click & Collect + Delivery */}
          <Reveal delay={1.5} className="lg:col-span-4">
            <div className="editorial-card flex h-full flex-col justify-between rounded-[28px] p-7">
              <div>
                <span className="font-editorial text-[11px] font-bold uppercase tracking-[0.2em] text-[#1D5C3E]">
                  Zero Waiting Time
                </span>
                <h2 className="mt-2 font-editorial text-[26px] font-extrabold text-[#0E291E]">
                  Click &amp; Collect
                </h2>
                <p className="mt-3 font-editorial text-[14px] leading-relaxed text-[#4E5C55]">
                  Customise your jacket potato online, choose your collection slot, and pick it up steaming hot from our Market Square counter.
                </p>
              </div>

              <div className="mt-7 space-y-4">
                {count > 0 ? (
                  <button
                    type="button"
                    onClick={open}
                    className="w-full rounded-full bg-[#F5C044] py-3.5 font-editorial text-[13px] font-extrabold text-[#0E291E] transition hover:bg-[#f7cc63]"
                  >
                    Review Bag ({count}) →
                  </button>
                ) : (
                  <Link
                    to="/menu"
                    className="block w-full rounded-full bg-[#0E291E] py-3.5 text-center font-editorial text-[13px] font-bold text-white transition hover:bg-[#183D2E]"
                  >
                    Start Fresh Order →
                  </Link>
                )}

                <div className="border-t border-[#0E291E]/[0.08] pt-4">
                  <p className="font-editorial text-[11px] font-bold uppercase tracking-[0.16em] text-[#5A6560] mb-2 text-center">
                    Also on delivery apps
                  </p>
                  <div className="grid grid-cols-3 gap-1.5">
                    {SITE.deliveryPartners.map((partner) => (
                      <a
                        key={partner.name}
                        href={partner.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="rounded-full border border-[#0E291E]/15 bg-[#FAF8F4] py-2 text-center font-editorial text-[11px] font-bold text-[#0E291E] transition hover:bg-[#0E291E] hover:text-white"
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
