import { useMemo, useState } from 'react'
import { gbp } from '../../utils/format'
import { buildDirectory, type AttachedCustomer } from './CustomerLookupModal'

export interface PhoneOrderDetails {
  name: string
  /** Null when no number was given. */
  customer: AttachedCustomer | null
  /** ISO time, or '' for as soon as possible. */
  collectAt: string
}

const SOON_MINS = [15, 30, 45, 60]
const digitsOf = (s: string) => s.replace(/\D/g, '')
const clock = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`

/** Phone order: who is calling and when they will collect. Asked once per ticket; Skip is always there. */
export default function PhoneOrderModal({
  initial,
  onSave,
  onSkip,
  onClose,
}: {
  initial: PhoneOrderDetails
  onSave: (details: PhoneOrderDetails) => void
  /** Carry on without changing anything. */
  onSkip: () => void
  onClose: () => void
}) {
  const directory = useMemo(buildDirectory, [])
  const [phone, setPhone] = useState(initial.customer?.phone || '')
  const [name, setName] = useState(initial.name)
  const [time, setTime] = useState(() => (initial.collectAt ? clock(new Date(initial.collectAt)) : ''))

  const digits = digitsOf(phone)
  const known = digits.length >= 10 ? directory.find((c) => digitsOf(c.phone) === digits) : undefined
  const phoneOk = digits.length === 0 || digits.length >= 10

  const at = (() => {
    const m = /^(\d{2}):(\d{2})$/.exec(time)
    if (!m) return null
    const d = new Date()
    d.setHours(Number(m[1]), Number(m[2]), 0, 0)
    return d
  })()
  const gone = at !== null && at.getTime() <= Date.now()

  const save = () => {
    if (!phoneOk || gone) return
    const finalName = name.trim() || known?.name || ''
    const customer = digits.length === 0 ? null : known ? { ...known, name: finalName } : { name: finalName, phone: phone.trim(), visits: 0, lifetimeSpendPence: 0 }
    onSave({ name: finalName, customer, collectAt: at ? at.toISOString() : '' })
  }

  const field = 'h-12 w-full rounded-xl border border-white/15 bg-black/50 px-3 text-base text-white placeholder-white/30 focus:border-[#F5C044] focus:outline-none'
  const choice = (on: boolean) => `min-h-[48px] rounded-xl border text-sm font-black transition ${on ? 'border-[#F7CC63] bg-[#F5C044] text-ink' : 'border-white/15 bg-white/5 text-white hover:bg-white/15'}`

  return (
    <div className="fixed inset-0 z-[60] flex items-center [align-items:safe_center] justify-center overflow-y-auto bg-black/85 p-4 backdrop-blur-md" role="dialog" aria-modal="true" aria-label="Phone order" onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          save()
        }}
        className="w-full max-w-md space-y-4 rounded-3xl border border-[#F5C044]/40 bg-[#0E291E] p-5 text-white shadow-2xl font-body"
      >
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-lg font-black">Phone order</h3>
          <button type="button" onClick={onClose} className="grid h-11 w-11 place-items-center rounded-full text-white/60 hover:bg-white/10 hover:text-white" aria-label="Close">
            ✕
          </button>
        </div>
        <label className="block space-y-1 text-sm font-bold text-white/80">
          Phone number
          <input type="tel" autoFocus value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="07…" className={`${field} font-mono`} />
        </label>
        {!phoneOk && <p className="text-xs font-bold text-[#F7CC63]">The number looks too short.</p>}
        {known && (
          <p className="text-xs font-bold text-emerald-300">
            {known.name}: {known.visits} {known.visits === 1 ? 'visit' : 'visits'}, {gbp(known.lifetimeSpendPence)} spent
          </p>
        )}
        <label className="block space-y-1 text-sm font-bold text-white/80">
          Name
          <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder={known?.name || 'Customer name'} className={field} />
        </label>
        <div className="space-y-2">
          <p className="text-sm font-bold text-white/80">Collecting</p>
          <div className="grid grid-cols-5 gap-2">
            <button type="button" onClick={() => setTime('')} aria-pressed={!time} className={choice(!time)}>
              ASAP
            </button>
            {SOON_MINS.map((m) => {
              const t = clock(new Date(Date.now() + m * 60_000))
              return (
                <button key={m} type="button" onClick={() => setTime(t)} aria-pressed={time === t} className={choice(time === t)}>
                  +{m}
                </button>
              )
            })}
          </div>
          <label className="whitespace-nowrap flex items-center gap-3 text-sm text-white/70">
            or at
            <input type="time" value={time} onChange={(e) => setTime(e.target.value)} className={`${field} w-36 font-mono [color-scheme:dark]`} aria-label="Collection time" />
          </label>
          {gone && <p className="text-xs font-bold text-[#F7CC63]">That time has passed. Pick a later one.</p>}
        </div>
        <div className="grid grid-cols-[1fr_2fr] gap-2">
          <button type="button" onClick={onSkip} className="min-h-[52px] rounded-xl border border-white/15 text-sm font-bold text-white/80 hover:bg-white/10">
            Skip
          </button>
          <button type="submit" disabled={!phoneOk || gone} className="min-h-[52px] rounded-xl bg-[#F5C044] text-sm font-black text-ink hover:bg-[#F7CC63] disabled:opacity-40">
            Save
          </button>
        </div>
      </form>
    </div>
  )
}
