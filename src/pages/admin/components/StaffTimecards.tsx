import { useEffect, useMemo, useState } from 'react'
import {
  closeTimecard,
  formatDuration,
  getTimecardsBetween,
  getTimeclockEntries,
  needsFinishTime,
  subscribeTimeclock,
  workedMs,
  type TimeclockEntry,
} from '../../../services/timeclockStore'
import { getConfiguredHours } from '../../../services/menuStore'

type Range = 'today' | 'week' | 'lastWeek' | 'month' | 'lastMonth'

const RANGES: { id: Range; label: string }[] = [
  { id: 'today', label: 'Today' },
  { id: 'week', label: 'This week' },
  { id: 'lastWeek', label: 'Last week' },
  { id: 'month', label: 'This month' },
  { id: 'lastMonth', label: 'Last month' },
]

/** Local midnights: from the first day up to (not including) the day after the last. Weeks start on Monday. */
function rangeDates(range: Range, now = new Date()): { from: Date; to: Date } {
  const y = now.getFullYear()
  const m = now.getMonth()
  const d = now.getDate()
  const monday = d - ((now.getDay() + 6) % 7)
  if (range === 'today') return { from: new Date(y, m, d), to: new Date(y, m, d + 1) }
  if (range === 'week') return { from: new Date(y, m, monday), to: new Date(y, m, monday + 7) }
  if (range === 'lastWeek') return { from: new Date(y, m, monday - 7), to: new Date(y, m, monday) }
  if (range === 'month') return { from: new Date(y, m, 1), to: new Date(y, m + 1, 1) }
  return { from: new Date(y, m - 1, 1), to: new Date(y, m, 1) }
}

const cardsIn = (range: Range) => {
  const { from, to } = rangeDates(range)
  return getTimecardsBetween(from, to)
}

const rangeText = (range: Range) => {
  const { from, to } = rangeDates(range)
  const last = new Date(to.getFullYear(), to.getMonth(), to.getDate() - 1)
  const text = (x: Date) => x.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
  return range === 'today' ? text(from) : `${text(from)} to ${text(last)}`
}

const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short' })

const pad = (n: number) => String(n).padStart(2, '0')
const dateInput = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const timeInput = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`

/** The saved finish time, else the shop's closing time that day, else now. */
function suggestedFinish(e: TimeclockEntry): Date {
  if (e.clockOut) return new Date(e.clockOut)
  const start = new Date(e.clockIn)
  const closing = new Date(start)
  closing.setHours(0, Math.round(getConfiguredHours(start).closeHour * 60), 0, 0)
  return closing.getTime() > start.getTime() && closing.getTime() < Date.now() ? closing : new Date()
}

/** Hours if they finished then. Breaks stop with the shift, as they do when it is saved. */
function hoursUntil(e: TimeclockEntry, finish: Date): number {
  const at = finish.getTime()
  const end = finish.toISOString()
  const breaks = e.breaks.filter((b) => new Date(b.start).getTime() < at).map((b) => (b.end && new Date(b.end).getTime() <= at ? b : { ...b, end }))
  return workedMs({ ...e, clockOut: end, breaks })
}

/** When someone really finished: a forgotten clock-out, or a wrong one. */
function FinishTimeDialog({ entry, actor, onClose }: { entry: TimeclockEntry; actor: string; onClose: () => void }) {
  const [initial] = useState(() => suggestedFinish(entry))
  const [date, setDate] = useState(() => dateInput(initial))
  const [clock, setClock] = useState(() => timeInput(initial))
  const [error, setError] = useState<string | null>(null)
  const finish = new Date(`${date}T${clock}`)
  const usable = !Number.isNaN(finish.getTime()) && finish.getTime() > new Date(entry.clockIn).getTime()
  const field = 'mt-1 w-full rounded-xl border border-white/15 bg-black/50 px-3 py-3 text-base text-white [color-scheme:dark] focus:border-[#F5C044] focus:outline-none'

  const save = () => {
    const res = closeTimecard(entry.id, Number.isNaN(finish.getTime()) ? '' : finish.toISOString(), actor)
    if (res.ok) onClose()
    else setError(res.message)
  }

  return (
    <div className="fixed inset-0 z-[120] flex items-center [align-items:safe_center] justify-center overflow-y-auto bg-black/85 p-4" role="dialog" aria-modal="true" aria-label="Finish time">
      <div className="w-full max-w-sm space-y-4 rounded-3xl border border-white/15 bg-[#0E291E] p-5 font-body text-white shadow-2xl">
        <div>
          <h3 className="text-base font-black">When did {entry.staffName} finish?</h3>
          <p className="mt-0.5 text-xs text-white/60">
            Clocked in {day(entry.clockIn)} at {time(entry.clockIn)}
          </p>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <label className="text-xs font-bold text-white/70">
            Date
            <input type="date" value={date} min={dateInput(new Date(entry.clockIn))} max={dateInput(new Date())} onChange={(e) => setDate(e.target.value)} className={field} />
          </label>
          <label className="text-xs font-bold text-white/70">
            Time
            <input type="time" value={clock} onChange={(e) => setClock(e.target.value)} className={field} />
          </label>
        </div>
        <p className="rounded-xl bg-black/30 p-3 text-center text-sm">
          Hours worked: <span className="font-mono font-black text-[#F7CC63]">{usable ? formatDuration(hoursUntil(entry, finish)) : '—'}</span>
        </p>
        {error && <p className="text-xs font-bold text-rose-300" role="alert">{error}</p>}
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={onClose} className="rounded-xl border border-white/15 py-3 text-sm font-bold text-white/80 hover:bg-white/10">
            Cancel
          </button>
          <button type="button" onClick={save} className="rounded-xl bg-[#F5C044] py-3 text-sm font-black text-ink hover:bg-[#F7CC63]">
            Save
          </button>
        </div>
      </div>
    </div>
  )
}

/**
 * Timecards punched on the till. Totals per person for payroll, plus a way to
 * enter the real finish time when someone forgot to clock out.
 */
export default function StaffTimecards({ actor }: { actor: string }) {
  const [range, setRange] = useState<Range>('week')
  const [entries, setEntries] = useState<TimeclockEntry[]>(() => cardsIn('week'))
  const [forgotten, setForgotten] = useState<TimeclockEntry[]>([])
  const [editing, setEditing] = useState<TimeclockEntry | null>(null)
  const [tick, setTick] = useState(0)

  useEffect(
    () =>
      subscribeTimeclock((all) => {
        setEntries(cardsIn(range))
        setForgotten(all.filter((e) => needsFinishTime(e)))
      }),
    [range],
  )
  useEffect(() => setForgotten(getTimeclockEntries().filter((e) => needsFinishTime(e))), [tick])
  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 60000)
    return () => clearInterval(id)
  }, [])

  const perPerson = useMemo(() => {
    const m = new Map<string, { id: string; name: string; role: string; ms: number; shifts: number; open: boolean; unfinished: number }>()
    for (const e of entries) {
      const cur = m.get(e.staffId) || { id: e.staffId, name: e.staffName, role: e.role, ms: 0, shifts: 0, open: false, unfinished: 0 }
      cur.shifts += 1
      // Nobody knows these hours yet: counting up to now would pay for a night at home.
      if (needsFinishTime(e)) cur.unfinished += 1
      else {
        cur.ms += workedMs(e)
        cur.open = cur.open || !e.clockOut
      }
      m.set(e.staffId, cur)
    }
    return [...m.values()].sort((a, b) => b.ms - a.ms)
    // `tick`: the hours of people on the clock grow by the minute.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entries, tick])

  const totalMs = perPerson.reduce((sum, p) => sum + p.ms, 0)

  return (
    <div className="rounded-3xl border border-white/10 bg-white/5 p-4 sm:p-6 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/10 pb-4">
        <div>
          <h2 className="display text-xl text-white font-bold">⏱️ Timecards</h2>
          <p className="font-body text-xs text-white/60">
            {rangeText(range)} &bull; {formatDuration(totalMs)} across {entries.length} {entries.length === 1 ? 'shift' : 'shifts'}
          </p>
        </div>
        <div className="flex flex-wrap rounded-xl bg-white/5 p-1 border border-white/10 text-xs">
          {RANGES.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => setRange(r.id)}
              className={`px-3 py-2 rounded-lg font-bold transition ${range === r.id ? 'bg-[#F5C044] text-ink' : 'text-white/60 hover:text-white'}`}
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>

      {forgotten.length > 0 && (
        <div className="rounded-2xl border border-[#F5C044]/40 bg-[#D9A430]/10 p-3 font-body">
          <p className="text-sm font-bold text-[#F7CC63]">Did not clock out. These hours are not in any total until you enter the finish time.</p>
          <ul className="mt-2 space-y-2">
            {forgotten.map((e) => (
              <li key={e.id} className="flex items-center justify-between gap-3 text-sm text-white">
                <span className="min-w-0">
                  <span className="font-bold">{e.staffName}</span> <span className="text-white/60">clocked in {day(e.clockIn)} at {time(e.clockIn)}</span>
                </span>
                <button type="button" onClick={() => setEditing(e)} className="shrink-0 rounded-xl bg-[#F5C044] px-4 py-2.5 text-xs font-black text-ink hover:bg-[#F7CC63]">
                  Enter finish time
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {entries.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-white/10 p-6 text-center font-body text-xs text-white/40">
          Nobody has clocked in for this period. Staff punch in from the till PIN screen (⏱️ Clock in / out).
        </p>
      ) : (
        <div className="grid gap-4 lg:grid-cols-5">
          <ul className="lg:col-span-2 space-y-2">
            {perPerson.map((p) => (
              <li key={p.id} className="rounded-2xl border border-white/10 bg-black/30 p-3 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-bold text-white truncate">
                    {p.name}
                    {p.open && <span className="ml-2 rounded-full bg-emerald-500/20 px-2 py-0.5 text-[9px] font-black text-emerald-300">ON CLOCK</span>}
                  </p>
                  <p className="text-[10px] uppercase tracking-wider text-white/40">{p.role.replace(/_/g, ' ')} &bull; {p.shifts} {p.shifts === 1 ? 'shift' : 'shifts'}</p>
                  {p.unfinished > 0 && <p className="text-[11px] font-bold text-[#F7CC63]">{p.unfinished} without a finish time, not counted</p>}
                </div>
                <span className="font-mono text-lg font-black text-[#F7CC63] shrink-0">{formatDuration(p.ms)}</span>
              </li>
            ))}
          </ul>

          <div className="lg:col-span-3 overflow-x-auto">
            <table className="w-full text-left font-body text-xs">
              <thead>
                <tr className="border-b border-white/10 text-[10px] uppercase tracking-wider text-white/50">
                  <th className="py-2 pr-3">Day</th>
                  <th className="py-2 pr-3">Staff</th>
                  <th className="py-2 pr-3">In</th>
                  <th className="py-2 pr-3">Out</th>
                  <th className="py-2 pr-3 text-right">Breaks</th>
                  <th className="py-2 pr-3 text-right">Worked</th>
                  <th className="py-2">
                    <span className="sr-only">Change</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {entries.map((e) => {
                  const unfinished = needsFinishTime(e)
                  const otherDay = e.clockOut && day(e.clockOut) !== day(e.clockIn)
                  const breakMs = e.breaks.reduce((s, b) => s + (new Date(b.end || Date.now()).getTime() - new Date(b.start).getTime()), 0)
                  return (
                    <tr key={e.id} className="border-b border-white/5 text-white/85">
                      <td className="py-2 pr-3 whitespace-nowrap">{day(e.clockIn)}</td>
                      <td className="py-2 pr-3">{e.staffName}</td>
                      <td className="py-2 pr-3 font-mono">{time(e.clockIn)}</td>
                      <td className="py-2 pr-3 font-mono">
                        {e.clockOut ? (
                          <>
                            {time(e.clockOut)}
                            {otherDay && <span className="block text-[10px] text-white/50">{day(e.clockOut)}</span>}
                          </>
                        ) : unfinished ? (
                          <span className="font-body font-bold text-[#F7CC63]">needs finish time</span>
                        ) : (
                          <span className="font-body text-emerald-300">on the clock</span>
                        )}
                      </td>
                      <td className="py-2 pr-3 text-right font-mono text-white/50">{breakMs > 0 && !unfinished ? formatDuration(breakMs) : '—'}</td>
                      <td className="py-2 pr-3 text-right font-mono font-bold">{unfinished ? '—' : formatDuration(workedMs(e))}</td>
                      <td className="py-1 text-right">
                        <button type="button" onClick={() => setEditing(e)} className="whitespace-nowrap rounded-lg border border-white/15 px-3 py-2 text-[11px] font-bold text-white/80 hover:bg-white/10">
                          {e.clockOut ? 'Edit' : 'Set finish'}
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {editing && <FinishTimeDialog entry={editing} actor={actor} onClose={() => setEditing(null)} />}
    </div>
  )
}
