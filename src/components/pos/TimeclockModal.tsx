import { useEffect, useState } from 'react'
import PinPad from './PinPad'
import { verifyPinAsync, type AuthUser } from '../../services/authStore'
import {
  clockIn,
  clockOut,
  endBreak,
  formatDuration,
  getActiveTimeclockEntry,
  isOnBreak,
  needsFinishTime,
  startBreak,
  subscribeTimeclock,
  workedMs,
  type TimeclockEntry,
} from '../../services/timeclockStore'

interface TimeclockModalProps {
  onClose: () => void
  /** When a user is already signed in to the till, skip the PIN step. */
  user?: AuthUser | null
}

/**
 * Punch clock. From the PIN gate it identifies staff by PIN without opening the
 * register (a kitchen porter can clock in on the till without a cashier session);
 * from inside the till it acts on the signed-in cashier.
 */
export default function TimeclockModal({ onClose, user }: TimeclockModalProps) {
  const [pin, setPin] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [who, setWho] = useState<AuthUser | null>(user ?? null)
  const [entry, setEntry] = useState<TimeclockEntry | undefined>(() => (user ? getActiveTimeclockEntry(user.id) : undefined))
  const [tick, setTick] = useState(0)

  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 30000)
    return () => clearInterval(id)
  }, [])

  useEffect(() => {
    if (!who) return
    return subscribeTimeclock(() => setEntry(getActiveTimeclockEntry(who.id)))
  }, [who])

  const identify = async () => {
    // Counts towards the PIN lockout like every other prompt — the time clock must
    // not be a way to try PINs without limit.
    const typed = pin
    setPin('')
    const res = await verifyPinAsync(typed)
    if (!res.ok) {
      setError(res.message)
      return
    }
    const found = res.user
    setWho(found)
    setEntry(getActiveTimeclockEntry(found.id))
    setError(null)
  }

  // A clock-out they forgot: it is not today's shift, so they can clock in again.
  const forgotten = entry && needsFinishTime(entry) ? entry : undefined
  const onShift = forgotten ? undefined : entry
  const onBreak = isOnBreak(onShift)
  void tick

  return (
    <div className="fixed inset-0 z-50 flex items-center [align-items:safe_center] justify-center overflow-y-auto p-4 bg-black/85 backdrop-blur-md" role="dialog" aria-modal="true" aria-label="Time clock">
      <div className="w-full max-w-sm rounded-3xl border border-white/20 bg-[#0E291E] p-5 shadow-2xl space-y-4 text-white font-body">
        <div className="flex items-center justify-between border-b border-white/10 pb-2">
          <h3 className="font-bold text-sm text-white">⏱️ Time Clock</h3>
          <button type="button" onClick={onClose} className="text-white/60 hover:text-white" aria-label="Close time clock">
            ✕
          </button>
        </div>

        {!who ? (
          <div className="space-y-3">
            <p className="text-center text-sm text-white/70">Enter your PIN to clock in or out.</p>
            {error && <p role="alert" className="text-center text-xs font-bold text-rose-300">{error}</p>}
            <PinPad label="Staff PIN" value={pin} onChange={setPin} onSubmit={() => void identify()} submitLabel="Continue" />
          </div>
        ) : (
          <div className="space-y-3">
            <div className="rounded-2xl border border-white/10 bg-black/40 p-3">
              <p className="text-sm font-bold text-white">{who.name}</p>
              <p className="text-[10px] uppercase tracking-wider text-white/40">{who.role.replace(/_/g, ' ')}</p>
              {onShift ? (
                <p className="mt-2 text-xs text-emerald-300">
                  On the clock since {new Date(onShift.clockIn).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} &bull;{' '}
                  <span className="font-mono font-bold">{formatDuration(workedMs(onShift))}</span> worked
                  {onBreak && <span className="ml-2 rounded-full bg-[#F5C044]/20 px-2 py-0.5 text-[10px] font-bold text-[#F7CC63]">ON BREAK</span>}
                </p>
              ) : (
                <p className="mt-2 text-xs text-white/50">Not clocked in.</p>
              )}
            </div>
            {forgotten && (
              <p role="alert" className="rounded-xl border border-[#F5C044]/50 bg-[#163829] p-3 text-xs font-bold text-white">
                You did not clock out on {new Date(forgotten.clockIn).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}. Tell a manager when you finished. You can clock in for today.
              </p>
            )}

            {!onShift ? (
              <button
                type="button"
                onClick={() => {
                  clockIn(who)
                  setEntry(getActiveTimeclockEntry(who.id))
                }}
                className="w-full rounded-xl bg-emerald-500 py-3.5 text-sm font-black uppercase tracking-wider text-ink hover:bg-emerald-400"
              >
                Clock in
              </button>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => (onBreak ? endBreak(who.id) : startBreak(who.id))}
                  className="rounded-xl border border-[#F5C044]/40 bg-[#D9A430]/10 py-3 text-xs font-black uppercase tracking-wider text-[#F7CC63] hover:bg-[#F5C044] hover:text-ink"
                >
                  {onBreak ? 'End break' : 'Start break'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    clockOut(who.id)
                    setEntry(undefined)
                  }}
                  className="rounded-xl bg-rose-500 py-3 text-xs font-black uppercase tracking-wider text-white hover:bg-rose-400"
                >
                  Clock out
                </button>
              </div>
            )}

            {!user && (
              <button type="button" onClick={() => { setWho(null); setPin('') }} className="w-full text-[11px] text-white/50 hover:text-white">
                ← Different person
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
