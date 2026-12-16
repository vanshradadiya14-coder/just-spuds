import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { noteBackendLoading, startCloudSync } from './services/cloudSync'
import { isSupabaseConfigured } from './services/supabaseConfig'
import { recoveryReload, runningBundle } from './services/appUpdate'
import './services/installPromptStore'
import './index.css'

// Automatically clear any lingering legacy demo sessions or demo orders from client storage
if (typeof window !== 'undefined') {
  try {
    const userStr = localStorage.getItem('just_spuds_auth_user_v1')
    if (userStr && (userStr.includes('sarah.m@example.com') || userStr.includes('usr-cust-1') || userStr.includes('Demo'))) {
      localStorage.removeItem('just_spuds_auth_user_v1')
    }
    const orderStr = localStorage.getItem('just_spuds_orders_v1')
    if (orderStr && (orderStr.includes('ord-demo-') || orderStr.includes('sarah.m@example.com'))) {
      const parsed = JSON.parse(orderStr)
      const clean = Array.isArray(parsed)
        ? parsed.filter((o: any) => !o.id?.startsWith('ord-demo-') && o.customer?.email !== 'sarah.m@example.com')
        : []
      localStorage.setItem('just_spuds_orders_v1', JSON.stringify(clean))
    }
    const activeOrder = localStorage.getItem('just_spuds_active_order_id')
    if (activeOrder && activeOrder.startsWith('ord-demo-')) {
      localStorage.removeItem('just_spuds_active_order_id')
    }
    const placedOrders = localStorage.getItem('just_spuds_customer_placed_order_ids_v1')
    if (placedOrders && placedOrders.includes('ord-demo-')) {
      localStorage.removeItem('just_spuds_customer_placed_order_ids_v1')
    }
  } catch {
    // Ignore storage issues
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

// A page file went missing. If a newer version is live, load it; otherwise let
// the error through (components/ErrorBoundary explains it). Not preventDefault:
// that would turn the failed import into an empty one.
window.addEventListener('vite:preloadError', () => {
  void recoveryReload({ newBuildOnly: true })
})

/**
 * Cross-device sync (orders, menu, stock, settings, staff…). The Supabase client
 * is its own file, fetched right after the first render. If it cannot be loaded
 * it is tried again until it can: a till without it gets no web orders and
 * uploads no sales.
 */
const SYNC_RETRY_MS = [2000, 5000, 15_000]
const SYNC_RETRY_LATER_MS = 30_000

function loadSync() {
  if (!isSupabaseConfigured) {
    void startCloudSync({ backend: null })
    return
  }
  let failures = 0
  let address = ''
  let loading = false
  let done = false
  let timer = 0
  let lastTouch = 0
  const touched = () => {
    lastTouch = Date.now()
  }
  const attempt = async () => {
    if (done || loading) return
    loading = true
    window.clearTimeout(timer)
    try {
      // A browser that failed to fetch a file does not ask for that address again
      // while the page is open, so a retry asks for it under a slightly different one.
      const mod: typeof import('./services/sync/supabaseBackend') = address
        ? await import(/* @vite-ignore */ `${address}?retry=${failures}`)
        : await import('./services/sync/supabaseBackend')
      const backend = mod?.createSupabaseBackend?.()
      if (!backend) throw new Error('the sync file did not load')
      done = true
      window.removeEventListener('online', attempt)
      window.removeEventListener('pointerdown', touched)
      window.removeEventListener('keydown', touched)
      void startCloudSync({ backend }).catch((err) => console.warn('[sync] could not start', err))
      return
    } catch (err) {
      failures += 1
      noteBackendLoading()
      address = address || /https?:\/\/[^\s?]+/.exec(err instanceof Error ? err.message : '')?.[0] || ''
      console.warn('[sync] could not load, trying again', err)
    } finally {
      loading = false
    }
    timer = window.setTimeout(attempt, SYNC_RETRY_MS[failures - 1] ?? SYNC_RETRY_LATER_MS)
    // Still nothing (a file it needs is the one that failed): load the page again.
    if (failures >= 3 && Date.now() - lastTouch > 20_000) void recoveryReload()
  }
  window.addEventListener('online', attempt)
  window.addEventListener('pointerdown', touched, { passive: true })
  window.addEventListener('keydown', touched, { passive: true })
  void attempt()
}
loadSync()

// Firebase is loaded on demand: Google sign-in pulls it in, and Analytics only
// starts once a visitor accepts cookies (components/CookieConsent).

// Service worker: home-screen installation, driver notifications, and on the
// till's own address a copy of the app that opens without internet.
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/service-worker.js').catch(() => {})
    if (!/^(pos|till|staff)\./i.test(window.location.hostname)) return
    // Well after start-up, so it never competes with the till opening; asked
    // again now and then because the first try may fall on a bad line.
    const keepCopy = () =>
      void navigator.serviceWorker.ready.then((reg) => reg.active?.postMessage({ type: 'KEEP_OFFLINE_COPY', build: runningBundle() })).catch(() => {})
    window.setTimeout(keepCopy, 8000)
    window.setInterval(keepCopy, 30 * 60_000)
  })
}
