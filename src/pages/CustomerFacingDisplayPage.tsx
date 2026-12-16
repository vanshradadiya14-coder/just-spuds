import { useEffect, useRef, useState } from 'react'
import { subscribeCFDState, type CFDTicketState, EMPTY_CFD_STATE } from '../services/cfdBus'
import { CFD_FULLSCREEN } from '../services/customerDisplay'
import { computeVat, isVatRegistered } from '../services/vat'
import { lineUnitPrice, type CartLine } from '../hooks/useCart'
import { MEAL_DEAL, MINI_SPUD_OFFER } from '../data/menu'
import { LOGO_SMALL, webpCopy } from '../data/webpImages'
import { gbp } from '../utils/format'
import { extrasText, mealText, modifierText, saladsText, saucesText } from '../utils/lineText'
import { useDocumentMeta } from '../hooks/useDocumentMeta'
import { useScreenAwake } from '../hooks/useScreenAwake'

/**
 * THE CUSTOMER'S SCREEN (second monitor on the till).
 *
 * Only ever shows things meant for the customer: a welcome with the offers, the
 * order as it is rung up, "please pay", then thank you with the order number
 * and change. No links, staff names or till controls.
 */

const FOOD = '/assets/food/spuds'
const SLIDES = [
  { image: `${FOOD}/great-british-classic.jpg`, title: 'Loaded jacket potatoes', text: 'Baked fresh and filled your way.' },
  { image: `${FOOD}/just-a-spud.png`, title: `Mini spud bowl ${gbp(MINI_SPUD_OFFER.price)}`, text: 'Extra toppings 75p each.' },
  { image: `${FOOD}/chilli-con-carne.png`, title: `Make it a meal +${gbp(MEAL_DEAL.price)}`, text: 'Add a cold drink and a snack to any main.' },
]
const SLIDE_MS = 9000
/** The thank-you goes back to the welcome after this long, even if the till is left on it. */
const THANKS_MS = 45_000

function lineDetails(line: CartLine): string[] {
  return [
    (line.conversationalModifiers || []).map((m) => modifierText(m)).join(', '),
    line.extras?.length ? extrasText(line) : '',
    line.salads?.length ? `Salad: ${saladsText(line)}` : '',
    line.sauces?.length ? `Sauce: ${saucesText(line)}` : '',
    line.meal ? `Meal: ${mealText(line) || 'drink + snack'}` : '',
  ].filter(Boolean)
}

function Welcome() {
  const [i, setI] = useState(0)
  useEffect(() => {
    const t = window.setInterval(() => setI((n) => (n + 1) % SLIDES.length), SLIDE_MS)
    return () => window.clearInterval(t)
  }, [])
  return (
    <div className="relative flex-1">
      {SLIDES.map((s, n) => (
        <div key={s.title} className={`absolute inset-0 transition-opacity duration-1000 ${n === i ? 'opacity-100' : 'opacity-0'}`} aria-hidden={n !== i}>
          <img
            src={webpCopy(s.image) || s.image}
            alt=""
            onError={(e) => {
              // Once only: if the original is missing too, it must not loop.
              if (!e.currentTarget.src.endsWith(s.image)) e.currentTarget.src = s.image
            }}
            className="h-full w-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#081A12] via-[#081A12]/45 to-[#081A12]/25" />
          <div className="absolute inset-x-0 bottom-0 p-[5vw]">
            <p className="display text-[clamp(2.25rem,6.5vw,6rem)] font-black leading-[1.05] text-white">{s.title}</p>
            <p className="mt-3 text-[clamp(1.1rem,2.2vw,2.1rem)] text-[#EFE0B0]">{s.text}</p>
          </div>
        </div>
      ))}
    </div>
  )
}

function ThankYou({ state }: { state: CFDTicketState }) {
  const change = state.changeDuePence || 0
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-[3vh] p-8 text-center">
      <p className="display text-[clamp(2.25rem,5.5vw,5rem)] font-black leading-none">Thank you!</p>
      {state.completedOrderShortId && (
        <div className="rounded-3xl bg-[#F5C044] px-[5vw] py-[3vh] text-[#0E291E]">
          <p className="text-[clamp(1rem,1.8vw,1.6rem)] font-bold">Your order number</p>
          <p className="text-[clamp(3.5rem,10vw,9rem)] font-black leading-none tabular-nums">{state.completedOrderShortId.split('-').pop()}</p>
        </div>
      )}
      {change > 0 && (
        <p className="text-[clamp(1.5rem,3vw,2.75rem)] font-bold">
          Your change: <span className="tabular-nums text-[#F5C044]">{gbp(change)}</span>
        </p>
      )}
      <p className="text-[clamp(1.1rem,2vw,1.9rem)] text-white/75">
        {state.buzzerNumber ? `We'll buzz number ${state.buzzerNumber} when it's ready.` : "We'll call your number when it's ready."}
      </p>
    </div>
  )
}

function Basket({ state }: { state: CFDTicketState }) {
  const paying = state.status === 'tender'
  const listRef = useRef<HTMLUListElement>(null)
  // Keep the item just added in view.
  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' })
  }, [state.lines.length])
  const vat = isVatRegistered() ? computeVat({ lines: state.lines, discount: state.discountPence, eatIn: state.orderType === 'eat_in' }).vat : 0

  return (
    <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)_auto] md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] md:grid-rows-1">
      <ul ref={listRef} className="min-h-0 divide-y divide-[#E2DDD2] overflow-y-auto bg-[#FAF8F4] px-[3vw] py-3 text-[#0E291E]">
        {state.lines.map((line) => (
          <li key={line.lineId} className="flex items-start gap-4 py-4">
            <span className="w-[2.2em] shrink-0 text-[clamp(1.1rem,1.9vw,1.8rem)] font-black tabular-nums text-[#1D5C3E]">{line.qty}×</span>
            <span className="min-w-0 flex-1">
              <span className="block text-[clamp(1.1rem,1.9vw,1.8rem)] font-bold leading-snug">{line.name}</span>
              {lineDetails(line).map((d) => (
                <span key={d} className="block text-[clamp(0.9rem,1.25vw,1.2rem)] leading-snug text-[#4E5C55]">
                  {d}
                </span>
              ))}
            </span>
            <span className="shrink-0 text-[clamp(1.1rem,1.9vw,1.8rem)] font-bold tabular-nums">{gbp(lineUnitPrice(line) * line.qty)}</span>
          </li>
        ))}
      </ul>

      <div className="flex flex-col justify-center gap-[2vh] bg-[#0E291E] p-[3vw]">
        {state.discountPence > 0 && (
          <div className="space-y-1 text-[clamp(1rem,1.5vw,1.4rem)] text-white/80">
            <p className="flex justify-between gap-3">
              <span>Subtotal</span>
              <span className="tabular-nums">{gbp(state.subtotalPence)}</span>
            </p>
            <p className="flex justify-between gap-3 text-[#F5C044]">
              <span>Discount</span>
              <span className="tabular-nums">-{gbp(state.discountPence)}</span>
            </p>
          </div>
        )}
        <div>
          <p className="text-[clamp(1.1rem,1.8vw,1.7rem)] font-bold text-white/75">{paying ? 'To pay' : 'Total'}</p>
          <p className="text-[clamp(3rem,7.5vw,7rem)] font-black leading-none tabular-nums text-[#F5C044]">{gbp(state.totalDuePence)}</p>
          {vat > 0 && <p className="mt-2 text-sm text-white/55">Includes {gbp(vat)} VAT</p>}
        </div>
        <p className={`rounded-2xl px-5 py-4 text-[clamp(1rem,1.5vw,1.45rem)] font-bold leading-snug ${paying ? 'bg-[#F5C044] text-[#0E291E]' : 'bg-white/10 text-white'}`}>
          {paying ? 'Please pay by card or cash.' : 'Please check your order. Any allergies? Tell us now.'}
        </p>
      </div>
    </div>
  )
}

export default function CustomerFacingDisplayPage() {
  useDocumentMeta({ title: 'Just Spuds', description: 'Your order at the Just Spuds counter.' })
  useScreenAwake()

  const [state, setState] = useState<CFDTicketState>(() => EMPTY_CFD_STATE)
  useEffect(() => subscribeCFDState(setState), [])

  // Full screen: asked for by the till (its tap is passed on), or by a tap here.
  const [isFull, setIsFull] = useState(() => Boolean(document.fullscreenElement))
  const goFull = () => {
    if (!document.fullscreenElement) void document.documentElement.requestFullscreen?.().catch(() => {})
  }
  useEffect(() => {
    const onChange = () => setIsFull(Boolean(document.fullscreenElement))
    const onMessage = (e: MessageEvent) => {
      if (e.origin === window.location.origin && e.data === CFD_FULLSCREEN) goFull()
    }
    document.addEventListener('fullscreenchange', onChange)
    window.addEventListener('message', onMessage)
    return () => {
      document.removeEventListener('fullscreenchange', onChange)
      window.removeEventListener('message', onMessage)
    }
  }, [])

  const isPaid = state.status === 'paid'
  const [, recheck] = useState(0)
  useEffect(() => {
    if (!isPaid) return
    const t = window.setTimeout(() => recheck((n) => n + 1), THANKS_MS + 500)
    return () => window.clearTimeout(t)
  }, [isPaid, state.timestamp])
  const thanksOver = isPaid && Date.now() - new Date(state.timestamp).getTime() > THANKS_MS
  const view = isPaid && !thanksOver ? 'thanks' : !isPaid && state.lines.length > 0 ? 'basket' : 'welcome'

  return (
    <div className="flex h-screen select-none flex-col overflow-hidden bg-[#0E291E] font-body text-white supports-[height:100dvh]:h-dvh" onClick={goFull}>
      <header className="relative z-10 flex shrink-0 items-center justify-between gap-4 border-b border-white/10 bg-[#0E291E] px-[3vw] py-3">
        <div className="flex items-center gap-3">
          <img src={LOGO_SMALL} alt="" className="h-14 w-14 rounded-full" />
          <p className="display text-[clamp(1.4rem,2.4vw,2.2rem)] font-black">Just Spuds</p>
        </div>
        {view === 'basket' ? (
          <p className="text-[clamp(1rem,1.5vw,1.4rem)] font-bold text-[#F5C044]">
            {state.tableNumber ? `Table ${state.tableNumber}` : state.orderType === 'eat_in' ? 'Eat in' : 'Takeaway'}
          </p>
        ) : (
          <p className="text-[clamp(1rem,1.5vw,1.4rem)] text-white/70">Order at the counter</p>
        )}
      </header>

      {view === 'thanks' ? <ThankYou state={state} /> : view === 'basket' ? <Basket state={state} /> : <Welcome />}

      {!isFull && (
        <button type="button" onClick={goFull} className="fixed right-3 top-3 z-20 rounded-full bg-black/50 px-3 py-1.5 text-xs font-bold text-white/70 opacity-0 transition hover:opacity-100 focus:opacity-100">
          Full screen
        </button>
      )}
    </div>
  )
}
