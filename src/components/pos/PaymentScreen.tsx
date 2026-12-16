import { useEffect, useMemo, useRef, useState } from 'react'
import { lineUnitPrice, type CartLine } from '../../hooks/useCart'
import { playPOSTouchTone } from '../../services/printerBridge'
import { guestShare, handBackText, type Tender } from '../../services/tillTicket'
import { gbp } from '../../utils/format'
import { otherDialogOpen } from './dialogGuard'

/**
 * EPOS-style payment screen. Money is taken in one or more tenders — all cash,
 * all card, or e.g. £5 cash and the rest on card — until nothing is left to
 * pay; then the sale completes with every tender recorded.
 *
 * Card payments are taken on the shop's own card machine (it is not connected
 * to the till): the cashier keys the amount in there and taps Approved here
 * once the machine says so. Nothing pretends to talk to a bank.
 */

export type PaymentTab = 'payment' | 'discount' | 'items' | 'covers'
type Tab = PaymentTab

/** A preset is recorded under its own reason unless the cashier picks another. Free of charge has none: say why. */
export const COMP_PRESETS = [
  { percent: 10, label: 'NHS / Blue light', reason: 'NHS / Blue light' },
  { percent: 20, label: 'Regulars', reason: 'Regular customer' },
  { percent: 50, label: 'Staff meal', reason: 'Staff Meal Allowance' },
  { percent: 100, label: 'Free of charge', reason: '' },
]

export const COMP_REASONS = [
  'NHS / Blue light',
  'Regular customer',
  'Spillage / Food Remake',
  'Customer Courtesy / Service Delay',
  'VIP / Owner Courtesy',
  'Staff Meal Allowance',
  'Waste / Texture or Quality Issue',
]

/** £5, £10, £20 and the next round amounts above what is owed (EPOS shows e.g. £7 for £6.95). */
export function quickCashOptions(remaining: number): number[] {
  if (remaining <= 0) return []
  const up = (step: number) => Math.ceil(remaining / step) * step
  const candidates = [remaining, up(100), up(500), up(1000), 2000, 5000]
  return [...new Set(candidates)].filter((v) => v >= remaining).sort((a, b) => a - b).slice(0, 5)
}

/** A second tap this soon after a part payment is the touchscreen bouncing. */
const DOUBLE_TAP_MS = 700
/** More change than this is a typing mistake or a barcode: ask first. */
const BIG_CHANGE_PENCE = 10_000

interface PaymentScreenProps {
  className?: string
  initialTab?: PaymentTab
  /** Why split-by-item is unavailable (e.g. settling a check already sent to the kitchen). */
  splitItemsDisabledReason?: string
  title: string
  subtotalPence: number
  discountPence: number
  discountLabel?: string
  tipPence: number
  vatPence: number
  showVat: boolean
  lines: CartLine[]
  tipPromptEnabled: boolean
  /** Part payments taken so far. Kept by the till page, so leaving this screen does not lose them. */
  tenders: Tender[]
  onTendersChange: (tenders: Tender[]) => void
  /** Split by guest: how many people (0 = off). */
  covers: number
  onCoversChange: (covers: number) => void
  onSetTip: (pence: number) => void
  onApplyComp: (percent: number, reason: string) => void
  onApplyFixedDiscount: (pence: number, reason: string) => void
  onClearDiscount: () => void
  /** Keep these lines on this bill; the rest goes to Held as its own ticket. */
  onSplitItems: (keepLineIds: string[]) => void
  /** Makes a line of its own from one of "2x Coke", so two people can pay for one each. */
  onSplitOne: (lineId: string) => void
  /** `changeDuePence` is what the last person gets back. */
  onComplete: (tenders: Tender[], changeDuePence: number) => void
  onClose: () => void
}

export default function PaymentScreen({
  className = '',
  initialTab = 'payment',
  splitItemsDisabledReason,
  title,
  subtotalPence,
  discountPence,
  discountLabel,
  tipPence,
  vatPence,
  showVat,
  lines,
  tipPromptEnabled,
  tenders,
  onTendersChange,
  covers,
  onCoversChange,
  onSetTip,
  onApplyComp,
  onApplyFixedDiscount,
  onClearDiscount,
  onSplitItems,
  onSplitOne,
  onComplete,
  onClose,
}: PaymentScreenProps) {
  const [tab, setTab] = useState<Tab>(initialTab)
  const [entry, setEntry] = useState('')
  const [cardStep, setCardStep] = useState<null | { stage: 'tip' | 'confirm'; requested: number | null }>(null)
  const [otherOpen, setOtherOpen] = useState(false)
  const [confirmCancel, setConfirmCancel] = useState(false)
  const [bigCash, setBigCash] = useState<number | null>(null)
  const [compReason, setCompReason] = useState('')
  const [customDiscount, setCustomDiscount] = useState('')
  const [customUnit, setCustomUnit] = useState<'£' | '%'>('£')
  const [splitIds, setSplitIds] = useState<string[]>([])
  /** The payment whose change the cashier has confirmed handing back (split by guest). */
  const [changeGiven, setChangeGiven] = useState<Tender | null>(null)
  const sectionRef = useRef<HTMLElement>(null)
  const lastTenderAt = useRef(0)
  /** The amount box holds a suggestion: the first key replaces it. */
  const suggested = useRef(false)
  /** Recent key presses, to tell a barcode scanner from a person. */
  const burst = useRef({ count: 0, start: 0, last: 0 })

  const due = Math.max(0, subtotalPence - discountPence) + tipPence
  const paid = tenders.reduce((n, t) => n + t.amount, 0)
  const remaining = Math.max(0, due - paid)
  const entryPence = entry ? Math.round(parseFloat(entry) * 100) || 0 : 0
  const locked = tenders.length > 0
  const { portion: coverPortion, guest, share } = guestShare(due, paid, covers)

  const clearEntry = () => {
    suggested.current = covers > 1 && share > 0
    setEntry(suggested.current ? (share / 100).toFixed(2) : '')
  }

  // Split by guest: line the next guest's share up in the amount box.
  useEffect(() => {
    if (covers > 1 && share > 0) {
      suggested.current = true
      setEntry((share / 100).toFixed(2))
    }
  }, [covers, share, tenders.length])

  // Change for a guest who has paid while others have not: the "Sale complete" screen comes only at the end.
  const last = tenders[tenders.length - 1]
  const guestChange = last && last !== changeGiven ? Math.max(0, (last.tendered ?? last.amount) - last.amount) : 0
  const guestBefore = guestChange > 0 ? guestShare(due, paid - last.amount, covers).guest : 0

  const finish = (all: Tender[], change: number) => {
    playPOSTouchTone('action')
    onComplete(all, change)
  }

  const bounced = () => Date.now() - lastTenderAt.current < DOUBLE_TAP_MS

  const addTender = (t: Tender) => {
    const all = [...tenders, t]
    if (t.amount >= remaining) {
      finish(all, Math.max(0, (t.tendered ?? t.amount) - t.amount))
      return
    }
    lastTenderAt.current = Date.now()
    playPOSTouchTone(t.method === 'cash' ? 'tap' : 'action')
    setEntry('')
    onTendersChange(all)
  }

  const takeCash = (handedOver: number, sure = false) => {
    if (remaining <= 0 || handedOver <= 0 || bounced()) return
    if (!sure && handedOver - share > BIG_CHANGE_PENCE) {
      setBigCash(handedOver)
      return
    }
    addTender({ method: 'cash', amount: Math.min(handedOver, share), tendered: handedOver })
  }

  const startCard = () => {
    if (remaining <= 0 || bounced()) return
    playPOSTouchTone('tap')
    // null = the whole share, which still grows if a tip is added on the next step.
    const requested = entryPence > 0 && entryPence !== share ? Math.min(entryPence, remaining) : null
    setCardStep({ stage: tipPromptEnabled && tipPence === 0 && !locked ? 'tip' : 'confirm', requested })
  }

  const cardAmount = cardStep ? (cardStep.requested !== null ? Math.min(cardStep.requested, remaining) : share) : 0

  const approveCard = () => {
    const amount = cardAmount
    setCardStep(null)
    if (amount > 0) addTender({ method: 'card', amount })
  }

  const otherAmount = entryPence > 0 ? Math.min(entryPence, remaining) : share
  const takeOther = () => {
    setOtherOpen(false)
    if (otherAmount > 0) addTender({ method: 'other', amount: otherAmount })
  }

  const press = (k: string) => {
    playPOSTouchTone('numpad')
    const replace = suggested.current
    suggested.current = false
    if (replace) return setEntry(k === '⌫' ? '' : k === '.' ? '0.' : k)
    if (k === '⌫') return setEntry((v) => v.slice(0, -1))
    if (k === '.') return setEntry((v) => (v.includes('.') ? v : v ? `${v}.` : '0.'))
    setEntry((v) => {
      const [, dec] = v.split('.')
      if (dec && dec.length >= 2) return v
      if (v.replace('.', '').length >= 6) return v
      return v === '0' ? k : v + k
    })
  }

  /** A barcode scanner "types" six or more characters within a few milliseconds each, then Enter. */
  const isScan = (now: number) => {
    const b = burst.current
    return b.count >= 6 && now - b.last < 100 && (b.last - b.start) / (b.count - 1) < 35
  }

  // Keyboard: digits / . / Backspace on the amount, Enter = cash, Esc = back.
  // Capture phase: see otherDialogOpen. An Enter meant for an order alert must not take this customer's cash.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      if (e.defaultPrevented || otherDialogOpen(sectionRef.current)) return
      if (el?.tagName === 'INPUT' || el?.tagName === 'SELECT' || el?.tagName === 'TEXTAREA') return
      if (cardStep || otherOpen || confirmCancel || bigCash !== null) {
        if (e.key === 'Escape') {
          setCardStep(null)
          setOtherOpen(false)
          setConfirmCancel(false)
          setBigCash(null)
        }
        return
      }
      const now = e.timeStamp
      if (e.key.length === 1) {
        const b = burst.current
        burst.current = now - b.last < 100 ? { count: b.count + 1, start: b.start, last: now } : { count: 1, start: now, last: now }
        if (isScan(now)) return clearEntry()
      }
      if (/^[0-9]$/.test(e.key)) press(e.key)
      else if (e.key === '.') press('.')
      else if (e.key === 'Backspace') press('⌫')
      else if (e.key === 'Enter') {
        e.preventDefault()
        if (e.repeat) return
        if (isScan(now)) clearEntry()
        else takeCash(entryPence > 0 ? entryPence : share)
        burst.current = { count: 0, start: 0, last: 0 }
      } else if (e.key === 'Escape') back()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })

  const back = () => {
    if (locked) setConfirmCancel(true)
    else onClose()
  }

  const applyDiscount = (percent: number, reason: string) => {
    onApplyComp(percent, reason)
    setCompReason('')
  }
  const customValue = parseFloat(customDiscount) || 0
  const customPence = customUnit === '£' ? Math.min(subtotalPence, Math.round(customValue * 100)) : 0
  const customOk = Boolean(compReason) && (customUnit === '£' ? customPence > 0 : customValue > 0 && customValue <= 100)

  const quick = useMemo(() => quickCashOptions(share), [share])

  const TabButton = ({ id, label }: { id: Tab; label: string }) => (
    <button
      type="button"
      role="tab"
      aria-selected={tab === id}
      onClick={() => setTab(id)}
      className={`relative shrink-0 whitespace-nowrap px-3 py-3 text-xs font-bold uppercase tracking-wider transition ${tab === id ? 'text-[#F7CC63]' : 'text-white/55 hover:text-white'}`}
    >
      {label}
      {tab === id && <span className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-[#F5C044]" />}
    </button>
  )

  return (
    <section ref={sectionRef} className={`flex min-h-0 flex-col bg-[#081A12] text-white font-body ${className}`} aria-label="Take payment" data-update-blocker="payment">
      {/* Header */}
      <div className="flex shrink-0 items-center gap-2 border-b border-white/10 bg-[#0E291E] px-2">
        <button type="button" onClick={back} className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-lg text-white/70 hover:bg-white/10 hover:text-white" aria-label="Back to menu">
          ←
        </button>
        <div className="flex min-w-0 flex-1 gap-1 overflow-x-auto scrollbar-none" role="tablist">
          <TabButton id="payment" label="Payment" />
          <TabButton id="discount" label="Discount" />
          <TabButton id="items" label="Split by item" />
          <TabButton id="covers" label="Split by guest" />
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3">
        <div className="mx-auto grid max-w-3xl gap-3 md:grid-cols-[minmax(0,15rem)_minmax(0,1fr)]">
          {/* Amount summary (EPOS left box) */}
          <div className="space-y-2 rounded-2xl border border-white/10 bg-[#0E291E] p-3 text-xs">
            <p className="truncate text-[11px] font-bold text-white/50">{title}</p>
            <div>
              <p className="text-[10px] font-black uppercase tracking-wider text-white/50">{locked ? 'Left to pay' : 'Amount due'}</p>
              <p className="font-mono text-4xl font-black text-[#F5C044]" aria-live="polite">{gbp(remaining)}</p>
            </div>
            <div className="space-y-1 border-t border-white/10 pt-2">
              <div className="flex justify-between"><span className="text-white/60">Items</span><span className="font-mono">{gbp(subtotalPence)}</span></div>
              {discountPence > 0 && (
                <div className="flex justify-between gap-2 text-[#F7CC63]" title={discountLabel}>
                  <span className="min-w-0 truncate">Discount{discountLabel ? ` (${discountLabel})` : ''}</span>
                  <span className="shrink-0 font-mono">−{gbp(discountPence)}</span>
                </div>
              )}
              {tipPence > 0 && (
                <div className="flex justify-between text-emerald-300">
                  <span>Tip</span>
                  <span className="font-mono">
                    {gbp(tipPence)}
                    {!locked && (
                      <button type="button" onClick={() => onSetTip(0)} className="ml-1 text-white/40 hover:text-white" aria-label="Remove tip">✕</button>
                    )}
                  </span>
                </div>
              )}
              {showVat && <div className="flex justify-between text-white/40"><span>VAT included</span><span className="font-mono">{gbp(vatPence)}</span></div>}
              <div className="flex justify-between border-t border-white/10 pt-1 font-black"><span>Total</span><span className="font-mono">{gbp(due)}</span></div>
            </div>
            {tenders.length > 0 && (
              <div className="space-y-1 border-t border-white/10 pt-2">
                <p className="text-[10px] font-black uppercase tracking-wider text-white/50">Paid so far</p>
                {tenders.map((t, i) => (
                  <div key={i} className="flex items-center justify-between gap-2">
                    <span>{t.method === 'cash' ? '💵 Cash' : t.method === 'card' ? '💳 Card' : '🔗 Link'}</span>
                    <span className="flex items-center gap-1 font-mono">
                      {gbp(t.amount)}
                      <button
                        type="button"
                        onClick={() => onTendersChange(tenders.filter((_, idx) => idx !== i))}
                        className="grid h-9 w-9 place-items-center rounded-lg text-white/50 hover:bg-white/10 hover:text-rose-300"
                        title={t.method === 'card' ? 'Remove — reverse it on the card machine' : 'Remove — hand the cash back'}
                        aria-label="Remove this payment"
                      >
                        ✕
                      </button>
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Right side: the active tab */}
          <div className="space-y-3">
            {guestChange > 0 && (
              <div role="status" className="flex items-center justify-between gap-3 rounded-2xl border-2 border-emerald-400 bg-emerald-950/60 p-4">
                <div>
                  <p className="text-xs font-black uppercase tracking-wider text-emerald-200">{covers > 1 ? `Guest ${guestBefore} change` : 'Change'}</p>
                  <p className="font-mono text-4xl font-black text-emerald-300">{gbp(guestChange)}</p>
                </div>
                <button type="button" onClick={() => setChangeGiven(last)} className="min-h-[48px] rounded-xl bg-emerald-500 px-5 text-sm font-black text-ink hover:bg-emerald-400">
                  Given
                </button>
              </div>
            )}

            {tab === 'payment' && (
              <>
                <div className="flex items-center justify-between gap-2 rounded-2xl border border-white/10 bg-black/40 px-4 py-3">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-white/50">Amount</span>
                  <span className="font-mono text-3xl font-black text-white">{entry ? `£${entry}` : gbp(share)}</span>
                </div>
                <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,5.5rem)] gap-2">
                  <div className="grid grid-cols-3 gap-2">
                    {['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', '⌫'].map((k) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => press(k)}
                        className="h-14 rounded-xl border border-white/10 bg-white/5 font-mono text-xl font-black text-white hover:bg-white/15 active:scale-95"
                        aria-label={k === '⌫' ? 'Delete digit' : k}
                      >
                        {k}
                      </button>
                    ))}
                  </div>
                  <div className="grid content-start gap-2">
                    {quick.map((v, i) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => takeCash(v)}
                        className="h-14 rounded-xl border border-emerald-400/40 bg-emerald-500/15 font-mono text-base font-black text-emerald-200 hover:bg-emerald-500/30 active:scale-95"
                        title={i === 0 ? 'Exact cash' : `Customer hands over ${gbp(v)}`}
                      >
                        {i === 0 ? 'Exact' : gbp(v).replace('.00', '')}
                      </button>
                    ))}
                  </div>
                </div>
                {due === 0 && tenders.length === 0 && (
                  <button
                    type="button"
                    onClick={() => finish([], 0)}
                    className="w-full rounded-2xl bg-emerald-500 py-4 text-sm font-black uppercase tracking-wider text-ink shadow-glow hover:bg-emerald-400"
                  >
                    ✓ Complete — nothing to pay
                  </button>
                )}
                <p className="text-[11px] font-black uppercase tracking-wider text-white/50">Pay by</p>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => takeCash(entryPence > 0 ? entryPence : share)}
                    disabled={remaining <= 0}
                    className="rounded-2xl bg-emerald-500 py-4 text-sm font-black uppercase tracking-wider text-ink shadow-glow hover:bg-emerald-400 disabled:opacity-40"
                  >
                    💵 Cash
                  </button>
                  <button
                    type="button"
                    onClick={startCard}
                    disabled={remaining <= 0}
                    className="rounded-2xl bg-[#F5C044] py-4 text-sm font-black uppercase tracking-wider text-ink shadow-glow hover:bg-[#F7CC63] disabled:opacity-40"
                  >
                    💳 Card
                  </button>
                  <button
                    type="button"
                    onClick={() => setOtherOpen(true)}
                    disabled={remaining <= 0}
                    className="rounded-2xl border border-white/15 bg-white/5 py-4 text-xs font-black uppercase tracking-wider text-white/80 hover:bg-white/10 disabled:opacity-40"
                  >
                    ⋯ More
                  </button>
                </div>
                {entryPence > 0 && entryPence < share && (
                  <p className="text-[11px] text-white/50">Part payment: {gbp(entryPence)} now, {gbp(remaining - entryPence)} left to pay after.</p>
                )}
              </>
            )}

            {tab === 'discount' && (
              <div className="space-y-3 rounded-2xl border border-white/10 bg-[#0E291E] p-3">
                {locked ? (
                  <p className="text-xs text-white/60">Part of this bill is already paid — remove those payments to change the discount.</p>
                ) : (
                  <>
                    <label className="block text-[11px] font-black uppercase tracking-wider text-white/50">
                      Reason
                      <select value={compReason} onChange={(e) => setCompReason(e.target.value)} className="mt-1 w-full rounded-xl border border-white/10 bg-black/50 px-3 py-2.5 text-sm font-bold normal-case tracking-normal text-white focus:border-[#F5C044] focus:outline-none">
                        <option value="" className="bg-[#0E291E]">
                          Choose…
                        </option>
                        {COMP_REASONS.map((r) => (
                          <option key={r} value={r} className="bg-[#0E291E]">
                            {r}
                          </option>
                        ))}
                      </select>
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      {COMP_PRESETS.map((c) => {
                        const reason = compReason || c.reason
                        return (
                          <button key={c.percent} type="button" disabled={!reason} onClick={() => applyDiscount(c.percent, reason)} className="rounded-xl border border-[#F5C044]/30 bg-[#D9A430]/10 p-3 text-left hover:bg-[#D9A430]/20 disabled:opacity-50">
                            <span className="block text-sm font-black text-[#EFE0B0]">{c.percent}%</span>
                            <span className="block text-[11px] text-white/60">{reason ? c.label : `${c.label}: choose a reason first`}</span>
                          </button>
                        )
                      })}
                    </div>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault()
                        if (!customOk) return
                        if (customUnit === '£') onApplyFixedDiscount(customPence, compReason)
                        else onApplyComp(customValue, compReason)
                        setCompReason('')
                        setCustomDiscount('')
                      }}
                      className="flex flex-wrap items-center gap-2"
                    >
                      <input
                        type="text"
                        inputMode="decimal"
                        value={customDiscount}
                        onChange={(e) => /^\d*\.?\d{0,2}$/.test(e.target.value) && setCustomDiscount(e.target.value)}
                        placeholder="Other amount"
                        aria-label="Other discount amount"
                        className="h-12 min-w-[7rem] flex-1 rounded-xl border border-white/10 bg-black/50 px-3 font-mono text-sm text-white placeholder-white/30 focus:border-[#F5C044] focus:outline-none"
                      />
                      {(['£', '%'] as const).map((u) => (
                        <button key={u} type="button" onClick={() => setCustomUnit(u)} aria-pressed={customUnit === u} className={`h-12 w-12 rounded-xl text-sm font-black ${customUnit === u ? 'bg-[#F5C044] text-ink' : 'bg-white/5 text-white/70 hover:bg-white/10'}`}>
                          {u}
                        </button>
                      ))}
                      <button type="submit" disabled={!customOk} className="h-12 rounded-xl bg-[#F5C044] px-4 text-xs font-black text-ink hover:bg-[#F7CC63] disabled:opacity-40">
                        Take off
                      </button>
                    </form>
                    <p className="text-[11px] text-white/50">
                      {customValue > 0 && !compReason ? 'Choose a reason first. ' : ''}Over 20% needs a manager PIN.
                    </p>
                    {discountPence > 0 && (
                      <button type="button" onClick={onClearDiscount} className="w-full rounded-xl border border-rose-500/40 bg-rose-950/40 py-2.5 text-xs font-black text-rose-200 hover:bg-rose-900/60">
                        ✕ Remove discount ({gbp(discountPence)})
                      </button>
                    )}
                  </>
                )}
              </div>
            )}

            {tab === 'items' && (
              <div className="space-y-3 rounded-2xl border border-white/10 bg-[#0E291E] p-3">
                {splitItemsDisabledReason ? (
                  <p className="text-xs text-white/60">{splitItemsDisabledReason}</p>
                ) : locked ? (
                  <p className="text-xs text-white/60">Part of this bill is already paid — finish it, or remove those payments, before splitting by item.</p>
                ) : lines.length < 2 && (lines[0]?.qty ?? 0) < 2 ? (
                  <p className="text-xs text-white/60">There is only one item on this bill.</p>
                ) : (
                  <>
                    <p className="text-xs text-white/60">Tick what this customer is paying for now. Everything else goes to <strong className="text-white">Held</strong> as its own bill.</p>
                    <ul className="space-y-1.5">
                      {lines.map((l) => {
                        const on = splitIds.includes(l.lineId)
                        return (
                          <li key={l.lineId} className="flex items-stretch gap-1.5">
                            <button
                              type="button"
                              onClick={() => setSplitIds((prev) => (on ? prev.filter((id) => id !== l.lineId) : [...prev, l.lineId]))}
                              className={`flex min-h-[44px] w-full items-center justify-between gap-2 rounded-xl border p-2.5 text-left text-xs font-bold transition ${on ? 'border-sky-400 bg-sky-500/20 text-sky-100' : 'border-white/10 bg-white/5 text-white/80 hover:bg-white/10'}`}
                              aria-pressed={on}
                            >
                              <span>
                                {on ? '☑' : '☐'} {l.qty}× {l.name}
                              </span>
                              <span className="font-mono">{gbp(lineUnitPrice(l) * l.qty)}</span>
                            </button>
                            {l.qty > 1 && (
                              <button type="button" onClick={() => onSplitOne(l.lineId)} className="shrink-0 rounded-xl border border-white/15 bg-white/5 px-3 text-[11px] font-bold text-white/80 hover:bg-white/15" title="Put one on its own line">
                                Split 1 off
                              </button>
                            )}
                          </li>
                        )
                      })}
                    </ul>
                    <button
                      type="button"
                      disabled={splitIds.length === 0 || splitIds.length === lines.length}
                      onClick={() => {
                        onSplitItems(splitIds)
                        setSplitIds([])
                        setTab('payment')
                      }}
                      className="w-full rounded-xl bg-sky-400 py-3 text-xs font-black uppercase tracking-wider text-ink hover:bg-sky-300 disabled:opacity-40"
                    >
                      Pay for {splitIds.length || 'the ticked'} item{splitIds.length === 1 ? '' : 's'} now →
                    </button>
                  </>
                )}
              </div>
            )}

            {tab === 'covers' && (
              <div className="space-y-3 rounded-2xl border border-white/10 bg-[#0E291E] p-3">
                <p className="text-xs text-white/60">Split the bill evenly. Each guest pays their share by cash or card; the last guest pays whatever is left.</p>
                <div className="grid grid-cols-4 gap-2">
                  {[2, 3, 4, 5, 6, 7, 8].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => {
                        onCoversChange(n)
                        setTab('payment')
                      }}
                      className={`rounded-xl border py-3 text-sm font-black transition ${covers === n ? 'border-[#F7CC63] bg-[#F5C044] text-ink' : 'border-white/10 bg-white/5 text-white hover:bg-white/10'}`}
                    >
                      {n}
                    </button>
                  ))}
                  {covers > 1 && (
                    <button type="button" onClick={() => {
                        onCoversChange(0)
                        suggested.current = false
                        setEntry('')
                      }} className="rounded-xl border border-white/10 bg-white/5 py-3 text-xs font-bold text-white/70 hover:bg-white/10">
                      Off
                    </button>
                  )}
                </div>
                {covers > 1 && (
                  <p className="rounded-xl border border-[#F5C044]/30 bg-[#D9A430]/10 p-3 text-center text-sm font-bold text-[#EFE0B0]">
                    {covers} guests • {gbp(coverPortion)} each
                  </p>
                )}
              </div>
            )}

            {covers > 1 && tab === 'payment' && remaining > 0 && (
              <p className="rounded-xl border border-[#F5C044]/30 bg-[#D9A430]/10 px-3 py-2 text-center text-xs font-bold text-[#EFE0B0]">
                Guest {guest} of {covers}: {gbp(share)}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Card machine (standalone): key the amount in, wait for APPROVED */}
      {cardStep && (
        <div className="fixed inset-0 z-[60] flex items-center [align-items:safe_center] justify-center overflow-y-auto bg-black/85 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Card payment">
          <div className="w-full max-w-sm space-y-4 rounded-3xl border border-[#F5C044]/40 bg-[#0E291E] p-5 text-center text-white shadow-2xl">
            {cardStep.stage === 'tip' ? (
              <>
                <p className="text-sm font-black">Add a tip?</p>
                <div className="grid grid-cols-4 gap-2">
                  {[0, 50, 100, 200].map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => {
                        onSetTip(t)
                        setCardStep((s) => (s ? { ...s, stage: 'confirm' } : s))
                      }}
                      className="rounded-xl border border-emerald-400/40 bg-emerald-500/10 py-3 text-sm font-black text-emerald-200 hover:bg-emerald-400 hover:text-ink"
                    >
                      {t === 0 ? 'None' : gbp(t)}
                    </button>
                  ))}
                </div>
                <p className="text-[11px] text-white/40">Tips go to the team and are shown separately on the report.</p>
              </>
            ) : (
              <>
                <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-[#F5C044]/20 text-3xl">💳</div>
                <div>
                  <p className="text-[11px] font-black uppercase tracking-wider text-white/50">Key into the card machine</p>
                  <p className="font-mono text-4xl font-black text-[#F5C044]">{gbp(cardAmount)}</p>
                </div>
                <p className="text-xs text-white/60">When the machine shows <strong className="text-white">APPROVED</strong>, tap Approved. If it is declined, tap Declined and ask for another card or cash.</p>
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" onClick={() => setCardStep(null)} className="rounded-xl border border-rose-500/40 bg-rose-950/40 py-3.5 text-xs font-black uppercase text-rose-200 hover:bg-rose-900/60">
                    Declined
                  </button>
                  <button type="button" onClick={approveCard} className="rounded-xl bg-emerald-500 py-3.5 text-xs font-black uppercase text-ink shadow-glow hover:bg-emerald-400">
                    ✓ Approved
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {otherOpen && (
        <div className="fixed inset-0 z-[60] flex items-center [align-items:safe_center] justify-center overflow-y-auto bg-black/85 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Other payment">
          <div className="w-full max-w-sm space-y-4 rounded-3xl border border-white/15 bg-[#0E291E] p-5 text-white shadow-2xl">
            <p className="text-sm font-black">Other payment</p>
            <p className="text-xs text-white/60">
              Payment link, bank transfer or app — only once the money has arrived. {gbp(otherAmount)} will be recorded as “Payment link / online”.
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setOtherOpen(false)} className="rounded-xl border border-white/15 py-3 text-xs font-bold text-white/70 hover:bg-white/10">
                Cancel
              </button>
              <button type="button" onClick={takeOther} className="rounded-xl bg-purple-500 py-3 text-xs font-black uppercase text-white hover:bg-purple-400">
                Received
              </button>
            </div>
          </div>
        </div>
      )}

      {bigCash !== null && (
        <div className="fixed inset-0 z-[60] flex items-center [align-items:safe_center] justify-center overflow-y-auto bg-black/85 p-4 backdrop-blur-sm" role="alertdialog" aria-modal="true" aria-label="Check the amount">
          <div className="w-full max-w-sm space-y-4 rounded-3xl border border-[#F5C044]/40 bg-[#0E291E] p-5 text-white shadow-2xl">
            <p className="text-base font-black">Is {gbp(bigCash)} cash right?</p>
            <p className="text-sm text-white/70">
              {gbp(share)} is due, so the change would be {gbp(bigCash - share)}.
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setBigCash(null)
                  clearEntry()
                }}
                className="min-h-[48px] rounded-xl bg-[#F5C044] text-sm font-black text-ink hover:bg-[#F7CC63]"
              >
                No, change it
              </button>
              <button
                type="button"
                onClick={() => {
                  setBigCash(null)
                  takeCash(bigCash, true)
                }}
                className="min-h-[48px] rounded-xl border border-white/15 text-sm font-bold text-white/80 hover:bg-white/10"
              >
                Yes, it is right
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmCancel && (
        <div className="fixed inset-0 z-[60] flex items-center [align-items:safe_center] justify-center overflow-y-auto bg-black/85 p-4 backdrop-blur-sm" role="alertdialog" aria-modal="true" aria-label="Cancel this payment">
          <div className="w-full max-w-sm space-y-4 rounded-3xl border border-rose-500/40 bg-[#0E291E] p-5 text-white shadow-2xl">
            <p className="text-sm font-black">Cancel this payment?</p>
            <p className="text-xs text-white/70">
              {gbp(paid)} has been taken so far: {handBackText(tenders)}. Nothing is recorded until the bill is fully paid.
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setConfirmCancel(false)} className="rounded-xl bg-emerald-500 py-3 text-xs font-black uppercase text-ink hover:bg-emerald-400">
                Keep paying
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmCancel(false)
                  onTendersChange([])
                  onCoversChange(0)
                  onClose()
                }}
                className="rounded-xl border border-rose-500/40 bg-rose-950/40 py-3 text-xs font-black uppercase text-rose-200 hover:bg-rose-900/60"
              >
                Cancel payment
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
