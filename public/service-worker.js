/**
 * JUST SPUDS SERVICE WORKER
 * -------------------------
 * 1. Background push notifications and home-screen installation, everywhere.
 * 2. On the till's own address only (pos., till., staff.), a copy of the app,
 *    so the till opens after a refresh or restart while the internet is down.
 *    Customers' phones keep no copy: for them every request goes to the network.
 *
 * The copy is one complete build or nothing. The page asks for it after it has
 * opened (KEEP_OFFLINE_COPY); its files are stored first and index.html last,
 * and only then are the previous build's files dropped. Pages always come from
 * the network while it answers, so the copy can never hide a new version.
 *
 * TO SWITCH THE COPY OFF: set OFFLINE_COPY to false and deploy. Every till then
 * deletes its copy and goes back to the network for everything.
 */

const OFFLINE_COPY = true
const CACHE_NAME = 'just-spuds-till-v1'
const PAGE_WAIT_MS = 4000
const EXTRA_FILES = ['/assets/brand/logo-192.webp']

const keepsCopy = OFFLINE_COPY && /^(pos|till|staff)\./i.test(self.location.hostname)

self.addEventListener('install', () => {
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        if (name.startsWith('just-spuds-') && !(keepsCopy && name === CACHE_NAME)) await caches.delete(name)
      }
      await self.clients.claim()
    })(),
  )
})

// The handler exists only on the till's address: elsewhere requests skip the worker.
if (keepsCopy) {
  self.addEventListener('fetch', (event) => {
    const req = event.request
    if (req.method !== 'GET') return
    const url = new URL(req.url)
    if (url.origin !== self.location.origin) return // server calls, fonts, photos elsewhere
    if (url.searchParams.has('__v')) return // "which build is live?" must be asked for real
    if (req.mode === 'navigate') event.respondWith(openPage(req))
    else if (/^\/assets\/.+\.(js|css)$/.test(url.pathname) || EXTRA_FILES.includes(url.pathname)) event.respondWith(openFile(req))
  })
}

/** The live page; the copy only if the server fails, or has not answered after a few seconds. */
async function openPage(req) {
  const live = fetch(req)
  live.catch(() => {}) // handled below; may also fail after the copy was used
  const copy = async () => (await caches.open(CACHE_NAME)).match('/', { ignoreVary: true })
  let timer
  const late = new Promise((resolve) => {
    timer = setTimeout(() => resolve(null), PAGE_WAIT_MS)
  })
  try {
    const res = await Promise.race([live, late])
    if (res && res.status < 500) return res
    return (await copy()) || (await live)
  } catch (err) {
    const saved = await copy()
    if (saved) return saved
    throw err
  } finally {
    clearTimeout(timer)
  }
}

/** Build files never change under the same name, so a stored one is always right. */
async function openFile(req) {
  const saved = await (await caches.open(CACHE_NAME)).match(req, { ignoreVary: true })
  return saved || fetch(req)
}

self.addEventListener('message', (event) => {
  if (event.data?.type !== 'KEEP_OFFLINE_COPY' || !keepsCopy) return
  event.waitUntil(keepOfflineCopy(event.data.build).catch(() => {}))
})

let storing = null

/** Stores the build the page is running, as long as it is still the live one. */
function keepOfflineCopy(build) {
  storing = storing || storeBuild(build).finally(() => (storing = null))
  return storing
}

async function storeBuild(build) {
  const cache = await caches.open(CACHE_NAME)
  const isBuild = (html) => html.includes(`/assets/${build}`)
  const had = await cache.match('/')
  if (!build || (had && isBuild(await had.text()))) return

  const listed = await fetch('/offline-files.json', { cache: 'no-store' })
  if (!listed.ok) return
  const list = await listed.json()
  if (list.entry !== `assets/${build}`) return // a newer build just went live: the next load stores that one

  const wanted = [...list.files.map((f) => `/${f}`), ...EXTRA_FILES]
  for (const path of wanted) {
    if (await cache.match(path)) continue
    const res = await fetch(path)
    // Never keep an error page or index.html under a script's name.
    const type = res.headers.get('content-type') || ''
    if (res.status !== 200 || !(path.endsWith('.js') ? /javascript/ : path.endsWith('.css') ? /text\/css/ : /^image\//).test(type)) return
    await cache.put(path, res)
  }

  const page = await fetch('/', { cache: 'no-store' })
  const html = await page.clone().text()
  if (page.status !== 200 || page.redirected || !/text\/html/.test(page.headers.get('content-type') || '') || !isBuild(html)) return
  await cache.put('/', page)

  // The new copy is complete: drop the previous build's files.
  for (const req of await cache.keys()) {
    const path = new URL(req.url).pathname
    if (path !== '/' && !wanted.includes(path)) await cache.delete(req)
  }
}

// Handle incoming Web Push events from server / APNs / FCM
self.addEventListener('push', (event) => {
  let data = {
    title: '🛵 New Just Spuds Delivery Available!',
    body: 'A hot spud order is ready for pickup at Market Square. Tap to claim.',
    url: '/driver',
    orderId: 'JS-NEW',
  }

  if (event.data) {
    try {
      data = { ...data, ...event.data.json() }
    } catch {
      data.body = event.data.text() || data.body
    }
  }

  const options = {
    body: data.body,
    icon: '/assets/brand/logo.png',
    badge: '/assets/brand/logo.png',
    vibrate: [200, 100, 200, 100, 400],
    tag: `delivery-${data.orderId || Date.now()}`,
    renotify: true,
    requireInteraction: true,
    data: {
      url: data.url || '/driver',
    },
    actions: [
      { action: 'open', title: '🚀 Accept & Claim' },
      { action: 'dismiss', title: 'Dismiss' },
    ],
  }

  event.waitUntil(self.registration.showNotification(data.title, options))
})

// Handle user clicking the system notification on lock screen or status bar
self.addEventListener('notificationclick', (event) => {
  event.notification.close()

  if (event.action === 'dismiss') return

  const targetUrl = event.notification.data?.url || '/driver'

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if (client.url.includes('/driver') && 'focus' in client) {
          return client.focus()
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl)
      }
    })
  )
})
