import { useEffect, useRef, useState } from 'react'
import { useModalOpen } from '../hooks/useModalOpen'

const CONSENT_KEY = 'just_spuds_analytics_consent_v1'
type Consent = 'granted' | 'denied'

function readConsent(): Consent | null {
  try {
    const v = localStorage.getItem(CONSENT_KEY)
    return v === 'granted' || v === 'denied' ? v : null
  } catch {
    return null
  }
}

export function resetCookieChoice() {
  try {
    localStorage.removeItem(CONSENT_KEY)
  } catch {
    // ignore
  }
  window.location.reload()
}

function startAnalytics() {
  void import('../services/firebase').then((m) => m.startAnalytics()).catch(() => {})
}

export default function CookieConsent() {
  const [consent, setConsent] = useState<Consent | null>(() => {
    const saved = readConsent()
    if (saved) return saved
    const gpc = typeof navigator !== 'undefined' && (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl
    return gpc ? 'denied' : null
  })
  const modalOpen = useModalOpen()

  useEffect(() => {
    if (consent === 'granted') startAnalytics()
  }, [consent])

  const choose = (value: Consent) => {
    try {
      localStorage.setItem(CONSENT_KEY, value)
    } catch {
      // private mode
    }
    setConsent(value)
  }

  if (consent || modalOpen) return null
  return <ConsentBar onChoose={choose} />
}

function ConsentBar({ onChoose }: { onChoose: (value: Consent) => void }) {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const root = document.documentElement
    const set = () => root.style.setProperty('--consent-h', `${Math.round(el.getBoundingClientRect().height) + 8}px`)
    set()
    const ro = new ResizeObserver(set)
    ro.observe(el)
    return () => {
      ro.disconnect()
      root.style.removeProperty('--consent-h')
    }
  }, [])

  return (
    <div
      ref={ref}
      role="region"
      aria-label="Cookie choice"
      className="fixed inset-x-3 bottom-[calc(max(var(--dock-h,0px),var(--orderbar-h,0px))+10px)] z-50 rounded-2xl border border-white/15 bg-[#1E1E1C]/95 px-4 py-3 text-white shadow-[0_18px_40px_-10px_rgba(0,0,0,0.55)] backdrop-blur-xl animate-rise sm:inset-x-auto sm:left-6 sm:max-w-md"
    >
      <div className="flex flex-col gap-2.5 min-[440px]:flex-row min-[440px]:items-center">
        <p className="flex-1 font-body text-[12px] leading-snug text-white/75">
          Can we use analytics cookies to improve our storefront? No ads, never sold.
        </p>
        <div className="flex shrink-0 justify-end gap-2">
          <button
            type="button"
            onClick={() => onChoose('denied')}
            className="rounded-full border border-white/20 px-3.5 py-1.5 font-body text-[10px] font-semibold uppercase tracking-[0.14em] text-white/75 hover:bg-white/10 transition"
          >
            Decline
          </button>
          <button
            type="button"
            onClick={() => onChoose('granted')}
            className="rounded-full bg-[#E3B25A] px-4 py-1.5 font-body text-[10px] font-bold uppercase tracking-[0.14em] text-[#1E1E1C] hover:bg-[#E3B25A] transition"
          >
            Accept
          </button>
        </div>
      </div>
    </div>
  )
}
