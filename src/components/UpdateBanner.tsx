import { useEffect, useRef, useState } from 'react'
import { refreshScreen } from './RefreshButton'
import { fetchLiveBundle, isScreenBusy, isTillAddress, runningBundle } from '../services/appUpdate'

/**
 * AUTOMATIC SOFTWARE UPDATE for the all-day staff screens (till, kitchen, admin).
 *
 * Every minute (and when the screen comes back to the front) it asks the server
 * which build is live. When a newer one is out, a pop-up on the till offers "Refresh now"
 * or "Later". During a sale, and on the other screens, it is only a small bar.
 * Left alone, it installs by itself — reloads the page — once the screen is free:
 *   - the notice has been up, and the screen untouched, for IDLE_MS, and
 *   - nothing is in progress: no pop-up open (item options, card payment,
 *     cash count, refund…), not on the payment or "sale complete / change due"
 *     screens (marked data-update-blocker), not typing in a box.
 * The open ticket and held tickets live in storage, so they come back after
 * the reload.
 */
const CHECK_EVERY_MS = 60 * 1000
const IDLE_MS = 60 * 1000
/** "Later" keeps the small bar and brings the pop-up back after this. */
const LATER_MS = 10 * 60 * 1000
/** Never appears under a finger that is busy tapping (a PIN, the menu). */
const QUIET_MS = 3000
const AUTO_KEY = 'just_spuds_auto_update_v1'
const DONE_KEY = 'just_spuds_auto_updated_v1'

const readSession = (k: string) => {
  try {
    return sessionStorage.getItem(k)
  } catch {
    return null
  }
}
const writeSession = (k: string, v: string | null) => {
  try {
    if (v === null) sessionStorage.removeItem(k)
    else sessionStorage.setItem(k, v)
  } catch {
    // private mode
  }
}

export default function UpdateBanner() {
  const [latest, setLatest] = useState<string | null>(null)
  const [justUpdated, setJustUpdated] = useState(false)
  const [popUp, setPopUp] = useState(false)
  const laterUntil = useRef(0)

  // "✓ Updated" for a few seconds after an automatic update.
  useEffect(() => {
    const wanted = readSession(DONE_KEY)
    if (wanted) {
      writeSession(DONE_KEY, null)
      // The till's offline copy may have answered instead (line dropped mid-reload).
      if (wanted !== runningBundle()) return
      setJustUpdated(true)
      const t = window.setTimeout(() => setJustUpdated(false), 6000)
      return () => window.clearTimeout(t)
    }
  }, [])

  // Look for a newer build.
  useEffect(() => {
    const running = runningBundle()
    if (!running) return // dev server: nothing to compare
    let stopped = false
    const check = async () => {
      if (stopped || document.visibilityState === 'hidden') return
      const next = await fetchLiveBundle() // null while offline: try again next time
      if (next && next !== running) setLatest(next)
    }
    const timer = window.setInterval(check, CHECK_EVERY_MS)
    const onVisible = () => document.visibilityState === 'visible' && void check()
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', onVisible)
    void check()
    return () => {
      stopped = true
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', onVisible)
    }
  }, [])

  // Till: pop-up when the screen is free, small bar while somebody is in the middle of something.
  useEffect(() => {
    if (!latest) return
    let lastTouch = Date.now()
    const touch = () => {
      lastTouch = Date.now()
    }
    const events = ['pointerdown', 'keydown'] as const
    events.forEach((e) => window.addEventListener(e, touch, { passive: true }))
    const decide = () =>
      setPopUp((open) => isTillAddress() && !isScreenBusy() && Date.now() >= laterUntil.current && (open || Date.now() - lastTouch >= QUIET_MS))
    decide()
    const timer = window.setInterval(decide, 500)
    return () => {
      window.clearInterval(timer)
      events.forEach((e) => window.removeEventListener(e, touch))
    }
  }, [latest])

  // Install it when the screen is free.
  useEffect(() => {
    if (!latest) return
    // Never loop: one automatic attempt per new build in this tab.
    if (readSession(AUTO_KEY) === latest) return
    let lastActivity = Date.now()
    const touch = () => {
      lastActivity = Date.now()
    }
    const events = ['pointerdown', 'keydown', 'touchstart', 'wheel'] as const
    events.forEach((e) => window.addEventListener(e, touch, { passive: true }))
    const notNow = () => !navigator.onLine || Date.now() - lastActivity < IDLE_MS || isScreenBusy()
    let asking = false
    const timer = window.setInterval(async () => {
      if (asking || notNow()) return
      // Make sure the server still answers, so the reload cannot end on an error page.
      asking = true
      const live = await fetchLiveBundle()
      asking = false
      if (!live || notNow()) return
      writeSession(AUTO_KEY, latest)
      writeSession(DONE_KEY, live)
      window.location.reload()
    }, 5000)
    return () => {
      window.clearInterval(timer)
      events.forEach((e) => window.removeEventListener(e, touch))
    }
  }, [latest])

  // The customer's screen updates itself quietly: no staff messages on it.
  if (/^\/(cfd|customer-display)(\/|$)/.test(window.location.pathname)) return null

  if (justUpdated) {
    return (
      <div role="status" className="pointer-events-none fixed left-1/2 top-2 z-[200] -translate-x-1/2 rounded-full border border-emerald-300/60 bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-2xl">
        ✓ Updated to the latest version
      </div>
    )
  }
  if (!latest) return null

  const refresh = () => {
    writeSession(DONE_KEY, latest)
    void refreshScreen()
  }

  // Not aria-modal: it must not count as a pop-up that holds the update back.
  if (popUp) {
    return (
      <div
        role="dialog"
        aria-label="New version ready"
        className="fixed left-1/2 top-1/2 z-[200] w-[min(24rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 rounded-3xl border border-[#F5C044]/70 bg-[#0E291E] p-6 text-center font-body text-white shadow-[0_24px_80px_rgba(0,0,0,0.75)]"
      >
        <svg viewBox="0 0 24 24" className="mx-auto h-10 w-10 text-[#F5C044]" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M20 11a8 8 0 1 0-2.3 5.7" />
          <path d="M20 4v7h-7" />
        </svg>
        <p className="mt-3 text-xl font-black">New version ready</p>
        <p className="mt-1.5 text-sm leading-snug text-white/75">Refresh to get the latest update. It takes a few seconds and no orders are lost.</p>
        <button type="button" onClick={refresh} className="mt-5 min-h-[52px] w-full rounded-2xl bg-[#F5C044] px-4 text-base font-black text-ink hover:bg-[#F7CC63] active:scale-[0.98]">
          Refresh now
        </button>
        <button
          type="button"
          onClick={() => {
            laterUntil.current = Date.now() + LATER_MS
            setPopUp(false)
          }}
          className="mt-2 min-h-[48px] w-full rounded-2xl border border-white/20 px-4 text-sm font-bold text-white hover:bg-white/10"
        >
          Later
        </button>
        <p className="mt-3 text-xs text-white/60">If nobody uses this screen, it refreshes by itself.</p>
      </div>
    )
  }

  return (
    <div role="status" className="fixed left-1/2 top-2 z-[200] flex max-w-[calc(100vw-1rem)] -translate-x-1/2 items-center gap-3 rounded-full border border-[#F5C044]/70 bg-[#0E291E] py-1.5 pl-4 pr-1.5 font-body text-white shadow-2xl">
      <span className="text-xs font-bold">New version ready</span>
      <button type="button" onClick={refresh} className="min-h-[36px] shrink-0 rounded-full bg-[#F5C044] px-4 text-xs font-black text-ink hover:bg-[#F7CC63]">
        Refresh now
      </button>
    </div>
  )
}
