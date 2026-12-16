import { createClient } from '@supabase/supabase-js'
import { isSupabaseConfigured, supabaseAnonKey, supabaseUrl } from './supabaseConfig'

export { isSupabaseConfigured }

/**
 * How long a server call may take, in ms. Without a limit a line that is
 * connected but dead leaves a call waiting for minutes, and every later upload
 * waits behind it. Saving gets longer than asking, and a full download (45 days
 * of orders, the whole menu) longest, so a slow line can still finish one.
 */
export function requestTimeoutMs(url: string, method = 'GET'): number {
  const path = url.split('?')[0]
  if (/\/rpc\/(jsp_orders_list|jsp_sync_list)$/.test(path)) return 45_000
  if (/\/rpc\/(jsp_orders_put|jsp_sync_put|jsp_customer_order_save)$/.test(path)) return 20_000
  if (/\/rest\/v1\/(orders|delivery_settings)$/.test(path)) return method.toUpperCase() === 'GET' ? 45_000 : 20_000
  return 12_000
}

/**
 * fetch() that gives up after the time above, including while the answer is
 * still downloading. It uses an AbortController, not AbortSignal.timeout: the
 * client retries a TimeoutError several times but never an AbortError.
 */
export const fetchWithTimeout: typeof fetch = (input, init) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
  const method = init?.method || (typeof input === 'object' && 'method' in input ? input.method : 'GET')
  const ctrl = new AbortController()
  // A big upload (a menu with photos, a day of offline orders) gets time to finish on a slow line.
  const uploadMs = typeof init?.body === 'string' ? init.body.length / 25 : 0
  const timer = setTimeout(() => ctrl.abort(), requestTimeoutMs(url, method) + uploadMs)
  ;(timer as unknown as { unref?: () => void }).unref?.()
  const outer = init?.signal
  if (outer?.aborted) ctrl.abort()
  else outer?.addEventListener('abort', () => ctrl.abort(), { once: true })
  return fetch(input, { ...init, signal: ctrl.signal }).catch((err) => {
    clearTimeout(timer)
    throw err
  })
}

export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      global: { fetch: fetchWithTimeout },
      realtime: {
        params: {
          eventsPerSecond: 10,
        },
      },
    })
  : null
