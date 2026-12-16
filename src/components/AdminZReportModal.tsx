import { useEffect, useState } from 'react'
import { getBusinessDetails } from '../services/menuStore'
import { motion, AnimatePresence } from 'framer-motion'
import { gbp } from '../utils/format'
import { type ZReportData } from '../services/orderStore'
import { printZSlip, type PrintResult } from '../services/receiptPrinter'

interface AdminZReportModalProps {
  isOpen: boolean
  onClose: () => void
  report: ZReportData
}

export default function AdminZReportModal({ isOpen, onClose, report }: AdminZReportModalProps) {
  const [copied, setCopied] = useState(false)
  const [printed, setPrinted] = useState<PrintResult | null>(null)
  useEffect(() => setPrinted(null), [isOpen, report.reportNumber])

  if (!isOpen) return null

  const business = getBusinessDetails()
  const vatRegistered = report.vatRegistered ?? Boolean(business.vatNumber)
  const refunded = report.refundedOrders || []

  const handlePrint = () => void printZSlip(report).then(setPrinted)

  const handleCopySummary = () => {
    const text = `JUST SPUDS END-OF-DAY Z-REPORT #${report.reportNumber}\nDate: ${report.date}\nTakings: ${gbp(report.grandTotal)}\nCard: ${gbp(report.cardTotal)}\nApple/Google Pay, links: ${gbp(report.digitalPayTotal)}\nCash: ${gbp(report.cashTotal)}${report.otherTotal ? `\nNot recorded / no charge: ${gbp(report.otherTotal)}` : ''}${report.refundedTotal > 0 ? `\nRefunded (already taken off): ${gbp(report.refundedTotal)}` : ''}\nTips Pool: ${gbp(report.tipsTotal)}\nTotal Orders: ${report.orderCount}`
    navigator.clipboard.writeText(text)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-[200] flex items-center [align-items:safe_center] justify-center p-4 bg-black/80 backdrop-blur-md overflow-y-auto" role="dialog">
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 15 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 15 }}
          className="relative w-full max-w-lg rounded-3xl bg-[#0E291E] border border-[#F5C044]/40 p-6 text-slate-100 shadow-2xl my-auto"
        >
          {/* Header */}
          <div className="flex items-center justify-between border-b border-white/10 pb-4 mb-4">
            <div className="flex items-center gap-3">
              <span className="grid h-10 w-10 place-items-center rounded-2xl bg-[#F5C044] text-xl text-ink shadow-glow">
                🧾
              </span>
              <div>
                <h2 className="display text-lg font-bold text-white tracking-wide">
                  End-of-Day Z-Report
                </h2>
                <p className="font-body text-xs text-white/60">
                  Ref #{report.reportNumber} &bull; {report.date}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="grid h-9 w-9 place-items-center rounded-full bg-white/10 text-white/70 hover:bg-white/20 hover:text-white transition"
            >
              ✕
            </button>
          </div>

          {/* Printable Thermal Paper Slip Preview */}
          <div className="rounded-2xl bg-[#FAF8F4] text-slate-900 p-5 font-mono text-xs shadow-inner space-y-3 print:border-none print:shadow-none">
            <div className="text-center border-b border-dashed border-slate-400 pb-3">
              <h3 className="font-black text-sm uppercase tracking-wider">{business.name}</h3>
              <p className="text-[10px] text-slate-600">{business.addressLines.join(', ')}</p>
              <p className="text-[10px] text-slate-600">
                Tel: {business.phone}
                {business.vatNumber ? <> &bull; VAT # {business.vatNumber}</> : null}
              </p>
              <p className="mt-1 font-bold text-xs uppercase bg-[#0E291E] text-white px-2 py-0.5 rounded inline-block">
                OFFICIAL Z-CLOSE REPORT
              </p>
              <p className="text-[10px] text-slate-500 mt-1">Generated: {report.generatedAt}</p>
            </div>

            {/* Sales Volume Summary */}
            <div className="space-y-1 border-b border-dashed border-slate-400 pb-2.5">
              <div className="flex justify-between font-bold">
                <span>TOTAL ORDERS COMPLETED:</span>
                <span>{report.orderCount}</span>
              </div>
              <div className="flex justify-between text-slate-700">
                <span>- Home Delivery:</span>
                <span>{report.deliveryCount} ({gbp(report.deliveryRevenue)})</span>
              </div>
              <div className="flex justify-between text-slate-700">
                <span>- Store Pick Up:</span>
                <span>{report.pickupCount} ({gbp(report.pickupRevenue)})</span>
              </div>
              {report.cancelledCount > 0 && (
                <div className="flex justify-between text-rose-700">
                  <span>- Cancelled:</span>
                  <span>{report.cancelledCount}</span>
                </div>
              )}
            </div>

            {/* Where the day's orders came from */}
            {((report.byChannel || []).length > 0 || (report.awaitingPayment?.orders ?? 0) > 0) && (
              <div className="space-y-1 border-b border-dashed border-slate-400 pb-2.5">
                <div className="text-[10px] font-bold uppercase text-slate-500">Where the orders came from</div>
                {(report.byChannel || []).map((c) => (
                  <div key={c.key} className="flex justify-between text-slate-700">
                    <span>{c.label}:</span>
                    <span>
                      {c.orders} ({gbp(c.total)})
                    </span>
                  </div>
                ))}
                {(report.awaitingPayment?.orders ?? 0) > 0 && (
                  <div className="flex justify-between text-[#183D2E]">
                    <span>Still to be paid for:</span>
                    <span>
                      {report.awaitingPayment.orders} ({gbp(report.awaitingPayment.total)})
                    </span>
                  </div>
                )}
              </div>
            )}

            {/* Financial Revenue Breakdown */}
            <div className="space-y-1 border-b border-dashed border-slate-400 pb-2.5">
              <div className="flex justify-between">
                <span>Gross Food Subtotal:</span>
                <span>{gbp(report.grossFoodSubtotal)}</span>
              </div>
              <div className="flex justify-between">
                <span>Delivery Fees Collected:</span>
                <span>{gbp(report.deliveryFeesTotal)}</span>
              </div>
              <div className="flex justify-between">
                <span>Packaging / Service Fees:</span>
                <span>{gbp(report.serviceFeesTotal)}</span>
              </div>
              <div className="flex justify-between text-emerald-700">
                <span>Promotional Discounts:</span>
                <span>-{gbp(report.discountsTotal)}</span>
              </div>
              {report.tipsTotal > 0 && (
                <div className="flex justify-between">
                  <span>Tips:</span>
                  <span>{gbp(report.tipsTotal)}</span>
                </div>
              )}
              {(report.partRefundsTotal ?? 0) > 0 && (
                <div className="flex justify-between text-rose-700">
                  <span>Part refunds:</span>
                  <span>-{gbp(report.partRefundsTotal ?? 0)}</span>
                </div>
              )}
              <div className="flex justify-between font-black text-sm pt-1 border-t border-slate-300">
                <span>NET TOTAL TAKINGS:</span>
                <span className="text-[#0E291E]">{gbp(report.grandTotal)}</span>
              </div>
            </div>

            {/* Payment Method Reconciliation */}
            <div className="space-y-1 border-b border-dashed border-slate-400 pb-2.5">
              <div className="text-[10px] font-bold uppercase text-slate-500">Tender Reconciliation</div>
              <div className="flex justify-between">
                <span>Debit / Credit Cards:</span>
                <span>{gbp(report.cardTotal)}</span>
              </div>
              <div className="flex justify-between">
                <span>Apple / Google Pay, links:</span>
                <span>{gbp(report.digitalPayTotal)}</span>
              </div>
              <div className="flex justify-between">
                <span>Cash Register:</span>
                <span>{gbp(report.cashTotal)}</span>
              </div>
              {(report.otherTotal ?? 0) !== 0 && (
                <div className="flex justify-between">
                  <span>Not recorded / no charge:</span>
                  <span>{gbp(report.otherTotal ?? 0)}</span>
                </div>
              )}
              <div className="flex justify-between font-bold text-[#183D2E] pt-1">
                <span>Staff Gratuity / Tip Pool:</span>
                <span>{gbp(report.tipsTotal)}</span>
              </div>
            </div>

            {/* A refund shows on the day the order was paid, whenever it was given back. */}
            {report.refundedTotal > 0 && (
              <div className="space-y-1 border-b border-dashed border-slate-400 pb-2.5">
                <div className="text-[10px] font-bold uppercase text-slate-500">Refunds on this day&apos;s orders</div>
                {refunded.map((r) => (
                  <div key={r.orderId} className="flex justify-between text-slate-700">
                    <span>
                      #{r.shortId} ({r.amount >= r.total ? 'in full' : 'part'}):
                    </span>
                    <span>-{gbp(r.amount)}</span>
                  </div>
                ))}
                <div className="flex justify-between font-bold text-rose-700">
                  <span>Total refunded:</span>
                  <span>-{gbp(report.refundedTotal)}</span>
                </div>
                <p className="text-[10px] text-slate-500">Already taken off the takings above.</p>
              </div>
            )}

            {/* UK VAT / Tax Breakdown */}
            <div className="space-y-1 text-[10px] text-slate-600">
              <div className="flex justify-between font-bold text-slate-800">
                <span>VAT (from product rates):</span>
                <span>{vatRegistered ? 'Included' : 'Not VAT-registered'}</span>
              </div>
              {vatRegistered && (
                <>
                  {(report.vatBands || []).map((b) => (
                    <div key={b.rate} className="flex justify-between">
                      <span>{b.rate}% on {gbp(b.gross)}:</span>
                      <span>{gbp(b.vat)}</span>
                    </div>
                  ))}
                  <div className="flex justify-between">
                    <span>Total VAT:</span>
                    <span>{gbp(report.vatStandardAmount)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Net Sales (Excl. VAT):</span>
                    <span>{gbp(report.netSalesExVat)}</span>
                  </div>
                </>
              )}
            </div>

            <div className="text-center pt-2 text-[10px] text-slate-400">
              *** END OF Z-REPORT #{report.reportNumber} ***
            </div>
          </div>

          {/* Actions */}
          {printed && <p className={`mt-4 text-center font-body text-xs font-bold ${printed.ok ? 'text-emerald-300' : 'text-rose-300'}`}>{printed.message}</p>}
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={handleCopySummary}
              className="rounded-xl border border-white/20 bg-white/5 px-4 py-2 font-body text-xs font-bold text-white hover:bg-white/10 transition"
            >
              {copied ? '✓ Copied Summary!' : '📋 Copy Text Summary'}
            </button>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-white/20 px-4 py-2 font-body text-xs font-bold text-white hover:bg-white/10 transition"
              >
                Close
              </button>
              <button
                type="button"
                onClick={handlePrint}
                className="rounded-xl bg-[#F5C044] px-5 py-2 font-body text-xs font-black uppercase tracking-wider text-ink shadow-glow hover:bg-[#F7CC63] transition flex items-center gap-2"
              >
                <span>🖨️</span>
                <span>Print Z-Slip</span>
              </button>
            </div>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  )
}
