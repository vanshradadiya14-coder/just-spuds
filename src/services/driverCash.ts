/**
 * DRIVER CASH HANDED IN
 * ---------------------
 * Drivers collect cash at the door and bring it to the till. Putting it in the
 * drawer raises the expected cash (or the count would read "over"), but it is
 * not till takings: the delivery total on the report already has it.
 *
 * It is stored as a pay-in whose reason names the driver, so shifts still sync
 * with tills on an older version, and is shown on its own line of the report
 * instead of inside "Float in / out".
 */
import { getCurrentShift, recordCashFloatAdjustment, type TillShift } from './tillStore'
import type { EndOfDayReport } from './endOfDayReport'
import type { Order } from './orderStore'

const REASON = 'Driver cash handed in: '
const NO_NAME = 'Driver'

export interface DriverCash {
  driver: string
  /** Pence. */
  amount: number
}

/** A report with the hand-ins of its shift. Reports frozen before this was added do not have them. */
export type ReportWithDriverCash = EndOfDayReport & { driverCash?: DriverCash[] }

const add = (list: DriverCash[], driver: string, amount: number) => {
  const row = list.find((x) => x.driver === driver)
  if (row) row.amount += amount
  else list.push({ driver, amount })
}

export const driverCashTotal = (list: DriverCash[]) => list.reduce((n, x) => n + x.amount, 0)

/** Puts a driver's cash in the drawer. False = nothing recorded (no till open, or no amount). */
export function recordDriverCash(driver: string, amountPence: number, staffName: string): boolean {
  if (Math.round(amountPence) <= 0 || getCurrentShift()?.status !== 'open') return false
  recordCashFloatAdjustment('pay_in', amountPence, `${REASON}${driver.trim() || NO_NAME}`, staffName, 'float')
  return true
}

/** What each driver handed in during the shift. */
export function driverCashIn(shift: Pick<TillShift, 'movements'> | null): DriverCash[] {
  const out: DriverCash[] = []
  ;(shift?.movements || []).forEach((m) => {
    if (m.type === 'pay_in' && m.reason?.startsWith(REASON)) add(out, m.reason.slice(REASON.length), m.amount)
  })
  return out
}

/** Cash each driver collected on the deliveries this report covers. */
export function driverCashCollected(report: EndOfDayReport, shift: Pick<TillShift, 'sales'>, orders: Order[]): DriverCash[] {
  const ids = new Set(report.deliveries?.orderIds || [])
  // Paid at the till, so no driver ever held that cash.
  shift.sales?.forEach((s) => ids.delete(s.orderId))
  const out: DriverCash[] = []
  orders.forEach((o) => {
    if (ids.has(o.id) && o.payment.method === 'cash') add(out, o.deliveryDetails?.assignedDriverName || NO_NAME, o.payment.total)
  })
  return out
}

/** Moves the hand-ins out of "Float in / out" onto their own lines. The expected cash does not change. */
export function withDriverCash(report: EndOfDayReport, shift: TillShift): ReportWithDriverCash {
  const driverCash = driverCashIn(shift)
  if (driverCash.length === 0) return report
  return { ...report, driverCash, drawer: { ...report.drawer, floatAdjust: report.drawer.floatAdjust - driverCashTotal(driverCash) } }
}
