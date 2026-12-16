/**
 * The rules behind the back office forms, kept apart from the screens so they
 * can be tested: reading typed amounts, vouchers, allergens, and describing a
 * change for the audit trail.
 */
import type { Product } from '../../../data/menu'
import type { PromoCode } from '../../../services/menuStore'
import type { StoreDeliverySettings } from '../../../services/deliverySettingsStore'
import { LOYALTY_REWARD_PREFIXES } from '../../../services/loyaltyStore'
import { UK_14_ALLERGENS, type AllergenId } from '../../../utils/allergens'

const money = (pence: number) => `£${(pence / 100).toFixed(2)}`

/** A typed number ("2.75", "£3", "1,000"), or null when it is blank, negative or not a number. */
export function parseNumber(text: string): number | null {
  const clean = text.replace(/[£\s]/g, '').replace(/,(?=\d{3}(\D|$))/g, '')
  if (!/^(\d+(\.\d*)?|\.\d+)$/.test(clean)) return null
  const n = Number(clean)
  return Number.isFinite(n) ? n : null
}

/** A typed amount in pounds, as pence. Null when it cannot be read. */
export function parsePounds(text: string): number | null {
  const n = parseNumber(text)
  return n === null ? null : Math.round(n * 100)
}

/** The id of a new item, topping or sauce. Empty when the name has no letters or digits. */
export const idFromName = (name: string): string => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')

// -- Delivery settings ---------------------------------------------------------

export interface DeliveryForm {
  fee: string
  freeOver: string
  minOrder: string
  radiusKm: string
  pausedTitle: string
  pausedMessage: string
}

export const deliveryFormFrom = (s: StoreDeliverySettings): DeliveryForm => ({
  fee: (s.deliveryFeePence / 100).toFixed(2),
  freeOver: (s.freeDeliveryThresholdPence / 100).toFixed(2),
  minOrder: (s.minOrderPence / 100).toFixed(2),
  radiusKm: String(s.deliveryRadiusMetres / 1000),
  pausedTitle: s.orderingPausedTitle,
  pausedMessage: s.orderingPausedMessage,
})

/** New settings arrived while the form is open: fields nobody typed in follow them, typed ones stay. */
export function reseedDeliveryForm(form: DeliveryForm, seeded: DeliveryForm, latest: DeliveryForm): DeliveryForm {
  const out = { ...form }
  ;(Object.keys(out) as (keyof DeliveryForm)[]).forEach((k) => {
    if (form[k] === seeded[k]) out[k] = latest[k]
  })
  return out
}

/**
 * What saving the form changes. Only fields that differ from the saved settings
 * are returned, so an old form cannot put back, say, the ordering switch.
 */
export function readDeliveryForm(
  form: DeliveryForm,
  saved: StoreDeliverySettings,
): { ok: true; changes: Partial<StoreDeliverySettings>; log: string[] } | { ok: false; message: string } {
  const fee = parsePounds(form.fee)
  const freeOver = parsePounds(form.freeOver)
  const minOrder = parsePounds(form.minOrder)
  const km = parseNumber(form.radiusKm)
  const title = form.pausedTitle.trim()
  const message = form.pausedMessage.trim()
  if (fee === null) return { ok: false, message: 'Delivery charge: type an amount such as 2.75 (0 for free).' }
  if (freeOver === null) return { ok: false, message: 'Free delivery from: type an amount such as 25.00.' }
  if (minOrder === null) return { ok: false, message: 'Minimum delivery order: type an amount such as 10.00 (0 for none).' }
  if (km === null || km <= 0) return { ok: false, message: 'Delivery distance: type a number of kilometres such as 5.' }
  if (!title || !message) return { ok: false, message: 'Customers read the "ordering is off" title and message, so neither can be blank.' }

  const next = {
    deliveryFeePence: fee,
    freeDeliveryThresholdPence: freeOver,
    minOrderPence: minOrder,
    deliveryRadiusMetres: Math.min(30000, Math.max(500, Math.round(km * 1000))),
    orderingPausedTitle: title,
    orderingPausedMessage: message,
  }
  const changes: Partial<StoreDeliverySettings> = {}
  const log: string[] = []
  const note = <K extends keyof typeof next>(key: K, label: string, show: (v: (typeof next)[K]) => string) => {
    if (next[key] === saved[key]) return
    Object.assign(changes, { [key]: next[key] })
    log.push(`${label}: ${show(saved[key] as (typeof next)[K])} -> ${show(next[key])}`)
  }
  note('deliveryFeePence', 'delivery charge', money)
  note('freeDeliveryThresholdPence', 'free delivery from', money)
  note('minOrderPence', 'minimum delivery order', money)
  note('deliveryRadiusMetres', 'delivery distance', (m) => `${m / 1000} km`)
  note('orderingPausedTitle', 'ordering off title', (t) => `"${t}"`)
  note('orderingPausedMessage', 'ordering off message', (t) => `"${t}"`)
  return { ok: true, changes, log }
}

// -- Vouchers ------------------------------------------------------------------

export function readPromoForm(form: {
  code: string
  type: 'percent' | 'fixed'
  discount: string
  minOrder: string
  description: string
}): { ok: true; promo: PromoCode } | { ok: false; message: string } {
  const code = form.code.trim().toUpperCase()
  if (!/^[A-Z0-9][A-Z0-9-]*$/.test(code)) return { ok: false, message: 'Voucher code: use letters, numbers and dashes only.' }
  if (LOYALTY_REWARD_PREFIXES.some((p) => code === p || code.startsWith(`${p}-`)))
    return { ok: false, message: `${code} is kept for Spud Club rewards. Pick another code.` }
  const minOrderPence = parsePounds(form.minOrder)
  if (minOrderPence === null) return { ok: false, message: 'Minimum order: type an amount such as 10.00 (0 for none).' }
  const description = form.description.trim() || `${code} discount voucher`
  const base = { code, minOrderPence, description, active: true }
  if (form.type === 'percent') {
    const percent = parseNumber(form.discount)
    if (percent === null || percent < 1 || percent > 100) return { ok: false, message: 'Discount: type a percentage from 1 to 100.' }
    return { ok: true, promo: { ...base, discountPercent: percent } }
  }
  const pence = parsePounds(form.discount)
  if (pence === null || pence <= 0) return { ok: false, message: 'Discount: type an amount above £0.' }
  return { ok: true, promo: { ...base, discountPence: pence } }
}

export const promoBenefit = (p: Pick<PromoCode, 'discountPercent' | 'discountPence'>): string =>
  p.discountPercent ? `${p.discountPercent}% off` : `${money(p.discountPence || 0)} off`

/** No 0/O or 1/I: customers read these out and type them in. */
const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

/** A £5 courtesy voucher for one customer. The code cannot be guessed from their name and stops working after 30 days. */
export function courtesyVoucher(customerName: string, now: Date = new Date()): PromoCode {
  const first = customerName.trim().split(/\s+/)[0].toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12) || 'GUEST'
  const random = [...crypto.getRandomValues(new Uint8Array(6))].map((b) => CODE_LETTERS[b % CODE_LETTERS.length]).join('')
  const expires = new Date(now)
  expires.setDate(expires.getDate() + 30)
  return {
    code: `VIP-${first}-${random}`,
    discountPence: 500,
    minOrderPence: 1000,
    description: '£5.00 courtesy voucher',
    active: true,
    expiresAt: expires.toISOString(),
  }
}

// -- Allergens -----------------------------------------------------------------

/** How each of the 14 is written on products (the same words the menu already uses). */
const STORED_NAMES: Record<AllergenId, string> = {
  gluten: 'Gluten',
  dairy: 'Dairy',
  egg: 'Egg',
  fish: 'Fish',
  mustard: 'Mustard',
  celery: 'Celery',
  sesame: 'Sesame',
  soya: 'Soya',
  peanuts: 'Peanuts',
  nuts: 'Nuts',
  crustaceans: 'Crustaceans',
  molluscs: 'Molluscs',
  lupin: 'Lupin',
  sulphites: 'Sulphites',
}

export const ALLERGEN_CHOICES = UK_14_ALLERGENS.map(({ id, name, icon }) => ({ stored: STORED_NAMES[id], name, icon }))

/** The same allergen written another way. Whole words only: "Peanuts" must never turn into "Nuts". */
const SAME_AS: Record<string, string> = {
  milk: 'Dairy',
  'milk / dairy': 'Dairy',
  eggs: 'Egg',
  soy: 'Soya',
  peanut: 'Peanuts',
  nut: 'Nuts',
  'tree nuts': 'Nuts',
  crustacean: 'Crustaceans',
  mollusc: 'Molluscs',
  sulphite: 'Sulphites',
  sulfites: 'Sulphites',
  'sulphur dioxide': 'Sulphites',
}

export const NO_ALLERGENS = 'None'

/** Saved allergen names in the words the buttons use. Text we do not know is kept as it is. */
export function toAllergenChoices(saved: string[] | undefined): string[] {
  const out: string[] = []
  for (const entry of saved || []) {
    const text = entry.trim()
    if (!text) continue
    const lower = text.toLowerCase()
    const known = lower === 'none' ? NO_ALLERGENS : SAME_AS[lower] ?? ALLERGEN_CHOICES.find((c) => c.stored.toLowerCase() === lower)?.stored
    const value = known ?? text
    if (!out.includes(value)) out.push(value)
  }
  // "None" next to a real allergen is a leftover: the allergen wins.
  return out.length > 1 ? out.filter((a) => a !== NO_ALLERGENS) : out
}

/** Toppings and sauces keep their allergens as one text, e.g. "Egg, Mustard". */
export const optionAllergens = (text: string | undefined): string[] => toAllergenChoices((text || '').split(','))
export const optionAllergenText = (chosen: string[]): string | undefined => chosen.join(', ') || undefined

/** Why a new topping or sauce cannot be added, or null. Both lists share their ids: orders look options up in either. */
export function newOptionProblem(name: string, existing: { id: string; label: string }[]): string | null {
  const id = idFromName(name)
  if (!id) return 'Type a name with letters or numbers.'
  const same = existing.find((o) => o.id === id)
  return same ? `"${same.label}" is already on the list. Use a different name, or change that one.` : null
}

// -- Audit trail ---------------------------------------------------------------

const yesNo = (v: unknown) => (v ? 'yes' : 'no')

/** What changed on a product, as "price £4.45 -> £4.95". Empty when nothing did. Never contains the photo itself. */
export function describeProductChanges(before: Product, after: Product): string[] {
  const out: string[] = []
  const note = (label: string, a: string, b: string) => {
    if (a !== b) out.push(`${label} ${a} -> ${b}`)
  }
  const tillPrice = (p: Product) => (typeof p.storePrice === 'number' && p.storePrice !== p.price ? money(p.storePrice) : 'same as website')
  const list = (names: string[] | undefined) => (names && names.length > 0 ? names.join(', ') : 'not set')
  const size = (p: Product) => p.size || 'Regular'
  note('name', before.name, after.name)
  note('price', money(before.price), money(after.price))
  note('till price', tillPrice(before), tillPrice(after))
  note('VAT', `${before.vatRate ?? 20}%`, `${after.vatRate ?? 20}%`)
  note('cost', money(before.costPrice ?? 0), money(after.costPrice ?? 0))
  note('category', before.category, after.category)
  note('size', size(before), size(after))
  note('sold on', before.channelVisibility || 'all', after.channelVisibility || 'all')
  note('on sale', yesNo(before.available), yesNo(after.available))
  note('stock', String(before.stockQuantity ?? '-'), String(after.stockQuantity ?? '-'))
  note('allergens', list(before.allergens), list(after.allergens))
  note('gluten-free', yesNo(before.glutenFree), yesNo(after.glutenFree))
  note('vegetarian', yesNo(before.vegetarian), yesNo(after.vegetarian))
  note('halal', yesNo(before.halalFriendly), yesNo(after.halalFriendly))
  note('barcode', before.barcode || '-', after.barcode || '-')
  if (before.description !== after.description) out.push('description changed')
  if (before.image !== after.image) out.push('photo changed')
  return out
}

/** What changed in the weekly opening hours, day by day. */
export function describeHoursChanges(
  before: Record<string, { openTime: string; closeTime: string; isClosed: boolean }> | undefined,
  after: Record<string, { openTime: string; closeTime: string; isClosed: boolean }> | undefined,
): string[] {
  const show = (d?: { openTime: string; closeTime: string; isClosed: boolean }) => (!d ? 'not set' : d.isClosed ? 'closed' : `${d.openTime}-${d.closeTime}`)
  return Object.keys(after || {})
    .filter((day) => show(before?.[day]) !== show(after?.[day]))
    .map((day) => `${day} ${show(before?.[day])} -> ${show(after?.[day])}`)
}
