import { getOrderPrepTiming, type Order } from '../../services/orderStore'
import { SEED_DRIVERS, type DriverProfile } from '../../services/driverStore'

/** Small rules shared by the kitchen page and the till's kitchen view. */

/** When the kitchen should think of this order: the slot of a pre-order, otherwise when it was placed. */
function dueAt(order: Order, now: Date): number {
  const placed = new Date(order.createdAt).getTime()
  if (!order.isScheduled) return placed
  const { minsUntilDue } = getOrderPrepTiming(order, now)
  return typeof minsUntilDue === 'number' ? now.getTime() + minsUntilDue * 60_000 : placed
}

/** The customer waiting longest first. For the New, Cooking and Ready columns. */
export function oldestFirst(orders: Order[], now: Date = new Date()): Order[] {
  const due = new Map(orders.map((o) => [o.id, dueAt(o, now)]))
  return [...orders].sort((a, b) => due.get(a.id)! - due.get(b.id)!)
}

/** Title of the timeline entry orderStore writes when the till adds items to an order the kitchen already has. */
const EXTRA_ITEMS_TITLE = 'Extra items added'

export const extraItemsEntries = (order: Order) => order.timeline.filter((t) => t.title === EXTRA_ITEMS_TITLE)

/**
 * Orders that got extra items since the last look, so the kitchen can ring.
 * Keep `seen` in a ref; pass null the first time. An order not seen before is
 * a new ticket, not an extra one.
 */
export function newExtraItems(seen: ReadonlyMap<string, number> | null, orders: Order[]): { seen: Map<string, number>; added: Order[] } {
  const next = new Map(orders.map((o) => [o.id, extraItemsEntries(o).length]))
  return { seen: next, added: seen ? orders.filter((o) => seen.has(o.id) && next.get(o.id)! > seen.get(o.id)!) : [] }
}

/** Is a driver signed in as available? The sample drivers that ship with the app are "online" by default and do not count. */
export function isDriverOnline(drivers: DriverProfile[]): boolean {
  return drivers.some((d) => d.isOnline && d.status === 'ACTIVE' && !SEED_DRIVERS.some((s) => s.id === d.id && s.phone === d.phone && s.name === d.name))
}
