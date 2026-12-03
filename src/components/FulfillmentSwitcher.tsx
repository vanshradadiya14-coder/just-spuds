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
      <div className={cx('inline-flex items-center gap-1 rounded-full border border-[#0E291E]/15 bg-white p-1 shadow-xs', className)}>
        <button
          type="button"
          onClick={() => setFulfilment('pickup')}
          className={cx(
            'flex items-center gap-1.5 rounded-full px-3.5 py-1.5 font-editorial text-[11px] font-bold transition-all',
            fulfilment === 'pickup'
              ? 'bg-[#0E291E] text-white'
              : 'text-[#4E5C55] hover:text-[#0E291E]',
          )}
        >
          <span>Pick Up</span>
        </button>

        <button
          type="button"
          onClick={() => setFulfilment('delivery')}
          className={cx(
            'flex items-center gap-1.5 rounded-full px-3.5 py-1.5 font-editorial text-[11px] font-bold transition-all',
            fulfilment === 'delivery'
              ? 'bg-[#0E291E] text-white'
              : 'text-[#4E5C55] hover:text-[#0E291E]',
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
          'rounded-[22px] border p-1.5',
          isDark
            ? 'border-white/15 bg-white/5'
            : 'border-[#0E291E]/10 bg-white shadow-[0_8px_24px_-12px_rgba(14,41,30,0.1)]',
        )}
      >
        <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
          {/* Primary Pick Up / Delivery Switch */}
          <div className="grid grid-cols-2 gap-1.5 flex-1">
            <button
              type="button"
              onClick={() => setFulfilment('pickup')}
              className={cx(
                'flex items-center justify-center sm:justify-start gap-2.5 rounded-2xl px-3.5 py-2.5 text-left transition-all duration-300',
                fulfilment === 'pickup'
                  ? isDark
                    ? 'bg-[#F5C044] text-[#0E291E]'
                    : 'bg-[#0E291E] text-white shadow-sm'
                  : isDark
                  ? 'text-white/75 hover:bg-white/10 hover:text-white'
                  : 'text-[#4E5C55] hover:bg-[#FAF8F4] hover:text-[#0E291E]',
              )}
            >
              <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M6 7h12l-1 13a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2L6 7Z" />
                <path d="M9 9V5a3 3 0 0 1 6 0v4" />
              </svg>
              <div className="min-w-0 leading-tight">
                <p className="font-editorial text-[12px] font-bold truncate">
                  Store Pick Up
                </p>
                <p
                  className={cx(
                    'mt-0.5 font-editorial text-[11px] truncate',
                    fulfilment === 'pickup'
                      ? isDark ? 'text-[#0E291E]/75 font-semibold' : 'text-[#F5C044]'
                      : isDark ? 'text-white/65' : 'text-[#5A6560]',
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
                'flex items-center justify-center sm:justify-start gap-2.5 rounded-2xl px-3.5 py-2.5 text-left transition-all duration-300',
                fulfilment === 'delivery'
                  ? isDark
                    ? 'bg-[#F5C044] text-[#0E291E]'
                    : 'bg-[#0E291E] text-white shadow-sm'
                  : isDark
                  ? 'text-white/75 hover:bg-white/10 hover:text-white'
                  : 'text-[#4E5C55] hover:bg-[#FAF8F4] hover:text-[#0E291E]',
              )}
            >
              <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="5.5" cy="17.5" r="2.5" />
                <circle cx="18.5" cy="17.5" r="2.5" />
                <path d="M15 6h-5a2 2 0 0 0-2 2v7h10V9a3 3 0 0 0-3-3Z" />
              </svg>
              <div className="min-w-0 leading-tight">
                <p className="font-editorial text-[12px] font-bold truncate">
                  Home Delivery
                </p>
                <p
                  className={cx(
                    'mt-0.5 font-editorial text-[11px] truncate',
                    fulfilment === 'delivery'
                      ? isDark ? 'text-[#0E291E]/75 font-semibold' : 'text-[#F5C044]'
                      : isDark ? 'text-white/65' : 'text-[#5A6560]',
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
                isDark ? 'border-white/15' : 'border-[#0E291E]/10',
              )}
            >
              <div className={cx('inline-flex rounded-full p-0.5', isDark ? 'bg-white/10' : 'bg-[#F2EFE8]')}>
                <button
                  type="button"
                  onClick={() => {
                    if (isPaused) return
                    setTimingMode('asap')
                  }}
                  className={cx(
                    'rounded-full px-3.5 py-1.5 font-editorial text-[11px] font-bold transition',
                    timingMode === 'asap' && !isPaused
                      ? 'bg-white text-[#0E291E] shadow-xs'
                      : isPaused
                      ? 'opacity-40 cursor-not-allowed text-[#5A6560]'
                      : isDark
                      ? 'text-white/70 hover:text-white'
                      : 'text-[#4E5C55] hover:text-[#0E291E]',
                  )}
                >
                  ASAP
                </button>
                <button
                  type="button"
                  onClick={() => setTimingMode('scheduled')}
                  className={cx(
                    'rounded-full px-3.5 py-1.5 font-editorial text-[11px] font-bold transition',
                    timingMode === 'scheduled' || isPaused
                      ? 'bg-white text-[#0E291E] shadow-xs'
                      : isDark
                      ? 'text-white/70 hover:text-white'
                      : 'text-[#4E5C55] hover:text-[#0E291E]',
                  )}
                >
                  Schedule
                </button>
              </div>

              <span
                className={cx(
                  'font-editorial text-[12px] font-semibold whitespace-nowrap pr-1',
                  isDark ? 'text-[#F5C044]' : 'text-[#1D5C3E]',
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
            'rounded-2xl border p-4 space-y-3',
            isDark
              ? 'border-[#F5C044]/30 bg-[#163829] text-white'
              : 'border-[#0E291E]/10 bg-white text-[#0E291E] shadow-sm',
          )}
        >
          {isPaused && (
            <div className="rounded-xl border border-rose-400/30 bg-rose-950/90 p-2.5 text-xs text-rose-100">
              <strong className="text-rose-200">Kitchen paused: </strong>
              {storeStatus.pauseReason || 'Staff are catching up with orders.'} Advance pre-orders remain open.
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={cx('block font-editorial text-[10px] font-bold uppercase tracking-[0.16em] mb-1.5', isDark ? 'text-white/70' : 'text-[#4E5C55]')}>
                Day
              </label>
              <select
                value={scheduleDate}
                onChange={(e) => setScheduleDate(e.target.value)}
                className="w-full rounded-xl border border-[#0E291E]/15 bg-[#FAF8F4] px-3 py-2.5 font-editorial text-xs font-semibold text-[#0E291E] focus:border-[#1D5C3E] focus:outline-none"
              >
                {getScheduleDates(fulfilment).map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={cx('block font-editorial text-[10px] font-bold uppercase tracking-[0.16em] mb-1.5', isDark ? 'text-white/70' : 'text-[#4E5C55]')}>
                Time Slot{slots.length ? ` (${slots[0]} – ${slots[slots.length - 1]})` : ''}
              </label>
              <select
                value={scheduleTime}
                onChange={(e) => setScheduleTime(e.target.value)}
                className="w-full rounded-xl border border-[#0E291E]/15 bg-[#FAF8F4] px-3 py-2.5 font-editorial text-xs font-semibold text-[#0E291E] focus:border-[#1D5C3E] focus:outline-none"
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
