import { useEffect, useState } from 'react'
import type { Option } from '../../../data/menu'
import { logAuditEvent } from '../../../services/auditStore'
import { deleteExtra, deleteSauce, saveExtra, saveSauce } from '../../../services/menuStore'
import { cx, gbp } from '../../../utils/format'
import { idFromName, newOptionProblem, optionAllergens, optionAllergenText, parsePounds } from './adminForms'
import AllergenPicker from './AllergenPicker'

interface OptionsEditorProps {
  extras: Option[]
  sauces: Option[]
  actor: string
}

const field = 'rounded-xl border border-white/20 bg-white/10 px-3.5 py-2.5 font-body text-xs text-white placeholder:text-white/40 focus:border-[#F5C044] focus:outline-none'

/** Back office > Toppings & Sauces. */
export default function OptionsEditor({ extras, sauces, actor }: OptionsEditorProps) {
  return (
    <div className="space-y-6">
      <div>
        <h2 className="display text-xl text-white font-bold">Extra Toppings &amp; Sauces</h2>
        <p className="mt-1 max-w-3xl font-body text-xs text-white/60">
          Topping prices here are for jacket potatoes, on the website and the till. Extras on wraps, rice boxes, baguettes, paninis and salads have their own fixed prices, and the Mini Spud offer always
          charges 75p a topping. Sauces are free.
        </p>
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <OptionList kind="topping" title="🧀 Extra Toppings & Cheeses" list={extras} taken={[...extras, ...sauces]} actor={actor} />
        <OptionList kind="sauce" title="🍯 Free Sauces & Dressings" list={sauces} taken={[...extras, ...sauces]} actor={actor} />
      </div>
    </div>
  )
}

function OptionList({ kind, title, list, taken, actor }: { kind: 'topping' | 'sauce'; title: string; list: Option[]; taken: Option[]; actor: string }) {
  const [name, setName] = useState('')
  const [price, setPrice] = useState('1.00')
  const [allergens, setAllergens] = useState<string[]>([])
  const [error, setError] = useState('')
  const save = kind === 'topping' ? saveExtra : saveSauce

  const add = (e: React.FormEvent) => {
    e.preventDefault()
    const problem = newOptionProblem(name, taken)
    if (problem) return setError(problem)
    const pence = kind === 'sauce' ? 0 : parsePounds(price)
    if (pence === null) return setError('Price: type an amount such as 1.50.')
    if (allergens.length === 0) return setError('Tick the allergens, or "None of the 14".')
    const label = name.trim()
    save({ id: idFromName(name), label, price: pence, allergen: optionAllergenText(allergens) })
    logAuditEvent(actor, `menu.${kind}_added`, label, `${kind === 'topping' ? `${gbp(pence)}, ` : ''}allergens: ${optionAllergenText(allergens)}`)
    setName('')
    setPrice('1.00')
    setAllergens([])
    setError('')
  }

  return (
    <div className="rounded-3xl border border-white/10 bg-white/5 p-4 sm:p-6 space-y-4">
      <h3 className="display text-lg text-white font-bold">{title}</h3>

      <form onSubmit={add} className="space-y-3 rounded-2xl border border-white/10 bg-black/20 p-3">
        <div className="flex gap-2">
          <input
            type="text"
            value={name}
            onChange={(e) => {
              setName(e.target.value)
              setError('')
            }}
            aria-label={`New ${kind} name`}
            placeholder={kind === 'topping' ? 'New topping' : 'New sauce'}
            className={cx(field, 'min-w-0 flex-1')}
          />
          {kind === 'topping' && <PriceInput value={price} onChange={setPrice} label="New topping price" />}
          <button type="submit" className="shrink-0 rounded-xl bg-[#F5C044] px-4 py-2.5 font-body text-xs font-black uppercase text-ink hover:bg-[#F7CC63] transition">
            + Add
          </button>
        </div>
        {name.trim() && <AllergenPicker value={allergens} onChange={setAllergens} />}
        {error && (
          <p role="alert" className="font-body text-xs font-bold text-red-300">
            {error}
          </p>
        )}
      </form>

      <div className="divide-y divide-white/10">
        {list.map((o) => (
          <OptionRow key={o.id} kind={kind} option={o} actor={actor} />
        ))}
      </div>
    </div>
  )
}

function OptionRow({ kind, option, actor }: { kind: 'topping' | 'sauce'; option: Option; actor: string }) {
  const savedPrice = (option.price / 100).toFixed(2)
  const [price, setPrice] = useState(savedPrice)
  const [picking, setPicking] = useState<string[] | null>(null)
  // Another device changed the price.
  useEffect(() => setPrice(savedPrice), [savedPrice])

  const pence = parsePounds(price)
  const priceChanged = pence !== option.price
  const known = optionAllergens(option.allergen)
  const save = kind === 'topping' ? saveExtra : saveSauce

  const savePrice = () => {
    if (pence === null || !priceChanged) return
    save({ ...option, price: pence })
    logAuditEvent(actor, `menu.${kind}_changed`, option.label, `price ${gbp(option.price)} -> ${gbp(pence)}`)
  }
  const saveAllergens = () => {
    const before = optionAllergenText(known)
    const after = optionAllergenText(picking || [])
    if (after !== before) {
      save({ ...option, allergen: after })
      logAuditEvent(actor, `menu.${kind}_changed`, option.label, `allergens ${before || 'not set'} -> ${after || 'not set'}`)
    }
    setPicking(null)
  }
  const remove = () => {
    if (!window.confirm(`Delete ${kind} "${option.label}"?`)) return
    if (kind === 'topping') deleteExtra(option.id)
    else deleteSauce(option.id)
    logAuditEvent(actor, `menu.${kind}_deleted`, option.label)
  }

  return (
    <div className="space-y-2 py-3 font-body">
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-[120px] flex-1">
          <p className="text-xs font-bold text-white">{option.label}</p>
          {kind === 'sauce' && <span className="text-[10px] text-emerald-400 font-bold">Included Free</span>}
        </div>
        {kind === 'topping' && (
          <>
            <PriceInput value={price} onChange={setPrice} label={`Price of ${option.label}`} onEnter={savePrice} />
            {priceChanged && (
              <button
                type="button"
                disabled={pence === null}
                onClick={savePrice}
                className="rounded-xl bg-[#F5C044] px-3 py-2.5 text-xs font-black text-ink hover:bg-[#F7CC63] disabled:opacity-40"
              >
                Save
              </button>
            )}
          </>
        )}
        <button type="button" onClick={remove} className="rounded-xl border border-red-500/30 bg-red-950/20 px-3 py-2.5 text-xs text-red-400 hover:bg-red-900/40">
          Delete ✕
        </button>
      </div>
      {priceChanged && pence === null && <p className="text-[11px] font-bold text-red-300">Type an amount such as 1.50 (0 for free).</p>}
      {picking ? (
        <div className="space-y-2 rounded-2xl border border-white/10 bg-black/20 p-3">
          <AllergenPicker value={picking} onChange={setPicking} />
          <div className="flex gap-2">
            <button type="button" onClick={saveAllergens} className="rounded-xl bg-[#F5C044] px-4 py-2.5 text-xs font-black text-ink hover:bg-[#F7CC63]">
              Save allergens
            </button>
            <button type="button" onClick={() => setPicking(null)} className="rounded-xl border border-white/20 px-4 py-2.5 text-xs font-bold text-white/70 hover:bg-white/10">
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <button type="button" onClick={() => setPicking(known)} className="text-left text-[11px] text-white/60 underline decoration-white/20 underline-offset-4 hover:text-white">
          Allergens: <strong className={known.length === 0 ? 'text-[#F7CC63]' : 'text-white/80'}>{known.length === 0 ? 'not set (customers are told to ask staff)' : known.join(', ')}</strong> &bull; change
        </button>
      )}
    </div>
  )
}

function PriceInput({ value, onChange, label, onEnter }: { value: string; onChange: (v: string) => void; label: string; onEnter?: () => void }) {
  return (
    <div className="relative w-24 shrink-0">
      <span className="absolute left-2.5 top-2.5 text-xs font-bold text-[#F5C044]">£</span>
      <input
        type="text"
        inputMode="decimal"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && onEnter) onEnter()
        }}
        aria-label={label}
        className={cx(field, 'w-full pl-6 pr-2 font-mono font-bold')}
      />
    </div>
  )
}
