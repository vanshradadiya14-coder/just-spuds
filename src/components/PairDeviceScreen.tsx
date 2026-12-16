import { useEffect, useState } from 'react'
import { markStaffDevice, subscribeSyncStatus, syncNow } from '../services/cloudSync'
import { pairThisDevice } from '../services/staffAuth'
import {
  enrollThisDevice,
  getEnrolledTerminals,
  getLocalDeviceId,
  getLocalDeviceName,
  getMasterTerminalInfo,
  getThisDeviceUse,
  isTerminalEnrolled,
  setLocalDeviceName,
  setThisDeviceUse,
  type DeviceUse,
} from '../services/terminalLockStore'
import { playPOSTouchTone } from '../services/printerBridge'

const USES: { value: DeviceUse; label: string }[] = [
  { value: 'master_till', label: '🧾 Main counter till (cash drawer)' },
  { value: 'secondary_till', label: '🖥️ Second till / order screen' },
  { value: 'kds_display', label: '👨‍🍳 Kitchen screen' },
  { value: 'personal', label: '📱 Manager or driver phone / laptop' },
]

/**
 * Shown instead of the PIN pad on a device the shop hasn't paired yet. A
 * manager makes a one-time code in Admin › Staff Accounts (the very
 * first one comes from the Supabase SQL editor); typing it here gives this
 * device its own secret token, and only then can PINs be tried on it.
 */
export default function PairDeviceScreen({ portal, onDone }: { portal: 'pos' | 'admin' | 'driver'; onDone: () => void }) {
  const [code, setCode] = useState('')
  const [name, setName] = useState(() => getLocalDeviceName())
  // What it was before if it is being paired again; on the till's address it has
  // to be chosen, so a second device never becomes the main till by accident.
  const [use, setUse] = useState<DeviceUse | ''>(() => getThisDeviceUse() || (portal === 'pos' ? '' : 'personal'))
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  /** Paired, but another device is the main till: move it here? */
  const [otherMain, setOtherMain] = useState<{ name: string; pairedBy: string } | null>(null)
  /** Sales and changes still on a shop device that has lost its pairing. */
  const [waiting, setWaiting] = useState(0)

  useEffect(() => subscribeSyncStatus((s) => setWaiting(s.staffDevice ? s.pending : 0)), [])

  /** Writes down what the device is for and adds it to the shop's list of tills. */
  const finish = async (chosen: DeviceUse, pairedBy: string) => {
    // Remembered even if enrolment below can't reach the server: a kitchen
    // screen opens on the orders without a PIN, a till on its sign-in.
    setThisDeviceUse(chosen)
    const id = getLocalDeviceId()
    const listedAs = getEnrolledTerminals().find((t) => t.deviceId === id)?.stationRole
    const upToDate = isTerminalEnrolled() && listedAs === chosen && (chosen !== 'master_till' || getMasterTerminalInfo()?.id === id)
    if (chosen !== 'personal' && !upToDate) {
      const enrolled = await enrollThisDevice(`${pairedBy} (pairing code)`, getLocalDeviceName(), chosen)
      // Paired either way; a manager can finish enrolling it from the till screen.
      if (!enrolled.ok) console.warn('[pairing]', enrolled.message)
    }
    onDone()
  }

  const answerMainTill = async (moveHere: boolean) => {
    if (busy || !otherMain) return
    setBusy(true)
    try {
      await finish(moveHere ? 'master_till' : 'secondary_till', otherMain.pairedBy)
    } finally {
      setBusy(false)
    }
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (busy) return
    setError(null)
    const clean = code.replace(/[^a-z0-9]/gi, '').toUpperCase()
    if (clean.length !== 8) {
      setError('The pairing code has 8 letters and numbers, like K7QM-2XPA.')
      return
    }
    if (!use) {
      setError('Choose what this device is.')
      return
    }
    setBusy(true)
    try {
      const deviceName = name.trim() || getLocalDeviceName()
      const res = await pairThisDevice(clean, getLocalDeviceId(), deviceName)
      if (!res.ok) {
        playPOSTouchTone('numpad')
        setError(res.message)
        return
      }
      playPOSTouchTone('action')
      setLocalDeviceName(deviceName)
      // A paired device is a shop device: it fetches the private documents
      // (the till list among them) before it adds itself to that list.
      markStaffDevice()
      await syncNow().catch(() => false)
      const pairedBy = res.device.pairedBy || 'Manager'
      const main = getMasterTerminalInfo()
      if (use === 'master_till' && main && main.id !== getLocalDeviceId()) {
        setOtherMain({ name: main.name, pairedBy })
        return
      }
      await finish(use, pairedBy)
    } finally {
      setBusy(false)
    }
  }

  if (otherMain) {
    return (
      <div className="w-full max-w-sm rounded-3xl border border-[#D9A430]/30 bg-[#0E291E]/95 p-5 sm:p-6 shadow-2xl backdrop-blur-xl space-y-4 font-body text-slate-100">
        <div className="text-center">
          <div className="mx-auto mb-2 grid h-12 w-12 place-items-center rounded-2xl bg-[#F5C044] text-2xl shadow-lg ring-2 ring-[#F5C044]/50">🧾</div>
          <h1 className="text-lg sm:text-xl font-black text-white">{otherMain.name} is the main till</h1>
          <p className="mt-2 text-sm text-slate-300 leading-snug">
            Move it here? The cash drawer and the sales would then run on this device, and {otherMain.name} would stop taking sales.
          </p>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={() => void answerMainTill(false)}
          className="min-h-12 w-full rounded-2xl bg-[#F5C044] px-3 py-3 text-sm font-black text-slate-950 transition hover:bg-[#F7CC63] disabled:opacity-60"
        >
          No, this is a second till
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void answerMainTill(true)}
          className="min-h-12 w-full rounded-2xl border border-white/20 bg-white/5 px-3 py-3 text-sm font-bold text-white transition hover:bg-white/15 disabled:opacity-60"
        >
          Yes, move the main till here
        </button>
      </div>
    )
  }

  return (
    <form onSubmit={submit} className="w-full max-w-sm rounded-3xl border border-[#D9A430]/30 bg-[#0E291E]/95 p-5 sm:p-6 shadow-2xl backdrop-blur-xl space-y-3.5 font-body text-slate-100">
      <div className="text-center">
        <div className="mx-auto mb-2 grid h-12 w-12 place-items-center rounded-2xl bg-[#F5C044] text-2xl shadow-lg ring-2 ring-[#F5C044]/50">🔗</div>
        <h1 className="text-lg sm:text-xl font-black text-white uppercase tracking-wider">Pair this device</h1>
        <p className="mt-1 text-[11px] text-slate-400 leading-snug">
          Staff PINs only work on devices the shop has paired. Ask a manager for a pairing code — they make one in
          <strong className="text-slate-200"> Admin › Staff Accounts</strong>.
        </p>
      </div>

      {waiting > 0 && !busy && (
        <p role="status" className="rounded-xl border border-[#F5C044]/40 bg-[#D9A430]/15 p-3 text-center text-xs font-bold leading-snug text-[#F7CC63]">
          This device is not paired any more. {waiting} {waiting === 1 ? 'sale or change is' : 'sales or changes are'} waiting here. They
          upload once a manager pairs it again, so do not clear this browser.
        </p>
      )}

      <label className="block">
        <span className="block text-[11px] font-bold uppercase tracking-wider text-[#F7CC63] mb-1">Pairing code</span>
        <input
          value={code}
          onChange={(e) => {
            setCode(e.target.value.toUpperCase().slice(0, 9))
            setError(null)
          }}
          autoFocus
          autoComplete="one-time-code"
          autoCapitalize="characters"
          spellCheck={false}
          placeholder="XXXX-XXXX"
          aria-label="Pairing code"
          className="w-full rounded-xl border border-[#F5C044]/40 bg-black/60 px-3 py-2.5 text-center font-mono text-xl tracking-[0.3em] text-white placeholder:text-slate-600 focus:border-[#F5C044] focus:outline-none"
        />
      </label>

      <label className="block">
        <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">Name for this device</span>
        <input
          value={name}
          onChange={(e) => setName(e.target.value.slice(0, 60))}
          placeholder="e.g. Front counter till"
          className="w-full rounded-xl border border-white/15 bg-black/50 px-3 py-2 text-sm text-white focus:border-[#F5C044] focus:outline-none"
        />
      </label>

      {portal === 'pos' && (
        <label className="block">
          <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">What is it?</span>
          <select
            value={use}
            onChange={(e) => {
              setUse(e.target.value as DeviceUse)
              setError(null)
            }}
            className="w-full rounded-xl border border-white/15 bg-black/50 px-3 py-2.5 text-sm text-white focus:border-[#F5C044] focus:outline-none"
          >
            <option value="" disabled>
              Choose…
            </option>
            {USES.map((u) => (
              <option key={u.value} value={u.value}>
                {u.label}
              </option>
            ))}
          </select>
        </label>
      )}

      {error && (
        <p role="alert" className="rounded-xl border border-rose-500/40 bg-rose-950/60 p-2.5 text-center text-xs font-bold text-rose-200">
          {error}
        </p>
      )}

      <button
        type="submit"
        disabled={busy}
        className="w-full rounded-2xl bg-[#F5C044] py-3 text-xs font-black uppercase tracking-wider text-slate-950 shadow-glow hover:bg-[#F7CC63] transition disabled:opacity-60"
      >
        {busy ? 'Pairing…' : 'Pair device →'}
      </button>
      <p className="text-center text-[10px] text-slate-500">Each code works once and runs out after 15 minutes.</p>
    </form>
  )
}
