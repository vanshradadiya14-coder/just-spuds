/**
 * CUSTOMER DISPLAY ON THE TILL'S SECOND SCREEN
 *
 * The customer display (/cfd) gets the basket from the till through the same
 * browser (cfdBus: BroadcastChannel + localStorage), so the till opens it as a
 * window of its own and places it on the other monitor.
 *
 * Browsers only allow that:
 *   - after a tap on the till (the PIN sign-on tap counts), and
 *   - on another monitor once the site may "manage windows on all your
 *     displays" (Chrome / Edge ask once; the answer is remembered).
 * Without that permission the window still opens, at the right of the till
 * screen, which is where the second monitor usually is.
 */

const PREF_KEY = 'just_spuds_cfd_auto_v1'
const WINDOW_NAME = 'JustSpudsCFD'

let displayWindow: Window | null = null

/**
 * 'single' also covers a second monitor that Windows is set to duplicate: it
 * then shows the till itself to the customer, and no website can put anything
 * else there until Windows is switched to "Extend".
 */
export function secondScreenState(): 'extended' | 'single' | 'unknown' {
  const ext = typeof window === 'undefined' ? undefined : (window.screen as unknown as { isExtended?: boolean })?.isExtended
  return ext === true ? 'extended' : ext === false ? 'single' : 'unknown'
}

export const MIRRORED_HELP =
  'The customer screen is copying the till. In Windows: right-click the desktop › Display settings › "Extend these displays" (or press Windows + P › Extend). Then tap Customer screen again.'

/** The message the display answers by going full screen. */
export const CFD_FULLSCREEN = 'just-spuds-cfd-fullscreen'

/**
 * Fills the customer's monitor without anyone touching it: the tap on the till
 * is passed on to the display window (Chrome / Edge "capability delegation").
 */
function askFullscreen(): boolean {
  const w = displayWindow
  if (!w || w.closed) return false
  try {
    if (w.document.readyState !== 'complete' || w.document.fullscreenElement) return false
    ;(w as any).postMessage(CFD_FULLSCREEN, { targetOrigin: window.location.origin, delegate: 'fullscreen' })
    return true
  } catch {
    return false // older browser: the display keeps its own "Full screen" button
  }
}

export function isCustomerDisplayAuto(): boolean {
  try {
    const saved = localStorage.getItem(PREF_KEY)
    // Nothing chosen yet: on when the till really has a second screen.
    return saved === null ? secondScreenState() === 'extended' : saved === '1'
  } catch {
    return false
  }
}

export function setCustomerDisplayAuto(on: boolean) {
  try {
    localStorage.setItem(PREF_KEY, on ? '1' : '0')
  } catch {
    // private mode
  }
}

export function isCustomerDisplayOpen(): boolean {
  return Boolean(displayWindow && !displayWindow.closed)
}

interface ScreenBox {
  left: number
  top: number
  width: number
  height: number
  label?: string
}

/** The other monitor, if the browser will tell us (Window Management API). */
async function otherScreen(): Promise<ScreenBox | null> {
  const w = window as unknown as { getScreenDetails?: () => Promise<{ screens: any[]; currentScreen: any }> }
  if (typeof w.getScreenDetails !== 'function') return null
  try {
    const details = await w.getScreenDetails()
    const others = details.screens.filter((s) => s !== details.currentScreen)
    const pick = others.find((s) => !s.isPrimary) || others[0]
    if (!pick) return null
    return { left: pick.availLeft, top: pick.availTop, width: pick.availWidth, height: pick.availHeight, label: pick.label }
  } catch {
    return null // permission refused
  }
}

/** Whether the browser already lets this site place windows on other screens. */
export async function screenPermission(): Promise<'granted' | 'prompt' | 'denied' | 'unsupported'> {
  if (typeof (window as any).getScreenDetails !== 'function') return 'unsupported'
  try {
    const status = await navigator.permissions.query({ name: 'window-management' as PermissionName })
    return status.state as 'granted' | 'prompt' | 'denied'
  } catch {
    return 'prompt'
  }
}

/** The second screen, remembered once known (asking needs no tap once allowed). */
let knownBox: ScreenBox | null = null

/** Looks the second screen up ahead of time when the browser already allows it. */
export async function prepareCustomerDisplay(): Promise<void> {
  if ((await screenPermission()) === 'granted') knownBox = (await otherScreen()) || knownBox
}

const moveTo = (w: Window, box: ScreenBox) => {
  try {
    w.moveTo(box.left, box.top)
    w.resizeTo(box.width, box.height)
  } catch {
    // ignore
  }
}

/**
 * Opens (or brings back) the customer display on the second screen. Call it
 * from a tap: the window is opened straight away (before anything is awaited,
 * or the browser treats it as an unwanted pop-up), then moved to the second
 * screen — asking "manage windows on all your displays" the first time.
 */
export async function openCustomerDisplay(): Promise<{ ok: boolean; message: string }> {
  if (isCustomerDisplayOpen()) {
    displayWindow!.focus()
    askFullscreen()
    return { ok: true, message: 'Customer screen is open.' }
  }
  if (secondScreenState() === 'single') return { ok: false, message: MIRRORED_HELP }
  const box: ScreenBox = knownBox || {
    // Until the browser says where the second screen is: just right of this one.
    left: ((window.screen as any).availLeft || 0) + window.screen.availWidth,
    top: 0,
    width: 1280,
    height: 800,
  }
  const features = `popup=yes,left=${box.left},top=${box.top},width=${box.width},height=${box.height}`
  // An empty URL returns the display window if it is still open from before a
  // till reload (no flicker); otherwise it is a fresh blank window we point at /cfd.
  const w = window.open('', WINDOW_NAME, features)
  if (!w) return { ok: false, message: 'The browser blocked the customer display. Allow pop-ups for this site, then tap again.' }
  displayWindow = w
  let alreadyShowing = false
  try {
    alreadyShowing = /\/(cfd|customer-display)(\/|$|\?)/.test(w.location.pathname)
  } catch {
    // not readable: treat as new
  }
  if (!alreadyShowing) w.location.href = '/cfd'
  moveTo(w, box)
  if (!knownBox) {
    // Now find the real second screen (the browser may ask the first time).
    const found = await otherScreen()
    if (found) {
      knownBox = found
      moveTo(w, found)
    }
  }
  const where = knownBox?.label ? ` on ${knownBox.label}` : knownBox ? ' on the second screen' : ''
  return { ok: true, message: alreadyShowing ? 'Customer screen is open.' : `Customer screen opened${where}.` }
}

let armed = false

/**
 * "Open it when the till opens": the first tap on the till (usually the PIN)
 * opens the customer display. Re-arms if the display gets closed.
 */
export function armCustomerDisplayAutoOpen(onResult?: (r: { ok: boolean; message: string }) => void): () => void {
  if (armed || typeof window === 'undefined') return () => {}
  armed = true
  void prepareCustomerDisplay()
  let busy = false
  let told = false
  let fullscreenTries = 0
  const handler = () => {
    if (busy || !isCustomerDisplayAuto()) return
    if (isCustomerDisplayOpen()) {
      // A few taps at most: someone may have left full screen on purpose.
      if (fullscreenTries < 3 && askFullscreen()) fullscreenTries++
      return
    }
    if (secondScreenState() === 'single') {
      if (!told) onResult?.({ ok: false, message: MIRRORED_HELP })
      told = true
      return
    }
    fullscreenTries = 0
    busy = true
    // Called inside the tap itself, so the browser allows the window.
    void openCustomerDisplay()
      .then((r) => onResult?.(r))
      .finally(() => {
        busy = false
      })
  }
  // 'click', not 'pointerdown': on a touchscreen the press itself does not count
  // as a user action, so the browser blocked the window every time.
  window.addEventListener('click', handler, true)
  window.addEventListener('keydown', handler, true)
  return () => {
    armed = false
    window.removeEventListener('click', handler, true)
    window.removeEventListener('keydown', handler, true)
  }
}
