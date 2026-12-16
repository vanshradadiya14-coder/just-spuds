/**
 * The 14 UK allergens (Natasha's Law / FIC) and how product allergen text maps
 * onto them. Matching errs on the side of caution: when in doubt an item is
 * treated as containing the allergen, never the other way round.
 */
import type { Option, Product } from '../data/menu'

export const UK_14_ALLERGENS = [
  { id: 'gluten', name: 'Gluten (Wheat/Barley)', icon: '🌾' },
  { id: 'dairy', name: 'Milk / Dairy', icon: '🥛' },
  { id: 'egg', name: 'Eggs', icon: '🥚' },
  { id: 'fish', name: 'Fish', icon: '🐟' },
  { id: 'mustard', name: 'Mustard', icon: '🌭' },
  { id: 'celery', name: 'Celery', icon: '🥬' },
  { id: 'sesame', name: 'Sesame', icon: '🥯' },
  { id: 'soya', name: 'Soya', icon: '🌱' },
  { id: 'peanuts', name: 'Peanuts', icon: '🥜' },
  { id: 'nuts', name: 'Tree Nuts', icon: '🌰' },
  { id: 'crustaceans', name: 'Crustaceans', icon: '🦐' },
  { id: 'molluscs', name: 'Molluscs', icon: '🦪' },
  { id: 'lupin', name: 'Lupin', icon: '🌸' },
  { id: 'sulphites', name: 'Sulphites', icon: '🍷' },
] as const

export type AllergenId = (typeof UK_14_ALLERGENS)[number]['id']

const WORDS: Record<AllergenId, string[]> = {
  gluten: ['gluten', 'wheat', 'barley', 'rye', 'oat', 'spelt', 'kamut'],
  dairy: ['dairy', 'milk', 'cheese', 'butter', 'cream', 'yoghurt', 'yogurt', 'lactose', 'whey'],
  egg: ['egg', 'mayo'],
  fish: ['fish', 'tuna', 'salmon', 'anchov', 'cod', 'haddock', 'mackerel'],
  mustard: ['mustard'],
  celery: ['celery', 'celeriac'],
  sesame: ['sesame', 'tahini'],
  soya: ['soya', 'soy', 'edamame', 'tofu'],
  peanuts: ['peanut', 'groundnut'],
  // "nuts" also catches "peanuts" — over-hiding is the safe direction.
  nuts: ['nut', 'almond', 'hazelnut', 'walnut', 'cashew', 'pecan', 'pistachio', 'macadamia', 'praline'],
  crustaceans: ['crustacean', 'prawn', 'shrimp', 'crab', 'lobster', 'langoustine', 'crayfish'],
  molluscs: ['mollusc', 'mussel', 'oyster', 'squid', 'scallop', 'clam', 'octopus', 'whelk'],
  lupin: ['lupin'],
  sulphites: ['sulphite', 'sulfite', 'sulphur dioxide', 'sulfur dioxide'],
}

/** The allergens a product lists, ignoring placeholder entries like "None". */
export function listedAllergens(p: Pick<Product, 'allergens'>): string[] {
  return (p.allergens || []).map((a) => a.trim()).filter((a) => a && !/^(none|n\/a|-)$/i.test(a))
}

/** True when the product has allergen information at all (an explicit "None" counts). */
export function hasAllergenInfo(p: Pick<Product, 'allergens'>): boolean {
  return Array.isArray(p.allergens) && p.allergens.some((a) => String(a).trim())
}

/**
 * Does this allergen list name gluten, or a grain that has it? The list beats a
 * "gluten free" tick box: an item that lists gluten is never gluten free.
 */
export function listsGluten(allergens?: string[]): boolean {
  return (allergens || []).some((a) => {
    const text = String(a).toLowerCase().replace(/gluten[\s-]*free/g, '')
    return WORDS.gluten.some((w) => text.includes(w))
  })
}

/**
 * May this item, with these toppings, salads and sauces, be shown as gluten
 * free? Unknown counts as "no": a paid topping or sauce without allergen text
 * takes the badge away.
 */
export function isGlutenFreeChoice(p: Pick<Product, 'allergens' | 'glutenFree'>, chosen: Pick<Option, 'id' | 'allergen'>[] = []): boolean {
  if (!p.glutenFree || listsGluten(p.allergens)) return false
  // The plain salad items (lettuce, cucumber…) carry no allergen text of their own.
  return chosen.every((o) => (o.allergen ? !listsGluten([o.allergen]) : o.id.startsWith('salad-')))
}

/**
 * What to print for a dish with these toppings, salads and sauces. `complete`
 * is false when any part has no allergen information: the customer must ask.
 */
export function describeAllergens(
  p: Pick<Product, 'allergens'>,
  chosen: Pick<Option, 'id' | 'allergen'>[] = [],
): { listed: string[]; complete: boolean } {
  const listed = [
    ...listedAllergens(p),
    ...listedAllergens({ allergens: chosen.flatMap((o) => (o.allergen || '').split(',')) }),
  ].filter((a, i, all) => all.findIndex((b) => b.toLowerCase() === a.toLowerCase()) === i)
  const complete = hasAllergenInfo(p) && chosen.every((o) => Boolean(o.allergen?.trim()) || o.id.startsWith('salad-'))
  return { listed, complete }
}

export function containsAllergen(p: Pick<Product, 'allergens' | 'glutenFree'>, id: AllergenId): boolean {
  if (id === 'gluten' && (!p.glutenFree || listsGluten(p.allergens))) return true
  const words = WORDS[id]
  return listedAllergens(p).some((a) => {
    const text = a.toLowerCase()
    return words.some((w) => text.includes(w))
  })
}

/**
 * Safe to offer someone avoiding these allergens? Items with no allergen
 * information are never offered as safe.
 */
export function isSafeFor(p: Pick<Product, 'allergens' | 'glutenFree'>, avoid: AllergenId[]): boolean {
  if (avoid.length === 0) return true
  if (!hasAllergenInfo(p)) return false
  return avoid.every((id) => !containsAllergen(p, id))
}
