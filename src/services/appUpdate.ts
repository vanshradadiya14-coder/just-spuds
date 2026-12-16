/**
 * NEW VERSIONS AND MISSING FILES
 *
 * The pages are separate files with a new name in every build. A browser that
 * has the site open while a new version goes live asks for a file that is gone;
 * a line that drops for a second can lose one too. Both are cured by loading
 * the page again, but never in the middle of something and never in a loop.
 */

const bundleOf = (text: string) => text.match(/\/assets\/(index-[\w-]+\.js)/)?.[1]

/** The build this page is running (undefined on the dev server). */
export function runningBundle(): string | undefined {
  const s = document.querySelector<HTMLScriptElement>('script[type="module"][src*="/assets/index-"]')
  return s ? bundleOf(s.src) : undefined
}

/** The build the server has now: '' if it answered without one, null if it did not answer. */
export async function fetchLiveBundle(): Promise<string | null> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 10_000)
  try {
    const res = await fetch(`/?__v=${Date.now()}`, { cache: 'no-store', signal: ctrl.signal })
    return res.ok ? bundleOf(await res.text()) || '' : null
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

/** Something on screen must not be interrupted: a pop-up, a payment, a sale being rung up, typing. */
export function isScreenBusy(): boolean {
  if (document.querySelector('[aria-modal="true"], [data-update-blocker]')) return true
  const el = document.activeElement as HTMLInputElement | HTMLTextAreaElement | null
  if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') && String(el.value || '').trim() !== '') return true
  return false
}

/** The till itself: its own address, or /pos (/till) on any address. Not the kitchen, back office or driver. */
export function isTillAddress(loc: { hostname: string; pathname: string } = window.location): boolean {
  return /^\/(pos|till)(\/|$)/.test(loc.pathname) || (loc.pathname === '/' && /^(pos|till)\./i.test(loc.hostname))
}

/** Till, kitchen, back office, driver or customer screen (not the public website). */
export function isStaffAddress(): boolean {
  if (typeof window === 'undefined' || !window.location) return false
  const { hostname, pathname, search } = window.location
  const staffPath = (path: string) => /^\/(pos|till|staff|admin|driver|cfd|customer-display)(\/|$)/.test(path)
  if (/^(pos|till|staff|admin)\./i.test(hostname) || staffPath(pathname)) return true
  if (pathname !== '/login') return false
  const q = new URLSearchParams(search)
  return staffPath(q.get('redirect') || '') || /^(staff|admin)$/.test(q.get('tab') || '')
}

/** Did this error come from a page file that could not be loaded? */
export function isMissingFileError(err: unknown): boolean {
  const msg = err && typeof err === 'object' && 'message' in err ? String((err as { message: unknown }).message) : String(err ?? '')
  return /dynamically imported module|module script failed|preload CSS/i.test(msg)
}

const STAMP_KEY = 'just_spuds_recovery_reload_v1'
/**
 * The wait after the 1st, 2nd and any later automatic reload in a row, so a
 * file that stays missing cannot put a screen in a loop.
 */
const GAPS_MS = [60_000, 5 * 60_000, 30 * 60_000]
const FORGET_MS = 2 * 60 * 60_000

let reloading = false

function readStamp(): { at: number; n: number } {
  const saved = JSON.parse(sessionStorage.getItem(STAMP_KEY) || 'null') as { at?: number; n?: number } | null
  return { at: Number(saved?.at) || 0, n: Number(saved?.n) || 0 }
}

export function recoveryReloadAllowed(now = Date.now()): boolean {
  try {
    const { at, n } = readStamp()
    return n === 0 || now - at >= GAPS_MS[Math.min(n, GAPS_MS.length) - 1]
  } catch {
    // Nowhere to remember it, so a loop could not be stopped.
    return false
  }
}

/** Writes down an automatic reload. False when it could not be remembered. */
export function noteRecoveryReload(now = Date.now()): boolean {
  try {
    const { at, n } = readStamp()
    sessionStorage.setItem(STAMP_KEY, JSON.stringify({ at: now, n: now - at > FORGET_MS ? 1 : n + 1 }))
    return true
  } catch {
    return false
  }
}

/**
 * Load the page again to get past a missing file. Only when the server answers
 * (never swap a working screen for the browser's "No internet" page) and not
 * again within a minute (longer each time it did not help).
 *  - `newBuildOnly`: only if a newer version is live (the file is gone for good)
 *  - `evenIfBusy`: the screen is already lost, so nothing can be interrupted
 * Resolves true when the page is on its way out.
 */
export async function recoveryReload(opts: { newBuildOnly?: boolean; evenIfBusy?: boolean } = {}): Promise<boolean> {
  if (reloading) return true
  const blocked = () => !navigator.onLine || !recoveryReloadAllowed() || (!opts.evenIfBusy && isScreenBusy())
  if (blocked()) return false
  const live = await fetchLiveBundle()
  if (live === null) return false
  if (opts.newBuildOnly && (!live || !runningBundle() || live === runningBundle())) return false
  if (reloading) return true
  if (blocked()) return false // someone started something while we asked
  if (!noteRecoveryReload()) return false
  reloading = true
  window.location.reload()
  return true
}

/**
 * Can this screen be reloaded without ending on the browser's "No internet"
 * page? Yes online; offline only if this device keeps a copy of the till
 * (public/service-worker.js).
 */
export async function canReloadSafely(): Promise<boolean> {
  if (navigator.onLine) return true
  try {
    if (!navigator.serviceWorker?.controller) return false
    return Boolean(await caches.match('/'))
  } catch {
    return false
  }
}
