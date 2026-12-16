import { useEffect, useState } from 'react'
import { getOpenShiftsLive, subscribeShift, type OpenShiftLive } from '../../../services/tillStore'
import { cx, gbp } from '../../../utils/format'

/** The tills that are open now, on the Overview tab. The full cards and X reads are under Reports. */
export default function OpenTillsNow({ onOpenReports }: { onOpenReports: () => void }) {
  const [tills, setTills] = useState<OpenShiftLive[]>(() => getOpenShiftsLive())
  useEffect(() => {
    const refresh = () => setTills(getOpenShiftsLive())
    const unsubscribe = subscribeShift(refresh)
    const id = setInterval(refresh, 60000)
    return () => {
      unsubscribe()
      clearInterval(id)
    }
  }, [])

  return (
    <section className="rounded-3xl border border-white/10 bg-[#0E291E]/70 p-4 sm:p-5 font-body">
      <div className="flex items-center justify-between gap-3">
        <h2 className="display text-lg text-white font-bold">🧾 Tills open now</h2>
        <button type="button" onClick={onOpenReports} className="rounded-xl border border-white/20 bg-white/5 px-4 py-2.5 text-xs font-bold text-white hover:bg-white/15">
          X read in Reports →
        </button>
      </div>
      {tills.length === 0 ? (
        <p className="mt-2 text-xs text-white/50">No till is open.</p>
      ) : (
        <ul className="mt-3 divide-y divide-white/10">
          {tills.map(({ shift: s, takings, stale, isThisDevice, syncedMinsAgo }) => (
            <li key={s.id} className={cx('flex flex-wrap items-center justify-between gap-x-6 gap-y-1 py-2.5 text-xs', stale ? 'text-white/40' : 'text-white')}>
              <span className="min-w-0">
                <span className="text-sm font-bold">{s.tillName || 'Till 1'}</span>{' '}
                <span className="text-white/60">
                  {s.openedBy}, since {new Date(s.openedAt).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                </span>
                <span className="block text-[11px] text-white/50">
                  {stale ? 'Never closed. ' : ''}
                  {isThisDevice ? 'This device' : syncedMinsAgo < 1 ? 'Synced just now' : syncedMinsAgo < 120 ? `Last synced ${syncedMinsAgo} min ago` : `Last synced ${Math.floor(syncedMinsAgo / 60)} h ago`}
                </span>
              </span>
              <span className="text-right">
                <span className="font-mono text-lg font-black">{gbp(takings)}</span>
                <span className="block text-[11px] text-white/60">
                  {s.inStoreOrdersCount} sale{s.inStoreOrdersCount === 1 ? '' : 's'}, {gbp(s.expectedCash)} in the drawer
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
