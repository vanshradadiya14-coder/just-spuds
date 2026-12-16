/**
 * PRINTING — one call per slip, no preview, no clicks.
 *
 *  1. A receipt printer connected directly (Till settings › Printer › USB or
 *     serial) gets ESC/POS bytes: prints instantly, cuts the paper, no dialog.
 *  2. Otherwise the slip goes to the Windows / Android printer through the
 *     browser. Started with --kiosk-printing (Till settings shows how) that is
 *     silent too; without it the browser shows its print dialog once per slip.
 *
 * The <ReceiptPrintHost/> mounted at the app root renders browser jobs, one
 * after another: two slips sent together both come out.
 */
import { getBusinessDetails } from './menuStore'
import { isVatRegistered, orderVat } from './vat'
import type { CartLine } from '../hooks/useCart'
import type { Order, ZReportData } from './orderStore'
import type { EndOfDayReport } from './endOfDayReport'
import { getPrinterPrefs, isDirectPrinterReady, kickCashDrawer, paperWidthMm, receiptMarginMm, receiptWidthMm, recentDrawerKick, restoreDirectPrinter, writeToPrinter } from './printerBridge'
import {
  customerReceiptDoc,
  drawerSlipDoc,
  endOfDayDoc,
  extraItemsTicketDoc,
  kitchenTicketDoc,
  receiptEscPos,
  zReportDoc,
  type CustomerReceiptOptions,
  type ReceiptBlock,
} from './receiptDoc'
import { getTillSettings } from './tillStore'

export interface PrintJob {
  id: number
  title: string
  blocks: ReceiptBlock[]
  widthMm: number
  marginMm: number
}

export interface PrintResult {
  ok: boolean
  via: 'direct' | 'browser'
  message: string
}

let jobSeq = 0
/** Browser jobs still to print; the first one is being printed. */
const jobQueue: PrintJob[] = []
let announcedId = 0
const jobListeners = new Set<(job: PrintJob | null) => void>()

function announceJob() {
  const head = jobQueue[0]
  if (!head || head.id === announcedId) return
  announcedId = head.id
  jobListeners.forEach((l) => l(head))
}

export function subscribePrintJobs(listener: (job: PrintJob | null) => void): () => void {
  jobListeners.add(listener)
  listener(jobQueue[0] ?? null)
  return () => jobListeners.delete(listener)
}

/** Called by the host once the browser has the job: the next one follows. */
export function finishPrintJob(id: number) {
  if (jobQueue[0]?.id !== id) return
  jobQueue.shift()
  if (jobQueue.length === 0) jobListeners.forEach((l) => l(null))
  else setTimeout(announceJob, 0)
}

function business() {
  const b = getBusinessDetails()
  return { name: b.name, addressLines: b.addressLines, phone: b.phone, vatNumber: b.vatNumber }
}

/** Sends a slip to the printer: direct when connected, else the browser. */
export async function printBlocks(blocks: ReceiptBlock[], opts: { title: string; kickDrawer?: boolean } = { title: 'Receipt' }): Promise<PrintResult> {
  const prefs = getPrinterPrefs()
  if (prefs.mode !== 'browser') {
    if (!isDirectPrinterReady()) await restoreDirectPrinter()
    if (isDirectPrinterReady()) {
      try {
        for (let i = 0; i < prefs.copies; i++) {
          await writeToPrinter(receiptEscPos(blocks, prefs.cols, { kickDrawer: Boolean(opts.kickDrawer) && i === 0 }))
        }
        return { ok: true, via: 'direct', message: `${opts.title} printed` }
      } catch (err) {
        console.warn('Direct print failed, using the browser:', err)
      }
    }
  }
  if (typeof window === 'undefined') return { ok: false, via: 'browser', message: 'No printer here' }
  jobQueue.push({ id: ++jobSeq, title: opts.title, blocks, widthMm: receiptWidthMm(prefs), marginMm: receiptMarginMm(prefs) })
  if (jobQueue.length === 1) announceJob()
  return {
    ok: jobListeners.size > 0,
    via: 'browser',
    message: prefs.mode === 'browser' ? `${opts.title} sent to the printer` : `Receipt printer not found — ${opts.title.toLowerCase()} sent to the Windows printer`,
  }
}

/** The customer's receipt as blocks — also used for the on-screen preview. */
export function receiptBlocks(order: Order, opts: Omit<CustomerReceiptOptions, 'business' | 'vatBands'> = {}): ReceiptBlock[] {
  const biz = business()
  return customerReceiptDoc(order, {
    ...opts,
    business: biz,
    vatBands: biz.vatNumber && isVatRegistered() ? orderVat(order).bands : undefined,
  })
}

export function printOrderReceipt(order: Order, opts: Omit<CustomerReceiptOptions, 'business' | 'vatBands'> = {}): Promise<PrintResult> {
  return printBlocks(receiptBlocks(order, opts), { title: opts.kind === 'bill' ? 'Bill' : 'Receipt' })
}

export function printKitchenTicket(order: Order): Promise<PrintResult> {
  return printBlocks(kitchenTicketDoc(order), { title: 'Kitchen ticket' })
}

/** Items added to an order the kitchen already has: a ticket with only those. */
export function printExtraItemsTicket(order: Order, added: CartLine[]): Promise<PrintResult> {
  return printBlocks(extraItemsTicketDoc(order, added), { title: 'Extra items ticket' })
}

/** The back office's daily report (Admin › Z-Report). */
export function printZSlip(report: ZReportData): Promise<PrintResult> {
  return printBlocks(zReportDoc(report, business()), { title: 'Daily report' })
}

/**
 * Opens the cash drawer when nothing else prints: No sale, float, petty cash,
 * opening the till, a cash sale or refund without a receipt. A directly
 * connected printer gets the open signal (once: the till store has usually just
 * sent it). On the Windows printer only a print can open the drawer, so a short
 * slip goes out. Show `message` to the cashier.
 */
export async function printDrawerSlip(reason: string, staff?: string): Promise<{ success: boolean; message: string }> {
  if (getPrinterPrefs().mode !== 'browser') {
    const { success, message } = await (recentDrawerKick() ?? kickCashDrawer())
    return { success, message }
  }
  const till = getTillSettings()
  if (!till.kickDrawerOnCash) return { success: false, message: 'Open the drawer with the key ("Open drawer" is off in Till settings)' }
  const res = await printBlocks(drawerSlipDoc({ reason, staff, tillName: till.tillName, at: new Date().toISOString() }), { title: 'Drawer slip' })
  return res.ok ? { success: true, message: 'Slip sent - the drawer opens if the printer is set to' } : { success: false, message: res.message }
}

export function printEndOfDayReport(report: EndOfDayReport): Promise<PrintResult> {
  return printBlocks(endOfDayDoc(report, business()), { title: report.kind === 'Z' ? 'End of day report' : 'X read' })
}

export { paperWidthMm, receiptWidthMm }
