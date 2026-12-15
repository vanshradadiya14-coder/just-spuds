import { useEffect, useRef, useState } from 'react'
import PinInput from '../PinInput'
import { playPOSTouchTone } from '../../services/printerBridge'

/** A half-typed PIN is wiped after this long, so the next person starts empty. */
const CLEAR_AFTER_MS = 20_000

/**
 * The one PIN pad of the till: sign-in, manager approval, close till, time clock.
 * Always opens empty, one dot per digit typed, 👁 shows the digits.
 * Works by touch, with a keyboard, and with a number pad + Enter.
 */
export default function PinPad({
  value,
  onChange,
  onSubmit,
  submitLabel,
  busy = false,
  label = 'PIN',
}: {
  value: string
  onChange: (pin: string) => void
  onSubmit: () => void
  submitLabel: string
  busy?: boolean
  label?: string
}) {
  const [reveal, setReveal] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const changeRef = useRef(onChange)
  changeRef.current = onChange

  useEffect(() => {
    changeRef.current('')
    inputRef.current?.focus({ preventScroll: true })
  }, [])

  useEffect(() => {
    if (!value) {
      setReveal(false)
      return
    }
    if (busy) return
    const t = window.setTimeout(() => changeRef.current(''), CLEAR_AFTER_MS)
    return () => window.clearTimeout(t)
  }, [value, busy])

  const set = (next: string) => {
    if (!busy) onChange(next.replace(/\D/g, '').slice(0, 8))
  }
  const press = (next: string) => {
    playPOSTouchTone('numpad')
    set(next)
  }
  // Keep the keyboard on the PIN box while the pad is tapped.
  const keepFocus = (e: React.MouseEvent) => e.preventDefault()
  const key = 'h-14 rounded-2xl border border-white/15 bg-white/5 font-mono text-2xl font-black text-white hover:bg-white/15 active:scale-95 active:bg-[#F5C044] active:text-slate-950 transition'

  return (
    <form
      autoComplete="off"
      onSubmit={(e) => {
        e.preventDefault()
        if (!busy && value.length >= 4) onSubmit()
      }}
      className="space-y-3"
    >
      <div className="relative">
        <PinInput
          ref={inputRef}
          name="till-pin-entry"
          inputMode="none"
          maxLength={8}
          value={value}
          reveal={reveal}
          onChange={(e) => set(e.target.value)}
          aria-label={label}
          className="h-16 w-full rounded-2xl border-2 border-[#F5C044]/40 bg-black/70 px-14 text-center font-mono text-3xl tracking-[0.4em] text-white focus:border-[#F5C044] focus:outline-none"
        />
        {value.length > 0 && (
          <button
            type="button"
            onMouseDown={keepFocus}
            onClick={() => setReveal((r) => !r)}
            aria-label={reveal ? 'Hide PIN' : 'Show PIN'}
            aria-pressed={reveal}
            className={`absolute right-2 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-xl text-lg ${reveal ? 'bg-[#F5C044]/25' : 'opacity-60 hover:bg-white/10'}`}
          >
            👁
          </button>
        )}
      </div>

      <div className="grid grid-cols-3 gap-2">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
          <button key={d} type="button" onMouseDown={keepFocus} onClick={() => press(value + d)} className={key}>
            {d}
          </button>
        ))}
        <button
          type="button"
          onMouseDown={keepFocus}
          onClick={() => press('')}
          className="h-14 rounded-2xl border border-rose-500/30 bg-rose-950/30 text-sm font-bold text-rose-300 hover:bg-rose-900/50 active:scale-95 transition"
        >
          Clear
        </button>
        <button type="button" onMouseDown={keepFocus} onClick={() => press(value + '0')} className={key}>
          0
        </button>
        <button type="button" onMouseDown={keepFocus} onClick={() => press(value.slice(0, -1))} className={key} aria-label="Delete digit">
          ⌫
        </button>
      </div>

      <button
        type="submit"
        disabled={busy || value.length < 4}
        className="w-full rounded-2xl bg-[#F5C044] py-4 text-base font-black text-slate-950 transition hover:bg-[#F7CC63] active:scale-[0.99] disabled:opacity-40"
      >
        {busy ? 'Checking PIN…' : submitLabel}
      </button>
    </form>
  )
}
