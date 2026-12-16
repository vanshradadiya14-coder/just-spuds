/**
 * REAL-TIME ORDER STORE & EVENT BUS
 * ---------------------------------
 * Handles persistent orders, real-time cross-tab synchronization via BroadcastChannel,
 * live status state transitions, cancellation with refund logic, and admin sound alerts.
 */
import { lineUnitPrice, type CartLine } from '../hooks/useCart'
import { optionLabel } from '../data/menu'
import { stationForLine } from '../utils/lineText'
import { recordDriverDeliveryCompletion } from './driverStore'
import { sourceFromShortId } from './supabaseOrderSync'
import { isVatRegistered, ordersVat, type VatBand } from './vat'
import {
  isCloudSyncConfigured,
  isStaffDevice,
  markDocChanged,
  markOrdersChanged,
  pendingOrderIds,
  registerDoc,
  registerOrders,
  registerUnpairedHandler,
  syncNow,
  withdrawUnsentOrder,
} from './cloudSync'
import { keepPaymentTaken } from './sync/mergeOrders'
import { isoMs, stampAfter } from './sync/stamp'
import { makeRoom, noteWrite, registerSpaceSaver, setItemMakingRoom } from './sync/storageSpace'
import { logAuditEvent } from './auditStore'
import { getSharedAudioContext } from './printerBridge'
import { deductStockForOrderLines, getBusinessDetails, getProducts, isOutOfStock, restoreStockForOrderLines } from './menuStore'
import { findTillSale, getCurrentShift, getRecordedRefunds, recordOnlineOrderInShift, recordTillRefund, wasTillOpenWithoutLog } from './tillStore'
import { releaseLoyaltyOrder, settleLoyaltyFromOrders } from './loyaltyStore'
import { deliveryCharges } from './deliverySettingsStore'
import { SITE } from '../data/site'

/** The "your first one's on us" voucher — valid on a customer's first order only. */
export const FIRST_ORDER_CODE = SITE.offer.code.toUpperCase()

export type OrderSource = 'WEBSITE' | 'TILL' | 'PHONE' | 'STAFF'

export type OrderStatus =
  | 'placed'                  // Customer placed order, waiting for kitchen acceptance
  | 'accepted'                // Kitchen accepted, ticket queued
  | 'baking'                  // In oven / preparing fresh toppings
  | 'quality_check'           // Quality check & packing into insulated thermal bag
  | 'ready_for_delivery'      // Dispatched to drivers, waiting for a driver to claim
  | 'driver_assigned'         // Driver claimed the delivery, heading to store
  | 'driver_arrived_at_store' // Driver arrived at Market Square store
  | 'order_collected'         // Driver collected the hot food from counter
  | 'out_for_delivery'        // Courier on the road to customer doorstep
  | 'ready_for_pickup'        // Ready on pickup rack at Market Square counter
  | 'delivered'               // Handed to customer at door with PIN verification
  | 'collected'               // Handed to customer at counter
  | 'failed_delivery'         // Delivery attempt failed (customer unreachable, etc.)
  | 'cancelled'               // Cancelled with refund

export type PaymentMethod = 'in_store' | 'driver_device' | 'cash' | 'card' | 'apple_pay' | 'google_pay' | 'complimentary' | 'split'

export interface DriverInfo {
  id: string
  name: string
  avatar: string
  rating: number
  deliveriesCount: number
  vehicle: string
  plate: string
  phone: string
}

export interface DeliveryDetails {
  deliveryPin?: string // 4-digit code e.g. '4821'
  dispatchRequestedAt?: string
  assignedDriverId?: string
  assignedDriverName?: string
  assignedDriverPhone?: string
  assignedDriverVehicle?: string
  assignedDriverReg?: string
  assignedDriverAvatar?: string
  assignedAt?: string
  arrivedAtStoreAt?: string
  collectedAt?: string
  deliveredAt?: string
  driverCancelReason?: string
  driverCancelNote?: string
  failedReason?: string
  failedNote?: string
  rejectedDriverIds?: string[]
  /** When staff promised the order would be ready (pickup) or at the door (delivery). Also used for pickups. */
  promisedAt?: string
}

export interface CustomerInfo {
  name: string
  phone: string
  email: string
  streetAddress?: string
  postcode?: string
  /** Postcode centre from the lookup at checkout, for the distance check and the driver's map. */
  latitude?: number
  longitude?: number
  instructions?: string
  buzzerNumber?: string
  tableNumber?: string
}

export interface SplitTenderPortion {
  method: 'cash' | 'card' | 'online'
  amount: number // in pence
  note?: string
  paidAt?: string
}

/** One time money was given back on an order. */
export interface OrderRefund {
  at: string
  amount: number
  cash: number
  card: number
  reason: string
  staff: string
  /** The till shift it was recorded on. Missing = no till recorded it, so no drawer figure includes it. */
  tillShiftId?: string
  tillName?: string
}

export interface OrderPayment {
  method: PaymentMethod
  status: 'paid' | 'pending_delivery' | 'pending_store' | 'pending_cash' | 'refunded'
  cardLast4?: string
  cardBrand?: string
  subtotal: number
  deliveryFee: number
  serviceFee: number
  tip: number
  discount: number
  total: number
  /** Voucher behind `discount` (web orders), so staff can see what a discount was for. */
  promoCode?: string
  paidAt?: string
  paidNote?: string
  /** Staff member who took the payment on the till (sales-by-employee on the end-of-day report). */
  takenBy?: string
  splitDetails?: SplitTenderPortion[]
  /** Given back so far, all refunds together (pence). Read it with refundedPence(order): older orders do not have it. */
  refundedPence?: number
  refunds?: OrderRefund[]
  /** What completing the order changed to "paid", so undoing a mistaken "done" can put it back. */
  statusBeforeCompletion?: OrderPayment['status']
  methodBeforeCompletion?: PaymentMethod
  manualAdjustment?: {
    originalTotal: number
    adjustedTotal: number
    reason: string
    adjustedBy: string
    adjustedAt: string
  }
}

export interface OrderCancellation {
  cancelledAt: string
  reason: string
  refundAmount: number
  refundStatus: 'processed' | 'not_applicable'
  /** Whether cancelling put the items back into stock (false = the food was already made). */
  stockRestored?: boolean
}

export interface OrderReview {
  rating: number
  tags: string[]
  comment: string
  createdAt: string
}

export interface OrderManualOverride {
  id: string
  overriddenAt: string
  overriddenBy: string
  reason: string
  changesSummary: string
  previousStatus?: OrderStatus
}

export interface OrderAdminNote {
  id: string
  timestamp: string
  author: string
  note: string
}

export interface Order {
  id: string
  shortId: string
  source: OrderSource
  createdAt: string
  status: OrderStatus
  fulfilment: 'delivery' | 'pickup'
  customer: CustomerInfo
  lines: CartLine[]
  payment: OrderPayment
  estimatedDeliveryTime: string
  etaMinutes: number
  isScheduled?: boolean
  scheduledFor?: string
  scheduleDate?: string
  scheduleTime?: string
  kitchenNotes?: string
  driver?: DriverInfo
  deliveryDetails?: DeliveryDetails
  cancellation?: OrderCancellation
  review?: OrderReview
  manualOverrides?: OrderManualOverride[]
  adminNotes?: OrderAdminNote[]
  /** Line IDs checked off (plated/packed) by kitchen staff on the KDS. */
  checkedLineIds?: string[]
  /** Last local change — used to keep the newer copy when devices disagree. */
  updatedAt?: string
  /** Created by "Simulate rush" for training: never counted in takings or reports. */
  isTest?: boolean
  timeline: {
    status: OrderStatus
    timestamp: string
    title: string
    description: string
  }[]
}

const FINAL_STATUSES: OrderStatus[] = ['delivered', 'collected', 'cancelled']

const STORAGE_KEY = 'just_spuds_orders_v1'
const ACTIVE_ORDER_ID_KEY = 'just_spuds_active_order_id'
const STOCK_KEY = 'just_spuds_menu_stock_v1'
const PAUSE_STORAGE_KEY_EARLY = 'just_spuds_kitchen_pause_v1'

// Production orders initialize empty so only real placed orders appear in portals
const INITIAL_ORDERS: Order[] = []

// Broadcast channel for instantaneous cross-tab state syncing
let channel: BroadcastChannel | null = null
try {
  if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
    channel = new BroadcastChannel('just_spuds_orders_sync')
  }
} catch {
  // Fallback gracefully
}

type OrderListener = (orders: Order[]) => void
const listeners = new Set<OrderListener>()

const NOT_SAVED_MESSAGE =
  'Not saved: this device has run out of storage space. Try once more. If it happens again, use another till and tell the manager.'
const NOT_SAVED = { ok: false, message: NOT_SAVED_MESSAGE }

/** The order could not be stored on this device. Nothing was changed: no stock, no takings. */
export class OrderNotSavedError extends Error {
  constructor(message = NOT_SAVED_MESSAGE) {
    super(message)
    this.name = 'OrderNotSavedError'
  }
}

export function getStoredOrders(): Order[] {
  if (typeof window === 'undefined') return INITIAL_ORDERS
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(INITIAL_ORDERS))
      return INITIAL_ORDERS
    }
    const parsed: Order[] = JSON.parse(raw)
    // Cleanse any legacy demo orders from previous sessions
    const cleaned = parsed.filter(
      (o) => !o.id.startsWith('ord-demo-') && o.customer?.email !== 'sarah.m@example.com'
    )
    if (cleaned.length !== parsed.length) {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(cleaned))
      } catch {
        // Full: the orders must still be readable.
      }
    }
    return cleaned.map((o) => (o.source ? o : { ...o, source: inferLegacySource(o) }))
  } catch {
    return INITIAL_ORDERS
  }
}

/**
 * Orders saved before `source` existed carry no prefix on their short id
 * (plain `JS-12345`), so fall back to the kitchen-note tag the till used to stamp.
 */
function inferLegacySource(o: Order): OrderSource {
  const fromId = sourceFromShortId(o.shortId)
  if (fromId !== 'WEBSITE') return fromId
  if (o.kitchenNotes?.includes('POS TILL')) return 'TILL'
  if (o.kitchenNotes?.includes('PHONE')) return 'PHONE'
  return 'WEBSITE'
}

// -------------------------------------------------------------
// HOW MANY ORDERS A DEVICE KEEPS
// -------------------------------------------------------------
// The browser allows about 5 million characters for everything the till stores.
// Old finished orders are on the server, so a staff device drops its oldest ones
// before orders alone get near that; a full store would refuse the next sale.

const ORDERS_MAX_CHARS = 3_000_000
const ORDERS_TRIM_TO = 2_500_000
/** When the browser says it is full: how far to cut on the second and third try. */
const ORDERS_WHEN_FULL = [1_500_000, 500_000]
/** Orders up to this time were dropped here: do not download them again. */
const TRIMMED_BEFORE_KEY = 'just_spuds_orders_trimmed_before_v1'
const DAY_MS = 24 * 60 * 60 * 1000

/** Orders being saved right now: not in the outbox yet, so nothing else protects them. */
const saving = new Set<string>()

/** Still somebody's job: food to make or hand over, or money to take. */
function isUnfinished(o: Order): boolean {
  if (FINAL_STATUSES.includes(o.status)) return false
  if (o.payment?.status?.startsWith('pending')) return true
  return Boolean(o.isScheduled) && Date.now() - isoMs(o.createdAt) < 10 * DAY_MS
}

/** Drops the oldest finished orders until the rest fit. Anything unsent, unfinished, recent or on the open shift stays. */
function trimOrders(list: Order[], maxChars: number): Order[] {
  const sizes = new Map(list.map((o) => [o.id, JSON.stringify(o).length + 1]))
  let total = 0
  sizes.forEach((n) => (total += n))
  if (total <= maxChars) return list
  const unsent = pendingOrderIds()
  const shift = getCurrentShift()
  const shiftStart = shift ? isoMs(shift.openedAt) : Infinity
  const onShift = new Set([...(shift?.sales || []).map((x) => x.orderId), ...(shift?.onlineOrderIds || [])])
  const recent = Date.now() - 2 * DAY_MS
  const keep = (o: Order) =>
    unsent.has(o.id) ||
    saving.has(o.id) ||
    isUnfinished(o) ||
    onShift.has(o.id) ||
    onShift.has(o.shortId) ||
    Math.max(isoMs(o.createdAt), isoMs(o.payment?.paidAt)) >= Math.min(recent, shiftStart)
  const dropped = new Set<string>()
  for (const o of [...list].sort((a, b) => isoMs(a.createdAt) - isoMs(b.createdAt))) {
    if (total <= maxChars) break
    if (keep(o)) continue
    dropped.add(o.id)
    total -= sizes.get(o.id) || 0
  }
  return dropped.size ? list.filter((o) => !dropped.has(o.id)) : list
}

function rememberTrim(before: Order[], after: Order[]) {
  if (after.length === before.length) return
  const kept = new Set(after.map((o) => o.id))
  const newest = Math.max(trimmedBefore(), ...before.filter((o) => !kept.has(o.id)).map((o) => isoMs(o.createdAt)))
  try {
    localStorage.setItem(TRIMMED_BEFORE_KEY, new Date(newest).toISOString())
  } catch {
    // Only means they may be downloaded and dropped again.
  }
}

const trimmedBefore = () => isoMs(localStorage.getItem(TRIMMED_BEFORE_KEY))

/** Writes the list, dropping old history if it does not fit. Returns what was stored, or null when nothing could be. */
function storeOrders(list: Order[]): Order[] | null {
  const staff = isStaffDevice()
  let next = list
  let json = JSON.stringify(next)
  // Without cloud sync this is the only copy, so then only when the browser is really full.
  if (json.length > ORDERS_MAX_CHARS && staff && isCloudSyncConfigured()) {
    next = trimOrders(list, ORDERS_TRIM_TO)
    json = JSON.stringify(next)
  }
  for (let attempt = 0; ; attempt++) {
    try {
      localStorage.setItem(STORAGE_KEY, json)
      noteWrite(STORAGE_KEY, true)
      rememberTrim(list, next)
      return next
    } catch (err) {
      if (attempt === ORDERS_WHEN_FULL.length) {
        console.error('Failed to save orders to localStorage', err)
        noteWrite(STORAGE_KEY, false)
        return null
      }
      makeRoom(attempt)
      if (staff) {
        next = trimOrders(next, ORDERS_WHEN_FULL[attempt])
        json = JSON.stringify(next)
      }
    }
  }
}

/** An uploaded product photo is up to 120 KB; it stays in the menu and is not copied into every order. */
const withoutPhotos = (o: Order): Order =>
  o.lines.some((l) => l.image?.startsWith('data:')) ? { ...o, lines: o.lines.map((l) => (l.image?.startsWith('data:') ? { ...l, image: '' } : l)) } : o

/**
 * Stores the orders and queues the changed ones for upload. False = nothing was
 * changed (this device is out of space): the caller must say so, and must not
 * go on to take stock or money for it.
 */
export function saveOrders(orders: Order[]): boolean {
  if (typeof window === 'undefined') return true
  const before = getStoredOrders()
  const prev = new Map(before.map((o) => [o.id, o]))
  const changedIds: string[] = []
  const stamped = orders.map((ord) => {
    const old = prev.get(ord.id)
    // Compare without the timestamp itself, so re-saving an unchanged order is a no-op.
    if (old && JSON.stringify({ ...old, updatedAt: undefined }) === JSON.stringify({ ...ord, updatedAt: undefined })) return ord
    changedIds.push(ord.id)
    return { ...withoutPhotos(ord), updatedAt: stampAfter(old?.updatedAt, ord.updatedAt) }
  })
  changedIds.forEach((id) => saving.add(id))
  try {
    const stored = storeOrders(stamped)
    if (!stored) return false
    // Queued in an outbox that survives reloads; uploaded now, or when the network returns.
    // An order that cannot be queued would never reach the kitchen, so it does not count as saved.
    if (!markOrdersChanged(changedIds, prev)) {
      storeOrders(before)
      noteWrite(STORAGE_KEY, false)
      return false
    }
    announceOrders(stored)
    return true
  } finally {
    saving.clear()
  }
}

function notifyListeners(orders: Order[]): void {
  listeners.forEach((fn) => {
    try {
      fn(orders)
    } catch (err) {
      // One screen failing must not stop a sale half-way.
      console.error('An order screen failed to update', err)
    }
  })
}

function announceOrders(orders: Order[]) {
  notifyListeners(orders)
  channel?.postMessage({ type: 'ORDERS_UPDATED', orders })
}

/** Writes orders that came from another device without queueing them for upload again. */
function writeRemoteOrders(next: Order[]): boolean {
  const stored = storeOrders(next)
  if (stored) announceOrders(stored)
  return Boolean(stored)
}

const newestFirst = (list: Iterable<Order>) => [...list].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())

const notePaidAndCancelled = (o: Order) =>
  logAuditEvent(
    'Till',
    'order.paid_but_cancelled',
    `#${o.shortId}`,
    `£${(o.payment.total / 100).toFixed(2)} was taken on one device and the order cancelled on another. Check whether it needs refunding.`,
  )

const ASAP_WAIT_MS = 20 * 60 * 1000

/** An order still waiting to be sent may yet be refused by the shop, so its points and vouchers wait too. */
function settleLoyalty(orders: Order[]) {
  const unsent = isCloudSyncConfigured() ? pendingOrderIds() : new Set<string>()
  settleLoyaltyFromOrders(orders.filter((o) => !unsent.has(o.id)))
}

if (typeof window !== 'undefined') {
  registerOrders({
    get: (id) => getStoredOrders().find((o) => o.id === id),
    apply: (incoming) => {
      const current = getStoredOrders()
      const byId = new Map(current.map((o) => [o.id, o]))
      const staff = isStaffDevice()
      const dropped = staff ? trimmedBefore() : 0
      const paidHere = new Map<string, Order>()
      let changed = false
      incoming.forEach((remote) => {
        const local = byId.get(remote.id)
        // Finished history this device dropped to save space: every full download brings it again.
        if (!local && isoMs(remote.createdAt) <= dropped && !isUnfinished(remote)) return
        // Keep whichever copy was changed last.
        if (!local || !local.updatedAt || !remote.updatedAt || isoMs(remote.updatedAt) >= isoMs(local.updatedAt)) {
          if (!local || JSON.stringify(local) !== JSON.stringify(remote)) {
            byId.set(remote.id, remote)
            changed = true
            const paid = local && staff ? keepPaymentTaken(local, remote) : null
            if (paid) paidHere.set(remote.id, paid)
          }
        }
        // A web order reaching the till while its shift is open is part of that shift.
        if (!local && remote.source === 'WEBSITE' && !remote.isTest && remote.status !== 'cancelled') {
          recordOnlineOrderInShift(remote.id, remote.payment.total, remote.createdAt)
        }
      })
      if (!changed) {
        settleLoyalty(current)
        return
      }
      const merged = newestFirst(byId.values())
      if (paidHere.size > 0 && storeOrders(merged)) {
        // Another device sent "unpaid" over a payment taken here: put the payment
        // back on top of its copy, and send that on to everybody.
        const withPayment = getStoredOrders().map((o) => paidHere.get(o.id) || o)
        if (!saveOrders(withPayment)) writeRemoteOrders(withPayment)
        paidHere.forEach((o) => o.status === 'cancelled' && notePaidAndCancelled(o))
      } else {
        writeRemoteOrders(merged)
      }
      // Spud Club: this customer's order was collected / delivered (earns) or cancelled (doesn't).
      settleLoyalty(merged)
    },
    // The server refused an edit this browser made (e.g. cancelling after the
    // kitchen started): its copy replaces ours whatever the timestamps say.
    replace: (incoming) => {
      if (incoming.length === 0) return
      const byId = new Map(getStoredOrders().map((o) => [o.id, o]))
      incoming.forEach((remote) => byId.set(remote.id, remote))
      const merged = newestFirst(byId.values())
      writeRemoteOrders(merged)
      settleLoyalty(merged)
    },
    // The server would not create this order (sold out, prices changed, shop
    // closed) after it had been queued offline: show it as not accepted, with why.
    rejected: (id, message) => {
      const current = getStoredOrders()
      if (!current.some((o) => o.id === id)) return
      const nowIso = new Date().toISOString()
      writeRemoteOrders(
        current.map((o) =>
          o.id !== id
            ? o
            : {
                ...o,
                status: 'cancelled' as const,
                etaMinutes: 0,
                updatedAt: stampAfter(o.updatedAt),
                cancellation: { cancelledAt: nowIso, reason: `Not accepted: ${message}`, refundAmount: 0, refundStatus: 'not_applicable' as const },
                timeline: [
                  ...o.timeline,
                  { status: 'cancelled' as const, timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }), title: 'Order Not Accepted', description: message },
                ],
              },
        ),
      )
      releaseLoyaltyOrder(id)
    },
    expired: (o) => {
      const now = new Date()
      const age = now.getTime() - isoMs(o.createdAt)
      if (!o.isScheduled) return age > ASAP_WAIT_MS
      // The day is stored without a year, so it is only found from a date near it.
      const slot = parseScheduledTargetDate(o, now) || parseScheduledTargetDate(o, new Date(o.createdAt))
      return slot ? slot.targetDate.getTime() < now.getTime() : age > 8 * DAY_MS
    },
    paidButCancelled: notePaidAndCancelled,
    customerIds: () => {
      const active = getActiveCustomerOrderId()
      return Array.from(new Set([...(active ? [active] : []), ...getCustomerPlacedOrderIds()]))
    },
    // Before this, every customer's browser downloaded every order in the shop —
    // names, phone numbers and addresses. A customer device now keeps only its own.
    pruneToCustomer: (ids) => {
      if (isStaffDevice()) return
      const current = getStoredOrders()
      const mine = current.filter((o) => ids.includes(o.id) || ids.includes(o.shortId))
      if (mine.length !== current.length) writeRemoteOrders(mine)
    },
    wipeBefore: (iso) => {
      const current = getStoredOrders()
      const kept = current.filter((o) => o.createdAt >= iso)
      if (kept.length !== current.length) writeRemoteOrders(kept)
    },
  })

  registerSpaceSaver((level) => {
    if (!isStaffDevice()) return
    const stored = getStoredOrders()
    const kept = trimOrders(stored, ORDERS_WHEN_FULL[level])
    if (kept.length === stored.length) return
    localStorage.setItem(STORAGE_KEY, JSON.stringify(kept))
    rememberTrim(stored, kept)
  })

  // Not a staff device any more: customers' names and addresses do not stay on it.
  registerUnpairedHandler(() => {
    writeRemoteOrders([])
    localStorage.removeItem(TRIMMED_BEFORE_KEY)
  })

  // Orders that completed while this browser was closed still earn their points.
  settleLoyalty(getStoredOrders())

  registerDoc({
    name: 'kitchen.pause',
    storageKey: PAUSE_STORAGE_KEY_EARLY,
    notify: () => {
      const state = getKitchenPauseState()
      pauseListeners.forEach((fn) => fn(state))
      channel?.postMessage({ type: 'KITCHEN_PAUSE_UPDATED', pause: state })
    },
  })

  registerDoc({
    name: 'menu.stockOverrides',
    storageKey: STOCK_KEY,
    notify: () => {
      const current = getMenuStockOverrides()
      stockListeners.forEach((fn) => fn(current))
      channel?.postMessage({ type: 'STOCK_UPDATED', stock: current })
    },
  })
}

export function subscribeOrders(fn: OrderListener): () => void {
  listeners.add(fn)
  fn(getStoredOrders())

  const handleMessage = (event: MessageEvent) => {
    if (event.data?.type === 'ORDERS_UPDATED') {
      fn(getStoredOrders())
    }
  }

  const handleStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY) {
      fn(getStoredOrders())
    }
  }

  channel?.addEventListener('message', handleMessage)
  window.addEventListener('storage', handleStorage)

  return () => {
    listeners.delete(fn)
    channel?.removeEventListener('message', handleMessage)
    window.removeEventListener('storage', handleStorage)
  }
}

export function getOrderById(id: string): Order | undefined {
  const orders = getStoredOrders()
  return orders.find((o) => o.id === id || o.shortId.toLowerCase() === id.toLowerCase())
}

export function getActiveCustomerOrderId(): string | null {
  if (typeof window === 'undefined') return null
  return localStorage.getItem(ACTIVE_ORDER_ID_KEY)
}

export function getAllActiveCustomerOrders(): Order[] {
  if (typeof window === 'undefined') return []
  const placedIds = getCustomerPlacedOrderIds()
  const activeSingleId = getActiveCustomerOrderId()
  const allIds = Array.from(new Set([...(activeSingleId ? [activeSingleId] : []), ...placedIds]))
  
  const activeOrders: Order[] = []
  for (const id of allIds) {
    const ord = getOrderById(id)
    if (ord && ord.status !== 'delivered' && ord.status !== 'collected' && ord.status !== 'cancelled') {
      activeOrders.push(ord)
    }
  }
  return activeOrders
}

export function setActiveCustomerOrderId(id: string | null): void {
  if (typeof window === 'undefined') return
  if (id) {
    setItemMakingRoom(ACTIVE_ORDER_ID_KEY, id)
    addCustomerPlacedOrderId(id)
  } else {
    localStorage.removeItem(ACTIVE_ORDER_ID_KEY)
  }
}

const CUSTOMER_PLACED_ORDERS_KEY = 'just_spuds_customer_placed_order_ids_v1'

export function getCustomerPlacedOrderIds(): string[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = localStorage.getItem(CUSTOMER_PLACED_ORDERS_KEY)
    return raw ? JSON.parse(raw) : []
  } catch {
    return []
  }
}

export function addCustomerPlacedOrderId(id: string): void {
  if (typeof window === 'undefined') return
  try {
    const current = getCustomerPlacedOrderIds()
    if (!current.includes(id)) {
      const updated = [id, ...current].slice(0, 50)
      localStorage.setItem(CUSTOMER_PLACED_ORDERS_KEY, JSON.stringify(updated))
    }
  } catch {
    // Ignore storage quota
  }
}

/**
 * Checkout was told "no" by the server while the customer was still on the
 * checkout screen: the order never existed, so remove this browser's copy.
 */
export function discardUnplacedOrder(id: string): void {
  if (typeof window === 'undefined') return
  const order = getStoredOrders().find((o) => o.id === id)
  // Creating it took the items off this browser's copy of the stock: put them back.
  if (order && !order.isTest) restoreStockForOrderLines(order.lines, order.shortId, 'Order not accepted')
  writeRemoteOrders(getStoredOrders().filter((o) => o.id !== id))
  forgetCustomerOrderIds([id])
}

/** Stops this browser treating the given orders as "my orders" (test orders placed from a staff screen). */
export function forgetCustomerOrderIds(ids: string[]): void {
  if (typeof window === 'undefined') return
  try {
    const remaining = getCustomerPlacedOrderIds().filter((id) => !ids.includes(id))
    localStorage.setItem(CUSTOMER_PLACED_ORDERS_KEY, JSON.stringify(remaining))
    const active = getActiveCustomerOrderId()
    if (active && ids.includes(active)) localStorage.removeItem(ACTIVE_ORDER_ID_KEY)
  } catch {
    // Ignore storage quota
  }
}

export function isCustomerAuthorizedForOrder(order: Order, isStaffUser = false): boolean {
  if (isStaffUser) return true
  const activeId = getActiveCustomerOrderId()
  if (activeId && (order.id === activeId || order.shortId.toLowerCase() === activeId.toLowerCase())) {
    return true
  }
  const placedIds = getCustomerPlacedOrderIds()
  return placedIds.includes(order.id) || placedIds.includes(order.shortId)
}

export function verifyCustomerOrderAccess(order: Order, verificationInput: string): boolean {
  if (!verificationInput || !verificationInput.trim()) return false
  const cleanInput = verificationInput.trim().toLowerCase().replace(/\s+/g, '')

  // 1. Check full phone or last 4 digits of phone
  const cleanPhone = (order.customer.phone || '').replace(/\D/g, '')
  const inputDigits = cleanInput.replace(/\D/g, '')
  if (inputDigits.length >= 4 && cleanPhone.endsWith(inputDigits)) {
    addCustomerPlacedOrderId(order.id)
    return true
  }

  // 2. Check delivery postcode (e.g. HP19 8EQ or hp198eq)
  const cleanPostcode = (order.customer.postcode || '').toLowerCase().replace(/\s+/g, '')
  if (cleanPostcode && cleanPostcode === cleanInput) {
    addCustomerPlacedOrderId(order.id)
    return true
  }

  // 3. Check customer email
  const cleanEmail = (order.customer.email || '').toLowerCase().trim()
  if (cleanEmail && cleanEmail === cleanInput) {
    addCustomerPlacedOrderId(order.id)
    return true
  }

  return false
}

export function isOrderAllowedDuringPause(params: {
  isScheduled?: boolean
  scheduleDate?: string
  scheduleTime?: string
}): { allowed: boolean; reason?: string } {
  const pauseState = getKitchenPauseState()
  if (!pauseState.isPaused) {
    return { allowed: true }
  }

  // If order is ASAP live order, it is strictly forbidden while kitchen is paused
  if (!params.isScheduled) {
    const reason = pauseState.reasonText || 'Kitchen is taking a brief pause to catch up with orders.'
    return {
      allowed: false,
      reason: `Kitchen Notice: Live orders are temporarily paused (${reason}). Please choose a scheduled order slot to order ahead.`,
    }
  }

  return { allowed: true }
}

/**
 * Five digits that no order of the last few days uses, whatever its prefix: staff
 * and customers call out only the digits.
 */
function nextShortNum(orders: Order[]): number {
  const since = Date.now() - 3 * DAY_MS
  const used = new Set(orders.filter((o) => isoMs(o.createdAt) >= since).map((o) => o.shortId.replace(/\D/g, '')))
  let num = 0
  for (let i = 0; i < 100; i++) {
    num = Math.floor(10000 + Math.random() * 90000)
    if (!used.has(String(num))) break
  }
  return num
}

export function createNewOrder(params: {
  lines: CartLine[]
  fulfilment: 'delivery' | 'pickup'
  customer: CustomerInfo
  paymentMethod?: PaymentMethod
  cardLast4?: string
  cardBrand?: string
  subtotal: number
  deliveryFee: number
  serviceFee: number
  tip: number
  discount: number
  total: number
  kitchenNotes?: string
  isScheduled?: boolean
  scheduledFor?: string
  scheduleDate?: string
  scheduleTime?: string
  /** Training order: no stock, no takings, no customer tracking. */
  isTest?: boolean
  promoCode?: string | null
}): Order {
  const pauseCheck = isOrderAllowedDuringPause({
    isScheduled: params.isScheduled,
    scheduleDate: params.scheduleDate,
    scheduleTime: params.scheduleTime,
  })
  if (!pauseCheck.allowed) {
    throw new Error(pauseCheck.reason || 'Kitchen orders are temporarily paused by staff.')
  }

  const shortNum = nextShortNum(getStoredOrders())
  const shortId = `JS-W-${shortNum}`
  const id = `ord-${Date.now()}-${shortNum}`
  const nowStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

  const isDelivery = params.fulfilment === 'delivery'
  const etaMinutes = params.isScheduled ? 60 : (isDelivery ? 30 : 15)
  const estimatedDeliveryTime = params.isScheduled
    ? (params.scheduledFor || 'Scheduled for Later')
    : (isDelivery ? `~25-35 mins` : `~15 mins`)

  const newOrder: Order = {
    id,
    shortId,
    source: 'WEBSITE',
    createdAt: new Date().toISOString(),
    status: 'placed',
    fulfilment: params.fulfilment,
    customer: params.customer,
    lines: params.lines,
    payment: {
      method: params.paymentMethod || (isDelivery ? 'driver_device' : 'in_store'),
      status: (params.paymentMethod === 'card' || params.paymentMethod === 'apple_pay' || params.paymentMethod === 'google_pay')
        ? 'paid'
        : (params.fulfilment === 'delivery' ? 'pending_delivery' : 'pending_store'),
      cardLast4: params.cardLast4,
      cardBrand: params.cardBrand,
      subtotal: params.subtotal,
      deliveryFee: params.deliveryFee,
      serviceFee: params.serviceFee,
      tip: params.tip,
      discount: params.discount,
      total: params.total,
      ...(params.promoCode && params.discount > 0 ? { promoCode: params.promoCode.trim().toUpperCase() } : {}),
      paidAt: (params.paymentMethod === 'card' || params.paymentMethod === 'apple_pay' || params.paymentMethod === 'google_pay')
        ? new Date().toISOString()
        : undefined,
    },
    estimatedDeliveryTime,
    etaMinutes,
    isScheduled: params.isScheduled,
    scheduledFor: params.scheduledFor,
    scheduleDate: params.scheduleDate,
    scheduleTime: params.scheduleTime,
    kitchenNotes: params.kitchenNotes,
    driver: undefined,
    ...(params.isTest ? { isTest: true } : {}),
    timeline: [
      {
        status: 'placed',
        timestamp: nowStr,
        title: params.isScheduled ? `Order Scheduled (${params.scheduledFor})` : 'Order Placed',
        // No money is taken online: web orders are paid at the counter or to the driver.
        description: `${params.isScheduled ? `Scheduled for ${params.scheduledFor}. ` : ''}${
          params.paymentMethod === 'cash' ? 'Pay in cash' : 'Pay by card or cash'
        } ${params.fulfilment === 'delivery' ? 'to the driver' : 'at the counter'}.`,
      },
    ],
  }

  if (params.isTest) {
    if (!saveOrders([newOrder, ...getStoredOrders()])) throw new OrderNotSavedError()
    return newOrder
  }

  // Remember it as this customer's order before it is queued for upload, so the
  // live-update subscription for this browser includes it from the start.
  const previousActive = getActiveCustomerOrderId()
  setActiveCustomerOrderId(newOrder.id)
  if (!saveOrders([newOrder, ...getStoredOrders()])) {
    forgetCustomerOrderIds([newOrder.id])
    if (previousActive) setActiveCustomerOrderId(previousActive)
    throw new OrderNotSavedError(`Your order was not sent: this browser has no storage space left. Please call us on ${getBusinessDetails().phone} to order.`)
  }

  // Deduct inventory atomically across all retail channels
  deductStockForOrderLines(params.lines, shortId, 'Online Web Customer')

  // Web sales belong on the open till shift's Z-report. On a customer's phone
  // there is no shift, so the till also records it when the order arrives
  // (see registerOrders below) — the shift de-duplicates by order id.
  recordOnlineOrderInShift(newOrder.id, params.total)

  // Staff screens ring for this order themselves (see services/orderAlerts.ts)
  // — the customer's browser must not play the kitchen alarm.
  return newOrder
}

/**
 * Why a status change is not allowed, or null when it is. Shared by the store
 * (which refuses) and the KDS / admin (which explain instead of showing a button).
 *
 * - Cancelled and completed orders are final: a stale card must not resurrect one.
 * - A till / phone open check that has not been paid cannot be completed from the
 *   kitchen — completing marks it paid, and that money would never reach the till
 *   shift. It has to be settled on the till (Open Checks) first.
 */
export function getStatusChangeBlocker(order: Order, nextStatus: OrderStatus): string | null {
  if (order.status === nextStatus) return null
  if (order.status === 'cancelled') return 'This order was cancelled.'
  if (order.status === 'delivered' || order.status === 'collected') return 'This order is already complete.'
  const completing = nextStatus === 'delivered' || nextStatus === 'collected'
  // Website pickups are paid at the counter too: completing one here used to
  // mark it paid without the money ever reaching the till's drawer or card total.
  if (completing && order.payment.status === 'pending_store') {
    return 'Unpaid — take payment on the till (Orders › Open) before completing.'
  }
  return null
}

/** The payment once the order is handed over. Only money still owed becomes "paid": a refunded order stays refunded. */
function paymentOnCompletion(payment: OrderPayment, paidBy?: 'cash' | 'driver_device', note?: string): OrderPayment {
  if (!payment.status.startsWith('pending')) return payment
  return {
    ...payment,
    status: 'paid',
    // When the money changed hands (driver at the door): the till's end-of-day
    // report finds the shift's delivery takings by this.
    paidAt: new Date().toISOString(),
    method: paidBy && payment.method !== 'complimentary' ? paidBy : payment.method,
    statusBeforeCompletion: payment.status,
    methodBeforeCompletion: payment.method,
    ...(note ? { paidNote: note } : {}),
  }
}

/** Choices for "ready in" when accepting an order, in minutes. */
export const READY_IN_OPTIONS = [15, 20, 30, 45]

const clockTime = (d: Date) => d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })

/** The time staff promised when accepting, or null when none was given or the order is finished. */
export function promisedTime(order: Pick<Order, 'status' | 'deliveryDetails'>, now: Date = new Date()): { at: Date; clock: string; minsLeft: number } | null {
  const ms = isoMs(order.deliveryDetails?.promisedAt)
  if (!ms || FINAL_STATUSES.includes(order.status)) return null
  const at = new Date(ms)
  return { at, clock: clockTime(at), minsLeft: Math.max(0, Math.ceil((ms - now.getTime()) / 60000)) }
}

export interface StatusChangeOptions {
  /** With 'accepted': minutes until it is ready (pickup) or at the door (delivery). Ignored for pre-orders, whose slot is already promised. */
  readyInMins?: number
  /** With 'delivered' / 'collected': how the customer paid the driver. */
  paidBy?: 'cash' | 'driver_device'
  /** Who did it (used when the new status is 'cancelled'). */
  actor?: string
}

export function updateOrderStatus(orderId: string, nextStatus: OrderStatus, options: StatusChangeOptions = {}): Order | undefined {
  const current = getStoredOrders()
  const nowStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

  const target = current.find((o) => o.id === orderId || o.shortId === orderId)
  if (!target) return undefined
  const blocker = getStatusChangeBlocker(target, nextStatus)
  if (blocker) {
    console.warn(`Status change refused for #${target.shortId} → ${nextStatus}: ${blocker}`)
    return undefined
  }
  if (target.status === nextStatus) return target
  if (nextStatus === 'cancelled') return cancelOrder(target.id, 'Cancelled by the shop', { actor: options.actor }).order

  let updatedOrder: Order | undefined

  const updated = current.map((ord) => {
    if (ord.id !== target.id) return ord

    let title = ''
    let description = ''

    switch (nextStatus) {
      case 'accepted':
        title = 'Accepted by Kitchen'
        description = 'Kitchen team printed your ticket.'
        break
      case 'baking':
        title = 'Baking Fresh in Oven'
        description = 'Potatoes oven-baking & toppings split hot.'
        break
      case 'quality_check':
        title = 'Quality Check & Packed'
        description = 'Sealed in insulated thermal packaging.'
        break
      case 'out_for_delivery':
        title = 'Courier On the Way 🛵'
        description = `${ord.driver?.name || 'Driver'} picked up your order and is en route.`
        break
      case 'ready_for_pickup':
        title = 'Ready for Collection 🛍️'
        description = `Piping hot and ready at Market Square pickup counter.`
        break
      case 'delivered':
        title = 'Delivered to Doorstep 🎉'
        description = `Handed to ${ord.customer.name}. Enjoy your meal!`
        break
      case 'collected':
        title = 'Collected at Market Square 🎉'
        description = `Handed to ${ord.customer.name}. Enjoy your meal!`
        break
      default:
        title = 'Status Updated'
        description = `Order transitioned to ${nextStatus}.`
    }

    const nextTimeline = [
      ...ord.timeline.filter((t) => t.status !== nextStatus),
      { status: nextStatus, timestamp: nowStr, title, description },
    ]

    const nextEta =
      nextStatus === 'delivered' || nextStatus === 'collected'
        ? 0
        : nextStatus === 'out_for_delivery'
        ? 8
        : nextStatus === 'baking' && !ord.deliveryDetails?.promisedAt
        ? 18
        : ord.etaMinutes

    const isCompleted = nextStatus === 'delivered' || nextStatus === 'collected'
    const readyIn = nextStatus === 'accepted' && !ord.isScheduled ? Math.round(options.readyInMins || 0) : 0
    const promised = readyIn > 0 ? new Date(Date.now() + readyIn * 60_000) : null
    updatedOrder = {
      ...ord,
      status: nextStatus,
      etaMinutes: nextEta,
      timeline: nextTimeline,
      ...(promised && {
        etaMinutes: readyIn,
        estimatedDeliveryTime: `${ord.fulfilment === 'delivery' ? 'With you' : 'Ready'} about ${clockTime(promised)}`,
        deliveryDetails: { ...ord.deliveryDetails, promisedAt: promised.toISOString() },
      }),
      ...(isCompleted && { payment: paymentOnCompletion(ord.payment, options.paidBy) }),
    }
    return updatedOrder
  })

  if (!saveOrders(updated)) return undefined
  playKitchenChime()
  return updatedOrder
}

export function advanceOrderStatus(orderId: string): Order | undefined {
  const current = getStoredOrders()
  const order = current.find((o) => o.id === orderId || o.shortId === orderId)
  if (!order) return undefined

  const isDelivery = order.fulfilment === 'delivery'
  let nextStatus: OrderStatus = order.status

  switch (order.status) {
    case 'placed':
      nextStatus = 'accepted'
      break
    case 'accepted':
      nextStatus = 'baking'
      break
    case 'baking':
    case 'quality_check':
      nextStatus = isDelivery ? 'out_for_delivery' : 'ready_for_pickup'
      break
    case 'out_for_delivery':
      nextStatus = 'delivered'
      break
    case 'ready_for_pickup':
      nextStatus = 'collected'
      break
  }

  if (nextStatus !== order.status) {
    return updateOrderStatus(order.id, nextStatus)
  }
  return order
}

export type KDSColumnBucket = 'new' | 'cooking' | 'dispatch' | 'completed' | 'other'

/**
 * Canonical KDS column mapping shared across standalone KDS (/staff) and
 * counter EPOS KDS (/pos), ensuring orders in courier dispatch or quality check
 * never fall between columns.
 */
export function getKDSColumnBucket(status: OrderStatus): KDSColumnBucket {
  if (status === 'placed') return 'new'
  if (status === 'accepted' || status === 'baking' || status === 'quality_check') return 'cooking'
  if (
    status === 'ready_for_delivery' ||
    status === 'driver_assigned' ||
    status === 'driver_arrived_at_store' ||
    status === 'order_collected' ||
    status === 'out_for_delivery' ||
    status === 'ready_for_pickup' ||
    status === 'failed_delivery'
  ) {
    return 'dispatch'
  }
  if (status === 'delivered' || status === 'collected') return 'completed'
  return 'other'
}

/**
 * Toggles the plated/packed check-off state of a single line item on a KDS ticket.
 */
export function toggleOrderLineChecked(orderId: string, lineId: string): Order | undefined {
  const current = getStoredOrders()
  const target = current.find((o) => o.id === orderId || o.shortId === orderId)
  if (!target) return undefined

  const existing = new Set(target.checkedLineIds || [])
  if (existing.has(lineId)) {
    existing.delete(lineId)
  } else {
    existing.add(lineId)
  }
  const updatedOrder: Order = {
    ...target,
    checkedLineIds: [...existing],
  }
  if (!saveOrders(current.map((o) => (o.id === target.id ? updatedOrder : o)))) return undefined
  return updatedOrder
}

/** Puts a completed order back to `status`, and takes back a payment that only completing it had marked as paid. */
function reopenCompleted(orderId: string, actor: string, title: string, statusFor: (o: Order) => OrderStatus): Order | undefined {
  const current = getStoredOrders()
  const target = current.find((o) => o.id === orderId || o.shortId === orderId)
  if (!target) return undefined
  if (target.status !== 'collected' && target.status !== 'delivered') return undefined

  const status = statusFor(target)
  const now = new Date()
  const { statusBeforeCompletion, methodBeforeCompletion, ...payment } = target.payment
  const unpay = payment.status === 'paid' && statusBeforeCompletion?.startsWith('pending') && refundedPence(target) === 0
  const updatedOrder: Order = {
    ...target,
    status,
    etaMinutes: 5,
    payment: unpay ? { ...payment, status: statusBeforeCompletion!, method: methodBeforeCompletion || payment.method, paidAt: undefined, paidNote: undefined } : payment,
    timeline: [
      ...target.timeline,
      {
        status,
        timestamp: now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        title,
        description: `Put back from completed to ${status.replace(/_/g, ' ')} by ${actor}.`,
      },
    ],
    // Marks it as deliberate, so other devices do not put "complete" or "paid" back.
    manualOverrides: [
      {
        id: `ovr-recall-${now.getTime()}`,
        overriddenAt: now.toISOString(),
        overriddenBy: actor,
        reason: 'Marked complete by mistake',
        changesSummary: `Status: ${target.status} ➔ ${status}${unpay ? '; payment back to unpaid' : ''}`,
        previousStatus: target.status,
      },
      ...(target.manualOverrides || []),
    ],
  }
  if (!saveOrders(current.map((o) => (o.id === target.id ? updatedOrder : o)))) return undefined
  playKitchenChime()
  logAuditEvent(actor, 'order.recalled', `#${target.shortId}`, `Recalled from ${target.status} to ${status}`)
  return updatedOrder
}

/**
 * Recalls a recently bumped/completed order back to the active Ready/Dispatch
 * column if a cook or cashier bumped it by mistake. A delivery goes back to "out
 * for delivery": "ready for delivery" would offer it to the drivers as a new job.
 */
export function recallCompletedOrder(orderId: string, actor = 'Kitchen Staff'): Order | undefined {
  return reopenCompleted(orderId, actor, 'Recalled to Pass ↩️', (o) => (o.fulfilment === 'delivery' ? 'out_for_delivery' : 'ready_for_pickup'))
}

/** For an Undo button right after "done": puts the order back to the step it was at. */
export function undoCompletedOrder(orderId: string, actor = 'Kitchen Staff'): Order | undefined {
  return reopenCompleted(orderId, actor, 'Put back ↩️', (o) => [...o.timeline].reverse().find((t) => !FINAL_STATUSES.includes(t.status))?.status || 'accepted')
}

// -------------------------------------------------------------
// WHAT BELONGS ON THE KITCHEN SCREEN TODAY
// -------------------------------------------------------------

const EXTRA_ITEMS_TITLE = 'Extra items added'
/** Orders placed shortly before midnight stay on the board after it. */
const BOARD_CARRY_MS = 6 * 60 * 60 * 1000

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()

/** The slot of a pre-order. Its day is stored without a year, so it is only found from a date near it. */
const slotOf = (order: Order, now: Date) => parseScheduledTargetDate(order, now) || parseScheduledTargetDate(order, new Date(order.createdAt))

function belongsToToday(order: Order, now: Date): boolean {
  const today = startOfDay(now)
  const created = isoMs(order.createdAt)
  if (created >= today || now.getTime() - created < BOARD_CARRY_MS) return true
  if (order.isScheduled) {
    const slot = slotOf(order, now)
    if (slot ? slot.targetDate.getTime() >= today : now.getTime() - created < 8 * DAY_MS) return true
  }
  if (order.manualOverrides?.some((m) => isoMs(m.overriddenAt) >= today)) return true
  return isoMs(order.updatedAt) >= today && order.timeline.some((t) => t.title === EXTRA_ITEMS_TITLE)
}

/** Should an unfinished order be on the kitchen board, or under "Earlier orders"? Finished orders: false. */
export function isOnKitchenBoard(order: Order, now: Date = new Date()): boolean {
  return !FINAL_STATUSES.includes(order.status) && belongsToToday(order, now)
}

/** Unfinished orders from earlier days, newest first. Never hide them silently: some may be unaccepted or unpaid. */
export function getEarlierKitchenOrders(orders: Order[], now: Date = new Date()): Order[] {
  return newestFirst(orders.filter((o) => !FINAL_STATUSES.includes(o.status) && !belongsToToday(o, now)))
}

/** Orders completed today, the last one completed first. Old orders that were only cleared off the board are left out. */
export function getCompletedToday(orders: Order[], now: Date = new Date()): Order[] {
  const today = startOfDay(now)
  const doneAt = (o: Order) => isoMs(o.updatedAt || o.createdAt)
  return orders
    .filter((o) => (o.status === 'delivered' || o.status === 'collected') && doneAt(o) >= today && belongsToToday(o, now))
    .sort((a, b) => doneAt(b) - doneAt(a))
}

/**
 * "Clear" for orders that are settled but were never marked done. One save and
 * no sound. Orders nobody accepted or paid for are not touched and come back in
 * `left`: each needs a decision (take payment, or cancel).
 */
export function clearEarlierOrders(orderIds: string[], actor = 'Kitchen Staff'): { ok: boolean; cleared: number; left: Order[]; message: string } {
  const wanted = new Set(orderIds)
  const current = getStoredOrders()
  const open = current.filter((o) => wanted.has(o.id) && !FINAL_STATUSES.includes(o.status))
  const clearable = new Set(open.filter((o) => o.status !== 'placed' && (o.payment.status === 'paid' || o.payment.status === 'refunded')).map((o) => o.id))
  const left = open.filter((o) => !clearable.has(o.id))
  const leftText = left.length ? ` ${left.length} not paid or not accepted: take payment or cancel ${left.length === 1 ? 'it' : 'them'}.` : ''
  if (clearable.size === 0) return { ok: left.length === 0, cleared: 0, left, message: `Nothing was cleared.${leftText}` }
  const timestamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  const updated = current.map((o) => {
    if (!clearable.has(o.id)) return o
    const status: OrderStatus = o.fulfilment === 'delivery' ? 'delivered' : 'collected'
    return { ...o, status, etaMinutes: 0, timeline: [...o.timeline, { status, timestamp, title: 'Cleared from the kitchen screen', description: `Marked as done by ${actor}.` }] }
  })
  if (!saveOrders(updated)) return { ok: false, cleared: 0, left: open, message: NOT_SAVED_MESSAGE }
  logAuditEvent(actor, 'order.cleared', `${clearable.size} orders`, open.filter((o) => clearable.has(o.id)).map((o) => `#${o.shortId}`).join(', '))
  return { ok: true, cleared: clearable.size, left, message: `${clearable.size} order${clearable.size === 1 ? '' : 's'} cleared.${leftText}` }
}

/** An accepted pre-order that is not due to be started yet. Unaccepted ones are not held: they stay under New. */
export function isHeldPreorder(order: Order, now: Date = new Date()): boolean {
  return order.status === 'accepted' && getOrderPrepTiming(order, now).isScheduledHold
}

/** Splits a list into what is live now and the pre-orders for later, earliest slot first. */
export function splitHeldPreorders(orders: Order[], now: Date = new Date()): { live: Order[]; later: Order[] } {
  const later = orders.filter((o) => isHeldPreorder(o, now))
  const held = new Set(later.map((o) => o.id))
  const due = (o: Order) => slotOf(o, now)?.targetDate.getTime() ?? 0
  return { live: orders.filter((o) => !held.has(o.id)), later: later.sort((a, b) => due(a) - due(b)) }
}

/** "18:00" for today, "Wed 16 Dec, 18:00" for another day. Empty when it is not a pre-order. */
export function preorderSlotLabel(order: Order, now: Date = new Date()): string {
  if (!order.isScheduled) return ''
  const slot = slotOf(order, now)
  if (!slot) return order.scheduledFor || ''
  const clock = clockTime(slot.targetDate)
  return startOfDay(slot.targetDate) === startOfDay(now) ? clock : `${dayLabel(slot.targetDate)}, ${clock}`
}

/**
 * For the "start this pre-order" chime. Keep `held` in a ref and pass it back in
 * next time; `start` lists pre-orders whose hold has just ended and nobody has
 * started. Pass null the first time, so loading the screen does not ring.
 */
export function preordersToStart(wasHeld: ReadonlySet<string> | null, orders: Order[], now: Date = new Date()): { held: Set<string>; start: Order[] } {
  const held = new Set(orders.filter((o) => isHeldPreorder(o, now)).map((o) => o.id))
  return { held, start: wasHeld ? orders.filter((o) => wasHeld.has(o.id) && !held.has(o.id) && o.status === 'accepted') : [] }
}

export interface OrderPrepTiming {
  elapsedMins: number
  isCompleted: boolean
  isScheduledHold: boolean
  isOverdue: boolean
  isWarn: boolean
  timerLabel: string
  badgeLabel: string
  targetSlotLabel?: string
  minsUntilFire?: number
  minsUntilDue?: number
}

function parseScheduledTargetDate(
  order: Pick<Order, 'createdAt' | 'isScheduled' | 'scheduleDate' | 'scheduleTime' | 'scheduledFor'>,
  now: Date,
): { targetDate: Date; slotTimeLabel: string } | null {
  if (!order.isScheduled && !order.scheduledFor) return null
  const rawTime = order.scheduleTime || (order.scheduledFor && order.scheduledFor.includes('@') ? order.scheduledFor.split('@')[1].trim() : '')
  const rawDate = order.scheduleDate || (order.scheduledFor && order.scheduledFor.includes('@') ? order.scheduledFor.split('@')[0].trim() : 'Today')
  if (!rawTime) {
    if (order.scheduledFor) {
      const isoParsed = new Date(order.scheduledFor)
      if (!isNaN(isoParsed.getTime())) {
        const slotTimeLabel = isoParsed.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
        return { targetDate: isoParsed, slotTimeLabel }
      }
    }
    return null
  }

  const match = rawTime.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i)
  if (!match) return null
  let hours = parseInt(match[1], 10)
  const minutes = parseInt(match[2], 10)
  const meridiem = match[3].toUpperCase()
  if (meridiem === 'PM' && hours !== 12) hours += 12
  if (meridiem === 'AM' && hours === 12) hours = 0

  const fmtDay = (d: Date) => d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
  const baseRef = new Date(order.createdAt || now.toISOString())
  let targetDay: Date | null = null

  if (/^today$/i.test(rawDate)) {
    targetDay = new Date(baseRef)
  } else if (/^tomorrow$/i.test(rawDate)) {
    targetDay = new Date(baseRef)
    targetDay.setDate(targetDay.getDate() + 1)
  } else {
    for (let offset = -1; offset <= 7; offset++) {
      const candidate = new Date(now)
      candidate.setDate(candidate.getDate() + offset)
      if (fmtDay(candidate) === rawDate) {
        targetDay = candidate
        break
      }
    }
  }

  if (!targetDay) return null
  const targetDate = new Date(targetDay)
  targetDate.setHours(hours, minutes, 0, 0)
  return { targetDate, slotTimeLabel: rawTime }
}

/** 45 → "45m", 95 → "1h 35m". */
const minsText = (n: number) => (n < 60 ? `${n}m` : `${Math.floor(n / 60)}h${n % 60 ? ` ${n % 60}m` : ''}`)

/** The kitchen's part is done: the food is on the counter or with the driver. */
const FOOD_READY: OrderStatus[] = ['ready_for_pickup', 'ready_for_delivery', 'driver_assigned', 'driver_arrived_at_store', 'order_collected', 'out_for_delivery']

/**
 * Computes industrial KDS SLA timing, distinguishing scheduled pre-orders
 * (which hold until their kitchen fire window) from immediate ASAP orders.
 */
export function getOrderPrepTiming(
  order: Pick<Order, 'createdAt' | 'status' | 'fulfilment' | 'isScheduled' | 'scheduleDate' | 'scheduleTime' | 'scheduledFor' | 'deliveryDetails'>,
  nowInput: Date | number = new Date(),
): OrderPrepTiming {
  const now = typeof nowInput === 'number' ? new Date(nowInput) : nowInput
  const elapsedMins = Math.max(0, Math.floor((now.getTime() - new Date(order.createdAt).getTime()) / 60000))
  const isCompleted = ['delivered', 'collected', 'cancelled'].includes(order.status)
  if (isCompleted) {
    return {
      elapsedMins,
      isCompleted: true,
      isScheduledHold: false,
      isOverdue: false,
      isWarn: false,
      timerLabel: minsText(elapsedMins),
      badgeLabel: '',
    }
  }

  const parsedSched = parseScheduledTargetDate(order, now)
  if (FOOD_READY.includes(order.status)) {
    return {
      elapsedMins,
      isCompleted: false,
      isScheduledHold: false,
      isOverdue: false,
      isWarn: false,
      timerLabel: minsText(elapsedMins),
      badgeLabel: '',
      ...(parsedSched
        ? { targetSlotLabel: parsedSched.slotTimeLabel, minsUntilDue: Math.round((parsedSched.targetDate.getTime() - now.getTime()) / 60000) }
        : {}),
    }
  }
  if (parsedSched) {
    const { targetDate, slotTimeLabel } = parsedSched
    const prepLeadMins = order.fulfilment === 'delivery' ? 35 : 20
    const fireAt = new Date(targetDate.getTime() - prepLeadMins * 60000)
    const minsUntilDue = Math.round((targetDate.getTime() - now.getTime()) / 60000)
    const minsUntilFire = Math.round((fireAt.getTime() - now.getTime()) / 60000)
    const fireTimeStr = fireAt.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })

    if (minsUntilFire > 0 && (order.status === 'placed' || order.status === 'accepted')) {
      return {
        elapsedMins,
        isCompleted: false,
        isScheduledHold: true,
        isOverdue: false,
        isWarn: false,
        timerLabel: minsUntilFire > 90 ? `Fire ${fireTimeStr}` : `Fire in ${minsUntilFire}m`,
        badgeLabel: 'HOLD',
        targetSlotLabel: slotTimeLabel,
        minsUntilFire,
        minsUntilDue,
      }
    }
    if (minsUntilDue < 0) {
      return {
        elapsedMins,
        isCompleted: false,
        isScheduledHold: false,
        isOverdue: true,
        isWarn: false,
        timerLabel: `+${minsText(Math.abs(minsUntilDue))}`,
        badgeLabel: 'LATE',
        targetSlotLabel: slotTimeLabel,
        minsUntilFire,
        minsUntilDue,
      }
    }
    if (minsUntilDue <= 10) {
      return {
        elapsedMins,
        isCompleted: false,
        isScheduledHold: false,
        isOverdue: false,
        isWarn: true,
        timerLabel: `Due ${minsText(minsUntilDue)}`,
        badgeLabel: 'DUE SOON',
        targetSlotLabel: slotTimeLabel,
        minsUntilFire,
        minsUntilDue,
      }
    }
    return {
      elapsedMins,
      isCompleted: false,
      isScheduledHold: false,
      isOverdue: false,
      isWarn: true,
      timerLabel: `Due ${minsText(minsUntilDue)}`,
      badgeLabel: 'PREP NOW',
      targetSlotLabel: slotTimeLabel,
      minsUntilFire,
      minsUntilDue,
    }
  }

  // Deliveries are quoted 25-35 minutes, pickups about 15. A time promised when
  // the order was accepted replaces both.
  const isDelivery = order.fulfilment === 'delivery'
  const promisedMs = isoMs(order.deliveryDetails?.promisedAt)
  const minsLeft = promisedMs ? Math.ceil((promisedMs - now.getTime()) / 60000) : (isDelivery ? 35 : 15) - elapsedMins
  const isOverdue = minsLeft <= 0
  const isWarn = !isOverdue && minsLeft <= (isDelivery ? 10 : 5)
  return {
    elapsedMins,
    isCompleted: false,
    isScheduledHold: false,
    isOverdue,
    isWarn,
    timerLabel: minsText(elapsedMins),
    badgeLabel: isOverdue ? 'LATE' : isWarn ? 'DUE SOON' : '',
  }
}

const gbp = (pence: number) => `£${(pence / 100).toFixed(2)}`

/** Given back so far on an order (pence), never more than its total. */
export function refundedPence(order: Pick<Order, 'payment'>): number {
  const p = order.payment
  const capped = (n: number) => Math.min(p.total, Math.max(0, n))
  if (p.status === 'refunded') return p.total
  if (typeof p.refundedPence === 'number') return capped(p.refundedPence)
  // Older orders: a refund and a manager's price change were both written here,
  // but only a price change also changed the total.
  const old = p.manualAdjustment
  return old && old.originalTotal === p.total ? capped(old.originalTotal - old.adjustedTotal) : 0
}

/** What the shop kept of an order's total (pence). */
export const netPaid = (order: Pick<Order, 'payment'>): number => order.payment.total - refundedPence(order)

/** Back into stock only while the food was not made yet. */
const notCookedYet = (status: OrderStatus) => status === 'placed' || status === 'accepted'

/** Puts cancelled items back into stock, or notes them as waste when they were already made. */
function returnStockOrWaste(order: Order, lines: CartLine[], restock: boolean, actor: string, reason: string) {
  if (order.isTest) return
  if (restock) restoreStockForOrderLines(lines, order.shortId, actor, reason)
  else logAuditEvent(actor, 'stock.waste', `#${order.shortId}`, `${lines.map((l) => `${l.qty}x ${l.name}`).join(', ')} | ${reason}`)
}

export interface CancelRefund {
  /** To give back (pence): what was paid, less anything refunded before. */
  amount: number
  cash: number
  card: number
  /** The money was taken on a till, so the refund has to be recorded on one. */
  onTill: boolean
  /** A till is open on this device. */
  tillOpenHere: boolean
}

/** What cancelling this order would give back, for the confirm screen. */
export function getCancelRefund(order: Order): CancelRefund {
  const p = order.payment
  const tillOpenHere = getCurrentShift()?.status === 'open'
  const amount = p.status === 'paid' && p.method !== 'complimentary' ? netPaid(order) : 0
  if (amount === 0) return { amount: 0, cash: 0, card: 0, onTill: false, tillOpenHere }
  const sale = findTillSale(order)
  const cashPaid = sale
    ? sale.cash
    : p.method === 'split'
    ? (p.splitDetails || []).filter((s) => s.method === 'cash').reduce((n, s) => n + s.amount, 0)
    : p.method === 'cash'
    ? p.total
    : 0
  const notedCash = (p.refunds || []).reduce((n, r) => n + r.cash, 0)
  const cash = Math.min(amount, Math.max(0, cashPaid - Math.max(notedCash, getRecordedRefunds(order.shortId).cash)))
  return {
    amount,
    cash,
    card: amount - cash,
    onTill: Boolean(sale) || Boolean(p.takenBy && wasTillOpenWithoutLog(p.paidAt)),
    tillOpenHere,
  }
}

export interface CancelOptions {
  /** Who cancels, for the audit log and the drawer record. */
  actor?: string
  /** True = the food was already made, so it does not go back into stock. Default: decided from the order's status. */
  foodMade?: boolean
  /** Manager's Manual Fix: also cancels orders that are out for delivery or complete. */
  force?: boolean
  /** Cancel a till-paid order although no till is open on this device. The refund is then noted as not on any till. */
  allowWithoutTill?: boolean
}

export interface CancelResult {
  ok: boolean
  order?: Order
  message: string
  /** 'needs_till': paid on a till, and no till is open on this device. */
  code?: 'needs_till'
  /** What was given back. `till` is where it was recorded, null = on no till. */
  refund?: { amount: number; cash: number; card: number; till: string | null }
}

export function cancelOrder(orderId: string, reason: string, options: CancelOptions = {}): CancelResult {
  return cancelWith(orderId, reason, options)
}

/** `finish` adds a manager's notes to the cancelled order, so there is only one save. */
function cancelWith(orderId: string, reason: string, options: CancelOptions, finish: (o: Order) => Order = (o) => o): CancelResult {
  const current = getStoredOrders()
  const order = current.find((o) => o.id === orderId || o.shortId === orderId)

  if (!order) {
    return { ok: false, message: 'Order not found.' }
  }

  // Cancelling twice would put the stock back twice and log a second refund.
  if (order.status === 'cancelled') {
    return { ok: false, message: 'This order is already cancelled.' }
  }

  if (!options.force) {
    if (order.status === 'delivered' || order.status === 'collected') {
      return { ok: false, message: 'Completed orders cannot be cancelled.' }
    }
    if (order.status === 'out_for_delivery') {
      return { ok: false, message: 'Driver is already on the road. Please call the store directly on ' + getBusinessDetails().phone }
    }
  }

  const actor = options.actor || 'Staff/Manager'
  const back = getCancelRefund(order)
  const toTill = back.onTill && back.tillOpenHere
  if (back.amount > 0 && back.onTill && !back.tillOpenHere && !options.allowWithoutTill) {
    return {
      ok: false,
      code: 'needs_till',
      message: `${gbp(back.amount)} was paid for this order on a till and no till is open on this device. Refund it on the till first (Orders > Complete > Refund), then cancel here.`,
    }
  }

  const now = new Date()
  const wasPaid = order.payment.status === 'paid'
  const alreadyRefunded = order.payment.status === 'refunded'
  const restock = options.foodMade === undefined ? notCookedYet(order.status) : !options.foodMade
  const shift = toTill ? getCurrentShift() : null
  // Customers read this on their tracking page.
  const moneyText = back.amount > 0 ? `${gbp(back.amount)} was refunded.` : alreadyRefunded ? 'The payment was already refunded.' : 'Nothing was charged.'
  const updatedOrder = finish({
    ...order,
    status: 'cancelled',
    etaMinutes: 0,
    payment: {
      ...order.payment,
      status: wasPaid ? 'refunded' : order.payment.status,
      ...(back.amount > 0
        ? {
            refundedPence: order.payment.total,
            refunds: [
              ...(order.payment.refunds || []),
              { at: now.toISOString(), amount: back.amount, cash: back.cash, card: back.card, reason, staff: actor, ...(shift ? { tillShiftId: shift.id, tillName: shift.tillName } : {}) },
            ],
          }
        : {}),
    },
    cancellation: {
      cancelledAt: now.toISOString(),
      reason,
      refundAmount: back.amount,
      refundStatus: wasPaid || alreadyRefunded ? 'processed' : 'not_applicable',
      stockRestored: restock && !order.isTest,
    },
    timeline: [
      ...order.timeline,
      {
        status: 'cancelled',
        timestamp: now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        title: back.amount > 0 ? 'Order Cancelled & Refunded' : 'Order Cancelled',
        description: `Reason: ${reason}. ${moneyText}`,
      },
    ],
  })

  if (!saveOrders(current.map((o) => (o.id === order.id ? updatedOrder : o)))) return NOT_SAVED
  playKitchenChime(true)

  // Money taken on a till goes back over the till, so its shift must show it.
  if (toTill) {
    if (back.cash > 0) recordTillRefund({ orderId: order.shortId, amountPence: back.cash, method: 'cash', staffName: actor, reason })
    if (back.card > 0) recordTillRefund({ orderId: order.shortId, amountPence: back.card, method: 'card', staffName: actor, reason })
  }
  returnStockOrWaste(order, order.lines, restock, actor, reason)
  logAuditEvent(actor, 'order.cancelled', `#${order.shortId}`, `${reason} | ${moneyText}${back.amount > 0 && !toTill ? ' Not recorded on a till.' : ''}`)

  const till = toTill ? shift?.tillName || 'this till' : null
  const how = [back.cash > 0 && `${gbp(back.cash)} cash`, back.card > 0 && `${gbp(back.card)} card`].filter(Boolean).join(' + ')
  return {
    ok: true,
    order: updatedOrder,
    message:
      back.amount === 0
        ? `Order #${order.shortId} cancelled successfully.`
        : toTill
        ? `Order #${order.shortId} cancelled. Give back ${how}.`
        : `Order #${order.shortId} cancelled. Give back ${how}. No till recorded this refund, so the drawer figure does not include it.`,
    ...(back.amount > 0 ? { refund: { amount: back.amount, cash: back.cash, card: back.card, till } } : {}),
  }
}

/**
 * The customer cancels an order that may never have reached the shop (see
 * isOrderUploadPending). Finds out first, so "cancelled" is only said when it is
 * true: the shop may have received the order although this phone got no answer.
 */
export async function cancelUnsentOrder(orderId: string, reason: string): Promise<{ ok: boolean; order?: Order; message: string }> {
  const state = await withdrawUnsentOrder(orderId)
  const res = cancelOrder(orderId, reason, { actor: 'Customer' })
  if (!res.ok) return res
  if (state === 'withdrawn') {
    releaseLoyaltyOrder(orderId)
    return { ...res, message: 'Cancelled. The shop never received this order.' }
  }
  const synced = state === 'sent' && (await syncNow())
  const order = getOrderById(orderId)
  if (order && order.status !== 'cancelled') {
    return { ok: false, order, message: `The kitchen has already started this order. Please call us on ${getBusinessDetails().phone}.` }
  }
  if (synced) return { ...res, order }
  return { ...res, order, message: `Cancelled on this device. We could not reach the shop, so please call ${getBusinessDetails().phone} to make sure.` }
}

export type TimeRange = 'today' | 'yesterday' | '7days' | '30days' | 'all'

export interface HourlyRushSlot {
  hour: number
  label: string
  count: number
  revenue: number
}

export interface DailyRevenueSlot {
  date: string
  label: string
  revenue: number
  count: number
}

export interface TopProductStat {
  id: string
  name: string
  count: number
  revenue: number
}

export interface TopToppingStat {
  id: string
  name: string
  count: number
}

export interface CRMCustomer {
  id: string
  name: string
  phone: string
  email: string
  address?: string
  postcode?: string
  orderCount: number
  totalSpend: number
  lastOrderDate: string
  favoriteItem: string
}

export interface ZReportData {
  reportNumber: string
  date: string
  generatedAt: string
  orderCount: number
  deliveryCount: number
  pickupCount: number
  cancelledCount: number
  grossFoodSubtotal: number
  deliveryFeesTotal: number
  serviceFeesTotal: number
  discountsTotal: number
  refundedTotal: number
  grandTotal: number
  cardTotal: number
  digitalPayTotal: number
  cashTotal: number
  tipsTotal: number
  /** Total VAT contained in the takings, from each product's rate (field name kept for old reports). */
  vatStandardAmount: number
  netSalesExVat: number
  vatBands?: VatBand[]
  deliveryRevenue: number
  pickupRevenue: number
  /** The day's takings split by where the order was rung up (website, till, phone, counter). */
  byChannel: { key: OrderSource; label: string; orders: number; total: number }[]
  /** Placed today, food out, but still to be paid for (e.g. a website pick-up settled on the till). */
  awaitingPayment: { orders: number; total: number }
  // Optional: reports made before these were added do not have them.
  /** Paid, but neither cash, card nor digital (complimentary, or the way it was paid is unknown). */
  otherTotal?: number
  /** Takings before part refunds: salesBeforeRefunds - partRefundsTotal = grandTotal. */
  salesBeforeRefunds?: number
  partRefundsTotal?: number
  /** Every refund behind refundedTotal. */
  refundedOrders?: { orderId: string; shortId: string; amount: number; total: number }[]
  /** False = no VAT number is set, so the VAT figures are zero. */
  vatRegistered?: boolean
}

export interface BusinessAnalytics {
  timeframe: TimeRange
  totalOrders: number
  completedCount: number
  activeCount: number
  cancelledCount: number
  grossRevenue: number
  estimatedFoodCost: number
  estimatedNetProfit: number
  grossMarginPercent: number
  aovPence: number
  deliveryOrdersCount: number
  pickupOrdersCount: number
  deliveryPercent: number
  pickupPercent: number
  tipsTotal: number
  discountsTotal: number
  aggregatorSavingsPence: number
  avgPrepTimeMins: number | null
  hourlyRush: HourlyRushSlot[]
  dailyRevenue: DailyRevenueSlot[]
  topProducts: TopProductStat[]
  topToppings: TopToppingStat[]
  crmCustomers: CRMCustomer[]
}

const TOPPING_NAME_MAP: Record<string, string> = {
  'extra-cheddar': 'Mature British Cheddar',
  'crispy-onions': 'Crispy Fried Shallots',
  'bacon-bits': 'Smoked Crispy Bacon Bits',
  'jalapenos': 'Fiery Pickled Jalapeños',
  'baked-beans': 'Heinz Baked Beanz',
  'tuna-mayo': 'Skipjack Tuna Mayo',
  'chilli-con-carne': 'Slow Cooked Beef Chilli',
  'coronation-chicken': 'Creamy Coronation Chicken',
  'cheesy-broccoli': 'Steamed Cheesy Broccoli',
  'garlic-mayo': 'Garlic & Herb Mayo',
  'chilli-sauce': 'Fiery Sriracha',
  'bbq-sauce': 'Smoky Hickory BBQ',
  'butter': 'Salted Farmhouse Butter',
}

const READY_STATUSES: OrderStatus[] = ['ready_for_pickup', 'ready_for_delivery', 'out_for_delivery', 'collected', 'delivered']

/** Parses a timeline stamp ("13:05" or "1:05 PM") back onto the order's calendar day. */
function timelineStampToDate(stamp: string, createdAt: string): Date | null {
  const m = stamp.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*([AaPp][Mm])?$/)
  if (!m) return null
  let hours = parseInt(m[1], 10)
  const minutes = parseInt(m[2], 10)
  const meridiem = m[3]?.toUpperCase()
  if (meridiem === 'PM' && hours < 12) hours += 12
  if (meridiem === 'AM' && hours === 12) hours = 0
  const placed = new Date(createdAt)
  const d = new Date(placed.getFullYear(), placed.getMonth(), placed.getDate(), hours, minutes, 0, 0)
  if (d.getTime() < placed.getTime() - 60_000) d.setDate(d.getDate() + 1) // crossed midnight
  return d
}

/**
 * Minutes from "placed" to "ready" averaged over completed orders — null until
 * there is at least one order to measure. Timeline stamps are wall-clock
 * strings, so anything unparseable is skipped rather than guessed.
 */
export function averagePrepMinutes(orders: Order[]): number | null {
  const samples: number[] = []
  orders.forEach((o) => {
    const ready = o.timeline.find((t) => READY_STATUSES.includes(t.status))
    if (!ready) return
    const readyAt = timelineStampToDate(ready.timestamp, o.createdAt)
    if (!readyAt) return
    const mins = (readyAt.getTime() - new Date(o.createdAt).getTime()) / 60000
    if (mins >= 0 && mins < 6 * 60) samples.push(mins)
  })
  if (samples.length === 0) return null
  return Math.round(samples.reduce((a, b) => a + b, 0) / samples.length)
}

/** Real trading only: training orders from "Simulate rush" never reach a figure. */
export const realOrders = (orders: Order[]) => orders.filter((o) => !o.isTest)

/**
 * The one rule for "this is money the shop took": paid for and not cancelled.
 * Not "delivered or collected" — a counter sale is paid and handed over at once
 * and never gets that status, so every figure built on it showed £0 for the till.
 */
export const isPaidSale = (o: Pick<Order, 'status' | 'payment'>): boolean => o.status !== 'cancelled' && o.payment?.status === 'paid'

/** The day an order's money belongs to: when it was paid, not when it was placed (a pre-order is paid days later). */
export function takingsDate(o: Order): Date {
  const taken = o.payment.status === 'paid' || o.payment.status === 'refunded'
  return new Date((taken ? o.payment.paidAt : o.status === 'cancelled' ? o.cancellation?.cancelledAt : undefined) || o.createdAt)
}

/** First and last (exclusive) moment of a report period. Counted in calendar days, so a clock change does not shift it. */
export function timeframeBounds(timeframe: TimeRange, now: Date = new Date()): { from: number; to: number } {
  const day = (offset: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset).getTime()
  if (timeframe === 'today') return { from: day(0), to: Infinity }
  if (timeframe === 'yesterday') return { from: day(-1), to: day(0) }
  if (timeframe === '7days') return { from: day(-7), to: Infinity }
  if (timeframe === '30days') return { from: day(-30), to: Infinity }
  return { from: -Infinity, to: Infinity }
}

/** Does this order's money belong to the period? */
export function isInTimeframe(o: Order, timeframe: TimeRange, now: Date = new Date()): boolean {
  const { from, to } = timeframeBounds(timeframe, now)
  const at = takingsDate(o).getTime()
  return at >= from && at < to
}

export type Tender = 'cash' | 'card' | 'digital' | 'other'
const TENDERS: Tender[] = ['cash', 'card', 'digital', 'other']

function tenderOf(method: PaymentMethod | 'online'): Tender {
  if (method === 'cash') return 'cash'
  if (method === 'card' || method === 'driver_device') return 'card'
  if (method === 'apple_pay' || method === 'google_pay' || method === 'online') return 'digital'
  return 'other'
}

/** How one order was paid, after refunds. The parts always add up to netPaid(order). */
function orderTenders(o: Order): Record<Tender, number> {
  const p = o.payment
  const out: Record<Tender, number> = { cash: 0, card: 0, digital: 0, other: 0 }
  let rest = p.total
  if (p.method === 'split') {
    for (const s of p.splitDetails || []) {
      const part = Math.min(rest, Math.max(0, s.amount))
      out[tenderOf(s.method)] += part
      rest -= part
    }
  }
  out[p.method === 'split' ? 'other' : tenderOf(p.method)] += rest

  let back = refundedPence(o)
  const take = (tender: Tender, pence: number) => {
    const part = Math.min(back, out[tender], Math.max(0, pence))
    out[tender] -= part
    back -= part
  }
  p.refunds?.forEach((r) => {
    take('cash', r.cash)
    take('card', r.card)
  })
  TENDERS.forEach((t) => take(t, back))
  return out
}

/** Paid orders split by how they were paid, after refunds. The four amounts add up to the takings. */
export function tenderTotals(orders: Order[]): Record<Tender, { amount: number; count: number }> {
  const out = Object.fromEntries(TENDERS.map((t) => [t, { amount: 0, count: 0 }])) as Record<Tender, { amount: number; count: number }>
  orders.filter(isPaidSale).forEach((o) => {
    const parts = orderTenders(o)
    TENDERS.forEach((t) => {
      if (parts[t] <= 0) return
      out[t].amount += parts[t]
      out[t].count += 1
    })
  })
  return out
}

export function getDetailedBusinessAnalytics(allOrders: Order[], timeframe: TimeRange = 'today'): BusinessAnalytics {
  const orders = realOrders(allOrders)
  const now = new Date()

  // Filter orders by chosen timeframe
  const filteredOrders = orders.filter((o) => isInTimeframe(o, timeframe, now))

  const completedOrders = filteredOrders.filter(isPaidSale)
  const activeOrders = filteredOrders.filter((o) => !['delivered', 'collected', 'cancelled'].includes(o.status))
  const cancelledOrders = filteredOrders.filter((o) => o.status === 'cancelled')

  const grossRevenue = completedOrders.reduce((sum, o) => sum + netPaid(o), 0)
  const deliveryOrders = completedOrders.filter((o) => o.fulfilment === 'delivery')
  const pickupOrders = completedOrders.filter((o) => o.fulfilment === 'pickup')

  const deliveryOrdersCount = deliveryOrders.length
  const pickupOrdersCount = pickupOrders.length
  const completedCount = completedOrders.length

  const deliveryPercent = completedCount > 0 ? Math.round((deliveryOrdersCount / completedCount) * 100) : 0
  const pickupPercent = completedCount > 0 ? 100 - deliveryPercent : 0

  const tipsTotal = completedOrders.reduce((sum, o) => sum + (o.payment.tip || 0), 0)
  const discountsTotal = completedOrders.reduce((sum, o) => sum + (o.payment.discount || 0), 0)

  // AOV: average order value
  const aovPence = completedCount > 0 ? Math.round(grossRevenue / completedCount) : 0

  // Estimated food cost (approx 32% COGS in jacket potato shop)
  const estimatedFoodCost = Math.round(grossRevenue * 0.32)
  const estimatedNetProfit = Math.max(0, grossRevenue - estimatedFoodCost)
  const grossMarginPercent = grossRevenue > 0 ? Math.round((estimatedNetProfit / grossRevenue) * 100) : 0

  // Aggregator savings vs Deliveroo / Uber Eats (average 30% commission saved)
  const aggregatorSavingsPence = Math.round(grossRevenue * 0.30)

  // Hourly rush hour distribution (11:00 to 22:00)
  const hoursMap: Record<number, { count: number; revenue: number }> = {}
  for (let h = 11; h <= 22; h++) {
    hoursMap[h] = { count: 0, revenue: 0 }
  }

  filteredOrders.filter((o) => o.status !== 'cancelled').forEach((ord) => {
    const d = new Date(ord.createdAt)
    const h = d.getHours()
    if (hoursMap[h]) {
      hoursMap[h].count += 1
      if (isPaidSale(ord)) hoursMap[h].revenue += netPaid(ord)
    }
  })

  const hourlyRush: HourlyRushSlot[] = Object.keys(hoursMap).map((hStr) => {
    const h = parseInt(hStr, 10)
    const ampm = h >= 12 ? 'PM' : 'AM'
    const displayH = h > 12 ? h - 12 : h
    return {
      hour: h,
      label: `${displayH} ${ampm}`,
      count: hoursMap[h].count,
      revenue: hoursMap[h].revenue,
    }
  })

  // Daily revenue trend (last 7 days)
  const daysMap: Record<string, { label: string; revenue: number; count: number }> = {}
  const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
  // Keyed by *local* calendar day so a late-evening order lands on the right bar.
  const localDayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  for (let i = 6; i >= 0; i--) {
    const dateObj = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i)
    const label = `${dayNames[dateObj.getDay()]} ${dateObj.getDate()}`
    daysMap[localDayKey(dateObj)] = { label, revenue: 0, count: 0 }
  }

  orders.forEach((o) => {
    if (!isPaidSale(o)) return
    const dateKey = localDayKey(takingsDate(o))
    if (daysMap[dateKey]) {
      daysMap[dateKey].count += 1
      daysMap[dateKey].revenue += netPaid(o)
    }
  })

  const dailyRevenue: DailyRevenueSlot[] = Object.keys(daysMap).map((date) => ({
    date,
    label: daysMap[date].label,
    revenue: daysMap[date].revenue,
    count: daysMap[date].count,
  }))

  // Top products ranking
  const productMap: Record<string, { name: string; count: number; revenue: number }> = {}
  filteredOrders.filter((o) => o.status !== 'cancelled').forEach((o) => {
    o.lines.forEach((l) => {
      if (!productMap[l.productId]) {
        productMap[l.productId] = { name: l.name, count: 0, revenue: 0 }
      }
      productMap[l.productId].count += l.qty
      productMap[l.productId].revenue += lineUnitPrice(l) * l.qty
    })
  })

  const topProducts: TopProductStat[] = Object.keys(productMap)
    .map((id) => ({
      id,
      name: productMap[id].name,
      count: productMap[id].count,
      revenue: productMap[id].revenue,
    }))
    .sort((a, b) => b.count - a.count)

  // Top toppings ranking
  const extrasMap: Record<string, number> = {}

  filteredOrders.filter((o) => o.status !== 'cancelled').forEach((o) => {
    o.lines.forEach((l) => {
      l.extras.forEach((ext) => {
        extrasMap[ext] = (extrasMap[ext] || 0) + l.qty
      })
    })
  })

  const topToppings: TopToppingStat[] = Object.keys(extrasMap)
    .map((id) => ({
      id,
      name: TOPPING_NAME_MAP[id] || id,
      count: extrasMap[id],
    }))
    .sort((a, b) => b.count - a.count)

  // Customer CRM aggregation
  const customerMap: Record<string, CRMCustomer> = {}
  orders.forEach((o) => {
    if (o.status === 'cancelled') return
    // Walk-in till sales carry a placeholder identity — they are not a customer record.
    if (o.customer.email?.endsWith('@justspuds.uk') || o.customer.phone === '01296 423456') return
    const key = o.customer.email?.toLowerCase().trim() || o.customer.phone?.trim()
    if (!key) return
    if (!customerMap[key]) {
      customerMap[key] = {
        id: `crm-${key.replace(/[^a-z0-9]/gi, '')}`,
        name: o.customer.name,
        phone: o.customer.phone,
        email: o.customer.email,
        address: o.customer.streetAddress,
        postcode: o.customer.postcode,
        orderCount: 0,
        totalSpend: 0,
        lastOrderDate: o.createdAt,
        favoriteItem: o.lines[0]?.name || 'British Classic',
      }
    }
    customerMap[key].orderCount += 1
    if (isPaidSale(o)) customerMap[key].totalSpend += netPaid(o)
    if (new Date(o.createdAt).getTime() > new Date(customerMap[key].lastOrderDate).getTime()) {
      customerMap[key].lastOrderDate = o.createdAt
      customerMap[key].favoriteItem = o.lines[0]?.name || customerMap[key].favoriteItem
    }
  })

  const crmCustomers = Object.values(customerMap).sort((a, b) => b.totalSpend - a.totalSpend)

  return {
    timeframe,
    totalOrders: filteredOrders.length,
    completedCount,
    activeCount: activeOrders.length,
    cancelledCount: cancelledOrders.length,
    grossRevenue,
    estimatedFoodCost,
    estimatedNetProfit,
    grossMarginPercent,
    aovPence,
    deliveryOrdersCount,
    pickupOrdersCount,
    deliveryPercent,
    pickupPercent,
    tipsTotal,
    discountsTotal,
    aggregatorSavingsPence,
    avgPrepTimeMins: averagePrepMinutes(completedOrders),
    hourlyRush,
    dailyRevenue,
    topProducts,
    topToppings,
    crmCustomers,
  }
}

/**
 * The day's takings across every channel (website, phone, till), for the owner's
 * daily report. `day` picks the trading day — only orders paid on it count, so
 * the figure is the day's, never a running total since launch. Refunds are taken
 * off the day the order was paid.
 */
export function generateZReport(allOrders: Order[], day: Date = new Date()): ZReportData {
  const now = new Date()
  const sameDay = (d: Date) => {
    return d.getFullYear() === day.getFullYear() && d.getMonth() === day.getMonth() && d.getDate() === day.getDate()
  }
  const real = realOrders(allOrders)
  const orders = real.filter((o) => sameDay(takingsDate(o)))
  const targetDateStr = day.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
  const reportNumber = `${day.getFullYear()}${(day.getMonth() + 1).toString().padStart(2, '0')}${day.getDate().toString().padStart(2, '0')}-01`

  // The day's takings are what was actually paid for. A counter sale is paid and
  // handed over at once (it never gets marked "collected"), so counting only
  // delivered/collected orders used to report £0.00 on a day of till sales.
  const completed = orders.filter(isPaidSale)
  const cancelled = orders.filter((o) => o.status === 'cancelled')
  /** Placed today but not paid yet — a website pick-up that is settled on the till. */
  const awaitingPayment = real.filter((o) => sameDay(new Date(o.createdAt)) && o.status !== 'cancelled' && o.payment.status !== 'paid' && o.payment.status !== 'refunded')

  const deliveryOrders = completed.filter((o) => o.fulfilment === 'delivery')
  const pickupOrders = completed.filter((o) => o.fulfilment === 'pickup')

  const grossFoodSubtotal = completed.reduce((sum, o) => sum + o.payment.subtotal, 0)
  const deliveryFeesTotal = completed.reduce((sum, o) => sum + o.payment.deliveryFee, 0)
  const serviceFeesTotal = completed.reduce((sum, o) => sum + o.payment.serviceFee, 0)
  const discountsTotal = completed.reduce((sum, o) => sum + o.payment.discount, 0)
  const tipsTotal = completed.reduce((sum, o) => sum + o.payment.tip, 0)
  const salesBeforeRefunds = completed.reduce((sum, o) => sum + o.payment.total, 0)
  const partRefundsTotal = completed.reduce((sum, o) => sum + refundedPence(o), 0)
  const grandTotal = salesBeforeRefunds - partRefundsTotal
  // Nothing was paid for a complimentary order, so cancelling one is not a refund.
  const refundedOrders = orders
    .filter((o) => (o.payment.status === 'paid' || o.payment.status === 'refunded') && o.payment.method !== 'complimentary' && refundedPence(o) > 0)
    .map((o) => ({ orderId: o.id, shortId: o.shortId, amount: refundedPence(o), total: o.payment.total }))
  const refundedTotal = refundedOrders.reduce((sum, r) => sum + r.amount, 0)

  const tenders = tenderTotals(completed)

  const deliveryRevenue = deliveryOrders.reduce((sum, o) => sum + netPaid(o), 0)
  const pickupRevenue = pickupOrders.reduce((sum, o) => sum + netPaid(o), 0)

  // VAT from each product's own rate (tips excluded) — see services/vat.ts.
  const vatRegistered = isVatRegistered()
  const vat = vatRegistered ? ordersVat(completed, refundedPence) : null
  const vatStandardAmount = vat?.vat ?? 0
  const netSalesExVat = grandTotal - vatStandardAmount

  return {
    reportNumber,
    date: targetDateStr,
    generatedAt: now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
    orderCount: completed.length,
    deliveryCount: deliveryOrders.length,
    pickupCount: pickupOrders.length,
    cancelledCount: cancelled.length,
    grossFoodSubtotal,
    deliveryFeesTotal,
    serviceFeesTotal,
    discountsTotal,
    refundedTotal,
    grandTotal,
    cardTotal: tenders.card.amount,
    digitalPayTotal: tenders.digital.amount,
    cashTotal: tenders.cash.amount,
    otherTotal: tenders.other.amount,
    salesBeforeRefunds,
    partRefundsTotal,
    refundedOrders,
    tipsTotal,
    vatStandardAmount,
    netSalesExVat,
    vatBands: vat?.bands,
    vatRegistered,
    deliveryRevenue,
    pickupRevenue,
    byChannel: CHANNEL_LABELS.map(({ key, label }) => {
      const taken = completed.filter((o) => (o.source || 'WEBSITE') === key)
      return { key, label, orders: taken.length, total: taken.reduce((sum, o) => sum + netPaid(o), 0) }
    }).filter((c) => c.orders > 0),
    awaitingPayment: { orders: awaitingPayment.length, total: awaitingPayment.reduce((sum, o) => sum + o.payment.total, 0) },
  }
}

const CHANNEL_LABELS: { key: OrderSource; label: string }[] = [
  { key: 'WEBSITE', label: 'Website' },
  { key: 'TILL', label: 'Till (counter)' },
  { key: 'PHONE', label: 'Phone' },
  { key: 'STAFF', label: 'Staff' },
]

export function downloadCSV(filename: string, csvContent: string): void {
  if (typeof window === 'undefined') return
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.setAttribute('href', url)
  link.setAttribute('download', filename)
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
}

export function exportOrdersCSV(orders: Order[]): void {
  const headers = [
    'Order ID',
    'Date & Time',
    'Customer Name',
    'Customer Phone',
    'Customer Email',
    'Fulfillment',
    'Address',
    'Postcode',
    'Items Summary',
    'Subtotal (£)',
    'Delivery Fee (£)',
    'Tip (£)',
    'Discount (£)',
    'Total Paid (£)',
    'Payment Method',
    'Status',
    'Refunded (£)',
  ]

  const rows = orders.map((o) => {
    const itemsStr = o.lines.map((l) => `${l.qty}x ${l.name}${l.meal ? ' (+Meal Deal)' : ''}`).join('; ')
    return [
      `"${o.shortId}"`,
      `"${new Date(o.createdAt).toLocaleString()}"`,
      `"${o.customer.name.replace(/"/g, '""')}"`,
      `"${o.customer.phone}"`,
      `"${o.customer.email}"`,
      `"${o.fulfilment}"`,
      `"${(o.customer.streetAddress || '').replace(/"/g, '""')}"`,
      `"${o.customer.postcode || ''}"`,
      `"${itemsStr.replace(/"/g, '""')}"`,
      (o.payment.subtotal / 100).toFixed(2),
      (o.payment.deliveryFee / 100).toFixed(2),
      (o.payment.tip / 100).toFixed(2),
      (o.payment.discount / 100).toFixed(2),
      (o.payment.total / 100).toFixed(2),
      `"${o.payment.method}"`,
      `"${o.status}"`,
      (refundedPence(o) / 100).toFixed(2),
    ].join(',')
  })

  const csv = [headers.join(','), ...rows].join('\n')
  downloadCSV(`just_spuds_orders_ledger_${new Date().toISOString().split('T')[0]}.csv`, csv)
}

export function exportCustomersCSV(customers: CRMCustomer[]): void {
  const headers = [
    'Customer Name',
    'Phone Number',
    'Email Address',
    'Street Address',
    'Postcode',
    'Total Orders',
    'Lifetime Value (£)',
    'Last Order Date',
    'Favorite Dish',
  ]

  const rows = customers.map((c) => [
    `"${c.name.replace(/"/g, '""')}"`,
    `"${c.phone}"`,
    `"${c.email}"`,
    `"${(c.address || '').replace(/"/g, '""')}"`,
    `"${c.postcode || ''}"`,
    c.orderCount,
    (c.totalSpend / 100).toFixed(2),
    `"${new Date(c.lastOrderDate).toLocaleDateString()}"`,
    `"${c.favoriteItem.replace(/"/g, '""')}"`,
  ].join(','))

  const csv = [headers.join(','), ...rows].join('\n')
  downloadCSV(`just_spuds_customers_crm_${new Date().toISOString().split('T')[0]}.csv`, csv)
}

/**
 * Short confirmation chime for status changes made on this screen (accept,
 * dispatch, driver events). Uses the shared AudioContext — a fresh context per
 * call hits the browser's context cap after a few plays and goes silent.
 */
export function playKitchenChime(isAlert = false) {
  const ctx = getSharedAudioContext()
  if (!ctx) return
  try {
    const now = ctx.currentTime
    const osc1 = ctx.createOscillator()
    const osc2 = ctx.createOscillator()
    const gain = ctx.createGain()

    osc1.type = isAlert ? 'sawtooth' : 'sine'
    osc2.type = 'triangle'

    if (isAlert) {
      // Alert chime (lower urgent tones)
      osc1.frequency.setValueAtTime(440, now)
      osc1.frequency.exponentialRampToValueAtTime(330, now + 0.25)
      osc2.frequency.setValueAtTime(554, now)
      osc2.frequency.exponentialRampToValueAtTime(440, now + 0.25)
    } else {
      // Pleasant bright Uber Eats-style incoming order bell
      osc1.frequency.setValueAtTime(587.33, now) // D5
      osc1.frequency.setValueAtTime(880, now + 0.12) // A5
      osc1.frequency.setValueAtTime(1174.66, now + 0.24) // D6

      osc2.frequency.setValueAtTime(440, now)
      osc2.frequency.setValueAtTime(659.25, now + 0.12)
      osc2.frequency.setValueAtTime(880, now + 0.24)
    }

    gain.gain.setValueAtTime(0.3, now)
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.7)

    osc1.connect(gain)
    osc2.connect(gain)
    gain.connect(ctx.destination)

    osc1.start(now)
    osc2.start(now)
    osc1.stop(now + 0.7)
    osc2.stop(now + 0.7)
  } catch {
    // Ignore audio permission edge cases
  }
}

export interface KitchenPauseState {
  isPaused: boolean
  pausedAt?: string
  resumeAt?: string // ISO string or 'manual'
  durationMinutes?: number
  reasonCode: 'rush_capacity' | 'baking_potatoes' | 'equipment_maintenance' | 'weather_delivery' | 'custom'
  reasonText: string
  pausedBy?: string
}

export const PAUSE_REASON_PRESETS = [
  {
    code: 'rush_capacity' as const,
    label: '👨‍🍳 Peak Rush / Kitchen Capacity',
    defaultText: 'Kitchen is currently experiencing peak rush orders. Taking a brief 20-min breather so every dish is served piping hot!',
    suggestedMinutes: 20,
  },
  {
    code: 'baking_potatoes' as const,
    label: '🥔 Fresh Spuds Baking in Oven',
    defaultText: 'A fresh batch of British King Edward jacket potatoes is baking in the oven. Freshly roasted spuds ready in 15 mins!',
    suggestedMinutes: 15,
  },
  {
    code: 'equipment_maintenance' as const,
    label: '⚡ Equipment / Oven Recalibration',
    defaultText: 'Brief scheduled kitchen equipment check & oven temperature calibration in progress.',
    suggestedMinutes: 30,
  },
  {
    code: 'weather_delivery' as const,
    label: '🌧️ Delivery Delay / Adverse Weather',
    defaultText: 'High delivery road delays in Aylesbury area. Temporary delivery hold to keep drivers safe.',
    suggestedMinutes: 45,
  },
  {
    code: 'custom' as const,
    label: '✍️ Custom Staff Reason',
    defaultText: 'Kitchen orders temporarily held by staff.',
    suggestedMinutes: 30,
  },
] as const

const PAUSE_STORAGE_KEY = PAUSE_STORAGE_KEY_EARLY

const DEFAULT_PAUSE_STATE: KitchenPauseState = {
  isPaused: false,
  reasonCode: 'rush_capacity',
  reasonText: '',
}

type PauseListener = (pause: KitchenPauseState) => void
const pauseListeners = new Set<PauseListener>()

export function getKitchenPauseState(): KitchenPauseState {
  if (typeof window === 'undefined') return DEFAULT_PAUSE_STATE
  try {
    const raw = localStorage.getItem(PAUSE_STORAGE_KEY)
    if (!raw) return DEFAULT_PAUSE_STATE
    const parsed: KitchenPauseState = JSON.parse(raw)
    
    // Auto-expire if resumeAt timestamp passed
    if (parsed.isPaused && parsed.resumeAt && parsed.resumeAt !== 'manual') {
      const resumeTime = new Date(parsed.resumeAt).getTime()
      if (!isNaN(resumeTime) && Date.now() >= resumeTime) {
        const expiredState: KitchenPauseState = { isPaused: false, reasonCode: parsed.reasonCode, reasonText: '' }
        localStorage.setItem(PAUSE_STORAGE_KEY, JSON.stringify(expiredState))
        return expiredState
      }
    }
    return parsed
  } catch {
    return DEFAULT_PAUSE_STATE
  }
}

export function setKitchenPause(state: KitchenPauseState): void {
  if (typeof window === 'undefined') return
  try {
    localStorage.setItem(PAUSE_STORAGE_KEY, JSON.stringify(state))
    markDocChanged('kitchen.pause')
    pauseListeners.forEach((fn) => fn(state))
    channel?.postMessage({ type: 'KITCHEN_PAUSE_UPDATED', pause: state })
    if (state.isPaused) {
      playKitchenChime(true)
    }
  } catch (err) {
    console.error('Failed to update kitchen pause state', err)
  }
}

export function resumeKitchenOrders(): void {
  const current = getKitchenPauseState()
  setKitchenPause({
    isPaused: false,
    reasonCode: current.reasonCode,
    reasonText: '',
  })
}

export function subscribeKitchenPause(fn: PauseListener): () => void {
  pauseListeners.add(fn)
  fn(getKitchenPauseState())

  const handleMessage = (event: MessageEvent) => {
    if (event.data?.type === 'KITCHEN_PAUSE_UPDATED') {
      fn(getKitchenPauseState())
    }
  }

  const handleStorage = (event: StorageEvent) => {
    if (event.key === PAUSE_STORAGE_KEY) {
      fn(getKitchenPauseState())
    }
  }

  channel?.addEventListener('message', handleMessage)
  window.addEventListener('storage', handleStorage)

  // Periodic check for auto-expiry
  const interval = setInterval(() => {
    fn(getKitchenPauseState())
  }, 10000)

  return () => {
    pauseListeners.delete(fn)
    channel?.removeEventListener('message', handleMessage)
    window.removeEventListener('storage', handleStorage)
    clearInterval(interval)
  }
}

export function getMenuStockOverrides(): Record<string, boolean> {
  if (typeof window === 'undefined') return {}
  try {
    const raw = localStorage.getItem(STOCK_KEY)
    return raw ? JSON.parse(raw) : {}
  } catch {
    return {}
  }
}

type StockListener = (stock: Record<string, boolean>) => void
const stockListeners = new Set<StockListener>()

/**
 * Subscribe to stock (86'ing) changes — mirrors subscribeOrders.
 *
 * This exists because toggleItemStock was already broadcasting STOCK_UPDATED to
 * zero listeners: every customer surface read getMenuStockOverrides() once on
 * mount (or inline during render) and never learned about later changes. Staff
 * marking an item sold out therefore did nothing for anyone who already had the
 * menu open — they could keep ordering it, and the kitchen received tickets it
 * could not make.
 *
 * Covers same-tab (local listener set), cross-tab (BroadcastChannel) and the
 * storage-event fallback, exactly as the orders bus does.
 */
export function subscribeStock(fn: StockListener): () => void {
  stockListeners.add(fn)
  fn(getMenuStockOverrides())

  const handleMessage = (event: MessageEvent) => {
    if (event.data?.type === 'STOCK_UPDATED') fn(getMenuStockOverrides())
  }
  const handleStorage = (event: StorageEvent) => {
    if (event.key === STOCK_KEY) fn(getMenuStockOverrides())
  }

  channel?.addEventListener('message', handleMessage)
  window.addEventListener('storage', handleStorage)

  return () => {
    stockListeners.delete(fn)
    channel?.removeEventListener('message', handleMessage)
    window.removeEventListener('storage', handleStorage)
  }
}

function saveStockOverrides(next: Record<string, boolean>): void {
  localStorage.setItem(STOCK_KEY, JSON.stringify(next))
  markDocChanged('menu.stockOverrides')
  channel?.postMessage({ type: 'STOCK_UPDATED', stock: next })
  stockListeners.forEach((fn) => fn(next))
}

/**
 * Marks an item sold out, or puts it back on sale. `id` is a product id, or an
 * optionStockKey() for a topping, sauce or salad.
 */
export function toggleItemStock(id: string, inStock: boolean): void {
  if (typeof window === 'undefined') return
  try {
    const current = getMenuStockOverrides()
    const product = inStock ? getProducts().find((p) => p.id === id) : undefined
    // "On sale" is the normal state, so nothing is stored for it: a stored "yes"
    // would keep selling the item after its count reaches 0. It is only stored
    // when staff sell something the count or the product editor says is off.
    if (!inStock) current[id] = false
    else if (product && (product.available === false || isOutOfStock(product))) current[id] = true
    else delete current[id]
    saveStockOverrides(current)
  } catch {
    // Ignore
  }
}

/**
 * Call after staff save a new stock count. The count decides again, so a "sell
 * it anyway" is removed. A "sold out" set by hand stays: 'still_off' means ask
 * whether to put it back on sale (then toggleItemStock(id, true)).
 */
export function syncStockOverrideAfterCount(productId: string, newCount: number): 'ok' | 'still_off' {
  const current = getMenuStockOverrides()
  if (current[productId] === true) {
    delete current[productId]
    try {
      saveStockOverrides(current)
    } catch {
      // Ignore
    }
  }
  return current[productId] === false && newCount > 0 ? 'still_off' : 'ok'
}

export type StockOptionKind = 'extra' | 'sauce' | 'salad'

/** Toppings, sauces and salads share the sold-out list with products, under these keys. */
export const optionStockKey = (kind: StockOptionKind, id: string) => `${kind}:${id}`

export function isOptionSoldOut(kind: StockOptionKind, id: string, overrides: Record<string, boolean> = getMenuStockOverrides()): boolean {
  return overrides[optionStockKey(kind, id)] === false
}

/** Names of the sold-out toppings, sauces and salads chosen on these lines (empty = all fine). */
export function soldOutOptions(lines: Pick<CartLine, 'extras' | 'sauces' | 'salads'>[], overrides: Record<string, boolean> = getMenuStockOverrides()): string[] {
  const names = new Set<string>()
  lines.forEach((l) => {
    const check = (kind: StockOptionKind, ids: string[] | undefined) => ids?.forEach((id) => isOptionSoldOut(kind, id, overrides) && names.add(optionLabel(id)))
    check('extra', l.extras)
    check('sauce', l.sauces)
    check('salad', l.salads)
  })
  return [...names]
}

/**
 * Two realistic web orders for testing the alarm, tickets and printer from the
 * admin console. Priced from the lines so the ticket and the total agree.
 */
export function injectSimulatedRushOrders(): Order[] {
  const lines1: CartLine[] = [
    {
      lineId: `line-sim-${Date.now()}-1`,
      productId: 'spud-great-british',
      name: 'The Great British Classic',
      category: 'SPUDS',
      image: '/assets/food/spuds/spud-father.png',
      base: 695,
      extras: ['cheese', 'crispy-onions'],
      sauces: ['spud-special'],
      meal: true,
      mealDrink: 'Coca Cola Can',
      mealSnack: 'Ready Salted Crisps',
      qty: 2,
    },
  ]
  const lines2: CartLine[] = [
    {
      lineId: `line-sim-${Date.now()}-2`,
      productId: 'panini-chicken-bacon',
      name: 'Chicken Breast & Bacon Melt Panini',
      category: 'PANINIS',
      image: '/assets/food/paninis/panini-chicken-bacon.png',
      base: 595,
      extras: ['extra-cheese'],
      sauces: ['chipotle'],
      meal: false,
      qty: 1,
    },
  ]
  const subtotalOf = (lines: CartLine[]) => lines.reduce((acc, l) => acc + lineUnitPrice(l) * l.qty, 0)

  const sub1 = subtotalOf(lines1)
  const sim1 = createNewOrder({
    isTest: true,
    fulfilment: 'delivery',
    customer: {
      name: 'TEST ORDER — Oliver Thorne',
      phone: '07891 445566',
      email: 'oliver.t@example.co.uk',
      streetAddress: '14 Bicester Road, Meadowcroft',
      postcode: 'HP19 8AA',
    },
    paymentMethod: 'apple_pay',
    cardLast4: '4242',
    cardBrand: 'Visa',
    subtotal: sub1,
    deliveryFee: 399,
    serviceFee: 50,
    tip: 150,
    discount: 0,
    total: sub1 + 399 + 50 + 150,
    kitchenNotes: 'Extra crispy skins, well buttered. Please ring bell, dog is friendly.',
    lines: lines1,
  })

  const sub2 = subtotalOf(lines2)
  const sim2 = createNewOrder({
    isTest: true,
    fulfilment: 'pickup',
    customer: {
      name: 'TEST ORDER — Sophie Bennett',
      phone: '07722 998811',
      email: 'sophie.b@aylesbury.org',
    },
    paymentMethod: 'google_pay',
    subtotal: sub2,
    deliveryFee: 0,
    serviceFee: 30,
    tip: 100,
    discount: 0,
    total: sub2 + 30 + 100,
    kitchenNotes: 'Cut panini in half please. Collecting on lunch break at 12:45.',
    lines: lines2,
  })

  return [sim1, sim2]
}

export function submitOrderReview(
  orderId: string,
  reviewData: { rating: number; tags?: string[]; comment?: string }
): Order | null {
  const orders = getStoredOrders()
  const idx = orders.findIndex(
    (o) => o.id === orderId || o.shortId.toLowerCase() === orderId.toLowerCase()
  )
  if (idx === -1) return null

  const order = orders[idx]
  const newReview: OrderReview = {
    rating: Math.max(1, Math.min(5, reviewData.rating)),
    tags: reviewData.tags || [],
    comment: (reviewData.comment || '').trim(),
    createdAt: new Date().toISOString(),
  }

  const updated: Order = {
    ...order,
    review: newReview,
  }

  orders[idx] = updated
  if (!saveOrders(orders)) return null
  return updated
}

// -------------------------------------------------------------
// DRIVER DISPATCH & ATOMIC FIRST-CLAIM ENGINE
// -------------------------------------------------------------

/** A cancelled or finished order is nobody's delivery any more. Returns why, or null when it can go ahead. */
function closedForDrivers(order: Order): string | null {
  if (order.status === 'cancelled') return `Order #${order.shortId} was cancelled. Do not deliver it.`
  if (order.status === 'delivered' || order.status === 'collected') return `Order #${order.shortId} is already complete.`
  return null
}

/** What the driver earns for this delivery (pence): the delivery charge the customer paid. */
export const driverPayFor = (order: Pick<Order, 'payment'>): number => order.payment.deliveryFee || 0

const NO_DRIVER = {
  assignedDriverId: undefined,
  assignedDriverName: undefined,
  assignedDriverPhone: undefined,
  assignedDriverVehicle: undefined,
  assignedDriverReg: undefined,
  assignedDriverAvatar: undefined,
  assignedAt: undefined,
}

/**
 * Staff requests driver dispatch when order is ready or in oven.
 */
export function sendOrderToDrivers(orderId: string): { ok: boolean; order?: Order; message: string } {
  const orders = getStoredOrders()
  const idx = orders.findIndex((o) => o.id === orderId || o.shortId === orderId)
  if (idx === -1) return { ok: false, message: 'Order not found.' }

  const order = orders[idx]
  if (order.fulfilment !== 'delivery') {
    return { ok: false, message: 'Only delivery orders can be dispatched to drivers.' }
  }

  const closed = closedForDrivers(order)
  if (closed) return { ok: false, message: closed }
  if (order.status === 'out_for_delivery' || order.status === 'order_collected') {
    return { ok: false, message: 'A driver is already on the way with this order.' }
  }
  // After a failed attempt it can go out again, with any driver.
  const retry = order.status === 'failed_delivery'
  if (order.deliveryDetails?.assignedDriverId && !retry) {
    return { ok: false, message: `${order.deliveryDetails.assignedDriverName || 'A driver'} already has this delivery.` }
  }

  const deliveryPin = order.deliveryDetails?.deliveryPin || Math.floor(1000 + Math.random() * 9000).toString()

  const updated: Order = {
    ...order,
    status: 'ready_for_delivery',
    ...(retry ? { driver: undefined } : {}),
    deliveryDetails: {
      ...order.deliveryDetails,
      ...(retry ? NO_DRIVER : {}),
      deliveryPin,
      dispatchRequestedAt: new Date().toISOString(),
      rejectedDriverIds: order.deliveryDetails?.rejectedDriverIds || [],
    },
    timeline: [
      ...order.timeline.filter((t) => t.status !== 'ready_for_delivery'),
      {
        status: 'ready_for_delivery',
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        title: 'Looking for Courier 🛵',
        description: 'Searching for nearest available Just Spuds delivery partner.',
      },
    ],
  }

  orders[idx] = updated
  if (!saveOrders(orders)) return NOT_SAVED
  playKitchenChime()
  return { ok: true, order: updated, message: 'Order dispatched to online drivers!' }
}

/**
 * ATOMIC FIRST-CLAIM TRANSACTION:
 * Ensures that if multiple drivers press "Accept Delivery" simultaneously,
 * ONLY the first request that writes to storage claims it.
 * All subsequent requests fail with an explicit message.
 */
export function claimDeliveryOrder(
  orderId: string,
  driver: {
    id: string; name: string; phone: string; vehicle: string; plate: string; avatar: string
    /** Real profile stats. Optional so existing callers keep working. */
    rating?: number
    deliveriesCount?: number
  }
): { ok: boolean; order?: Order; message: string } {
  const orders = getStoredOrders()
  const idx = orders.findIndex((o) => o.id === orderId || o.shortId === orderId)
  if (idx === -1) {
    return { ok: false, message: 'Order not found or has been cancelled.' }
  }

  const order = orders[idx]

  // Atomic race check
  if (order.deliveryDetails?.assignedDriverId) {
    return {
      ok: false,
      message: `Delivery already assigned to courier ${order.deliveryDetails.assignedDriverName || 'another driver'}.`,
    }
  }

  if (order.status === 'delivered' || order.status === 'cancelled' || order.status === 'collected') {
    return { ok: false, message: 'This order is no longer available for delivery.' }
  }

  const nowStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  const nowIso = new Date().toISOString()

  const updatedDriverInfo: DriverInfo = {
    id: driver.id,
    name: driver.name,
    phone: driver.phone,
    vehicle: driver.vehicle,
    plate: driver.plate,
    avatar: driver.avatar,
    // Prefer the courier's real profile figures; these were hardcoded, so every
    // customer saw the same invented 4.95 / 140 regardless of who was delivering.
    rating: driver.rating ?? 0,
    deliveriesCount: driver.deliveriesCount ?? 0,
  }

  const updated: Order = {
    ...order,
    status: 'driver_assigned',
    driver: updatedDriverInfo,
    deliveryDetails: {
      // Spread FIRST. This used to set deliveryPin above the spread, so
      // `...order.deliveryDetails` overwrote the freshly generated PIN with the
      // original (often undefined) value and the handover PIN went missing.
      ...order.deliveryDetails,
      deliveryPin: order.deliveryDetails?.deliveryPin || Math.floor(1000 + Math.random() * 9000).toString(),
      assignedDriverId: driver.id,
      assignedDriverName: driver.name,
      assignedDriverPhone: driver.phone,
      assignedDriverVehicle: driver.vehicle,
      assignedDriverReg: driver.plate,
      assignedDriverAvatar: driver.avatar,
      assignedAt: nowIso,
    },
    timeline: [
      ...order.timeline.filter((t) => t.status !== 'driver_assigned'),
      {
        status: 'driver_assigned',
        timestamp: nowStr,
        title: `Courier Assigned: ${driver.name}`,
        description: `${driver.name} accepted your delivery and is heading to Market Square.`,
      },
    ],
  }

  orders[idx] = updated
  if (!saveOrders(orders)) return NOT_SAVED
  playKitchenChime()
  return { ok: true, order: updated, message: `Successfully claimed Order #${order.shortId}!` }
}

/**
 * Driver marks that they arrived at the Just Spuds store.
 */
export function driverArrivedAtStore(orderId: string, driverId: string): { ok: boolean; order?: Order; message: string } {
  const orders = getStoredOrders()
  const idx = orders.findIndex((o) => o.id === orderId || o.shortId === orderId)
  if (idx === -1) return { ok: false, message: 'Order not found.' }

  const order = orders[idx]
  const closed = closedForDrivers(order)
  if (closed) return { ok: false, message: closed }
  if (order.deliveryDetails?.assignedDriverId !== driverId) {
    return { ok: false, message: 'You are not the assigned driver for this order.' }
  }

  const nowStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  const updated: Order = {
    ...order,
    status: 'driver_arrived_at_store',
    deliveryDetails: {
      ...order.deliveryDetails,
      arrivedAtStoreAt: new Date().toISOString(),
    },
    timeline: [
      ...order.timeline.filter((t) => t.status !== 'driver_arrived_at_store'),
      {
        status: 'driver_arrived_at_store',
        timestamp: nowStr,
        title: 'Courier Arrived at Store',
        description: 'Waiting at pickup counter for freshly baked spuds.',
      },
    ],
  }

  orders[idx] = updated
  if (!saveOrders(orders)) return NOT_SAVED
  return { ok: true, order: updated, message: 'Marked arrived at store.' }
}

/**
 * Driver collects the order and sets off to the customer.
 */
export function driverCollectedOrder(orderId: string, driverId: string): { ok: boolean; order?: Order; message: string } {
  const orders = getStoredOrders()
  const idx = orders.findIndex((o) => o.id === orderId || o.shortId === orderId)
  if (idx === -1) return { ok: false, message: 'Order not found.' }

  const order = orders[idx]
  const closed = closedForDrivers(order)
  if (closed) return { ok: false, message: closed }
  if (order.deliveryDetails?.assignedDriverId !== driverId) {
    return { ok: false, message: 'You are not the assigned driver for this order.' }
  }

  const nowStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  const updated: Order = {
    ...order,
    status: 'out_for_delivery',
    etaMinutes: 12,
    deliveryDetails: {
      ...order.deliveryDetails,
      collectedAt: new Date().toISOString(),
    },
    timeline: [
      ...order.timeline.filter((t) => t.status !== 'out_for_delivery'),
      {
        status: 'out_for_delivery',
        timestamp: nowStr,
        title: 'Courier On the Way 🛵',
        description: `${order.driver?.name || 'Courier'} has your hot food and is navigating to your address.`,
      },
    ],
  }

  orders[idx] = updated
  if (!saveOrders(orders)) return NOT_SAVED
  return { ok: true, order: updated, message: 'Order collected! Navigating to customer.' }
}

function paidToDriverNote(order: Order, paidBy?: 'cash' | 'driver_device'): string {
  const how = paidBy === 'cash' ? ' (cash)' : paidBy === 'driver_device' ? ' (card)' : ''
  return `Paid to ${order.deliveryDetails?.assignedDriverName || order.driver?.name || 'the driver'} on delivery${how}`
}

/** `before` = the order as it was before it was completed: one put back and completed again is not credited twice. */
function creditDriver(before: Order) {
  const driverId = before.deliveryDetails?.assignedDriverId
  if (driverId && !before.deliveryDetails?.deliveredAt) recordDriverDeliveryCompletion(driverId, driverPayFor(before))
}

/**
 * Driver completes delivery with customer's 4-digit PIN (or staff manager override).
 */
export function completeDriverDeliveryWithPin(
  orderId: string,
  driverId: string,
  enteredPin: string,
  bypassPin = false,
  /** How the customer paid at the door. */
  paidBy?: 'cash' | 'driver_device'
): { ok: boolean; order?: Order; message: string } {
  const orders = getStoredOrders()
  const idx = orders.findIndex((o) => o.id === orderId || o.shortId === orderId)
  if (idx === -1) return { ok: false, message: 'Order not found.' }

  const order = orders[idx]
  const closed = closedForDrivers(order)
  if (closed) return { ok: false, message: closed }
  if (order.deliveryDetails?.assignedDriverId !== driverId && !bypassPin) {
    return { ok: false, message: 'You are not the assigned driver for this order.' }
  }

  // No fallback PIN. This used to default to '1234' while the customer's tracking
  // screen defaulted to '4821', so whenever a PIN had never been generated the two
  // sides disagreed and the doorstep handover simply failed. A missing PIN is a
  // real error state, not a magic number — staff can still override via bypassPin.
  const expectedPin = order.deliveryDetails?.deliveryPin
  if (!bypassPin) {
    if (!expectedPin) {
      return {
        ok: false,
        message: 'This order has no delivery PIN (it was never dispatched to drivers). Ask the store to re-dispatch it, or confirm manually from the kitchen display.',
      }
    }
    if (enteredPin.trim() !== expectedPin) {
      return { ok: false, message: `Incorrect Delivery PIN. Please ask ${order.customer.name} for the 4-digit code shown on their tracking screen.` }
    }
  }

  const nowStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  const updated: Order = {
    ...order,
    status: 'delivered',
    etaMinutes: 0,
    payment: paymentOnCompletion(order.payment, paidBy, paidToDriverNote(order, paidBy)),
    deliveryDetails: {
      ...order.deliveryDetails,
      deliveredAt: new Date().toISOString(),
    },
    timeline: [
      ...order.timeline.filter((t) => t.status !== 'delivered'),
      {
        status: 'delivered',
        timestamp: nowStr,
        title: 'Delivered & Verified (PIN) 🎉',
        description: `Delivered safely to ${order.customer.name} at ${order.customer.streetAddress || 'Aylesbury'}.`,
      },
    ],
  }

  orders[idx] = updated
  if (!saveOrders(orders)) return NOT_SAVED

  // Credit the courier's real profile. recordDriverDeliveryCompletion existed but
  // was never called, so deliveriesCompletedCount and todayEarningsPence never
  // moved — the driver dashboard faked a total from completedDeliveries.length and
  // the admin fleet view disagreed with it. Done here in the store so it is
  // recorded however the delivery was completed.
  creditDriver(order)

  playKitchenChime()
  return { ok: true, order: updated, message: 'Delivery completed successfully!' }
}

/**
 * Assigned driver cancels/drops delivery.
 * Re-queues the order back to 'ready_for_delivery' and excludes the dropping driver.
 */
export function cancelDriverDelivery(
  orderId: string,
  driverId: string,
  reason: string,
  note?: string
): { ok: boolean; order?: Order; message: string } {
  const orders = getStoredOrders()
  const idx = orders.findIndex((o) => o.id === orderId || o.shortId === orderId)
  if (idx === -1) return { ok: false, message: 'Order not found.' }

  const order = orders[idx]
  const closed = closedForDrivers(order)
  if (closed) return { ok: false, message: closed }
  if (order.deliveryDetails?.assignedDriverId !== driverId) {
    return { ok: false, message: 'You are not the assigned driver for this order.' }
  }
  const rejected = new Set(order.deliveryDetails?.rejectedDriverIds || [])
  rejected.add(driverId)

  const nowStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

  const updated: Order = {
    ...order,
    status: 'ready_for_delivery',
    driver: undefined,
    deliveryDetails: {
      ...order.deliveryDetails,
      ...NO_DRIVER,
      driverCancelReason: reason,
      driverCancelNote: note,
      rejectedDriverIds: Array.from(rejected),
    },
    timeline: [
      ...order.timeline,
      {
        status: 'ready_for_delivery',
        timestamp: nowStr,
        title: 'Re-dispatching to Nearby Drivers',
        description: `Previous courier dropped task (${reason}). Finding next available driver.`,
      },
    ],
  }

  orders[idx] = updated
  if (!saveOrders(orders)) return NOT_SAVED
  playKitchenChime()
  return { ok: true, order: updated, message: 'Delivery cancelled and re-queued for other drivers.' }
}

/**
 * Driver marks delivery as failed (customer unreachable, wrong address, etc.).
 */
export function failDriverDelivery(
  orderId: string,
  driverId: string,
  reason: string,
  note?: string
): { ok: boolean; order?: Order; message: string } {
  const orders = getStoredOrders()
  const idx = orders.findIndex((o) => o.id === orderId || o.shortId === orderId)
  if (idx === -1) return { ok: false, message: 'Order not found.' }

  const order = orders[idx]
  const closed = closedForDrivers(order)
  if (closed) return { ok: false, message: closed }
  if (order.deliveryDetails?.assignedDriverId !== driverId) {
    return { ok: false, message: 'You are not the assigned driver for this order.' }
  }
  const nowStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

  const updated: Order = {
    ...order,
    status: 'failed_delivery',
    deliveryDetails: {
      ...order.deliveryDetails,
      failedReason: reason,
      failedNote: note,
    },
    timeline: [
      ...order.timeline,
      {
        status: 'failed_delivery',
        timestamp: nowStr,
        title: 'Delivery Attempt Failed ⚠️',
        description: `Courier reported: ${reason}. ${note ? `Note: ${note}` : ''}`,
      },
    ],
  }

  orders[idx] = updated
  if (!saveOrders(orders)) return NOT_SAVED
  playKitchenChime(true)
  return { ok: true, order: updated, message: 'Failed delivery reported to staff & admin.' }
}

export interface ManualOrderUpdates {
  status?: OrderStatus
  paymentStatus?: OrderPayment['status']
  paymentMethod?: PaymentMethod
  adjustedTotal?: number
  deliveryPin?: string
  unassignDriver?: boolean
  adminNote?: string
}

/**
 * A pickup is paid on the till. Marking one paid by hand skips the drawer, so
 * the screen should warn first. Null = nothing to warn about.
 */
export function getMarkPaidWarning(order: Pick<Order, 'payment'>): string | null {
  return order.payment.status === 'pending_store'
    ? 'This will not be counted on any till. If the customer is paying now, take the payment on the till (Orders > Open) instead.'
    : null
}

/** Lowers what an unpaid order costs: first as a discount on the food (the till keeps that), then off the charges. */
function lowerPrice(payment: OrderPayment, newTotal: number): OrderPayment {
  let off = payment.total - newTotal
  const take = (max: number) => {
    const n = Math.min(off, Math.max(0, max))
    off -= n
    return n
  }
  return {
    ...payment,
    total: newTotal,
    discount: payment.discount + take(payment.subtotal - payment.discount),
    serviceFee: payment.serviceFee - take(payment.serviceFee),
    deliveryFee: payment.deliveryFee - take(payment.deliveryFee),
    tip: payment.tip - take(payment.tip),
  }
}

/** Which items are short when a cancelled order is made after all, or ''. */
function stockShortText(lines: CartLine[]): string {
  const products = new Map(getProducts().map((p) => [p.id, p]))
  const short = lines.filter((l) => {
    const left = products.get(l.productId)?.stockQuantity
    return typeof left === 'number' && left < l.qty
  })
  return short.length ? ` Check the stock of: ${short.map((l) => l.name).join(', ')}.` : ''
}

export interface ManualFixResult {
  ok: boolean
  order?: Order
  message: string
}

/**
 * Super Admin & Store Manager manual order problem resolution: status, payment,
 * driver deadlock or price. Refuses, with the reason in `message`, what would
 * leave the money wrong.
 */
export function applyManualFix(orderId: string, updates: ManualOrderUpdates, reason: string, actor: string): ManualFixResult {
  const orders = getStoredOrders()
  const idx = orders.findIndex((o) => o.id === orderId || o.shortId === orderId)
  if (idx === -1) return { ok: false, message: 'Order not found.' }

  const order = orders[idx]
  const now = new Date()
  const nowStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  const previousStatus = order.status
  const why = reason.trim() || 'Manual problem resolution'
  const changesList: string[] = []

  const withNotes = (o: Order): Order => ({
    ...o,
    manualOverrides: [
      {
        id: `ovr-${now.getTime()}`,
        overriddenAt: now.toISOString(),
        overriddenBy: actor,
        reason: why,
        changesSummary: changesList.join('; ') || 'Administrative review',
        previousStatus,
      },
      ...(order.manualOverrides || []),
    ],
    adminNotes: updates.adminNote?.trim()
      ? [...(order.adminNotes || []), { id: `note-${now.getTime()}`, timestamp: now.toISOString(), author: actor, note: updates.adminNote.trim() }]
      : order.adminNotes,
  })
  const audit = () => logAuditEvent(actor, 'order.manual_override', `#${order.shortId}`, `${changesList.join('; ')} | Reason: ${reason}`)

  // Cancelling gives money and stock back, so it is a real cancel. A payment status
  // or price sent in the same save is ignored: it would undo the refund.
  if (updates.status === 'cancelled' && previousStatus !== 'cancelled') {
    changesList.push(`Status: ${previousStatus} ➔ cancelled`)
    const res = cancelWith(order.id, why, { actor, force: true }, withNotes)
    if (res.ok) audit()
    return { ok: res.ok, order: res.order, message: res.message }
  }

  let nextStatus = order.status
  if (updates.status && updates.status !== order.status) {
    nextStatus = updates.status
    changesList.push(`Status: ${previousStatus} ➔ ${nextStatus}`)
  }

  let nextPayment = { ...order.payment }
  const takenBack = { refundedPence: undefined, refunds: undefined, takenBy: undefined, paidAt: undefined, splitDetails: undefined, cardLast4: undefined }

  const reviving = previousStatus === 'cancelled' && nextStatus !== 'cancelled'
  if (reviving && order.payment.status === 'refunded') {
    // The money went back when it was cancelled, so it has to be paid again.
    const delivery = order.fulfilment === 'delivery'
    nextPayment = { ...nextPayment, ...takenBack, status: delivery ? 'pending_delivery' : 'pending_store' }
    if (nextPayment.method === 'split') nextPayment.method = delivery ? 'driver_device' : 'in_store'
    changesList.push('Payment: to be paid again')
  }

  if (updates.paymentStatus && updates.paymentStatus !== order.payment.status) {
    if (updates.paymentStatus === 'refunded') {
      if (order.payment.status !== 'paid') return { ok: false, message: 'Nothing was paid on this order, so there is nothing to refund.' }
      // Only the label is changed here: no till records it, and the report says so.
      const back = getCancelRefund(order)
      nextPayment = { ...nextPayment, status: 'refunded', refundedPence: order.payment.total }
      if (back.amount > 0) {
        nextPayment.refunds = [...(order.payment.refunds || []), { at: now.toISOString(), amount: back.amount, cash: back.cash, card: back.card, reason: why, staff: actor }]
      }
    } else {
      if (order.payment.status === 'refunded') nextPayment = { ...nextPayment, ...takenBack }
      nextPayment.status = updates.paymentStatus
      nextPayment.paidAt = updates.paymentStatus === 'paid' ? now.toISOString() : undefined
    }
    changesList.push(`Payment Status: ${order.payment.status} ➔ ${updates.paymentStatus}`)
  }

  if (updates.paymentMethod && updates.paymentMethod !== order.payment.method) {
    nextPayment.method = updates.paymentMethod
    changesList.push(`Payment Method: ${order.payment.method} ➔ ${updates.paymentMethod}`)
  }

  if (typeof updates.adjustedTotal === 'number' && updates.adjustedTotal !== order.payment.total) {
    const originalTotal = order.payment.total
    const adjustedTotal = Math.round(updates.adjustedTotal)
    if (!Number.isFinite(adjustedTotal) || adjustedTotal < 0) return { ok: false, message: 'Enter a valid total.' }
    if (!order.payment.status.startsWith('pending')) {
      return {
        ok: false,
        message: 'This order is already paid, so changing the total would not move any money. To give money back, use Refund on the till (Orders > Complete). To charge more, ring up the extra as a new sale.',
      }
    }
    if (adjustedTotal < originalTotal) {
      nextPayment = lowerPrice(nextPayment, adjustedTotal)
    } else if (order.payment.status === 'pending_store') {
      // The till works the total out from the items again, so a higher one would be lost there.
      return { ok: false, message: 'To charge more, open this order on the till (Orders > Open) and add an item.' }
    } else {
      nextPayment = { ...nextPayment, total: adjustedTotal, serviceFee: nextPayment.serviceFee + adjustedTotal - originalTotal }
    }
    // Not a refund: without this it could be read as one (see refundedPence).
    nextPayment.refundedPence = 0
    nextPayment.manualAdjustment = {
      originalTotal,
      adjustedTotal,
      reason: reason || 'Manual price adjustment',
      adjustedBy: actor,
      adjustedAt: now.toISOString(),
    }
    changesList.push(`Total: ${gbp(originalTotal)} ➔ ${gbp(adjustedTotal)}`)
  }

  let nextDeliveryDetails = { ...order.deliveryDetails }
  let nextDriver = order.driver

  if (updates.deliveryPin && updates.deliveryPin !== order.deliveryDetails?.deliveryPin) {
    nextDeliveryDetails.deliveryPin = updates.deliveryPin
    changesList.push(`PIN updated to ${updates.deliveryPin}`)
  }

  if (updates.unassignDriver) {
    nextDeliveryDetails = { ...nextDeliveryDetails, ...NO_DRIVER }
    nextDriver = undefined
    if (['driver_assigned', 'driver_arrived_at_store', 'order_collected', 'out_for_delivery'].includes(nextStatus)) {
      nextStatus = 'ready_for_delivery'
    }
    changesList.push('Driver unassigned & return to dispatch queue')
  }

  // Update timeline if status changed
  let nextTimeline = [...order.timeline]
  if (nextStatus !== previousStatus) {
    nextTimeline = [
      ...order.timeline.filter((t) => t.status !== nextStatus),
      {
        status: nextStatus,
        timestamp: nowStr,
        title: `Manual Status Override (${nextStatus.replace(/_/g, ' ')})`,
        description: `Overridden by ${actor}. Reason: ${reason || 'Operational adjustment'}`,
      },
    ]
  }

  const updated = withNotes({
    ...order,
    status: nextStatus,
    payment: nextPayment,
    deliveryDetails: nextDeliveryDetails,
    driver: nextDriver,
    timeline: nextTimeline,
    ...(reviving ? { cancellation: undefined } : {}),
  })

  // Cancelling always put the items back before `stockRestored` was recorded.
  const retakeStock = reviving && !order.isTest && Boolean(order.cancellation) && order.cancellation?.stockRestored !== false
  const stockNote = retakeStock ? stockShortText(order.lines) : ''

  orders[idx] = updated
  if (!saveOrders(orders)) return NOT_SAVED
  if (retakeStock) deductStockForOrderLines(order.lines, order.shortId, actor)
  playKitchenChime()
  audit()
  return { ok: true, order: updated, message: `Order #${order.shortId} updated.${stockNote}` }
}

/**
 * applyManualFix for callers that expect the order back: throws with the reason
 * when the change is refused, undefined when the order is missing or could not
 * be saved.
 */
export function manualOverrideOrder(orderId: string, updates: ManualOrderUpdates, reason: string, actor: string): Order | undefined {
  const res = applyManualFix(orderId, updates, reason, actor)
  if (!res.ok && res.message !== NOT_SAVED_MESSAGE && getOrderById(orderId)) throw new Error(res.message)
  return res.ok ? res.order : undefined
}

/**
 * Emergency Doorstep PIN Bypass.
 * Allows completing delivery if customer lost their phone or cannot find PIN.
 */
export function bypassDeliveryPin(
  orderId: string,
  reason: string,
  actor: string,
  /** How the customer paid at the door. */
  paidBy?: 'cash' | 'driver_device'
): { ok: boolean; order?: Order; message: string } {
  const orders = getStoredOrders()
  const idx = orders.findIndex((o) => o.id === orderId || o.shortId === orderId)
  if (idx === -1) return { ok: false, message: 'Order not found.' }

  const order = orders[idx]
  const closed = closedForDrivers(order)
  if (closed) return { ok: false, message: closed }
  const now = new Date()
  const nowStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

  const updated: Order = {
    ...order,
    status: 'delivered',
    etaMinutes: 0,
    payment: paymentOnCompletion(order.payment, paidBy, `${paidToDriverNote(order, paidBy)}. PIN bypassed by ${actor}: ${reason || 'Customer verified in person'}`),
    deliveryDetails: {
      ...order.deliveryDetails,
      deliveredAt: now.toISOString(),
    },
    timeline: [
      ...order.timeline,
      {
        status: 'delivered',
        timestamp: nowStr,
        title: 'Delivered (Manual PIN Bypass) 🎉',
        description: `Authorized by ${actor}. Reason: ${reason || 'Verified in person without PIN code.'}`,
      },
    ],
    manualOverrides: [
      {
        id: `ovr-pin-${Date.now()}`,
        overriddenAt: now.toISOString(),
        overriddenBy: actor,
        reason: reason || 'PIN lost / bypassed on doorstep',
        changesSummary: 'Marked delivered with PIN bypass',
        previousStatus: order.status,
      },
      ...(order.manualOverrides || []),
    ],
  }

  orders[idx] = updated
  if (!saveOrders(orders)) return NOT_SAVED
  playKitchenChime()

  creditDriver(order)

  logAuditEvent(actor, 'order.pin_bypass', `#${order.shortId}`, reason || 'Verified delivery without PIN')

  return { ok: true, order: updated, message: `Order #${order.shortId} marked Delivered with PIN Bypass.` }
}

/**
 * Unassigns a courier if vehicle breaks down or driver goes offline,
 * instantly returning the hot food to the open courier dispatch pool.
 */
export function unassignDriverFromOrder(
  orderId: string,
  reason: string,
  actor: string
): { ok: boolean; order?: Order; message: string } {
  const orders = getStoredOrders()
  const idx = orders.findIndex((o) => o.id === orderId || o.shortId === orderId)
  if (idx === -1) return { ok: false, message: 'Order not found.' }

  const order = orders[idx]
  const closed = closedForDrivers(order)
  if (closed) return { ok: false, message: closed }
  const prevDriver = order.deliveryDetails?.assignedDriverName || order.driver?.name || 'Driver'

  const updated: Order = {
    ...order,
    status: 'ready_for_delivery',
    driver: undefined,
    deliveryDetails: {
      ...order.deliveryDetails,
      ...NO_DRIVER,
    },
    timeline: [
      ...order.timeline,
      {
        status: 'ready_for_delivery',
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        title: 'Returned to Dispatch Queue 🛵',
        description: `${prevDriver} unassigned by ${actor}. Re-queued for available couriers. Reason: ${reason || 'Operational re-assignment'}`,
      },
    ],
  }

  orders[idx] = updated
  if (!saveOrders(orders)) return NOT_SAVED
  playKitchenChime()

  logAuditEvent(actor, 'order.driver_unassigned', `#${order.shortId}`, `Unassigned ${prevDriver}. Reason: ${reason}`)

  return { ok: true, order: updated, message: `Driver removed from #${order.shortId}. Returned to available queue.` }
}

export interface ManualCounterOrderParams {
  customerName: string
  customerPhone: string
  customerEmail?: string
  fulfilment: 'delivery' | 'pickup'
  streetAddress?: string
  postcode?: string
  lines: CartLine[]
  paymentMethod: PaymentMethod
  paymentStatus: 'paid' | 'pending_store' | 'pending_delivery'
  notes?: string
  discount?: number
  splitDetails?: SplitTenderPortion[]
  buzzerNumber?: string
  tableNumber?: string
  source?: OrderSource
  /** Gratuity added at the card terminal, in pence. */
  tip?: number
  // A phone order for later: spread collectionSlot(date) in here.
  isScheduled?: boolean
  scheduleDate?: string
  scheduleTime?: string
  scheduledFor?: string
}

/** The fields that make a phone order a pre-order for `at`, in the same form as the website's slots. */
export function collectionSlot(at: Date, now: Date = new Date()): { isScheduled: true; scheduleDate: string; scheduleTime: string; scheduledFor: string } {
  const scheduleDate = startOfDay(at) === startOfDay(now) ? 'Today' : dayLabel(at)
  const h = at.getHours()
  const scheduleTime = `${h % 12 || 12}:${String(at.getMinutes()).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
  return { isScheduled: true, scheduleDate, scheduleTime, scheduledFor: `${scheduleDate} @ ${scheduleTime}` }
}

/**
 * Creates a phone-in or counter walk-in order directly inside Admin / KDS / POS Till.
 * Throws OrderNotSavedError when this device cannot store it: keep the ticket on
 * screen and record no takings.
 */
export function createManualCounterOrder(
  params: ManualCounterOrderParams,
  actor: string
): Order {
  const source: OrderSource = params.source || 'TILL'
  const prefix = source === 'PHONE' ? 'JS-P' : source === 'STAFF' ? 'JS-S' : 'JS-T'
  const shortNum = nextShortNum(getStoredOrders())
  const shortId = `${prefix}-${shortNum}`
  const id = `ord-${Date.now()}-${shortNum}`
  const now = new Date()
  const nowStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

  const subtotal = params.lines.reduce((acc, l) => acc + lineUnitPrice(l) * l.qty, 0)
  // Same delivery and service charge as the website — one rule for every channel.
  const { deliveryFee, serviceFee } = deliveryCharges(subtotal, params.fulfilment)
  const discount = params.discount || 0
  const tip = params.tip || 0
  const total = Math.max(0, subtotal + deliveryFee + serviceFee - discount) + tip

  const deliveryPin = params.fulfilment === 'delivery' ? `${Math.floor(1000 + Math.random() * 9000)}` : undefined

  const specialTags = [
    params.buzzerNumber ? `[🔔 BUZZER #${params.buzzerNumber}]` : null,
    params.tableNumber ? `[🪑 TABLE #${params.tableNumber}]` : null,
    params.notes ? params.notes : null,
  ].filter(Boolean).join(' ')

  const newOrder: Order = {
    id,
    shortId,
    source,
    createdAt: now.toISOString(),
    status: 'accepted',
    fulfilment: params.fulfilment,
    customer: {
      name: params.customerName || 'Counter Customer',
      phone: params.customerPhone?.trim() || '',
      email: params.customerEmail || 'counter@justspuds.uk',
      streetAddress: params.streetAddress,
      postcode: params.postcode,
      instructions: params.notes,
      buzzerNumber: params.buzzerNumber,
      tableNumber: params.tableNumber,
    },
    lines: params.lines,
    payment: {
      method: params.paymentMethod,
      status: params.paymentStatus,
      subtotal,
      deliveryFee,
      serviceFee,
      tip,
      discount,
      total,
      paidAt: params.paymentStatus === 'paid' ? now.toISOString() : undefined,
      paidNote: `Entered via ${source} by ${actor}`,
      ...(params.paymentStatus === 'paid' ? { takenBy: actor } : {}),
      splitDetails: params.splitDetails,
    },
    estimatedDeliveryTime: params.isScheduled ? params.scheduledFor || 'Scheduled for Later' : params.fulfilment === 'delivery' ? '~25-35 mins' : '~10-15 mins',
    etaMinutes: params.isScheduled ? 60 : params.fulfilment === 'delivery' ? 25 : 12,
    ...(params.isScheduled
      ? { isScheduled: true, scheduledFor: params.scheduledFor, scheduleDate: params.scheduleDate, scheduleTime: params.scheduleTime }
      : {}),
    kitchenNotes: specialTags ? `[${source}] ${specialTags}` : `[${source} ORDER]`,
    deliveryDetails: deliveryPin ? { deliveryPin } : undefined,
    timeline: [
      {
        status: 'placed',
        timestamp: nowStr,
        title: 'Manual Order Created 📝',
        description: `Directly entered by ${actor} (${source}).`,
      },
      {
        status: 'accepted',
        timestamp: nowStr,
        title: 'Accepted & Sent to Kitchen 👨‍🍳',
        description:
          params.paymentStatus === 'paid'
            ? 'Ticket printed and queued in KDS.'
            : 'Open check — queued in KDS, payment to be taken at the counter.',
      },
    ],
    adminNotes: [
      {
        id: `note-${Date.now()}`,
        timestamp: now.toISOString(),
        author: actor,
        note: `Created via ${source} entry by ${actor}.`,
      },
    ],
  }

  const current = getStoredOrders()
  const updated = [newOrder, ...current]
  if (!saveOrders(updated)) throw new OrderNotSavedError()

  // Deduct inventory atomically across all retail channels
  deductStockForOrderLines(params.lines, shortId, actor || 'Staff Cashier')

  playKitchenChime()

  logAuditEvent(
    actor,
    'order.manual_created',
    `#${shortId}`,
    `${source} | ${params.fulfilment.toUpperCase()} | £${(total / 100).toFixed(2)} | Items: ${params.lines.length}`
  )

  return newOrder
}

// -------------------------------------------------------------
// OPEN CHECKS (sent to kitchen, paid later at the counter)
// -------------------------------------------------------------

/**
 * Orders waiting for payment at the counter: till / phone checks fired to the
 * kitchen, and website pickups (the website takes no payment — they pay on
 * collection). Settling them on the till puts the money on the shift.
 */
export function getOpenTillChecks(): Order[] {
  return getStoredOrders().filter(
    (o) =>
      !o.isTest &&
      o.payment.status === 'pending_store' &&
      !['cancelled', 'collected', 'delivered', 'completed'].includes(o.status),
  )
}

const dayLabel = (d: Date) => d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })

/** A pre-order for a later day — it is not expected at the counter today. */
export function isForLaterDay(order: Pick<Order, 'isScheduled' | 'scheduleDate'>, now: Date = new Date()): boolean {
  if (!order.isScheduled || !order.scheduleDate) return false
  for (let i = 1; i <= 7; i++) {
    const d = new Date(now)
    d.setDate(d.getDate() + i)
    if (dayLabel(d) === order.scheduleDate) return true
  }
  return false
}

/** Open checks that should be settled before today's till is closed. */
export function getOpenChecksDueToday(now: Date = new Date()): Order[] {
  return getOpenTillChecks().filter((o) => !isForLaterDay(o, now))
}

/** Does somebody have to make this item? A can of drink or a bag of crisps is handed over at the counter. */
export const needsKitchen = (line: Pick<CartLine, 'category' | 'station'>): boolean => stationForLine(line) !== 'drinks' && line.category !== 'CRISPS_SNACKS'

/** An order already on the counter goes back to the kitchen when something to make is added to it. */
function reopenForExtras(order: Order, added: CartLine[], actor: string, now: Date): { status: OrderStatus; entry: Order['timeline']; toKitchen: boolean } {
  const toKitchen = added.some(needsKitchen)
  const status: OrderStatus = toKitchen && order.status === 'ready_for_pickup' ? 'accepted' : order.status
  const entry = added.length
    ? [
        {
          status,
          timestamp: now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          title: EXTRA_ITEMS_TITLE,
          description: `${added.map((l) => `${l.qty}x ${l.name}`).join(', ')} added by ${actor}.`,
        },
      ]
    : []
  return { status, entry, toKitchen }
}

/**
 * Sends extra items on an order that is already in the kitchen and not paid yet.
 * Items it already has (same lineId) are ignored, so a second tap is harmless.
 * `added` are the new ones, for an "extra items" kitchen ticket. Keep the
 * returned order as the one being settled, so the items are not added twice.
 */
export function addLinesToOpenOrder(
  orderId: string,
  lines: CartLine[],
  actor: string,
): { ok: boolean; order?: Order; message: string; added: CartLine[]; toKitchen: boolean } {
  const current = getStoredOrders()
  const order = current.find((o) => o.id === orderId || o.shortId === orderId)
  const refuse = (message: string) => ({ ok: false, message, added: [], toKitchen: false })
  if (!order) return refuse('Order not found.')
  if (order.status === 'cancelled') return refuse('This order was cancelled. Ring the items up as a new sale.')
  if (!order.payment.status.startsWith('pending') || FINAL_STATUSES.includes(order.status)) {
    return refuse('This order is already paid or finished. Ring the items up as a new sale.')
  }
  if (order.status === 'out_for_delivery' || order.status === 'order_collected') return refuse('This order is already with the driver. Ring the items up as a new sale.')
  const added = lines.filter((l) => !order.lines.some((existing) => existing.lineId === l.lineId))
  if (added.length === 0) return refuse('There is nothing new to send.')

  const p = order.payment
  const all = [...order.lines, ...added]
  const subtotal = all.reduce((acc, l) => acc + lineUnitPrice(l) * l.qty, 0)
  const total = Math.max(0, subtotal + p.deliveryFee + p.serviceFee - p.discount) + (p.tip || 0)
  const { status, entry, toKitchen } = reopenForExtras(order, added, actor, new Date())
  const updated: Order = { ...order, status, lines: all, payment: { ...p, subtotal, total }, timeline: [...order.timeline, ...entry] }
  if (!saveOrders(current.map((o) => (o.id === order.id ? updated : o)))) return refuse(NOT_SAVED_MESSAGE)
  deductStockForOrderLines(added, order.shortId, actor)
  if (toKitchen) playKitchenChime()
  logAuditEvent(actor, 'order.items_added', `#${order.shortId}`, added.map((l) => `${l.qty}x ${l.name}`).join(', '))
  return { ok: true, order: updated, message: `${toKitchen ? 'Extra items sent to the kitchen' : 'Extra items added'} for #${order.shortId}.`, added, toKitchen }
}

export interface SettleOpenOrderParams {
  /** Final lines — may include items added while settling; removed lines must go through voidOpenOrderLine. */
  lines: CartLine[]
  discount: number
  tip?: number
  paymentMethod: PaymentMethod
  splitDetails?: SplitTenderPortion[]
  cardLast4?: string
  actor: string
}

/**
 * Takes payment for an open check. Lines added since the check was sent are
 * deducted from stock here; the original lines were deducted when it was fired.
 * Returns undefined when it is already paid or finished; throws OrderNotSavedError
 * when the payment could not be stored (take it again, nothing was recorded).
 */
export function settleOpenOrder(orderId: string, params: SettleOpenOrderParams): Order | undefined {
  const current = getStoredOrders()
  const order = current.find((o) => o.id === orderId || o.shortId === orderId)
  if (!order || !order.payment.status.startsWith('pending') || FINAL_STATUSES.includes(order.status)) return undefined

  const now = new Date()
  const nowStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  const subtotal = params.lines.reduce((acc, l) => acc + lineUnitPrice(l) * l.qty, 0)
  const tip = params.tip || 0
  const total = Math.max(0, subtotal + order.payment.deliveryFee + order.payment.serviceFee - params.discount) + tip

  const addedLines = params.lines.filter((l) => !order.lines.some((existing) => existing.lineId === l.lineId))
  const extras = reopenForExtras(order, addedLines, params.actor, now)

  const settled: Order = {
    ...order,
    status: extras.status,
    lines: params.lines,
    payment: {
      ...order.payment,
      method: params.paymentMethod,
      status: 'paid',
      subtotal,
      discount: params.discount,
      tip,
      total,
      paidAt: now.toISOString(),
      paidNote: `Open check settled at counter by ${params.actor}`,
      takenBy: params.actor,
      splitDetails: params.splitDetails,
      cardLast4: params.cardLast4,
      // Only where an earlier price change could be read as a refund: a till still on the
      // old version records refunds in manualAdjustment, and a 0 here would hide them.
      ...(order.payment.manualAdjustment ? { refundedPence: 0 } : {}),
    },
    timeline: [
      ...order.timeline,
      {
        status: order.status,
        timestamp: nowStr,
        title: 'Paid at Counter 💷',
        description: `${params.paymentMethod.toUpperCase()} • £${(total / 100).toFixed(2)} taken by ${params.actor}${addedLines.length ? ` • ${addedLines.length} item(s) added at settle` : ''}`,
      },
      ...extras.entry,
    ],
  }

  if (!saveOrders(current.map((o) => (o.id === order.id ? settled : o)))) throw new OrderNotSavedError()
  if (addedLines.length > 0) deductStockForOrderLines(addedLines, order.shortId, params.actor)
  if (extras.toKitchen) playKitchenChime()
  logAuditEvent(params.actor, 'order.open_check_settled', `#${order.shortId}`, `${params.paymentMethod} | £${(total / 100).toFixed(2)}`)
  return settled
}

/**
 * Voids one line on an open check (item already fired to the kitchen).
 * Needs a reason and a manager, like Toast's sent-item void. Restores stock
 * unless the item was already made.
 *
 * `pendingLines` are items the cashier has rung onto the check at the till but
 * not yet committed (they are normally written at settle). If the void would
 * otherwise empty the check, they are committed first so the customer can swap
 * the one thing they ordered without the KDS ever showing an empty ticket.
 */
export function voidOpenOrderLine(
  orderId: string,
  lineId: string,
  reason: string,
  managerName: string,
  pendingLines: CartLine[] = [],
  /** True = the food was already made, so it does not go back into stock. Default: decided from the order. */
  foodMade?: boolean,
): { ok: boolean; order?: Order; message: string } {
  const current = getStoredOrders()
  const order = current.find((o) => o.id === orderId || o.shortId === orderId)
  if (!order) return { ok: false, message: 'Order not found.' }
  if (order.payment.status === 'paid') return { ok: false, message: 'Check is already paid - use a refund instead.' }
  if (order.payment.status === 'refunded') return { ok: false, message: 'This order was refunded.' }
  const line = order.lines.find((l) => l.lineId === lineId)
  if (!line) return { ok: false, message: 'Line not found on this check.' }

  const newLines = pendingLines.filter((l) => !order.lines.some((existing) => existing.lineId === l.lineId))
  let remaining = order.lines.filter((l) => l.lineId !== lineId)
  let committed: CartLine[] = []
  if (remaining.length === 0) {
    if (newLines.length === 0) return { ok: false, message: 'Last item on the check - void the whole check instead.' }
    remaining = newLines
    committed = newLines
  }

  const now = new Date()
  const subtotal = remaining.reduce((acc, l) => acc + lineUnitPrice(l) * l.qty, 0)
  const total = Math.max(0, subtotal + order.payment.deliveryFee + order.payment.serviceFee - order.payment.discount) + (order.payment.tip || 0)
  const replacedWith = committed.map((l) => `${l.qty}x ${l.name}`).join(', ')
  const updated: Order = {
    ...order,
    lines: remaining,
    payment: { ...order.payment, subtotal, total },
    timeline: [
      ...order.timeline,
      {
        status: order.status,
        timestamp: now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        title: `Item Voided 🚫 (${line.qty}x ${line.name})`,
        description: `Reason: ${reason}. Authorised by ${managerName}.${replacedWith ? ` Replaced with ${replacedWith}.` : ''}`,
      },
    ],
    adminNotes: [
      ...(order.adminNotes || []),
      { id: `note-${Date.now()}`, timestamp: now.toISOString(), author: managerName, note: `Voided ${line.qty}x ${line.name} - ${reason}` },
    ],
  }
  if (!saveOrders(current.map((o) => (o.id === order.id ? updated : o)))) return NOT_SAVED
  const made = foodMade ?? (!notCookedYet(order.status) || Boolean(order.checkedLineIds?.includes(lineId)))
  returnStockOrWaste(order, [line], !made, managerName, `Line void: ${reason}`)
  if (committed.length > 0) deductStockForOrderLines(committed, order.shortId, managerName)
  logAuditEvent(managerName, 'order.line_voided', `#${order.shortId}`, `${line.qty}x ${line.name} | ${reason}`)
  return { ok: true, order: updated, message: `${line.name} voided.` }
}

export type ReceiptChannel = 'print' | 'email' | 'none'

/**
 * Records how the customer asked for their receipt. Email is logged and handed
 * to the till's mail client - there is no outbound mail provider wired up.
 */
export function recordReceiptDelivery(orderId: string, channel: ReceiptChannel, destination: string | undefined, actor: string): void {
  const current = getStoredOrders()
  const order = current.find((o) => o.id === orderId)
  if (!order) return
  const updated: Order = {
    ...order,
    customer: channel === 'email' && destination ? { ...order.customer, email: destination } : order.customer,
    adminNotes: [
      ...(order.adminNotes || []),
      {
        id: `note-${Date.now()}`,
        timestamp: new Date().toISOString(),
        author: actor,
        note: channel === 'none' ? 'Customer declined a receipt.' : channel === 'print' ? 'Receipt printed.' : `Receipt emailed to ${destination}.`,
      },
    ],
  }
  saveOrders(current.map((o) => (o.id === order.id ? updated : o)))
  logAuditEvent(actor, `receipt.${channel}`, `#${order.shortId}`, destination || '')
}

/**
 * Formal manager-authorized refund for completed or open orders. Also for an
 * order that was paid on one device and cancelled on another.
 */
export function refundOrder(
  orderId: string,
  refundAmountPence: number,
  reason: string,
  managerName: string,
  /** How the money goes back. Defaults to how it was paid (a split payment is asked for at the till). */
  refundMethod?: 'cash' | 'card',
  /** `cancelOrder`: with a full refund of an unfinished order, also take it off the kitchen screen. */
  options: { cancelOrder?: boolean; foodMade?: boolean } = {},
): { ok: boolean; order?: Order; message: string; recordedOnTill?: boolean } {
  const current = getStoredOrders()
  const order = current.find((o) => o.id === orderId || o.shortId === orderId)
  if (!order) return { ok: false, message: 'Order not found.' }
  if (order.payment.status === 'refunded') {
    return { ok: false, message: 'This order has already been refunded.' }
  }
  if (order.payment.status !== 'paid') {
    return { ok: false, message: 'Nothing was paid on this order, so there is nothing to refund.' }
  }
  // A partial refund earlier lowers what is left to give back; never more than that.
  const alreadyRefunded = refundedPence(order)
  const refundable = order.payment.total - alreadyRefunded
  const amount = Math.round(refundAmountPence)
  if (!Number.isFinite(amount) || amount <= 0) return { ok: false, message: 'Enter a refund amount above £0.' }
  if (amount > refundable) return { ok: false, message: `Only ${gbp(refundable)} is left to refund on this order.` }

  const now = new Date()
  const isFullRefund = amount >= refundable
  const cash = refundMethod ? (refundMethod === 'cash' ? amount : 0) : Math.min(amount, getCancelRefund(order).cash)
  const card = amount - cash
  const shift = getCurrentShift()
  const onTill = shift?.status === 'open'
  const cancelling = Boolean(options.cancelOrder) && isFullRefund && !FINAL_STATUSES.includes(order.status)
  const restock = options.foodMade === undefined ? notCookedYet(order.status) : !options.foodMade
  const timestamp = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

  const updatedOrder: Order = {
    ...order,
    payment: {
      ...order.payment,
      status: isFullRefund ? 'refunded' : order.payment.status,
      refundedPence: alreadyRefunded + amount,
      refunds: [
        ...(order.payment.refunds || []),
        { at: now.toISOString(), amount, cash, card, reason, staff: managerName, ...(onTill && shift ? { tillShiftId: shift.id, tillName: shift.tillName } : {}) },
      ],
      // Still written for screens and devices that only know this field.
      manualAdjustment: {
        originalTotal: order.payment.total,
        adjustedTotal: refundable - amount,
        reason,
        adjustedBy: managerName,
        adjustedAt: now.toISOString(),
      },
    },
    timeline: [
      ...order.timeline,
      {
        status: order.status,
        timestamp,
        title: `Refund Processed (${gbp(amount)}) 💸`,
        description: `Authorized by Manager ${managerName}. Reason: ${reason}`,
      },
      ...(cancelling ? [{ status: 'cancelled' as const, timestamp, title: 'Order Cancelled & Refunded', description: `Reason: ${reason}. ${gbp(amount)} was refunded.` }] : []),
    ],
    adminNotes: [
      ...(order.adminNotes || []),
      {
        id: `note-${Date.now()}`,
        timestamp: now.toISOString(),
        author: managerName,
        note: `Manager Refund of ${gbp(amount)}. Reason: ${reason}`,
      },
    ],
    ...(cancelling
      ? {
          status: 'cancelled' as const,
          etaMinutes: 0,
          cancellation: { cancelledAt: now.toISOString(), reason, refundAmount: amount, refundStatus: 'processed' as const, stockRestored: restock && !order.isTest },
        }
      : order.cancellation
      ? { cancellation: { ...order.cancellation, refundAmount: (order.cancellation.refundAmount || 0) + amount, refundStatus: 'processed' as const } }
      : {}),
  }

  if (!saveOrders(current.map((o) => (o.id === order.id ? updatedOrder : o)))) return NOT_SAVED
  // Cash refunds come out of the drawer — the shift's expected cash must follow.
  if (cash > 0) recordTillRefund({ orderId: order.shortId, amountPence: cash, method: 'cash', staffName: managerName, reason })
  if (card > 0) recordTillRefund({ orderId: order.shortId, amountPence: card, method: 'card', staffName: managerName, reason })
  if (cancelling) {
    returnStockOrWaste(order, order.lines, restock, managerName, reason)
    playKitchenChime(true)
    logAuditEvent(managerName, 'order.cancelled', `#${order.shortId}`, `${reason} | ${gbp(amount)} was refunded.`)
  }
  logAuditEvent(
    managerName,
    'order.refund_processed',
    `#${order.shortId}`,
    `Refund: ${gbp(amount)} | Reason: ${reason}${onTill ? '' : ' | Not recorded on a till'}`
  )

  return {
    ok: true,
    order: updatedOrder,
    recordedOnTill: onTill,
    message: `Refund of ${gbp(amount)} recorded.${onTill ? '' : ' No till is open on this device, so the drawer figure does not include it.'}`,
  }
}

export interface PriceCheck {
  ok: boolean
  /** What the lines cost at this device's menu prices (pence). */
  expected: number
  /** What the order says the lines cost (pence). */
  charged: number
  message?: string
}

/**
 * Web checkout runs in the customer's browser, so a technically-minded customer
 * could edit their copy of the menu and submit a cheap order. Staff devices
 * hold the shop's real menu: re-price the lines here and flag an order that
 * comes in below it. Till / phone orders are priced by staff (and may carry a
 * manager's override), so only web orders are checked.
 */
export function getPriceCheck(order: Pick<Order, 'source' | 'lines' | 'payment'>): PriceCheck {
  const charged = order.payment.subtotal
  if (order.source !== 'WEBSITE') return { ok: true, expected: charged, charged }
  const products = new Map(getProducts().map((p) => [p.id, p]))
  let expected = 0
  for (const l of order.lines) {
    const product = products.get(l.productId)
    const { priceOverridePence: _o, priceOverrideReason: _r, ...rest } = l
    expected += lineUnitPrice(product ? { ...rest, base: product.price } : rest) * l.qty
  }
  if (charged + 1 >= expected) return { ok: true, expected, charged }
  return {
    ok: false,
    expected,
    charged,
    message: `Priced below the menu: order says £${(charged / 100).toFixed(2)} for the food, the menu says £${(expected / 100).toFixed(2)}. Check before handing it over.`,
  }
}

const phoneKey = (phone: string | undefined) => {
  const digits = (phone || '').replace(/\D/g, '').replace(/^44/, '0')
  return digits.length >= 7 ? digits.slice(-10) : ''
}

/**
 * Has THIS browser placed a real order before? First-order offers are refused
 * here at checkout. (A customer could clear their browser, which is why staff
 * screens also run getFirstOrderOfferCheck against every order in the shop.)
 */
export function hasPlacedOrderBefore(): boolean {
  return getCustomerPlacedOrderIds().some((id) => {
    const o = getOrderById(id)
    return Boolean(o && !o.isTest && o.status !== 'cancelled')
  })
}

/**
 * Staff-side check for first-order-only vouchers: flags the order when the same
 * phone number has ordered before. Staff devices hold every order, so this sees
 * repeat use that a customer's own browser cannot.
 */
export function getFirstOrderOfferCheck(order: Pick<Order, 'id' | 'createdAt' | 'customer' | 'payment'>, all?: Order[]): { ok: true } | { ok: false; message: string } {
  if (!order.payment.promoCode || order.payment.promoCode !== FIRST_ORDER_CODE) return { ok: true }
  const key = phoneKey(order.customer.phone)
  if (!key) return { ok: true }
  const placed = new Date(order.createdAt).getTime()
  // Read only now: most orders have no such code, and this runs for every kitchen ticket.
  const earlier = (all || getStoredOrders()).filter(
    (o) => o.id !== order.id && !o.isTest && o.status !== 'cancelled' && phoneKey(o.customer.phone) === key && new Date(o.createdAt).getTime() < placed,
  )
  if (!earlier.length) return { ok: true }
  return {
    ok: false,
    message: `${FIRST_ORDER_CODE} is a first-order offer, but this phone number has ${earlier.length} earlier order${earlier.length > 1 ? 's' : ''} (e.g. #${earlier[0].shortId}). Charge the £${(order.payment.discount / 100).toFixed(2)} if you don't want to honour it.`,
  }
}
