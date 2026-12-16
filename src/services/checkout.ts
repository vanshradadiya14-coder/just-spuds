/**
 * CHECKOUT & PAYMENT INTEGRATION SERVICE
 * --------------------------------------
 * Supports simulated and real payment gateways (Card, Apple Pay, Google Pay, Cash on Delivery).
 * Generates official orders and connects to the live tracking engine.
 *
 * Every ordering rule is enforced HERE, not only in the checkout screen, so a
 * basket that reaches this function through any other route (reorder widget,
 * a stale tab, hand-edited storage) meets the same gate: ordering switched on,
 * trading hours, kitchen pause, stock and channel, delivery area and minimum,
 * and — because a basket can outlive the menu it was built from — the prices
 * are recomputed from the live menu and the voucher is re-validated.
 */
import { lineUnitPrice, type CartLine } from '../hooks/useCart'
import {
  createNewOrder,
  discardUnplacedOrder,
  FIRST_ORDER_CODE,
  hasPlacedOrderBefore,
  getKitchenPauseState,
  getMenuStockOverrides,
  isOrderAllowedDuringPause,
  soldOutOptions,
  type Order,
  type PaymentMethod,
  type CustomerInfo,
} from './orderStore'
import { isPhoneBlacklisted } from './blacklistStore'
import { confirmOrderPlaced } from './cloudSync'
import { getBusinessDetails, getConfiguredHours, getProducts, getRedeemablePromo, isProductSoldOut } from './menuStore'
import { markRewardVoucherUsed, recordLoyaltyOrder } from './loyaltyStore'
import { deliveryCharges, getDeliverySettings, SERVICE_FEE_PENCE } from './deliverySettingsStore'
import { getStoreStatus } from '../data/site'
import { validateDeliveryPostcode } from '../data/deliveryZones'
import { absoluteScheduleDate, validateScheduledSlot } from '../utils/scheduling'
import {
  validateCustomerName,
  validateUKPhone,
  validateCustomerEmail,
  validateStreetAddress,
  verifyPostcodeOnline,
} from './customerVerification'

export type Fulfilment = 'collection' | 'delivery'

/** Packaging & service fee added to every web order (pence). */
export { SERVICE_FEE_PENCE }

export interface CheckoutPayload {
  lines: CartLine[]
  fulfilment: 'delivery' | 'pickup'
  customer: CustomerInfo
  paymentMethod?: PaymentMethod
  cardLast4?: string
  cardBrand?: string
  subtotal: number
  deliveryFee: number
  serviceFee: number
  tip: number
  discount: number
  total: number
  /** Voucher the customer applied; re-validated here. */
  promoCode?: string | null
  kitchenNotes?: string
  isScheduled?: boolean
  scheduledFor?: string
  scheduleDate?: string
  scheduleTime?: string
}

export interface CheckoutResult {
  ok: boolean
  orderId?: string
  order?: Order
  redirectUrl?: string
  reason?: string
  /** The order is saved on this phone, but the shop has not confirmed it yet. The tracking page shows whether it has been sent. */
  queued?: boolean
}

export interface PricedBasket {
  lines: CartLine[]
  subtotal: number
  discount: number
  deliveryFee: number
  serviceFee: number
  tip: number
  total: number
  /** Set when a voucher was sent but no longer applies (inactive, or basket under its minimum). */
  promoRejected?: string
}

/**
 * Re-prices a basket from the live menu. Web lines never carry a manager price
 * override (that is a till-only feature), so one arriving here is dropped.
 */
export function priceBasket(payload: Pick<CheckoutPayload, 'lines' | 'fulfilment' | 'tip' | 'promoCode'>): PricedBasket {
  const products = getProducts()

  const lines: CartLine[] = payload.lines.map((l) => {
    const product = products.find((p) => p.id === l.productId)
    const { priceOverridePence: _override, priceOverrideReason: _reason, ...rest } = l
    return { ...rest, base: product ? product.price : l.base, qty: Math.max(1, Math.floor(l.qty || 1)) }
  })

  const subtotal = lines.reduce((n, l) => n + lineUnitPrice(l) * l.qty, 0)

  let discount = 0
  let promoRejected: string | undefined
  const code = payload.promoCode?.trim().toUpperCase()
  if (code) {
    const promo = getRedeemablePromo(code)
    if (!promo) promoRejected = `Voucher ${code} is no longer valid.`
    else if (code === FIRST_ORDER_CODE && hasPlacedOrderBefore()) promoRejected = `${code} is for your first order only — welcome back!`
    else if (promo.minOrderPence && subtotal < promo.minOrderPence)
      promoRejected = `Voucher ${code} needs a basket of at least £${(promo.minOrderPence / 100).toFixed(2)}.`
    else if (promo.discountPercent) discount = Math.round(subtotal * (promo.discountPercent / 100))
    else if (promo.discountPence) discount = Math.min(promo.discountPence, subtotal)
  }

  const charges = deliveryCharges(subtotal, payload.fulfilment, lines.length > 0)
  const deliveryFee = charges.deliveryFee
  // The service charge applies to every web order, collection included.
  const serviceFee = SERVICE_FEE_PENCE
  // Only deliveries have a driver to tip.
  const tip = payload.fulfilment === 'delivery' ? Math.max(0, Math.round(payload.tip || 0)) : 0
  const total = Math.max(0, subtotal - discount) + deliveryFee + serviceFee + tip

  return { lines, subtotal, discount, deliveryFee, serviceFee, tip, total, promoRejected }
}

/** Everything that can stop a web order, in the order a customer would want to hear it. */
export function validateCheckout(payload: CheckoutPayload, now = new Date()): { ok: true; priced: PricedBasket } | { ok: false; reason: string } {
  if (!Array.isArray(payload.lines) || payload.lines.length === 0) {
    return { ok: false, reason: 'Your basket is empty.' }
  }

  const settings = getDeliverySettings()
  if (!settings.isOnlineOrderingEnabled) {
    return { ok: false, reason: settings.orderingPausedMessage }
  }

  // Fraud & abuse prevention check — on the normalised number, so "+44", "44…"
  // and "07…" spellings of a blocked number are all caught.
  const blk = isPhoneBlacklisted(validateUKPhone(payload.customer?.phone || '').normalized || payload.customer?.phone || '')
  if (blk.blacklisted) {
    return {
      ok: false,
      reason: blk.reason || `This phone number requires in-person ordering at our Market Square counter. Please call ${getBusinessDetails().phone}.`,
    }
  }

  // Customer identity & contact verification (prevents fake/false names & phone numbers)
  const nameCheck = validateCustomerName(payload.customer?.name || '')
  if (!nameCheck.valid) {
    return { ok: false, reason: nameCheck.message }
  }

  const phoneCheck = validateUKPhone(payload.customer?.phone || '')
  if (!phoneCheck.valid) {
    return { ok: false, reason: phoneCheck.message }
  }

  if (payload.customer?.email?.trim()) {
    const emailCheck = validateCustomerEmail(payload.customer.email)
    if (!emailCheck.valid) {
      return { ok: false, reason: emailCheck.message }
    }
  }

  const pauseCheck = isOrderAllowedDuringPause({
    isScheduled: payload.isScheduled,
    scheduleDate: payload.scheduleDate,
    scheduleTime: payload.scheduleTime,
  })
  if (!pauseCheck.allowed) {
    return { ok: false, reason: pauseCheck.reason || 'Kitchen orders are temporarily paused by staff.' }
  }

  // Trading hours: ASAP orders must land inside the kitchen's hours (with the
  // last-orders cutoffs); scheduled orders must be a real slot — not in the past,
  // not on a closed day, not after last orders.
  const isDelivery = payload.fulfilment === 'delivery'
  if (payload.isScheduled) {
    const slotProblem = validateScheduledSlot(payload.scheduleDate, payload.scheduleTime, isDelivery ? 'delivery' : 'pickup', now)
    if (slotProblem) return { ok: false, reason: slotProblem }
  } else {
    const status = getStoreStatus(now, getKitchenPauseState(), getConfiguredHours(now))
    if (isDelivery && !status.isAcceptingDelivery) {
      return { ok: false, reason: status.message }
    }
    if (!isDelivery && !status.isAcceptingPickup) {
      return { ok: false, reason: status.message }
    }
  }

  // Central Inventory & Channel Availability check (prevent overselling online)
  const products = getProducts()
  const overrides = getMenuStockOverrides()
  for (const line of payload.lines) {
    const prod = products.find((p) => p.id === line.productId || p.name === line.name)
    if (prod) {
      if (prod.channelVisibility === 'in_store_only') {
        return { ok: false, reason: `"${prod.name}" is an in-store counter exclusive and cannot be ordered online.` }
      }
      // The same dish can be in the basket twice, e.g. with other toppings.
      const requiredQty = payload.lines.reduce((n, l) => (l.productId === line.productId ? n + (l.qty || 1) : n), 0)
      const currentStock = typeof prod.stockQuantity === 'number' ? prod.stockQuantity : 45
      if (isProductSoldOut(prod, overrides) || currentStock < requiredQty) {
        return {
          ok: false,
          reason: `Sorry, "${prod.name}" is currently out of stock or insufficient quantity (Available: ${currentStock}). Please update your cart.`,
        }
      }
    }
  }

  const gone = soldOutOptions(payload.lines, overrides)
  if (gone.length > 0) {
    return { ok: false, reason: `Sorry, we have run out of ${gone.join(', ')}. Please remove ${gone.length > 1 ? 'them' : 'it'} from your order.` }
  }

  const priced = priceBasket(payload)
  if (priced.promoRejected) {
    return { ok: false, reason: `${priced.promoRejected} Remove the voucher to continue.` }
  }

  if (isDelivery) {
    const postcode = validateDeliveryPostcode(payload.customer.postcode || '')
    if (!postcode.canDeliver) {
      return { ok: false, reason: postcode.message }
    }
    const streetCheck = validateStreetAddress(payload.customer.streetAddress || '', postcode.formatted)
    if (!streetCheck.valid) {
      return { ok: false, reason: streetCheck.message }
    }
    if (priced.subtotal < settings.minOrderPence) {
      return { ok: false, reason: `Minimum delivery order is £${(settings.minOrderPence / 100).toFixed(2)}. Please add more items.` }
    }
  }

  return { ok: true, priced }
}

export async function processCheckout(payload: CheckoutPayload, now: Date = new Date()): Promise<CheckoutResult> {
  const check = validateCheckout(payload, now)
  if (!check.ok) return { ok: false, reason: check.reason }
  const { priced } = check

  const normalizedName = validateCustomerName(payload.customer.name).formatted || payload.customer.name.trim()
  const normalizedPhone = validateUKPhone(payload.customer.phone).formatted || payload.customer.phone.trim()
  const normalizedPostcode =
    payload.fulfilment === 'delivery'
      ? validateDeliveryPostcode(payload.customer.postcode || '').formatted || payload.customer.postcode
      : payload.customer.postcode
  const normalizedStreet =
    payload.fulfilment === 'delivery'
      ? validateStreetAddress(payload.customer.streetAddress || '', normalizedPostcode).formatted || payload.customer.streetAddress
      : payload.customer.streetAddress

  if (priced.total !== payload.total) {
    // The basket was priced against an older menu (or tampered with); the live
    // price wins and the customer sees the corrected figure on their tracking page.
    console.warn(`Checkout repriced from ${payload.total} to ${priced.total} pence`)
  }

  // A delivery postcode must exist, not just look right. The format and area
  // checks above are instant; this asks Royal Mail's data (via Postcodes.io).
  // If the lookup can't be reached the order goes through on the format check.
  let location: { latitude?: number; longitude?: number } = {}
  if (payload.fulfilment === 'delivery') {
    const live = await verifyPostcodeOnline(normalizedPostcode || '')
    // A real postcode further out than the delivery radius set in Admin is refused too.
    if (live.status === 'not_found' || live.status === 'too_far') return { ok: false, reason: live.message }
    if (typeof live.latitude === 'number' && typeof live.longitude === 'number') location = { latitude: live.latitude, longitude: live.longitude }
  }

  // Store the calendar date, not "Tomorrow" — it must still be right after midnight.
  const scheduleDate =
    payload.isScheduled && payload.scheduleDate ? absoluteScheduleDate(payload.scheduleDate, now) : payload.scheduleDate
  const scheduledFor =
    payload.isScheduled && scheduleDate && payload.scheduleTime ? `${scheduleDate} @ ${payload.scheduleTime}` : payload.scheduledFor

  try {
    const order = createNewOrder({
      ...payload,
      customer: {
        ...payload.customer,
        name: normalizedName,
        phone: normalizedPhone,
        email: payload.customer.email?.trim() || '',
        streetAddress: normalizedStreet,
        postcode: normalizedPostcode,
        ...location,
      },
      scheduleDate,
      scheduledFor,
      lines: priced.lines,
      subtotal: priced.subtotal,
      discount: priced.discount,
      deliveryFee: priced.deliveryFee,
      serviceFee: priced.serviceFee,
      tip: priced.tip,
      total: priced.total,
      paymentMethod: payload.paymentMethod || (payload.fulfilment === 'delivery' ? 'driver_device' : 'in_store'),
    })
    // Hand it to the shop now and hear the answer. The server checks the order
    // itself (stock, prices, opening, delivery area); a "no" is reported here,
    // on the checkout screen. If the shop can't be reached the order stays
    // queued on this device and uploads as soon as it can.
    let queued = false
    if (!order.isTest) {
      const placed = await confirmOrderPlaced(order.id)
      if (placed.state === 'rejected') {
        discardUnplacedOrder(order.id)
        return { ok: false, reason: placed.message || 'The shop could not accept this order. Please call us.' }
      }
      queued = placed.state === 'queued'
    }
    // A Spud Club voucher is spent once; the order earns points when it is collected / delivered.
    if (priced.discount > 0 && payload.promoCode) markRewardVoucherUsed(payload.promoCode, order.id)
    if (!order.isTest) recordLoyaltyOrder(order.id, priced.subtotal - priced.discount)
    return {
      ok: true,
      orderId: order.id,
      order,
      redirectUrl: `/track/${order.id}`,
      ...(queued ? { queued } : {}),
    }
  } catch (err) {
    return {
      ok: false,
      reason: err instanceof Error ? err.message : 'Unable to complete checkout. Please try again.',
    }
  }
}
