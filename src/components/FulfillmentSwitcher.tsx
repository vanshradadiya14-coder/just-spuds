import { useCart } from '../hooks/useCart'
import { cx } from '../utils/format'
import { getScheduleDates, getScheduleTimes } from '../utils/scheduling'

interface FulfillmentSwitcherProps {
  variant?: 'compact' | 'expanded' | 'card'
  className?: string
  showTiming?: boolean
  tone?: 'light' | 'dark'
}

export default function FulfillmentSwitcher({
  variant = 'expanded',
  className = '',
  showTiming = true,
  tone = 'light',
}: FulfillmentSwitcherProps) {
  const {
    fulfilment,
    setFulfilment,
    freeDeliveryThreshold,
    timingMode,
    setTimingMode,
    scheduleDate,
    setScheduleDate,
    scheduleTime,
    setScheduleTime,
    formattedScheduledTime,
    storeStatus,
    kitchenPause,
  } = useCart()

  const slots = getScheduleTimes(scheduleDate, fulfilment)
  const isPaused = storeStatus.isKitchenPaused || kitchenPause.isPaused
  const isDark = tone === 'dark'

  if (variant === 'compact') {
    return (
      <div className={cx('inline-flex items-center gap-1 rounded-full border border-[#14110F]/15 bg-white p-1 shadow-xs', className)}>
        <button
          type="button"
          onClick={() => setFulfilment('pickup')}
          className={cx(
            'flex items-center gap-1.5 rounded-full px-3.5 py-1.5 font-body text-[11px] font-semibold transition-all',
            fulfilment === 'pickup'
              ? 'bg-[#14110F] text-white'
              : 'text-[#63564C] hover:text-[#14110F]',
          )}
        >
          <span>Pick Up</span>
        </button>

        <button
          type="button"
          onClick={() => setFulfilment('delivery')}
          className={cx(
            'flex items-center gap-1.5 rounded-full px-3.5 py-1.5 font-body text-[11px] font-semibold transition-all',
            fulfilment === 'delivery'
              ? 'bg-[#14110F] text-white'
              : 'text-[#63564C] hover:text-[#14110F]',
          )}
        >
          <span>Delivery</span>
        </button>
      </div>
    )
  }

  return (
    <div className={cx('w-full space-y-2.5', className)}>
      <div
        className={cx(
          'rounded-2xl border p-1.5',
          isDark
            ? 'border-white/15 bg-white/[0.04]'
            : 'border-[#14110F]/10 bg-white shadow-[0_2px_10px_-4px_rgba(20,17,15,0.06)]',
        )}
      >
        <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
          {/* Primary Pick Up / Delivery Switch */}
          <div className="grid grid-cols-2 gap-1.5 flex-1">
            <button
              type="button"
              onClick={() => setFulfilment('pickup')}
              className={cx(
                'flex items-center justify-center sm:justify-start gap-2.5 rounded-xl px-3.5 py-2.5 text-left transition-all duration-300',
                fulfilment === 'pickup'
                  ? isDark
                    ? 'bg-amber-400 text-[#14110F]'
                    : 'bg-[#14110F] text-white shadow-sm'
                  : isDark
                  ? 'text-white/65 hover:bg-white/[0.06] hover:text-white'
                  : 'text-[#63564C] hover:bg-[#FAF6F0] hover:text-[#14110F]',
              )}
            >
              <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M6 7h12l-1 13a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2L6 7Z" />
                <path d="M9 9V5a3 3 0 0 1 6 0v4" />
              </svg>
              <div className="min-w-0 leading-tight">
                <p className="font-body text-[11px] font-bold uppercase tracking-[0.12em] truncate">
                  Store Pick Up
                </p>
                <p
                  className={cx(
                    'mt-0.5 text-[10px] truncate',
                    fulfilment === 'pickup'
                      ? isDark ? 'text-[#14110F]/70' : 'text-amber-300'
                      : isDark ? 'text-white/60' : 'text-[#6B5E53]',
                  )}
                >
                  Ready in ~15 mins
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setFulfilment('delivery')}
              className={cx(
                'flex items-center justify-center sm:justify-start gap-2.5 rounded-xl px-3.5 py-2.5 text-left transition-all duration-300',
                fulfilment === 'delivery'
                  ? isDark
                    ? 'bg-amber-400 text-[#14110F]'
                    : 'bg-[#14110F] text-white shadow-sm'
                  : isDark
                  ? 'text-white/65 hover:bg-white/[0.06] hover:text-white'
                  : 'text-[#63564C] hover:bg-[#FAF6F0] hover:text-[#14110F]',
              )}
            >
              <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="5.5" cy="17.5" r="2.5" />
                <circle cx="18.5" cy="17.5" r="2.5" />
                <path d="M15 6h-5a2 2 0 0 0-2 2v7h10V9a3 3 0 0 0-3-3Z" />
              </svg>
              <div className="min-w-0 leading-tight">
                <p className="font-body text-[11px] font-bold uppercase tracking-[0.12em] truncate">
                  Home Delivery
                </p>
                <p
                  className={cx(
                    'mt-0.5 text-[10px] truncate',
                    fulfilment === 'delivery'
                      ? isDark ? 'text-[#14110F]/70' : 'text-amber-300'
                      : isDark ? 'text-white/60' : 'text-[#6B5E53]',
                  )}
                >
                  25–35m · Free £{(freeDeliveryThreshold / 100).toFixed(0)}+
                </p>
              </div>
            </button>
          </div>

          {/* Inline Timing Mode Selector */}
          {showTiming && (
            <div
              className={cx(
                'flex items-center justify-between gap-2.5 border-t pt-2 px-1 md:border-t-0 md:border-l md:pt-0 md:pl-3',
                isDark ? 'border-white/10' : 'border-[#14110F]/10',
              )}
            >
              <div className={cx('inline-flex rounded-xl p-0.5', isDark ? 'bg-white/[0.06]' : 'bg-[#FAF6F0]')}>
                <button
                  type="button"
                  onClick={() => {
                    if (isPaused) return
                    setTimingMode('asap')
                  }}
                  className={cx(
                    'rounded-lg px-3 py-1.5 font-body text-[10px] font-semibold uppercase tracking-[0.12em] transition',
                    timingMode === 'asap' && !isPaused
                      ? isDark
                        ? 'bg-white text-[#14110F]'
                        : 'bg-white text-[#14110F] shadow-xs'
                      : isPaused
                      ? 'opacity-40 cursor-not-allowed text-[#6B5E53]'
                      : isDark
                      ? 'text-white/60 hover:text-white'
                      : 'text-[#786B60] hover:text-[#14110F]',
                  )}
                >
                  ASAP
                </button>
                <button
                  type="button"
                  onClick={() => setTimingMode('scheduled')}
                  className={cx(
                    'rounded-lg px-3 py-1.5 font-body text-[10px] font-semibold uppercase tracking-[0.12em] transition',
                    timingMode === 'scheduled' || isPaused
                      ? isDark
                        ? 'bg-white text-[#14110F]'
                        : 'bg-white text-[#14110F] shadow-xs'
                      : isDark
                      ? 'text-white/60 hover:text-white'
                      : 'text-[#786B60] hover:text-[#14110F]',
                  )}
                >
                  Schedule
                </button>
              </div>

              <span
                className={cx(
                  'font-body text-[11px] font-medium whitespace-nowrap',
                  isDark ? 'text-amber-300' : 'text-[#63564C]',
                )}
              >
                {formattedScheduledTime}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Expanded Scheduling Picker Tray */}
      {showTiming && (timingMode === 'scheduled' || isPaused) && (
        <div
          className={cx(
            'rounded-2xl border p-3.5 space-y-3',
            isDark
              ? 'border-amber-400/25 bg-amber-400/[0.06] text-white'
              : 'border-amber-500/25 bg-[#FFFDF9] text-[#14110F]',
          )}
        >
          {isPaused && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-950/80 p-2.5 text-xs text-rose-100">
              <strong className="text-rose-300">Kitchen paused: </strong>
              {storeStatus.pauseReason || 'Staff are catching up with orders.'} Advance pre-orders remain open.
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className={cx('block font-body text-[10px] font-semibold uppercase tracking-[0.16em] mb-1', isDark ? 'text-white/55' : 'text-[#786B60]')}>
                Day
              </label>
              <select
                value={scheduleDate}
                onChange={(e) => setScheduleDate(e.target.value)}
                className="w-full rounded-xl border border-[#14110F]/15 bg-white px-3 py-2 font-body text-xs font-semibold text-[#14110F] focus:border-amber-600 focus:outline-none"
              >
                {getScheduleDates(fulfilment).map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={cx('block font-body text-[10px] font-semibold uppercase tracking-[0.16em] mb-1', isDark ? 'text-white/55' : 'text-[#786B60]')}>
                Time Slot{slots.length ? ` (${slots[0]} – ${slots[slots.length - 1]})` : ''}
              </label>
              <select
                value={scheduleTime}
                onChange={(e) => setScheduleTime(e.target.value)}
                className="w-full rounded-xl border border-[#14110F]/15 bg-white px-3 py-2 font-body text-xs font-semibold text-[#14110F] focus:border-amber-600 focus:outline-none"
              >
                {slots.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
