/**
 * NEW ONLINE ORDER WATCHER
 * ------------------------
 * Bridges the order store and the alert bus: every web order that is still
 * waiting for a person to accept it raises an alert (and the alarm) on this
 * screen, and an alert is dropped the moment the order is accepted, declined
 * or cancelled anywhere — another tab, another device, the admin console.
 * A pre-order rings until its slot has passed, however long ago it was placed.
 *
 * KDS, till and admin all call `startOnlineOrderAlertWatcher()` so the sound
 * fires wherever staff happen to be looking. It is reference-counted, so
 * several components in one tab share a single order subscription.
 */

import { getOrderPrepTiming, getStoredOrders, subscribeOrders, type Order } from './orderStore'
import {
  dismissOrderAlert,
  dropOrderAlert,
  getActiveAlerts,
  notifyNewOnlineOrder,
  type OnlineOrderAlert,
} from './alertSoundBus'

/** ASAP orders older than this stop ringing, so one left over from yesterday does not ring every morning. */
export const NEW_ORDER_ALERT_WINDOW_MS = 6 * 60 * 60 * 1000
/** A pre-order keeps ringing until this long after its slot. */
const PREORDER_GRACE_MINS = 30

export function isAwaitingAcceptance(order: Order, now = Date.now()): boolean {
  if (order.source !== 'WEBSITE' || order.status !== 'placed') return false
  if (order.isScheduled) {
    const { minsUntilDue } = getOrderPrepTiming(order, now)
    // A slot that cannot be read is treated like an ASAP order.
    if (typeof minsUntilDue === 'number') return minsUntilDue > -PREORDER_GRACE_MINS
  }
  const age = now - new Date(order.createdAt).getTime()
  return age >= 0 ? age < NEW_ORDER_ALERT_WINDOW_MS : true
}

export function toOrderAlert(order: Order): OnlineOrderAlert {
  return {
    orderId: order.id,
    shortId: order.shortId,
    customerName: order.customer.name,
    total: order.payment.total,
    itemsSummary: order.lines.map((l) => `${l.qty}x ${l.name}`).join(', '),
    timestamp: order.createdAt,
    fulfilment: order.fulfilment,
    isScheduled: order.isScheduled,
  }
}

export function reconcileOrderAlerts(orders: Order[], now = Date.now()): void {
  const pending = orders.filter((o) => isAwaitingAcceptance(o, now))
  // Oldest first so the queue reads top-down in the order customers placed them.
  pending
    .slice()
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
    .forEach((o) => notifyNewOnlineOrder(toOrderAlert(o)))

  const pendingIds = new Set(pending.map((o) => o.id))
  const stillPlaced = new Set(orders.filter((o) => o.status === 'placed').map((o) => o.id))
  getActiveAlerts().forEach((alert) => {
    if (pendingIds.has(alert.orderId)) return
    if (stillPlaced.has(alert.orderId)) dropOrderAlert(alert.orderId)
    else dismissOrderAlert(alert.orderId)
  })
}

// Kitchen tickets this device printed by itself when an order arrived. Kept in
// storage: otherwise every reload of the till reprints each unaccepted order.
const PRINTED_KEY = 'just_spuds_auto_printed_v1'
const PRINTED_LIMIT = 300

function printedIds(): string[] {
  try {
    const list = JSON.parse(localStorage.getItem(PRINTED_KEY) || '[]')
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}

export function wasTicketAutoPrinted(orderId: string): boolean {
  return printedIds().includes(orderId)
}

export function markTicketAutoPrinted(orderId: string): void {
  const list = printedIds()
  if (list.includes(orderId)) return
  try {
    localStorage.setItem(PRINTED_KEY, JSON.stringify([...list, orderId].slice(-PRINTED_LIMIT)))
  } catch {
    // Storage full: at worst the ticket prints again after a reload.
  }
}

let refs = 0
let unsubscribe: (() => void) | null = null

export function startOnlineOrderAlertWatcher(): () => void {
  refs += 1
  if (!unsubscribe) {
    const stop = subscribeOrders((orders) => reconcileOrderAlerts(orders))
    // Orders also age while nothing changes: a slot passes, an ASAP order gets too old.
    const timer = setInterval(() => reconcileOrderAlerts(getStoredOrders()), 60_000)
    unsubscribe = () => {
      stop()
      clearInterval(timer)
    }
  }
  let released = false
  return () => {
    if (released) return
    released = true
    refs -= 1
    if (refs <= 0 && unsubscribe) {
      unsubscribe()
      unsubscribe = null
      refs = 0
    }
  }
}
