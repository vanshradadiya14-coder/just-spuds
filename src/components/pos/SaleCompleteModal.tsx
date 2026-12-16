import { useEffect, useRef, useState } from 'react'
import { recordReceiptDelivery, type Order } from '../../services/orderStore'
import { getPrinterPrefs } from '../../services/printerBridge'
import type { PrintResult } from '../../services/receiptPrinter'
import { gbp } from '../../utils/format'
import { otherDialogOpen } from './dialogGuard'

/** How the receipt is doing. A tick only once it went where it should. */
export interface ReceiptStatus {
  text: string
  tone: 'busy' | 'ok' | 'warn'
}

export const RECEIPT_PRINTING: ReceiptStatus = { text: 'Receipt printing…', tone: 'busy' }

export const receiptStatus = (res: PrintResult): ReceiptStatus => ({
  text: res.message,
  // "ok" is also said when the receipt printer was not found and Windows got the job instead.
  tone: res.ok && (res.via === 'direct' || getPrinterPrefs().mode === 'browser') ? 'ok' : 'warn',
})

interface SaleCompleteModalProps {
  order: Order
  changeDuePence: number
  tenderLabel: string
  actor: string
  /** The till already sent the receipt to the printer (auto-print setting): what happened. */
  printStatus?: ReceiptStatus
  onPrint: (order: Order) => Promise<PrintResult>
  /** Dismisses the screen and starts the next sale. */
  onNewSale: () => void
}

export default function SaleCompleteModal({ order, changeDuePence, tenderLabel, actor, printStatus, onPrint, onNewSale }: SaleCompleteModalProps) {
  const [status, setStatus] = useState<ReceiptStatus | null>(printStatus || null)
  const ref = useRef<HTMLDivElement>(null)

  // The automatic print reports back a moment later ("Receipt printed").
  useEffect(() => {
    if (printStatus) setStatus(printStatus)
  }, [printStatus])

  const sendToPrinter = async () => {
    setStatus(RECEIPT_PRINTING)
    setStatus(receiptStatus(await onPrint(order)))
  }

  // Enter starts the next sale so the cashier never has to reach for the mouse.
  // Not a held key, and not an Enter meant for a pop-up in front of this one.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || e.repeat || e.defaultPrevented || otherDialogOpen(ref.current)) return
      e.preventDefault()
      onNewSale()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onNewSale])

  const print = () => {
    recordReceiptDelivery(order.id, 'print', undefined, actor)
    void sendToPrinter()
  }

  const noReceipt = () => {
    recordReceiptDelivery(order.id, 'none', undefined, actor)
    onNewSale()
  }

  const isCash = order.payment.method === 'cash' || (order.payment.method === 'split' && changeDuePence > 0)

  return (
    <div ref={ref} role="dialog" aria-modal="true" aria-label="Sale complete" className="fixed inset-0 z-50 flex items-center [align-items:safe_center] justify-center overflow-y-auto p-4 bg-black/90 backdrop-blur-md" data-update-blocker="sale-complete">
      <div className="w-full max-w-md rounded-3xl border border-emerald-400/40 bg-[#0E291E] p-6 shadow-2xl text-white font-body text-center space-y-5">
        <div>
          <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-emerald-500 text-3xl text-ink shadow-glow">✓</div>
          <h3 className="mt-3 display text-2xl font-bold">Sale complete</h3>
          <p className="text-xs text-white/50 mt-0.5">
            Order <span className="font-mono font-bold text-[#F7CC63]">#{order.shortId}</span>
            {order.customer.buzzerNumber && <> &bull; Buzzer <span className="font-bold text-[#F7CC63]">{order.customer.buzzerNumber}</span></>}
            {' '}&bull; {tenderLabel}
          </p>
        </div>

        {isCash ? (
          <div className="rounded-2xl border border-emerald-400/40 bg-emerald-950/40 p-4">
            <p className="text-[10px] font-black uppercase tracking-[0.2em] text-emerald-300/80">Change due</p>
            <p className="font-mono text-5xl font-black text-emerald-300 mt-1">{gbp(changeDuePence)}</p>
          </div>
        ) : (
          <div className="rounded-2xl border border-white/10 bg-black/40 p-4">
            <p className="text-[10px] font-black uppercase tracking-[0.2em] text-white/50">Total charged</p>
            <p className="font-mono text-4xl font-black text-white mt-1">{gbp(order.payment.total)}</p>
            {order.payment.tip > 0 && <p className="text-[11px] text-emerald-300 mt-1">includes {gbp(order.payment.tip)} tip</p>}
          </div>
        )}

        {status ? (
          <div className="space-y-2">
            <p role="status" className={`text-xs font-bold ${status.tone === 'ok' ? 'text-emerald-300' : status.tone === 'warn' ? 'text-[#F7CC63]' : 'text-white/70'}`}>
              {status.tone === 'ok' ? '✓ ' : status.tone === 'warn' ? '⚠️ ' : ''}
              {status.text}
            </p>
            <button type="button" onClick={() => void sendToPrinter()} className="min-h-[44px] px-4 text-xs text-white/60 underline hover:text-white">
              Reprint
            </button>
          </div>
        ) : (
          <div className="space-y-2">
            <p className="text-[11px] font-bold uppercase tracking-wider text-white/50">Receipt?</p>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={print} className="rounded-xl border border-white/15 bg-white/10 py-3 text-xs font-bold text-white hover:bg-white/20">
                🖨️ Print
              </button>
              <button type="button" onClick={noReceipt} className="rounded-xl border border-white/15 bg-white/5 py-3 text-xs font-bold text-white/70 hover:bg-white/15">
                No receipt
              </button>
            </div>
          </div>
        )}

        <button
          type="button"
          onClick={onNewSale}
          className="w-full rounded-2xl bg-emerald-500 py-3.5 text-sm font-black uppercase tracking-wider text-ink shadow-glow hover:bg-emerald-400"
        >
          New sale <span className="ml-2 rounded bg-black/20 px-1.5 py-0.5 font-mono text-[10px]">↵</span>
        </button>
      </div>
    </div>
  )
}
