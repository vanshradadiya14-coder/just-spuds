import { useState, useEffect } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { SITE } from '../data/site'
import { getStoreSettings, subscribeMenu, type StoreSettings } from '../services/menuStore'
import { useCart } from '../hooks/useCart'

const actionLink =
  'shrink-0 rounded-full bg-amber-400/15 border border-amber-400/40 px-2.5 py-0.5 font-body text-[10px] font-semibold uppercase tracking-[0.14em] text-amber-300 transition hover:bg-amber-400 hover:text-[#13100E] active:scale-95'

export default function PromoBar() {
  const [dismissed, setDismissed] = useState(false)
  const [settings, setSettings] = useState<StoreSettings>(() => getStoreSettings())
  const { applyPromo, open, isOnlineOrderingEnabled, orderingPausedTitle, storeStatus, setTimingMode } = useCart()
  const navigate = useNavigate()

  useEffect(() => {
    return subscribeMenu(() => {
      setSettings(getStoreSettings())
    })
  }, [])

  if (dismissed) return null

  const hours = `${storeStatus.opensTodayAt} – ${storeStatus.closingTime}`
  const isClosed = isOnlineOrderingEnabled && !storeStatus.isOpen && !storeStatus.isKitchenPaused

  const handleClaim = () => {
    applyPromo(SITE.offer.code)
    open()
  }

  const handlePreorder = () => {
    setTimingMode('scheduled')
    const el = document.getElementById('fulfillment-switcher')
    if (el) el.scrollIntoView({ behavior: 'smooth' })
    else navigate('/menu')
  }

  return (
    <aside
      aria-label="Announcement"
      className="relative z-50 border-b border-white/[0.07] bg-[#0D0B09] px-4 py-1.5 text-white/90 short:hidden"
    >
      <div className="mx-auto flex max-w-[1400px] items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-center justify-center gap-2.5 font-body text-[11px] tracking-[0.02em]">
          {!isOnlineOrderingEnabled ? (
            <>
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400" aria-hidden />
              <span className="truncate text-white/80">
                <strong className="font-semibold text-amber-300">{orderingPausedTitle}</strong>
                <span className="mx-1.5 text-white/30">·</span>
                <span>Visit us in Market Square · {hours}</span>
              </span>
              <Link to="/find-us" className={actionLink}>
                Find Us
              </Link>
            </>
          ) : isClosed ? (
            <>
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400" aria-hidden />
              <span className="truncate text-white/80">
                Kitchen opens {storeStatus.opensTodayAt}
                <span className="hidden sm:inline text-white/55"> · Pre-orders open for collection &amp; delivery</span>
              </span>
              <button type="button" onClick={handlePreorder} className={actionLink}>
                Pre-Order
              </button>
            </>
          ) : (
            <>
              <span className="hidden sm:inline-block font-body text-[10px] font-semibold uppercase tracking-[0.18em] text-amber-400 shrink-0">
                First Visit
              </span>
              <span className="hidden sm:inline text-white/25" aria-hidden>|</span>
              <span className="truncate text-white/80 sm:hidden">
                Complimentary coffee or shake · code <strong className="text-amber-300">{SITE.offer.code}</strong>
              </span>
              <span className="hidden sm:inline truncate text-white/80">
                {settings.announcementBanner.text || 'Complimentary barista coffee or thick shake with your first spud order'}
              </span>
              <button type="button" onClick={handleClaim} className={actionLink}>
                Claim
              </button>
            </>
          )}
        </div>

        <button
          type="button"
          onClick={() => setDismissed(true)}
          className="-my-1 grid h-7 w-7 shrink-0 place-items-center rounded-full text-white/60 transition hover:bg-white/10 hover:text-white"
          aria-label="Dismiss banner"
        >
          <svg viewBox="0 0 16 16" className="h-3 w-3" fill="none" stroke="currentColor" aria-hidden>
            <path d="M4 4l8 8M12 4l-8 8" strokeWidth="1.75" strokeLinecap="round" />
          </svg>
        </button>
      </div>
    </aside>
  )
}
