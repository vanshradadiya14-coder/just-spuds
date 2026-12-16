/**
 * Does this till print without the browser's print box?
 *
 * The page cannot ask. Two signs tell: the desktop icon made by the setup file
 * (services/windowsLauncher) adds ?silentprint=1 to the address, and a print box
 * keeps window.print() waiting until somebody presses a button.
 */
export const SILENT_PRINT_PARAM = 'silentprint'
const SILENT_KEY = 'just_spuds_silent_print_v1'
/** Silent printing hands the slip over well within this; a person at the box takes longer. */
const BOX_MS = 2500

const canStore = typeof window !== 'undefined' && typeof sessionStorage !== 'undefined'

// Read at start-up: sign-in redirects drop the query, and a reload must remember it.
try {
  if (canStore && new URLSearchParams(window.location?.search ?? '').has(SILENT_PRINT_PARAM)) sessionStorage.setItem(SILENT_KEY, '1')
} catch {
  // private mode
}

/** Was this window opened with the "Just Spuds Till" icon? */
export function startedSilently(): boolean {
  try {
    return canStore && sessionStorage.getItem(SILENT_KEY) === '1'
  } catch {
    return false
  }
}

let boxSeen = false
const listeners = new Set<() => void>()

/** Called after window.print() returned, with how long it kept the page waiting. */
export function reportPrintTime(ms: number) {
  if (boxSeen || ms < BOX_MS || startedSilently()) return
  boxSeen = true
  listeners.forEach((l) => l())
}

export const printBoxSeen = () => boxSeen

export function subscribePrintBox(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** The setup file is for Windows tills only. */
export function isWindows(): boolean {
  return typeof navigator !== 'undefined' && /Windows/i.test(navigator.userAgent)
}
