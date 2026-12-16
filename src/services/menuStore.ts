/**
 * DYNAMIC REACTIVE MENU & STORE CONFIGURATION STORE
 * --------------------------------------------------
 * Handles real-time persistence and cross-tab synchronization of:
 * - Products (Full CRUD: Add, Edit, Delete, Stock 86'ing)
 * - Extra Toppings & Sauces
 * - Promotional Vouchers & Discount Codes
 * - Store Hours, Announcement Banners, and Operational Settings
 */
import {
  PRODUCTS as DEFAULT_PRODUCTS,
  SPUD_EXTRAS as DEFAULT_EXTRAS,
  SAUCES as DEFAULT_SAUCES,
  CATEGORIES as DEFAULT_CATEGORIES,
  migrateSpudExtras,
  MINI_SPUD_OFFER,
  SPUD_EXTRAS_REV,
  type Product,
  type Option,
  type Category,
} from '../data/menu'
import { DEFAULT_STORE_HOURS, SITE, parseTimeToDecimalHours, type StoreHoursConfig } from '../data/site'
import { logAuditEvent } from './auditStore'
import { findRewardVoucher, LOYALTY_REWARD_PREFIXES } from './loyaltyStore'
import { getDocSyncState, markDocChanged, queueStockDelta, queueStockSet, registerDoc, registerStock, subscribeSyncStatus } from './cloudSync'
import { setItemMakingRoom } from './sync/storageSpace'
import { listsGluten } from '../utils/allergens'
import type { CartLine } from '../hooks/useCart'

export interface PromoCode {
  code: string
  discountPercent?: number
  discountPence?: number
  minOrderPence?: number
  description: string
  active: boolean
  expiresAt?: string
}

export interface DailyHours {
  openTime: string
  closeTime: string
  isClosed: boolean
}

export interface StoreSettings {
  storeName: string
  phone: string
  address: string
  openTime: string // Legacy fallback
  closeTime: string // Legacy fallback
  weeklyHours?: Record<string, DailyHours>
  customCategories?: Category[]
  announcementBanner: {
    enabled: boolean
    text: string
    highlight: string
    linkText?: string
    linkHref?: string
  }
  zone1FeePence: number
  zone1FreeThresholdPence: number
  zone2FeePence: number
  zone2FreeThresholdPence: number
  /** Printed on receipts and the Z-report. Leave blank if the shop is not VAT-registered. */
  vatNumber?: string
  /** Real profile URLs; a link is hidden until it is set. */
  social?: { instagram?: string; facebook?: string; googleReviews?: string }
}

const PRODUCTS_STORAGE_KEY = 'just_spuds_dynamic_products_v1'
const EXTRAS_STORAGE_KEY = 'just_spuds_dynamic_extras_v1'
const SAUCES_STORAGE_KEY = 'just_spuds_dynamic_sauces_v1'
const PROMOS_STORAGE_KEY = 'just_spuds_dynamic_promos_v1'
const SETTINGS_STORAGE_KEY = 'just_spuds_dynamic_settings_v1'
/** The menu as it was just before the last "Reset", so a mistake can be undone. */
const MENU_BACKUP_KEY = 'just_spuds_menu_backup_v1'

const DEFAULT_PROMOS: PromoCode[] = [
  {
    code: SITE.offer.code, // "FIRSTSPUD" / "DIRECT10"
    discountPence: 275,
    minOrderPence: 500,
    description: 'Free First Drink Offer (£2.75 discount on orders with drink)',
    active: true,
  },
  {
    code: 'SPUD10',
    discountPercent: 10,
    minOrderPence: 1000,
    description: '10% Off Orders Over £10',
    active: true,
  },
  {
    code: 'LUNCHDEAL',
    discountPence: 195,
    minOrderPence: 700,
    description: 'Free Meal Deal Upgrade (£1.95 discount)',
    active: true,
  },
]
// Spud Club rewards are NOT shop vouchers: each claim issues a one-off code to
// that customer (services/loyaltyStore.ts). As plain codes, "FREESPUD" gave
// anyone £6.50 off any order, as often as they liked.

const defaultDailyHours = { openTime: '11:00', closeTime: '22:00', isClosed: false }

const toClock = (decimal: number) => `${String(Math.floor(decimal)).padStart(2, '0')}:${String(Math.round((decimal % 1) * 60)).padStart(2, '0')}`
/** Seeded from the confirmed business hours in data/site.ts (every day 11:00–22:00). */
const DEFAULT_WEEKLY_HOURS: Record<string, DailyHours> = Object.fromEntries(
  SITE.openingHours.schedule.map((d) => [d.day, { openTime: toClock(d.openHour), closeTime: toClock(d.closeHour), isClosed: false }]),
)

const DEFAULT_SETTINGS: StoreSettings = {
  storeName: SITE.name,
  phone: SITE.phone,
  address: `${SITE.address.line1}, ${SITE.address.line2}, ${SITE.address.town} ${SITE.address.postcode}`,
  openTime: '11:00',
  closeTime: '22:00',
  weeklyHours: DEFAULT_WEEKLY_HOURS,
  announcementBanner: {
    // Off until the owner writes one.
    enabled: false,
    text: '',
    highlight: '🔥 Fresh British King Edwards Roasting Daily',
    linkText: 'Order Fresh Now →',
    linkHref: '/menu',
  },
  zone1FeePence: 200,
  zone1FreeThresholdPence: 1500,
  zone2FeePence: 350,
  zone2FreeThresholdPence: 2500,
}

// Broadcast Channel for instantaneous cross-tab synchronization
let menuChannel: BroadcastChannel | null = null
try {
  if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
    menuChannel = new BroadcastChannel('just_spuds_menu_sync')
  }
} catch {
  // Graceful fallback
}

type MenuListener = () => void
const menuListeners = new Set<MenuListener>()

function notifyListeners() {
  menuListeners.forEach((fn) => fn())
  menuChannel?.postMessage({ type: 'MENU_UPDATED', timestamp: Date.now() })
}

// -------------------------------------------------------------
// PRODUCTS CRUD & CENTRAL INVENTORY ENGINE
// -------------------------------------------------------------
/** A built-in offer the owner deleted: kept in the list so it is not added back, but shown nowhere. */
type StoredProduct = Product & { hidden?: boolean }

/** What older versions filled in for an item without a barcode: the same number for nearly every item. */
const legacyBarcode = (id: string) => '5060' + id.replace(/\D/g, '').padEnd(8, '0')

/**
 * The barcode of an item that has none of its own. Always the same for the same
 * item, different for every item, and in the number range kept for use inside a
 * shop (20...), so it is never a real product's barcode.
 */
function inStoreBarcode(id: string): string {
  let a = 5381
  let b = 52711
  for (let i = 0; i < id.length; i++) {
    a = ((a * 33) ^ id.charCodeAt(i)) >>> 0
    b = ((b * 31) ^ id.charCodeAt(i)) >>> 0
  }
  const body = '20' + String(a % 100000).padStart(5, '0') + String(b % 100000).padStart(5, '0')
  const sum = [...body].reduce((n, d, i) => n + Number(d) * (i % 2 === 0 ? 1 : 3), 0)
  return body + ((10 - (sum % 10)) % 10)
}

function normalizeProduct<T extends Product>(p: T): T {
  const price = typeof p.price === 'number' ? p.price : 450
  // A counter price only exists while it is a real, different figure — so an
  // item the owner has put back in step with the website carries one price again.
  const storePrice =
    typeof p.storePrice === 'number' && p.storePrice >= 0 && Math.round(p.storePrice) !== Math.round(price)
      ? Math.round(p.storePrice)
      : undefined
  // A dish that lists gluten is never shown as gluten-free, whatever was ticked.
  const glutenFree = Boolean(p.glutenFree) && !listsGluten(p.allergens)
  return {
    ...p,
    glutenFree,
    ...(!glutenFree && p.tags ? { tags: p.tags.filter((t) => !/gluten[- ]?free/i.test(t)) } : {}),
    price,
    ...(storePrice === undefined ? { storePrice: undefined } : { storePrice }),
    available: p.available !== false,
    stockQuantity: typeof p.stockQuantity === 'number' ? p.stockQuantity : 45,
    lowStockThreshold: typeof p.lowStockThreshold === 'number' ? p.lowStockThreshold : 5,
    costPrice: typeof p.costPrice === 'number' ? p.costPrice : Math.round(price * 0.32),
    vatRate: typeof p.vatRate === 'number' ? p.vatRate : 20,
    channelVisibility: p.channelVisibility || 'all',
    barcode: p.barcode && p.barcode !== legacyBarcode(p.id) ? p.barcode : inStoreBarcode(p.id),
  }
}

/** Every stored item, including hidden ones. Use this one when the list is written back. */
function readProducts(): StoredProduct[] {
  if (typeof window === 'undefined') return DEFAULT_PRODUCTS.map(normalizeProduct)
  try {
    const raw = localStorage.getItem(PRODUCTS_STORAGE_KEY)
    if (!raw) {
      const normalizedDefaults = DEFAULT_PRODUCTS.map(normalizeProduct)
      localStorage.setItem(PRODUCTS_STORAGE_KEY, JSON.stringify(normalizedDefaults))
      return normalizedDefaults
    }
    const parsed: StoredProduct[] = JSON.parse(raw)
    // Menus saved before the counter offer existed: show it without writing the
    // list back (a write here could publish a stale menu over newer prices).
    // Editing it in Admin saves it for real; deleting it keeps a hidden copy.
    const withOffer = parsed.some((p) => p.id === MINI_SPUD_OFFER.id) ? parsed : [...parsed, MINI_SPUD_OFFER]
    return withOffer.map(normalizeProduct)
  } catch {
    return DEFAULT_PRODUCTS.map(normalizeProduct)
  }
}

export function getProducts(): Product[] {
  return readProducts().filter((p) => !p.hidden)
}

export function getProductById(id: string): Product | undefined {
  const products = getProducts()
  return products.find((p) => p.id === id)
}

export function getProductByBarcode(barcode: string): Product | undefined {
  if (!barcode) return undefined
  const cleaned = barcode.trim().toLowerCase()
  const products = getProducts()
  return products.find(
    (p) => (p.barcode && p.barcode.toLowerCase() === cleaned) || p.id.toLowerCase() === cleaned
  )
}

/** Products the public storefront may list. In-store exclusives are hidden entirely. */
export function isListedOnline(p: Product): boolean {
  return p.channelVisibility !== 'in_store_only'
}

/** Products the till may ring up. Online-only items never appear on the counter grid. */
export function isListedInStore(p: Product): boolean {
  return p.channelVisibility !== 'online_only'
}

export function getOnlineProducts(): Product[] {
  return getProducts().filter(isListedOnline)
}

/** Direct product-page lookup: an in-store exclusive should 404 online, not render. */
export function getOnlineProductById(id: string): Product | undefined {
  const p = getProductById(id)
  return p && isListedOnline(p) ? p : undefined
}

export function getInStoreProducts(): Product[] {
  return getProducts().filter(isListedInStore)
}

export function isOutOfStock(p: Pick<Product, 'stockQuantity'>): boolean {
  return typeof p.stockQuantity === 'number' && p.stockQuantity <= 0
}

export function getLowStockProducts(): Product[] {
  return getProducts().filter((p) => {
    const qty = p.stockQuantity ?? 0
    const threshold = p.lowStockThreshold ?? 5
    return qty <= threshold
  })
}

/**
 * Atomically deducts stock for paid/confirmed order lines across web, till, and phone.
 */
export function deductStockForOrderLines(lines: CartLine[], orderId: string, actor = 'System'): void {
  if (typeof window === 'undefined' || !lines || lines.length === 0) return
  try {
    const current = readProducts()
    let changed = false
    const deductedItems: string[] = []

    const updated = current.map((prod) => {
      const lineMatches = lines.filter((l) => l.productId === prod.id || l.name === prod.name)
      if (lineMatches.length === 0) return prod

      const totalQty = lineMatches.reduce((sum, l) => sum + (l.qty || 1), 0)
      const currentStock = typeof prod.stockQuantity === 'number' ? prod.stockQuantity : 45
      const newStock = Math.max(0, currentStock - totalQty)
      changed = true
      deductedItems.push(`${prod.name} (-${totalQty} -> ${newStock})`)
      queueStockDelta(prod.id, -totalQty)

      return {
        ...prod,
        stockQuantity: newStock,
        available: newStock > 0 && prod.available,
      }
    })

    if (changed) {
      localStorage.setItem(PRODUCTS_STORAGE_KEY, JSON.stringify(updated))
      notifyListeners()
      logAuditEvent(
        actor,
        'stock.order_deducted',
        `#${orderId}`,
        deductedItems.join(', ')
      )
    }
  } catch (err) {
    console.error('Failed to deduct stock for order', err)
  }
}

/**
 * Restores stock when an order is cancelled or refunded before food preparation.
 */
export function restoreStockForOrderLines(
  lines: CartLine[],
  orderId: string,
  actor = 'Manager',
  reason = 'Order Cancelled / Refunded'
): void {
  if (typeof window === 'undefined' || !lines || lines.length === 0) return
  try {
    const current = readProducts()
    let changed = false
    const restoredItems: string[] = []

    const updated = current.map((prod) => {
      const lineMatches = lines.filter((l) => l.productId === prod.id || l.name === prod.name)
      if (lineMatches.length === 0) return prod

      const totalQty = lineMatches.reduce((sum, l) => sum + (l.qty || 1), 0)
      const currentStock = typeof prod.stockQuantity === 'number' ? prod.stockQuantity : 0
      const newStock = currentStock + totalQty
      changed = true
      restoredItems.push(`${prod.name} (+${totalQty} -> ${newStock})`)
      queueStockDelta(prod.id, totalQty)

      // Only re-enable if the product was disabled *because* it ran out. A manual
      // 86 by a manager (available=false with stock still on hand) must survive.
      return {
        ...prod,
        stockQuantity: newStock,
        available: prod.available || currentStock <= 0,
      }
    })

    if (changed) {
      localStorage.setItem(PRODUCTS_STORAGE_KEY, JSON.stringify(updated))
      notifyListeners()
      logAuditEvent(
        actor,
        'stock.order_restored',
        `#${orderId}`,
        `Reason: ${reason} | ${restoredItems.join(', ')}`
      )
    }
  } catch (err) {
    console.error('Failed to restore stock for order', err)
  }
}

/**
 * Manual stock quantity adjustment with manager audit trail.
 */
export function adjustProductStock(
  productId: string,
  newQuantity: number,
  actor: string,
  reason: string
): boolean {
  if (typeof window === 'undefined') return false
  try {
    const current = readProducts()
    const index = current.findIndex((p) => p.id === productId)
    if (index < 0) return false

    const oldQty = current[index].stockQuantity ?? 0
    const qty = Math.max(0, newQuantity)
    const updated = [...current]
    updated[index] = {
      ...updated[index],
      stockQuantity: qty,
      // Same rule as restore: a stock-out disables, a restock only re-enables if
      // the stock-out was the reason it went off sale.
      available: qty > 0 && (updated[index].available || oldQty <= 0),
    }

    localStorage.setItem(PRODUCTS_STORAGE_KEY, JSON.stringify(updated))
    notifyListeners()
    queueStockSet(productId, qty)
    // Availability is part of the published menu, so a restock re-enables it everywhere.
    if (updated[index].available !== current[index].available) markDocChanged('menu.products')
    logAuditEvent(
      actor,
      'stock.manual_adjustment',
      updated[index].name,
      `Changed from ${oldQty} to ${qty} | Reason: ${reason}`
    )
    return true
  } catch (err) {
    console.error('Failed to adjust product stock', err)
    return false
  }
}

/** False = it could not be stored (the device is full), so nothing changed. */
export function saveProduct(product: Product): boolean {
  if (typeof window === 'undefined') return false
  try {
    const current = readProducts()
    const index = current.findIndex((p) => p.id === product.id)
    const previousQty = index >= 0 ? current[index].stockQuantity : undefined
    let updated: StoredProduct[]
    if (index >= 0) {
      // Same rule as a restock: an item that came off sale because it ran out goes
      // back on. One a manager took off with stock still on hand stays off.
      const restocked = (previousQty ?? 0) <= 0 && (product.stockQuantity ?? 0) > 0
      updated = [...current]
      updated[index] = restocked ? { ...product, available: true } : product
    } else {
      updated = [product, ...current]
    }
    if (!setItemMakingRoom(PRODUCTS_STORAGE_KEY, JSON.stringify(updated))) return false
    notifyListeners()
    markDocChanged('menu.products')
    // The menu document carries no stock, so a new product or an edited count goes separately.
    if (typeof product.stockQuantity === 'number' && product.stockQuantity !== previousQty) queueStockSet(product.id, product.stockQuantity)
    return true
  } catch (err) {
    console.error('Failed to save product', err)
    return false
  }
}

export function deleteProduct(productId: string): void {
  if (typeof window === 'undefined') return
  try {
    const current = readProducts()
    // The counter offer is added to any menu that lacks it, so a deleted one is
    // kept hidden. Screens still on an older version show it as sold out.
    const updated =
      productId === MINI_SPUD_OFFER.id
        ? current.map((p) => (p.id === productId ? { ...p, available: false, hidden: true } : p))
        : current.filter((p) => p.id !== productId)
    localStorage.setItem(PRODUCTS_STORAGE_KEY, JSON.stringify(updated))
    notifyListeners()
    markDocChanged('menu.products')
  } catch (err) {
    console.error('Failed to delete product', err)
  }
}

export function batchAdjustCategoryPrices(category: string, deltaPence: number): number {
  if (typeof window === 'undefined') return 0
  try {
    const current = readProducts()
    let count = 0
    const updated = current.map((p) => {
      if (!p.hidden && (category === 'ALL' || p.category === category)) {
        count++
        const newPrice = Math.max(50, p.price + deltaPence)
        // An item with its own counter price moves by the same amount, so the
        // gap the owner set between the till and the website is kept.
        const newStorePrice = typeof p.storePrice === 'number' ? Math.max(50, p.storePrice + deltaPence) : undefined
        return normalizeProduct({ ...p, price: newPrice, storePrice: newStorePrice })
      }
      return p
    })
    localStorage.setItem(PRODUCTS_STORAGE_KEY, JSON.stringify(updated))
    notifyListeners()
    markDocChanged('menu.products')
    return count
  } catch (err) {
    console.error('Failed to batch adjust prices', err)
    return 0
  }
}

// -------------------------------------------------------------
// EXTRAS / TOPPINGS CRUD
// -------------------------------------------------------------
export function getExtras(): Option[] {
  if (typeof window === 'undefined') return DEFAULT_EXTRAS
  try {
    const raw = localStorage.getItem(EXTRAS_STORAGE_KEY)
    if (!raw) {
      localStorage.setItem(EXTRAS_STORAGE_KEY, JSON.stringify(DEFAULT_EXTRAS))
      return DEFAULT_EXTRAS
    }
    // Read through the price-list migration, so every screen charges the same
    // prices even before this device has published the migrated list.
    return migrateSpudExtras(JSON.parse(raw)).list
  } catch {
    return DEFAULT_EXTRAS
  }
}

export function saveExtra(extra: Option): void {
  if (typeof window === 'undefined') return
  try {
    const current = getExtras()
    const index = current.findIndex((e) => e.id === extra.id)
    // Anything saved here is already on the current price list; never migrate it again.
    const stamped: Option = { ...extra, rev: Math.max(extra.rev ?? 0, SPUD_EXTRAS_REV) }
    let updated: Option[]
    if (index >= 0) {
      updated = [...current]
      updated[index] = stamped
    } else {
      updated = [...current, stamped]
    }
    localStorage.setItem(EXTRAS_STORAGE_KEY, JSON.stringify(updated))
    notifyListeners()
    markDocChanged('menu.extras')
  } catch (err) {
    console.error('Failed to save extra topping', err)
  }
}

export function deleteExtra(extraId: string): void {
  if (typeof window === 'undefined') return
  try {
    const current = getExtras()
    const updated = current.filter((e) => e.id !== extraId)
    localStorage.setItem(EXTRAS_STORAGE_KEY, JSON.stringify(updated))
    notifyListeners()
    markDocChanged('menu.extras')
  } catch (err) {
    console.error('Failed to delete extra topping', err)
  }
}

/**
 * Single availability check, covering BOTH mechanisms that can take an item off sale.
 *
 * There were two independent systems: staff 86'ing via orderStore's stock overrides
 * (which every customer surface honoured) and the admin product editor's `available`
 * flag (which nothing read at all, so switching it off did nothing). This reconciles
 * them so either route actually removes the item from sale.
 *
 * The stock override is passed in rather than imported to keep menuStore free of a
 * dependency on orderStore.
 */
export function isProductSoldOut(
  product: Pick<Product, 'id' | 'available' | 'stockQuantity'>,
  stockOverrides: Record<string, boolean>,
): boolean {
  // An explicit staff toggle is the most recent, most specific signal — it wins.
  if (typeof stockOverrides[product.id] === 'boolean') {
    return stockOverrides[product.id] === false
  }
  return product.available === false || isOutOfStock(product)
}

// -------------------------------------------------------------
// SAUCES CRUD
// -------------------------------------------------------------
export function getSauces(): Option[] {
  if (typeof window === 'undefined') return DEFAULT_SAUCES
  try {
    const raw = localStorage.getItem(SAUCES_STORAGE_KEY)
    if (!raw) {
      localStorage.setItem(SAUCES_STORAGE_KEY, JSON.stringify(DEFAULT_SAUCES))
      return DEFAULT_SAUCES
    }
    return JSON.parse(raw)
  } catch {
    return DEFAULT_SAUCES
  }
}

export function saveSauce(sauce: Option): void {
  if (typeof window === 'undefined') return
  try {
    const current = getSauces()
    const index = current.findIndex((s) => s.id === sauce.id)
    let updated: Option[]
    if (index >= 0) {
      updated = [...current]
      updated[index] = sauce
    } else {
      updated = [...current, sauce]
    }
    localStorage.setItem(SAUCES_STORAGE_KEY, JSON.stringify(updated))
    notifyListeners()
    markDocChanged('menu.sauces')
  } catch (err) {
    console.error('Failed to save sauce', err)
  }
}

export function deleteSauce(sauceId: string): void {
  if (typeof window === 'undefined') return
  try {
    const current = getSauces()
    const updated = current.filter((s) => s.id !== sauceId)
    localStorage.setItem(SAUCES_STORAGE_KEY, JSON.stringify(updated))
    notifyListeners()
    markDocChanged('menu.sauces')
  } catch (err) {
    console.error('Failed to delete sauce', err)
  }
}

// -------------------------------------------------------------
// PROMO CODES CRUD
// -------------------------------------------------------------
export function getPromoCodes(): PromoCode[] {
  if (typeof window === 'undefined') return DEFAULT_PROMOS
  try {
    const raw = localStorage.getItem(PROMOS_STORAGE_KEY)
    if (!raw) {
      localStorage.setItem(PROMOS_STORAGE_KEY, JSON.stringify(DEFAULT_PROMOS))
      return DEFAULT_PROMOS
    }
    const parsed: PromoCode[] = JSON.parse(raw)
    // Drop the loyalty reward names a previous build merged in as public vouchers.
    const stored = parsed.filter((p) => !LOYALTY_REWARD_PREFIXES.includes(p.code.toUpperCase()))
    if (stored.length !== parsed.length) localStorage.setItem(PROMOS_STORAGE_KEY, JSON.stringify(stored))
    const existingCodes = new Set(stored.map((p) => p.code.toUpperCase()))
    let hasNew = false
    const merged = [...stored]
    for (const def of DEFAULT_PROMOS) {
      if (!existingCodes.has(def.code.toUpperCase())) {
        merged.push(def)
        hasNew = true
      }
    }
    if (hasNew) {
      localStorage.setItem(PROMOS_STORAGE_KEY, JSON.stringify(merged))
    }
    return merged
  } catch {
    return DEFAULT_PROMOS
  }
}

/** Vouchers that came with the app. Deleting one ends it: it would be added back if it were removed. */
export const isDefaultPromo = (code: string): boolean => DEFAULT_PROMOS.some((p) => p.code.toUpperCase() === code.toUpperCase())

export const isPromoExpired = (promo: Pick<PromoCode, 'expiresAt'>, now: number = Date.now()): boolean =>
  Boolean(promo.expiresAt) && new Date(promo.expiresAt as string).getTime() <= now

/**
 * The voucher a customer typed, if they may use it: an active shop promotion,
 * or a Spud Club reward voucher issued in this browser and not yet used.
 */
export function getRedeemablePromo(code: string): PromoCode | undefined {
  const clean = code.trim().toUpperCase()
  if (!clean) return undefined
  const shop = getPromoCodes().find((p) => p.code.toUpperCase() === clean && p.active && !isPromoExpired(p))
  if (shop) return shop
  const reward = findRewardVoucher(clean)
  if (!reward) return undefined
  return {
    code: reward.code,
    discountPence: reward.discountPence,
    minOrderPence: reward.minOrderPence,
    description: `Spud Club reward: ${reward.title}`,
    active: true,
  }
}

export function savePromoCode(promo: PromoCode): void {
  if (typeof window === 'undefined') return
  try {
    const current = getPromoCodes()
    const index = current.findIndex((p) => p.code.toUpperCase() === promo.code.toUpperCase())
    let updated: PromoCode[]
    if (index >= 0) {
      updated = [...current]
      updated[index] = { ...promo, code: promo.code.toUpperCase() }
    } else {
      updated = [{ ...promo, code: promo.code.toUpperCase() }, ...current]
    }
    localStorage.setItem(PROMOS_STORAGE_KEY, JSON.stringify(updated))
    notifyListeners()
    markDocChanged('menu.promos')
  } catch (err) {
    console.error('Failed to save promo code', err)
  }
}

export function deletePromoCode(code: string): void {
  if (typeof window === 'undefined') return
  try {
    const current = getPromoCodes()
    const updated = isDefaultPromo(code)
      ? current.map((p) => (p.code.toUpperCase() === code.toUpperCase() ? { ...p, active: false } : p))
      : current.filter((p) => p.code.toUpperCase() !== code.toUpperCase())
    localStorage.setItem(PROMOS_STORAGE_KEY, JSON.stringify(updated))
    notifyListeners()
    markDocChanged('menu.promos')
  } catch (err) {
    console.error('Failed to delete promo code', err)
  }
}

// -------------------------------------------------------------
// STORE SETTINGS & ANNOUNCEMENTS
// -------------------------------------------------------------
/**
 * Trading hours for a given date as configured in the admin console, falling
 * back to the confirmed defaults if unset or malformed. Used by the storefront
 * status banner and by checkout, so both agree on whether an order is accepted.
 */
export function getConfiguredHours(date: Date = new Date()): StoreHoursConfig {
  try {
    const settings = getStoreSettings()
    const dayName = date.toLocaleDateString('en-GB', { weekday: 'long' })
    const daily = settings.weeklyHours?.[dayName] ?? defaultDailyHours
    return {
      openHour: parseTimeToDecimalHours(daily.openTime) ?? DEFAULT_STORE_HOURS.openHour,
      closeHour: parseTimeToDecimalHours(daily.closeTime) ?? DEFAULT_STORE_HOURS.closeHour,
      isClosed: Boolean(daily.isClosed),
    }
  } catch {
    return DEFAULT_STORE_HOURS
  }
}

export function getStoreSettings(): StoreSettings {
  if (typeof window === 'undefined') return DEFAULT_SETTINGS
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY)
    if (!raw) {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(DEFAULT_SETTINGS))
      return DEFAULT_SETTINGS
    }
    const parsed = JSON.parse(raw) as StoreSettings
    if (!parsed.weeklyHours) {
      parsed.weeklyHours = DEFAULT_SETTINGS.weeklyHours
    }
    return parsed
  } catch {
    return DEFAULT_SETTINGS
  }
}

export function getCategories(): Category[] {
  const settings = getStoreSettings()
  const custom = settings.customCategories || []
  return [...DEFAULT_CATEGORIES, ...custom]
}

export function saveStoreSettings(settings: StoreSettings): void {
  if (typeof window === 'undefined') return
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings))
    notifyListeners()
    markDocChanged('store.settings')
  } catch (err) {
    console.error('Failed to save store settings', err)
  }
}

// -------------------------------------------------------------
// RESET THE MENU TO DEFAULTS
// -------------------------------------------------------------
interface MenuBackup {
  at: string
  products: StoredProduct[]
  extras: Option[]
  sauces: Option[]
}

/** Writes all three menu lists and publishes them. Stock counts are not part of it. */
function writeMenu(products: StoredProduct[], extras: Option[], sauces: Option[]) {
  localStorage.setItem(PRODUCTS_STORAGE_KEY, JSON.stringify(products))
  localStorage.setItem(EXTRAS_STORAGE_KEY, JSON.stringify(extras))
  localStorage.setItem(SAUCES_STORAGE_KEY, JSON.stringify(sauces))
  notifyListeners()
  ;['menu.products', 'menu.extras', 'menu.sauces'].forEach((doc) => markDocChanged(doc))
}

/** The same items with the stock counts this device has now. Items it did not have count as new stock. */
function withCurrentStock(list: StoredProduct[]): StoredProduct[] {
  const counts = new Map(readProducts().map((p) => [p.id, p.stockQuantity]))
  return list.map((item) => {
    const p = normalizeProduct(item)
    const qty = counts.get(p.id)
    if (qty === undefined) queueStockSet(p.id, p.stockQuantity ?? 45)
    return qty === undefined ? p : { ...p, stockQuantity: qty }
  })
}

/**
 * Puts products, toppings and sauces back to the original list. Stock counts,
 * vouchers, hours and shop details are kept. Returns how many items the old menu
 * had, or null when it could not be saved.
 */
export function resetMenuToDefaults(): number | null {
  if (typeof window === 'undefined') return null
  try {
    const old = readProducts()
    try {
      const backup: MenuBackup = { at: new Date().toISOString(), products: old, extras: getExtras(), sauces: getSauces() }
      localStorage.setItem(MENU_BACKUP_KEY, JSON.stringify(backup))
    } catch {
      // No room for a copy: an older one would bring back the wrong menu.
      localStorage.removeItem(MENU_BACKUP_KEY)
    }
    writeMenu(withCurrentStock(DEFAULT_PRODUCTS), DEFAULT_EXTRAS, DEFAULT_SAUCES)
    return old.filter((p) => !p.hidden).length
  } catch (err) {
    console.error('Failed to reset menu', err)
    return null
  }
}

function readMenuBackup(): MenuBackup | null {
  try {
    const backup = JSON.parse(localStorage.getItem(MENU_BACKUP_KEY) || 'null') as MenuBackup | null
    return backup && Array.isArray(backup.products) && Array.isArray(backup.extras) && Array.isArray(backup.sauces) ? backup : null
  } catch {
    return null
  }
}

/** When the menu was last reset on this device, if that can still be undone. */
export function getMenuBackupTime(): string | null {
  return readMenuBackup()?.at ?? null
}

/** Undoes the last reset. Stock counts stay as they are now. */
export function restoreMenuBackup(): boolean {
  const backup = readMenuBackup()
  if (!backup) return false
  try {
    writeMenu(withCurrentStock(backup.products), backup.extras, backup.sauces)
    localStorage.removeItem(MENU_BACKUP_KEY)
    return true
  } catch (err) {
    console.error('Failed to bring back the menu', err)
    return false
  }
}

// -------------------------------------------------------------
// REACTIVE SUBSCRIPTION
// -------------------------------------------------------------
export function subscribeMenu(fn: MenuListener): () => void {
  menuListeners.add(fn)

  const handleMessage = (event: MessageEvent) => {
    if (event.data?.type === 'MENU_UPDATED') {
      fn()
    }
  }

  const handleStorage = (event: StorageEvent) => {
    if (
      event.key === PRODUCTS_STORAGE_KEY ||
      event.key === EXTRAS_STORAGE_KEY ||
      event.key === SAUCES_STORAGE_KEY ||
      event.key === PROMOS_STORAGE_KEY ||
      event.key === SETTINGS_STORAGE_KEY
    ) {
      fn()
    }
  }

  menuChannel?.addEventListener('message', handleMessage)
  window.addEventListener('storage', handleStorage)

  return () => {
    menuListeners.delete(fn)
    menuChannel?.removeEventListener('message', handleMessage)
    window.removeEventListener('storage', handleStorage)
  }
}

// -------------------------------------------------------------
// CROSS-DEVICE SYNC (see services/cloudSync.ts)
// -------------------------------------------------------------
if (typeof window !== 'undefined') {
  // Stock counts sync separately (per product, by delta) so a sale on the till and
  // a web order at the same moment both count; the menu document never carries them.
  registerDoc({
    name: 'menu.products',
    storageKey: PRODUCTS_STORAGE_KEY,
    toRemote: (local) =>
      (Array.isArray(local) ? (local as Product[]) : []).map((p) => {
        const { stockQuantity: _stock, ...rest } = p
        return rest
      }),
    fromRemote: (remote, local) => {
      const localStock = new Map((Array.isArray(local) ? (local as Product[]) : []).map((p) => [p.id, p.stockQuantity]))
      return (Array.isArray(remote) ? (remote as Product[]) : []).map((p) =>
        localStock.get(p.id) !== undefined ? { ...p, stockQuantity: localStock.get(p.id) } : p,
      )
    },
    notify: notifyListeners,
  })
  // The counter price list (rev 2) is published only once this device holds the
  // shop's current copy — never from a stale local copy at start-up, which would
  // carry a newer timestamp and overwrite a manager's later edits.
  let republishExtras = false
  registerDoc({
    name: 'menu.extras',
    storageKey: EXTRAS_STORAGE_KEY,
    fromRemote: (remote) => {
      const { list, changed } = migrateSpudExtras(Array.isArray(remote) ? (remote as Option[]) : [])
      republishExtras = changed
      return list
    },
    notify: () => {
      notifyListeners()
      if (republishExtras) {
        republishExtras = false
        setTimeout(() => markDocChanged('menu.extras'), 0)
      }
    },
  })
  // A device that already held the server's copy before the price list changed
  // never re-applies it, so fromRemote above never ran there. Right after a sync
  // the local copy IS the server's; if it is still on the old list, publish the
  // migrated one (only staff devices publish).
  subscribeSyncStatus((status) => {
    if (status.state !== 'synced' || !status.staffDevice || getDocSyncState('menu.extras') !== 'remote') return
    try {
      const raw = localStorage.getItem(EXTRAS_STORAGE_KEY)
      if (!raw) return
      const { list, changed } = migrateSpudExtras(JSON.parse(raw))
      if (!changed) return
      localStorage.setItem(EXTRAS_STORAGE_KEY, JSON.stringify(list))
      markDocChanged('menu.extras')
      notifyListeners()
    } catch {}
  })
  registerDoc({ name: 'menu.sauces', storageKey: SAUCES_STORAGE_KEY, notify: notifyListeners })
  registerDoc({ name: 'menu.promos', storageKey: PROMOS_STORAGE_KEY, notify: notifyListeners })
  registerDoc({ name: 'store.settings', storageKey: SETTINGS_STORAGE_KEY, notify: notifyListeners })

  registerStock({
    levels: () => readProducts().map((p) => ({ id: p.id, qty: p.stockQuantity ?? 0 })),
    apply: (rows) => {
      const current = readProducts()
      const byId = new Map(rows.map((r) => [r.id, r.qty]))
      let changed = false
      const updated = current.map((prod) => {
        if (!byId.has(prod.id)) return prod
        const qty = Math.max(0, byId.get(prod.id) as number)
        const oldQty = prod.stockQuantity ?? 0
        if (qty === oldQty) return prod
        changed = true
        // Same availability rule as a local restock: back on sale only if running
        // out was why it came off. A manager's 86 survives.
        return { ...prod, stockQuantity: qty, available: qty > 0 ? prod.available || oldQty <= 0 : prod.available }
      })
      if (changed) {
        localStorage.setItem(PRODUCTS_STORAGE_KEY, JSON.stringify(updated))
        notifyListeners()
      }
    },
  })
}

// -------------------------------------------------------------
// BUSINESS DETAILS (receipts, contact links, footer)
// -------------------------------------------------------------
export interface BusinessDetails {
  name: string
  phone: string
  /** tel: link form of the phone number. */
  phoneHref: string
  address: string
  addressLines: string[]
  vatNumber?: string
  social: { instagram?: string; facebook?: string; googleReviews?: string }
}

/** An address saved by early builds that never matched the shop's real one. */
const LEGACY_DEFAULT_ADDRESS = 'Market Square, Aylesbury HP20 1EY'
const isRealUrl = (u?: string) => !!u && /^https?:\/\/[^/]+\/.+/.test(u.trim())

/** One source for the shop's name, phone, address and VAT number. */
export function getBusinessDetails(): BusinessDetails {
  const s = getStoreSettings()
  const phone = (s.phone || '').trim() && s.phone !== '01296 000000' ? s.phone.trim() : SITE.phone
  const address = s.address && s.address.trim() && s.address !== LEGACY_DEFAULT_ADDRESS ? s.address.trim() : DEFAULT_SETTINGS.address
  const social = s.social || {}
  return {
    name: (s.storeName || SITE.name).trim(),
    phone,
    phoneHref: `tel:${phone.replace(/[^\d+]/g, '')}`,
    address,
    addressLines: address.split(',').map((l) => l.trim()).filter(Boolean),
    vatNumber: s.vatNumber?.trim() || undefined,
    social: {
      instagram: isRealUrl(social.instagram) ? social.instagram!.trim() : undefined,
      facebook: isRealUrl(social.facebook) ? social.facebook!.trim() : undefined,
      googleReviews: isRealUrl(social.googleReviews) ? social.googleReviews!.trim() : undefined,
    },
  }
}
