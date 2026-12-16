/**
 * Rules for the ticket on the till, kept apart from the page so they can be
 * tested: discounts, part payments that survive a reload, stock warnings, and
 * the table / name written back to an open order.
 */
import type { CartLine } from '../hooks/useCart'
import type { Product } from '../data/menu'
import { gbp } from '../utils/format'
import { getOrderById, getStoredOrders, saveOrders, type Order } from './orderStore'
import { setItemMakingRoom } from './sync/storageSpace'
import { findTillSale, type PersistentTillTicket } from './tillStore'
import { isEatIn } from './vat'

export interface Tender {
  method: 'cash' | 'card' | 'other'
  /** Pence applied to the bill. */
  amount: number
  /** Cash handed over (for change); defaults to amount. */
  tendered?: number
}

// --------------------------------------------------------------- discounts

/** Discount in pence, never more than the goods. */
export function ticketDiscount(subtotal: number, percent = 0, fixedPence = 0): number {
  return Math.min(subtotal, Math.round((subtotal * Math.max(0, percent)) / 100) + Math.max(0, fixedPence))
}

/** A fixed discount shared between the lines paid now and the rest, so that the two parts add up. */
export function splitFixedDiscount(fixedPence: number, restSubtotal: number, subtotal: number): { kept: number; rest: number } {
  const fixed = Math.min(Math.max(0, fixedPence), subtotal)
  if (fixed === 0) return { kept: 0, rest: 0 }
  const rest = Math.round((fixed * restSubtotal) / subtotal)
  return { kept: fixed - rest, rest }
}

// --------------------------------------------------------- split by guest

/** Whose turn it is when a bill is split evenly, and what is left of that person's part. */
export function guestShare(due: number, paid: number, covers: number): { portion: number; guest: number; share: number } {
  const remaining = Math.max(0, due - paid)
  if (covers < 2 || due <= 0) return { portion: 0, guest: 1, share: remaining }
  const portion = Math.ceil(due / covers)
  return {
    portion,
    guest: Math.min(covers, Math.floor(paid / portion) + 1),
    share: Math.min(portion - (paid % portion), remaining),
  }
}

const sumOf = (tenders: Tender[], method?: Tender['method']) => tenders.reduce((n, t) => n + (!method || t.method === method ? t.amount : 0), 0)

/** What to give back when a payment is stopped half way. */
export function handBackText(tenders: Tender[]): string {
  const cash = sumOf(tenders, 'cash')
  const card = sumOf(tenders, 'card')
  const other = sumOf(tenders, 'other')
  return [
    cash > 0 && `hand back ${gbp(cash)} cash`,
    card > 0 && `refund ${gbp(card)} on the card machine`,
    other > 0 && `return the ${gbp(other)} link payment`,
  ]
    .filter(Boolean)
    .join(', ')
}

// ---------------------------------------- an unfinished payment, kept on this till

/**
 * Money already taken towards a bill that is not finished, and what is on screen
 * for an open order. Kept through a reload, so nobody is charged twice.
 */
export interface SavedPayment {
  /** The open order being paid. Empty = the ticket on the till, which is saved on its own. */
  orderId?: string
  tenders: Tender[]
  covers: number
  /** Open orders only: the ticket as shown, with items that are not sent yet. */
  ticket?: PersistentTillTicket
}

const PAYMENT_KEY = 'just_spuds_till_part_payment_v1'

export function getSavedPayment(): SavedPayment | null {
  if (typeof window === 'undefined') return null
  try {
    const saved = JSON.parse(localStorage.getItem(PAYMENT_KEY) || 'null') as SavedPayment | null
    return saved && Array.isArray(saved.tenders) ? saved : null
  } catch {
    return null
  }
}

export function savePayment(payment: SavedPayment | null): void {
  if (typeof window === 'undefined') return
  if (payment) setItemMakingRoom(PAYMENT_KEY, JSON.stringify(payment))
  else {
    try {
      localStorage.removeItem(PAYMENT_KEY)
    } catch {
      // Nothing to clear.
    }
  }
}

export const isWaitingForPayment = (order: Order | undefined): order is Order =>
  Boolean(order && order.payment.status.startsWith('pending') && !['cancelled', 'delivered', 'collected'].includes(order.status))

/** What to show after a reload. `handBack` is set when the bill was settled elsewhere while money was taken here. */
export function resumePayment(draft: PersistentTillTicket | null): { tenders: Tender[]; covers: number; ticket: PersistentTillTicket | null; order: Order | null; handBack: string } | null {
  const saved = getSavedPayment()
  if (!saved) return null
  const { tenders, covers = 0 } = saved
  if (!saved.orderId) return draft ? { tenders, covers, ticket: draft, order: null, handBack: '' } : null
  const order = getOrderById(saved.orderId)
  if (isWaitingForPayment(order) && saved.ticket) return { tenders, covers, ticket: saved.ticket, order, handBack: '' }
  // Settled on this till just before the reload: nothing is owed to anyone.
  if (tenders.length === 0 || (order && findTillSale(order))) return null
  return { tenders: [], covers: 0, ticket: draft, order: null, handBack: handBackText(tenders) }
}

// ------------------------------------------------------------------- stock

/** "Only 2 left", once, when a change takes the ticket past the stock count. A warning: the count can be wrong. */
export function oversoldWarning(product: Product | undefined, before: number, after: number, overrides: Record<string, boolean>): string | null {
  const left = product?.stockQuantity
  // `true` = staff put it back on sale by hand although the count says none.
  if (!product || typeof left !== 'number' || overrides[product.id] === true) return null
  if (after <= before || before > left || after <= left) return null
  return `Only ${left} ${product.name} left - check with the kitchen`
}

/** The lines the kitchen does not have yet. Without an order that is the whole ticket. */
export function unsentLines(lines: CartLine[], order: Order | null): CartLine[] {
  return order ? lines.filter((l) => !order.lines.some((sent) => sent.lineId === l.lineId)) : lines
}

// ------------------------------------------------- details of an open order

export type TillOrderType = 'takeaway' | 'eat_in' | 'phone'

export const orderTypeOf = (order: Order): TillOrderType => (isEatIn(order) ? 'eat_in' : order.source === 'PHONE' ? 'phone' : 'takeaway')

export interface OpenOrderDetails {
  name: string
  buzzer: string
  table: string
  type: TillOrderType
  phone?: string
  email?: string
}

/**
 * The order with the name, buzzer, table and type from the till. Returns the
 * same object when nothing changed. Only the till's own stamps in the kitchen
 * notes are replaced, never the customer's words.
 */
export function withOrderDetails(order: Order, d: OpenOrderDetails): Order {
  const name = d.name.trim() || order.customer.name
  const buzzer = d.buzzer.trim() || undefined
  const table = d.table.trim() || undefined
  const phone = d.phone?.trim() || order.customer.phone
  const email = d.email?.trim() || order.customer.email
  const was = { buzzer: order.customer.buzzerNumber || undefined, table: order.customer.tableNumber || undefined }
  const typeChanged = orderTypeOf(order) !== d.type
  if (name === order.customer.name && buzzer === was.buzzer && table === was.table && phone === order.customer.phone && email === order.customer.email && !typeChanged) return order

  let notes = order.kitchenNotes || ''
  if (was.buzzer) notes = notes.replace(`[🔔 BUZZER #${was.buzzer}]`, '')
  if (was.table) notes = notes.replace(`[🪑 TABLE #${was.table}]`, '')
  const TYPE = /^((?:\[[^\]]*\]\s*)*)(TAKEAWAY|EAT_IN|PHONE)$/
  let typed = false
  const parts = notes
    .split(' • ')
    .map((s) => s.replace(/ {2,}/g, ' ').trim())
    .filter((s) => s && s !== `Buzzer #${was.buzzer}` && s !== `Table #${was.table}`)
    .map((s) => {
      if (!typeChanged || !TYPE.test(s)) return s
      typed = true
      return s.replace(TYPE, `$1${d.type.toUpperCase()}`)
    })
  if (typeChanged && !typed && d.type === 'eat_in') parts.push('EAT_IN')
  if (buzzer) parts.push(`Buzzer #${buzzer}`)
  if (table) parts.push(`Table #${table}`)

  return {
    ...order,
    kitchenNotes: parts.join(' • ') || undefined,
    customer: { ...order.customer, name, phone, email, buzzerNumber: buzzer, tableNumber: table },
  }
}

/** Saves them on an unpaid order. False = this device could not store it. */
export function saveOrderDetails(orderId: string, details: OpenOrderDetails): boolean {
  const all = getStoredOrders()
  const order = all.find((o) => o.id === orderId)
  if (!isWaitingForPayment(order)) return true
  const next = withOrderDetails(order, details)
  return next === order || saveOrders(all.map((o) => (o.id === orderId ? next : o)))
}
