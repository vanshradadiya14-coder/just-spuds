import { cx } from '../../../utils/format'
import { ALLERGEN_CHOICES, NO_ALLERGENS } from './adminForms'

interface AllergenPickerProps {
  /** Names as toAllergenChoices() returns them. Empty = nobody has said yet. */
  value: string[]
  onChange: (next: string[]) => void
}

/** The 14 UK allergens plus "None of the 14", which cannot be combined with any of them. */
export default function AllergenPicker({ value, onChange }: AllergenPickerProps) {
  const real = value.filter((a) => a !== NO_ALLERGENS)
  const toggle = (name: string) => onChange(real.includes(name) ? real.filter((a) => a !== name) : [...real, name])
  const unknown = real.filter((a) => !ALLERGEN_CHOICES.some((c) => c.stored === a))
  const none = value.includes(NO_ALLERGENS)
  const chip = 'min-h-[36px] rounded-lg border px-2.5 py-1 text-[11px] font-bold transition'

  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label="Allergens">
      {ALLERGEN_CHOICES.map((c) => {
        const on = real.includes(c.stored)
        return (
          <button
            key={c.stored}
            type="button"
            aria-pressed={on}
            onClick={() => toggle(c.stored)}
            className={cx(chip, on ? 'border-rose-500 bg-rose-500/20 text-rose-200 font-black' : 'border-white/10 bg-white/5 text-white/70 hover:text-white')}
          >
            {c.icon} {c.name}
          </button>
        )
      })}
      {unknown.map((name) => (
        <button
          key={name}
          type="button"
          onClick={() => toggle(name)}
          title="Saved earlier in other words. Tap to remove."
          className={cx(chip, 'border-rose-500 bg-rose-500/20 text-rose-200 font-black')}
        >
          {name} ✕
        </button>
      ))}
      <button
        type="button"
        aria-pressed={none}
        onClick={() => onChange(none ? [] : [NO_ALLERGENS])}
        className={cx(chip, none ? 'border-emerald-500 bg-emerald-500/20 text-emerald-200 font-black' : 'border-white/10 bg-white/5 text-white/70 hover:text-white')}
      >
        ✓ None of the 14
      </button>
    </div>
  )
}
