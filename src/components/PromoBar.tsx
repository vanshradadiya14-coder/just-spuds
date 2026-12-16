import { useEffect, useState } from 'react'
import { getStoreSettings, subscribeMenu } from '../services/menuStore'
import { useCart } from '../hooks/useCart'

const DISMISSED_KEY = 'just_spuds_banner_dismissed'

/**
 * The text set in Admin, when its banner is switched on. The text that used to
 * come with the app claimed savings nobody checked, and shops may still have it
 * saved, so that one is never shown.
 */
function bannerText(): string {
  const banner = getStoreSettings().announcementBanner
  const text = banner?.enabled ? (banner.text || '').trim() : ''
  return /aggregator markup/i.test(text) ? '' : text
}

const readDismissed = () => {
  try {
    return sessionStorage.getItem(DISMISSED_KEY) || ''
  } catch {
    return ''
  }
}

/** One announcement strip, inside the fixed header so pages keep clear of it. */
export default function PromoBar() {
  const [text, setText] = useState(bannerText)
  const [dismissed, setDismissed] = useState(readDismissed)
  const { storeStatus, kitchenPause } = useCart()

  useEffect(() => subscribeMenu(() => setText(bannerText())), [])

  // A paused kitchen has its own strip in the same place, and matters more.
  if (!text || text === dismissed || storeStatus.isKitchenPaused || kitchenPause.isPaused) return null

  const dismiss = () => {
    setDismissed(text)
    try {
      sessionStorage.setItem(DISMISSED_KEY, text)
    } catch { /* ignore */ }
  }

  return (
    <aside aria-label="Announcement" className="bg-[#0E291E] text-white short:hidden">
      <div className="mx-auto flex max-w-[1400px] items-center gap-2 py-0.5 pl-4 pr-1.5">
        <p className="line-clamp-2 min-w-0 flex-1 text-center font-body text-[12px] font-semibold leading-tight">{text}</p>
        <button
          type="button"
          onClick={dismiss}
          className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-white/70 transition hover:bg-white/10 hover:text-white"
          aria-label="Close announcement"
        >
          <svg viewBox="0 0 16 16" className="h-3 w-3" fill="none" stroke="currentColor" aria-hidden="true">
            <path d="M4 4l8 8M12 4l-8 8" strokeWidth="1.75" strokeLinecap="round" />
          </svg>
        </button>
      </div>
    </aside>
  )
}
