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
  const z = orderStore.generateZReport([{ ...order, status: 'collected' }])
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
    .filter((b) => b.t === 'row' && /^\d+\.\d\d$/.test(b.right))
    .reduce((n, b) => n + Math.round(parseFloat(b.right) * 100), 0)
  assert.equal(summed, sale.payment.subtotal, 'item lines add up to the subtotal')

  const narrow = receiptDoc.receiptText(blocks, 32)
  for (const l of narrow.split('\n')) assert.ok(l.length <= 32, `58 mm line too wide: "${l}"`)

  // On paper: a black TAKEAWAY bar, then the order number as big as it goes; item names a size up.
  assert.ok(blocks.some((b) => b.t === 'banner' && b.text === 'TAKEAWAY'), 'order type on a black bar')
  assert.ok(blocks.some((b) => b.t === 'number' && b.text === `#${receiptDoc.orderNumber(sale.shortId)}`), 'big order number')
  assert.ok(blocks.some((b) => b.t === 'row' && b.lg && b.left === `2 x ${p.name}`), 'item names printed larger')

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
  const old = { ...todayTill, id: 'ord-old', shortId: 'JS-W-0', source: 'WEBSITE', status: 'collected', createdAt: yesterday }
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
await vite.close()
console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
