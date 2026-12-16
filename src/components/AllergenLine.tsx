import type { Option, Product } from '../data/menu'
import { describeAllergens, listsGluten } from '../utils/allergens'

/** What a dish contains, including the toppings and sauces picked so far. */
export default function AllergenLine({ product, chosen = [] }: { product: Product; chosen?: Option[] }) {
  const { listed, complete } = describeAllergens(product, chosen)
  const text = listed.length > 0
    ? `${listed.join(', ')}${complete ? '' : ' — ask us about the rest'}`
    : complete ? 'None listed' : 'Please ask us before ordering'

  return (
    <div className="rounded-2xl border border-[#1D5C3E]/15 bg-[#EAF3EE] px-4 py-3 text-xs font-editorial" aria-live="polite">
      <div className="flex items-center justify-between gap-3">
        <span className="font-bold uppercase tracking-[0.12em] text-[10px] text-[#1D5C3E]">
          {listed.length > 0 ? 'Contains' : 'Allergens'}
        </span>
        <span className="text-right font-semibold text-[#0E291E]">{text}</span>
      </div>
      <p className="mt-1 text-[11px] text-[#4E5C55]">
        {/* The dish is not marked gluten free although its list does not say why. */}
        {!product.glutenFree && !listsGluten(listed) && 'Not confirmed gluten free. '}
        Our kitchen handles dairy, gluten, fish, mustard, egg and celery. Please tell us about any allergy.
      </p>
    </div>
  )
}
