import { useEffect, useState } from 'react'
import { getOpenShiftsLive, getPastZReports, subscribeShift, type OpenShiftLive, type TillShift } from '../../../services/tillStore'
import { gbp } from '../../../utils/format'
import type { EndOfDayReport } from '../../../services/endOfDayReport'
import EndOfDayReportModal from '../../../components/EndOfDayReportSlip'
import { reportForShift } from '../../../components/EndOfDayHistory'

/**
 * Every closed till shift with its cash reconciliation, so a manager can spot
 * a drawer that keeps coming up short without pulling paper Z-reports.
 */
export default function TillShiftHistory() {
  const [open, setOpen] = useState<OpenShiftLive[]>(() => getOpenShiftsLive())
  const [past, setPast] = useState<TillShift[]>(() => getPastZReports())
  const [expanded, setExpanded] = useState<string | null>(null)
  const [viewing, setViewing] = useState<EndOfDayReport | null>(null)

  useEffect(() => {
    // Closing a shift moves it into the past list, so refresh both on any change.
    const unsubscribe = subscribeShift(() => {
      setOpen(getOpenShiftsLive())
      setPast(getPastZReports())
    })
    // "Updated 3 min ago" moves on by itself.
    const id = setInterval(() => setOpen(getOpenShiftsLive()), 60000)
    return () => {
      unsubscribe()
      clearInterval(id)
    }
  }, [])

  // Most days the till closes without a count: that says nothing about the cash.
  const counted = past.flatMap((s) => (typeof s.discrepancy === 'number' ? [s.discrepancy] : []))
  const notCounted = past.length - counted.length
  const totalVariance = counted.reduce((sum, v) => sum + v, 0)
  const shortShifts = counted.filter((v) => v < -100).length

  return (
    <div className="rounded-3xl border border-white/10 bg-[#0E291E]/70 p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="display text-lg text-white font-bold">🧾 Till Shifts &amp; Cash Reconciliation</h3>
          <p className="font-body text-[11px] text-white/50 mt-0.5">
            {past.length} closed shift{past.length === 1 ? '' : 's'}
            {past.length > 0 && counted.length === 0 && <> &bull; no drawer counts yet</>}
            {counted.length > 0 && (
              <>
                {' '}&bull; net variance{' '}
                <span className={totalVariance < 0 ? 'text-rose-300 font-bold' : 'text-emerald-300 font-bold'}>
                  {totalVariance >= 0 ? '+' : '−'}{gbp(Math.abs(totalVariance))}
                </span>
                {shortShifts > 0 && <span className="text-rose-300"> &bull; {shortShifts} short by over £1</span>}
                {notCounted > 0 && <> &bull; {notCounted} not counted</>}
              </>
            )}
          </p>
        </div>
      </div>

      {open.length > 0 && (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {open.map((o) => (
            <OpenTillCard key={o.shift.id} till={o} onViewReport={() => setViewing(reportForShift(o.shift))} />
          ))}
        </ul>
      )}

      {past.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-white/10 p-6 text-center font-body text-xs text-white/40">
          No closed shifts yet. Z-reports appear here once the till is closed at the end of a day.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left font-body text-xs">
            <thead>
              <tr className="border-b border-white/10 text-[10px] uppercase tracking-wider text-white/50">
                <th className="py-2 pr-3">Shift</th>
                <th className="py-2 pr-3">Closed</th>
                <th className="py-2 pr-3">Cashier</th>
                <th className="py-2 pr-3 text-right">Cash</th>
                <th className="py-2 pr-3 text-right">Card</th>
                <th className="py-2 pr-3 text-right">Online</th>
                <th className="py-2 pr-3 text-right">Orders</th>
                <th className="py-2 pr-3 text-right">Expected</th>
                <th className="py-2 pr-3 text-right">Counted</th>
                <th className="py-2 text-right">Variance</th>
              </tr>
            </thead>
            <tbody>
              {past.map((s) => {
                const isOpen = expanded === s.id
                return (
                  <ShiftRow
                    key={s.id}
                    shift={s}
                    variance={s.discrepancy}
                    isOpen={isOpen}
                    onToggle={() => setExpanded(isOpen ? null : s.id)}
                    onViewReport={() => setViewing(reportForShift(s))}
                  />
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      {viewing && <EndOfDayReportModal report={viewing} onClose={() => setViewing(null)} />}
    </div>
  )
}

/** "just now", "5 min ago", "3 h ago", "2 days ago" */
function ago(mins: number): string {
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins} min ago`
  if (mins < 48 * 60) return `${Math.floor(mins / 60)} h ago`
  return `${Math.floor(mins / 1440)} days ago`
}

/** A till that is open now, as it last synced: an offline till stops updating. */
function OpenTillCard({ till, onViewReport }: { till: OpenShiftLive; onViewReport: () => void }) {
  const { shift: s, takings, stale, isThisDevice, syncedMinsAgo } = till
  return (
    <li className={`rounded-2xl border p-4 font-body ${stale ? 'border-white/10 bg-white/5 text-white/50' : 'border-emerald-400/40 bg-emerald-500/10 text-white'}`}>
      <div className="flex items-center justify-between gap-2">
        <p className="min-w-0 truncate text-sm font-bold">
          {s.tillName || 'Till 1'} <span className="font-mono text-[11px] text-[#F7CC63]">#{s.shiftNumber}</span>
        </p>
        <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-black ${stale ? 'bg-white/10 text-white/60' : 'bg-emerald-500/20 text-emerald-300'}`}>
          {stale ? 'NEVER CLOSED' : 'OPEN'}
        </span>
      </div>
      <p className="mt-0.5 text-[11px] text-white/60">
        {s.openedBy}, since {new Date(s.openedAt).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
      </p>
      <p className="mt-2 font-mono text-2xl font-black">{gbp(takings)}</p>
      <p className="text-[11px] text-white/60">
        {s.inStoreOrdersCount} sale{s.inStoreOrdersCount === 1 ? '' : 's'} &bull; {gbp(s.expectedCash)} should be in the drawer
      </p>
      <div className="mt-3 flex items-center justify-between gap-2">
        <span className="text-[11px] text-white/50">{isThisDevice ? 'This device' : `Last synced ${ago(syncedMinsAgo)}`}</span>
        <button type="button" onClick={onViewReport} className="rounded-xl border border-white/20 bg-white/5 px-4 py-2.5 text-xs font-bold text-white hover:bg-white/10">
          X read
        </button>
      </div>
    </li>
  )
}

function ShiftRow({ shift: s, variance, isOpen, onToggle, onViewReport }: { shift: TillShift; variance: number | undefined; isOpen: boolean; onToggle: () => void; onViewReport: () => void }) {
  const closed = s.closedAt ? new Date(s.closedAt) : null
  const varianceClass = typeof variance !== 'number' ? 'text-white/45' : variance < -100 ? 'text-rose-300' : variance > 100 ? 'text-[#F7CC63]' : 'text-emerald-300'
  const cashMovements = s.movements.filter((m) => m.type !== 'sale_cash' && m.type !== 'open_shift' && m.type !== 'close_shift')
  return (
    <>
      <tr
        onClick={onToggle}
        className="border-b border-white/5 text-white/85 hover:bg-white/5 cursor-pointer"
        aria-expanded={isOpen}
      >
        <td className="py-2.5 pr-3 font-mono font-bold text-[#F7CC63]">#{s.shiftNumber}</td>
        <td className="py-2.5 pr-3 whitespace-nowrap">
          {closed ? closed.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }) : '—'}
          <span className="text-white/40"> {closed ? closed.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}</span>
        </td>
        <td className="py-2.5 pr-3">{s.closedBy || s.openedBy}</td>
        <td className="py-2.5 pr-3 text-right font-mono">{gbp(s.cashSalesTotal)}</td>
        <td className="py-2.5 pr-3 text-right font-mono">{gbp(s.cardSalesTotal)}</td>
        <td className="py-2.5 pr-3 text-right font-mono">{gbp(s.onlineOrdersTotal)}</td>
        <td className="py-2.5 pr-3 text-right font-mono">{s.inStoreOrdersCount + s.onlineOrdersCount}</td>
        <td className="py-2.5 pr-3 text-right font-mono">{gbp(s.expectedCash)}</td>
        <td className="py-2.5 pr-3 text-right font-mono">{typeof s.countedCash === 'number' ? gbp(s.countedCash) : '—'}</td>
        <td className={`py-2.5 text-right font-mono font-bold ${varianceClass}`}>
          {typeof variance !== 'number' ? 'not counted' : `${variance >= 0 ? '+' : '−'}${gbp(Math.abs(variance))}`}
        </td>
      </tr>
      {isOpen && (
        <tr className="border-b border-white/5 bg-black/30">
          <td colSpan={10} className="p-3">
            <div className="grid gap-3 sm:grid-cols-3 text-[11px] text-white/70">
              <div>
                <p className="text-white/40 uppercase tracking-wider text-[10px] mb-1">Float &amp; discounts</p>
                <p>Opening float {gbp(s.startingFloat)} by {s.openedBy}</p>
                <p>Discounts given {gbp(s.totalDiscountGiven)}</p>
                {(s.tipsTotal || 0) > 0 && <p>Tips taken {gbp(s.tipsTotal || 0)}</p>}
                {typeof s.countedCard === 'number' && <p>Card machine total {gbp(s.countedCard)}</p>}
                {s.notes && <p className="mt-1 italic text-white/50">“{s.notes}”</p>}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    onViewReport()
                  }}
                  className="mt-2 rounded-lg bg-[#F5C044] px-3 py-1.5 text-[11px] font-black text-ink hover:bg-[#F7CC63]"
                >
                  📄 End-of-day report
                </button>
              </div>
              <div className="sm:col-span-2">
                <p className="text-white/40 uppercase tracking-wider text-[10px] mb-1">Drawer movements ({cashMovements.length})</p>
                {cashMovements.length === 0 ? (
                  <p className="text-white/40">No pay-ins, pay-outs or no-sales.</p>
                ) : (
                  <ul className="space-y-0.5 max-h-32 overflow-y-auto">
                    {cashMovements.map((m) => (
                      <li key={m.id} className="flex justify-between gap-3">
                        <span>
                          <span className="font-mono text-white/40">{new Date(m.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>{' '}
                          {m.reason} <span className="text-white/40">— {m.staffName}</span>
                        </span>
                        <span className="font-mono">{m.amount === 0 ? '—' : gbp(m.amount)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </td>
        </tr>
      )}
    </>
  )
}
