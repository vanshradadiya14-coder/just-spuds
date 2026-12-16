/**
 * TWO DEVICES CHANGED THE SAME ORDER
 * ----------------------------------
 * Orders are uploaded whole. A kitchen screen that was offline while the till
 * took the payment would upload "unpaid" again, and a till that took a payment
 * on an old copy would push a finished order back to "accepted". So before an
 * upload the edit is merged: `base` is the copy this device started from,
 * `local` is what it made of it, `remote` is what the server has now. Each part
 * of the order comes from whichever side changed it; when both did, money taken
 * and cancellations are never undone.
 */
import type { Order, OrderStatus } from '../orderStore'
import { isoMs } from './stamp'

type Side = 'local' | 'remote'

const PROGRESS = ['status', 'etaMinutes', 'cancellation'] as const
const MONEY = ['payment', 'lines'] as const
const DRIVER = ['driver', 'deliveryDetails'] as const
const SINGLES = ['customer', 'review', 'kitchenNotes', 'estimatedDeliveryTime', 'isScheduled', 'scheduledFor', 'scheduleDate', 'scheduleTime'] as const

const RANK: Record<OrderStatus, number> = {
  placed: 0,
  accepted: 1,
  baking: 2,
  quality_check: 3,
  ready_for_delivery: 4,
  ready_for_pickup: 4,
  driver_assigned: 5,
  driver_arrived_at_store: 6,
  order_collected: 7,
  out_for_delivery: 8,
  failed_delivery: 9,
  delivered: 10,
  collected: 10,
  cancelled: 11,
}

const isEmpty = (v: unknown) => v === null || v === undefined || (typeof v === 'object' && Object.keys(v as object).length === 0)

/** Text form that ignores key order and empty values: the database keeps neither. */
function canon(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canon).join(',')}]`
  if (value && typeof value === 'object') {
    const entries = Object.entries(value)
      .filter(([, v]) => !isEmpty(v))
      .sort(([a], [b]) => (a < b ? -1 : 1))
    return `{${entries.map(([k, v]) => `${k}:${canon(v)}`).join(',')}}`
  }
  return JSON.stringify(value) ?? 'null'
}

const part = (o: Order, keys: readonly (keyof Order)[]) => canon(Object.fromEntries(keys.map((k) => [k, o[k]])))

const isTaken = (status: string | undefined) => status === 'paid' || status === 'refunded'
const isComplete = (status: OrderStatus) => status === 'collected' || status === 'delivered'

/** Manager fixes ("Manual Fix") that are on `a` but not on `b`. */
const extraOverrides = (a: Order, b: Order) => {
  const known = new Set((b.manualOverrides || []).map((m) => m.id))
  return (a.manualOverrides || []).filter((m) => !known.has(m.id))
}

export function hasNewOverride(a: Order, b: Order): boolean {
  return extraOverrides(a, b).length > 0
}

/** Everything in `first`, then what only `second` has. */
function union<T>(first: T[] | undefined, second: T[] | undefined): T[] {
  const seen = new Set((first || []).map(canon))
  return [...(first || []), ...(second || []).filter((x) => !seen.has(canon(x)))]
}

/** Marks an order that was cancelled on one device and paid on another, so someone settles it. */
export function notePaidButCancelled(o: Order): Order {
  const id = `note-paid-cancelled-${o.id}`
  if (o.status !== 'cancelled' || o.payment?.status !== 'paid' || o.adminNotes?.some((n) => n.id === id)) return o
  const note = 'Paid on one device and cancelled on another. Check whether the customer needs their money back.'
  return { ...o, adminNotes: [...(o.adminNotes || []), { id, timestamp: new Date().toISOString(), author: 'Till', note }] }
}

function pickMoney(base: Order | undefined, local: Order, remote: Order, newer: Side): Side {
  const lp = local.payment?.status
  const rp = remote.payment?.status
  const bp = base?.payment?.status
  // A manager changed the payment by hand: that is deliberate, even back to "unpaid".
  if (extraOverrides(local, remote).length && (base ? lp !== bp : lp !== rp)) return 'local'
  if (extraOverrides(remote, local).length && (base ? rp !== bp : lp !== rp)) return 'remote'
  if (rp === 'refunded') return 'remote'
  if (lp === 'refunded') return 'local'
  if (isTaken(rp) !== isTaken(lp)) return isTaken(rp) ? 'remote' : 'local'
  // Both tills took the money: the first one recorded stands.
  if (isTaken(rp) && base && !isTaken(bp)) return 'remote'
  return newer
}

function pickProgress(base: Order | undefined, local: Order, remote: Order, newer: Side): Side {
  const localFix = extraOverrides(local, remote)
  const remoteFix = extraOverrides(remote, local)
  if (localFix.length || remoteFix.length) {
    const last = (list: { overriddenAt: string }[]) => Math.max(0, ...list.map((m) => isoMs(m.overriddenAt)))
    const side: Side = last(localFix) >= last(remoteFix) ? 'local' : 'remote'
    if (!base || (side === 'local' ? local : remote).status !== base.status) return side
  }
  if (remote.status === 'cancelled') return 'remote'
  // Handed over and paid for elsewhere: too late to cancel it here.
  if (local.status === 'cancelled') return isComplete(remote.status) ? 'remote' : 'local'
  if (!base) return newer
  const from = RANK[base.status] ?? 0
  // A step back here (recalled to the pass, driver dropped it) was meant.
  if ((RANK[local.status] ?? 0) < from) return 'local'
  return (RANK[remote.status] ?? 0) >= (RANK[local.status] ?? 0) ? 'remote' : 'local'
}

/**
 * The order with both sides' changes. `base` is missing for edits queued by an
 * older version of the app: then the newer copy wins, apart from the rules that
 * protect money and cancellations. The caller sets `updatedAt`.
 */
export function mergeOrderEdits(base: Order | undefined, local: Order, remote: Order): Order {
  const newer: Side = isoMs(local.updatedAt) > isoMs(remote.updatedAt) ? 'local' : 'remote'
  const changed = (side: Order, keys: readonly (keyof Order)[]) => !base || part(side, keys) !== part(base, keys)
  const pick = (keys: readonly (keyof Order)[], conflict: () => Side): Side => {
    if (part(local, keys) === part(remote, keys)) return 'remote'
    if (!changed(local, keys)) return 'remote'
    if (!changed(remote, keys)) return 'local'
    return conflict()
  }
  const last: Side = base ? 'local' : newer

  const progress = pick(PROGRESS, () => pickProgress(base, local, remote, newer))
  const money = pick(MONEY, () => pickMoney(base, local, remote, last))
  // Two drivers claimed it, or it moved on and was re-assigned: the driver goes with the status.
  const driver = pick(DRIVER, () => progress)

  const out = { ...remote } as Record<string, unknown>
  const take = (side: Side, keys: readonly (keyof Order)[]) => {
    if (side === 'local') keys.forEach((k) => (out[k] = local[k]))
  }
  take(progress, PROGRESS)
  take(money, MONEY)
  take(driver, DRIVER)
  SINGLES.forEach((k) => take(pick([k], () => last), [k]))
  const merged = out as unknown as Order

  // Ticked lines: both screens' ticks count.
  if (base) {
    const before = new Set(base.checkedLineIds || [])
    const mine = new Set(local.checkedLineIds || [])
    const ticked = new Set((remote.checkedLineIds || []).filter((id) => mine.has(id) || !before.has(id)))
    mine.forEach((id) => {
      if (!before.has(id)) ticked.add(id)
    })
    merged.checkedLineIds = [...ticked]
  } else if (newer === 'local') merged.checkedLineIds = local.checkedLineIds

  // History: the server's, with ours slotted in before anything that overrules it.
  const known = new Set((base?.timeline || []).map(canon))
  const ours = (local.timeline || []).filter((t) => !known.has(canon(t)))
  const theirs = remote.timeline || []
  const oldPart = theirs.filter((t) => known.has(canon(t)))
  const newPart = theirs.filter((t) => !known.has(canon(t)))
  merged.timeline = progress === 'remote' ? union(union(oldPart, ours), newPart) : union(theirs, ours)

  merged.adminNotes = union(remote.adminNotes, local.adminNotes).sort((a, b) => isoMs(a.timestamp) - isoMs(b.timestamp))
  merged.manualOverrides = union(remote.manualOverrides, local.manualOverrides).sort((a, b) => isoMs(b.overriddenAt) - isoMs(a.overriddenAt))
  if (!merged.adminNotes.length) delete merged.adminNotes
  if (!merged.manualOverrides.length) delete merged.manualOverrides
  if (local.isTest) merged.isTest = true
  return notePaidButCancelled(merged)
}

/**
 * The server's copy is newer but says "unpaid" while this device took the money.
 * Returns the order with the payment put back, or null when the server's copy
 * stands (nothing was taken here, it was refunded, or a manager set it unpaid).
 */
export function keepPaymentTaken(local: Order, remote: Order): Order | null {
  if (local.payment?.status !== 'paid' || !remote.payment?.status?.startsWith('pending')) return null
  if (hasNewOverride(remote, local)) return null
  const paidAtCounter = (local.timeline || []).filter((t) => t.title.startsWith('Paid at Counter'))
  return notePaidButCancelled({
    ...remote,
    payment: local.payment,
    lines: local.lines,
    timeline: union(remote.timeline, paidAtCounter),
  })
}
