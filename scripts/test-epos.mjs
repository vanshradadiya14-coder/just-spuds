/**
 * EPOS & core store engine tests.
 *
 * These load the real TypeScript service modules through Vite's SSR loader
 * (no extra test framework needed) with a minimal browser shim, so a change to
 * menuStore / orderStore / authStore / checkout is exercised for real rather
 * than against a JS re-implementation of what the code is supposed to do.
 *
 * Run with: npm test
 */

import assert from 'node:assert/strict'
import { createServer } from 'vite'

// ---------------------------------------------------------------------------
// Browser shim: the stores gate on `typeof window` and persist to localStorage.
// ---------------------------------------------------------------------------
const store = new Map()
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
  clear: () => store.clear(),
  key: (i) => [...store.keys()][i] ?? null,
  get length() {
    return store.size
  },
}
globalThis.window = globalThis
globalThis.addEventListener = () => {}
globalThis.removeEventListener = () => {}
globalThis.document = { body: { style: {} }, createElement: () => ({ style: {} }), addEventListener() {}, removeEventListener() {} }
globalThis.BroadcastChannel = class {
  postMessage() {}
  close() {}
  addEventListener() {}
  removeEventListener() {}
}
// Fake <audio> that records what the alarm tried to play so tests can drive
// the "file missing → siren" fallback by firing onerror themselves.
const audioLog = []
globalThis.Audio = class {
  constructor(src) {
    this.src = src
    this.volume = 1
    this.loop = false
    this.currentTime = 0
    this.paused = true
    this.onended = null
    this.onerror = null
    audioLog.push(this)
  }
  play() {
    this.paused = false
    return Promise.resolve()
  }
  pause() {
    this.paused = true
  }
}
const tick = () => new Promise((r) => setTimeout(r, 0))

// Existing process.env values beat .env files in Vite, and supabase.ts falls
// back to the live project when nothing is set - so point the test run at a
// placeholder that isSupabaseConfigured() rejects. Otherwise every test order
// would be synced into the real orders table.
process.env.VITE_SUPABASE_URL = 'https://placeholder.supabase.co'
process.env.VITE_SUPABASE_ANON_KEY = 'placeholder'
process.env.VITE_FIREBASE_API_KEY = ''

// configFile: false — the app's vite.config.ts warms up the whole client app and
// pre-bundles React at start-up; when that finished mid-run Vite reloaded its module
// graph and the tests ended up talking to two copies of the same store.
const vite = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, watch: null },
  appType: 'custom',
  logLevel: 'error',
  optimizeDeps: { noDiscovery: true, include: [] },
})


const load = (p) => vite.ssrLoadModule(p)
const supabaseMod = await load('/src/services/supabase.ts')
if (supabaseMod.isSupabaseConfigured) throw new Error('Refusing to run: Supabase is configured, tests would write to the live database')
const menuStore = await load('/src/services/menuStore.ts')
const orderStore = await load('/src/services/orderStore.ts')
const authStore = await load('/src/services/authStore.ts')
const driverStore = await load('/src/services/driverStore.ts')
const checkoutModule = await load('/src/services/checkout.ts')
/**
 * Checkout tests run at midday today: the shop's last-orders cut-offs would
 * otherwise make them fail whenever the suite runs in the last minutes before
 * midnight. (Trading-hours tests pass their own times to validateCheckout.)
 */
const middayToday = () => {
  const d = new Date()
  d.setHours(12, 0, 0, 0)
  return d
}
const checkout = {
  ...checkoutModule,
  processCheckout: (payload, now = middayToday()) => checkoutModule.processCheckout(payload, now),
}
const tillStore = await load('/src/services/tillStore.ts')
const timeclock = await load('/src/services/timeclockStore.ts')
const alertBus = await load('/src/services/alertSoundBus.ts')
const orderAlerts = await load('/src/services/orderAlerts.ts')
const deliverySettings = await load('/src/services/deliverySettingsStore.ts')

let passed = 0
let failed = 0
async function test(name, fn) {
  try {
    await fn()
    console.log(`  ✅ ${name}`)
    passed++
  } catch (err) {
    console.error(`  ❌ ${name}\n     ${err.message}`)
    failed++
  }
}
const section = (t) => console.log(`\n${t}`)

const firstSpud = () => menuStore.getProducts().find((p) => p.category === 'SPUDS')
let lineSeq = 0
/** A real CartLine (see hooks/useCart.tsx) with no extras. */
const line = (p, qty = 1) => ({
  lineId: `line-${++lineSeq}`,
  productId: p.id,
  name: p.name,
  base: p.price,
  extras: [],
  sauces: [],
  meal: false,
  image: p.image || '',
  category: p.category,
  qty,
})
const customer = { name: 'Test Customer', phone: '07700 900000', email: 'test@example.com' }

/** Web ordering is off by default (launch mode) — switch it on and open all day for checkout tests. */
const openTheShop = () => {
  deliverySettings.saveDeliverySettings({ isOnlineOrderingEnabled: true })
  const allDay = { openTime: '00:00', closeTime: '23:59', isClosed: false }
  const weeklyHours = Object.fromEntries(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map((d) => [d, { ...allDay }]))
  menuStore.saveStoreSettings({ ...menuStore.getStoreSettings(), weeklyHours })
}
const webPayload = (p, qty = 1, extra = {}) => ({
  fulfilment: 'pickup',
  customer,
  lines: [line(p, qty)],
  subtotal: p.price * qty,
  deliveryFee: 0,
  serviceFee: 49,
  tip: 0,
  discount: 0,
  total: p.price * qty + 49,
  paymentMethod: 'card',
  ...extra,
})

// ---------------------------------------------------------------------------
section('📦 Stock deduction is the single source of truth')

await test('a web order deducts exactly the ordered quantity', () => {
  const p = firstSpud()
  menuStore.adjustProductStock(p.id, 10, 'test', 'seed')
  orderStore.createNewOrder({
    fulfilment: 'pickup',
    customer,
    lines: [line(p, 3)],
    subtotal: p.price * 3,
    deliveryFee: 0,
    serviceFee: 0,
    tip: 0,
    discount: 0,
    total: p.price * 3,
    paymentMethod: 'card',
  })
  assert.equal(menuStore.getProductById(p.id).stockQuantity, 7)
})

await test('a till order deducts stock too and is tagged as TILL', () => {
  const p = firstSpud()
  const before = menuStore.getProductById(p.id).stockQuantity
  const order = orderStore.createManualCounterOrder(
    { fulfilment: 'pickup', customer, lines: [line(p, 2)], paymentMethod: 'cash', paymentStatus: 'paid' },
    'Cashier',
  )
  assert.equal(order.source, 'TILL')
  assert.ok(order.shortId.startsWith('JS-T-'))
  assert.equal(menuStore.getProductById(p.id).stockQuantity, before - 2)
})

await test('stock hitting zero takes the product off sale', () => {
  const p = firstSpud()
  menuStore.adjustProductStock(p.id, 1, 'test', 'seed')
  orderStore.createManualCounterOrder(
    { fulfilment: 'pickup', customer, lines: [line(p, 1)], paymentMethod: 'cash', paymentStatus: 'paid' },
    'Cashier',
  )
  const after = menuStore.getProductById(p.id)
  assert.equal(after.stockQuantity, 0)
  assert.equal(after.available, false)
  assert.equal(menuStore.isProductSoldOut(after, {}), true)
})

// ---------------------------------------------------------------------------
section('🛡️ Cancellations restore stock without undoing a manual 86')

await test('cancelling an order puts the items back', () => {
  const p = firstSpud()
  menuStore.adjustProductStock(p.id, 5, 'test', 'seed')
  const order = orderStore.createManualCounterOrder(
    { fulfilment: 'pickup', customer, lines: [line(p, 2)], paymentMethod: 'cash', paymentStatus: 'paid' },
    'Cashier',
  )
  assert.equal(menuStore.getProductById(p.id).stockQuantity, 3)
  orderStore.cancelOrder(order.id, 'Customer changed mind')
  assert.equal(menuStore.getProductById(p.id).stockQuantity, 5)
})

await test('restock re-enables a product that only went off sale because it ran out', () => {
  const p = firstSpud()
  menuStore.adjustProductStock(p.id, 0, 'test', 'seed')
  assert.equal(menuStore.getProductById(p.id).available, false)
  menuStore.adjustProductStock(p.id, 12, 'test', 'delivery arrived')
  assert.equal(menuStore.getProductById(p.id).available, true)
})

await test("restock does NOT re-enable a product a manager 86'd while stock was still on hand", () => {
  const p = firstSpud()
  menuStore.adjustProductStock(p.id, 8, 'test', 'seed')
  menuStore.saveProduct({ ...menuStore.getProductById(p.id), available: false })
  menuStore.adjustProductStock(p.id, 20, 'test', 'delivery arrived')
  assert.equal(menuStore.getProductById(p.id).available, false, 'manual 86 must survive a restock')
  // and the same for an order cancellation
  menuStore.adjustProductStock(p.id, 8, 'test', 'seed')
  const order = orderStore.createManualCounterOrder(
    { fulfilment: 'pickup', customer, lines: [line(p, 1)], paymentMethod: 'cash', paymentStatus: 'paid' },
    'Cashier',
  )
  menuStore.saveProduct({ ...menuStore.getProductById(p.id), available: false })
  orderStore.cancelOrder(order.id, 'test')
  assert.equal(menuStore.getProductById(p.id).available, false, 'manual 86 must survive a cancellation')
  menuStore.saveProduct({ ...menuStore.getProductById(p.id), available: true })
})

// ---------------------------------------------------------------------------
section('🌐 Channel visibility & online overselling')

await test('in-store-only products are hidden from the storefront and rejected at checkout', async () => {
  openTheShop()
  const p = firstSpud()
  menuStore.saveProduct({ ...menuStore.getProductById(p.id), channelVisibility: 'in_store_only', stockQuantity: 10, available: true })
  assert.ok(!menuStore.getOnlineProducts().some((x) => x.id === p.id), 'should not be listed online')
  assert.equal(menuStore.getOnlineProductById(p.id), undefined, 'direct product page should 404')
  assert.ok(menuStore.getInStoreProducts().some((x) => x.id === p.id), 'still available on the till')
  const res = await checkout.processCheckout({
    fulfilment: 'collection',
    customer,
    lines: [line(p, 1)],
    subtotal: p.price,
    deliveryFee: 0,
    serviceFee: 0,
    tip: 0,
    discount: 0,
    total: p.price,
    paymentMethod: 'card',
  })
  assert.equal(res.ok, false)
  menuStore.saveProduct({ ...menuStore.getProductById(p.id), channelVisibility: 'all' })
})

await test('online-only products never appear on the till grid', () => {
  const p = firstSpud()
  menuStore.saveProduct({ ...menuStore.getProductById(p.id), channelVisibility: 'online_only' })
  assert.ok(!menuStore.getInStoreProducts().some((x) => x.id === p.id))
  assert.ok(menuStore.getOnlineProducts().some((x) => x.id === p.id))
  menuStore.saveProduct({ ...menuStore.getProductById(p.id), channelVisibility: 'all' })
})

await test('online checkout refuses more than is in stock', async () => {
  openTheShop()
  const p = firstSpud()
  menuStore.adjustProductStock(p.id, 2, 'test', 'seed')
  const res = await checkout.processCheckout({
    fulfilment: 'collection',
    customer,
    lines: [line(p, 3)],
    subtotal: p.price * 3,
    deliveryFee: 0,
    serviceFee: 0,
    tip: 0,
    discount: 0,
    total: p.price * 3,
    paymentMethod: 'card',
  })
  assert.equal(res.ok, false)
  assert.match(res.reason, /stock/i)
})

// ---------------------------------------------------------------------------
section('🔐 Roles & manager PIN authorisation')

await test('every staff PIN can reach the till and kitchen (the new roles were locked out before)', () => {
  for (const pin of ['1111', '1234', '3333', '5555', '2468', '8888']) {
    const res = authStore.loginWithPin(pin)
    assert.equal(res.ok, true, `PIN ${pin} should sign in`)
    assert.equal(authStore.hasRole(res.user, authStore.SHOP_FLOOR_ROLES), true, `PIN ${pin} (${res.user.role}) should pass the shop-floor gate`)
    assert.ok(authStore.homePortalForRole(res.user.role), `PIN ${pin} needs a home portal`)
  }
  authStore.logout()
})

await test('manager PIN gate accepts supervisors and above, rejects cashier / kitchen / unknown', () => {
  assert.equal(authStore.verifyManagerPin('5555').ok, true)
  assert.equal(authStore.verifyManagerPin('3333').ok, true)
  assert.equal(authStore.verifyManagerPin('8888').ok, true)
  assert.equal(authStore.verifyManagerPin('1111').ok, false)
  assert.equal(authStore.verifyManagerPin('1234').ok, false)
  assert.equal(authStore.verifyManagerPin('9999').ok, false)
  localStorage.removeItem('just_spuds_pin_lock_v1')
})

await test('five wrong PINs lock every PIN prompt for a while, a right PIN clears it', () => {
  localStorage.removeItem('just_spuds_pin_lock_v1')
  for (let i = 0; i < 5; i++) assert.equal(authStore.loginWithPin('0001').ok, false)
  assert.ok(authStore.getPinLockRemainingMs() > 0, 'locked after 5 failures')
  const locked = authStore.loginWithPin('8888')
  assert.equal(locked.ok, false, 'even the right PIN is refused while locked')
  assert.match(locked.message, /try again/i)
  assert.equal(authStore.verifyManagerPin('5555').ok, false, 'manager prompt shares the lock')
  localStorage.setItem('just_spuds_pin_lock_v1', JSON.stringify({ fails: 5, until: Date.now() - 1 }))
  assert.equal(authStore.loginWithPin('8888').ok, true, 'works again once the lock expires')
  assert.equal(authStore.getPinLockRemainingMs(), 0, 'success clears the counter')
  authStore.logout()
})

await test('the Admin login tab only admits management PINs', () => {
  assert.equal(authStore.loginWithPin('1111', authStore.MANAGEMENT_ROLES).ok, false, 'cashier cannot open the admin console')
  assert.equal(authStore.loginWithPin('5555', authStore.MANAGEMENT_ROLES).ok, true)
  assert.equal(typeof authStore.loginWithCredentials, 'undefined', 'the any-email admin login is gone')
  authStore.logout()
})

// ---------------------------------------------------------------------------
section('🧾 Till shift & Z-report')

await test('online sales taken during an open shift are counted on it', () => {
  tillStore.openTillShift('Cashier', 10000)
  const p = firstSpud()
  menuStore.adjustProductStock(p.id, 10, 'test', 'seed')
  orderStore.createNewOrder({
    fulfilment: 'pickup',
    customer,
    lines: [line(p, 1)],
    subtotal: p.price,
    deliveryFee: 0,
    serviceFee: 0,
    tip: 0,
    discount: 0,
    total: p.price,
    paymentMethod: 'card',
  })
  const shift = tillStore.getCurrentShift()
  assert.equal(shift.onlineOrdersCount, 1)
  assert.equal(shift.onlineOrdersTotal, p.price)
  tillStore.closeTillShift('Cashier', tillStore.EMPTY_DENOMINATIONS, 'test close')
})

await test('cash tender is settled in pence and refuses short payment', () => {
  assert.equal(tillStore.calculateDenominationsTotal({ ...tillStore.EMPTY_DENOMINATIONS, note10: 1, coin2: 2 }), 1400)
})

// ---------------------------------------------------------------------------
section('🍳 Open checks: send to kitchen now, pay at collection')

await test('an open check deducts stock on send, is listed, and settles with a tip', () => {
  const p = firstSpud()
  menuStore.adjustProductStock(p.id, 10, 'test', 'seed')
  const sent = orderStore.createManualCounterOrder(
    { fulfilment: 'pickup', customer, lines: [line(p, 2)], paymentMethod: 'in_store', paymentStatus: 'pending_store' },
    'Cashier',
  )
  assert.equal(menuStore.getProductById(p.id).stockQuantity, 8, 'stock leaves when the ticket is fired')
  assert.ok(orderStore.getOpenTillChecks().some((o) => o.id === sent.id), 'appears in open checks')
  const settled = orderStore.settleOpenOrder(sent.id, { lines: sent.lines, discount: 0, tip: 100, paymentMethod: 'card', actor: 'Cashier' })
  assert.equal(settled.payment.status, 'paid')
  assert.equal(settled.payment.tip, 100)
  assert.equal(settled.payment.total, p.price * 2 + 100)
  assert.ok(!orderStore.getOpenTillChecks().some((o) => o.id === sent.id), 'gone from open checks once paid')
  assert.equal(orderStore.settleOpenOrder(sent.id, { lines: sent.lines, discount: 0, paymentMethod: 'cash', actor: 'x' }), undefined, 'cannot settle twice')
})

await test('items added while settling are deducted once; originals are not deducted again', () => {
  const p = firstSpud()
  menuStore.adjustProductStock(p.id, 10, 'test', 'seed')
  const sent = orderStore.createManualCounterOrder(
    { fulfilment: 'pickup', customer, lines: [line(p, 1)], paymentMethod: 'in_store', paymentStatus: 'pending_store' },
    'Cashier',
  )
  const extra = { ...line(p, 1), lineId: 'extra-line-1' }
  orderStore.settleOpenOrder(sent.id, { lines: [...sent.lines, extra], discount: 0, paymentMethod: 'cash', actor: 'Cashier' })
  assert.equal(menuStore.getProductById(p.id).stockQuantity, 8)
})

await test('voiding a sent line needs a reason, restores stock and re-totals the check', () => {
  const p = firstSpud()
  const drink = menuStore.getProducts().find((x) => x.category === 'COLD_DRINKS')
  menuStore.adjustProductStock(p.id, 10, 'test', 'seed')
  const sent = orderStore.createManualCounterOrder(
    { fulfilment: 'pickup', customer, lines: [line(p, 1), line(drink, 1)], paymentMethod: 'in_store', paymentStatus: 'pending_store' },
    'Cashier',
  )
  const res = orderStore.voidOpenOrderLine(sent.id, sent.lines[0].lineId, 'Customer changed mind', 'Manager')
  assert.equal(res.ok, true)
  assert.equal(res.order.lines.length, 1)
  assert.equal(res.order.payment.total, drink.price)
  assert.equal(menuStore.getProductById(p.id).stockQuantity, 10, 'stock returned')
  const last = orderStore.voidOpenOrderLine(sent.id, res.order.lines[0].lineId, 'x', 'Manager')
  assert.equal(last.ok, false, 'last line cannot be voided - void the check')
  // ...unless the cashier has already rung a replacement onto the check
  const replacement = line(p, 1)
  const swapped = orderStore.voidOpenOrderLine(sent.id, res.order.lines[0].lineId, 'Customer changed mind', 'Manager', [replacement])
  assert.equal(swapped.ok, true, 'swap is allowed when a pending line exists')
  assert.deepEqual(swapped.order.lines.map((l) => l.lineId), [replacement.lineId])
  assert.equal(menuStore.getProductById(p.id).stockQuantity, 9, 'replacement deducted once')
  const settled = orderStore.settleOpenOrder(sent.id, { lines: swapped.order.lines, discount: 0, paymentMethod: 'cash', actor: 'Cashier' })
  assert.equal(menuStore.getProductById(p.id).stockQuantity, 9, 'settle must not deduct the committed replacement again')
  assert.equal(settled.payment.total, p.price)
})

await test('cancelling an open check restores its stock', () => {
  const p = firstSpud()
  menuStore.adjustProductStock(p.id, 5, 'test', 'seed')
  const sent = orderStore.createManualCounterOrder(
    { fulfilment: 'pickup', customer, lines: [line(p, 3)], paymentMethod: 'in_store', paymentStatus: 'pending_store' },
    'Cashier',
  )
  assert.equal(menuStore.getProductById(p.id).stockQuantity, 2)
  orderStore.cancelOrder(sent.id, 'Till void: walked out')
  assert.equal(menuStore.getProductById(p.id).stockQuantity, 5)
  assert.ok(!orderStore.getOpenTillChecks().some((o) => o.id === sent.id))
})

// ---------------------------------------------------------------------------
section('⏱️ Time clock')

await test('clock in / break / clock out produce a timecard with breaks excluded', () => {
  const user = authStore.findUserByPin('1111')
  assert.ok(user, 'cashier PIN resolves without a session')
  assert.equal(authStore.getCurrentUser(), null, 'findUserByPin must not sign anyone in')
  const entry = timeclock.clockIn(user)
  assert.ok(timeclock.getActiveTimeclockEntry(user.id))
  assert.equal(timeclock.clockIn(user).id, entry.id, 'second clock-in is a no-op')
  timeclock.startBreak(user.id)
  assert.equal(timeclock.isOnBreak(timeclock.getActiveTimeclockEntry(user.id)), true)
  timeclock.endBreak(user.id)
  const out = timeclock.clockOut(user.id)
  assert.ok(out.clockOut)
  assert.equal(timeclock.getActiveTimeclockEntry(user.id), undefined)
  const fake = { ...out, clockIn: new Date(Date.now() - 3 * 3600000).toISOString(), clockOut: new Date().toISOString(), breaks: [{ start: new Date(Date.now() - 2 * 3600000).toISOString(), end: new Date(Date.now() - 90 * 60000).toISOString() }] }
  assert.equal(timeclock.formatDuration(timeclock.workedMs(fake)), '2h 30m')
})

// ---------------------------------------------------------------------------
section('🛡️ Web checkout enforces every ordering rule itself')

await test('ordering switched off, or outside trading hours, is refused at the service — not just the button', async () => {
  const p = firstSpud()
  menuStore.adjustProductStock(p.id, 10, 'test', 'seed')
  deliverySettings.saveDeliverySettings({ isOnlineOrderingEnabled: false })
  let res = await checkout.processCheckout(webPayload(p))
  assert.equal(res.ok, false)
  assert.match(res.reason, /unavailable|launching|paused/i)

  openTheShop()
  const closed = { openTime: '11:00', closeTime: '11:30', isClosed: false }
  const weeklyHours = Object.fromEntries(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map((d) => [d, { ...closed }]))
  menuStore.saveStoreSettings({ ...menuStore.getStoreSettings(), weeklyHours })
  const check = checkout.validateCheckout(webPayload(p), new Date(2026, 0, 5, 20, 0)) // 8pm, well past close
  assert.equal(check.ok, false)
  assert.match(check.reason, /closed/i)
  const open = checkout.validateCheckout(webPayload(p), new Date(2026, 0, 5, 11, 5))
  assert.equal(open.ok, true, 'inside hours is fine')
  // Open but past last orders: the customer is told why, not "Kitchen open & baking".
  const late = checkout.validateCheckout(webPayload(p), new Date(2026, 0, 5, 11, 20))
  assert.equal(late.ok, false)
  assert.match(late.reason, /last orders/i)
  openTheShop()
})

await test('pre-orders only offer and accept real slots: not past, not after last orders, not on a closed day', async () => {
  const scheduling = await load('/src/utils/scheduling.ts')
  const p = firstSpud()
  menuStore.adjustProductStock(p.id, 10, 'test', 'seed')
  openTheShop()
  const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
  const weeklyHours = Object.fromEntries(days.map((d) => [d, { openTime: '11:00', closeTime: '22:00', isClosed: false }]))
  weeklyHours.Tuesday = { openTime: '11:00', closeTime: '22:00', isClosed: true }
  menuStore.saveStoreSettings({ ...menuStore.getStoreSettings(), weeklyHours })
  const mondayEvening = new Date(2026, 0, 5, 20, 0) // Mon 5 Jan 2026, 8pm

  // Today: only slots after now + lead time, and pick-up's last slot is 15 min before close.
  assert.deepEqual(scheduling.getScheduleTimes('Today', 'pickup', mondayEvening), ['8:30 PM', '9:00 PM', '9:30 PM'])
  // Delivery stops 30 min before close and needs 40 min lead.
  assert.deepEqual(scheduling.getScheduleTimes('Today', 'delivery', mondayEvening), ['9:00 PM', '9:30 PM'])
  // Tuesday is closed, so it is never offered.
  const dates = scheduling.getScheduleDates('pickup', mondayEvening)
  assert.equal(dates.includes('Tomorrow'), false, 'closed Tuesday is not offered')
  assert.equal(dates[0], 'Today')

  const scheduled = (date, time) => webPayload(p, 1, { isScheduled: true, scheduleDate: date, scheduleTime: time })
  let check = checkout.validateCheckout(scheduled('Today', '12:00 PM'), mondayEvening)
  assert.equal(check.ok, false, 'a slot that has already passed is refused')
  check = checkout.validateCheckout(scheduled('Tomorrow', '1:00 PM'), mondayEvening)
  assert.equal(check.ok, false, 'a closed day is refused')
  assert.match(check.reason, /closed/i)
  check = checkout.validateCheckout(scheduled('Today', '9:00 PM'), mondayEvening)
  assert.equal(check.ok, true, 'a real slot is fine')

  // Orders keep the calendar date, so "Tomorrow" still reads right after midnight.
  assert.ok(scheduling.absoluteScheduleDate('Today', mondayEvening).includes('5 Jan'))
  assert.equal(scheduling.absoluteScheduleDate('Tomorrow', mondayEvening), new Date(2026, 0, 6).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }))
  openTheShop()
})

await test('the first-order voucher works once per customer and staff see repeat use from a cleared browser', async () => {
  openTheShop()
  const p = firstSpud()
  menuStore.adjustProductStock(p.id, 20, 'test', 'seed')
  const code = orderStore.FIRST_ORDER_CODE
  const forget = () => {
    localStorage.removeItem('just_spuds_customer_placed_order_ids_v1')
    localStorage.removeItem('just_spuds_active_order_id')
  }
  const firstTimer = { ...customer, phone: '07700 900123' }
  forget()
  const first = await checkout.processCheckout(webPayload(p, 2, { customer: firstTimer, promoCode: code }))
  assert.equal(first.ok, true, first.reason)
  assert.equal(first.order.payment.promoCode, code, 'the order records which voucher made the discount')
  assert.ok(first.order.payment.discount > 0)
  assert.equal(orderStore.getFirstOrderOfferCheck(first.order).ok, true, 'a genuine first order is not flagged')

  const again = await checkout.processCheckout(webPayload(p, 2, { customer: firstTimer, promoCode: code }))
  assert.equal(again.ok, false, 'the same browser cannot use it twice')
  assert.match(again.reason, /first order/i)

  // Clearing the browser gets past the customer-side check, but staff see it.
  forget()
  const sneaky = await checkout.processCheckout(webPayload(p, 2, { customer: { ...firstTimer, phone: '+44 7700 900123' }, promoCode: code }))
  assert.equal(sneaky.ok, true)
  const flag = orderStore.getFirstOrderOfferCheck(sneaky.order)
  assert.equal(flag.ok, false, 'staff screens flag the repeat (same number, different format)')
  assert.match(flag.message, new RegExp(first.order.shortId))
  forget()
})

await test('the basket is repriced from the live menu: stale prices and smuggled overrides are ignored', async () => {
  openTheShop()
  const p = firstSpud()
  menuStore.adjustProductStock(p.id, 10, 'test', 'seed')
  const cheap = { ...line(p, 2), base: 1, priceOverridePence: 0, priceOverrideReason: 'hacked' }
  const res = await checkout.processCheckout({ ...webPayload(p, 2), lines: [cheap], subtotal: 2, total: 51 })
  assert.equal(res.ok, true)
  assert.equal(res.order.payment.subtotal, p.price * 2, 'subtotal comes from the menu price')
  assert.equal(res.order.payment.total, p.price * 2 + 49)
  assert.equal(res.order.lines[0].priceOverridePence, undefined, 'web lines never carry a price override')
})

await test('a voucher is re-validated at checkout and never applies under its minimum', async () => {
  openTheShop()
  const p = firstSpud()
  menuStore.adjustProductStock(p.id, 10, 'test', 'seed')
  menuStore.savePromoCode({ code: 'BIG20', discountPercent: 20, minOrderPence: 100000, description: 'test', active: true })
  const res = await checkout.processCheckout({ ...webPayload(p), promoCode: 'BIG20', discount: 500, total: p.price + 49 - 500 })
  assert.equal(res.ok, false)
  assert.match(res.reason, /BIG20/)
  menuStore.savePromoCode({ code: 'BIG20', discountPercent: 20, minOrderPence: 0, description: 'test', active: true })
  const ok = await checkout.processCheckout({ ...webPayload(p), promoCode: 'BIG20' })
  assert.equal(ok.ok, true)
  assert.equal(ok.order.payment.discount, Math.round(p.price * 0.2), 'discount is what the voucher says, not what the client sent')
  menuStore.deletePromoCode('BIG20')
})

await test('delivery needs a postcode we cover and the minimum basket', async () => {
  openTheShop()
  const p = firstSpud()
  menuStore.adjustProductStock(p.id, 10, 'test', 'seed')
  const far = await checkout.processCheckout({ ...webPayload(p), fulfilment: 'delivery', customer: { ...customer, streetAddress: '1 High St', postcode: 'SW1A 1AA' } })
  assert.equal(far.ok, false)
  deliverySettings.saveDeliverySettings({ minOrderPence: 100000 })
  const small = await checkout.processCheckout({ ...webPayload(p), fulfilment: 'delivery', customer: { ...customer, streetAddress: '1 High St', postcode: 'HP20 1SN' } })
  assert.equal(small.ok, false)
  assert.match(small.reason, /minimum/i)
  deliverySettings.saveDeliverySettings({ minOrderPence: 1000 })
})

await test('customer verification refuses false names, fake UK phone numbers, partial postcodes and doorless addresses', async () => {
  openTheShop()
  const p = firstSpud()
  menuStore.adjustProductStock(p.id, 10, 'test', 'seed')

  // 1. Fake / gibberish name
  const badName = checkout.validateCheckout({ ...webPayload(p), customer: { ...customer, name: 'asdf' } }, middayToday())
  assert.equal(badName.ok, false, 'gibberish placeholder name refused')

  // 2. Repeated-digit / incomplete UK phone numbers. (A "sequential" number such as
  // 07123 456789 is an ordinary allocated number and is accepted — see the Phase 0 tests.)
  const repPhone = checkout.validateCheckout({ ...webPayload(p), customer: { ...customer, phone: '07777777777' } }, middayToday())
  assert.equal(repPhone.ok, false, 'repeated-digit fake phone number refused')

  const shortPhone = checkout.validateCheckout({ ...webPayload(p), customer: { ...customer, phone: '07890123' } }, middayToday())
  assert.equal(shortPhone.ok, false, 'incomplete UK mobile number refused')

  // 3. Partial postcode ("HP20" without inward code) or fake inward code ("HP20 123")
  const partialPc = checkout.validateCheckout({
    ...webPayload(p, 2),
    fulfilment: 'delivery',
    customer: { ...customer, streetAddress: '14 Oxford Road', postcode: 'HP20' },
  }, middayToday())
  assert.equal(partialPc.ok, false, 'partial postcode without inward code refused')

  const fakeInwardPc = checkout.validateCheckout({
    ...webPayload(p, 2),
    fulfilment: 'delivery',
    customer: { ...customer, streetAddress: '14 Oxford Road', postcode: 'HP20 123' },
  }, middayToday())
  assert.equal(fakeInwardPc.ok, false, 'numeric-only inward postcode refused')

  // 4. Street address without a door/flat number ("Oxford Road") or number without street ("14")
  const noDoorNo = checkout.validateCheckout({
    ...webPayload(p, 2),
    fulfilment: 'delivery',
    customer: { ...customer, streetAddress: 'Oxford Road', postcode: 'HP20 1SN' },
  }, middayToday())
  assert.equal(noDoorNo.ok, false, 'street address missing house/flat number refused')

  const noStreetName = checkout.validateCheckout({
    ...webPayload(p, 2),
    fulfilment: 'delivery',
    customer: { ...customer, streetAddress: '14', postcode: 'HP20 1SN' },
  }, middayToday())
  assert.equal(noStreetName.ok, false, 'door number without street name refused')

  // 5. Real customer details & full Aylesbury address pass cleanly
  const validOrder = checkout.validateCheckout({
    ...webPayload(p, 3),
    fulfilment: 'delivery',
    customer: { name: 'Sarah Mitchell', phone: '07890 482917', email: 'sarah@example.com', streetAddress: '14 Oxford Road', postcode: 'HP19 8EQ' },
  }, middayToday())
  assert.equal(validOrder.ok, true, validOrder.reason || 'valid UK customer details and full Aylesbury address accepted')
})

// ---------------------------------------------------------------------------
section('🔒 Order lifecycle guards')

await test('an order cannot be cancelled twice (stock would come back twice)', () => {
  const p = firstSpud()
  menuStore.adjustProductStock(p.id, 5, 'test', 'seed')
  const o = orderStore.createManualCounterOrder({ fulfilment: 'pickup', customer, lines: [line(p, 2)], paymentMethod: 'cash', paymentStatus: 'paid' }, 'Cashier')
  assert.equal(menuStore.getProductById(p.id).stockQuantity, 3)
  assert.equal(orderStore.cancelOrder(o.id, 'first').ok, true)
  assert.equal(menuStore.getProductById(p.id).stockQuantity, 5)
  assert.equal(orderStore.cancelOrder(o.id, 'again').ok, false)
  assert.equal(menuStore.getProductById(p.id).stockQuantity, 5, 'stock unchanged by the refused second cancel')
  assert.equal(orderStore.updateOrderStatus(o.id, 'accepted'), undefined, 'a cancelled order cannot be revived')
  assert.equal(orderStore.settleOpenOrder(o.id, { lines: o.lines, discount: 0, paymentMethod: 'cash', actor: 'Cashier' }), undefined, 'nor settled')
})

await test('an unpaid till check cannot be completed from the kitchen until it is settled', () => {
  const p = firstSpud()
  menuStore.adjustProductStock(p.id, 5, 'test', 'seed')
  const o = orderStore.createManualCounterOrder({ fulfilment: 'pickup', customer, lines: [line(p, 1)], paymentMethod: 'in_store', paymentStatus: 'pending_store' }, 'Cashier')
  orderStore.updateOrderStatus(o.id, 'baking')
  orderStore.updateOrderStatus(o.id, 'ready_for_pickup')
  assert.match(orderStore.getStatusChangeBlocker(orderStore.getOrderById(o.id), 'collected'), /unpaid/i)
  assert.equal(orderStore.updateOrderStatus(o.id, 'collected'), undefined)
  assert.equal(orderStore.getOrderById(o.id).status, 'ready_for_pickup', 'still waiting')
  orderStore.settleOpenOrder(o.id, { lines: o.lines, discount: 0, paymentMethod: 'cash', actor: 'Cashier' })
  assert.equal(orderStore.updateOrderStatus(o.id, 'collected').status, 'collected', 'completes once paid')
  assert.equal(orderStore.updateOrderStatus(o.id, 'baking'), undefined, 'a completed order is final')
})

await test('refunds: once only, never more than was paid, and a cash refund comes off the drawer', () => {
  const p = firstSpud()
  menuStore.adjustProductStock(p.id, 5, 'test', 'seed')
  tillStore.openTillShift('Manager', 10000)
  const o = orderStore.createManualCounterOrder({ fulfilment: 'pickup', customer, lines: [line(p, 1)], paymentMethod: 'cash', paymentStatus: 'paid' }, 'Cashier')
  tillStore.recordTillSale({ paymentMethod: 'cash', totalPence: o.payment.total, orderId: o.shortId, staffName: 'Cashier' })
  const before = tillStore.getCurrentShift().expectedCash
  assert.equal(orderStore.refundOrder(o.id, o.payment.total + 100, 'too much', 'Manager').ok, false, 'over-refund refused')
  const half = Math.floor(o.payment.total / 2)
  assert.equal(orderStore.refundOrder(o.id, half, 'partial', 'Manager').ok, true)
  assert.equal(tillStore.getCurrentShift().expectedCash, before - half, 'drawer expectation drops')
  assert.equal(tillStore.getCurrentShift().refundsTotal, half)
  const rest = orderStore.refundOrder(o.id, o.payment.total, 'rest', 'Manager')
  assert.equal(rest.ok, false, 'cannot refund more than what is left')
  assert.equal(orderStore.refundOrder(o.id, o.payment.total - half, 'rest', 'Manager').ok, true)
  assert.equal(orderStore.getOrderById(o.id).payment.status, 'refunded')
  assert.equal(orderStore.refundOrder(o.id, 1, 'again', 'Manager').ok, false, 'fully refunded orders are done')
  tillStore.closeTillShift('Manager', { ...tillStore.EMPTY_DENOMINATIONS })
})

// ---------------------------------------------------------------------------
section('🧮 EPOS till: counter prices, end-of-day report, held tickets')

const EXTRAS_KEY = 'just_spuds_dynamic_extras_v1'

await test('spud toppings move to the counter price list once, and owner prices stick', async () => {
  const menu = await load('/src/data/menu.ts')
  const old = [
    { id: 'beans', label: 'Heinz Baked Beans', price: 150 },
    { id: 'coleslaw', label: 'Homemade Slaw', price: 150 },
    { id: 'cheese', label: 'Mature Cheddar', price: 175 },
    { id: 'three-cheese', label: 'Signature 3-Cheese Blend', price: 200 },
    { id: 'crispy-onions', label: 'Crispy Fried Onions', price: 100 },
  ]
  const { list, changed } = menu.migrateSpudExtras(old)
  assert.equal(changed, true)
  const price = (l, id) => l.find((o) => o.id === id)?.price
  assert.deepEqual(
    ['beans', 'coleslaw', 'three-cheese', 'crispy-onions', 'pulled-chicken', 'chilli', 'tuna'].map((id) => price(list, id)),
    [100, 100, 150, 50, 150, 200, 150],
    'EPOS counter prices, plus the chicken / chilli / tuna toppings',
  )
  assert.equal(price(list, 'cheese'), 175, 'a price the owner already changed is left alone')
  assert.equal(menu.migrateSpudExtras(list).changed, false, 'runs once')
  const later = list.map((o) => (o.id === 'beans' ? { ...o, price: 150 } : o))
  assert.equal(price(menu.migrateSpudExtras(later).list, 'beans'), 150, 'an owner price set afterwards is never reverted')

  // A device still holding the old list charges counter prices at once.
  localStorage.setItem(EXTRAS_KEY, JSON.stringify(old))
  assert.equal(menu.optionPrice('beans', 'SPUDS'), 100)
  assert.equal(menuStore.getExtras().find((o) => o.id === 'tuna').price, 150)
  menuStore.saveExtra({ id: 'beans', label: 'Heinz Baked Beans', price: 120 })
  assert.equal(menuStore.getExtras().find((o) => o.id === 'beans').price, 120, 'saved through the admin editor and kept')
  localStorage.setItem(EXTRAS_KEY, JSON.stringify(menu.SPUD_EXTRAS))
})

await test('the end-of-day report has every EPOS section, built from the till’s own sales', async () => {
  const eod = await load('/src/services/endOfDayReport.ts')
  const spud = menuStore.getProductById('spud-just-a')
  const drink = menuStore.getProducts().find((p) => p.category === 'COLD_DRINKS')
  menuStore.adjustProductStock(spud.id, 50, 'test', 'seed')
  menuStore.adjustProductStock(drink.id, 50, 'test', 'seed')
  tillStore.openTillShift('Sunny', 3000)

  // Chloe: Just A Spud + beans + cheese, made a meal, paid cash.
  const spudLine = { ...line(spud, 1), extras: ['beans', 'cheese'], meal: true, mealDrink: 'cold-coca-cola', mealSnack: 'snack-ready-salted' }
  const o1 = orderStore.createManualCounterOrder({ fulfilment: 'pickup', customerName: 'A', customerPhone: '', lines: [spudLine], paymentMethod: 'cash', paymentStatus: 'paid' }, 'Chloe')
  assert.equal(o1.payment.total, spud.price + 100 + 100 + 195)
  tillStore.recordTillSale({ paymentMethod: 'cash', totalPence: o1.payment.total, orderId: o1.shortId, orderUuid: o1.id, staffName: 'Chloe' })

  // Sunny: two drinks, 30p off, £1 tip; £2 cash and the rest on card.
  const drinksTotal = drink.price * 2 - 30 + 100
  const o2 = orderStore.createManualCounterOrder(
    {
      fulfilment: 'pickup',
      customerName: 'B',
      customerPhone: '',
      lines: [line(drink, 2)],
      paymentMethod: 'split',
      paymentStatus: 'paid',
      discount: 30,
      tip: 100,
      splitDetails: [
        { method: 'cash', amount: 200 },
        { method: 'card', amount: drinksTotal - 200 },
      ],
    },
    'Sunny',
  )
  assert.equal(o2.payment.takenBy, 'Sunny')
  tillStore.recordTillSale({ paymentMethod: 'split', totalPence: drinksTotal, discountPence: 30, orderId: o2.shortId, orderUuid: o2.id, staffName: 'Sunny', splitCashPence: 200, splitCardPence: drinksTotal - 200, tipPence: 100 })

  tillStore.recordCashFloatAdjustment('pay_out', 250, 'Milk', 'Sunny', 'petty')
  tillStore.recordCashFloatAdjustment('pay_in', 400, 'Tips paid to team', 'Sunny', 'tip_out')
  tillStore.recordCashFloatAdjustment('pay_in', 1000, 'Coins from the bank', 'Sunny', 'float')
  tillStore.recordTillVoid({ kind: 'line', staff: 'Chloe', approvedBy: 'Sunny', item: '1x Coke', qty: 1, value: 150, reason: 'Wrong item rung up' })
  assert.equal(orderStore.refundOrder(o1.id, 100, 'Cold food', 'Sunny', 'cash').ok, true)

  const expected = 3000 + o1.payment.total + 200 - 250 - 400 + 1000 - 100
  assert.equal(tillStore.getCurrentShift().expectedCash, expected, 'a tip-out always comes out of the drawer, even if asked as a pay-in')
  const counted = expected - 10
  const denoms = { ...tillStore.EMPTY_DENOMINATIONS, coin1p: counted }
  const { closedShift } = tillStore.closeTillShift('Sunny', denoms, 'test close', {
    countedCard: drinksTotal - 200,
    buildReport: (closed) => eod.buildEndOfDayReport({ shift: closed, orders: orderStore.getStoredOrders(), products: menuStore.getProducts(), vatRegistered: false }),
  })
  const r = closedShift.report
  assert.ok(r, 'the report is frozen on the closed shift')
  assert.equal(r.kind, 'Z')
  assert.equal(r.basis, 'sales')
  assert.equal(r.sales.transactions, 2)
  assert.equal(r.sales.items, 3)
  assert.equal(r.sales.discount, 30)
  assert.equal(r.sales.total, o1.payment.total + drink.price * 2 - 30)
  assert.equal(r.sales.tips, 100)

  const row = (rows, key) => rows.find((x) => x.key === key)
  assert.equal(row(r.byProduct, `product:${spud.id}`).total, spud.price)
  assert.equal(row(r.byProduct, 'topping:beans').total, 100, 'toppings are their own lines, like EPOS')
  assert.equal(row(r.byProduct, 'meal-deal').label, 'Make It A Meal')
  assert.equal(row(r.byProduct, `product:${drink.id}`).qty, 2)
  assert.equal(row(r.byProduct, `product:${drink.id}`).discount, 30)
  assert.equal(row(r.byCategory, 'TOPPINGS').total, 200)
  assert.equal(r.byCategory.reduce((n, x) => n + x.total, 0), r.sales.total, 'categories add up to sales')
  assert.equal(row(r.wetDry, 'wet').total, drink.price * 2 - 30)
  assert.equal(row(r.wetDry, 'dry').total, o1.payment.total)
  assert.deepEqual(
    r.byEmployee.map((e) => [e.label, e.transactions, e.total, e.tips]).sort(),
    [
      ['Chloe', 1, o1.payment.total, 0],
      ['Sunny', 1, drink.price * 2 - 30, 100],
    ],
  )

  assert.equal(r.drawer.float, 3000)
  assert.equal(r.drawer.petty, 250)
  assert.equal(r.drawer.tipOuts, 400)
  assert.equal(r.drawer.floatAdjust, 1000)
  assert.equal(r.drawer.cashRefunds, 100)
  assert.equal(r.drawer.expected, expected)
  assert.equal(r.drawer.counted, counted)
  assert.equal(r.drawer.variance, -10)
  const card = r.tenders.find((t) => t.key === 'card')
  assert.equal(card.taken, drinksTotal - 200)
  assert.equal(card.variance, 0, 'card machine total matches the till')
  assert.equal(r.tenders.find((t) => t.key === 'cash').taken, o1.payment.total + 200 - 100)
  assert.equal(r.refunds.length, 1)
  assert.equal(r.refunds[0].method, 'cash')
  assert.equal(r.refunds[0].reason, 'Cold food')
  assert.equal(r.voids.length, 1)
  assert.equal(r.tax.length, 1)
  assert.match(r.tax[0].label, /not registered/)
  assert.equal(r.sales.tax, 0)

  const vatReport = eod.buildEndOfDayReport({ shift: closedShift, orders: orderStore.getStoredOrders(), products: menuStore.getProducts(), vatRegistered: true })
  const vat20 = (gross) => Math.round((gross * 20) / 120)
  assert.equal(vatReport.sales.tax, vat20(o1.payment.total) + vat20(drink.price * 2 - 30), 'VAT on what was paid, after the discount')
  assert.ok(tillStore.getPastZReports().some((s) => s.id === closedShift.id && s.report), 'the closed day keeps its report')
})

await test('a website pickup is paid on the till before the kitchen can complete it', () => {
  const p = firstSpud()
  menuStore.adjustProductStock(p.id, 50, 'test', 'seed')
  const web = orderStore.createNewOrder({ fulfilment: 'pickup', customer, lines: [line(p, 1)], subtotal: p.price, deliveryFee: 0, serviceFee: 0, tip: 0, discount: 0, total: p.price, paymentMethod: 'in_store' })
  assert.equal(web.payment.status, 'pending_store')
  assert.ok(orderStore.getOpenTillChecks().some((o) => o.id === web.id), 'waiting under Orders › Open on the till')
  ;['accepted', 'baking', 'ready_for_pickup'].forEach((s) => orderStore.updateOrderStatus(web.id, s))
  assert.match(orderStore.getStatusChangeBlocker(orderStore.getOrderById(web.id), 'collected'), /unpaid/i)
  orderStore.settleOpenOrder(web.id, { lines: web.lines, discount: 0, paymentMethod: 'card', actor: 'Chloe' })
  assert.equal(orderStore.getOrderById(web.id).payment.takenBy, 'Chloe')
  assert.equal(orderStore.updateOrderStatus(web.id, 'collected').status, 'collected')

  const tomorrow = new Date()
  tomorrow.setDate(tomorrow.getDate() + 1)
  const label = tomorrow.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
  assert.equal(orderStore.isForLaterDay({ isScheduled: true, scheduleDate: label }), true, 'a pre-order for tomorrow does not block closing today')
  assert.equal(orderStore.isForLaterDay({ isScheduled: false }), false)
})

await test('held tickets survive a reload and are recalled once only', async () => {
  const held = await load('/src/services/heldTickets.ts')
  const t = held.holdTicket({ customer: 'Bob', lines: [line(firstSpud(), 1)], type: 'takeaway', heldBy: 'Chloe' })
  assert.ok(JSON.parse(localStorage.getItem('just_spuds_till_held_tickets_v1')).some((x) => x.id === t.id), 'kept in storage, not page memory')
  assert.equal(held.takeHeldTicket(t.id).customer, 'Bob')
  assert.equal(held.takeHeldTicket(t.id), undefined, 'a second till tab cannot recall it again')
})

await test('quick cash buttons: exact, next pound, round notes', async () => {
  const pay = await load('/src/components/pos/PaymentScreen.tsx')
  assert.deepEqual(pay.quickCashOptions(695), [695, 700, 1000, 2000, 5000])
  assert.deepEqual(pay.quickCashOptions(2000), [2000, 5000])
  assert.deepEqual(pay.quickCashOptions(0), [])
})

await test('staff screens show names, not ids; till bookkeeping stays out of the allergen box', async () => {
  const lt = await load('/src/utils/lineText.ts')
  assert.equal(lt.extrasText({ extras: ['beans', 'beans', 'cheese'], category: 'SPUDS' }), '2× Heinz Baked Beans, Mature Cheddar')
  assert.equal(lt.saucesText({ sauces: ['spud-special'] }), 'House Spud Special')
  assert.equal(lt.mealText({ meal: true, mealDrink: 'cold-coca-cola', mealSnack: 'snack-ready-salted' }), 'Coca Cola 330ml Can + Walkers Ready Salted Crisps')
  assert.equal(lt.modifierText({ name: 'Butter', type: 'no' }), 'NO Butter')
  const notes = await load('/src/utils/kitchenNotes.ts')
  const parsed = notes.parseKitchenNotes('[TILL: Front counter] TAKEAWAY • Cashier: Chloe • Discount: 10% — Regulars • No onions')
  assert.equal(parsed.note, 'No onions')
})

// ---------------------------------------------------------------------------
section('🧾 VAT follows each product’s rate')

await test('0% cold takeaway, 20% hot food, eat-in all standard, tips outside VAT, discount spread by value', async () => {
  const vat = await load('/src/services/vat.ts')
  const products = menuStore.getProducts()
  const hot = products.find((p) => p.category === 'SPUDS')
  const cold = products.find((p) => p.category === 'SALADS')
  menuStore.saveProduct({ ...menuStore.getProductById(hot.id), vatRate: 20, price: 600 })
  menuStore.saveProduct({ ...menuStore.getProductById(cold.id), vatRate: 0, price: 400 })
  const hotLine = { ...line(menuStore.getProductById(hot.id), 1) }
  const coldLine = { ...line(menuStore.getProductById(cold.id), 1) }

  const takeaway = vat.computeVat({ lines: [hotLine, coldLine] })
  assert.equal(takeaway.vat, 100, '£6.00 at 20% contains £1.00; the cold item none')
  assert.deepEqual(takeaway.bands.map((b) => [b.rate, b.gross]), [[20, 600], [0, 400]])

  const eatIn = vat.computeVat({ lines: [hotLine, coldLine], eatIn: true })
  assert.equal(eatIn.vat, Math.round((1000 * 20) / 120), 'eaten in, the salad is standard-rated too')

  const discounted = vat.computeVat({ lines: [hotLine, coldLine], discount: 100 })
  assert.equal(discounted.bands.find((b) => b.rate === 20).gross, 540, '£1 off spread 60/40 by value')

  const order = orderStore.createManualCounterOrder(
    { fulfilment: 'pickup', customer, lines: [hotLine, coldLine], paymentMethod: 'card', paymentStatus: 'paid', tip: 200 },
    'Cashier',
  )
  assert.equal(vat.orderVat(order).vat, 100, 'the £2 tip carries no VAT')
  const settings = menuStore.getStoreSettings()
  assert.equal(orderStore.generateZReport([order]).vatStandardAmount, 0, 'no VAT on the report without a VAT number')
  menuStore.saveStoreSettings({ ...settings, vatNumber: 'GB000000000' })
  const z = orderStore.generateZReport([{ ...order, status: 'collected' }])
  menuStore.saveStoreSettings(settings)
  assert.equal(z.vatStandardAmount, 100)
  assert.deepEqual(z.vatBands.map((b) => b.rate), [20, 0])
})

// ---------------------------------------------------------------------------
section('🎫 Kitchen ticket notes')

await test('till bookkeeping is split from real instructions; buzzer / table stay loud', async () => {
  const notes = await load('/src/utils/kitchenNotes.ts')
  const parsed = notes.parseKitchenNotes('[TILL] [🔔 BUZZER #12] [POS TILL #01] TAKEAWAY • OPEN CHECK • Cashier: Chloe • No onions, nut allergy')
  assert.deepEqual(parsed.callouts, ['BUZZER #12'])
  assert.ok(parsed.meta.includes('TAKEAWAY') && parsed.meta.includes('OPEN CHECK') && parsed.meta.some((m) => /Cashier/.test(m)))
  assert.ok(!parsed.meta.includes('TILL'), 'the source badge already says TILL')
  assert.equal(parsed.note, 'No onions, nut allergy')
  assert.equal(notes.parseKitchenNotes('[TILL ORDER]').note, '', 'a bare till stamp is not an allergen alert')
  assert.equal(notes.parseKitchenNotes('Extra crispy please').note, 'Extra crispy please')
})

// ---------------------------------------------------------------------------
section('📊 Admin analytics are real numbers, never placeholders')

await test('an empty period reports zeros and no prep time, not seeded demo figures', () => {
  const a = orderStore.getDetailedBusinessAnalytics([], 'today')
  assert.equal(a.grossRevenue, 0)
  assert.equal(a.aovPence, 0)
  assert.equal(a.avgPrepTimeMins, null)
  assert.equal(a.deliveryPercent + a.pickupPercent, 0)
  assert.ok(a.hourlyRush.every((h) => h.count === 0), 'heatmap has no invented rush hours')
  assert.ok(a.dailyRevenue.every((d) => d.revenue === 0 && d.count === 0), '7-day trend is empty, not random')
  assert.deepEqual(a.topProducts, [])
  assert.deepEqual(a.topToppings, [])
})

await test('prep time is measured from placed → ready on the ticket timeline', () => {
  const p = firstSpud()
  menuStore.adjustProductStock(p.id, 50, 'test', 'seed')
  const placedAt = new Date(Date.now() - 12 * 60000)
  const readyAt = new Date()
  const stamp = (d) => d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  const order = {
    ...orderStore.createManualCounterOrder(
      { fulfilment: 'pickup', customerName: customer.name, customerPhone: customer.phone, customerEmail: customer.email, lines: [line(p, 1)], paymentMethod: 'cash', paymentStatus: 'paid' },
      'Cashier',
    ),
    createdAt: placedAt.toISOString(),
    status: 'collected',
  }
  order.timeline = [
    { status: 'placed', timestamp: stamp(placedAt), title: 'Placed', description: '' },
    { status: 'ready_for_pickup', timestamp: stamp(readyAt), title: 'Ready', description: '' },
  ]
  // '7days' rather than 'today' so a run that straddles midnight still sees the order
  const a = orderStore.getDetailedBusinessAnalytics([order], '7days')
  assert.equal(a.completedCount, 1)
  assert.ok(a.avgPrepTimeMins >= 11 && a.avgPrepTimeMins <= 13, `prep time ${a.avgPrepTimeMins}m`)
  assert.equal(a.aovPence, order.payment.total)
  assert.equal(a.topProducts[0].name, p.name)
  assert.equal(a.crmCustomers.length, 1, 'a named customer appears in the CRM once')
  const cancelled = { ...order, status: 'cancelled' }
  assert.equal(orderStore.getDetailedBusinessAnalytics([cancelled], '7days').dailyRevenue.reduce((s, d) => s + d.revenue, 0), 0, 'cancelled orders are not takings')
})

// ---------------------------------------------------------------------------
section('🔔 New online order alarm')

const webOrder = () => {
  const p = firstSpud()
  menuStore.adjustProductStock(p.id, 50, 'test', 'seed')
  return orderStore.createNewOrder({
    fulfilment: 'pickup',
    customer,
    lines: [line(p, 1)],
    subtotal: p.price,
    deliveryFee: 0,
    serviceFee: 0,
    tip: 0,
    discount: 0,
    total: p.price,
    paymentMethod: 'card',
  })
}
const settle = () => {
  // every pending web order from earlier tests gets acknowledged so only the
  // order under test can ring
  orderStore.getStoredOrders().forEach((o) => alertBus.dismissOrderAlert(o.id))
}
// The bus keeps one <audio> per URL, so "what is playing" is the newest element.
const currentAudio = () => audioLog[audioLog.length - 1]

await test('a placed web order rings the alarm until it is accepted', async () => {
  settle()
  const order = webOrder()
  orderAlerts.reconcileOrderAlerts(orderStore.getStoredOrders())
  await tick()
  assert.deepEqual(alertBus.getActiveAlerts().map((a) => a.orderId), [order.id])
  assert.equal(alertBus.getAlertSoundState().sounding, true, 'alarm is sounding')
  assert.equal(currentAudio()?.src, '/sounds/new-order.mp3', 'store sound file tried first')
  assert.equal(currentAudio().paused, false)

  orderStore.updateOrderStatus(order.id, 'accepted')
  orderAlerts.reconcileOrderAlerts(orderStore.getStoredOrders())
  assert.deepEqual(alertBus.getActiveAlerts(), [], 'accepted order drops off the queue')
  assert.equal(alertBus.getAlertSoundState().sounding, false, 'alarm stops')
  assert.equal(currentAudio().paused, true)
})

await test('a silenced order stays silent through later order updates and reloads', () => {
  settle()
  const order = webOrder()
  orderAlerts.reconcileOrderAlerts(orderStore.getStoredOrders())
  assert.equal(alertBus.getActiveAlerts().length, 1)
  alertBus.dismissOrderAlert(order.id)
  assert.equal(alertBus.getAlertSoundState().sounding, false)
  // the next order-store tick (any status change anywhere) must not re-raise it
  orderAlerts.reconcileOrderAlerts(orderStore.getStoredOrders())
  assert.deepEqual(alertBus.getActiveAlerts(), [])
  assert.equal(alertBus.isOrderAlertAcknowledged(order.id), true)
  assert.ok(JSON.parse(localStorage.getItem('just_spuds_alert_acked_v1')).includes(order.id), 'acknowledgement persisted')
  assert.equal(orderStore.getOrderById(order.id).status, 'placed', 'silencing does not accept')
})

await test('till, phone and counter orders never ring the online alarm', () => {
  settle()
  const p = firstSpud()
  orderStore.createManualCounterOrder({ fulfilment: 'pickup', customer, lines: [line(p, 1)], paymentMethod: 'cash', paymentStatus: 'paid' }, 'Cashier')
  orderStore.createManualCounterOrder({ fulfilment: 'pickup', customer, lines: [line(p, 1)], paymentMethod: 'in_store', paymentStatus: 'pending_store', source: 'PHONE' }, 'Cashier')
  orderAlerts.reconcileOrderAlerts(orderStore.getStoredOrders())
  assert.deepEqual(alertBus.getActiveAlerts(), [])
  assert.equal(alertBus.getAlertSoundState().sounding, false)
})

await test('the watcher picks up a new web order from the order store by itself', async () => {
  settle()
  const stop = orderAlerts.startOnlineOrderAlertWatcher()
  try {
    const order = webOrder()
    await tick()
    assert.deepEqual(alertBus.getActiveAlerts().map((a) => a.orderId), [order.id])
    orderStore.cancelOrder(order.id, 'test')
    assert.deepEqual(alertBus.getActiveAlerts(), [], 'cancelled elsewhere → alert gone')
  } finally {
    stop()
  }
})

await test('a missing sound file falls back to the built-in siren; a custom upload takes priority', async () => {
  settle()
  alertBus.setAlertSoundConfig({ source: 'default' })
  const order = webOrder()
  orderAlerts.reconcileOrderAlerts(orderStore.getStoredOrders())
  await tick()
  // pretend none of the store files exist
  for (let i = 0; i < 3; i++) {
    const el = currentAudio()
    assert.equal(el.src, alertBus.DEFAULT_SOUND_URLS[i])
    el.onerror()
  }
  assert.equal(alertBus.getAlertSoundState().engine, 'synth', 'siren takes over')
  assert.equal(alertBus.getAlertSoundState().sounding, true)

  alertBus.setAlertSoundConfig({ source: 'custom', customName: 'bell.mp3', customDataUrl: 'data:audio/mpeg;base64,AAAA', volume: 0.5 })
  await tick()
  const custom = currentAudio()
  assert.equal(custom.src, 'data:audio/mpeg;base64,AAAA', 'custom sound is what plays')
  assert.equal(custom.volume, 0.5)
  assert.equal(JSON.parse(localStorage.getItem('just_spuds_alert_sound_v1')).customName, 'bell.mp3')
  alertBus.clearCustomAlertSound()
  assert.equal(alertBus.getAlertSoundConfig().source, 'default')
  alertBus.dismissOrderAlert(order.id)
})

await test('the till "Online order siren" switch mutes and un-mutes the alarm', async () => {
  settle()
  const order = webOrder()
  orderAlerts.reconcileOrderAlerts(orderStore.getStoredOrders())
  await tick()
  assert.equal(alertBus.getAlertSoundState().sounding, true)
  tillStore.updateTillSettings({ soundAlerts: false }, 'Manager')
  assert.equal(alertBus.getAlertSoundState().sounding, false, 'muted')
  assert.equal(alertBus.getActiveAlerts().length, 1, 'the order still needs accepting')
  tillStore.updateTillSettings({ soundAlerts: true }, 'Manager')
  await tick()
  assert.equal(alertBus.getAlertSoundState().sounding, true, 'rings again while the order is still waiting')
  alertBus.dismissOrderAlert(order.id)
})

// ---------------------------------------------------------------------------
section('☁️ Cross-device sync (in-memory server standing in for Supabase)')

const cloud = await load('/src/services/cloudSync.ts')
const { createMemoryBackend } = await load('/src/services/sync/backend.ts')
const roster = await load('/src/services/staffRoster.ts')
const blacklist = await load('/src/services/blacklistStore.ts')
const audit = await load('/src/services/auditStore.ts')
const orderRows = await load('/src/services/supabaseOrderSync.ts')
const mem = createMemoryBackend()
const DOC = (n) => `just_spuds::doc::${n}`
let clockAhead = 1
/** A timestamp later than anything this device has written — "another device, just now". */
const later = () => new Date(Date.now() + 60_000 + clockAhead++ * 1000).toISOString()
const remoteDoc = (name, data) => {
  const at = later()
  return { key: DOC(name), value: { data, at, by: 'dev-other' }, updatedAt: at }
}
/** Another device writes to the server: stored there, and pushed live to subscribers. */
const serverPut = (row) => {
  mem.kv.set(row.key, row)
  mem.emitKv(row)
}
const serverOrder = (o) => {
  mem.orders.set(o.id, o)
  mem.emitOrder(o)
}
localStorage.removeItem('just_spuds_pin_lock_v1')

await test('a manager device seeds the menu, settings, staff list and stock on first sync', async () => {
  assert.equal(authStore.loginWithPin('5555').ok, true)
  await cloud.startCloudSync({ backend: mem, timers: false })
  for (const name of ['menu.products', 'menu.promos', 'store.settings', 'delivery.settings', 'staff.roster', 'drivers', 'kitchen.pause']) {
    // kitchen.pause only exists once someone pauses; everything else is seeded
    if (name === 'kitchen.pause') continue
    assert.ok(mem.kv.has(DOC(name)), `${name} published`)
  }
  const products = mem.kv.get(DOC('menu.products')).value.data
  assert.ok(products.length > 0)
  assert.ok(products.every((p) => p.stockQuantity === undefined), 'stock never rides in the menu document')
  assert.ok(mem.stock.size >= products.length, 'every product has a shared stock count')
  const rosterDoc = mem.kv.get(DOC('staff.roster')).value.data
  assert.ok(!JSON.stringify(rosterDoc).includes('"5555"'), 'no plaintext PINs leave the device')
  assert.equal(cloud.getSyncStatus().state, 'synced')
})

await test('the online-ordering switch and kitchen pause travel both ways', async () => {
  deliverySettings.saveDeliverySettings({ isOnlineOrderingEnabled: true })
  orderStore.setKitchenPause({ isPaused: true, reasonCode: 'rush_capacity', reasonText: 'Rush', resumeAt: 'manual' })
  await cloud.syncNow()
  assert.equal(mem.kv.get(DOC('delivery.settings')).value.data.isOnlineOrderingEnabled, true, 'published')
  assert.equal(mem.kv.get(DOC('kitchen.pause')).value.data.isPaused, true)
  // the owner switches it off from home
  const current = mem.kv.get(DOC('delivery.settings')).value.data
  mem.kv.set(DOC('delivery.settings'), remoteDoc('delivery.settings', { ...current, isOnlineOrderingEnabled: false }))
  mem.kv.set(DOC('kitchen.pause'), remoteDoc('kitchen.pause', { isPaused: false, reasonCode: 'rush_capacity', reasonText: '' }))
  await cloud.syncNow()
  assert.equal(deliverySettings.getDeliverySettings().isOnlineOrderingEnabled, false)
  assert.equal(orderStore.getKitchenPauseState().isPaused, false)
})

await test('a price change made on another device lands instantly and keeps this device’s stock count', () => {
  const p = firstSpud()
  const stockBefore = menuStore.getProductById(p.id).stockQuantity
  let notified = 0
  const unsub = menuStore.subscribeMenu(() => notified++)
  const remote = mem.kv.get(DOC('menu.products')).value.data.map((x) => (x.id === p.id ? { ...x, price: 999 } : x))
  serverPut(remoteDoc('menu.products', remote))
  unsub()
  assert.equal(menuStore.getProductById(p.id).price, 999)
  assert.equal(menuStore.getProductById(p.id).stockQuantity, stockBefore)
  assert.ok(notified > 0, 'open screens re-render')
})

await test('stock moves by delta: a sale here and one on another till both count', async () => {
  const p = firstSpud()
  menuStore.adjustProductStock(p.id, 10, 'test', 'seed')
  await cloud.syncNow()
  assert.equal(mem.stock.get(p.id).qty, 10)
  mem.stock.set(p.id, { id: p.id, qty: 7 }) // the other till sold 3; this device has not heard yet
  orderStore.createManualCounterOrder({ fulfilment: 'pickup', customer, lines: [line(p, 2)], paymentMethod: 'cash', paymentStatus: 'paid' }, 'Cashier')
  assert.equal(menuStore.getProductById(p.id).stockQuantity, 8)
  await cloud.syncNow()
  assert.equal(mem.stock.get(p.id).qty, 5, '10 − 3 − 2')
  assert.equal(menuStore.getProductById(p.id).stockQuantity, 5)
})

let offlineOrder
await test('an order taken while offline waits in the outbox and uploads when the network returns', async () => {
  const p = firstSpud()
  mem.state.fail = true
  offlineOrder = orderStore.createManualCounterOrder({ fulfilment: 'pickup', customer, lines: [line(p, 1)], paymentMethod: 'cash', paymentStatus: 'paid' }, 'Cashier')
  assert.equal(await cloud.syncNow(), false)
  assert.ok(!mem.orders.has(offlineOrder.id))
  assert.ok(JSON.parse(localStorage.getItem('just_spuds_order_outbox_v1')).includes(offlineOrder.id), 'kept in the outbox')
  assert.equal(cloud.getSyncStatus().state, 'offline')
  assert.ok(cloud.getSyncStatus().pending > 0)
  mem.state.fail = false
  assert.equal(await cloud.syncNow(), true)
  assert.ok(mem.orders.has(offlineOrder.id), 'uploaded once back online')
  assert.ok(!JSON.parse(localStorage.getItem('just_spuds_order_outbox_v1')).includes(offlineOrder.id))
})

await test('the newer copy of an order wins; a late, stale echo cannot undo it', () => {
  const remote = { ...mem.orders.get(offlineOrder.id), status: 'baking', updatedAt: later() }
  serverOrder(remote)
  assert.equal(orderStore.getOrderById(offlineOrder.id).status, 'baking')
  mem.emitOrder({ ...remote, status: 'accepted', updatedAt: new Date(Date.now() - 3600_000).toISOString() })
  assert.equal(orderStore.getOrderById(offlineOrder.id).status, 'baking')
})

await test('void reasons, manager overrides, schedule and the test flag survive the orders table', () => {
  const o = {
    ...offlineOrder,
    adminNotes: [{ id: 'n1', timestamp: new Date().toISOString(), author: 'Manager', note: 'Voided 1x Coke' }],
    manualOverrides: [{ id: 'm1', overriddenAt: new Date().toISOString(), overriddenBy: 'Manager', reason: 'x', changesSummary: 'y' }],
    scheduleDate: 'Today',
    scheduleTime: '1:00 PM',
    isTest: true,
    deliveryDetails: { deliveryPin: '4821' },
  }
  const back = orderRows.rowToOrder(orderRows.orderToRow(o))
  assert.deepEqual(back.adminNotes, o.adminNotes)
  assert.deepEqual(back.manualOverrides, o.manualOverrides)
  assert.equal(back.scheduleDate, 'Today')
  assert.equal(back.isTest, true)
  assert.deepEqual(back.deliveryDetails, { deliveryPin: '4821' }, 'packing key never leaks into the order')
})

await test('web orders from customer phones count on the open till shift exactly once', () => {
  tillStore.openTillShift('Manager', 0)
  const before = tillStore.getCurrentShift().onlineOrdersTotal
  const now = new Date().toISOString()
  const web = {
    id: 'ord-remote-web-1', shortId: 'JS-W-11111', source: 'WEBSITE', createdAt: now, updatedAt: now, status: 'placed',
    fulfilment: 'pickup', customer, lines: [], timeline: [], estimatedDeliveryTime: '', etaMinutes: 15,
    payment: { method: 'card', status: 'paid', subtotal: 1234, deliveryFee: 0, serviceFee: 0, tip: 0, discount: 0, total: 1234 },
  }
  serverOrder(web)
  serverOrder({ ...web, status: 'accepted', updatedAt: later() })
  assert.equal(tillStore.getCurrentShift().onlineOrdersTotal - before, 1234)
})

await test('training orders never touch stock, the shift or the reports', () => {
  const ids = ['spud-great-british', 'panini-chicken-bacon']
  const stockBefore = ids.map((id) => menuStore.getProductById(id)?.stockQuantity)
  const shiftBefore = tillStore.getCurrentShift().onlineOrdersTotal
  const sims = orderStore.injectSimulatedRushOrders()
  assert.ok(sims.every((o) => o.isTest))
  assert.deepEqual(ids.map((id) => menuStore.getProductById(id)?.stockQuantity), stockBefore)
  assert.equal(tillStore.getCurrentShift().onlineOrdersTotal, shiftBefore)
  const done = sims.map((o) => ({ ...o, status: 'collected' }))
  assert.equal(orderStore.getDetailedBusinessAnalytics(done, '7days').completedCount, 0)
  assert.equal(orderStore.generateZReport(done).orderCount, 0)
  tillStore.closeTillShift('Manager', { ...tillStore.EMPTY_DENOMINATIONS })
})

await test('a Z-report closed on the till appears in the admin history on another device', () => {
  const now = new Date().toISOString()
  const shift = {
    id: 'shift-remote-1', shiftNumber: 7, status: 'closed', openedAt: now, closedAt: now, openedBy: 'Chloe', startingFloat: 10000,
    expectedCash: 12000, cashSalesTotal: 2000, cardSalesTotal: 0, onlineOrdersTotal: 0, totalDiscountGiven: 0, refundsTotal: 0,
    inStoreOrdersCount: 3, onlineOrdersCount: 0, movements: [], updatedAt: now,
  }
  serverPut({ key: 'just_spuds::rec::shifts::shift-remote-1', value: shift, updatedAt: now })
  assert.ok(tillStore.getPastZReports().some((s) => s.id === 'shift-remote-1'))
  assert.notEqual(tillStore.getCurrentShift()?.id, 'shift-remote-1', 'another till’s shift is never rung up on here')
})

await test('a PIN change reaches every device and ends sessions opened with the old PIN', async () => {
  const res = roster.setStaffPin('usr-cashier-1', '482913', 'Manager')
  assert.equal(res.ok, true, res.message)
  await cloud.syncNow()
  const published = mem.kv.get(DOC('staff.roster')).value.data
  assert.equal(published.members.find((m) => m.id === 'usr-cashier-1').defaultPin, false)
  assert.equal(authStore.loginWithPin('1111').ok, false, 'old PIN dead')
  assert.equal(authStore.loginWithPin('482913').ok, true, 'new PIN works')
  // someone changes the cashier's PIN on another device → this session ends
  const changed = {
    ...published,
    members: published.members.map((m) => (m.id === 'usr-cashier-1' ? { ...m, pinHash: roster.hashPin('736150', published.salt) } : m)),
  }
  serverPut(remoteDoc('staff.roster', changed))
  assert.equal(authStore.getCurrentUser(), null, 'signed out on this device')
  assert.equal(authStore.loginWithPin('736150').ok, true)
  assert.equal(roster.validateNewPin('1234', undefined).ok, false, 'starter / sequential PINs refused')
  localStorage.removeItem('just_spuds_pin_lock_v1')
})

await test('a fresh browser refuses the published starter PINs until it has checked the server', async () => {
  authStore.logout()
  localStorage.removeItem('just_spuds_sync_last_pull_v1')
  const meta = JSON.parse(localStorage.getItem('just_spuds_sync_meta_v1'))
  delete meta['staff.roster']
  localStorage.setItem('just_spuds_sync_meta_v1', JSON.stringify(meta))
  const blocked = authStore.loginWithPin('3333') // supervisor still on the starter PIN
  assert.equal(blocked.ok, false)
  assert.match(blocked.message, /checking/i)
  await cloud.syncNow()
  assert.equal(authStore.loginWithPin('3333').ok, true, 'fine once the real staff list is known')
})

await test('a customer device publishes nothing and keeps only its own orders', async () => {
  const p = firstSpud()
  authStore.logout()
  localStorage.removeItem('just_spuds_staff_device_v1')
  localStorage.removeItem('just_spuds_customer_placed_order_ids_v1')
  localStorage.removeItem('just_spuds_active_order_id')
  const settingsAt = mem.kv.get(DOC('delivery.settings')).value.at
  deliverySettings.saveDeliverySettings({ deliveryFeePence: 1 }) // a curious customer in devtools
  const mine = orderStore.createNewOrder({
    fulfilment: 'pickup', customer, lines: [line(p, 1)], subtotal: p.price, deliveryFee: 0, serviceFee: 0, tip: 0, discount: 0, total: p.price, paymentMethod: 'card',
  })
  await cloud.syncNow({ fullOrders: true })
  assert.equal(mem.kv.get(DOC('delivery.settings')).value.at, settingsAt, 'settings untouched on the server')
  assert.ok(mem.orders.has(mine.id), 'its own order uploads')
  const local = orderStore.getStoredOrders()
  assert.ok(local.length >= 1 && local.every((o) => o.id === mine.id), 'nobody else’s order (names, phones, addresses) stays on a customer phone')
})

await test('staff screens flag a web order priced below the real menu (tampered browser)', () => {
  const p = firstSpud()
  const honest = { ...line(p, 2) }
  const cheap = { ...line(p, 2), base: 1 }
  const order = (l, subtotal) => ({
    id: 'x', shortId: 'JS-W-1', source: 'WEBSITE', fulfilment: 'pickup', lines: [l],
    payment: { subtotal, deliveryFee: 0, serviceFee: 49, tip: 0, discount: 0, total: subtotal + 49 },
  })
  assert.equal(orderStore.getPriceCheck(order(honest, p.price * 2)).ok, true)
  const bad = orderStore.getPriceCheck(order(cheap, 2))
  assert.equal(bad.ok, false)
  assert.equal(bad.expected, p.price * 2)
  assert.match(bad.message, /menu/i)
  assert.equal(orderStore.getPriceCheck({ ...order(cheap, 2), source: 'TILL' }).ok, true, 'till prices (incl. overrides) are the till’s business')
})

await test('a blocked number is refused on a customer phone that only holds hashes', async () => {
  assert.equal(authStore.loginWithPin('736150').ok, true)
  blacklist.blacklistPhone('07700 900555', 'Prank orders', 'Manager')
  await cloud.syncNow()
  assert.ok(mem.kv.has('just_spuds::priv::blacklist'), 'full list: staff only')
  const hashes = mem.kv.get(DOC('blacklist.hashes')).value.data
  assert.ok(hashes.length >= 1 && !JSON.stringify(hashes).includes('900555'), 'public copy has no phone numbers')
  localStorage.removeItem('just_spuds_blacklist_v1') // as on a customer phone
  assert.equal(blacklist.isPhoneBlacklisted('+44 7700 900555').blacklisted, true)
})

// --- Two devices changing the same order, full storage, lost pairing ---------

const storageSpace = await load('/src/services/sync/storageSpace.ts')
const serverAuth = await load('/src/services/serverAuthState.ts')
const outboxIds = () => JSON.parse(localStorage.getItem('just_spuds_order_outbox_v1') || '[]')
const sell = (over = {}) =>
  orderStore.createManualCounterOrder(
    { fulfilment: 'pickup', customer, lines: [line(firstSpud(), 1), line(firstSpud(), 2)], paymentMethod: 'cash', paymentStatus: 'pending_store', ...over },
    'Cashier',
  )
/** Runs `fn` while localStorage refuses the writes `refuse(key, value, used)` picks, like a full browser. */
async function withFullStorage(refuse, fn) {
  const real = localStorage.setItem
  localStorage.setItem = (k, v) => {
    const used = [...store].reduce((n, [key, val]) => n + (key === k ? 0 : key.length + val.length), 0)
    if (refuse(k, String(v), used)) throw Object.assign(new Error('The quota has been exceeded.'), { name: 'QuotaExceededError' })
    real(k, v)
  }
  const { error, warn } = console
  console.error = console.warn = () => {}
  try {
    await fn()
  } finally {
    localStorage.setItem = real
    Object.assign(console, { error, warn })
  }
}

await test('a kitchen screen that was offline does not undo a payment taken on the till', async () => {
  assert.equal(authStore.loginWithPin('736150').ok, true)
  const o = sell()
  await cloud.syncNow()
  mem.state.fail = true
  orderStore.updateOrderStatus(o.id, 'baking')
  orderStore.toggleOrderLineChecked(o.id, o.lines[0].lineId)
  // meanwhile the till takes the money and voids nothing; this screen hears nothing of it
  const server = mem.orders.get(o.id)
  mem.orders.set(o.id, { ...server, payment: { ...server.payment, status: 'paid', paidAt: later(), takenBy: 'Till' }, updatedAt: later() })
  mem.state.fail = false
  assert.equal(await cloud.syncNow(), true)
  for (const copy of [mem.orders.get(o.id), orderStore.getOrderById(o.id)]) {
    assert.equal(copy.payment.status, 'paid', 'payment kept')
    assert.equal(copy.status, 'baking', 'kitchen progress kept')
    assert.deepEqual(copy.checkedLineIds, [o.lines[0].lineId])
  }
})

await test('a line voided on the till stays voided when an offline kitchen screen ticks its items', async () => {
  const o = sell()
  await cloud.syncNow()
  mem.state.fail = true
  orderStore.toggleOrderLineChecked(o.id, o.lines[1].lineId)
  const server = mem.orders.get(o.id)
  mem.orders.set(o.id, { ...server, lines: [server.lines[1]], payment: { ...server.payment, subtotal: 5, total: 5 }, updatedAt: later() })
  mem.state.fail = false
  await cloud.syncNow()
  const copy = mem.orders.get(o.id)
  assert.equal(copy.lines.length, 1, 'void kept')
  assert.equal(copy.payment.total, 5)
  assert.deepEqual(copy.checkedLineIds, [o.lines[1].lineId])
})

await test('a payment taken while the till was offline joins the kitchen’s newer progress', async () => {
  const o = sell()
  await cloud.syncNow()
  mem.state.fail = true
  assert.ok(orderStore.settleOpenOrder(o.id, { lines: o.lines, discount: 0, paymentMethod: 'cash', actor: 'Cashier' }))
  mem.orders.set(o.id, { ...mem.orders.get(o.id), status: 'ready_for_pickup', updatedAt: later() })
  mem.state.fail = false
  await cloud.syncNow()
  assert.equal(mem.orders.get(o.id).payment.status, 'paid')
  assert.equal(mem.orders.get(o.id).status, 'ready_for_pickup')
  assert.equal(orderStore.getOrderById(o.id).status, 'ready_for_pickup')
})

await test('a newer "unpaid" copy cannot wipe a payment taken here, but a manager’s fix can', async () => {
  const o = sell()
  await cloud.syncNow()
  orderStore.settleOpenOrder(o.id, { lines: o.lines, discount: 0, paymentMethod: 'card', actor: 'Cashier' })
  await cloud.syncNow()
  const paid = mem.orders.get(o.id)
  assert.equal(paid.payment.status, 'paid')
  // a screen still on the old version sends its stale copy
  serverOrder({ ...paid, status: 'baking', payment: { ...paid.payment, status: 'pending_store', paidAt: undefined }, updatedAt: later() })
  assert.equal(orderStore.getOrderById(o.id).payment.status, 'paid')
  assert.equal(orderStore.getOrderById(o.id).status, 'baking')
  await cloud.syncNow()
  assert.equal(mem.orders.get(o.id).payment.status, 'paid', 'put right on the server too')
  const now = mem.orders.get(o.id)
  serverOrder({
    ...now,
    payment: { ...now.payment, status: 'pending_store' },
    manualOverrides: [{ id: 'ovr-fix', overriddenAt: later(), overriddenBy: 'Manager', reason: 'Card declined', changesSummary: 'unpaid' }],
    updatedAt: new Date(Date.parse(now.updatedAt) + 1000).toISOString(),
  })
  assert.equal(orderStore.getOrderById(o.id).payment.status, 'pending_store')
})

await test('a tablet with a slow clock still gets its change through', async () => {
  const o = sell()
  await cloud.syncNow()
  const ahead = new Date(Date.now() + 3600_000).toISOString().replace('Z', '123+00:00') // as the database writes it
  serverOrder({ ...mem.orders.get(o.id), updatedAt: ahead })
  orderStore.updateOrderStatus(o.id, 'baking')
  assert.ok(Date.parse(orderStore.getOrderById(o.id).updatedAt) > Date.parse(ahead))
  await cloud.syncNow()
  assert.equal(mem.orders.get(o.id).status, 'baking')
})

await test('a menu edit made offline does not bring old prices back', async () => {
  const [a, b] = menuStore.getProducts().filter((p) => p.category === 'SPUDS')
  mem.state.fail = true
  menuStore.saveProduct({ ...menuStore.getProductById(b.id), price: b.price + 11 })
  const env = mem.kv.get(DOC('menu.products')).value
  mem.kv.set(DOC('menu.products'), remoteDoc('menu.products', env.data.map((p) => (p.id === a.id ? { ...p, price: a.price + 7 } : p))))
  mem.state.fail = false
  await cloud.syncNow()
  await cloud.syncNow()
  const published = mem.kv.get(DOC('menu.products')).value.data
  const priceOf = (list, id) => list.find((p) => p.id === id).price
  for (const list of [published, menuStore.getProducts()]) {
    assert.equal(priceOf(list, a.id), a.price + 7, 'the other device’s price stands')
    assert.equal(priceOf(list, b.id), b.price + 11, 'this device’s edit is added')
  }
})

await test('a full till drops its oldest finished orders and still takes the sale', async () => {
  tillStore.openTillShift('Manager', 0)
  const DAY = 86400_000
  const past = (i, over = {}) => ({
    id: `ord-old-${i}`, shortId: `JS-W-O${i}`, source: 'WEBSITE', createdAt: new Date(Date.now() - 40 * DAY + i * 60_000).toISOString(),
    updatedAt: new Date(Date.now() - 40 * DAY + i * 60_000).toISOString(), status: 'collected', fulfilment: 'pickup', customer, lines: [], timeline: [],
    estimatedDeliveryTime: '', etaMinutes: 0, kitchenNotes: 'x'.repeat(5000),
    payment: { method: 'card', status: 'paid', subtotal: 1000, deliveryFee: 0, serviceFee: 0, tip: 0, discount: 0, total: 1000 }, ...over,
  })
  const unpaid = past(0, { id: 'ord-old-unpaid', status: 'ready_for_pickup', payment: { ...past(0).payment, status: 'pending_store' } })
  const history = Array.from({ length: 400 }, (_, i) => past(i + 1))
  localStorage.setItem('just_spuds_orders_v1', JSON.stringify([...orderStore.getStoredOrders(), unpaid, ...history]))
  const limit = [...store].reduce((n, [k, v]) => n + k.length + v.length, 0) + 200
  let o
  await withFullStorage((k, v, used) => used + k.length + v.length > limit, async () => {
    o = sell({ paymentStatus: 'paid' })
    assert.ok(orderStore.getOrderById(o.id), 'stored')
    assert.ok(outboxIds().includes(o.id), 'queued for upload')
    assert.equal(storageSpace.isStorageFull(), false)
  })
  const kept = new Set(orderStore.getStoredOrders().map((x) => x.id))
  assert.ok(!kept.has('ord-old-1'), 'oldest finished order dropped')
  assert.ok(kept.has('ord-old-400'), 'newer history kept')
  assert.ok(kept.has('ord-old-unpaid'), 'money still to take')
  // The server still has the dropped ones; a full download must not bring them back, nor add old web orders to this shift.
  ;[history[0], past(0, { id: 'ord-older-web', createdAt: new Date(Date.now() - 3 * DAY).toISOString() })].forEach((x) => mem.orders.set(x.id, x))
  const before = tillStore.getCurrentShift().onlineOrdersTotal
  await cloud.syncNow({ fullOrders: true })
  assert.ok(mem.orders.has(o.id))
  assert.equal(orderStore.getOrderById('ord-old-1'), undefined)
  assert.ok(orderStore.getOrderById('ord-older-web'), 'recent history does arrive')
  assert.equal(tillStore.getCurrentShift().onlineOrdersTotal, before, 'an order from before the shift is not its takings')
})

await test('a sale or payment that cannot be saved or queued is refused before stock and takings change', async () => {
  const open = sell()
  const stock = () => menuStore.getProductById(firstSpud().id).stockQuantity
  const before = { stock: stock(), orders: orderStore.getStoredOrders().length, outbox: outboxIds() }
  const notSaved = { name: 'OrderNotSavedError' }
  for (const key of ['just_spuds_orders_v1', 'just_spuds_order_outbox_v1']) {
    await cloud.syncNow()
    before.outbox = outboxIds()
    await withFullStorage((k) => k === key, async () => {
      assert.throws(() => sell({ paymentStatus: 'paid' }), notSaved, key)
      assert.throws(() => orderStore.settleOpenOrder(open.id, { lines: open.lines, discount: 0, paymentMethod: 'cash', actor: 'Cashier' }), notSaved)
      assert.equal(orderStore.cancelOrder(open.id, 'test').ok, false)
    })
    assert.equal(storageSpace.isStorageFull(), true, 'staff screens can warn')
    assert.equal(stock(), before.stock, 'stock untouched')
    assert.equal(orderStore.getStoredOrders().length, before.orders)
    assert.deepEqual(outboxIds(), before.outbox)
    assert.equal(orderStore.getOrderById(open.id).payment.status, 'pending_store')
    assert.ok(orderStore.settleOpenOrder(sell().id, { lines: open.lines, discount: 0, paymentMethod: 'cash', actor: 'Cashier' }), 'works again once there is room')
    assert.equal(storageSpace.isStorageFull(), false)
    before.stock = stock()
    before.orders = orderStore.getStoredOrders().length
  }
})

await test('the till says when it cannot be closed, then closes; old shifts keep their report but not the sales log', async () => {
  const shift = tillStore.getCurrentShift()
  tillStore.recordTillSale({ orderId: 'JS-T-1', totalPence: 500, paymentMethod: 'cash', staffName: 'Cashier' })
  await withFullStorage((k) => k === 'just_spuds_till_past_shifts_v1', async () => {
    assert.throws(() => tillStore.closeTillShift('Manager', { ...tillStore.EMPTY_DENOMINATIONS }), /not closed/i)
  })
  assert.equal(tillStore.getCurrentShift().id, shift.id, 'still open')
  const { closedShift: closed } = tillStore.closeTillShift('Manager', { ...tillStore.EMPTY_DENOMINATIONS }, '', { buildReport: () => ({ title: 'frozen' }) })
  await cloud.syncNow()
  assert.ok(closed.sales.length > 0)
  // four days later
  const old = new Date(Date.now() - 4 * 86400_000).toISOString()
  const key = 'just_spuds_till_past_shifts_v1'
  localStorage.setItem(key, JSON.stringify(JSON.parse(localStorage.getItem(key)).map((s) => (s.id === closed.id ? { ...s, shiftNumber: 250, openedAt: old, closedAt: old } : s))))
  tillStore.reloadTillFromStorage()
  const next = tillStore.openTillShift('Manager', 0)
  assert.equal(next.shiftNumber, 251, 'numbers carry on from the highest, not from how many are kept')
  tillStore.closeTillShift('Manager', { ...tillStore.EMPTY_DENOMINATIONS })
  const slim = JSON.parse(localStorage.getItem(key)).find((s) => s.id === closed.id)
  assert.equal(slim.sales, undefined)
  assert.deepEqual(slim.report, { title: 'frozen' }, 'frozen report kept')
  assert.equal(slim.cashSalesTotal, closed.cashSalesTotal)
  await cloud.syncNow()
})

await test('unpaired till: sales wait here, web orders are found again, and late ones are never placed', async () => {
  const shopOrders = new Map()
  const saves = []
  let lookups = true
  mem.state.rpc = async (fn, args) => {
    if (fn === 'jsp_auth_status') return { ok: true, data: { enabled: true, orders: true } }
    if (fn === 'jsp_track_lookup') {
      if (!lookups) return { ok: true, data: { ok: false, error: 'rate' } }
      const row = shopOrders.get(args.p_ref)
      return { ok: true, data: row ? { ok: true, id: row.id, token: `key-${row.id}` } : { ok: false, error: 'not_found' } }
    }
    if (fn === 'jsp_customer_order_save') {
      saves.push(args.p_row.id)
      if (shopOrders.has(args.p_row.id) && !args.p_token) return { ok: true, data: { ok: false, error: 'forbidden', message: 'Not your order.' } }
      shopOrders.set(args.p_row.id, args.p_row)
      return { ok: true, data: { ok: true, token: `key-${args.p_row.id}` } }
    }
    return { ok: false, kind: 'network', message: 'not part of this test' }
  }
  try {
    serverAuth.setServerAuthMode('server')
    serverAuth.setOrdersServer()
    const p = firstSpud()
    const web = () =>
      orderStore.createNewOrder({ fulfilment: 'pickup', customer, lines: [line(p, 1)], subtotal: p.price, deliveryFee: 0, serviceFee: 0, tip: 0, discount: 0, total: p.price })
    const age = (id, mins) => {
      const at = new Date(Date.now() - mins * 60_000).toISOString()
      localStorage.setItem('just_spuds_orders_v1', JSON.stringify(orderStore.getStoredOrders().map((o) => (o.id === id ? { ...o, createdAt: at } : o))))
    }

    // a till sale on a device that lost its pairing
    const sale = sell({ paymentStatus: 'paid' })
    await cloud.syncNow()
    assert.ok(outboxIds().includes(sale.id), 'kept until the till is paired again')
    assert.ok(!saves.includes(sale.id), 'never offered to the server as a customer’s order')
    assert.equal(orderStore.getOrderById(sale.id).status, 'accepted')
    assert.equal(cloud.getSyncStatus().unpaired, true)

    // the shop received this one, but the answer got lost on the way back
    const lost = web()
    shopOrders.set(lost.id, orderRows.orderToRow(lost))
    assert.equal(cloud.isOrderUploadPending(lost.id), true)
    await cloud.syncNow()
    assert.equal(orderStore.getOrderById(lost.id).status, 'placed', 'not shown as refused')
    assert.equal(cloud.isOrderUploadPending(lost.id), false)

    // an ASAP order that was stuck on the phone for an hour
    const late = web()
    age(late.id, 60)
    lookups = false
    await cloud.syncNow()
    assert.ok(outboxIds().includes(late.id), 'no decision while the shop cannot say whether it has it')
    lookups = true
    await cloud.syncNow()
    assert.ok(!shopOrders.has(late.id), 'not cooked an hour too late')
    assert.equal(orderStore.getOrderById(late.id).status, 'cancelled')

    // cancelled before it ever left the phone
    const unsent = web()
    const res = await orderStore.cancelUnsentOrder(unsent.id, 'Changed my mind')
    assert.equal(res.ok, true, res.message)
    await cloud.syncNow()
    assert.ok(!shopOrders.has(unsent.id))
    assert.ok(!outboxIds().includes(unsent.id))

    // losing the pairing with unsent sales keeps them; with nothing to lose, customer details go
    serverAuth.setDevicePairing('test-device', { id: 'd1', name: 'Till', role: 'till' })
    serverAuth.clearDevicePairing()
    assert.ok(orderStore.getOrderById(sale.id), 'unsent sale kept')
    localStorage.setItem('just_spuds_order_outbox_v1', '[]')
    localStorage.setItem('just_spuds_record_outbox_v1', '[]')
    serverAuth.setDevicePairing('test-device', { id: 'd1', name: 'Till', role: 'till' })
    serverAuth.clearDevicePairing()
    assert.equal(orderStore.getStoredOrders().length, 0)
  } finally {
    mem.state.rpc = null
    serverAuth.resetServerAuthState()
    serverAuth.setServerAuthMode('legacy')
  }
})

await test('drivers’ names, phones and plates move from the public list to paired devices only', async () => {
  mem.state.rpc = async (fn, args) => {
    if (fn === 'jsp_auth_status') return { ok: true, data: { enabled: true, orders: false } }
    if (fn === 'jsp_device_status') return { ok: true, data: { paired: true } }
    if (args.p_device !== 'test-device') return { ok: false, kind: 'denied', message: 'not paired' }
    if (fn === 'jsp_sync_list') return { ok: true, data: (await mem.listKv(args.p_prefix)).map((r) => ({ store_id: r.key, settings: r.value, updated_at: r.updatedAt })) }
    if (fn === 'jsp_sync_put') return { ok: true, data: await mem.putKv(args.p_rows.map((r) => ({ key: r.store_id, value: r.settings, updatedAt: r.updated_at }))) }
    return { ok: false, kind: 'network', message: 'not part of this test' }
  }
  try {
    const names = driverStore.getDrivers().map((d) => d.id)
    assert.ok(names.length > 0 && mem.kv.get(DOC('drivers')).value.data.length > 0)
    serverAuth.setServerAuthMode('server')
    serverAuth.setDevicePairing('test-device', { id: 'd1', name: 'Till', role: 'till' })
    for (let i = 0; i < 3; i++) await cloud.syncNow()
    const shared = mem.kv.get('just_spuds::priv::drivers').value.data
    assert.deepEqual(shared.map((d) => d.id), names)
    assert.ok(shared.every((d) => !('pin' in d) && !('pinHash' in d)), 'no PIN data')
    assert.deepEqual(mem.kv.get(DOC('drivers')).value.data, [], 'nothing left for the public')
    assert.deepEqual(driverStore.getDrivers().map((d) => d.id), names, 'this device still has them')
  } finally {
    mem.state.rpc = null
    serverAuth.resetServerAuthState()
    serverAuth.setServerAuthMode('legacy')
  }
})

await test('"Start trading fresh" clears pre-launch orders, shifts and audit entries on every device', async () => {
  assert.equal(authStore.loginWithPin('736150').ok, true)
  await cloud.syncNow({ fullOrders: true })
  assert.ok(orderStore.getStoredOrders().length > 0)
  const res = await cloud.startFresh('Manager')
  assert.equal(res.ok, true, res.message)
  const at = cloud.getEpochAt()
  assert.equal(orderStore.getStoredOrders().length, 0)
  assert.ok(!tillStore.getPastZReports().some((s) => s.openedAt < at), 'old Z-reports gone')
  assert.ok(audit.getAuditLogs().every((l) => l.timestamp >= at))
  await cloud.syncNow({ fullOrders: true })
  assert.equal(orderStore.getStoredOrders().length, 0, 'old orders are not downloaded again')
  // a new sale after the reset syncs normally
  const p = firstSpud()
  const fresh = orderStore.createManualCounterOrder({ fulfilment: 'pickup', customer, lines: [line(p, 1)], paymentMethod: 'cash', paymentStatus: 'paid' }, 'Cashier')
  await cloud.syncNow()
  assert.ok(mem.orders.has(fresh.id))
  // another device resets again: this device follows
  const epoch2 = { id: 'ep-other', at: later(), by: 'Owner' }
  serverPut({ key: DOC('system.epoch'), value: { data: epoch2, at: epoch2.at, by: 'dev-other' }, updatedAt: epoch2.at })
  assert.equal(cloud.getEpoch().id, 'ep-other')
  assert.equal(orderStore.getStoredOrders().length, 0)
})

cloud.stopCloudSync()

// ---------------------------------------------------------------------------
section('🏭 Industrial KDS & Kitchen Workflow Engine')
// ---------------------------------------------------------------------------

const lineText = await load('/src/utils/lineText.ts')
const supaSync = await load('/src/services/supabaseOrderSync.ts')

await test('getKDSColumnBucket maps every active and dispatch status so no order ever vanishes from KDS', () => {
  assert.equal(orderStore.getKDSColumnBucket('placed'), 'new')
  assert.equal(orderStore.getKDSColumnBucket('accepted'), 'cooking')
  assert.equal(orderStore.getKDSColumnBucket('baking'), 'cooking')
  assert.equal(orderStore.getKDSColumnBucket('quality_check'), 'cooking')
  assert.equal(orderStore.getKDSColumnBucket('ready_for_pickup'), 'dispatch')
  assert.equal(orderStore.getKDSColumnBucket('ready_for_delivery'), 'dispatch')
  assert.equal(orderStore.getKDSColumnBucket('driver_assigned'), 'dispatch')
  assert.equal(orderStore.getKDSColumnBucket('driver_arrived_at_store'), 'dispatch')
  assert.equal(orderStore.getKDSColumnBucket('order_collected'), 'dispatch')
  assert.equal(orderStore.getKDSColumnBucket('out_for_delivery'), 'dispatch')
  assert.equal(orderStore.getKDSColumnBucket('failed_delivery'), 'dispatch')
  assert.equal(orderStore.getKDSColumnBucket('collected'), 'completed')
  assert.equal(orderStore.getKDSColumnBucket('delivered'), 'completed')
  assert.equal(orderStore.getKDSColumnBucket('cancelled'), 'other')
})

await test('stationForLine routes online and till items deterministically to their kitchen station', () => {
  const spudProduct = menuStore.getProducts().find((p) => p.category === 'SPUDS')
  const wrapProduct = menuStore.getProducts().find((p) => p.category === 'WRAPS')
  const baguetteProduct = menuStore.getProducts().find((p) => p.category === 'BAGUETTES')
  const drinkProduct = menuStore.getProducts().find((p) => p.category === 'DRINKS')

  assert.equal(lineText.stationForLine(line(spudProduct, 1)), 'spuds')
  if (wrapProduct) assert.equal(lineText.stationForLine(line(wrapProduct, 1)), 'grill')
  if (baguetteProduct) assert.equal(lineText.stationForLine(line(baguetteProduct, 1)), 'pass')
  if (drinkProduct) assert.equal(lineText.stationForLine(line(drinkProduct, 1)), 'drinks')
  // Explicit station override takes precedence
  assert.equal(lineText.stationForLine({ ...line(spudProduct, 1), station: 'grill' }), 'grill')
})

await test('toggleOrderLineChecked checks/unchecks items and survives Supabase row round-trip cleanly', () => {
  const p = firstSpud()
  const l1 = line(p, 1)
  const l2 = line(p, 2)
  const ord = orderStore.createManualCounterOrder(
    { fulfilment: 'pickup', customer, lines: [l1, l2], paymentMethod: 'cash', paymentStatus: 'paid' },
    'Cashier'
  )

  const afterCheck1 = orderStore.toggleOrderLineChecked(ord.id, l1.lineId)
  assert.deepEqual(afterCheck1.checkedLineIds, [l1.lineId])

  // Round-trip through Supabase row conversion
  const row = supaSync.orderToRow(afterCheck1)
  const unpacked = supaSync.rowToOrder(row)
  assert.deepEqual(unpacked.checkedLineIds, [l1.lineId])
  assert.equal(unpacked.deliveryDetails, undefined, 'pickup order should not leak _x into deliveryDetails')

  // Uncheck the item
  const afterUncheck1 = orderStore.toggleOrderLineChecked(ord.id, l1.lineId)
  assert.deepEqual(afterUncheck1.checkedLineIds, [])
})

await test('recallCompletedOrder restores a bumped order back to the pass while updateOrderStatus remains guarded', () => {
  const p = firstSpud()
  const ord = orderStore.createManualCounterOrder(
    { fulfilment: 'pickup', customer, lines: [line(p, 1)], paymentMethod: 'cash', paymentStatus: 'paid' },
    'Cashier'
  )
  orderStore.updateOrderStatus(ord.id, 'collected', undefined, 'Cashier')
  assert.equal(orderStore.getOrderById(ord.id).status, 'collected')

  // Normal updateOrderStatus still blocks accidental mutation of completed orders
  orderStore.updateOrderStatus(ord.id, 'preparing', undefined, 'Cashier')
  assert.equal(orderStore.getOrderById(ord.id).status, 'collected')

  // Explicit KDS recall brings it back to ready_for_pickup
  const recalled = orderStore.recallCompletedOrder(ord.id, 'Kitchen Expo')
  assert.equal(recalled.status, 'ready_for_pickup')
  assert.equal(orderStore.getOrderById(ord.id).status, 'ready_for_pickup')
})

await test('getOrderPrepTiming holds scheduled pre-orders until prep window opens and alerts when due/late', () => {
  const p = firstSpud()
  const baseNow = new Date('2026-10-27T12:00:00.000Z').getTime()
  const dueInTwoHours = new Date(baseNow + 120 * 60000).toISOString()

  const preOrder = {
    id: 'pre-1',
    shortId: 'JS-PRE-1',
    createdAt: new Date(baseNow - 30 * 60000).toISOString(), // placed 30m ago
    fulfilment: 'pickup',
    status: 'accepted',
    isScheduled: true,
    scheduledFor: dueInTwoHours,
    customer,
    lines: [line(p, 1)],
    payment: { method: 'card', status: 'paid', subtotal: p.price, deliveryFee: 0, serviceFee: 0, tip: 0, discount: 0, total: p.price },
    timeline: [],
    etaMinutes: 20,
  }

  // 2 hours before slot -> HOLD (not overdue even though placed 30m ago!)
  const holdTiming = orderStore.getOrderPrepTiming(preOrder, baseNow)
  assert.equal(holdTiming.isScheduledHold, true)
  assert.equal(holdTiming.isOverdue, false)
  assert.equal(holdTiming.isWarn, false)
  assert.match(holdTiming.badgeLabel, /HOLD/i)

  // 15 minutes before pickup slot (inside 20m pickup prep window) -> PREP NOW
  const insideWindowNow = new Date(dueInTwoHours).getTime() - 15 * 60000
  const fireTiming = orderStore.getOrderPrepTiming(preOrder, insideWindowNow)
  assert.equal(fireTiming.isScheduledHold, false)
  assert.equal(fireTiming.isWarn, true)
  assert.equal(fireTiming.isOverdue, false)
  assert.match(fireTiming.badgeLabel, /PREP NOW/i)

  // 3 minutes past scheduled slot -> LATE
  const pastDueNow = new Date(dueInTwoHours).getTime() + 3 * 60000
  const lateTiming = orderStore.getOrderPrepTiming(preOrder, pastDueNow)
  assert.equal(lateTiming.isOverdue, true)
  assert.match(lateTiming.badgeLabel, /LATE/i)
})

// ---------------------------------------------------------------------------
section('🛡️ Store Hardware Lock & Admin Vault Security')
// ---------------------------------------------------------------------------

const terminalLock = await load('/src/services/terminalLockStore.ts')

await test('DevTools localStorage tampering to fake SUPER_ADMIN or escalate a cashier is rejected and wiped', () => {
  localStorage.removeItem('just_spuds_pin_lock_v1')
  // 1. Fake injected SUPER_ADMIN session without valid cryptographic sessionSig
  localStorage.setItem(
    'just_spuds_auth_user_v1',
    JSON.stringify({ id: 'usr-admin-1', name: 'Attacker', email: 'x@x.com', role: 'SUPER_ADMIN', status: 'ACTIVE' }),
  )
  assert.equal(authStore.getCurrentUser(), null, 'forged session must be rejected')
  assert.equal(localStorage.getItem('just_spuds_auth_user_v1'), null, 'forged session must be purged from localStorage')

  // 2. Cashier signs in honestly, then edits their role to SUPER_ADMIN in localStorage
  roster.setStaffPin('usr-cashier-1', '492817', 'Admin')
  const cashierLogin = authStore.loginWithPin('492817')
  assert.equal(cashierLogin.ok, true)
  assert.equal(authStore.getCurrentUser()?.role, 'CASHIER')

  const rawSession = JSON.parse(localStorage.getItem('just_spuds_auth_user_v1'))
  localStorage.setItem('just_spuds_auth_user_v1', JSON.stringify({ ...rawSession, role: 'SUPER_ADMIN' }))
  assert.equal(authStore.getCurrentUser(), null, 'escalated role in localStorage invalidates sessionSig')
})

await test('Admin Vault only admits Admin/Owner roles, stays locked on till logins, and supports 2FA Master Passkey', () => {
  localStorage.removeItem('just_spuds_pin_lock_v1')
  // Cashier and Shift Supervisor are strictly refused by loginAdminConsole
  assert.equal(authStore.loginAdminConsole('492817').ok, false, 'cashier refused at Admin Vault')
  assert.equal(authStore.loginAdminConsole('3333').ok, false, 'shift supervisor refused at Admin Vault')
  localStorage.removeItem('just_spuds_pin_lock_v1')

  // Store Owner / Admin PIN unlocks Admin Vault
  const ownerLogin = authStore.loginAdminConsole('2468')
  assert.equal(ownerLogin.ok, true)
  assert.equal(authStore.isAdminVaultUnlocked(), true)

  // EPOS-style: the owner signing into the till can open Back office there without a second PIN…
  authStore.loginWithPin('2468', authStore.SHOP_FLOOR_ROLES)
  assert.equal(authStore.isAdminVaultUnlocked(), true, 'owner signed in on the till opens Back office without a second PIN')
  // …a cashier never can…
  authStore.loginWithPin('492817', authStore.SHOP_FLOOR_ROLES)
  assert.equal(authStore.isAdminVaultUnlocked(), false, 'a cashier signing in closes Back office')
  // …and signing off closes it.
  authStore.loginWithPin('2468', authStore.SHOP_FLOOR_ROLES)
  authStore.logout()
  assert.equal(authStore.isAdminVaultUnlocked(), false, 'sign-off closes Back office')

  // Enabling 2FA Admin Master Passkey requires both PIN and Passkey
  const pkRes = terminalLock.setAdminPasskey('SpudVault2026', 'Sunny')
  assert.equal(pkRes.ok, true)
  assert.equal(authStore.loginAdminConsole('2468').ok, false, 'PIN alone refused when Master Passkey is active')
  assert.equal(authStore.loginAdminConsole('2468', 'WrongKey').ok, false, 'wrong Master Passkey refused')
  localStorage.removeItem('just_spuds_pin_lock_v1')
  assert.equal(authStore.loginAdminConsole('2468', 'SpudVault2026').ok, true, 'correct PIN + Master Passkey unlocks Admin Vault')
  // With a passkey set, signing in on the till does not open Back office — the passkey is still needed there.
  authStore.loginWithPin('2468', authStore.SHOP_FLOOR_ROLES)
  assert.equal(authStore.isAdminVaultUnlocked(), false, 'passkey shops still enter the passkey at Back office')
  terminalLock.clearAdminPasskey('Sunny')
})

await test('Store Hardware Lock enrolls authorized store terminals and revokes them immediately', () => {
  const devId = terminalLock.getLocalDeviceId()
  terminalLock.revokeEnrolledTerminal(devId, 'Sunny')
  assert.equal(terminalLock.isTerminalEnrolled(), false, 'unenrolled device is locked out of store till')

  const token = terminalLock.enrollAndClaimMasterTerminal('Sunny', 'Market Square Till #1', 'master_till')
  assert.ok(token.startsWith('JSP-REG-'))
  assert.equal(terminalLock.isTerminalEnrolled(), true, 'enrolled store device is authorized')
  assert.equal(terminalLock.getEnrolledTerminals().length, 1)

  terminalLock.revokeEnrolledTerminal(devId, 'Sunny')
  assert.equal(terminalLock.isTerminalEnrolled(), false, 'revoked device immediately loses store till access')
})

// ---------------------------------------------------------------------------
section('🛡️ Audit fixes: allergens, Spud Club, terminal registry, price list')

await test('the allergen filter covers all 14 allergens and never calls unknown items safe', async () => {
  const allergens = await load('/src/utils/allergens.ts')
  const snickers = { allergens: ['Dairy', 'Peanuts', 'Egg', 'Soya'], glutenFree: true }
  assert.equal(allergens.isSafeFor(snickers, ['peanuts']), false, 'peanut filter hides a peanut item (it used to stay visible)')
  assert.equal(allergens.isSafeFor(snickers, ['soya']), false)
  assert.equal(allergens.isSafeFor(snickers, ['nuts']), false, 'tree-nut filter errs on the side of caution')
  const water = { allergens: ['None'], glutenFree: true }
  assert.equal(allergens.isSafeFor(water, ['peanuts', 'gluten']), true, 'an explicit "None" is safe')
  assert.deepEqual(allergens.listedAllergens(water), [], '"None" is not shown as an allergen')
  const unknown = { allergens: [], glutenFree: true }
  assert.equal(allergens.isSafeFor(unknown, ['sesame']), false, 'no allergen data is never shown as safe')
  assert.equal(allergens.isSafeFor({ allergens: ['None'], glutenFree: false }, ['gluten']), false, 'not gluten-free counts as gluten')
  assert.equal(allergens.UK_14_ALLERGENS.length, 14)
})

await test('Spud Club: no free starting points, rewards are one-off codes, points only after collection', async () => {
  localStorage.removeItem('just_spuds_loyalty_v2')
  const loyalty = await load('/src/services/loyaltyStore.ts')
  assert.equal(loyalty.getLoyaltyState().points, 0)
  for (const code of ['FREESPUD', 'FREEDRINK', 'FREESIDE', 'EXTRACHEESE']) {
    assert.equal(menuStore.getRedeemablePromo(code), undefined, `${code} is not a public voucher`)
  }
  assert.ok(menuStore.getRedeemablePromo('SPUD10'), 'shop promotions still work')

  loyalty.recordLoyaltyOrder('ord-loyal-1', 2000)
  loyalty.settleLoyaltyFromOrders([{ id: 'ord-loyal-1', status: 'baking' }])
  assert.equal(loyalty.getLoyaltyState().points, 0, 'nothing until the order is collected')
  loyalty.settleLoyaltyFromOrders([{ id: 'ord-loyal-1', status: 'collected' }])
  assert.equal(loyalty.getLoyaltyState().points, 200, '£20 → 200 points')
  assert.equal(loyalty.getLoyaltyState().stamps, 1)
  loyalty.settleLoyaltyFromOrders([{ id: 'ord-loyal-1', status: 'collected' }])
  assert.equal(loyalty.getLoyaltyState().points, 200, 'an order earns once')

  loyalty.recordLoyaltyOrder('ord-loyal-2', 5000)
  loyalty.settleLoyaltyFromOrders([{ id: 'ord-loyal-2', status: 'cancelled' }])
  assert.equal(loyalty.getLoyaltyState().points, 200, 'a cancelled order earns nothing')

  const claim = loyalty.redeemReward('reward-free-spud')
  assert.equal(claim.ok, true)
  assert.match(claim.promoCode, /^FREESPUD-[A-Z0-9]{6}$/)
  assert.equal(loyalty.getLoyaltyState().points, 20)
  const promo = menuStore.getRedeemablePromo(claim.promoCode)
  assert.equal(promo.discountPence, 650, 'the issued voucher works at checkout')
  loyalty.markRewardVoucherUsed(claim.promoCode, 'ord-x')
  assert.equal(menuStore.getRedeemablePromo(claim.promoCode), undefined, 'and only once')
})

await test('enrolling a kitchen screen does not make it the master till', () => {
  const devId = terminalLock.getLocalDeviceId()
  terminalLock.revokeEnrolledTerminal(devId, 'Sunny')
  terminalLock.releaseMasterTerminal('Sunny')
  terminalLock.enrollAndClaimMasterTerminal('Sunny', 'Kitchen screen', 'kds_display')
  assert.equal(terminalLock.isTerminalEnrolled(), true)
  assert.equal(terminalLock.getMasterTerminalInfo(), null, 'no master till was claimed by a kitchen screen')
  terminalLock.revokeEnrolledTerminal(devId, 'Sunny')
})

await test('a new device enrols only after loading the shop’s till list, so other tills and the passkey survive', async () => {
  const mem2 = createMemoryBackend()
  const PRIV = (n) => `just_spuds::priv::${n}`
  const at = later()
  const shopRegistry = {
    enforceStoreHardwareLock: true,
    masterTerminal: { id: 'term_front', name: 'Front till', claimedAt: at },
    enrolledTerminals: [
      { deviceId: 'term_front', name: 'Front till', stationRole: 'master_till', tokenHash: 'x', enrolledAt: at, enrolledBy: 'Sunny' },
      { deviceId: 'term_kitchen', name: 'Kitchen', stationRole: 'kds_display', tokenHash: 'y', enrolledAt: at, enrolledBy: 'Sunny' },
    ],
    adminPasskeyHash: 'salt$hash',
    updatedAt: at,
  }
  mem2.kv.set(PRIV('terminal.registry'), { key: PRIV('terminal.registry'), value: { data: shopRegistry, at, by: 'dev-other' }, updatedAt: at })
  // A fresh browser: no local copy of the registry and nothing waiting to upload.
  localStorage.removeItem('just_spuds_terminal_registry_v1')
  localStorage.removeItem('just_spuds_master_terminal_v1')
  const meta = JSON.parse(localStorage.getItem('just_spuds_sync_meta_v1') || '{}')
  delete meta['terminal.registry']
  localStorage.setItem('just_spuds_sync_meta_v1', JSON.stringify(meta))
  assert.equal(authStore.loginWithPin('2468').ok, true)
  await cloud.startCloudSync({ backend: mem2, timers: false })
  const res = await terminalLock.enrollThisDevice('Sunny', 'Back till', 'secondary_till')
  assert.equal(res.ok, true)
  await cloud.syncNow()
  const published = mem2.kv.get(PRIV('terminal.registry')).value.data
  assert.deepEqual(
    published.enrolledTerminals.map((t) => t.deviceId).sort(),
    ['term_front', 'term_kitchen', terminalLock.getLocalDeviceId()].sort(),
    'the other tills are still enrolled',
  )
  assert.equal(published.adminPasskeyHash, 'salt$hash', 'the admin passkey survives')
  assert.equal(published.masterTerminal.id, 'term_front', 'a secondary till does not take over the drawer')
  cloud.stopCloudSync()
})

await test('a staff device that already held the old topping list publishes the counter prices after a sync', async () => {
  const mem3 = createMemoryBackend()
  const old = [
    { id: 'beans', label: 'Heinz Baked Beans', price: 150 },
    { id: 'cheese', label: 'Mature Cheddar', price: 150 },
  ]
  const at = later()
  mem3.kv.set(DOC('menu.extras'), { key: DOC('menu.extras'), value: { data: old, at, by: 'dev-other' }, updatedAt: at })
  // This device already has exactly that server copy (as live tills did before the price change shipped).
  localStorage.setItem('just_spuds_dynamic_extras_v1', JSON.stringify(old))
  const meta = JSON.parse(localStorage.getItem('just_spuds_sync_meta_v1') || '{}')
  meta['menu.extras'] = { dirty: false, localAt: at, remoteAt: at }
  localStorage.setItem('just_spuds_sync_meta_v1', JSON.stringify(meta))
  await cloud.startCloudSync({ backend: mem3, timers: false })
  await cloud.syncNow()
  await tick()
  await cloud.syncNow()
  const published = mem3.kv.get(DOC('menu.extras')).value.data
  assert.equal(published.find((o) => o.id === 'beans').price, 100, 'counter price published')
  assert.ok(published.some((o) => o.id === 'tuna'), 'new toppings published')
  cloud.stopCloudSync()
})

// ---------------------------------------------------------------------------
section('💷 Counter price vs website price, closing without a cash count, the day’s figures')

await test('an item can cost a different amount at the till; the website keeps its own price', async () => {
  const menu = await load('/src/data/menu.ts')
  const p = firstSpud()
  menuStore.saveProduct({ ...p, price: 645, storePrice: 595 })
  const saved = menuStore.getProductById(p.id)
  assert.equal(saved.price, 645, 'the website price is unchanged')
  assert.equal(saved.storePrice, 595)
  assert.equal(menu.sellPrice(saved, 'store'), 595, 'the till charges the counter price')
  assert.equal(menu.sellPrice(saved, 'web'), 645, 'the website charges the website price')
  assert.equal(menu.hasSeparateStorePrice(saved), true)

  // Back in step: one price again, not a counter price that happens to match.
  menuStore.saveProduct({ ...saved, storePrice: 645 })
  assert.equal(menuStore.getProductById(p.id).storePrice, undefined, 'the same figure is not kept as a separate price')
  assert.equal(menu.sellPrice(menuStore.getProductById(p.id), 'store'), 645)
  assert.equal(menu.hasSeparateStorePrice(menuStore.getProductById(p.id)), false)
  // An item with no counter price set is charged the website price everywhere.
  assert.equal(menu.sellPrice({ price: 500 }, 'store'), 500)
})

await test('a counter price never lets a web order underpay, and a price rise moves both', async () => {
  const p = firstSpud()
  menuStore.saveProduct({ ...p, price: 645, storePrice: 595 })

  // A website order priced at the cheaper counter price is flagged for staff.
  const cheap = orderStore.getPriceCheck({ source: 'WEBSITE', lines: [{ ...line(p), base: 595 }], payment: { subtotal: 595 } })
  assert.equal(cheap.ok, false, 'the website is always checked against the website price')
  assert.equal(cheap.expected, 645)
  const proper = orderStore.getPriceCheck({ source: 'WEBSITE', lines: [{ ...line(p), base: 645 }], payment: { subtotal: 645 } })
  assert.equal(proper.ok, true)
  // The till prices its own sales (and may hold a manager's override), so it is not re-priced.
  assert.equal(orderStore.getPriceCheck({ source: 'TILL', lines: [{ ...line(p), base: 595 }], payment: { subtotal: 595 } }).ok, true)

  menuStore.batchAdjustCategoryPrices(p.category, 50)
  const risen = menuStore.getProductById(p.id)
  assert.equal(risen.price, 695)
  assert.equal(risen.storePrice, 645, 'the gap the owner set is kept')
  menuStore.saveProduct({ ...risen, price: 645, storePrice: undefined })
})

await test('the till can close without counting the drawer, and the report says so', async () => {
  while (tillStore.getCurrentShift()) tillStore.closeTillShift('Cleanup', null)
  tillStore.openTillShift('Chloe', 10000)
  const p = firstSpud()
  menuStore.adjustProductStock(p.id, 10, 'test', 'seed')
  const sale = orderStore.createManualCounterOrder(
    { fulfilment: 'pickup', customer, lines: [line(p)], paymentMethod: 'cash', paymentStatus: 'paid' },
    'Chloe',
  )
  tillStore.recordTillSale({ paymentMethod: 'cash', totalPence: sale.payment.total, orderId: sale.shortId, orderUuid: sale.id, staffName: 'Chloe' })
  const expected = tillStore.getCurrentShift().expectedCash
  assert.ok(expected > 10000, 'the cash sale is in the drawer')
  const eodMod = await load('/src/services/endOfDayReport.ts')

  const { closedShift, discrepancy } = tillStore.closeTillShift('Chloe', null, 'Closed on the till’s figures', {
    buildReport: (closed) =>
      eodMod.buildEndOfDayReport({ shift: closed, orders: orderStore.getStoredOrders(), products: menuStore.getProducts(), vatRegistered: false, kind: 'Z' }),
  })
  assert.equal(closedShift.countedCash, undefined, 'no count means no counted figure — not £0.00')
  assert.equal(closedShift.discrepancy, undefined, 'and no variance to explain')
  assert.equal(discrepancy, 0)
  assert.equal(closedShift.report.drawer.expected, expected, 'the report still shows what should be in the drawer')
  assert.equal(closedShift.report.drawer.counted, undefined)
  assert.equal(closedShift.report.drawer.variance, undefined)
  assert.ok(closedShift.report.sales.total > 0, 'the day’s sales are still reported')
  assert.ok(
    closedShift.movements.some((m) => m.type === 'close_shift' && /not counted/i.test(m.reason)),
    'the drawer movement says it was not counted',
  )
  void sale

  // Counting still works for a shop that wants it.
  tillStore.openTillShift('Chloe', 10000)
  const counted = tillStore.closeTillShift('Chloe', { ...tillStore.EMPTY_DENOMINATIONS, note10: 10 })
  assert.equal(counted.closedShift.countedCash, 10000)
  assert.equal(counted.discrepancy, 0)
})

section('🧾 Receipts and the printer')

const receiptDoc = await load('/src/services/receiptDoc.ts')
const shopBiz = { name: 'Just Spuds', addressLines: ['Shop B, Brook House', 'Market Square', 'Aylesbury HP20 1SN'], phone: '01296 000111' }

await test('the till receipt is laid out EPOS-style, fits the paper and adds up', () => {
  const p = firstSpud()
  menuStore.adjustProductStock(p.id, 10, 'test', 'seed')
  const cheese = { ...line(p, 2), extras: ['cheese', 'beans'], meal: true, mealDrink: 'cold-coca-cola', notes: 'Well done please' }
  const sale = orderStore.createManualCounterOrder(
    { fulfilment: 'pickup', customer, lines: [cheese], paymentMethod: 'cash', paymentStatus: 'paid', notes: '[TILL: Till 1] TAKEAWAY • Cashier: Chloe Smith' },
    'Chloe Smith',
  )
  const blocks = receiptDoc.customerReceiptDoc(sale, { business: shopBiz, cashTendered: 5000, changeDue: 5000 - sale.payment.total })
  const text = receiptDoc.receiptText(blocks, 48)
  for (const l of text.split('\n')) assert.ok(l.length <= 48, `line wider than 48 columns: "${l}"`)
  const order = ['JUST SPUDS', 'TAKEAWAY', `#${receiptDoc.orderNumber(sale.shortId)}`, 'Served by', 'Chloe', sale.shortId, `2 x ${p.name}`, 'Subtotal', 'TOTAL', 'Cash', 'Change', 'Thank you']
  let at = -1
  for (const piece of order) {
    const i = text.indexOf(piece, at + 1)
    assert.ok(i > at, `"${piece}" is missing or out of order:\n${text}`)
    at = i
  }
  assert.match(text, /Change\s+\d+\.\d\d/)
  assert.ok(!text.includes(customer.phone), 'a walk-in sale prints no customer block')

  // The amounts in the item column add up to the subtotal.
  const rules = blocks.map((b, i) => (b.t === 'rule' ? i : -1)).filter((i) => i >= 0)
  const summed = blocks
    .slice(rules[1] + 1, rules[2])
    .filter((b) => (b.t === 'row' || b.t === 'item') && /^\d+\.\d\d$/.test(b.right))
    .reduce((n, b) => n + Math.round(parseFloat(b.right) * 100), 0)
  assert.equal(summed, sale.payment.subtotal, 'item lines add up to the subtotal')

  const narrow = receiptDoc.receiptText(blocks, 32)
  for (const l of narrow.split('\n')) assert.ok(l.length <= 32, `58 mm line too wide: "${l}"`)

  // On paper: a black TAKEAWAY bar, then the order number as big as it goes; item names a size up.
  assert.ok(blocks.some((b) => b.t === 'banner' && b.text === 'TAKEAWAY'), 'order type on a black bar')
  assert.ok(blocks.some((b) => b.t === 'number' && b.text === `#${receiptDoc.orderNumber(sale.shortId)}`), 'big order number')
  assert.ok(blocks.some((b) => b.t === 'item' && b.qty === 2 && b.name === p.name), 'dishes have their own quantity / name / price columns')

  const bytes = receiptDoc.receiptEscPos(blocks, 48)
  assert.deepEqual([...bytes.slice(0, 2)], [0x1b, 0x40], 'starts by resetting the printer')
  assert.deepEqual([...bytes.slice(-4)], [0x1d, 0x56, 0x42, 0x00], 'ends with a paper cut')
  assert.ok(bytes.includes(0x9c), '£ is sent in the printer’s own code page')
  assert.ok(![...bytes].some((b) => b > 0x7f && b !== 0x9c), 'no stray non-ASCII bytes (emoji used to print as junk)')
})

await test('special offer: plain mini spud £1.99 on the till only, every topping 75p, priced the same on receipt and report', async () => {
  const menu = await load('/src/data/menu.ts')
  const cart = await load('/src/hooks/useCart.tsx')
  const offer = menuStore.getProducts().find((p) => p.id === menu.MINI_SPUD_OFFER_ID)
  assert.ok(offer, 'the offer is on the till even for a menu saved before it existed')
  assert.equal(offer.price, 199)
  assert.equal(offer.category, menu.OFFER_CATEGORY)
  assert.ok(menuStore.isListedInStore(offer))
  assert.ok(!menuStore.getOnlineProducts().some((p) => p.id === offer.id), 'not sold on the website')
  assert.ok(menu.extrasFor(offer).length > 0 && menu.extrasFor(offer).every((o) => o.price === 75), 'every topping is 75p on the offer')
  assert.equal(menu.optionPrice('chilli', menu.OFFER_CATEGORY), 75, 'even the £2 chilli')
  assert.equal(menu.optionPrice('chilli', 'SPUDS'), 200, 'normal spuds keep their prices')

  const l = { ...line(offer, 1), extras: ['cheese', 'beans', 'chilli'] }
  assert.equal(cart.lineUnitPrice(l), 199 + 3 * 75)
  menuStore.adjustProductStock(offer.id, 50, 'test', 'seed')
  const sale = orderStore.createManualCounterOrder({ fulfilment: 'pickup', customer, lines: [l], paymentMethod: 'cash', paymentStatus: 'paid' }, 'Chloe')
  assert.equal(sale.payment.subtotal, 424)
  const text = receiptDoc.receiptText(receiptDoc.customerReceiptDoc(sale, { business: shopBiz }), 48)
  assert.match(text, /1 x Plain Mini Spud Bowl\s+1\.99/)
  assert.match(text, /\+ Chilli Con Carne\s+0\.75/)
  assert.match(text, /TOTAL\s+£4\.24/)
})

await test('a bill printed before the sale has no made-up order number, and slips fit the till printer', async () => {
  const p = firstSpud()
  const bill = {
    id: 'bill-preview', shortId: 'BILL', source: 'TILL', createdAt: new Date().toISOString(), status: 'accepted', fulfilment: 'pickup',
    customer: { name: 'Counter customer', phone: '', email: '' }, lines: [line(p, 1)],
    payment: { method: 'in_store', status: 'pending_store', subtotal: p.price, deliveryFee: 0, serviceFee: 0, tip: 0, discount: 0, total: p.price },
    timeline: [],
  }
  const text = receiptDoc.receiptText(receiptDoc.customerReceiptDoc(bill, { business: shopBiz, kind: 'bill' }), 48)
  assert.ok(!text.includes('#BILL') && !text.includes('Order ref'), text)
  assert.match(text, /BILL - NOT YET PAID/)

  // The shop's printer stops at 64 mm. An older, wider choice is dropped once; a new one is kept.
  const bridge = await load('/src/services/printerBridge.ts')
  assert.equal(bridge.paperWidthMm(48), 62)
  const before = localStorage.getItem('just_spuds_printer_v1')
  localStorage.setItem('just_spuds_printer_v1', JSON.stringify({ mode: 'browser', cols: 48, baud: 9600, copies: 1, widthMm: 66 }))
  assert.equal(bridge.receiptWidthMm(), 62)
  bridge.setPrinterPrefs({ widthMm: 68 })
  assert.equal(bridge.receiptWidthMm(), 68)
  if (before === null) localStorage.removeItem('just_spuds_printer_v1')
  else localStorage.setItem('just_spuds_printer_v1', before)
})

await test('the till stays signed in unless a manager picks a lock time', () => {
  assert.equal(tillStore.getTillSettings().autoLockMinutes, 0)
})

await test('kitchen tickets carry no prices; a web delivery receipt says who pays and where it goes', () => {
  const p = firstSpud()
  menuStore.adjustProductStock(p.id, 10, 'test', 'seed')
  const web = orderStore.createNewOrder({
    ...webPayload(p, 1, { fulfilment: 'delivery', paymentMethod: 'cash', deliveryFee: 400, total: p.price + 449 }),
    customer: { ...customer, streetAddress: '12 Bourbon Street', postcode: 'HP20 2RS' },
  })
  const ticket = receiptDoc.receiptText(receiptDoc.kitchenTicketDoc(web), 48)
  assert.match(ticket, /DELIVERY\s+#/)
  assert.ok(!/\d+\.\d\d/.test(ticket), `no prices on the kitchen ticket:\n${ticket}`)
  assert.match(ticket, /HP20 2RS/)

  const receipt = receiptDoc.receiptText(receiptDoc.customerReceiptDoc(web, { business: shopBiz }), 48)
  assert.match(receipt, /PAY THE DRIVER/)
  assert.match(receipt, /Delivery\s+4\.00/)
  assert.match(receipt, /12 Bourbon Street/)
  assert.match(receipt, /TO PAY\s+£\d/)
})

await test('deliveries paid to the driver show on the end-of-day report, outside the drawer', async () => {
  while (tillStore.getCurrentShift()) tillStore.closeTillShift('Cleanup', null)
  tillStore.openTillShift('Chloe', 10000)
  const eodMod = await load('/src/services/endOfDayReport.ts')
  const p = firstSpud()
  menuStore.adjustProductStock(p.id, 20, 'test', 'seed')
  const delivery = (method) =>
    orderStore.createNewOrder({
      ...webPayload(p, 1, { fulfilment: 'delivery', paymentMethod: method, deliveryFee: 400, total: p.price + 449 }),
      customer: { ...customer, streetAddress: '1 Test Road', postcode: 'HP20 2RS' },
    })
  const cashOne = delivery('cash')
  const cardOne = delivery('driver_device')
  const stillOut = delivery('cash')
  const done = orderStore.updateOrderStatus(cashOne.id, 'delivered')
  assert.equal(done.payment.status, 'paid')
  assert.ok(done.payment.paidAt, 'the time the driver was paid is recorded')
  orderStore.updateOrderStatus(cardOne.id, 'delivered')

  const shift = tillStore.getCurrentShift()
  const r = eodMod.buildEndOfDayReport({ shift, orders: orderStore.getStoredOrders(), products: menuStore.getProducts(), vatRegistered: false })
  assert.equal(r.deliveries.orders, 2)
  assert.equal(r.deliveries.cash, cashOne.payment.total)
  assert.equal(r.deliveries.card, cardOne.payment.total)
  assert.equal(r.deliveries.stillOut, 1)
  assert.equal(r.deliveries.stillOutTotal, stillOut.payment.total)
  assert.equal(r.drawer.expected, 10000, 'driver cash is not counted as in the drawer')
  assert.equal(r.takings.taken, 0, 'nor as till takings')
  const paper = receiptDoc.receiptText(receiptDoc.endOfDayDoc(r, shopBiz), 48)
  assert.match(paper, /Deliveries paid to driver \(2\)/)
  assert.match(paper, /Till \+ deliveries/)
  tillStore.closeTillShift('Chloe', null)
})

await test('the owner’s daily report covers that day only, and splits website from till', () => {
  const p = firstSpud()
  menuStore.adjustProductStock(p.id, 20, 'test', 'seed')
  const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
  const todayTill = orderStore.createManualCounterOrder(
    { fulfilment: 'pickup', customer, lines: [line(p)], paymentMethod: 'cash', paymentStatus: 'paid' },
    'Chloe',
  )
  const web = { ...todayTill, id: 'ord-web-today', shortId: 'JS-W-1', source: 'WEBSITE', status: 'collected' }
  const old = { ...todayTill, id: 'ord-old', shortId: 'JS-W-0', source: 'WEBSITE', status: 'collected', createdAt: yesterday, payment: { ...todayTill.payment, paidAt: yesterday } }
  const all = [{ ...todayTill, status: 'collected' }, web, old]

  const today = orderStore.generateZReport(all)
  assert.equal(today.orderCount, 2, 'yesterday’s order is not in today’s figures (it used to count every order ever)')
  // A counter sale is paid and handed over at once and never marked "collected":
  // the day's takings follow what was paid, not what the kitchen ticked off.
  const tillOnly = orderStore.generateZReport([todayTill])
  assert.equal(todayTill.status, 'accepted', 'a till sale stays "accepted" after it is handed over')
  assert.equal(tillOnly.orderCount, 1, 'a paid counter sale is in the day’s takings (it used to show £0.00)')
  assert.equal(tillOnly.grandTotal, todayTill.payment.total)
  assert.equal(tillOnly.cashTotal, todayTill.payment.total)
  // A website pick-up that is not settled yet is listed separately, not as takings.
  const unpaid = { ...todayTill, id: 'ord-unpaid', shortId: 'JS-W-2', source: 'WEBSITE', payment: { ...todayTill.payment, status: 'pending_store' } }
  const withUnpaid = orderStore.generateZReport([todayTill, unpaid])
  assert.equal(withUnpaid.orderCount, 1, 'an unpaid order is not counted as taken')
  assert.deepEqual(withUnpaid.awaitingPayment, { orders: 1, total: unpaid.payment.total })
  assert.equal(today.grandTotal, todayTill.payment.total * 2)
  assert.deepEqual(
    today.byChannel.map((c) => `${c.label} ${c.orders}`),
    ['Website 1', 'Till (counter) 1'],
  )
  const before = orderStore.generateZReport(all, new Date(Date.now() - 24 * 60 * 60 * 1000))
  assert.equal(before.orderCount, 1, 'yesterday’s report shows yesterday')
  assert.equal(orderStore.generateZReport(all, new Date(Date.now() - 5 * 24 * 60 * 60 * 1000)).orderCount, 0)
})

// ---------------------------------------------------------------------------
section('🧹 Phase 0 of docs/INDUSTRIAL_PLAN.md: verification rules, fees, fresh start')

const verification = await load('/src/services/customerVerification.ts')

await test('a blocked phone number is blocked however it is written', () => {
  blacklist.blacklistPhone('07911 654987', 'abuse', 'Sunny')
  for (const spelling of ['07911654987', '+44 7911 654987', '447911654987', '0044 7911 654987']) {
    assert.equal(blacklist.isPhoneBlacklisted(spelling).blacklisted, true, `${spelling} is the same number`)
    openTheShop()
    const p = firstSpud()
    menuStore.adjustProductStock(p.id, 10, 'test', 'seed')
    const res = checkout.validateCheckout({ ...webPayload(p), customer: { ...customer, phone: spelling } }, middayToday())
    assert.equal(res.ok, false, `${spelling} cannot order (it used to slip past as 44…)`)
    assert.match(res.reason, /flagged|counter/i)
  }
  blacklist.unblacklistPhone('07911 654987')
  assert.equal(blacklist.isPhoneBlacklisted('447911654987').blacklisted, false)
})

await test('ordinary phone numbers are accepted, only all-the-same-digit ones refused', () => {
  for (const real of ['07911 123456', '07812 345678', '07400 121212', '0330 123 4567', '020 7946 0958', '01296 423456']) {
    const r = verification.validateUKPhone(real)
    assert.equal(r.valid, true, `${real} is a real number: ${r.message}`)
  }
  assert.equal(verification.validateUKPhone('020 7946 0958').formatted, '020 7946 0958', 'London numbers read as London numbers')
  assert.equal(verification.validateUKPhone('0113 496 0123').formatted, '0113 496 0123')
  assert.equal(verification.validateUKPhone('+44 7911 654987').formatted, '07911 654987')
  for (const fake of ['07000 000000', '07777 777777', '0800 123 4567', '0906 123 4567', '07890123']) {
    assert.equal(verification.validateUKPhone(fake).valid, false, `${fake} refused`)
  }
})

await test('names in any script are accepted; placeholders are not', () => {
  for (const real of ['王伟', 'محمد علي', 'Srdjan Krk', 'Nguyễn Văn', "Siobhán O'Brien", 'Ng Ka']) {
    assert.equal(verification.validateCustomerName(real).valid, true, `${real} is a name`)
  }
  for (const fake of ['asdf', 'test', 'J', 'John123', 'aaaa bbbb']) {
    assert.equal(verification.validateCustomerName(fake).valid, false, `${fake} refused`)
  }
})

await test('a street address needs a street, not just a building word or a number', () => {
  for (const bad of ['Flat 3', 'Unit 5', '14 the', '14', 'Oxford Road', 'ssss road 4']) {
    assert.equal(verification.validateStreetAddress(bad, 'HP20 1SN').valid, false, `"${bad}" refused`)
  }
  for (const good of ['14 Oxford Road', 'Flat 2, 10000 Tring Rd', 'Flat 3, 14 Oxford Road', 'Rose Cottage, Church Lane', '2B High St']) {
    const r = verification.validateStreetAddress(good, 'HP20 1SN')
    assert.equal(r.valid, true, `"${good}" accepted: ${r.message}`)
  }
})

await test('a house with a name and no number can be given with a comma; two place names cannot', () => {
  for (const good of ['Rose Dene, Church Lane', 'Rosedene, High Street, Bierton', 'Hill View, Oxford Road']) {
    const r = verification.validateStreetAddress(good, 'HP20 1SN')
    assert.equal(r.valid, true, `"${good}" accepted: ${r.message}`)
  }
  for (const bad of ['Oxford Road, Aylesbury', 'Aylesbury, Oxford Road', 'Weston Turville, Church Lane', 'Rose Dene, Aylesbury', 'Rose Dene Church Lane', 'Oxford Road, Church Lane', 'home, Church Lane']) {
    const r = verification.validateStreetAddress(bad, 'HP20 1SN')
    assert.equal(r.valid, false, `"${bad}" refused`)
  }
  assert.match(verification.validateStreetAddress('Oxford Road', 'HP20 1SN').message, /house name then a comma/)
})

await test('nothing that lists gluten is called gluten free', async () => {
  const { PRODUCTS, FRESH_SALAD_OPTIONS, SPUD_EXTRAS } = await load('/src/data/menu.ts')
  const { describeAllergens, listsGluten, isGlutenFreeChoice, isSafeFor } = await load('/src/utils/allergens.ts')
  assert.equal(listsGluten(['Dairy', 'Wheat']), true)
  assert.equal(listsGluten(['Barley malt']), true)
  assert.equal(listsGluten(['Gluten free', 'Dairy']), false)
  assert.equal(listsGluten(undefined), false)
  for (const p of PRODUCTS) {
    if (!listsGluten(p.allergens)) continue
    assert.equal(p.glutenFree, false, `${p.name} lists gluten`)
    assert.ok(!(p.tags || []).some((t) => /gluten/i.test(t)), `${p.name} has no gluten-free tag`)
  }
  // The badge also goes when the customer adds something with gluten, or a topping nobody described.
  const spud = { allergens: ['Dairy'], glutenFree: true }
  const pick = (list, id) => list.filter((o) => o.id === id)
  assert.equal(isGlutenFreeChoice(spud, pick(SPUD_EXTRAS, 'cheese')), true)
  assert.equal(isGlutenFreeChoice(spud, pick(FRESH_SALAD_OPTIONS, 'salad-lettuce')), true)
  assert.equal(isGlutenFreeChoice(spud, pick(SPUD_EXTRAS, 'crispy-onions')), false)
  assert.equal(isGlutenFreeChoice(spud, pick(FRESH_SALAD_OPTIONS, 'salad-crispy-onions')), false)
  assert.equal(isGlutenFreeChoice(spud, [{ id: 'new-topping' }]), false)
  assert.equal(isGlutenFreeChoice({ allergens: ['Gluten'], glutenFree: true }), false)
  assert.equal(isSafeFor({ allergens: ['Kamut'], glutenFree: true }, ['gluten']), false)

  // Nothing is presented as complete when part of the dish was never described.
  assert.deepEqual(describeAllergens(spud, [{ id: 'x', allergen: 'Egg, dairy' }]), { listed: ['Dairy', 'Egg'], complete: true })
  assert.deepEqual(describeAllergens(spud, [{ id: 'new-topping' }]), { listed: ['Dairy'], complete: false })
  for (const allergens of [undefined, [], ['']]) {
    assert.deepEqual(describeAllergens({ allergens }), { listed: [], complete: false })
    assert.equal(isSafeFor({ allergens, glutenFree: true }, ['egg']), false)
  }
  assert.deepEqual(describeAllergens({ allergens: ['None'] }), { listed: [], complete: true })
})

await test('the sitemap only lists dishes that can be opened, and the meal deal texts match its price', async () => {
  const { readFileSync } = await import('node:fs')
  const { PRODUCTS, MEAL_DEAL } = await load('/src/data/menu.ts')
  const { SITE } = await load('/src/data/site.ts')
  const ids = [...readFileSync('public/sitemap.xml', 'utf8').matchAll(/\/menu\/([^<]+)</g)].map((m) => m[1])
  assert.ok(ids.length > 0)
  for (const id of ids) {
    const p = PRODUCTS.find((x) => x.id === id)
    assert.ok(p && menuStore.isListedOnline(p), `${id} is on the website menu`)
  }

  const money = `£${(MEAL_DEAL.price / 100).toFixed(2)}`
  assert.ok(MEAL_DEAL.detail.includes(money))
  const site = readFileSync('src/data/site.ts', 'utf8')
  const answer = site.slice(site.indexOf('What is included in the Meal Deal?')).split('},')[0]
  assert.ok(answer.includes(money), 'the FAQ gives the same price')
  assert.ok(SITE.name)
  const dearest = (opts) => Math.max(...opts.map((o) => PRODUCTS.find((p) => p.id === o.id)?.price || 0))
  const saving = dearest(MEAL_DEAL.drinkOptions) + dearest(MEAL_DEAL.snackOptions) - MEAL_DEAL.price
  assert.equal(MEAL_DEAL.saving, `Save up to £${(saving / 100).toFixed(2)}`)
})

await test('a tip is only charged on a delivery and is never negative', () => {
  const lines = [line(firstSpud(), 1)]
  const total = (fulfilment, tip) => checkout.priceBasket({ lines, fulfilment, tip }).total
  assert.equal(total('pickup', 200), total('pickup', 0), 'picked for a delivery, then switched to pick up')
  assert.equal(total('delivery', 200), total('delivery', 0) + 200)
  assert.equal(total('delivery', -500), total('delivery', 0))
  assert.equal(total('delivery', NaN), total('delivery', 0))
})

await test('checkout refuses a topping that has sold out, and names it', () => {
  openTheShop()
  const p = firstSpud()
  menuStore.adjustProductStock(p.id, 20, 'test', 'seed')
  const payload = (extra) => ({ ...webPayload(p), lines: [{ ...line(p), ...extra }] })
  const key = orderStore.optionStockKey('extra', 'cheese')
  orderStore.toggleItemStock(key, false)
  try {
    const res = checkout.validateCheckout(payload({ extras: ['cheese'] }), middayToday())
    assert.equal(res.ok, false)
    assert.match(res.reason, /Cheddar/)
    assert.equal(checkout.validateCheckout(payload({ extras: ['beans'] }), middayToday()).ok, true)
  } finally {
    orderStore.toggleItemStock(key, true)
  }
  assert.equal(checkout.validateCheckout(payload({ extras: ['cheese'] }), middayToday()).ok, true)
})

await test('two lines of the same dish share its stock at checkout', () => {
  openTheShop()
  const p = firstSpud()
  menuStore.adjustProductStock(p.id, 5, 'test', 'seed')
  const payload = (n) => ({ ...webPayload(p), lines: [line(p, 3), { ...line(p, n), lineId: 'other', extras: ['beans'] }] })
  assert.equal(checkout.validateCheckout(payload(2), middayToday()).ok, true)
  assert.equal(checkout.validateCheckout(payload(3), middayToday()).ok, false)
  menuStore.adjustProductStock(p.id, 45, 'test', 'seed')
})

await test('a saved basket follows the menu prices, and a reorder leaves out what cannot be ordered', async () => {
  const cart = await load('/src/hooks/useCart.tsx')
  const [a, b] = menuStore.getProducts().filter((p) => p.category === 'SPUDS')
  const basket = [line(a), { ...line(b), base: 1 }]
  assert.equal(cart.repriceLines(basket, menuStore.getProducts())[1].base, b.price)
  const same = [line(a)]
  assert.equal(cart.repriceLines(same, menuStore.getProducts()), same, 'nothing changed, nothing redrawn')

  const past = [
    { ...line(a, 2), name: 'Old name', base: 1, extras: ['cheese', 'beans', 'gone-topping'], salads: ['salad-lettuce'], notes: 'no butter', priceOverridePence: 1 },
    line(b),
    { productId: 'no-longer-sold', name: 'Pea Fritter', qty: 1 },
    { productId: a.id, name: a.name, qty: 1 }, // an order without option lists
  ]
  const { lines, skipped } = cart.linesForReorder(past, menuStore.getProducts(), { [b.id]: false, 'extra:cheese': false })
  assert.equal(lines.length, 2)
  assert.deepEqual([lines[0].name, lines[0].base, lines[0].qty], [a.name, a.price, 2])
  assert.deepEqual(lines[0].extras, ['beans'])
  assert.deepEqual(lines[0].salads, ['salad-lettuce'])
  assert.equal(lines[0].notes, 'no butter')
  assert.equal(lines[0].priceOverridePence, undefined)
  assert.deepEqual(lines[1].extras, [])
  assert.ok(skipped.includes(b.name) && skipped.includes('Pea Fritter') && skipped.includes('Mature Cheddar'), skipped.join(', '))
})

await test('a delivery to a postcode that does not exist is refused at checkout, not only in the form', async () => {
  openTheShop()
  const p = firstSpud()
  menuStore.adjustProductStock(p.id, 20, 'test', 'seed')
  const delivery = (postcode) => ({
    ...webPayload(p, 3),
    fulfilment: 'delivery',
    customer: { ...customer, streetAddress: '14 Oxford Road', postcode },
  })
  const realFetch = globalThis.fetch
  const calls = []
  try {
    // Royal Mail (via Postcodes.io) says the postcode does not exist.
    globalThis.fetch = async (url) => {
      calls.push(String(url))
      return { status: 404, ok: false, json: async () => ({ status: 404 }) }
    }
    const unknown = await checkout.processCheckout(delivery('HP20 9ZZ'))
    assert.equal(unknown.ok, false, 'a well-formed postcode that is not real is refused')
    assert.match(unknown.reason, /does not exist/)
    assert.ok(calls.some((u) => /postcodes\.io/.test(u)), 'the lookup was asked')
    assert.ok(!calls.some((u) => /openstreetmap/.test(u)), 'no customer location is sent to OpenStreetMap')

    // The lookup is down: the order still goes through on the format check.
    globalThis.fetch = async () => {
      throw new Error('offline')
    }
    const offline = await checkout.processCheckout(delivery('HP20 1SN'))
    assert.equal(offline.ok, true, `the shop keeps taking orders while the lookup is down: ${offline.reason || ''}`)
  } finally {
    globalThis.fetch = realFetch
  }
})

await test('deliveries are limited to a radius of the shop, set in Admin, using the postcode lookup’s coordinates', async () => {
  openTheShop()
  const p = firstSpud()
  menuStore.adjustProductStock(p.id, 30, 'test', 'seed')
  deliverySettings.saveDeliverySettings({ deliveryRadiusMetres: 5000 })
  const delivery = (postcode) => ({
    ...webPayload(p, 3),
    fulfilment: 'delivery',
    customer: { ...customer, streetAddress: '14 Oxford Road', postcode },
  })
  // Market Square to Bedgrove (~2 km) and to Haddenham (~11 km, still HP17).
  assert.ok(verification.distanceMetres({ lat: 51.8162, lng: -0.8127 }, { lat: 51.8075, lng: -0.7865 }) < 2500)
  assert.ok(verification.distanceMetres({ lat: 51.8162, lng: -0.8127 }, { lat: 51.7715, lng: -0.9275 }) > 9000)
  const realFetch = globalThis.fetch
  try {
    const coords = { 'HP218AA': { latitude: 51.8075, longitude: -0.7865 }, 'HP178BB': { latitude: 51.7715, longitude: -0.9275 } }
    globalThis.fetch = async (url) => {
      const pc = String(url).split('/').pop()
      const found = coords[pc]
      return found
        ? { status: 200, ok: true, json: async () => ({ status: 200, result: { postcode: pc, admin_district: 'Buckinghamshire', ...found } }) }
        : { status: 404, ok: false, json: async () => ({ status: 404 }) }
    }
    const near = await checkout.processCheckout(delivery('HP21 8AA'))
    assert.equal(near.ok, true, `2 km away is delivered: ${near.reason || ''}`)
    assert.equal(typeof near.order.customer.latitude, 'number', 'the order keeps the postcode’s coordinates for the driver')
    const far = await checkout.processCheckout(delivery('HP17 8BB'))
    assert.equal(far.ok, false, 'a real HP17 postcode 11 km out is refused')
    assert.match(far.reason, /km from the shop/)
    // The owner widens the radius: the same cached lookup is now deliverable, no new request needed.
    globalThis.fetch = async () => {
      throw new Error('no second lookup expected')
    }
    deliverySettings.saveDeliverySettings({ deliveryRadiusMetres: 15000 })
    const widened = await checkout.processCheckout(delivery('HP17 8BB'))
    assert.equal(widened.ok, true, `radius change applies at once: ${widened.reason || ''}`)
  } finally {
    globalThis.fetch = realFetch
    deliverySettings.saveDeliverySettings({ deliveryRadiusMetres: 5000 })
  }
})

await test('the admin overview counts what was paid: a till sale is revenue, an unpaid web order is not', () => {
  const p = firstSpud()
  menuStore.adjustProductStock(p.id, 20, 'test', 'seed')
  const till = orderStore.createManualCounterOrder({ fulfilment: 'pickup', customer, lines: [line(p)], paymentMethod: 'cash', paymentStatus: 'paid' }, 'Chloe')
  const unpaidWeb = { ...till, id: 'ord-web-unpaid', shortId: 'JS-W-90001', source: 'WEBSITE', status: 'baking', payment: { ...till.payment, status: 'pending_store' } }
  const cancelled = { ...till, id: 'ord-cancelled', shortId: 'JS-T-90002', status: 'cancelled' }
  assert.equal(till.status, 'accepted', 'a counter sale is never marked collected')
  assert.equal(orderStore.isPaidSale(till), true)
  assert.equal(orderStore.isPaidSale(unpaidWeb), false)
  assert.equal(orderStore.isPaidSale(cancelled), false)
  const today = orderStore.getDetailedBusinessAnalytics([till, unpaidWeb, cancelled], 'today')
  assert.equal(today.grossRevenue, till.payment.total, 'the overview used to show £0 for a day of till sales')
  assert.equal(today.completedCount, 1)
  assert.equal(today.dailyRevenue.at(-1).revenue, till.payment.total, 'and the 7-day trend counted unpaid orders')
})

await test('a staff-entered delivery order is charged the same delivery and service fee as the website', () => {
  deliverySettings.saveDeliverySettings({ deliveryFeePence: 400, freeDeliveryThresholdPence: 2500, minOrderPence: 1000 })
  const p = firstSpud()
  menuStore.adjustProductStock(p.id, 20, 'test', 'seed')
  const small = orderStore.createManualCounterOrder(
    { fulfilment: 'delivery', customer, lines: [line(p, 1)], paymentMethod: 'cash', paymentStatus: 'pending_delivery', streetAddress: '14 Oxford Road', postcode: 'HP20 1SN' },
    'Sunny',
  )
  assert.equal(small.payment.deliveryFee, 400, 'the fee set in Admin, not a hard-coded £3.99')
  assert.equal(small.payment.serviceFee, checkout.SERVICE_FEE_PENCE, 'the same 49p service charge as the website, not 99p')
  const web = checkout.priceBasket({ lines: [line(p, 1)], fulfilment: 'delivery', tip: 0 })
  assert.equal(web.deliveryFee + web.serviceFee, small.payment.deliveryFee + small.payment.serviceFee, 'phone and web delivery cost the same')
  const big = orderStore.createManualCounterOrder(
    { fulfilment: 'delivery', customer, lines: [line(p, 6)], paymentMethod: 'cash', paymentStatus: 'pending_delivery', streetAddress: '14 Oxford Road', postcode: 'HP20 1SN' },
    'Sunny',
  )
  assert.equal(big.payment.deliveryFee, 0, 'free delivery over the threshold applies to phone orders too')
  const pickup = orderStore.createManualCounterOrder({ fulfilment: 'pickup', customer, lines: [line(p, 1)], paymentMethod: 'cash', paymentStatus: 'paid' }, 'Sunny')
  assert.equal(pickup.payment.deliveryFee + pickup.payment.serviceFee, 0, 'counter sales carry no fees')
})

await test('"Start trading fresh" does nothing when the server cannot be reached, and clears the open shift when it can', async () => {
  const resetService = await load('/src/services/resetService.ts')
  const memReset = createMemoryBackend()
  await cloud.startCloudSync({ backend: memReset, timers: false })
  while (tillStore.getCurrentShift()) tillStore.closeTillShift('Cleanup', null)
  tillStore.openTillShift('Chloe', 10000)
  const p = firstSpud()
  menuStore.adjustProductStock(p.id, 10, 'test', 'seed')
  orderStore.createManualCounterOrder({ fulfilment: 'pickup', customer, lines: [line(p, 1)], paymentMethod: 'cash', paymentStatus: 'paid' }, 'Chloe')
  const ordersBefore = orderStore.getStoredOrders().length
  assert.ok(ordersBefore > 0)

  memReset.state.fail = true
  const refused = await resetService.resetAllStoreData({ actor: 'Sunny' })
  assert.equal(refused.ok, false, 'offline: the reset is refused rather than wiping this device only')
  assert.match(refused.message, /Nothing was reset/)
  assert.equal(orderStore.getStoredOrders().length, ordersBefore, 'orders untouched')
  assert.ok(tillStore.getCurrentShift(), 'the shift is still open')

  memReset.state.fail = false
  const done = await resetService.resetAllStoreData({ actor: 'Sunny' })
  assert.equal(done.ok, true, done.message)
  assert.equal(tillStore.getCurrentShift(), null, 'the shift the till held in memory is gone too, not written back on the next sale')
  assert.equal(localStorage.getItem('just_spuds_till_active_shift_v1'), null)
  cloud.stopCloudSync()
})

// ---------------------------------------------------------------------------
// PLATFORM: sign-in on a dead line, recovery reloads, small photos
// ---------------------------------------------------------------------------

/** Runs `fn` with every setTimeout a hundred times quicker. */
const inFastTime = async (fn) => {
  const real = globalThis.setTimeout
  globalThis.setTimeout = (cb, ms = 0, ...args) => real(cb, ms / 100, ...args)
  try {
    return await fn()
  } finally {
    globalThis.setTimeout = real
  }
}

await test('server calls give up after a set time instead of hanging', async () => {
  const { requestTimeoutMs, fetchWithTimeout } = supabaseMod
  const base = 'https://placeholder.supabase.co/rest/v1'
  assert.equal(requestTimeoutMs(`${base}/rpc/jsp_check_pin`, 'POST'), 12_000)
  assert.equal(requestTimeoutMs(`${base}/rpc/jsp_orders_put`, 'POST'), 20_000)
  assert.equal(requestTimeoutMs(`${base}/rpc/jsp_sync_list`, 'POST'), 45_000, 'a full download gets longer')
  assert.equal(requestTimeoutMs(`${base}/orders?select=*`), 45_000)
  assert.equal(requestTimeoutMs(`${base}/orders?on_conflict=id`, 'POST'), 20_000)

  const realFetch = globalThis.fetch
  globalThis.fetch = (_url, init) =>
    new Promise((_resolve, reject) => {
      const stop = () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))
      if (init.signal.aborted) stop()
      else init.signal.addEventListener('abort', stop)
    })
  // The time limit does not keep Node running on its own.
  const alive = setInterval(() => {}, 1000)
  try {
    await inFastTime(() => assert.rejects(fetchWithTimeout(`${base}/rpc/jsp_check_pin`, { method: 'POST' }), { name: 'AbortError' }))
    const outer = new AbortController()
    const call = fetchWithTimeout(`${base}/rpc/jsp_check_pin`, { method: 'POST', signal: outer.signal })
    outer.abort()
    await assert.rejects(call, { name: 'AbortError' }, 'the caller can still cancel')
  } finally {
    clearInterval(alive)
    globalThis.fetch = realFetch
  }
})

await test('a PIN on a dead line falls back to this device after a few seconds, and the late session is closed', async () => {
  const staffAuth = await load('/src/services/staffAuth.ts')
  const serverState = await load('/src/services/serverAuthState.ts')
  const slow = createMemoryBackend()
  const person = { id: 'p-1', kind: 'staff', name: 'Amy', role: 'CASHIER', active: true, email: '', hasPin: true, mustChange: false, pinSetAt: null }
  const calls = []
  slow.state.rpc = async (fn, args) => {
    calls.push([fn, args])
    if (fn !== 'jsp_check_pin') return { ok: true, data: { ok: true } }
    await new Promise((r) => setTimeout(r, 8000))
    return { ok: true, data: { ok: true, person, mustChange: false, session: { token: 'late-session', expiresAt: later() } } }
  }
  await cloud.startCloudSync({ backend: slow, timers: false })
  serverState.setDevicePairing('test-device', { id: 'd-1', name: 'Till', pairedAt: later() })
  try {
    await inFastTime(async () => {
      const first = await staffAuth.serverCheckPin('1111', true)
      assert.equal(first.ok, true, 'nobody can sign in offline here yet, so the slow answer is waited for')
      await staffAuth.rememberOfflinePin(person, '1111')
      const second = await staffAuth.serverCheckPin('1111', true)
      assert.equal(second.ok, false)
      assert.equal(second.error, 'network', 'the PIN pad now tries the offline PIN')
      assert.equal(calls.some(([fn]) => fn === 'jsp_sign_out'), false)
      await new Promise((r) => setTimeout(r, 6000))
      assert.deepEqual(calls.filter(([fn]) => fn === 'jsp_sign_out').map(([, a]) => a.p_session), ['late-session'])
    })
  } finally {
    cloud.stopCloudSync()
    staffAuth.forgetAllOfflinePins()
    serverState.resetServerAuthState()
  }
})

await test('Back office left open past 15 minutes stays locked when someone taps it', () => {
  localStorage.removeItem('just_spuds_pin_lock_v1')
  terminalLock.clearAdminPasskey('Sunny') // an earlier test's shop had one
  assert.equal(authStore.loginAdminConsole('2468').ok, true)
  const key = 'just_spuds_admin_vault_v1'
  const held = JSON.parse(localStorage.getItem(key))
  localStorage.setItem(key, JSON.stringify({ ...held, lastActiveAt: Date.now() - 60_000 }))
  authStore.touchAdminVault()
  assert.equal(authStore.isAdminVaultUnlocked(), true, 'a tap inside the 15 minutes keeps it open')
  localStorage.setItem(key, JSON.stringify({ ...held, lastActiveAt: Date.now() - 3 * 60 * 60_000 }))
  authStore.touchAdminVault()
  assert.equal(authStore.isAdminVaultUnlocked(), false, 'the first tap after sleep does not reopen it')
  authStore.logout()
})

await test('a main till set up again as a second till gives up the main till', () => {
  const devId = terminalLock.getLocalDeviceId()
  terminalLock.enrollAndClaimMasterTerminal('Sunny', 'Front till', 'master_till')
  assert.equal(terminalLock.getMasterTerminalInfo().id, devId)
  terminalLock.enrollAndClaimMasterTerminal('Sunny', 'Back till', 'secondary_till')
  assert.equal(terminalLock.getMasterTerminalInfo(), null)
  assert.equal(terminalLock.getThisDeviceUse(), 'secondary_till')
  terminalLock.revokeEnrolledTerminal(devId, 'Sunny')
  localStorage.removeItem('just_spuds_device_use_v1')
})

await test('an automatic recovery reload never loops', async () => {
  const appUpdate = await load('/src/services/appUpdate.ts')
  const had = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage')
  const box = new Map()
  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: { getItem: (k) => box.get(k) ?? null, setItem: (k, v) => box.set(k, String(v)), removeItem: (k) => box.delete(k) },
  })
  try {
    const t0 = 1_800_000_000_000
    const min = 60_000
    assert.equal(appUpdate.recoveryReloadAllowed(t0), true)
    appUpdate.noteRecoveryReload(t0)
    assert.equal(appUpdate.recoveryReloadAllowed(t0 + min - 1), false, 'not twice in a minute')
    assert.equal(appUpdate.recoveryReloadAllowed(t0 + min), true)
    appUpdate.noteRecoveryReload(t0 + min)
    assert.equal(appUpdate.recoveryReloadAllowed(t0 + 3 * min), false, 'it did not help: wait longer')
    appUpdate.noteRecoveryReload(t0 + 6 * min)
    assert.equal(appUpdate.recoveryReloadAllowed(t0 + 35 * min), false)
    assert.equal(appUpdate.recoveryReloadAllowed(t0 + 36 * min), true)
  } finally {
    if (had) Object.defineProperty(globalThis, 'sessionStorage', had)
    else delete globalThis.sessionStorage
  }
  assert.equal(appUpdate.isMissingFileError(new TypeError('Failed to fetch dynamically imported module: https://x/assets/MenuPage-a.js')), true)
  assert.equal(appUpdate.isMissingFileError(new TypeError('error loading dynamically imported module')), true, 'Firefox')
  assert.equal(appUpdate.isMissingFileError(new TypeError('Importing a module script failed.')), true, 'Safari')
  assert.equal(appUpdate.isMissingFileError(new Error("Cannot read properties of undefined (reading 'id')")), false)
})

await test('every small photo exists next to its original, and other paths are left alone', async () => {
  const { readFileSync, existsSync } = await import('node:fs')
  const { webpCopy, LOGO_SMALL } = await load('/src/data/webpImages.ts')
  const listed = [...readFileSync('src/data/webpImages.ts', 'utf8').matchAll(/^ {2}'([^']+)',$/gm)].map((m) => m[1])
  assert.ok(listed.length > 40)
  for (const key of listed) {
    assert.ok(existsSync(`public/assets/${key}`), `${key} is missing`)
    assert.ok(existsSync(`public${webpCopy(`/assets/${key}`)}`), `${key}.webp is missing`)
  }
  assert.ok(existsSync(`public${LOGO_SMALL}`))
  assert.equal(webpCopy('https://example.com/food/spuds/just-cheese.png'), undefined)
  assert.equal(webpCopy('data:image/png;base64,AAAA'), undefined)
})

await test('customers install the website, staff the till, drivers the driver page', async () => {
  const { readFileSync } = await import('node:fs')
  const manifest = (n) => JSON.parse(readFileSync(`public/${n}.json`, 'utf8'))
  assert.equal(manifest('manifest').start_url, '/')
  assert.ok(manifest('manifest').shortcuts.every((s) => !/pos|admin|staff|driver/.test(s.url)))
  assert.deepEqual([manifest('manifest-staff').id, manifest('manifest-staff').start_url], ['/pos', '/pos'], 'tills already installed keep matching')
  assert.equal(manifest('manifest-driver').start_url, '/driver')
})

// ---------------------------------------------------------------------------
section('💷 Refunds, reports and the kitchen board follow what really happened')

const eodReport = await load('/src/services/endOfDayReport.ts')
const MIN = 60_000
const HOUR = 60 * MIN
const rewriteOrder = (id, fn) =>
  localStorage.setItem('just_spuds_orders_v1', JSON.stringify(orderStore.getStoredOrders().map((o) => (o.id === id ? fn(o) : o))))
const aged = (id, ms) => rewriteOrder(id, (o) => ({ ...o, createdAt: new Date(Date.now() - ms).toISOString(), updatedAt: new Date(Date.now() - ms).toISOString() }))
const stocked = (n = 50) => {
  const p = firstSpud()
  menuStore.adjustProductStock(p.id, n, 'test', 'seed')
  return menuStore.getProductById(p.id)
}
const noTill = () => {
  while (tillStore.getCurrentShift()) tillStore.closeTillShift('Cleanup', null)
}
const freshTill = () => {
  noTill()
  tillStore.openTillShift('Chloe', 10000)
}
/** Rings up a counter sale the way the till does: the order, then the shift. */
const tillSale = (over = {}, split = {}) => {
  const o = orderStore.createManualCounterOrder(
    { fulfilment: 'pickup', customer, lines: [line(stocked())], paymentMethod: 'cash', paymentStatus: 'paid', ...over },
    'Chloe',
  )
  tillStore.recordTillSale({ paymentMethod: o.payment.method, totalPence: o.payment.total, orderId: o.shortId, orderUuid: o.id, staffName: 'Chloe', ...split })
  return o
}
const openCheck = (over = {}) =>
  orderStore.createManualCounterOrder(
    { fulfilment: 'pickup', customer, lines: [line(stocked())], paymentMethod: 'in_store', paymentStatus: 'pending_store', ...over },
    'Chloe',
  )
const webPickup = (over = {}) => {
  const p = stocked()
  return orderStore.createNewOrder({ fulfilment: 'pickup', customer, lines: [line(p)], subtotal: p.price, deliveryFee: 0, serviceFee: 0, tip: 0, discount: 0, total: p.price, ...over })
}
const webDelivery = (over = {}) => {
  const p = stocked()
  return webPickup({ fulfilment: 'delivery', deliveryFee: 300, total: p.price + 300, customer: { ...customer, streetAddress: '1 Test Road', postcode: 'HP20 2RS' }, ...over })
}
const DRIVER = { id: 'drv-test-guard', name: 'Test Driver', phone: '07700 900111', vehicle: 'Bike', plate: 'TEST', avatar: '' }

await test('a refunded order stays refunded when the kitchen completes it', () => {
  freshTill()
  const o = tillSale()
  assert.equal(orderStore.refundOrder(o.id, o.payment.total, 'Wrong order', 'Sunny', 'cash').ok, true)
  const paidAt = orderStore.getOrderById(o.id).payment.paidAt
  const done = orderStore.updateOrderStatus(o.id, 'collected')
  assert.equal(done.payment.status, 'refunded')
  assert.equal(done.payment.paidAt, paidAt)
  assert.equal(orderStore.isPaidSale(done), false)

  const d = webDelivery()
  rewriteOrder(d.id, (x) => ({ ...x, payment: { ...x.payment, status: 'refunded' } }))
  assert.equal(orderStore.bypassDeliveryPin(d.id, 'No PIN', 'Sunny').order.payment.status, 'refunded')
})

await test('cancelling a paid order gives back each part of a split payment, once, on the till', () => {
  freshTill()
  const total = firstSpud().price
  const o = tillSale(
    { paymentMethod: 'split', splitDetails: [{ method: 'cash', amount: 300 }, { method: 'card', amount: total - 300 }] },
    { splitCashPence: 300, splitCardPence: total - 300 },
  )
  assert.equal(tillStore.getCurrentShift().expectedCash, 10300)
  assert.deepEqual(orderStore.getCancelRefund(o), { amount: total, cash: 300, card: total - 300, onTill: true, tillOpenHere: true })
  orderStore.refundOrder(o.id, 100, 'Cold', 'Sunny', 'cash')
  const res = orderStore.cancelOrder(o.id, 'Wrong order', { actor: 'Sunny' })
  assert.equal(res.ok, true, res.message)
  assert.deepEqual([res.refund.cash, res.refund.card], [200, total - 300], 'less the £1 already given back')
  assert.equal(tillStore.getCurrentShift().expectedCash, 10000)
  assert.equal(tillStore.getCurrentShift().refundsTotal, total)
  assert.equal(res.order.cancellation.refundAmount, total - 100)
  assert.equal(orderStore.refundedPence(res.order), total)
  assert.ok(audit.getAuditLogs().some((l) => l.action === 'order.cancelled' && l.target === `#${o.shortId}` && l.actor === 'Sunny'))
})

await test('a sale taken on a till is not cancelled without one; money no till saw is noted as such', () => {
  freshTill()
  const o = tillSale()
  noTill()
  const refused = orderStore.cancelOrder(o.id, 'Changed mind')
  assert.equal(refused.ok, false)
  assert.equal(refused.code, 'needs_till')
  assert.equal(orderStore.getOrderById(o.id).status, 'accepted')
  assert.equal(orderStore.cancelOrder(o.id, 'Changed mind', { allowWithoutTill: true }).refund.till, null)

  // never on a till: cancelling leaves the drawer alone
  const manual = orderStore.createManualCounterOrder({ fulfilment: 'pickup', customer, lines: [line(stocked())], paymentMethod: 'cash', paymentStatus: 'paid' }, 'Office')
  freshTill()
  const res = orderStore.cancelOrder(manual.id, 'Test')
  assert.equal(res.ok, true)
  assert.equal(tillStore.getCurrentShift().expectedCash, 10000)
  assert.equal(res.order.payment.refunds[0].tillShiftId, undefined)
  const r = eodReport.buildEndOfDayReport({ shift: tillStore.getCurrentShift(), orders: [res.order], products: [], vatRegistered: false })
  assert.deepEqual(r.refundsAway.map((x) => [x.orderShortId, x.amount]), [[manual.shortId, manual.payment.total]])
})

await test('a refund with no till open says so', () => {
  noTill()
  const o = orderStore.createManualCounterOrder({ fulfilment: 'pickup', customer, lines: [line(stocked())], paymentMethod: 'cash', paymentStatus: 'paid' }, 'Office')
  const res = orderStore.refundOrder(o.id, 100, 'Cold', 'Sunny')
  assert.equal(res.ok, true)
  assert.equal(res.recordedOnTill, false)
  assert.match(res.message, /No till is open/)
})

await test('a full refund can take the order off the kitchen screen in the same step', () => {
  freshTill()
  const o = tillSale()
  const left = menuStore.getProductById(o.lines[0].productId).stockQuantity
  const res = orderStore.refundOrder(o.id, o.payment.total, 'Wrong order', 'Sunny', 'cash', { cancelOrder: true })
  assert.equal(res.order.status, 'cancelled')
  assert.equal(res.order.cancellation.refundAmount, o.payment.total)
  assert.equal(tillStore.getCurrentShift().expectedCash, 10000, 'refunded once')
  assert.equal(menuStore.getProductById(o.lines[0].productId).stockQuantity, left + 1)
})

await test('food that was already made does not go back into stock', () => {
  const o = openCheck()
  const id = o.lines[0].productId
  const left = menuStore.getProductById(id).stockQuantity
  orderStore.updateOrderStatus(o.id, 'baking')
  const res = orderStore.cancelOrder(o.id, 'Walked out')
  assert.equal(res.order.cancellation.stockRestored, false)
  assert.equal(menuStore.getProductById(id).stockQuantity, left)
  assert.ok(audit.getAuditLogs().some((l) => l.action === 'stock.waste' && l.target === `#${o.shortId}`))
  assert.match(res.order.timeline.at(-1).description, /Nothing was charged/)
})

await test('a price agreed on an unpaid order is what the till charges, and is not read as a refund', () => {
  freshTill()
  const o = openCheck({ lines: [line(stocked(), 2)] })
  const agreed = o.payment.total - 400
  const fixed = orderStore.applyManualFix(o.id, { adjustedTotal: agreed, paymentStatus: 'pending_store' }, 'Late', 'Sunny')
  assert.equal(fixed.ok, true, fixed.message)
  assert.equal(orderStore.refundedPence(fixed.order), 0)
  const paid = orderStore.settleOpenOrder(o.id, { lines: fixed.order.lines, discount: fixed.order.payment.discount, paymentMethod: 'cash', actor: 'Chloe' })
  assert.equal(paid.payment.total, agreed)
  assert.equal(orderStore.refundOrder(o.id, agreed - 100, 'Cold', 'Sunny', 'cash').ok, true)
  assert.equal(orderStore.refundOrder(o.id, 101, 'Cold', 'Sunny', 'cash').ok, false)
  assert.equal(orderStore.refundOrder(o.id, 100, 'Cold', 'Sunny', 'cash').order.payment.status, 'refunded', 'two part refunds add up')

  assert.match(orderStore.applyManualFix(o.id, { adjustedTotal: 1 }, 'x', 'Sunny').message, /Refund on the till/)
  assert.throws(() => orderStore.manualOverrideOrder(o.id, { adjustedTotal: 1 }, 'x', 'Sunny'), /Refund on the till/)
  assert.equal(orderStore.applyManualFix(openCheck().id, { adjustedTotal: 99999 }, 'x', 'Sunny').ok, false, 'a higher price would be lost at the till')
  // saved by an older version: only the second one is a refund
  assert.equal(orderStore.refundedPence({ payment: { status: 'paid', total: 600, manualAdjustment: { originalTotal: 1000, adjustedTotal: 600 } } }), 0)
  assert.equal(orderStore.refundedPence({ payment: { status: 'paid', total: 1000, manualAdjustment: { originalTotal: 1000, adjustedTotal: 600 } } }), 400)
})

await test('Manual Fix "cancelled" really cancels, and bringing the order back asks for payment again', () => {
  freshTill()
  const o = tillSale()
  const id = o.lines[0].productId
  const left = menuStore.getProductById(id).stockQuantity
  const off = orderStore.applyManualFix(o.id, { status: 'cancelled', paymentStatus: 'paid', adjustedTotal: o.payment.total }, 'Mistake', 'Sunny')
  assert.equal(off.order.payment.status, 'refunded')
  assert.equal(tillStore.getCurrentShift().expectedCash, 10000)
  assert.equal(menuStore.getProductById(id).stockQuantity, left + 1)
  const on = orderStore.applyManualFix(o.id, { status: 'accepted', paymentStatus: 'refunded' }, 'They came back', 'Sunny')
  assert.equal(on.order.payment.status, 'pending_store')
  assert.equal(on.order.cancellation, undefined)
  assert.equal(orderStore.refundedPence(on.order), 0)
  assert.equal(menuStore.getProductById(id).stockQuantity, left)
})

await test('the daily report takes refunds off, and its tenders add up to the takings', () => {
  noTill()
  const base = tillSale()
  const total = base.payment.total
  const split = { ...base, id: 'z-split', shortId: 'JS-T-1', payment: { ...base.payment, method: 'split', splitDetails: [{ method: 'cash', amount: 200 }, { method: 'online', amount: total - 200 }] } }
  const part = { ...base, id: 'z-part', shortId: 'JS-T-2', payment: { ...base.payment, method: 'card', refundedPence: 150 } }
  const full = { ...base, id: 'z-full', shortId: 'JS-T-3', payment: { ...base.payment, status: 'refunded' } }
  const unpaid = { ...base, id: 'z-unpaid', shortId: 'JS-T-4', status: 'cancelled', payment: { ...base.payment, status: 'pending_store' } }
  const z = orderStore.generateZReport([base, split, part, full, unpaid])
  assert.equal(z.grandTotal, total * 3 - 150)
  assert.equal(z.cashTotal + z.cardTotal + z.digitalPayTotal + z.otherTotal, z.grandTotal)
  assert.deepEqual([z.cashTotal, z.cardTotal, z.digitalPayTotal], [total + 200, total - 150, total - 200])
  assert.equal(z.refundedTotal, total + 150, 'a cancelled order nobody paid for is not a refund')
  assert.equal(z.salesBeforeRefunds - z.partRefundsTotal, z.grandTotal)
  assert.equal(z.vatStandardAmount, 0, 'no VAT number, no VAT')
  assert.equal(z.netSalesExVat, z.grandTotal)

  // ordered yesterday, paid today: today's money
  const preorder = { ...base, id: 'z-pre', createdAt: new Date(Date.now() - 24 * HOUR).toISOString() }
  assert.equal(orderStore.generateZReport([preorder]).orderCount, 1)
  assert.equal(orderStore.getDetailedBusinessAnalytics([preorder, part], 'today').grossRevenue, total * 2 - 150)
})

await test('a delivery paid after the last till closed is on the next report, and on one report only', async () => {
  freshTill()
  const d = webDelivery({ paymentMethod: 'cash' })
  const shift = tillStore.getCurrentShift()
  orderStore.updateOrderStatus(d.id, 'delivered', { paidBy: 'driver_device' })
  const paid = orderStore.getOrderById(d.id)
  assert.equal(paid.payment.method, 'driver_device')
  const at = (ms) => new Date(Date.now() + ms).toISOString()
  const night = { ...shift, id: 'night', status: 'closed', openedAt: at(-9 * HOUR), closedAt: at(-1 * HOUR), sales: [], report: { deliveries: { orderIds: [] } } }
  const morning = { ...shift, id: 'morning', openedAt: at(-5 * MIN), sales: [] }
  const late = { ...paid, payment: { ...paid.payment, paidAt: at(-30 * MIN) } }
  const report = (s, others) => eodReport.buildEndOfDayReport({ shift: s, orders: [late], products: [], vatRegistered: false, otherShifts: others })
  assert.equal(report(morning, [night]).deliveries.orders, 1)
  assert.deepEqual(report(morning, [night]).deliveries.orderIds, [late.id])
  const other = { ...night, id: 'other', report: { deliveries: { orderIds: [late.id] } } }
  assert.equal(report(morning, [night, other]).deliveries.orders, 0, 'the other till already reported it')
  assert.equal(report(morning).takings.taken, 0, 'an empty log is an empty till, not somebody else’s sales')
})

await test('VAT on refunds is shown on the end-of-day report', () => {
  freshTill()
  const o = tillSale()
  orderStore.refundOrder(o.id, 120, 'Cold', 'Sunny', 'cash')
  const input = { shift: tillStore.getCurrentShift(), orders: orderStore.getStoredOrders(), products: menuStore.getProducts().map((p) => ({ ...p, vatRate: 20 })) }
  assert.equal(eodReport.buildEndOfDayReport({ ...input, vatRegistered: true }).sales.refundTax, 20)
  assert.equal(eodReport.buildEndOfDayReport({ ...input, vatRegistered: false }).sales.refundTax, undefined)
  assert.equal(tillStore.getOpenShiftsLive()[0].takings, o.payment.total - 120)
  noTill()
})

await test('back on sale hands the item back to its stock count; toppings can be sold out too', () => {
  const p = stocked(5)
  const soldOut = () => menuStore.isProductSoldOut(menuStore.getProductById(p.id), orderStore.getMenuStockOverrides())
  orderStore.toggleItemStock(p.id, false)
  assert.equal(soldOut(), true)
  orderStore.toggleItemStock(p.id, true)
  assert.equal(p.id in orderStore.getMenuStockOverrides(), false)
  menuStore.adjustProductStock(p.id, 0, 'test', 'count')
  assert.equal(soldOut(), true, 'sells out by itself again')
  orderStore.toggleItemStock(p.id, true)
  assert.equal(soldOut(), false, 'staff can still sell it anyway')
  menuStore.adjustProductStock(p.id, 10, 'test', 'count')
  assert.equal(orderStore.syncStockOverrideAfterCount(p.id, 10), 'ok')
  assert.equal(p.id in orderStore.getMenuStockOverrides(), false)
  orderStore.toggleItemStock(p.id, false)
  assert.equal(orderStore.syncStockOverrideAfterCount(p.id, 10), 'still_off')
  orderStore.toggleItemStock(p.id, true)

  const extra = menuStore.getExtras()[0]
  const key = orderStore.optionStockKey('extra', extra.id)
  const l = { ...line(p), extras: [extra.id] }
  assert.deepEqual(orderStore.soldOutOptions([l]), [])
  orderStore.toggleItemStock(key, false)
  assert.equal(orderStore.isOptionSoldOut('extra', extra.id), true)
  assert.equal(orderStore.isOptionSoldOut('sauce', extra.id), false)
  assert.equal(orderStore.soldOutOptions([l, l]).length, 1)
  orderStore.toggleItemStock(key, true)
  assert.equal(key in orderStore.getMenuStockOverrides(), false)
})

await test('extra items on an order already sent: food reopens it, a can of drink does not', () => {
  const o = openCheck()
  ;['baking', 'ready_for_pickup'].forEach((s) => orderStore.updateOrderStatus(o.id, s))
  const can = { ...line(stocked()), productId: 'can-test', name: 'Can', category: 'COLD_DRINKS', base: 100 }
  const drink = orderStore.addLinesToOpenOrder(o.id, [...o.lines, can], 'Chloe')
  assert.deepEqual([drink.ok, drink.toKitchen, drink.order.status, drink.added.length], [true, false, 'ready_for_pickup', 1])
  assert.equal(drink.order.payment.total, o.payment.total + 100)
  const p = stocked(20)
  const food = orderStore.addLinesToOpenOrder(o.id, [line(p)], 'Chloe')
  assert.deepEqual([food.toKitchen, food.order.status], [true, 'accepted'])
  assert.equal(menuStore.getProductById(p.id).stockQuantity, 19)
  assert.equal(orderStore.addLinesToOpenOrder(o.id, food.added, 'Chloe').ok, false, 'a second tap adds nothing')
  const paid = orderStore.settleOpenOrder(o.id, { lines: food.order.lines, discount: 0, paymentMethod: 'cash', actor: 'Chloe' })
  assert.equal(menuStore.getProductById(p.id).stockQuantity, 19, 'stock is taken once')
  assert.equal(paid.payment.total, food.order.payment.total)
  assert.equal(orderStore.addLinesToOpenOrder(o.id, [line(p)], 'Chloe').ok, false, 'paid: a new sale')
})

await test('pre-orders ring until their slot; an old order stops ringing without counting as silenced', () => {
  settle()
  const now = Date.now()
  const at = (mins) => orderStore.collectionSlot(new Date(now + mins * MIN), new Date(now))
  const mk = (over) => ({ id: 'ring', shortId: 'JS-W-1', source: 'WEBSITE', status: 'placed', fulfilment: 'pickup', createdAt: new Date(now).toISOString(), ...over })
  const rings = (o) => orderAlerts.isAwaitingAcceptance(o, now)
  const longAgo = new Date(now - 12 * HOUR).toISOString()
  assert.equal(rings(mk({ ...at(60), createdAt: new Date(now - 31 * MIN).toISOString() })), true)
  assert.equal(rings(mk({ createdAt: longAgo, isScheduled: true, scheduledFor: new Date(now + 2 * HOUR).toISOString() })), true, 'placed 12 hours ago for later')
  assert.equal(rings(mk({ createdAt: longAgo, isScheduled: true, scheduledFor: new Date(now - HOUR).toISOString() })), false, 'slot gone')
  assert.equal(rings(mk({ createdAt: new Date(now - 45 * MIN).toISOString() })), true)
  assert.equal(rings(mk({ createdAt: new Date(now - 7 * HOUR).toISOString() })), false)
  assert.equal(rings(mk({ status: 'accepted' })), false)

  const o = webOrder()
  orderAlerts.reconcileOrderAlerts(orderStore.getStoredOrders())
  assert.equal(alertBus.getActiveAlerts().length, 1)
  orderAlerts.reconcileOrderAlerts(orderStore.getStoredOrders(), now + 7 * HOUR)
  assert.equal(alertBus.getActiveAlerts().length, 0)
  assert.equal(alertBus.isOrderAlertAcknowledged(o.id), false)
  settle()

  orderAlerts.markTicketAutoPrinted(o.id)
  assert.equal(orderAlerts.wasTicketAutoPrinted(o.id), true)
  assert.equal(orderAlerts.wasTicketAutoPrinted('other'), false)
})

await test('a voucher used on an order the shop cancelled can be used again', async () => {
  const loyalty = await load('/src/services/loyaltyStore.ts')
  const voucher = { code: 'FREESPUD-TEST01', rewardId: 'r', title: 'Free spud', discountPence: 500, minOrderPence: 0, issuedAt: new Date().toISOString(), usedAt: new Date().toISOString(), usedOnOrderId: 'ord-v' }
  localStorage.setItem('just_spuds_loyalty_v2', JSON.stringify({ ...loyalty.getLoyaltyState(), pending: [], vouchers: [voucher] }))
  const used = () => JSON.parse(localStorage.getItem('just_spuds_loyalty_v2')).vouchers[0].usedOnOrderId
  loyalty.settleLoyaltyFromOrders([])
  assert.equal(used(), 'ord-v', 'kept while the order is only missing')
  loyalty.settleLoyaltyFromOrders([{ id: 'ord-v', status: 'cancelled' }])
  assert.equal(used(), undefined)
  localStorage.removeItem('just_spuds_loyalty_v2')
})

await test('allergy notes are never filed under till bookkeeping; "heat in oven" is not eating in', async () => {
  const notes = await load('/src/utils/kitchenNotes.ts')
  const vat = await load('/src/services/vat.ts')
  for (const text of ['PAID extra for no nuts, nut allergy', 'Customer is coeliac - till told', 'ALLERGY: sesame, order by phone']) {
    assert.ok(notes.parseKitchenNotes(text).note.includes(text.split(',')[0]), text)
  }
  const eatIn = (kitchenNotes) => vat.isEatIn({ kitchenNotes, customer: {} })
  assert.equal(eatIn('Please heat in oven'), false)
  assert.equal(eatIn('[POS TILL #01] EAT IN'), true)
  assert.equal(eatIn('EAT_IN'), true)
})

await test('finished food is never LATE, deliveries have their own limit, long waits read as hours', () => {
  const now = Date.now()
  const t = (mins, over = {}) => orderStore.getOrderPrepTiming({ createdAt: new Date(now - mins * MIN).toISOString(), status: 'accepted', fulfilment: 'pickup', ...over }, now)
  for (const status of ['ready_for_pickup', 'ready_for_delivery', 'driver_assigned', 'order_collected', 'out_for_delivery']) {
    assert.deepEqual([t(40, { status }).isOverdue, t(40, { status }).badgeLabel], [false, ''], status)
  }
  assert.equal(t(9).isWarn, false)
  assert.equal(t(10).isWarn, true)
  assert.equal(t(15).isOverdue, true)
  assert.equal(t(20, { fulfilment: 'delivery' }).badgeLabel, '')
  assert.equal(t(25, { fulfilment: 'delivery' }).badgeLabel, 'DUE SOON')
  assert.equal(t(35, { fulfilment: 'delivery' }).badgeLabel, 'LATE')
  assert.equal(t(95).timerLabel, '1h 35m')
  const late = t(26 * 60, { isScheduled: true, scheduledFor: new Date(now - 5 * MIN).toISOString() })
  assert.deepEqual([late.badgeLabel, late.timerLabel], ['LATE', '+5m'])
  const promised = { deliveryDetails: { promisedAt: new Date(now + 20 * MIN).toISOString() } }
  assert.equal(t(16, promised).isOverdue, false, 'the promised time counts')
})

await test('accepting with a ready time promises it to the customer, and starting the oven keeps it', () => {
  const o = webPickup()
  const a = orderStore.updateOrderStatus(o.id, 'accepted', { readyInMins: 30 })
  assert.equal(a.etaMinutes, 30)
  assert.match(a.estimatedDeliveryTime, /^Ready about \d\d:\d\d$/)
  assert.equal(orderStore.promisedTime(a).minsLeft, 30)
  assert.equal(orderStore.promisedTime(a, new Date(Date.now() + HOUR)).minsLeft, 0, 'never negative')
  assert.equal(orderStore.updateOrderStatus(o.id, 'baking').etaMinutes, 30)
  assert.equal(orderRows.rowToOrder(orderRows.orderToRow(a)).deliveryDetails.promisedAt, a.deliveryDetails.promisedAt, 'reaches other devices')
  assert.match(orderStore.updateOrderStatus(webDelivery().id, 'accepted', { readyInMins: 45 }).estimatedDeliveryTime, /^With you about/)
  const plain = orderStore.updateOrderStatus(webPickup().id, 'accepted')
  assert.equal(orderStore.promisedTime(plain), null)
})

await test('the kitchen board shows today; settled leftovers clear in one go, unpaid ones are kept', () => {
  noTill()
  const now = new Date()
  const old = tillSale()
  const refunded = tillSale()
  orderStore.refundOrder(refunded.id, refunded.payment.total, 'Cold', 'Sunny')
  const unpaid = openCheck()
  const recalled = tillSale()
  orderStore.updateOrderStatus(recalled.id, 'collected')
  ;[old, refunded, unpaid, recalled].forEach((o) => aged(o.id, 49 * HOUR))
  orderStore.recallCompletedOrder(recalled.id)
  const fresh = openCheck()
  const get = (o) => orderStore.getOrderById(o.id)
  assert.equal(orderStore.isOnKitchenBoard(get(fresh), now), true)
  assert.equal(orderStore.isOnKitchenBoard(get(old), now), false)
  assert.equal(orderStore.isOnKitchenBoard(get(recalled), now), true, 'recalled today')
  const slot = orderStore.collectionSlot(new Date(now.getTime() + 26 * HOUR), now)
  assert.equal(orderStore.isOnKitchenBoard({ ...get(old), ...slot }, now), true, 'a pre-order for tomorrow')
  const earlier = orderStore.getEarlierKitchenOrders(orderStore.getStoredOrders(), now).map((o) => o.id)
  assert.ok([old, refunded, unpaid].every((o) => earlier.includes(o.id)) && !earlier.includes(fresh.id))

  const res = orderStore.clearEarlierOrders([old.id, refunded.id, unpaid.id], 'Chloe')
  assert.equal(res.cleared, 2)
  assert.deepEqual(res.left.map((o) => o.id), [unpaid.id])
  assert.equal(get(old).status, 'collected')
  assert.equal(get(refunded).payment.status, 'refunded')
  assert.equal(get(unpaid).status, 'accepted')
  orderStore.updateOrderStatus(recalled.id, 'collected')
  const done = orderStore.getCompletedToday(orderStore.getStoredOrders(), now)
  assert.equal(done[0].id, recalled.id, 'last completed first')
  assert.ok(!done.some((o) => o.id === old.id), 'cleared leftovers do not flood it')
})

await test('kitchen columns: longest wait first, pre-orders by slot; extra items ring once; sample drivers are not online', async () => {
  const board = await load('/src/pages/staff/kitchenBoard.ts')
  const now = new Date(2026, 5, 10, 12, 0)
  const at = (id, minsAgo, over = {}) => ({ id, createdAt: new Date(now.getTime() - minsAgo * 60_000).toISOString(), status: 'accepted', fulfilment: 'pickup', timeline: [], ...over })
  const pre = at('pre', 300, orderStore.collectionSlot(new Date(2026, 5, 10, 12, 15), now))
  const list = [at('new', 2), pre, at('old', 12)]
  assert.deepEqual(board.oldestFirst(list, now).map((o) => o.id), ['old', 'new', 'pre'])
  assert.equal(list[0].id, 'new', 'the stored list is not reordered')

  const o = openCheck()
  const first = board.newExtraItems(null, [orderStore.getOrderById(o.id)])
  assert.equal(first.added.length, 0, 'loading the screen does not ring')
  orderStore.addLinesToOpenOrder(o.id, [{ ...line(stocked()), lineId: 'extra-line' }], 'Chloe')
  const more = orderStore.getOrderById(o.id)
  const second = board.newExtraItems(first.seen, [more])
  assert.deepEqual(second.added.map((x) => x.id), [o.id])
  assert.equal(board.newExtraItems(second.seen, [more]).added.length, 0)

  const { SEED_DRIVERS } = await load('/src/services/driverStore.ts')
  assert.equal(board.isDriverOnline(SEED_DRIVERS), false)
  const real = { ...SEED_DRIVERS[0], id: 'drv-real', name: 'Real Driver', isOnline: true, status: 'ACTIVE' }
  assert.equal(board.isDriverOnline([real]), true)
  assert.equal(board.isDriverOnline([{ ...real, status: 'SUSPENDED' }]), false)
})

await test('undoing a mistaken "delivered" puts the status and the payment back', () => {
  const o = webDelivery({ paymentMethod: 'cash' })
  ;['accepted', 'baking', 'out_for_delivery'].forEach((s) => orderStore.updateOrderStatus(o.id, s))
  orderStore.updateOrderStatus(o.id, 'delivered', { paidBy: 'driver_device' })
  const back = orderStore.undoCompletedOrder(o.id, 'Chloe')
  assert.deepEqual([back.status, back.payment.status, back.payment.method, back.payment.paidAt], ['out_for_delivery', 'pending_delivery', 'cash', undefined])
  orderStore.updateOrderStatus(o.id, 'delivered')
  assert.equal(orderStore.recallCompletedOrder(o.id).status, 'out_for_delivery', 'not offered to the drivers again')

  const paid = tillSale()
  orderStore.updateOrderStatus(paid.id, 'collected')
  const again = orderStore.undoCompletedOrder(paid.id)
  assert.deepEqual([again.status, again.payment.status], ['accepted', 'paid'], 'money taken on the till stays taken')
})

await test('accepted pre-orders wait under Later, sorted by slot, and ring once when it is time', () => {
  const now = new Date(2026, 5, 10, 10, 0)
  const pre = (id, at, over = {}) => ({ id, createdAt: now.toISOString(), status: 'accepted', fulfilment: 'pickup', timeline: [], ...orderStore.collectionSlot(at, now), ...over })
  const six = pre('six', new Date(2026, 5, 10, 18, 0))
  const one = pre('one', new Date(2026, 5, 10, 13, 0))
  const tomorrow = pre('tomorrow', new Date(2026, 5, 11, 12, 30))
  const isNew = pre('new', new Date(2026, 5, 10, 13, 0), { status: 'placed' })
  const asap = { id: 'asap', createdAt: now.toISOString(), status: 'accepted', fulfilment: 'pickup', timeline: [] }
  const all = [six, isNew, tomorrow, asap, one]
  const { live, later: held } = orderStore.splitHeldPreorders(all, now)
  assert.deepEqual(live.map((o) => o.id), ['new', 'asap'])
  assert.deepEqual(held.map((o) => o.id), ['one', 'six', 'tomorrow'])
  assert.equal(orderStore.preorderSlotLabel(one, now), '13:00')
  assert.match(orderStore.preorderSlotLabel(tomorrow, now), /11.*12:30$/)

  const first = orderStore.preordersToStart(null, all, now)
  assert.equal(first.start.length, 0)
  const due = orderStore.preordersToStart(first.held, all, new Date(2026, 5, 10, 12, 45))
  assert.deepEqual(due.start.map((o) => o.id), ['one'])
  assert.equal(orderStore.preordersToStart(due.held, all, new Date(2026, 5, 10, 12, 46)).start.length, 0)
})

await test('a forgotten clock-out gets its real finish time, and does not block the next shift', () => {
  const user = { id: 'staff-forgot', name: 'Forgetful', role: 'cashier' }
  const start = new Date(Date.now() - 20 * HOUR).toISOString()
  const entry = timeclock.clockIn(user)
  const stored = JSON.parse(localStorage.getItem('just_spuds_timeclock_v1')).map((e) => (e.id === entry.id ? { ...e, clockIn: start } : e))
  assert.equal(timeclock.needsFinishTime(entry), false)
  assert.equal(timeclock.needsFinishTime(stored.find((e) => e.id === entry.id)), true)
  assert.equal(timeclock.closeTimecard(entry.id, new Date(Date.now() + HOUR).toISOString(), 'Sunny').ok, false, 'not in the future')
  assert.equal(timeclock.closeTimecard(entry.id, new Date(Date.now() - HOUR).toISOString(), 'Sunny').ok, false, 'not before the start')
  const finish = new Date(new Date(entry.clockIn).getTime() + 1).toISOString()
  const res = timeclock.closeTimecard(entry.id, finish, 'Sunny')
  assert.equal(res.ok, true, res.message)
  assert.equal(timeclock.getActiveTimeclockEntry(user.id), undefined)
  assert.ok(audit.getAuditLogs().some((l) => l.action === 'timeclock.corrected'))
})

await test('driver actions respect the order’s state, and a delivery is credited once', () => {
  driverStore.saveDrivers([...driverStore.getDrivers().filter((d) => d.id !== DRIVER.id), { ...driverStore.SEED_DRIVERS[0], ...DRIVER, deliveriesCompletedCount: 0, todayEarningsPence: 0 }])
  const me = () => driverStore.getDrivers().find((d) => d.id === DRIVER.id)
  const o = webDelivery()
  orderStore.updateOrderStatus(o.id, 'accepted')
  assert.equal(orderStore.sendOrderToDrivers(o.id).ok, true)
  assert.equal(orderStore.claimDeliveryOrder(o.id, DRIVER).ok, true)
  assert.equal(orderStore.sendOrderToDrivers(o.id).ok, false, 'already has a driver')
  assert.equal(orderStore.failDriverDelivery(o.id, 'someone-else', 'x').ok, false)
  assert.equal(orderStore.cancelDriverDelivery(o.id, 'someone-else', 'x').ok, false)
  orderStore.driverCollectedOrder(o.id, DRIVER.id)
  const pin = orderStore.getOrderById(o.id).deliveryDetails.deliveryPin
  const done = orderStore.completeDriverDeliveryWithPin(o.id, DRIVER.id, pin, false, 'cash')
  assert.equal(done.ok, true, done.message)
  assert.equal(done.order.payment.method, 'cash')
  assert.equal(orderStore.completeDriverDeliveryWithPin(o.id, DRIVER.id, pin).ok, false)
  assert.equal(me().todayEarningsPence, orderStore.driverPayFor(o))
  orderStore.recallCompletedOrder(o.id)
  assert.equal(orderStore.completeDriverDeliveryWithPin(o.id, DRIVER.id, pin).ok, true)
  assert.equal(me().deliveriesCompletedCount, 1, 'not credited twice')

  const gone = webDelivery()
  orderStore.cancelOrder(gone.id, 'x')
  assert.equal(orderStore.bypassDeliveryPin(gone.id, 'x', 'Sunny').ok, false)
  assert.equal(orderStore.unassignDriverFromOrder(gone.id, 'x', 'Sunny').ok, false)
  assert.equal(orderStore.getOrderById(gone.id).status, 'cancelled')
  driverStore.saveDrivers(driverStore.getDrivers().filter((d) => d.id !== DRIVER.id))
})

await test('phone orders can be for later, a missing number stays blank, and order numbers do not repeat', () => {
  const at = new Date()
  at.setDate(at.getDate() + 1)
  at.setHours(13, 30, 0, 0)
  const o = openCheck({ source: 'PHONE', customerPhone: '  ', ...orderStore.collectionSlot(at) })
  assert.equal(o.customer.phone, '')
  assert.equal(o.scheduleTime, '1:30 PM')
  assert.equal(orderStore.isForLaterDay(o), true)
  assert.equal(orderStore.getOrderPrepTiming(o).isScheduledHold, true)
  assert.equal(orderStore.getDetailedBusinessAnalytics([{ ...o, customer: { name: 'A', phone: '' } }], 'all').crmCustomers.length, 0)

  const random = Math.random
  const taken = o.shortId.replace(/\D/g, '')
  const same = (Number(taken) - 10000 + 0.5) / 90000
  let calls = 0
  Math.random = () => (calls++ === 0 ? same : random())
  try {
    const next = openCheck()
    assert.notEqual(next.shortId.replace(/\D/g, ''), taken, 'the same digits were drawn first, under another prefix')
    assert.match(next.shortId, /^JS-T-\d{5}$/)
  } finally {
    Math.random = random
  }
})

await test('customers are told about a refund only when there was one', async () => {
  const notify = await load('/src/services/notificationService.ts')
  assert.match(notify.customerStatusMessage({ status: 'cancelled', payment: { status: 'pending_store' } }).body, /Nothing was charged/)
  assert.match(notify.customerStatusMessage({ status: 'cancelled', payment: { status: 'refunded' } }).body, /refunded/)
})

section('🖨️ Print queue, drawer slips and report slips')

const printer = await load('/src/services/receiptPrinter.ts')
const printerBridge = await load('/src/services/printerBridge.ts')
const driverCash = await load('/src/services/driverCash.ts')
const fits = (blocks) => {
  for (const cols of [48, 42, 32]) {
    for (const l of receiptDoc.receiptText(blocks, cols).split('\n')) assert.ok(l.length <= cols, `wider than ${cols}: "${l}"`)
  }
  return receiptDoc.receiptText(blocks, 48)
}
/** Plays the part of ReceiptPrintHost: prints each slip it is given, in order. */
const printHost = () => {
  const printed = []
  const stop = printer.subscribePrintJobs((job) => {
    if (!job) return
    printed.push(job)
    setTimeout(() => printer.finishPrintJob(job.id), 0)
  })
  return { printed, stop }
}
const pause = (ms) => new Promise((r) => setTimeout(r, ms))

await test('two kitchen tickets sent together both print, in order', async () => {
  const old = printHost()
  await pause(50) // anything earlier tests left waiting
  old.stop()
  const host = printHost()
  const [a, b] = [openCheck(), openCheck()]
  void printer.printKitchenTicket(a)
  void printer.printKitchenTicket(b)
  void printer.printExtraItemsTicket(a, [line(firstSpud())])
  assert.equal(host.printed.length, 1, 'the second waits until the first is done')
  await pause(50)
  assert.equal(host.printed.length, 3)
  const heads = host.printed.map((j) => j.blocks.find((x) => x.t === 'number').text)
  assert.deepEqual(heads, [a, b, a].map((o) => `#${receiptDoc.orderNumber(o.shortId)}`))
  host.stop()
})

await test('a ticket for extra items lists only those, with the allergy note', () => {
  const order = openCheck({ notes: '[TILL: Till 1] EAT IN • Nut allergy • Cashier: Chloe' })
  const added = { ...line(firstSpud(), 2), name: 'Extra Baguette' }
  const text = fits(receiptDoc.extraItemsTicketDoc(order, [added]))
  assert.match(text, /EXTRA ITEMS\s+#/)
  assert.match(text, /2 x Extra Baguette/)
  assert.match(text, /Nut allergy/i)
  assert.ok(!text.includes(order.lines[0].name), 'nothing the kitchen already has')
  assert.ok(!/\d+\.\d\d/.test(text), 'no prices')
})

await test('on the Windows printer the drawer is opened by a slip, and the till says so honestly', async () => {
  const kick = await printerBridge.kickCashDrawer()
  assert.deepEqual([kick.success, kick.sent], [false, false], 'nothing can be sent to the drawer on this route')

  const host = printHost()
  const res = await printer.printDrawerSlip('Making change', 'Chloe')
  assert.equal(res.success, true)
  assert.match(res.message, /Slip sent/)
  const text = fits(host.printed[0].blocks)
  assert.match(text, /Making change/)
  assert.match(text, /Staff\s+Chloe/)
  await pause(20)

  tillStore.updateTillSettings({ kickDrawerOnCash: false })
  const off = await printer.printDrawerSlip('Making change', 'Chloe')
  tillStore.updateTillSettings({ kickDrawerOnCash: true })
  assert.equal(off.success, false)
  await pause(20)
  assert.equal(host.printed.length, 1, 'no slip when opening the drawer is switched off')
  host.stop()
})

await test('a serial printer gets the drawer signal and the receipt one after the other', async () => {
  const before = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  const writes = []
  let locked = false
  let stuck = false
  const port = {
    writable: {
      getWriter() {
        if (locked) throw new TypeError('WritableStream is locked')
        locked = true
        return {
          write: (data) => (stuck ? Promise.reject(new Error('jammed')) : pause(15).then(() => void writes.push(data))),
          releaseLock: () => void (locked = false),
          abort: () => Promise.resolve(),
        }
      },
    },
    close: async () => {},
  }
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { serial: { requestPort: async () => port, getPorts: async () => [port] } } })
  const host = printHost()
  try {
    assert.equal((await printerBridge.connectSerialPrinter(9600)).ok, true)
    const order = openCheck()
    const drawer = printerBridge.kickCashDrawer()
    const slip = await printer.printOrderReceipt(order)
    assert.deepEqual([slip.ok, slip.via], [true, 'direct'])
    assert.deepEqual((await drawer).sent, true)
    assert.equal(writes.length, 2)
    assert.deepEqual([...writes[0]], [0x1b, 0x70, 0x00, 0x19, 0xfa], 'the drawer first')
    assert.ok(writes[1].length > 100, 'then the receipt')
    assert.equal(host.printed.length, 0, 'nothing goes to the Windows printer')

    const said = await printer.printDrawerSlip('No sale', 'Chloe')
    assert.deepEqual(said, { success: true, message: 'Drawer opened' })
    assert.equal(writes.length, 2, 'the drawer was opened a moment ago: it is not opened twice')

    // A failed slip goes to the Windows printer and does not block the next one.
    stuck = true
    assert.equal((await printer.printOrderReceipt(order)).via, 'browser')
    stuck = false
    assert.equal((await printer.printOrderReceipt(order)).via, 'direct')
  } finally {
    await printerBridge.disconnectDirectPrinter()
    await pause(20)
    host.stop()
    if (before) Object.defineProperty(globalThis, 'navigator', before)
    else delete globalThis.navigator
  }
})

await test('the payment lines on a receipt minus the change always make the total', () => {
  const sale = openCheck()
  const paidLines = (payment, opts) => {
    const order = { ...sale, payment: { ...sale.payment, status: 'paid', total: 990, ...payment } }
    const rows = receiptDoc.customerReceiptDoc(order, { business: shopBiz, ...opts }).filter((b) => b.t === 'row')
    const of = (name) => rows.filter((r) => r.left === name).map((r) => Math.round(parseFloat(r.right) * 100))
    const sum = (list) => list.reduce((n, v) => n + v, 0)
    assert.equal(sum([...of('Card'), ...of('Cash'), ...of('Payment link')]) - sum(of('Change')), 990)
    return { card: of('Card'), cash: of('Cash') }
  }
  paidLines({ method: 'cash' }, { cashTendered: 2000, changeDue: 1010 })
  const split = { method: 'split', splitDetails: [{ method: 'card', amount: 500 }, { method: 'cash', amount: 490 }] }
  assert.deepEqual(paidLines(split, { cashTendered: 1000, changeDue: 510 }), { card: [500], cash: [1000] })
  assert.deepEqual(paidLines(split, {}), { card: [500], cash: [490] }, 'a reprint shows what was kept')
  const twoCash = { method: 'split', splitDetails: [{ method: 'cash', amount: 500 }, { method: 'cash', amount: 490 }] }
  assert.deepEqual(paidLines(twoCash, { cashTendered: 1000, changeDue: 10 }).cash, [1000])
})

await test('the back office daily report prints: shop address, refunds listed, VAT only when registered', () => {
  const base = openCheck()
  const paid = (id, payment) => ({ ...base, id, shortId: `JS-T-${id}`, payment: { ...base.payment, status: 'paid', method: 'card', paidAt: new Date().toISOString(), ...payment } })
  const report = orderStore.generateZReport([
    paid('1', {}),
    paid('2', { refundedPence: 150 }),
    paid('3', { status: 'refunded' }),
    paid('4', { method: 'complimentary' }),
  ])
  const text = fits(receiptDoc.zReportDoc(report, shopBiz))
  assert.match(text, /HP20 1SN/)
  assert.match(text, /#JS-T-2 part\s+-1\.50/)
  assert.match(text, /#JS-T-3 in full/)
  assert.match(text, /Not VAT-registered/)
  assert.ok(!/Total VAT/.test(text))
  const printedTotal = Math.round(parseFloat(text.match(/TAKINGS\s+£(\d+\.\d\d)/)[1]) * 100)
  assert.equal(printedTotal, report.grandTotal)
  const withVat = fits(receiptDoc.zReportDoc({ ...report, vatRegistered: true, vatBands: [{ rate: 20, gross: 1200, vat: 200 }], vatStandardAmount: 200 }, shopBiz))
  assert.match(withVat, /20% on 12\.00\s+2\.00/)
})

await test('driver cash handed in raises the expected cash, not the takings, and has its own line', async () => {
  while (tillStore.getCurrentShift()) tillStore.closeTillShift('Cleanup', null)
  const eod = await load('/src/services/endOfDayReport.ts')
  assert.equal(driverCash.recordDriverCash('Ali', 500, 'Chloe'), false, 'no till open: nothing is recorded')
  tillStore.openTillShift('Chloe', 10000)
  const order = webDelivery({ paymentMethod: 'cash' })
  const done = orderStore.updateOrderStatus(order.id, 'delivered', { paidBy: 'cash' })
  assert.equal(done.payment.method, 'cash')

  const build = () => {
    const shift = tillStore.getCurrentShift()
    const raw = eod.buildEndOfDayReport({ shift, orders: orderStore.getStoredOrders(), products: menuStore.getProducts(), vatRegistered: false })
    return { shift, report: driverCash.withDriverCash(raw, shift) }
  }
  const first = build()
  assert.ok(driverCash.driverCashCollected(first.report, first.shift, orderStore.getStoredOrders()).some((x) => x.amount >= done.payment.total))

  assert.equal(driverCash.recordDriverCash('Ali', 700, 'Chloe'), true)
  assert.equal(driverCash.recordDriverCash('Ali', 300, 'Chloe'), true)
  tillStore.recordCashFloatAdjustment('pay_in', 2000, 'Coins from the bank', 'Chloe', 'float')
  const { shift, report } = build()
  assert.equal(shift.expectedCash, 13000)
  assert.equal(report.takings.taken, 0)
  assert.equal(report.drawer.expected, 13000)
  assert.equal(report.drawer.floatAdjust, 2000, 'the float line is only the float')
  assert.deepEqual(report.driverCash, [{ driver: 'Ali', amount: 1000 }])
  const text = fits(receiptDoc.endOfDayDoc(report, shopBiz))
  assert.match(text, /Cash from driver Ali\s+10\.00/)
  assert.match(text, /handed in to the till\s+10\.00/)
  assert.match(text, /All deliveries today/)
  tillStore.closeTillShift('Chloe', null)
})

await test('the till report prints refunds made away from the till, and VAT after refunds', async () => {
  const eod = await load('/src/services/endOfDayReport.ts')
  tillStore.openTillShift('Chloe', 10000)
  const r = eod.buildEndOfDayReport({ shift: tillStore.getCurrentShift(), orders: [], products: menuStore.getProducts(), vatRegistered: true })
  const at = new Date().toISOString()
  const full = {
    ...r,
    sales: { ...r.sales, tax: 417, refunds: 900, refundTax: 150 },
    refundsAway: [{ at, orderShortId: 'JS-W-12345', amount: 1000, cash: 1000, card: 0, reason: 'Late', staff: 'Owner' }],
  }
  const text = fits(receiptDoc.endOfDayDoc(full, shopBiz))
  assert.match(text, /VAT after refunds\s+2\.67/)
  assert.match(text, /REFUNDED AWAY FROM THE TILL/)
  assert.match(text, /#JS-W-12345 cash \(Owner\)\s+-10\.00/)
  // A report frozen before these were added still prints.
  const { refundsAway: _a, ...old } = full
  const oldText = fits(receiptDoc.endOfDayDoc({ ...old, sales: { ...old.sales, refundTax: undefined } }, shopBiz))
  assert.ok(!/AWAY|after refunds/.test(oldText))
  tillStore.closeTillShift('Chloe', null)
})

await test('polling starts even while the first call to the server hangs', async () => {
  const mem = createMemoryBackend()
  let answer
  mem.state.rpc = () => new Promise((r) => (answer = () => r({ ok: true, data: { ok: true } })))
  const listen = window.addEventListener
  const heard = []
  window.addEventListener = (type) => void heard.push(type)
  try {
    const starting = cloud.startCloudSync({ backend: mem })
    assert.ok(heard.includes('online'), 'ready to sync before the server has answered')
    answer()
    await starting
  } finally {
    cloud.stopCloudSync()
    window.addEventListener = listen
  }
})

// --- Back office ---------------------------------------------------------------
const adminForms = await load('/src/pages/admin/components/adminForms.ts')
const photoUpload = await load('/src/pages/admin/components/photoUpload.ts')
const orderLabels = await load('/src/pages/admin/components/orderLabels.ts')

await test('back office amounts are read as typed, and only changed delivery settings are saved', () => {
  assert.equal(adminForms.parsePounds('2.75'), 275)
  assert.equal(adminForms.parsePounds('10'), 1000)
  assert.equal(adminForms.parsePounds('£1,000.50'), 100050)
  for (const bad of ['', '-1', 'abc', '1.2.3', 'NaN']) assert.equal(adminForms.parsePounds(bad), null, bad)

  const saved = {
    deliveryFeePence: 400, freeDeliveryThresholdPence: 2500, minOrderPence: 1000, deliveryRadiusMetres: 5000,
    orderingPausedTitle: 'Paused', orderingPausedMessage: 'Back soon', isOnlineOrderingEnabled: true,
  }
  const form = adminForms.deliveryFormFrom(saved)
  assert.deepEqual(adminForms.readDeliveryForm(form, saved).changes, {}, 'an untouched form changes nothing')
  assert.deepEqual(adminForms.readDeliveryForm({ ...form, fee: '2.75' }, saved).changes, { deliveryFeePence: 275 })
  assert.deepEqual(adminForms.readDeliveryForm({ ...form, radiusKm: '0.1' }, saved).changes, { deliveryRadiusMetres: 500 })
  assert.equal(adminForms.readDeliveryForm({ ...form, freeOver: '' }, saved).ok, false)
  assert.equal(adminForms.readDeliveryForm({ ...form, pausedTitle: ' ' }, saved).ok, false)
  const other = { ...form, freeOver: '30.00', fee: '5.00' }
  const merged = adminForms.reseedDeliveryForm({ ...form, fee: '2.7' }, form, other)
  assert.equal(merged.fee, '2.7', 'the box being typed in is left alone')
  assert.equal(merged.freeOver, '30.00')
})

await test('vouchers: bad amounts are refused, and a courtesy code cannot be guessed from the name', () => {
  const form = { code: 'team20', type: 'percent', discount: '20', minOrder: '10', description: '' }
  assert.equal(adminForms.readPromoForm(form).promo.code, 'TEAM20')
  for (const bad of [{ discount: '-5' }, { discount: '120' }, { discount: '' }, { minOrder: '' }, { code: '' }, { type: 'fixed', discount: '0' }]) {
    assert.equal(adminForms.readPromoForm({ ...form, ...bad }).ok, false, JSON.stringify(bad))
  }
  const a = adminForms.courtesyVoucher("Zoë O'Neil")
  const b = adminForms.courtesyVoucher("Zoë O'Neil")
  assert.match(a.code, /^VIP-[A-Z0-9]+-[A-Z0-9]{6}$/)
  assert.notEqual(a.code, b.code)
  assert.match(adminForms.courtesyVoucher('李').code, /^VIP-GUEST-/)
  menuStore.savePromoCode(a)
  assert.ok(menuStore.getRedeemablePromo(a.code))
  menuStore.savePromoCode({ ...a, expiresAt: new Date(Date.now() - 1000).toISOString() })
  assert.equal(menuStore.getRedeemablePromo(a.code), undefined, 'expired')
  menuStore.deletePromoCode(a.code)
})

await test('ending a built-in voucher or the Mini Spud offer is not undone by the next read', async () => {
  menuStore.deletePromoCode('LUNCHDEAL')
  assert.equal(menuStore.getRedeemablePromo('LUNCHDEAL'), undefined)
  const ended = menuStore.getPromoCodes().find((p) => p.code === 'LUNCHDEAL')
  assert.equal(ended.active, false)
  menuStore.savePromoCode({ ...ended, active: true })

  const { MINI_SPUD_OFFER } = await load('/src/data/menu.ts')
  const offer = menuStore.getProductById(MINI_SPUD_OFFER.id)
  menuStore.deleteProduct(MINI_SPUD_OFFER.id)
  assert.equal(menuStore.getProductById(MINI_SPUD_OFFER.id), undefined)
  menuStore.saveProduct(menuStore.getProducts()[0])
  assert.equal(menuStore.getProductById(MINI_SPUD_OFFER.id), undefined, 'still gone after another save')
  menuStore.saveProduct(offer)
  assert.ok(menuStore.getProductById(MINI_SPUD_OFFER.id))
})

await test('restocking through the product editor puts a sold-out item back on sale', () => {
  const p = menuStore.getProducts().find((x) => x.available && x.category === 'SPUDS')
  menuStore.adjustProductStock(p.id, 0, 'Test', 'sold out')
  assert.equal(menuStore.isProductSoldOut(menuStore.getProductById(p.id), {}), true)
  assert.equal(menuStore.saveProduct({ ...menuStore.getProductById(p.id), stockQuantity: 20 }), true)
  assert.equal(menuStore.isProductSoldOut(menuStore.getProductById(p.id), {}), false)
  menuStore.saveProduct({ ...menuStore.getProductById(p.id), available: false })
  menuStore.saveProduct({ ...menuStore.getProductById(p.id), stockQuantity: 25 })
  assert.equal(menuStore.getProductById(p.id).available, false, 'taken off sale by hand stays off')
  menuStore.saveProduct({ ...menuStore.getProductById(p.id), available: true })
})

await test('resetting the menu keeps stock, vouchers and shop details, and can be undone', () => {
  const p = menuStore.getProducts().find((x) => x.category === 'SPUDS' && x.available)
  const settings = menuStore.getStoreSettings()
  menuStore.adjustProductStock(p.id, 7, 'Test', 'count')
  menuStore.saveProduct({ ...menuStore.getProductById(p.id), price: p.price + 111 })
  menuStore.saveProduct({ ...p, id: 'own-dish', name: 'Own dish', barcode: undefined })
  menuStore.savePromoCode({ code: 'KEEPME', discountPercent: 5, minOrderPence: 0, description: 'x', active: true })

  assert.ok(menuStore.resetMenuToDefaults() > 0)
  assert.equal(menuStore.getProductById('own-dish'), undefined)
  assert.notEqual(menuStore.getProductById(p.id).price, p.price + 111)
  assert.equal(menuStore.getProductById(p.id).stockQuantity, 7)
  assert.ok(menuStore.getRedeemablePromo('KEEPME'))
  assert.deepEqual(menuStore.getStoreSettings(), settings)

  assert.ok(menuStore.getMenuBackupTime())
  assert.equal(menuStore.restoreMenuBackup(), true)
  assert.ok(menuStore.getProductById('own-dish'))
  assert.equal(menuStore.getProductById(p.id).price, p.price + 111)
  assert.equal(menuStore.getMenuBackupTime(), null)
  menuStore.deleteProduct('own-dish')
  menuStore.deletePromoCode('KEEPME')
  menuStore.saveProduct({ ...menuStore.getProductById(p.id), price: p.price, stockQuantity: 45 })
})

await test('items without a barcode get one each, and a dish listing gluten is never gluten-free', () => {
  const codes = menuStore.getProducts().map((p) => p.barcode)
  assert.equal(new Set(codes).size, codes.length)
  const p = menuStore.getProducts().find((x) => x.category === 'SPUDS')
  menuStore.saveProduct({ ...p, allergens: ['Gluten'], glutenFree: true, tags: ['Gluten-Free Friendly', 'Popular'] })
  const saved = menuStore.getProductById(p.id)
  assert.equal(saved.glutenFree, false)
  assert.deepEqual(saved.tags, ['Popular'])
  menuStore.saveProduct(p)
})

await test('the allergen editor covers all 14 and never mixes up peanuts and nuts', () => {
  assert.equal(adminForms.ALLERGEN_CHOICES.length, 14)
  assert.deepEqual(adminForms.toAllergenChoices(['Milk', 'Eggs', 'Peanuts']), ['Dairy', 'Egg', 'Peanuts'])
  assert.deepEqual(adminForms.toAllergenChoices(['None', 'Gluten']), ['Gluten'])
  assert.deepEqual(adminForms.toAllergenChoices(['Something else']), ['Something else'], 'unknown text is kept')
  const list = [{ id: 'cheese', label: 'Cheese' }]
  assert.match(adminForms.newOptionProblem('Cheese!', list), /already on the list/)
  assert.ok(adminForms.newOptionProblem('!!!', list))
  assert.equal(adminForms.newOptionProblem('Chorizo', list), null)
})

await test('ready-made photos exist, and an uploaded photo is made small or refused', async () => {
  const { existsSync } = await import('node:fs')
  for (const preset of photoUpload.IMAGE_PRESETS) assert.ok(existsSync(new URL(`../public${preset.url}`, import.meta.url)), preset.url)
  const encode = (side, quality) => 'data:image/webp;base64,' + 'A'.repeat(Math.round(side * quality * 300))
  assert.ok(photoUpload.smallestGoodPhoto(encode).length <= photoUpload.MAX_PHOTO_CHARS)
  assert.equal(photoUpload.smallestGoodPhoto(() => 'data:image/webp;base64,' + 'A'.repeat(500_000)), null)
})

await test('the cancel prompt says what goes back, and stops when the sale needs a till', () => {
  const back = { amount: 1000, cash: 600, card: 400, onTill: true, tillOpenHere: true }
  assert.match(orderLabels.cancelPrompt('JS-1', back).text, /£6\.00 cash \+ £4\.00 card/)
  assert.equal(orderLabels.cancelPrompt('JS-1', { ...back, tillOpenHere: false }).ok, false)
  assert.match(orderLabels.cancelPrompt('JS-1', { ...back, onTill: false }).text, /not recorded on a till/)
  assert.equal(orderLabels.canCancel({ status: 'out_for_delivery' }), false)
})

section('🧾 The ticket on the till')

const tillTicket = await load('/src/services/tillTicket.ts')
const draftTicket = (lines, over = {}) => ({
  cartLines: lines, customerName: 'Bob', buzzerNumber: '', tableNumber: '', orderType: 'takeaway',
  discountPercent: 0, discountFixedPence: 0, discountReason: '', tipPence: 0, updatedAt: new Date().toISOString(), ...over,
})

await test('split by guest: each guest pays their own share, however they pay it', () => {
  assert.deepEqual(tillTicket.guestShare(1500, 0, 2), { portion: 750, guest: 1, share: 750 })
  assert.deepEqual(tillTicket.guestShare(1500, 300, 2), { portion: 750, guest: 1, share: 450 }, 'one guest paying in two parts is still guest 1')
  assert.deepEqual(tillTicket.guestShare(1500, 750, 2), { portion: 750, guest: 2, share: 750 })
  assert.equal(tillTicket.guestShare(1000, 668, 3).share, 332, 'the last guest pays what is left')
  assert.equal(tillTicket.guestShare(1500, 500, 0).share, 1000, 'no split: all that is left')
})

await test('split by item: the fixed discount is shared and adds up to the penny', () => {
  for (const [fixed, rest, subtotal] of [[100, 333, 1000], [1000, 400, 1000], [55, 999, 1001]]) {
    const { kept, rest: moved } = tillTicket.splitFixedDiscount(fixed, rest, subtotal)
    assert.equal(kept + moved, fixed)
    assert.ok(moved <= rest && kept <= subtotal - rest, 'never more than the goods on either part')
  }
  assert.equal(tillTicket.ticketDiscount(1000, 10, 0), 100)
  assert.equal(tillTicket.ticketDiscount(300, 0, 500), 300)
})

await test('a part payment survives a reload, on a new ticket and on an open order', () => {
  const tenders = [{ method: 'card', amount: 500 }]
  const draft = draftTicket([line(firstSpud(), 2)])
  tillTicket.savePayment({ tenders, covers: 2 })
  assert.deepEqual(tillTicket.resumePayment(draft).tenders, tenders)
  assert.equal(tillTicket.resumePayment(null), null, 'no ticket, nothing to resume')

  const order = sell()
  const extra = line(firstSpud(), 1)
  tillTicket.savePayment({ orderId: order.id, tenders, covers: 0, ticket: draftTicket([...order.lines, extra]) })
  const back = tillTicket.resumePayment(null)
  assert.equal(back.order.id, order.id)
  assert.equal(tillTicket.unsentLines(back.ticket.cartLines, back.order).length, 1, 'the item not sent yet is still there')

  orderStore.cancelOrder(order.id, 'On another till')
  const gone = tillTicket.resumePayment(draft)
  assert.equal(gone.handBack, 'refund £5.00 on the card machine')
  assert.equal(gone.tenders.length, 0)
  assert.equal(gone.ticket, draft)
  tillTicket.savePayment(null)
  assert.equal(tillTicket.resumePayment(draft), null)
})

await test('stock warning comes once, when the ticket passes the count', () => {
  const p = { ...firstSpud(), stockQuantity: 2 }
  assert.equal(tillTicket.oversoldWarning(p, 1, 2, {}), null)
  assert.match(tillTicket.oversoldWarning(p, 2, 3, {}), /^Only 2 /)
  assert.equal(tillTicket.oversoldWarning(p, 3, 4, {}), null, 'not again on every tap')
  assert.equal(tillTicket.oversoldWarning(p, 3, 2, {}), null)
  assert.equal(tillTicket.oversoldWarning({ ...p, stockQuantity: 0 }, 0, 1, { [p.id]: true }), null, 'put back on sale by hand')
  assert.equal(tillTicket.oversoldWarning({ ...p, stockQuantity: undefined }, 0, 9, {}), null)
})

await test('a new table or name on an open order is saved, and the customer note is kept', () => {
  const order = sell({ tableNumber: '7', notes: 'TAKEAWAY • No onions • Table #7', source: 'TILL' })
  const details = { name: 'Ann', buzzer: '3', table: '9', type: 'eat_in' }
  assert.equal(tillTicket.saveOrderDetails(order.id, details), true)
  const saved = orderStore.getOrderById(order.id)
  assert.equal(saved.customer.name, 'Ann')
  assert.equal(saved.customer.tableNumber, '9')
  assert.match(saved.kitchenNotes, /No onions/)
  assert.match(saved.kitchenNotes, /Table #9/)
  assert.ok(!/#7/.test(saved.kitchenNotes))
  assert.equal(tillTicket.orderTypeOf(saved), 'eat_in')
  assert.equal(tillTicket.withOrderDetails(saved, details), saved, 'nothing changed, nothing written')
})

await test('a held ticket keeps tip, discount and phone; a full till refuses to hold it', async () => {
  const held = await load('/src/services/heldTickets.ts')
  const ticket = {
    customer: 'Bob', lines: [{ ...line(firstSpud(), 2), base: 500 }], type: 'phone', heldBy: 'Chloe',
    discountPercent: 10, discountReason: '10% - Regular customer', tipPence: 100, attachedCustomer: { name: 'Bob', phone: '07700 900000', visits: 1, lifetimeSpendPence: 0 },
  }
  const t = held.holdTicket(ticket)
  assert.equal(held.heldTicketTotal(t), 1000)
  const back = held.takeHeldTicket(t.id)
  assert.equal(back.attachedCustomer.phone, '07700 900000')
  assert.equal(back.tipPence, 100)
  await withFullStorage((k) => k.includes('held_tickets'), () => assert.equal(held.holdTicket(ticket), null))
  assert.equal(held.getHeldTickets().length, 0)
})

await test('receipts: no emoji, and a long dish name wraps under itself', () => {
  assert.equal(receiptDoc.printable('🥔 Cheesy Spud ⭐').trim(), 'Cheesy Spud')
  assert.equal(receiptDoc.printable('Crème brûlée £2'), 'Crème brûlée £2')
  const rows = receiptDoc.receiptText([{ t: 'item', qty: 2, name: 'Chicken Peri Peri Tikka Loaded Jacket Potato', right: '17.98' }], 32).split('\n').filter(Boolean)
  assert.ok(rows.length > 1 && rows.every((l) => l.length <= 32))
  assert.match(rows[0], /^2 x Chicken/)
  assert.match(rows.at(-1), /17\.98$/)
  assert.match(rows[1], /^ {4}\S/)
})

await test('the new version pop-up is for the till only', async () => {
  const { isTillAddress } = await load('/src/services/appUpdate.ts')
  const at = (url) => isTillAddress(new URL(url))
  for (const u of ['https://pos.justspuds.uk/', 'https://www.justspuds.uk/pos', 'https://pos.justspuds.uk/till']) assert.equal(at(u), true, u)
  for (const u of ['https://pos.justspuds.uk/staff', 'https://pos.justspuds.uk/cfd', 'https://pos.justspuds.uk/admin', 'https://admin.justspuds.uk/', 'https://www.justspuds.uk/', 'https://www.justspuds.uk/driver']) assert.equal(at(u), false, u)
})

await test('the Windows till setup file starts silent printing on the till\'s own address', async () => {
  const w = await load('/src/services/windowsLauncher.ts')
  const bat = w.windowsLauncher({ url: w.tillUrl('https://pos.justspuds.uk'), browser: 'chrome' })
  assert.ok(bat.startsWith('<# :\r\n@echo off\r\n'))
  assert.ok(!/[^\r]\n/.test(bat) && !/[^\x00-\x7f]/.test(bat), 'Windows line endings, plain ASCII')
  assert.ok(!bat.includes('__URL__') && !bat.includes('__BROWSER__'))
  assert.ok(bat.includes("'https://pos.justspuds.uk/?silentprint=1'"))
  for (const flag of ['--kiosk-printing', '--use-system-default-printer']) assert.ok(bat.includes(flag))
  assert.equal(w.tillUrl('https://www.justspuds.uk'), 'https://www.justspuds.uk/pos')
  assert.equal(w.tillUrl('https://admin.justspuds.uk'), 'https://pos.justspuds.uk/')
  assert.equal(w.currentBrowser('Mozilla/5.0 Chrome/150 Safari/537.36 Edg/150'), 'msedge')
  assert.equal(w.currentBrowser('Mozilla/5.0 Chrome/150 Safari/537.36'), 'chrome')
})

// ---------------------------------------------------------------------------
await vite.close()
console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
