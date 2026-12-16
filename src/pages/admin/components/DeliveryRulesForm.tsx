import { useEffect, useRef, useState } from 'react'
import { getDeliverySettings, saveDeliverySettings, type StoreDeliverySettings } from '../../../services/deliverySettingsStore'
import { logAuditEvent } from '../../../services/auditStore'
import { cx, gbp } from '../../../utils/format'
import { deliveryFormFrom, parseNumber, parsePounds, readDeliveryForm, reseedDeliveryForm, type DeliveryForm } from './adminForms'

const card = 'rounded-2xl border border-white/10 bg-white/5 p-5 space-y-3.5'
const heading = 'block font-body text-xs font-bold uppercase tracking-wider text-[#F7CC63]'
const bigInput = 'rounded-xl border border-[#F5C044]/40 bg-black/50 px-4 py-3 font-mono text-2xl font-bold text-white focus:border-[#F5C044] focus:outline-none'
const textInput = 'w-full rounded-xl border border-white/20 bg-white/10 px-3.5 py-2.5 font-body text-sm text-white focus:border-[#F5C044] focus:outline-none'

/** Delivery charge, free delivery, minimum order, distance, and what customers read while ordering is off. */
export default function DeliveryRulesForm({ settings, actor }: { settings: StoreDeliverySettings; actor: string }) {
  const [form, setForm] = useState<DeliveryForm>(() => deliveryFormFrom(settings))
  const seeded = useRef<DeliveryForm>(form)
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null)

  // Another device saved new settings: keep what is being typed here, refresh the rest.
  useEffect(() => {
    const before = seeded.current
    const latest = deliveryFormFrom(settings)
    seeded.current = latest
    setForm((f) => reseedDeliveryForm(f, before, latest))
  }, [settings])

  const set = (key: keyof DeliveryForm, value: string) => {
    setForm((f) => ({ ...f, [key]: value }))
    setNote(null)
  }

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const result = readDeliveryForm(form, getDeliverySettings())
    if (!result.ok) return setNote({ ok: false, text: result.message })
    if (result.log.length === 0) {
      setForm(deliveryFormFrom(getDeliverySettings()))
      return setNote({ ok: true, text: 'Nothing changed.' })
    }
    const saved = saveDeliverySettings(result.changes)
    setForm(deliveryFormFrom(saved))
    seeded.current = deliveryFormFrom(saved)
    logAuditEvent(actor, 'store.delivery_settings', 'Website and till', result.log.join(', '))
    setNote({ ok: true, text: `Saved: ${result.log.join(', ')}.` })
  }

  const fee = parsePounds(form.fee)
  const preset = (active: boolean) =>
    cx('min-h-[36px] rounded-xl px-3 py-1.5 font-mono text-xs font-bold transition-all', active ? 'bg-[#F5C044] text-ink font-black shadow-glow' : 'bg-white/10 text-white/80 hover:bg-white/20')

  return (
    <form onSubmit={submit} className="space-y-6">
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        <div className={card}>
          <label htmlFor="dr-fee" className={heading}>
            💰 Customer delivery charge
          </label>
          <div className="flex items-center gap-3">
            <span className="font-mono text-2xl font-black text-[#F5C044]">£</span>
            <input id="dr-fee" type="text" inputMode="decimal" value={form.fee} onChange={(e) => set('fee', e.target.value)} className={cx(bigInput, 'w-full min-w-0')} />
          </div>
          <div className="flex flex-wrap gap-2">
            {[300, 350, 400, 450, 500].map((p) => (
              <button key={p} type="button" onClick={() => set('fee', (p / 100).toFixed(2))} className={preset(fee === p)}>
                {gbp(p)}
              </button>
            ))}
          </div>
        </div>

        <div className={card}>
          <label htmlFor="dr-free" className={heading}>
            🎁 Free delivery from
          </label>
          <div className="flex items-center gap-3">
            <span className="font-mono text-2xl font-black text-[#F5C044]">£</span>
            <input id="dr-free" type="text" inputMode="decimal" value={form.freeOver} onChange={(e) => set('freeOver', e.target.value)} className={cx(bigInput, 'w-full min-w-0')} />
          </div>
          <div className="flex flex-wrap gap-2">
            {[1500, 2000, 2500, 3000, 99900].map((p) => (
              <button key={p} type="button" onClick={() => set('freeOver', (p / 100).toFixed(2))} className={preset(parsePounds(form.freeOver) === p)}>
                {p >= 99000 ? 'No Free Delivery' : `£${p / 100}`}
              </button>
            ))}
          </div>
        </div>

        <div className={card}>
          <label htmlFor="dr-min" className={heading}>
            🧺 Minimum delivery order
          </label>
          <div className="flex items-center gap-3">
            <span className="font-mono text-2xl font-black text-[#F5C044]">£</span>
            <input id="dr-min" type="text" inputMode="decimal" value={form.minOrder} onChange={(e) => set('minOrder', e.target.value)} className={cx(bigInput, 'w-full min-w-0')} />
          </div>
          <p className="font-body text-[11px] text-white/50">Type 0 for no minimum. Collection orders have no minimum.</p>
        </div>
      </div>

      <div className="rounded-2xl border border-white/10 bg-black/30 p-4 space-y-2">
        <label htmlFor="dr-km" className="block font-body text-xs font-bold uppercase tracking-wider text-white/70">
          📍 Delivery radius from the shop (km)
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <input id="dr-km" type="text" inputMode="decimal" value={form.radiusKm} onChange={(e) => set('radiusKm', e.target.value)} className={cx(bigInput, 'w-32')} />
          {[3, 5, 8, 12].map((km) => (
            <button key={km} type="button" onClick={() => set('radiusKm', String(km))} className={preset(parseNumber(form.radiusKm) === km)}>
              {km} km
            </button>
          ))}
        </div>
        <p className="font-body text-[11px] text-white/50">
          Between 0.5 and 30 km, in a straight line from Market Square to the customer&apos;s postcode (checked against Royal Mail data at checkout). 5 km covers Aylesbury town; the villages in HP17, HP18
          and HP22 are 8–20 km out.
        </p>
      </div>

      <div className="rounded-2xl border border-white/10 bg-black/30 p-4 space-y-3">
        <p className="font-body text-xs font-bold uppercase tracking-wider text-white/70">⏸️ What customers read while online ordering is off</p>
        <label className="block space-y-1">
          <span className="font-body text-[11px] text-white/60">Title</span>
          <input type="text" maxLength={80} value={form.pausedTitle} onChange={(e) => set('pausedTitle', e.target.value)} className={textInput} />
        </label>
        <label className="block space-y-1">
          <span className="font-body text-[11px] text-white/60">Message</span>
          <textarea rows={3} maxLength={400} value={form.pausedMessage} onChange={(e) => set('pausedMessage', e.target.value)} className={textInput} />
        </label>
        <p className="font-body text-[11px] text-white/50">This only changes the words. Switch ordering on or off at the top of the page.</p>
      </div>

      <div className="rounded-2xl border border-emerald-500/40 bg-emerald-950/40 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs font-body text-emerald-200">
        <p>
          💸 Drivers earn the delivery charge the customer paid (now {gbp(settings.deliveryFeePence)}). On a free delivery the driver earns <strong className="text-white">nothing</strong> from
          the order.
        </p>
        <button
          type="submit"
          className="rounded-xl bg-[#F5C044] px-5 py-3 font-body text-xs font-black uppercase tracking-wider text-ink shadow-glow hover:bg-[#F7CC63] transition shrink-0 self-start sm:self-auto"
        >
          ✓ Save delivery settings
        </button>
      </div>
      {note && (
        <p role={note.ok ? 'status' : 'alert'} className={cx('rounded-xl border px-4 py-3 font-body text-xs font-bold', note.ok ? 'border-emerald-500/40 bg-emerald-950/50 text-emerald-200' : 'border-red-500 bg-red-950/60 text-red-100')}>
          {note.text}
        </p>
      )}
    </form>
  )
}
