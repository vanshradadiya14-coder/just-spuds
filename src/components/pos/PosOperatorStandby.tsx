import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { signInWithPin, SHOP_FLOOR_ROLES } from '../../services/authStore'
import { openCustomerDisplay } from '../../services/customerDisplay'
import type { TillShift } from '../../services/tillStore'
import { playPOSTouchTone } from '../../services/printerBridge'
import { gbp } from '../../utils/format'
import { LOGO_SMALL } from '../../data/webpImages'
import FixedAmbientBackdrop from '../FixedAmbientBackdrop'
import FullscreenButton from '../FullscreenButton'
import RefreshButton from '../RefreshButton'
import SyncStatusPill from '../SyncStatusPill'
import PinPad from './PinPad'

export interface PosOperatorStandbyProps {
  tillName: string
  shift: TillShift | null
  cartItemCount: number
  cartTotalPence: number
  activeAlertsCount: number
  lockReason: string | null
  onClearLockReason: () => void
  onOpenTimeclock: () => void
  onOpenSoftwareModal: () => void
}

/**
 * Till sign-in: one PIN pad, nothing else to choose. The PIN says who you are.
 * Clock in / out is the one other everyday button; the rest is under "More".
 */
export default function PosOperatorStandby({
  tillName,
  shift,
  cartItemCount,
  cartTotalPence,
  activeAlertsCount,
  lockReason,
  onClearLockReason,
  onOpenTimeclock,
  onOpenSoftwareModal,
}: PosOperatorStandbyProps) {
  const isShiftOpen = Boolean(shift && shift.status === 'open')
  const [pin, setPin] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [moreOpen, setMoreOpen] = useState(false)
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000)
    return () => window.clearInterval(timer)
  }, [])

  const handlePin = (next: string) => {
    if (next) {
      if (error) setError(null)
      if (notice) setNotice(null)
      if (lockReason) onClearLockReason()
    }
    setPin(next)
  }

  const handleSubmit = async () => {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      const res = await signInWithPin(pin, SHOP_FLOOR_ROLES)
      if (!res.ok || !res.user) {
        setError(res.message)
        return
      }
      playPOSTouchTone('action')
      onClearLockReason()
    } finally {
      setPin('')
      setBusy(false)
    }
  }

  const message = error || notice || lockReason
  const moreItem = 'block w-full px-4 py-3.5 text-left text-sm font-bold text-white hover:bg-white/10'

  return (
    <div className="relative flex min-h-screen w-full select-none flex-col overflow-x-hidden bg-[#081A12] font-body text-slate-100 supports-[height:100dvh]:min-h-dvh">
      <FixedAmbientBackdrop variant="portal" />

      <header className="relative z-10 flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div className="flex items-center gap-3">
          <img src={LOGO_SMALL} alt="" className="h-11 w-11 rounded-full" />
          <div>
            <p className="text-base font-black text-white">Just Spuds &bull; {tillName}</p>
            <p className={`text-xs font-bold ${isShiftOpen ? 'text-emerald-300' : 'text-[#F7CC63]'}`}>{isShiftOpen ? 'Till open' : 'Till closed'}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <SyncStatusPill compact />
          <RefreshButton className="h-11 w-11 p-0" />
          <FullscreenButton className="h-11 w-11 p-0" />
          <div className="pl-1 text-right">
            <p className="font-mono text-lg font-black leading-none text-white">{now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</p>
            <p className="mt-1 text-[11px] text-slate-400">{now.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}</p>
          </div>
        </div>
      </header>

      <main className="relative z-10 flex flex-1 flex-col items-center justify-center px-4 pb-6">
        <div className="w-full max-w-sm space-y-3">
          {activeAlertsCount > 0 && (
            <p className="rounded-2xl bg-rose-600 px-4 py-3 text-center text-sm font-black text-white">
              🚨 {activeAlertsCount} new online order{activeAlertsCount > 1 ? 's' : ''} — sign in to accept
            </p>
          )}

          <section className="rounded-3xl border border-[#F5C044]/30 bg-[#0E291E]/95 p-5 shadow-2xl">
            <h1 className="mb-3 text-center text-xl font-black text-white">Enter your PIN</h1>
            {message && (
              <p role="alert" className={`mb-3 rounded-xl px-3 py-2.5 text-center text-xs font-bold ${error ? 'bg-rose-500/15 text-rose-200' : 'bg-white/5 text-[#EFE0B0]'}`}>
                {message}
              </p>
            )}
            <PinPad
              label="Operator PIN"
              value={pin}
              onChange={handlePin}
              onSubmit={() => void handleSubmit()}
              busy={busy}
              submitLabel={cartItemCount > 0 ? `Sign in — sale of ${gbp(cartTotalPence)} waiting` : 'Sign in'}
            />
          </section>

          <div className="relative grid grid-cols-2 gap-2">
            <button type="button" onClick={onOpenTimeclock} className="rounded-2xl border border-white/15 bg-white/5 py-3.5 text-sm font-bold text-white hover:bg-white/15">
              Clock in / out
            </button>
            <button
              type="button"
              onClick={() => setMoreOpen((o) => !o)}
              aria-expanded={moreOpen}
              className="rounded-2xl border border-white/15 bg-white/5 py-3.5 text-sm font-bold text-white hover:bg-white/15"
            >
              More
            </button>
            {moreOpen && (
              <div className="absolute bottom-full right-0 z-20 mb-2 w-60 divide-y divide-white/10 overflow-hidden rounded-2xl border border-white/15 bg-[#163829] shadow-2xl">
                <Link to="/staff" className={moreItem}>
                  Kitchen screen
                </Link>
                <button
                  type="button"
                  className={moreItem}
                  onClick={() => {
                    setMoreOpen(false)
                    void openCustomerDisplay().then((r) => setNotice(r.message))
                  }}
                >
                  Customer screen
                </button>
                <Link to="/admin" className={moreItem}>
                  Back office
                </Link>
                <button
                  type="button"
                  className={moreItem}
                  onClick={() => {
                    setMoreOpen(false)
                    onOpenSoftwareModal()
                  }}
                >
                  Till setup
                </button>
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  )
}
