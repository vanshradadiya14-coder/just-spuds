import { useEffect } from 'react'

/**
 * Keeps a shop screen (till, kitchen, customer display) from dimming or
 * sleeping while the page is showing. Browsers drop the lock when the window is
 * hidden, so it is asked for again when it comes back, and on the next tap if
 * the first request was refused.
 */
export function useScreenAwake() {
  useEffect(() => {
    const wakeLock = (navigator as unknown as { wakeLock?: { request: (t: 'screen') => Promise<any> } }).wakeLock
    if (!wakeLock) return
    let lock: any = null
    let stopped = false
    let asking = false
    const ask = async () => {
      if (stopped || asking || (lock && !lock.released) || document.visibilityState !== 'visible') return
      asking = true
      try {
        lock = await wakeLock.request('screen')
        if (stopped) void lock.release()
      } catch {
        // battery saver or not allowed: try again on the next tap
      } finally {
        asking = false
      }
    }
    void ask()
    document.addEventListener('visibilitychange', ask)
    window.addEventListener('click', ask)
    return () => {
      stopped = true
      document.removeEventListener('visibilitychange', ask)
      window.removeEventListener('click', ask)
      void lock?.release?.()
    }
  }, [])
}
