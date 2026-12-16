import { useState, useEffect, useMemo, useRef } from 'react'
import { Link } from 'react-router-dom'
import {
  getCurrentShift,
  openTillShift,
  recordTillSale,
  recordTillVoid,
  performNoSaleDrawerKick,
  subscribeShift,
  getTillSettings,
  subscribeTillSettings,
  updateTillSettings,
  getLastCompletedTillOrder,
  setLastCompletedTillOrder,
  getActiveTillTicket,
  saveActiveTillTicket,
  clearActiveTillTicket,
  type TillShift,
  type CashMovementKind,
} from '../services/tillStore'
import {
  subscribeOrders,
  updateOrderStatus,
  sendOrderToDrivers,
  createManualCounterOrder,
  getOrderById,
  getOpenTillChecks,
  getOpenChecksDueToday,
  addLinesToOpenOrder,
  collectionSlot,
  needsKitchen,
  settleOpenOrder,
  voidOpenOrderLine,
  cancelOrder,
  getCancelRefund,
  getStatusChangeBlocker,
  recordReceiptDelivery,
  soldOutOptions,
  getMenuStockOverrides,
  subscribeStock,
  getKDSColumnBucket,
  isOnKitchenBoard,
  getEarlierKitchenOrders,
  getCompletedToday,
  splitHeldPreorders,
  preordersToStart,
  preorderSlotLabel,
  type Order,
  type OrderStatus,
  type StatusChangeOptions,
  type PaymentMethod,
  type SplitTenderPortion,
} from '../services/orderStore'
import SaleCompleteModal, { RECEIPT_PRINTING, receiptStatus, type ReceiptStatus } from '../components/pos/SaleCompleteModal'
import PhoneOrderModal, { type PhoneOrderDetails } from '../components/pos/PhoneOrderModal'
import TimeclockModal from '../components/pos/TimeclockModal'
import CustomerLookupModal, { type AttachedCustomer } from '../components/pos/CustomerLookupModal'
import ItemOptionsWizard, { stationFor } from '../components/pos/ItemOptionsWizard'
import PaymentScreen, { type PaymentTab } from '../components/pos/PaymentScreen'
import OrdersScreen, { type OrdersTab } from '../components/pos/OrdersScreen'
import TillSideMenu, { type SideMenuAction } from '../components/pos/TillSideMenu'
import CashMovementModal from '../components/pos/CashMovementModal'
import StockModal from '../components/pos/StockModal'
import CloseTillScreen from '../components/pos/CloseTillScreen'
import EndOfDayReportModal from '../components/EndOfDayReportSlip'
import EndOfDayHistoryModal, { reportForShift } from '../components/EndOfDayHistory'
import TicketCard from './staff/TicketCard'
import AllDayBar from './staff/AllDayBar'
import { EarlierOrders, LaterOrders } from './staff/KitchenStrips'
import { oldestFirst } from './staff/kitchenBoard'
import NewOrderAlertModal from '../components/staff/NewOrderAlertModal'
import AlertSoundSettingsModal from '../components/staff/AlertSoundSettingsModal'
import { formatDuration, getActiveTimeclockEntry, isOnBreak, subscribeTimeclock, workedMs, type TimeclockEntry } from '../services/timeclockStore'
import {
  getCurrentUser,
  subscribeAuth,
  logout,
  hasRole,
  verifyManagerPinAsync,
  isManagerOrAdmin,
  isAdminConsoleRole,
  SHOP_FLOOR_ROLES,
  type AuthUser,
} from '../services/authStore'
import { getProducts, subscribeMenu, getProductByBarcode, isListedInStore, isProductSoldOut, getCategories } from '../services/menuStore'
import { logAuditEvent } from '../services/auditStore'
import { extrasFor, MEAL_DEAL, OFFER_CATEGORY, sellPrice, type Product } from '../data/menu'
import { lineUnitPrice, type CartLine } from '../hooks/useCart'
import { gbp } from '../utils/format'
import { lineExtras, mealText, modifierText, saladsText, saucesText, KITCHEN_STATIONS, stationForLine, type KitchenStation } from '../utils/lineText'
import { useDocumentMeta } from '../hooks/useDocumentMeta'
import { playPOSTouchTone, restoreDirectPrinter } from '../services/printerBridge'
import { printDrawerSlip, printExtraItemsTicket, printKitchenTicket, printOrderReceipt } from '../services/receiptPrinter'
import { armCustomerDisplayAutoOpen, openCustomerDisplay } from '../services/customerDisplay'
import TillSettingsModal from '../components/TillSettingsModal'
import {
  dismissOrderAlert,
  subscribeOrderAlerts,
  subscribeAlertSoundState,
  previewAlertSound,
  type AlertSoundState,
  type OnlineOrderAlert,
} from '../services/alertSoundBus'
import { markTicketAutoPrinted, startOnlineOrderAlertWatcher, wasTicketAutoPrinted } from '../services/orderAlerts'
import { subscribeStorageFull } from '../services/sync/storageSpace'
import SyncStatusPill from '../components/SyncStatusPill'
import { computeVat, isVatRegistered } from '../services/vat'
import { broadcastCFDState, resetCFDState } from '../services/cfdBus'
import { getHeldTickets, holdTicket, subscribeHeldTickets, takeHeldTicket, type HeldTicket } from '../services/heldTickets'
import {
  handBackText,
  isWaitingForPayment,
  orderTypeOf,
  oversoldWarning,
  resumePayment,
  saveOrderDetails,
  savePayment,
  splitFixedDiscount,
  ticketDiscount,
  unsentLines,
  type OpenOrderDetails,
  type Tender,
  type TillOrderType as OrderType,
} from '../services/tillTicket'
import type { EndOfDayReport } from '../services/endOfDayReport'
import FixedAmbientBackdrop from '../components/FixedAmbientBackdrop'
import FullscreenButton from '../components/FullscreenButton'
import RefreshButton, { refreshScreen } from '../components/RefreshButton'
import TerminalSoftwareEnrollmentModal from '../components/pos/TerminalSoftwareEnrollmentModal'
import TerminalAuthorityBanner from '../components/pos/TerminalAuthorityBanner'
import PosOperatorStandby from '../components/pos/PosOperatorStandby'
import PinPad from '../components/pos/PinPad'
import { useScreenAwake } from '../hooks/useScreenAwake'

const REJECTION_REASON_PRESETS = [
  { id: 'out_of_stock', label: '🥔 Out of fresh King Edward potato stock', defaultText: 'We have temporarily run out of fresh jacket potato stock for this batch.' },
  { id: 'topping_unavailable', label: '🧀 Ingredient unavailable (custom topping sold out)', defaultText: 'One or more of your chosen toppings/fillings is currently sold out in kitchen.' },
  { id: 'rush_overload', label: '⏰ Kitchen at peak capacity (cannot fulfill in time)', defaultText: 'Kitchen is currently experiencing an extreme rush and cannot prepare your order to quality standard.' },
  { id: 'outside_radius', label: '🏠 Delivery address outside delivery radius', defaultText: 'Delivery address is outside our safe hot delivery perimeter in Aylesbury.' },
  { id: 'closing_early', label: '🚫 Store closing early for maintenance', defaultText: 'Kitchen is closing early for scheduled oven cleaning and maintenance.' },
  { id: 'custom', label: '📝 Other / Custom Reason', defaultText: '' },
]

/** Categories whose dishes open the options pop-up (toppings, sauces, meal deal, leave-offs). */
const DISH_CATEGORIES = new Set(['SPUDS', OFFER_CATEGORY, 'BAGUETTES', 'PANINIS', 'WRAPS', 'RICE_BOXES', 'SALADS'])
const hasOptions = (p: Product) => DISH_CATEGORIES.has(p.category) || extrasFor(p).length > 0 || p.sauces || p.mealEligible

/** EPOS-style home tiles: one colour per category. */
const CATEGORY_TILE: Record<string, string> = {
  [OFFER_CATEGORY]: 'from-red-600/60 to-red-700/30 border-red-400/80 text-white ring-2 ring-red-500/40',
  SPUDS: 'from-[#D9A430]/35 to-[#B8892A]/15 border-[#F5C044]/50 text-[#F2EFE8]',
  BAGUETTES: 'from-orange-500/35 to-orange-600/15 border-orange-400/50 text-orange-100',
  PANINIS: 'from-red-500/30 to-red-600/10 border-red-400/50 text-red-100',
  WRAPS: 'from-emerald-500/30 to-emerald-600/10 border-emerald-400/50 text-emerald-100',
  RICE_BOXES: 'from-indigo-500/35 to-indigo-600/15 border-indigo-400/50 text-indigo-100',
  SALADS: 'from-lime-500/30 to-lime-600/10 border-lime-400/50 text-lime-100',
  HOT_DRINKS: 'from-yellow-700/40 to-yellow-800/15 border-yellow-600/50 text-yellow-100',
  COLD_DRINKS: 'from-sky-500/35 to-sky-600/15 border-sky-400/50 text-sky-100',
  SNACKS: 'from-rose-500/30 to-rose-600/10 border-rose-400/50 text-rose-100',
}

const NOT_HELD = { title: 'Ticket not held', text: 'This till is out of storage space, so the ticket stays on screen. Finish it now, and tell the manager.' }

const COMP_SUMMARY = (percent: number, reason: string) => (percent >= 100 ? `Comp — ${reason}` : `${percent}% — ${reason}`)

export default function StaffPOSPage() {
  useDocumentMeta({
    title: 'Food Store Till & POS Terminal',
    description: 'In-store food till with split payments, cash drawer, end-of-day report and thermal printer support.',
  })

  // Auth & Standby lock reason
  const [user, setUser] = useState<AuthUser | null>(() => getCurrentUser())
  const [pinError, setPinError] = useState<string | null>(null)

  // Shift & till settings
  const [shift, setShift] = useState<TillShift | null>(() => getCurrentShift())
  const [tillSettings, setSettings] = useState(() => getTillSettings())

  // Menu
  const [products, setProducts] = useState<Product[]>(() => getProducts())
  const [stockOverrides, setStockOverrides] = useState<Record<string, boolean>>(() => getMenuStockOverrides())
  const [browse, setBrowse] = useState<string>('HOME')
  const [searchQuery, setSearchQuery] = useState('')

  // Ticket - Auto-recovered persistent EposNow state (persists across tab close / browser relaunch)
  // and at the same part payment: money already taken is never forgotten.
  const resumed = useMemo(() => resumePayment(getActiveTillTicket()), [])
  const savedTicket = useMemo(() => (resumed ? resumed.ticket : getActiveTillTicket()), [resumed])
  const [cartLines, setCartLines] = useState<CartLine[]>(() => savedTicket?.cartLines || [])
  const [customerName, setCustomerName] = useState(() => savedTicket?.customerName || '')
  const [buzzerNumber, setBuzzerNumber] = useState(() => savedTicket?.buzzerNumber || '')
  const [tableNumber, setTableNumber] = useState(() => savedTicket?.tableNumber || '')
  const [orderType, setOrderType] = useState<OrderType>(() => savedTicket?.orderType || 'takeaway')
  const [discountPercent, setDiscountPercent] = useState(() => savedTicket?.discountPercent || 0)
  const [discountFixedPence, setDiscountFixedPence] = useState(() => savedTicket?.discountFixedPence || 0)
  const [discountReason, setDiscountReason] = useState(() => savedTicket?.discountReason || '')
  const [tipPence, setTipPence] = useState(() => savedTicket?.tipPence || 0)
  const [selectedLineId, setSelectedLineId] = useState<string | null>(() => savedTicket?.selectedLineId || null)
  const [attachedCustomer, setAttachedCustomer] = useState<AttachedCustomer | null>(() => savedTicket?.attachedCustomer || null)
  const [settlingOrder, setSettlingOrder] = useState<Order | null>(() => resumed?.order || null)
  /** Part payments taken towards this bill. Here, not in PaymentScreen, so Kitchen Flow cannot lose them. */
  const [tenders, setTenders] = useState<Tender[]>(() => resumed?.tenders || [])
  const [covers, setCovers] = useState(() => resumed?.covers || 0)
  /** When a phone order will be collected (ISO, '' = as soon as possible). */
  const [collectAt, setCollectAt] = useState(() => savedTicket?.collectAt || '')
  /** The caller's number and time were asked for (or skipped) on this ticket. */
  const [phoneAsked, setPhoneAsked] = useState(() => Boolean(savedTicket?.collectAt || savedTicket?.attachedCustomer))

  // Auto-persist active ticket to localStorage so tab closure or refresh resumes exactly at the sale
  useEffect(() => {
    const ticket = {
      cartLines,
      customerName,
      buzzerNumber,
      tableNumber,
      orderType,
      discountPercent,
      discountFixedPence,
      discountReason,
      tipPence,
      selectedLineId,
      attachedCustomer: attachedCustomer || undefined,
      collectAt: collectAt || undefined,
      updatedAt: new Date().toISOString(),
    }
    if (settlingOrder) {
      savePayment({ orderId: settlingOrder.id, tenders, covers, ticket }) // never over the draft ticket
    } else if (cartLines.length > 0) {
      saveActiveTillTicket(ticket)
      savePayment(tenders.length > 0 || covers > 1 ? { tenders, covers } : null)
    } else {
      clearActiveTillTicket()
      savePayment(null)
    }
  }, [cartLines, customerName, buzzerNumber, tableNumber, orderType, discountPercent, discountFixedPence, discountReason, tipPence, selectedLineId, attachedCustomer, collectAt, settlingOrder, tenders, covers])

  // Screens & pop-ups
  const [wizard, setWizard] = useState<{ product: Product; editLineId?: string } | null>(null)
  const [paying, setPaying] = useState<PaymentTab | null>(() => (resumed?.tenders.length ? 'payment' : null))
  const [ordersTab, setOrdersTab] = useState<OrdersTab | null>(null)
  const [isSideMenuOpen, setIsSideMenuOpen] = useState(false)
  const [cashMovement, setCashMovement] = useState<CashMovementKind | null>(null)
  const [isStockOpen, setIsStockOpen] = useState(false)
  const [isCloseTillOpen, setIsCloseTillOpen] = useState(false)
  const [eodReport, setEodReport] = useState<{ report: EndOfDayReport; autoPrint: boolean; signOffAfter?: boolean } | null>(null)
  const [isHistoryOpen, setIsHistoryOpen] = useState(false)
  const [isShortcutsOpen, setIsShortcutsOpen] = useState(false)
  const [isTipOpen, setIsTipOpen] = useState(false)
  const [isNoSaleModalOpen, setIsNoSaleModalOpen] = useState(false)
  const [isOnlineOrdersModalOpen, setIsOnlineOrdersModalOpen] = useState(false)
  const [isLineNoteModalOpen, setIsLineNoteModalOpen] = useState(false)
  const [isCustomItemModalOpen, setIsCustomItemModalOpen] = useState(false)
  const [isFastSearchOpen, setIsFastSearchOpen] = useState(false)
  const [fastSearchInput, setFastSearchInput] = useState('')
  const [isBarcodeModalOpen, setIsBarcodeModalOpen] = useState(false)
  const [barcodeInput, setBarcodeInput] = useState('')
  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false)
  const [isTicketSheetOpen, setIsTicketSheetOpen] = useState(false)
  const [isCustomerLookupOpen, setIsCustomerLookupOpen] = useState(false)
  const [isTimeclockOpen, setIsTimeclockOpen] = useState(false)
  const [priceOverrideLineId, setPriceOverrideLineId] = useState<string | null>(null)
  const [priceOverrideInput, setPriceOverrideInput] = useState('')
  const [lineVoidTarget, setLineVoidTarget] = useState<CartLine | null>(null)
  const [lineVoidMade, setLineVoidMade] = useState(false)
  /** The phone order questions are open: what to do after them. */
  const [phoneStep, setPhoneStep] = useState<'order' | 'edit' | PaymentTab | null>(null)
  /** Items not sent yet would be lost: ask, then carry on with this. */
  const [confirmPutBack, setConfirmPutBack] = useState<{ then: () => void } | null>(null)
  /** Something the cashier has to read and act on, so not a message that fades. */
  const [notice, setNotice] = useState<{ title: string; text: string } | null>(() =>
    resumed?.handBack ? { title: 'Give the money back', text: `The order on this till was paid or cancelled somewhere else. Now ${resumed.handBack}.` } : null,
  )
  const [storageFull, setStorageFull] = useState(false)
  const [flash, setFlash] = useState<string | null>(null)

  // Opening float
  const [startingFloatString, setStartingFloatString] = useState<string>(() => (getTillSettings().defaultFloatPence / 100).toFixed(2))
  const [hasManuallyEditedFloat, setHasManuallyEditedFloat] = useState(false)

  // Receipts & sale-complete
  const [lastOrder, setLastOrder] = useState<Order | null>(() => getLastCompletedTillOrder())
  const [saleComplete, setSaleComplete] = useState<{ order: Order; changeDuePence: number; totalChangePence: number; tenderLabel: string; cashTendered?: number; printStatus?: ReceiptStatus } | null>(null)

  // Online order alerts & Unified KDS
  const [activeAlerts, setActiveAlerts] = useState<OnlineOrderAlert[]>([])
  const seenAlertIds = useRef<Set<string>>(new Set())
  const [currentTime, setCurrentTime] = useState(new Date())

  // Unified System Mode: 'till' = Till Register | 'kitchen' = Live Kitchen Display Flow
  const [terminalMode, setTerminalMode] = useState<'till' | 'kitchen'>('till')
  const [kdsSearchQuery, setKdsSearchQuery] = useState('')
  const [kdsStationFilter, setKdsStationFilter] = useState<'all' | KitchenStation>('all')
  const [alertSoundState, setAlertSoundState] = useState<AlertSoundState>({ sounding: false, blocked: false, deferredToOtherTab: false, engine: null, enabled: true })
  const [rejectingOrder, setRejectingOrder] = useState<Order | null>(null)
  const [rejectionPresetId, setRejectionPresetId] = useState(REJECTION_REASON_PRESETS[0].id)
  const [customRejectionText, setCustomRejectionText] = useState(REJECTION_REASON_PRESETS[0].defaultText)
  const [isSoundSettingsOpen, setIsSoundSettingsOpen] = useState(false)

  // Manager PIN gate
  const [isManagerAuthModalOpen, setIsManagerAuthModalOpen] = useState(false)
  const [managerActionTitle, setManagerActionTitle] = useState('')
  const [managerActionDescription, setManagerActionDescription] = useState('')
  const [onManagerApproved, setOnManagerApproved] = useState<((mgrName: string) => void) | null>(null)
  const [managerPinInput, setManagerPinInput] = useState('')
  const [managerPinError, setManagerPinError] = useState<string | null>(null)
  const [managerPinBusy, setManagerPinBusy] = useState(false)
  const [managerActionButton, setManagerActionButton] = useState('Approve')
  /** Who signed in to close the till — their name goes on the end-of-day report. */
  const [closingBy, setClosingBy] = useState<string | null>(null)

  // Orders, held tickets, staff clock, connectivity
  const [allOrdersList, setAllOrdersList] = useState<Order[]>([])
  const [openChecksCount, setOpenChecksCount] = useState(() => getOpenTillChecks().length)
  const [heldTickets, setHeldTickets] = useState<HeldTicket[]>(() => getHeldTickets())
  const [myClock, setMyClock] = useState<TimeclockEntry | undefined>(undefined)
  const [isOnline, setIsOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine))
  const [showSoftwareModal, setShowSoftwareModal] = useState(false)

  const actor = user?.name || 'Staff Cashier'
  const tillName = tillSettings.tillName || 'Till 1'

  // Reconnect this till's receipt printer (USB / serial) without asking, and
  // open the customer display on the second screen at the first tap (Till settings).
  useEffect(() => {
    void restoreDirectPrinter()
    return armCustomerDisplayAutoOpen((r) => {
      if (!r.ok) setFlash(r.message)
    })
  }, [])

  // Subscriptions
  useEffect(() => {
    const unsubAuth = subscribeAuth((u) => setUser(u))
    const unsubShift = subscribeShift((s) => setShift(s))
    const unsubSettings = subscribeTillSettings((st) => setSettings(st))
    const unsubSound = subscribeAlertSoundState((s) => setAlertSoundState(s))
    const unsubAlerts = subscribeOrderAlerts((a) => {
      // "Receipt when an online order arrives": pop the ticket for anything new, without accepting it.
      const fresh = a.filter((alert) => !seenAlertIds.current.has(alert.orderId))
      a.forEach((alert) => seenAlertIds.current.add(alert.orderId))
      if (getTillSettings().autoPrintOnline) {
        for (const { orderId } of fresh) {
          // Remembered across reloads, so a waiting order does not print again.
          const order = wasTicketAutoPrinted(orderId) ? undefined : getOrderById(orderId)
          if (!order) continue
          markTicketAutoPrinted(orderId)
          void printKitchenTicket(order)
        }
      }
      if (fresh.length > 0) setIsOnlineOrdersModalOpen(true)
      setActiveAlerts(a)
    })
    const unsubMenu = subscribeMenu(() => setProducts(getProducts()))
    const unsubStock = subscribeStock(setStockOverrides)
    const unsubHeld = subscribeHeldTickets(setHeldTickets)
    const unsubStorage = subscribeStorageFull(setStorageFull)
    const unsubOrders = subscribeOrders((allOrders) => {
      setAllOrdersList(allOrders)
      setOpenChecksCount(getOpenTillChecks().length)
    })
    // New web orders → alert queue + alarm, shared with the KDS and admin.
    const stopAlertWatcher = startOnlineOrderAlertWatcher()
    const timer = setInterval(() => setCurrentTime(new Date()), 15_000)

    // USB/Bluetooth barcode scanner: fast keystrokes ending in Enter.
    let buffer = ''
    let lastKeyTime = 0
    const handleBarcodeKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') return
      const now = Date.now()
      if (now - lastKeyTime > 150) buffer = ''
      lastKeyTime = now
      if (e.key === 'Enter') {
        if (buffer.length >= 3) {
          e.preventDefault()
          const prod = getProductByBarcode(buffer)
          if (prod) handleItemClickRef.current(prod)
        }
        buffer = ''
      } else if (e.key.length === 1) {
        buffer += e.key
      }
    }
    window.addEventListener('keydown', handleBarcodeKey)

    return () => {
      unsubAuth()
      unsubShift()
      unsubSettings()
      unsubSound()
      unsubAlerts()
      unsubOrders()
      unsubMenu()
      unsubStock()
      unsubHeld()
      unsubStorage()
      stopAlertWatcher()
      clearInterval(timer)
      window.removeEventListener('keydown', handleBarcodeKey)
    }
  }, [])

  const isAuthorized = hasRole(user, SHOP_FLOOR_ROLES)
  useScreenAwake()

  // Square / Toast behaviour: an idle register locks itself. Never mid-payment.
  const lastActivityRef = useRef(Date.now())
  const paymentInProgress = paying !== null
  useEffect(() => {
    const touch = () => {
      lastActivityRef.current = Date.now()
    }
    window.addEventListener('pointerdown', touch)
    window.addEventListener('keydown', touch)
    return () => {
      window.removeEventListener('pointerdown', touch)
      window.removeEventListener('keydown', touch)
    }
  }, [])
  useEffect(() => {
    const minutes = tillSettings.autoLockMinutes
    if (!isAuthorized || !minutes) return
    lastActivityRef.current = Date.now()
    const timer = setInterval(() => {
      if (paymentInProgress) return
      if (Date.now() - lastActivityRef.current >= minutes * 60_000) {
        logout()
        setPinError(`Till locked after ${minutes} min without use — enter your PIN to carry on. Your ticket is still here.`)
      }
    }, 10_000)
    return () => clearInterval(timer)
  }, [isAuthorized, tillSettings.autoLockMinutes, paymentInProgress])

  useEffect(() => {
    if (activeAlerts.length === 0) setIsOnlineOrdersModalOpen(false)
  }, [activeAlerts.length])

  useEffect(() => {
    if (!user) {
      setMyClock(undefined)
      return
    }
    return subscribeTimeclock(() => setMyClock(getActiveTimeclockEntry(user.id)))
  }, [user])

  useEffect(() => {
    const on = () => setIsOnline(true)
    const off = () => setIsOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => {
      window.removeEventListener('online', on)
      window.removeEventListener('offline', off)
    }
  }, [])

  useEffect(() => {
    if (!flash) return
    const id = setTimeout(() => setFlash(null), Math.max(4000, flash.length * 80))
    return () => clearTimeout(id)
  }, [flash])

  // ------------------------------------------------------------------ live kitchen flow
  const { newOrders, bakingOrders, dispatchedOrders, completedOrders, laterOrders, earlierOrders } = useMemo(() => {
    let list = allOrdersList
    const q = kdsSearchQuery.trim().toLowerCase()
    if (q) {
      list = list.filter(
        (o) =>
          o.shortId?.toLowerCase().includes(q) ||
          o.id.toLowerCase().includes(q) ||
          o.customer?.name?.toLowerCase().includes(q) ||
          o.customer?.phone?.includes(q) ||
          o.lines?.some((l) => l.name.toLowerCase().includes(q))
      )
    }
    if (kdsStationFilter !== 'all') {
      list = list.filter((o) => o.lines?.some((l) => stationForLine(l) === kdsStationFilter))
    }
    const now = currentTime
    const inColumn = (orders: Order[], column: ReturnType<typeof getKDSColumnBucket>) => orders.filter((o) => getKDSColumnBucket(o.status) === column)
    // A search looks through every day; otherwise only today's work is on the board.
    const board = q ? list : list.filter((o) => isOnKitchenBoard(o, now))
    const cooking = inColumn(board, 'cooking')
    const { live, later } = q ? { live: cooking, later: [] } : splitHeldPreorders(cooking, now)
    return {
      newOrders: oldestFirst(inColumn(board, 'new'), now),
      bakingOrders: oldestFirst(live, now),
      dispatchedOrders: oldestFirst(inColumn(board, 'dispatch'), now),
      completedOrders: q ? inColumn(list, 'completed') : getCompletedToday(list, now),
      laterOrders: later,
      // Not narrowed by the station buttons: nothing may be hidden without a trace.
      earlierOrders: q ? [] : getEarlierKitchenOrders(allOrdersList, now),
    }
  }, [allOrdersList, currentTime, kdsSearchQuery, kdsStationFilter])
  const activeKitchenCount = newOrders.length + bakingOrders.length

  // Ring once when a pre-order has to be started.
  const heldPreordersRef = useRef<Set<string> | null>(null)
  useEffect(() => {
    if (allOrdersList.length === 0) return
    const { held, start } = preordersToStart(heldPreordersRef.current, allOrdersList, currentTime)
    heldPreordersRef.current = held
    if (start.length === 0) return
    if (getTillSettings().soundAlerts) previewAlertSound()
    setFlash(start.map((o) => `Start pre-order #${o.shortId} now, for ${preorderSlotLabel(o, currentTime)}.`).join(' '))
  }, [allOrdersList, currentTime])

  /** Changes an order, and says so when it did not happen. */
  const changeStatus = (orderId: string, next: OrderStatus, options?: StatusChangeOptions): Order | undefined => {
    const changed = updateOrderStatus(orderId, next, options)
    if (!changed) {
      const current = getOrderById(orderId)
      setNotice({
        title: 'Not changed',
        text: current
          ? `#${current.shortId}: ${getStatusChangeBlocker(current, next) || 'Not saved. This till may be out of storage space. Try again, or tell the manager.'}`
          : 'This order is no longer on this till.',
      })
    }
    return changed
  }

  const handleKitchenStatusChange = (orderId: string, nextStatus: OrderStatus, options?: StatusChangeOptions) => {
    playPOSTouchTone('action')
    changeStatus(orderId, nextStatus, options)
  }

  const handleAcceptOnlineOrder = (order: Order, print: boolean, readyInMins?: number) => {
    playPOSTouchTone('action')
    const accepted = changeStatus(order.id, 'accepted', { readyInMins, actor })
    // Not saved: it is still waiting, so keep ringing.
    if (!accepted && getOrderById(order.id)?.status === 'placed') return
    dismissOrderAlert(order.id)
    if (!accepted) return
    if (print) void printKitchenTicket(accepted)
    setFlash(`Order #${order.shortId} accepted. It is in Kitchen Flow.`)
  }

  const handleOpenRejectModal = (shown: Order) => {
    setRejectingOrder(getOrderById(shown.id) || shown)
    setRejectionPresetId(REJECTION_REASON_PRESETS[0].id)
    setCustomRejectionText(REJECTION_REASON_PRESETS[0].defaultText)
  }

  /** An unpaid order cancelled at the till: listed under Voids on the report. */
  const recordCheckVoid = (order: Order, approvedBy: string, reason: string) =>
    recordTillVoid({
      kind: 'check',
      staff: actor,
      approvedBy,
      item: `#${order.shortId}: ${order.lines.map((l) => `${l.qty}x ${l.name}`).join(', ')}`,
      qty: order.lines.reduce((n, l) => n + l.qty, 0),
      value: order.payment.total,
      reason,
      orderShortId: order.shortId,
    })

  const handleConfirmRejection = () => {
    if (!rejectingOrder) return
    const onScreen = settlingOrder?.id === rejectingOrder.id
    if (onScreen && blockedByPayment()) {
      setRejectingOrder(null)
      return
    }
    const reasonFinal = customRejectionText.trim() || 'Kitchen unavailable to prepare order.'
    // It may have been paid while this was open.
    const order = getOrderById(rejectingOrder.id) || rejectingOrder
    const decline = (by: string) => {
      const res = cancelOrder(order.id, reasonFinal, { actor: by })
      if (!res.ok) {
        setNotice({ title: `#${order.shortId} was not cancelled`, text: res.message })
        return
      }
      dismissOrderAlert(order.id)
      if (order.payment.status.startsWith('pending') && (order.source === 'TILL' || order.source === 'PHONE')) recordCheckVoid(order, by, reasonFinal)
      if (onScreen) resetTicket()
      if (res.refund?.cash) void printDrawerSlip(`Refund #${order.shortId} ${gbp(res.refund.cash)}`, by).then((r) => setFlash(r.message))
      if (res.refund) setNotice({ title: 'Give the money back', text: res.message })
      else setFlash(res.message)
    }
    setRejectingOrder(null)
    // The kitchen may turn down an unpaid web order; money or a counter sale needs a manager, as in Orders.
    if (order.payment.status === 'paid' || order.source !== 'WEBSITE') {
      requireManagerAuth('Cancel order', `#${order.shortId} (${gbp(order.payment.total)}, ${order.payment.status === 'paid' ? 'paid' : 'not paid'}): ${reasonFinal}`, decline)
    } else decline(actor)
  }

  // ------------------------------------------------------------------ money
  const subtotalPence = useMemo(() => cartLines.reduce((acc, l) => acc + lineUnitPrice(l) * l.qty, 0), [cartLines])
  const discountPence = ticketDiscount(subtotalPence, discountPercent, discountFixedPence)
  // Tips are not VATable and sit on top of the discounted goods total.
  const totalDuePence = Math.max(0, subtotalPence - discountPence) + tipPence
  const vatIncludedPence = useMemo(
    () => computeVat({ lines: cartLines, discount: discountPence, eatIn: orderType === 'eat_in' }).vat,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cartLines, discountPence, orderType, products],
  )
  const showVat = isVatRegistered()
  const itemCount = cartLines.reduce((n, l) => n + l.qty, 0)

  const takenPence = tenders.reduce((n, t) => n + t.amount, 0)
  /** True (and says why) while part of this bill is paid: the ticket stays until that is finished or handed back. */
  const blockedByPayment = () => {
    if (tenders.length === 0) return false
    setFlash(`${gbp(takenPence)} is already paid on this ticket. Finish the payment, or cancel it and hand the money back.`)
    return true
  }
  /** On an open order: items the kitchen does not have yet. */
  const unsent = settlingOrder ? unsentLines(cartLines, settlingOrder) : []

  // Customer-facing display mirrors the ticket.
  useEffect(() => {
    // Paid: "thank you", the order number and the change stay up until the next
    // sale starts (clearing the ticket used to wipe them the same instant).
    if (saleComplete && cartLines.length === 0) {
      const { order, changeDuePence, tenderLabel } = saleComplete
      broadcastCFDState({
        lines: order.lines,
        subtotalPence: order.payment.subtotal,
        discountPence: order.payment.discount || 0,
        totalDuePence: order.payment.total,
        buzzerNumber: order.customer.buzzerNumber || '',
        status: 'paid',
        completedOrderShortId: order.shortId,
        changeDuePence,
        tenderMethod: tenderLabel,
      })
      return
    }
    broadcastCFDState({
      completedOrderShortId: undefined,
      changeDuePence: undefined,
      lines: cartLines,
      subtotalPence,
      discountPence,
      totalDuePence,
      orderType,
      customerName,
      buzzerNumber,
      tableNumber,
      status: paying ? 'tender' : cartLines.length > 0 ? 'ordering' : 'idle',
    })
  }, [cartLines, subtotalPence, discountPence, totalDuePence, orderType, customerName, buzzerNumber, tableNumber, paying, saleComplete])

  // -------------------------------------------------------------- sign-off / switch operator
  const handleSignOffOperator = (customReason?: string) => {
    if (blockedByPayment()) return
    playPOSTouchTone('tap')
    const reason =
      customReason ||
      (cartLines.length > 0
        ? `${actor} signed off — the sale (${itemCount} item${itemCount === 1 ? '' : 's'}, ${gbp(totalDuePence)}) is kept on the till.`
        : `${actor} signed off — the till is still open. Enter your PIN to sign in.`)
    logout()
    setPinError(reason)
  }

  // -------------------------------------------------------------- keyboard
  // Ctrl+K or / search, F2 search, F4/F5 pay, F8 send to kitchen, F9 hold, F12 switch operator.
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!isAuthorized) return
      const typing = document.activeElement?.tagName === 'INPUT' || document.activeElement?.tagName === 'TEXTAREA'
      if ((e.ctrlKey && e.key === 'k') || (e.key === '/' && !typing)) {
        if (document.querySelector('[role="dialog"]')) return
        e.preventDefault()
        setIsFastSearchOpen(true)
        return
      }
      if (!e.key.startsWith('F') || e.ctrlKey || e.altKey || e.metaKey) return
      if (document.querySelector('[role="dialog"]') || paying) return
      const actions: Record<string, () => void> = {
        F1: () => setTerminalMode((m) => (m === 'till' ? 'kitchen' : 'till')),
        F2: () => setIsFastSearchOpen(true),
        F4: () => openPayment('payment'),
        F5: () => openPayment('payment'),
        F8: () => (settlingOrder ? void sendExtras() : handleSendToKitchen()),
        F9: () => void handleHoldTicket(),
        F12: () => handleSignOffOperator(),
      }
      const action = actions[e.key]
      if (!action) return
      e.preventDefault()
      action()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  })

  // ----------------------------------------------------------- manager PIN
  // `alwaysAsk`: a fresh PIN even when a manager is already signed in (closing the till).
  const requireManagerAuth = (title: string, desc: string, onSuccess: (mgrName: string) => void, alwaysAsk?: { button: string }) => {
    if (!alwaysAsk && isManagerOrAdmin(user?.role)) {
      onSuccess(user?.name || 'Authorized Manager')
      logAuditEvent(user?.name || 'Manager', 'manager.override', title, desc)
      return
    }
    setManagerActionTitle(title)
    setManagerActionDescription(desc)
    setManagerActionButton(alwaysAsk?.button || 'Approve')
    setManagerPinInput('')
    setManagerPinError(null)
    setOnManagerApproved(() => (mgrName: string) => {
      onSuccess(mgrName)
      logAuditEvent(mgrName, 'manager.override', title, `${desc} (Approved for cashier ${user?.name || 'Staff'})`)
      setIsManagerAuthModalOpen(false)
    })
    setIsManagerAuthModalOpen(true)
  }

  // ----------------------------------------------------------------- items
  const isSoldOut = (p: Product) => isProductSoldOut(p, stockOverrides)

  /** "Only 2 left", once, when the ticket goes past the stock count. Sent items are off the count already. */
  const warnIfOversold = (productId: string, change: number) => {
    const before = unsentLines(cartLines, settlingOrder).reduce((n, l) => n + (l.productId === productId ? l.qty : 0), 0)
    const warning = oversoldWarning(products.find((p) => p.id === productId), before, before + change, stockOverrides)
    if (warning) setFlash(warning)
  }

  const addSimpleItem = (product: Product) => {
    warnIfOversold(product.id, 1)
    playPOSTouchTone('tap')
    // Same plain item again (a second Coke) just bumps the quantity, like EPOS.
    const existing = cartLines.find(
      (l) =>
        l.productId === product.id &&
        l.extras.length === 0 &&
        l.sauces.length === 0 &&
        !l.meal &&
        !l.notes &&
        !l.conversationalModifiers?.length &&
        typeof l.priceOverridePence !== 'number' &&
        !settlingOrder?.lines.some((sent) => sent.lineId === l.lineId),
    )
    if (existing) {
      setCartLines((prev) => prev.map((l) => (l.lineId === existing.lineId ? { ...l, qty: l.qty + 1 } : l)))
      setSelectedLineId(existing.lineId)
      return
    }
    const lineId = `${product.id}-${Date.now()}`
    setCartLines((prev) => [
      ...prev,
      {
        lineId,
        productId: product.id,
        name: product.name,
        base: sellPrice(product, 'store'),
        extras: [],
        sauces: [],
        meal: false,
        image: product.image,
        category: product.category,
        qty: 1,
        station: stationFor(product.category),
      },
    ])
    setSelectedLineId(lineId)
  }

  const handleItemClick = (product: Product) => {
    if (isSoldOut(product)) {
      setFlash(`${product.name} is sold out`)
      return
    }
    if (paying) return
    if (hasOptions(product)) {
      playPOSTouchTone('tap')
      setWizard({ product })
    } else {
      addSimpleItem(product)
    }
  }
  const handleItemClickRef = useRef(handleItemClick)
  handleItemClickRef.current = handleItemClick

  const handleWizardConfirm = (line: Omit<CartLine, 'lineId'>) => {
    const editId = wizard?.editLineId
    warnIfOversold(line.productId, line.qty - (cartLines.find((l) => l.lineId === editId)?.qty ?? 0))
    if (editId) {
      setCartLines((prev) => prev.map((l) => (l.lineId === editId ? { ...line, lineId: editId } : l)))
      setSelectedLineId(editId)
    } else {
      const lineId = `${line.productId}-${Date.now()}`
      setCartLines((prev) => [...prev, { ...line, lineId }])
      setSelectedLineId(lineId)
    }
    setWizard(null)
  }

  const isSentLine = (lineId: string) => Boolean(settlingOrder?.lines.some((l) => l.lineId === lineId))

  const handleUpdateLineQty = (lineId: string, delta: number) => {
    playPOSTouchTone('numpad')
    const line = cartLines.find((l) => l.lineId === lineId)
    if (line && delta > 0) warnIfOversold(line.productId, delta)
    // Never below 1 here: taking an item off goes through Delete (logged as a void).
    setCartLines((prev) => prev.map((l) => (l.lineId === lineId ? { ...l, qty: Math.max(1, l.qty + delta) } : l)))
  }

  const handleDeleteSelectedLine = () => {
    if (!selectedLineId) return
    const line = cartLines.find((l) => l.lineId === selectedLineId)
    if (!line) return
    if (settlingOrder && isSentLine(line.lineId)) {
      setLineVoidTarget(line)
      setLineVoidMade(!['placed', 'accepted'].includes(settlingOrder.status) || Boolean(settlingOrder.checkedLineIds?.includes(line.lineId)))
      return
    }
    const lineDesc = `${line.qty}x ${line.name}`
    requireManagerAuth('Delete item', `Remove ${lineDesc} from the ticket`, (mgrName) => {
      playPOSTouchTone('action')
      setCartLines((prev) => prev.filter((l) => l.lineId !== line.lineId))
      setSelectedLineId(null)
      recordTillVoid({ kind: 'line', staff: actor, approvedBy: mgrName, item: lineDesc, qty: line.qty, value: lineUnitPrice(line) * line.qty, reason: 'Removed before payment' })
      logAuditEvent(mgrName, 'pos.void_line', lineDesc, `Line removed by ${mgrName}`)
    })
  }

  /** Every path that ends a ticket funnels through here so nothing is left over for the next customer. */
  const resetTicket = () => {
    setIsTicketSheetOpen(false)
    setPaying(null)
    setCartLines([])
    setCustomerName('')
    setAttachedCustomer(null)
    setBuzzerNumber('')
    setTableNumber('')
    setDiscountPercent(0)
    setDiscountFixedPence(0)
    setDiscountReason('')
    setTipPence(0)
    setSelectedLineId(null)
    setSettlingOrder(null)
    setOrderType('takeaway')
    setTenders([])
    setCovers(0)
    setCollectAt('')
    setPhoneAsked(false)
    clearActiveTillTicket()
    savePayment(null)
    resetCFDState()
  }

  const handleVoidTicket = () => {
    if (cartLines.length === 0) return
    if (settlingOrder) {
      const check = getOrderById(settlingOrder.id) || settlingOrder
      requireManagerAuth('Void open order', `Void #${check.shortId} (${gbp(check.payment.total)}) — sent to kitchen, never paid`, (mgrName) => {
        const res = cancelOrder(check.id, `Till void by ${mgrName}`, { actor: mgrName })
        if (!res.ok) {
          setNotice({ title: `#${check.shortId} was not voided`, text: res.message })
          return
        }
        recordCheckVoid(check, mgrName, 'Voided at the till')
        resetTicket()
        setFlash(`#${check.shortId} voided`)
      })
      return
    }
    requireManagerAuth('Delete ticket', `Clear the whole ticket (${itemCount} items, ${gbp(subtotalPence)})`, (mgrName) => {
      playPOSTouchTone('action')
      recordTillVoid({
        kind: 'ticket',
        staff: actor,
        approvedBy: mgrName,
        item: cartLines.map((l) => `${l.qty}x ${l.name}`).join(', '),
        qty: itemCount,
        value: subtotalPence,
        reason: 'Ticket cleared before payment',
      })
      logAuditEvent(mgrName, 'pos.void_ticket', 'Entire Ticket Voided', `Ticket cleared with ${cartLines.length} items totaling ${gbp(subtotalPence)}`)
      resetTicket()
    })
  }

  /** True when the ticket is safely on hold. */
  const handleHoldTicket = (): boolean => {
    if (cartLines.length === 0 || settlingOrder || blockedByPayment()) return false
    playPOSTouchTone('action')
    const held = holdTicket({
      customer: customerName.trim() || `Customer ${heldTickets.length + 1}`,
      lines: cartLines,
      type: orderType,
      heldBy: actor,
      buzzer: buzzerNumber.trim() || undefined,
      table: tableNumber.trim() || undefined,
      discountPercent: discountPercent || undefined,
      discountFixedPence: discountFixedPence || undefined,
      discountReason: discountReason || undefined,
      tipPence: tipPence || undefined,
      attachedCustomer: attachedCustomer || undefined,
      collectAt: collectAt || undefined,
    })
    if (!held) {
      setNotice(NOT_HELD)
      return false
    }
    resetTicket()
    setFlash('Ticket held — recall it from Orders › Held')
    return true
  }

  const openOrderDetails = (): OpenOrderDetails => ({
    name: customerName,
    buzzer: buzzerNumber,
    table: tableNumber,
    type: orderType,
    phone: attachedCustomer?.phone,
    email: attachedCustomer?.email,
  })

  /** The open order goes back to Orders › Open, with any new name, table or type. */
  const putBack = () => {
    const saved = !settlingOrder || saveOrderDetails(settlingOrder.id, openOrderDetails())
    resetTicket()
    if (!saved) setFlash('The new name and table were not saved: this till may be out of storage space.')
  }

  /**
   * Runs `then` once the ticket on screen is put away: an unsent ticket is held,
   * an open order goes back. Asks first when items on it were not sent yet.
   */
  const leaveTicket = (then: () => void = () => {}) => {
    if (blockedByPayment()) return
    if (unsent.length > 0) {
      setConfirmPutBack({ then })
      return
    }
    if (settlingOrder) putBack()
    else if (cartLines.length > 0 && !handleHoldTicket()) return
    then()
  }

  /** Extra items on an open order: to the kitchen now, paid with the rest. */
  const sendExtras = (): boolean => {
    if (!settlingOrder || unsent.length === 0) return false
    playPOSTouchTone('action')
    saveOrderDetails(settlingOrder.id, openOrderDetails())
    const res = addLinesToOpenOrder(settlingOrder.id, unsent, actor)
    if (!res.ok || !res.order) {
      setNotice({ title: 'Extra items not sent', text: res.message })
      return false
    }
    setSettlingOrder(res.order)
    if (res.toKitchen && tillSettings.autoPrintTillReceipt) void printExtraItemsTicket(res.order, res.added)
    setFlash(res.message)
    return true
  }

  const handleRecallHeld = (ticket: HeldTicket) =>
    leaveTicket(() => {
      const taken = takeHeldTicket(ticket.id)
      if (!taken) {
        setFlash('That ticket was already recalled on another tab.')
        return
      }
      playPOSTouchTone('action')
      setCartLines(taken.lines)
      setCustomerName(taken.customer)
      setBuzzerNumber(taken.buzzer || '')
      setTableNumber(taken.table || '')
      setOrderType(taken.type)
      setDiscountPercent(taken.discountPercent || 0)
      setDiscountFixedPence(taken.discountFixedPence || 0)
      setDiscountReason(taken.discountReason || '')
      setTipPence(taken.tipPence || 0)
      setAttachedCustomer(taken.attachedCustomer || null)
      setCollectAt(taken.collectAt || '')
      setPhoneAsked(Boolean(taken.collectAt || taken.attachedCustomer))
      setOrdersTab(null)
      // Stock may have run out while it was on hold.
      const warnings = [...new Set(taken.lines.map((l) => l.productId))].map((id) => {
        const product = products.find((p) => p.id === id)
        if (product && isSoldOut(product)) return `${product.name} is sold out now`
        return oversoldWarning(product, 0, taken.lines.reduce((n, l) => n + (l.productId === id ? l.qty : 0), 0), stockOverrides)
      })
      const options = soldOutOptions(taken.lines, stockOverrides).map((name) => `${name} is sold out now`)
      const all = [...warnings, ...options].filter(Boolean)
      if (all.length > 0) setFlash(all.join('. '))
    })

  /** Load an unpaid order (open check, or a website order paid on collection) and go straight to payment. */
  const handleSettleOpenCheck = (shown: Order) =>
    leaveTicket(() => {
      const order = getOrderById(shown.id)
      if (!isWaitingForPayment(order)) {
        setFlash(`#${shown.shortId} is already paid or finished.`)
        return
      }
      playPOSTouchTone('action')
      setCartLines(order.lines)
      setCustomerName(order.customer.name)
      setBuzzerNumber(order.customer.buzzerNumber || '')
      setTableNumber(order.customer.tableNumber || '')
      setDiscountPercent(0)
      setDiscountFixedPence(order.payment.discount || 0)
      setDiscountReason(order.payment.promoCode || '')
      setTipPence(order.payment.tip || 0)
      setSelectedLineId(null)
      setOrderType(orderTypeOf(order))
      setSettlingOrder(order)
      setOrdersTab(null)
      setTerminalMode('till')
      setPaying('payment')
    })

  /** Void a line that was already fired to the kitchen: reason + manager, stock goes back. */
  const handleVoidOpenCheckLine = (line: CartLine, reason: string) => {
    if (!settlingOrder) return
    requireManagerAuth('Void sent item', `${line.qty}x ${line.name} on #${settlingOrder.shortId} — ${reason}`, (mgrName) => {
      const res = voidOpenOrderLine(settlingOrder.id, line.lineId, reason, mgrName, unsent, lineVoidMade)
      if (!res.ok || !res.order) {
        setFlash(res.message)
        setLineVoidTarget(null)
        return
      }
      // The last sent item was swapped for new ones: the kitchen has to see those.
      const swapped = unsent.filter((l) => res.order?.lines.some((o) => o.lineId === l.lineId))
      if (swapped.some(needsKitchen) && tillSettings.autoPrintTillReceipt) void printExtraItemsTicket(res.order, swapped)
      recordTillVoid({
        kind: 'line',
        staff: actor,
        approvedBy: mgrName,
        item: `${line.qty}x ${line.name}`,
        qty: line.qty,
        value: lineUnitPrice(line) * line.qty,
        reason,
        orderShortId: settlingOrder.shortId,
      })
      setSettlingOrder(res.order)
      setCartLines((prev) => prev.filter((l) => l.lineId !== line.lineId))
      setSelectedLineId(null)
      setLineVoidTarget(null)
      setFlash(`Voided ${line.name} — ${reason}`)
    })
  }

  /** Manager price override on one line (Square "edit price"). */
  const handleApplyPriceOverride = () => {
    const lineId = priceOverrideLineId
    // An empty box is not a price of zero.
    const pence = priceOverrideInput.trim() === '' ? NaN : Math.round(Number(priceOverrideInput) * 100)
    if (!lineId || !Number.isFinite(pence) || pence < 0) return
    const line = cartLines.find((l) => l.lineId === lineId)
    if (!line) return
    requireManagerAuth('Price Override', `${line.name}: ${gbp(lineUnitPrice(line))} → ${gbp(pence)}`, (mgrName) => {
      setCartLines((prev) => prev.map((l) => (l.lineId === lineId ? { ...l, priceOverridePence: pence, priceOverrideReason: `Override by ${mgrName}` } : l)))
      logAuditEvent(mgrName, 'pos.price_override', line.name, `${gbp(lineUnitPrice(line))} -> ${gbp(pence)}`)
      setPriceOverrideLineId(null)
      setPriceOverrideInput('')
    })
  }

  const handleAttachCustomer = (c: AttachedCustomer) => {
    playPOSTouchTone('tap')
    setAttachedCustomer(c)
    setCustomerName(c.name)
    setIsCustomerLookupOpen(false)
  }

  const handleAddCustomLineItem = (name: string, pricePence: number, station: 'spuds' | 'grill' | 'drinks') => {
    playPOSTouchTone('action')
    const lineId = `custom-${Date.now()}`
    setCartLines((prev) => [
      ...prev,
      {
        lineId,
        productId: lineId,
        name: name.trim() || 'Misc item',
        base: pricePence,
        meal: false,
        extras: [],
        sauces: [],
        image: '',
        category: 'CUSTOM',
        qty: 1,
        station,
        notes: 'Misc item',
      },
    ])
    setSelectedLineId(lineId)
    setIsCustomItemModalOpen(false)
  }

  // ------------------------------------------------------------- discounts
  const handleApplyComp = (percent: number, reason: string) => {
    const apply = (by: string) => {
      playPOSTouchTone('comp')
      if (percent >= 100) {
        setDiscountPercent(0)
        setDiscountFixedPence(subtotalPence)
      } else {
        setDiscountFixedPence(0)
        setDiscountPercent(percent)
      }
      setDiscountReason(COMP_SUMMARY(percent, reason))
      logAuditEvent(by, 'pos.discount', `${percent}% Discount Applied`, `Reason: ${reason}`)
    }
    if (percent > 20) requireManagerAuth('Discount', `${percent}% off ${gbp(subtotalPence)} — ${reason}`, apply)
    else apply(actor)
  }

  const handleApplyFixedDiscount = (pence: number, reason: string) => {
    const off = Math.min(Math.round(pence), subtotalPence)
    if (off <= 0) return
    const apply = (by: string) => {
      playPOSTouchTone('comp')
      setDiscountPercent(0)
      setDiscountFixedPence(off)
      setDiscountReason(off >= subtotalPence ? COMP_SUMMARY(100, reason) : `${gbp(off)} — ${reason}`)
      logAuditEvent(by, 'pos.discount', `${gbp(off)} Discount Applied`, `Reason: ${reason}`)
    }
    if (off > subtotalPence * 0.2) requireManagerAuth('Discount', `${gbp(off)} off ${gbp(subtotalPence)} — ${reason}`, apply)
    else apply(actor)
  }

  const handleClearDiscount = () => {
    playPOSTouchTone('action')
    setDiscountPercent(0)
    setDiscountFixedPence(0)
    setDiscountReason('')
  }

  // ------------------------------------------------------- send / payment
  const orderNotes = (extra?: string) =>
    [
      // "TILL: …" keeps a renamed till out of the kitchen's allergen box (utils/kitchenNotes).
      `[TILL: ${tillName}] ${orderType.toUpperCase()}`,
      extra,
      `Cashier: ${actor}`,
      buzzerNumber ? `Buzzer #${buzzerNumber}` : null,
      tableNumber ? `Table #${tableNumber}` : null,
      discountPence > 0 && discountReason ? `Discount: ${discountReason}` : null,
    ]
      .filter(Boolean)
      .join(' • ')

  /**
   * Toast "Send" / EPOS "Order": fire the ticket to the kitchen now, take payment
   * on collection. It waits in Orders › Open until settled or voided.
   */
  const handleSendToKitchen = () => {
    if (cartLines.length === 0 || settlingOrder || askPhoneFirst('order')) return
    sendToKitchen()
  }

  /** A phone order asks once who is calling and when they collect. True = the question is open now. */
  const askPhoneFirst = (next: 'order' | PaymentTab) => {
    if (orderType !== 'phone' || settlingOrder || phoneAsked) return false
    setPhoneStep(next)
    return true
  }

  const currentPhoneDetails = (): PhoneOrderDetails => ({ name: customerName.trim(), customer: attachedCustomer, collectAt })

  /** After the phone questions: carry on with what the cashier had tapped. */
  const continuePhoneStep = (details: PhoneOrderDetails) => {
    const next = phoneStep
    setCustomerName(details.name)
    setAttachedCustomer(details.customer)
    setCollectAt(details.collectAt)
    setPhoneAsked(true)
    setPhoneStep(null)
    if (next === 'order') sendToKitchen(details)
    else if (next && next !== 'edit') {
      setIsTicketSheetOpen(false)
      setPaying(next)
    }
  }

  /** What every new order from this ticket has in common. `who`: answers given a moment ago, not in state yet. */
  const newOrderBase = (who: PhoneOrderDetails = currentPhoneDetails()) => {
    const at = orderType === 'phone' && who.collectAt ? new Date(who.collectAt) : null
    return {
      customerName: who.name || (orderType === 'eat_in' ? 'Dine In Customer' : orderType === 'phone' ? 'Phone order' : 'Counter Takeaway'),
      customerPhone: who.customer?.phone || '',
      customerEmail: who.customer?.email,
      fulfilment: 'pickup' as const,
      lines: cartLines,
      discount: discountPence,
      tip: tipPence,
      buzzerNumber: buzzerNumber.trim() || undefined,
      tableNumber: tableNumber.trim() || undefined,
      source: orderType === 'phone' ? ('PHONE' as const) : ('TILL' as const),
      ...(at && at.getTime() > Date.now() ? collectionSlot(at) : {}),
    }
  }

  /** The ticket stays on screen: nothing was stored, so there is no order and no sale. */
  const showNotSaved = (err: unknown, advice: string) => {
    console.error('Order not saved:', err)
    setNotice({ title: 'Order not saved', text: `${err instanceof Error ? err.message : 'Something went wrong.'} ${advice}` })
  }

  const sendToKitchen = (who?: PhoneOrderDetails) => {
    playPOSTouchTone('action')
    let sent: Order
    try {
      sent = createManualCounterOrder({ ...newOrderBase(who), paymentMethod: 'in_store', paymentStatus: 'pending_store', notes: orderNotes('OPEN CHECK') }, actor)
    } catch (err) {
      showNotSaved(err, 'The kitchen does not have this order. It is still on the till.')
      return
    }
    // The kitchen ticket (no prices, order number large) — payment comes later.
    if (tillSettings.autoPrintTillReceipt) void printKitchenTicket(sent)
    resetTicket()
    setFlash(`Sent #${sent.shortId} to the kitchen — take payment from Orders › Open`)
  }

  const openPayment = (tab: PaymentTab = 'payment') => {
    if (cartLines.length === 0 || askPhoneFirst(tab)) return
    playPOSTouchTone('tap')
    setIsTicketSheetOpen(false)
    setPaying(tab)
  }

  /** Common tail for every completed sale: last-order memory, CFD, receipt, and the sale-complete screen. */
  const finishSale = (order: Order, paid: Tender[], changeDue: number, tenderLabel: string) => {
    setLastCompletedTillOrder(order)
    setLastOrder(order)
    const cash = paid.filter((t) => t.method === 'cash')
    const cashTendered = cash.reduce((n, t) => n + (t.tendered ?? t.amount), 0) || undefined
    // A split bill can give change to more than one person: the receipt shows it all, the screen the last one's.
    const totalChangePence = cash.reduce((n, t) => n + Math.max(0, (t.tendered ?? t.amount) - t.amount), 0)
    const autoPrint = tillSettings.autoPrintTillReceipt
    if (autoPrint) {
      // Straight to the printer — no preview, no extra click (EPOS behaviour).
      recordReceiptDelivery(order.id, 'print', undefined, actor)
      void printOrderReceipt(order, { cashTendered, changeDue: totalChangePence }).then((res) =>
        setSaleComplete((s) => (s && s.order.id === order.id ? { ...s, printStatus: receiptStatus(res) } : s)),
      )
    } else if (cash.length > 0 && tillSettings.kickDrawerOnCash) {
      // No receipt to open the drawer with.
      void printDrawerSlip(`Cash sale #${order.shortId}`, actor).then((r) => setFlash(r.message))
    }
    resetTicket()
    setSaleComplete({ order, changeDuePence: changeDue, totalChangePence, tenderLabel, cashTendered, printStatus: autoPrint ? RECEIPT_PRINTING : undefined })
  }

  /** Reprints: straight to the printer as well. */
  const reprintReceipt = (order: Order) => {
    recordReceiptDelivery(order.id, 'print', undefined, actor)
    void printOrderReceipt(order).then((res) => setFlash(res.message))
  }
  const reprintKitchenTicket = (order: Order) => {
    void printKitchenTicket(order).then((res) => setFlash(res.message))
  }

  const completePayment = (paid: Tender[], changeDue: number) => {
    if (cartLines.length === 0) return
    const cash = paid.filter((t) => t.method === 'cash').reduce((n, t) => n + t.amount, 0)
    const card = paid.filter((t) => t.method === 'card').reduce((n, t) => n + t.amount, 0)
    const other = paid.filter((t) => t.method === 'other').reduce((n, t) => n + t.amount, 0)
    const single = paid.length === 1 && paid[0].method !== 'other'
    const paymentMethod: PaymentMethod = paid.length === 0 ? 'complimentary' : single ? (paid[0].method as 'cash' | 'card') : 'split'
    const now = new Date().toISOString()
    const splitDetails: SplitTenderPortion[] | undefined =
      paymentMethod === 'split' ? paid.map((t) => ({ method: t.method === 'other' ? 'online' : t.method, amount: t.amount, paidAt: now })) : undefined

    let order: Order | undefined
    try {
      if (settlingOrder) {
        saveOrderDetails(settlingOrder.id, openOrderDetails())
        order = settleOpenOrder(settlingOrder.id, { lines: cartLines, discount: discountPence, tip: tipPence, paymentMethod, splitDetails, actor })
      } else {
        order = createManualCounterOrder({ ...newOrderBase(), paymentMethod, paymentStatus: 'paid', notes: orderNotes(), splitDetails }, actor)
      }
    } catch (err) {
      showNotSaved(err, 'This payment is not recorded. The ticket is still on the till.')
      return
    }
    if (!order) {
      setNotice({
        title: `#${settlingOrder?.shortId} is already paid or cancelled`,
        text: `It was finished somewhere else, so nothing was recorded here.${paid.length > 0 ? ` Now ${handBackText(paid)}.` : ''}`,
      })
      resetTicket()
      return
    }
    // Added while paying: the kitchen has not seen these.
    if (unsent.some(needsKitchen) && tillSettings.autoPrintTillReceipt) void printExtraItemsTicket(order, unsent)

    recordTillSale({
      paymentMethod: paymentMethod === 'cash' || paymentMethod === 'card' ? paymentMethod : 'split',
      totalPence: cash + card + other,
      discountPence: discountPence > 0 ? discountPence : undefined,
      orderId: order.shortId,
      orderUuid: order.id,
      staffName: actor,
      splitCashPence: cash,
      splitCardPence: card,
      splitOnlinePence: other,
      tipPence,
    })

    const label =
      paid.length === 0 ? '🎁 No charge' : single ? (paid[0].method === 'cash' ? '💵 Cash' : '💳 Card') : `🔀 ${[cash && 'Cash', card && 'Card', other && 'Link'].filter(Boolean).join(' + ')}`
    finishSale(order, paid, changeDue, label)
  }

  /** Split by item: the ticked lines stay on this bill, the rest becomes a held ticket. */
  const handleSplitItems = (keepIds: string[]) => {
    const keep = cartLines.filter((l) => keepIds.includes(l.lineId))
    const rest = cartLines.filter((l) => !keepIds.includes(l.lineId))
    if (keep.length === 0 || rest.length === 0) return
    // Both parts keep their share of the discount. The tip stays with this one.
    const fixed = splitFixedDiscount(discountFixedPence, rest.reduce((n, l) => n + lineUnitPrice(l) * l.qty, 0), subtotalPence)
    const held = holdTicket({
      customer: `${customerName.trim() || 'Guest'} — rest of bill`,
      lines: rest,
      type: orderType,
      heldBy: actor,
      buzzer: buzzerNumber.trim() || undefined,
      table: tableNumber.trim() || undefined,
      discountPercent: discountPercent || undefined,
      discountFixedPence: fixed.rest || undefined,
      discountReason: discountReason || undefined,
      attachedCustomer: attachedCustomer || undefined,
      collectAt: collectAt || undefined,
    })
    if (!held) {
      setNotice(NOT_HELD)
      return
    }
    setDiscountFixedPence(fixed.kept)
    setCartLines(keep)
    setFlash(`${rest.reduce((n, l) => n + l.qty, 0)} item(s) moved to Held for the next guest`)
  }

  /** One of "2x Coke" on a line of its own, so two people can pay for one each. */
  const handleSplitOne = (lineId: string) =>
    setCartLines((prev) =>
      prev.flatMap((l) => (l.lineId === lineId && l.qty > 1 ? [{ ...l, qty: l.qty - 1 }, { ...l, qty: 1, lineId: `${l.productId}-${Date.now()}-${l.qty}` }] : [l])),
    )

  // ------------------------------------------------------------- reports
  const showXRead = () => {
    if (shift) setEodReport({ report: reportForShift(shift), autoPrint: false })
  }

  const handleSideMenu = (action: SideMenuAction) => {
    setIsSideMenuOpen(false)
    switch (action) {
      case 'float':
        requireManagerAuth('Adjust Float', 'Pay cash into or out of the till drawer float', () => setCashMovement('float'))
        break
      case 'petty':
      case 'tip_out':
        setCashMovement(action)
        break
      case 'no_sale':
        requireManagerAuth('No sale', 'Open the cash drawer without a sale', () => setIsNoSaleModalOpen(true))
        break
      case 'x_read':
        // It shows the expected cash, which a blind count must not.
        if (tillSettings.blindShiftClose) requireManagerAuth('X read', 'Shows the expected cash in the drawer', showXRead)
        else showXRead()
        break
      case 'close_till':
        if (blockedByPayment()) break
        requireManagerAuth(
          'Sign in to close the till',
          `${tillName} — manager or supervisor PIN`,
          (closer) =>
            leaveTicket(() => {
              setClosingBy(closer)
              setIsCloseTillOpen(true)
            }),
          { button: 'Sign in & close till' },
        )
        break
      case 'history':
        setIsHistoryOpen(true)
        break
      case 'stock':
        setIsStockOpen(true)
        break
      case 'orders':
        setOrdersTab('complete')
        break
      case 'reprint':
        if (lastOrder) reprintReceipt(lastOrder)
        break
      case 'timeclock':
        setIsTimeclockOpen(true)
        break
      case 'cfd':
        void openCustomerDisplay().then((r) => setFlash(r.message))
        break
      case 'settings':
        requireManagerAuth('Till settings', 'Till name, printer, drawer, sounds and float defaults', () => setIsSettingsModalOpen(true))
        break
      case 'setup':
        setShowSoftwareModal(true)
        break
      case 'shortcuts':
        setIsShortcutsOpen(true)
        break
      case 'lock':
        handleSignOffOperator()
        break
    }
  }

  /** The unpaid ticket as a customer bill (EPOS "Print"). */
  const printBill = () => {
    if (cartLines.length === 0) return
    const now = new Date().toISOString()
    const bill: Order = {
      id: settlingOrder?.id || 'bill-preview',
      shortId: settlingOrder?.shortId || 'BILL',
      source: orderType === 'phone' ? 'PHONE' : 'TILL',
      createdAt: now,
      status: 'accepted',
      fulfilment: 'pickup',
      customer: { name: customerName.trim() || 'Counter customer', phone: attachedCustomer?.phone || '', email: '', buzzerNumber: buzzerNumber || undefined, tableNumber: tableNumber || undefined },
      lines: cartLines,
      payment: { method: 'in_store', status: 'pending_store', subtotal: subtotalPence, deliveryFee: 0, serviceFee: 0, tip: tipPence, discount: discountPence, total: totalDuePence },
      estimatedDeliveryTime: '',
      etaMinutes: 0,
      timeline: [],
      kitchenNotes: orderNotes(),
    }
    void printOrderReceipt(bill, { kind: 'bill' }).then((res) => setFlash(res.message))
  }

  // ------------------------------------------------------------ menu view
  const favouriteIds = useMemo(() => {
    const since = Date.now() - 30 * 24 * 60 * 60 * 1000
    const sold = new Map<string, number>()
    for (const o of allOrdersList) {
      if (o.status === 'cancelled' || new Date(o.createdAt).getTime() < since) continue
      for (const l of o.lines) sold.set(l.productId, (sold.get(l.productId) || 0) + l.qty)
    }
    const top = [...sold.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([id]) => id)
    return new Set([...products.filter((p) => p.popular).map((p) => p.id), ...top])
  }, [allOrdersList, products])

  const storeProducts = useMemo(() => products.filter(isListedInStore), [products])
  const categories = useMemo(() => getCategories().filter((c) => storeProducts.some((p) => p.category === c.id)), [storeProducts])
  const browseLabel = browse === 'FAVOURITES' ? 'Favourites' : categories.find((c) => c.id === browse)?.label || ''

  const visibleProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    if (q) return storeProducts.filter((p) => p.name.toLowerCase().includes(q) || p.description?.toLowerCase().includes(q) || p.barcode === q)
    if (browse === 'HOME') return []
    if (browse === 'FAVOURITES') return storeProducts.filter((p) => favouriteIds.has(p.id))
    return storeProducts.filter((p) => p.category === browse)
  }, [storeProducts, browse, searchQuery, favouriteIds])

  // ------------------------------------------------------------------ float
  const handleFloatNumpadPress = (val: string) => {
    playPOSTouchTone('tap')
    if (!hasManuallyEditedFloat) {
      setHasManuallyEditedFloat(true)
      setStartingFloatString(val === '.' ? '0.' : val)
      return
    }
    if (val === '.') {
      if (startingFloatString.includes('.')) return
      setStartingFloatString((prev) => (prev ? `${prev}.` : '0.'))
      return
    }
    if (startingFloatString.includes('.')) {
      const parts = startingFloatString.split('.')
      if (parts[1] && parts[1].length >= 2) return
    }
    if (startingFloatString.replace('.', '').length >= 6) return
    setStartingFloatString((prev) => (prev === '0' ? val : `${prev}${val}`))
  }
  const handleFloatBackspace = () => {
    playPOSTouchTone('tap')
    setHasManuallyEditedFloat(true)
    setStartingFloatString((prev) => (prev.length <= 1 ? '0' : prev.slice(0, -1)))
  }
  const handleFloatSetPreset = (amount: number) => {
    playPOSTouchTone('tap')
    setHasManuallyEditedFloat(true)
    setStartingFloatString(amount.toFixed(2))
  }
  const handleOpenShift = () => {
    playPOSTouchTone('action')
    const parsed = parseFloat(startingFloatString)
    const floatVal = isNaN(parsed) || parsed < 0 ? 0 : parsed
    const floatPence = Math.round(floatVal * 100)
    requireManagerAuth(
      'Open Till Shift',
      `Open ${tillName} with £${floatVal.toFixed(2)} starting float`,
      (mgrName) => {
        const openedBy = isManagerOrAdmin(user?.role) ? actor : `${actor} (Authorized by ${mgrName})`
        openTillShift(openedBy, floatPence)
        void printDrawerSlip(`Opening float ${gbp(floatPence)}`, openedBy).then((r) => setFlash(r.message))
      },
    )
  }

  const reportModals = (
    <>
      {eodReport && (
        <EndOfDayReportModal
          report={eodReport.report}
          autoPrint={eodReport.autoPrint}
          onClose={() => {
            const after = eodReport.signOffAfter
            setEodReport(null)
            // EPOS-style: after the Z-read the till signs off for the night. The
            // next shift is opened (with its float) at the first sign-in tomorrow.
            if (after) {
              logout()
              setPinError('Till closed for the day. Sign in to open it again with the float.')
            }
          }}
        />
      )}
      {isHistoryOpen && <EndOfDayHistoryModal onClose={() => setIsHistoryOpen(false)} />}
    </>
  )

  const approveWithPin = async () => {
    if (managerPinBusy) return
    setManagerPinBusy(true)
    try {
      const check = await verifyManagerPinAsync(managerPinInput)
      if (check.ok) {
        playPOSTouchTone('action')
        setIsManagerAuthModalOpen(false)
        onManagerApproved?.(check.managerName || 'Manager')
      } else {
        setManagerPinError(check.message || 'That PIN is not a supervisor or manager PIN.')
      }
    } finally {
      setManagerPinInput('')
      setManagerPinBusy(false)
    }
  }

  const managerAuthModal = isManagerAuthModalOpen ? (
    <div className="fixed inset-0 z-[80] flex items-center [align-items:safe_center] justify-center overflow-y-auto p-4 bg-black/85 backdrop-blur-md" role="dialog" aria-modal="true" aria-label="Manager approval">
      <div className="w-full max-w-sm rounded-3xl border border-[#F5C044]/50 bg-[#0E291E] p-6 shadow-2xl space-y-4 text-white font-body text-center">
        <div className="flex items-center justify-between border-b border-white/10 pb-3">
          <div className="flex items-center gap-2 text-left">
            <span className="text-xl">🛡️</span>
            <div>
              <h3 className="font-black text-sm text-white">{managerActionTitle || 'Manager approval'}</h3>
              <p className="text-[10px] text-white/60">{managerActionDescription}</p>
            </div>
          </div>
          <button type="button" onClick={() => setIsManagerAuthModalOpen(false)} className="text-white/60 hover:text-white" aria-label="Close">
            ✕
          </button>
        </div>
        {managerPinError && <p role="alert" className="rounded-xl bg-rose-500/15 p-2.5 text-xs font-bold text-rose-200">{managerPinError}</p>}
        <PinPad
          label="Manager PIN"
          value={managerPinInput}
          onChange={(p) => {
            if (p) setManagerPinError(null)
            setManagerPinInput(p)
          }}
          busy={managerPinBusy}
          submitLabel={managerActionButton}
          onSubmit={() => void approveWithPin()}
        />
        <button type="button" onClick={() => setIsManagerAuthModalOpen(false)} className="w-full rounded-2xl border border-white/10 bg-white/5 py-3 text-sm font-bold text-white/70 hover:bg-white/15">
          Cancel
        </button>
      </div>
    </div>
  ) : null

  // ======================================================== Subway POS Operator Sign-On & Standby Gate
  if (!isAuthorized) {
    return (
      <>
        <PosOperatorStandby
          tillName={tillName}
          shift={shift}
          cartItemCount={itemCount}
          cartTotalPence={totalDuePence}
          activeAlertsCount={activeAlerts.length}
          lockReason={pinError}
          onClearLockReason={() => setPinError(null)}
          onOpenTimeclock={() => setIsTimeclockOpen(true)}
          onOpenSoftwareModal={() => setShowSoftwareModal(true)}
        />
        {isTimeclockOpen && <TimeclockModal onClose={() => setIsTimeclockOpen(false)} />}
        <TerminalSoftwareEnrollmentModal
          isOpen={showSoftwareModal}
          onClose={() => setShowSoftwareModal(false)}
          onFlash={(msg) => setFlash(msg)}
        />
      </>
    )
  }

  // ======================================================== Opening float gate
  if (!shift || shift.status === 'closed') {
    const parsedFloat = parseFloat(startingFloatString)
    const floatVal = isNaN(parsedFloat) || parsedFloat < 0 ? 0 : parsedFloat
    const userIsMgr = isManagerOrAdmin(user?.role)
    return (
      <div className="relative min-h-screen bg-portal-dark text-slate-100 flex flex-col items-center justify-center p-3 sm:p-4 select-none overflow-hidden">
        <FixedAmbientBackdrop variant="portal" />
        <div className="pointer-events-none absolute h-[500px] w-[500px] rounded-full bg-gradient-to-tr from-[#D9A430]/20 via-emerald-500/10 to-transparent blur-[120px]" />

        <div className="relative z-10 w-full max-w-md rounded-3xl border border-[#F5C044]/40 bg-[#0E291E]/90 backdrop-blur-xl p-5 sm:p-6 shadow-2xl text-center space-y-4 ring-1 ring-[#F5C044]/20">
          <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-[#F5C044]/20 border border-[#F5C044]/40 text-3xl">
            {userIsMgr ? '👑' : '🔒'}
          </div>
          <div>
            <h1 className="display text-2xl font-black text-white tracking-wide">Open Till Shift &amp; Float</h1>
            <p className="font-body text-xs text-white/60 mt-0.5">
              <strong className="text-[#F5C044]">{tillName}</strong> &bull; Signed in as{' '}
              <span className="font-bold text-white">{user?.name}</span> ({(user?.role || '').replace(/_/g, ' ').toLowerCase()})
            </p>
            {!userIsMgr && (
              <p className="mt-1 inline-block rounded-lg border border-[#F5C044]/40 bg-[#D9A430]/10 px-2.5 py-1 text-[11px] font-bold text-[#F7CC63]">
                🛡️ Manager or Supervisor PIN will be requested to confirm the opening float
              </p>
            )}
          </div>

          <div className="space-y-2.5 text-left bg-black/50 border border-white/10 rounded-2xl p-3.5">
            <label className="block text-xs font-black uppercase tracking-wider text-[#F7CC63]" htmlFor="opening-float">
              Opening float (cash in the drawer)
            </label>
            <div className="relative">
              <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-2xl font-black text-[#F5C044]">£</span>
              <input
                id="opening-float"
                type="text"
                inputMode="decimal"
                value={startingFloatString}
                onChange={(e) => {
                  const val = e.target.value
                  if (val === '' || /^\d*\.?\d{0,2}$/.test(val)) {
                    setStartingFloatString(val)
                    setHasManuallyEditedFloat(true)
                  }
                }}
                placeholder="0.00"
                className="w-full rounded-xl border-2 border-[#F5C044]/50 bg-white/10 pl-9 pr-3 py-2 font-mono text-2xl font-black text-white focus:border-[#F5C044] focus:outline-none text-right"
              />
            </div>
            <div className="grid grid-cols-5 gap-1.5">
              {[0, 30, 50, 100, 150].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => handleFloatSetPreset(preset)}
                  className={`rounded-xl py-1.5 font-mono text-xs font-bold border transition ${floatVal === preset ? 'bg-[#F5C044] text-ink border-[#F5C044] font-black' : 'bg-white/5 text-white/70 border-white/10 hover:bg-white/15'}`}
                >
                  £{preset}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-3 gap-1.5 pt-1.5 border-t border-white/10">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0'].map((digit) => (
                <button key={digit} type="button" onClick={() => handleFloatNumpadPress(digit)} className="h-10 rounded-xl bg-white/10 border border-white/15 font-mono text-lg font-black text-white hover:bg-white/20 active:scale-95 transition">
                  {digit}
                </button>
              ))}
              <button type="button" onClick={handleFloatBackspace} className="h-10 rounded-xl bg-red-950/40 border border-red-500/30 font-mono text-base font-black text-red-300 hover:bg-red-900/50 active:scale-95 transition" aria-label="Delete digit">
                ⌫
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={handleOpenShift}
            className="w-full rounded-full bg-gradient-to-r from-[#F5C044] to-[#D9A430] py-3.5 font-body text-sm font-black uppercase tracking-wider text-ink shadow-glow hover:from-[#F7CC63] hover:to-[#F5C044] transition active:scale-95"
          >
            🔓 {floatVal === 0 ? 'Open Shift with £0.00 Float' : `Open Shift with £${floatVal.toFixed(2)} Float`}
          </button>

          <div className="flex flex-wrap justify-between items-center gap-2 pt-2 border-t border-white/10 text-xs">
            <button type="button" onClick={() => setIsHistoryOpen(true)} className="text-[#F7CC63] hover:underline font-bold">
              🗂️ Past end-of-day reports
            </button>
            <Link to="/staff" className="text-[#F7CC63] hover:underline font-bold">
              👨‍🍳 Kitchen screen →
            </Link>
            <button type="button" onClick={refreshScreen} className="text-[#F7CC63] hover:underline font-bold">
              ⟳ Refresh
            </button>
            <button
              type="button"
              onClick={() => handleSignOffOperator('Signed off — select Manager to open till float.')}
              className="text-rose-400 hover:underline font-bold"
            >
              🔄 Switch Operator / Sign Off
            </button>
          </div>
        </div>
        {reportModals}
        {managerAuthModal}
      </div>
    )
  }

  // ======================================================== Till
  const ticketTitle = settlingOrder ? `#${settlingOrder.shortId} • ${settlingOrder.customer.name}` : customerName.trim() || (orderType === 'eat_in' ? 'Eat in' : orderType === 'phone' ? 'Phone order' : 'Takeaway')

  const ticketPanel = (
    <aside
      className={`${isTicketSheetOpen ? 'flex' : 'hidden'} lg:flex fixed inset-0 z-40 lg:static lg:inset-auto lg:z-auto w-full lg:w-96 xl:w-[420px] bg-[#0E291E] lg:border-l border-white/10 flex-col shrink-0 shadow-2xl overflow-y-auto overscroll-contain`}
      aria-label="Till ticket"
    >
      <div className="lg:hidden flex items-center justify-between border-b border-white/10 bg-black/60 px-3 py-2 shrink-0">
        <span className="text-xs font-black uppercase tracking-wider text-white/70">Ticket</span>
        <button type="button" onClick={() => setIsTicketSheetOpen(false)} className="rounded-xl border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-bold text-white">
          ← Back to menu
        </button>
      </div>

      {/* Order type, buzzer, table, customer */}
      <div className="p-2.5 border-b border-white/10 bg-black/40 space-y-2 shrink-0">
        <div className="flex rounded-xl bg-white/5 p-1 border border-white/10 text-xs">
          {([
            ['takeaway', '🛍️ Takeaway'],
            ['eat_in', '🍽️ Eat in'],
            ['phone', '📞 Phone'],
          ] as [OrderType, string][]).map(([id, label]) => (
            <button
              key={id}
              type="button"
              disabled={paying !== null}
              onClick={() => setOrderType(id)}
              className={`flex-1 px-2 py-1.5 rounded-lg font-black whitespace-nowrap transition disabled:opacity-60 ${orderType === id ? 'bg-[#F5C044] text-ink' : 'text-white/60 hover:text-white'}`}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-12 gap-1.5">
          <input
            type="text"
            value={buzzerNumber}
            onChange={(e) => setBuzzerNumber(e.target.value)}
            placeholder="🔔 Buzzer"
            className="col-span-3 rounded-xl border border-white/10 bg-black/60 px-2 py-1.5 font-mono text-xs font-black text-[#F7CC63] placeholder-white/30 focus:border-[#F5C044] focus:outline-none"
            aria-label="Buzzer number"
          />
          <input
            type="text"
            value={tableNumber}
            onChange={(e) => setTableNumber(e.target.value)}
            placeholder="🪑 Table"
            className="col-span-3 rounded-xl border border-white/10 bg-black/60 px-2 py-1.5 font-mono text-xs font-black text-indigo-300 placeholder-white/30 focus:border-indigo-400 focus:outline-none"
            aria-label="Table number"
          />
          <div className="col-span-6 flex gap-1">
            <input
              type="text"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder="Customer name"
              className="min-w-0 flex-1 rounded-xl border border-white/10 bg-black/60 px-2.5 py-1.5 text-xs text-white placeholder-white/30 focus:border-[#F5C044] focus:outline-none"
              aria-label="Customer name"
            />
            <button
              type="button"
              onClick={() => setIsCustomerLookupOpen(true)}
              className={`shrink-0 rounded-xl border px-2 text-xs font-bold transition ${attachedCustomer ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-300' : 'border-white/10 bg-white/5 text-white/70 hover:bg-white/15'}`}
              title={attachedCustomer ? `${attachedCustomer.phone} • ${attachedCustomer.visits} visits` : 'Find a customer by phone'}
              aria-label="Find customer"
            >
              👤
            </button>
          </div>
        </div>
        {attachedCustomer && (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-2.5 py-1 text-[10px]">
            <span className="text-emerald-200 truncate">
              <span className="font-mono">{attachedCustomer.phone}</span> &bull; {attachedCustomer.visits} {attachedCustomer.visits === 1 ? 'visit' : 'visits'} &bull; {gbp(attachedCustomer.lifetimeSpendPence)} spent
            </span>
            <button type="button" onClick={() => setAttachedCustomer(null)} className="text-white/50 hover:text-white" aria-label="Remove customer">
              ✕
            </button>
          </div>
        )}
        {orderType === 'phone' && !settlingOrder && (
          <button
            type="button"
            disabled={paying !== null}
            onClick={() => setPhoneStep('edit')}
            className="flex min-h-[40px] w-full items-center justify-between gap-2 rounded-xl border border-[#F5C044]/40 bg-[#D9A430]/10 px-2.5 text-xs font-bold text-[#EFE0B0] disabled:opacity-60"
          >
            <span>📞 {collectAt ? `Collecting at ${new Date(collectAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}` : 'Collecting as soon as possible'}</span>
            <span className="text-[#F7CC63]">{attachedCustomer || collectAt ? 'Change' : 'Add number and time'}</span>
          </button>
        )}
        {settlingOrder && (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-[#F5C044]/40 bg-[#D9A430]/10 px-2.5 py-1.5 text-[11px]">
            <span className="text-[#EFE0B0]">
              Paying for <span className="font-mono font-black">#{settlingOrder.shortId}</span>
              {settlingOrder.source === 'WEBSITE' ? ' (website order)' : ''} — taking a sent item off needs a void reason.
            </span>
            <button type="button" onClick={() => leaveTicket()} className="min-h-[40px] shrink-0 rounded-lg border border-white/15 bg-white/5 px-3 font-bold text-white/80 hover:bg-white/15">
              Put back
            </button>
          </div>
        )}
      </div>

      {/* Lines */}
      <div className="flex-1 min-h-[7rem] p-2.5 overflow-y-auto space-y-1.5 bg-black/20">
        {cartLines.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center p-6 text-white/40">
            <span className="text-4xl mb-2">🧾</span>
            <p className="font-body text-xs font-black uppercase tracking-wider">Add a dish or drink</p>
            <p className="font-body text-[11px] text-white/50 mt-0.5">Tap a product to add it to the bill</p>
          </div>
        ) : (
          cartLines.map((line) => {
            const isSelected = selectedLineId === line.lineId
            const sent = isSentLine(line.lineId)
            const product = products.find((p) => p.id === line.productId)
            const editable = !sent && !paying && product && hasOptions(product) && typeof line.priceOverridePence !== 'number'
            return (
              <div
                key={line.lineId}
                onClick={() => setSelectedLineId(isSelected ? null : line.lineId)}
                className={`rounded-xl border p-2 text-xs transition cursor-pointer ${isSelected ? 'border-[#F5C044] bg-[#F5C044]/10 shadow' : 'border-white/10 bg-black/40 hover:border-white/20'}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="font-black text-white text-[13px] leading-tight">
                    {line.qty}× {line.name}
                    {sent && <span className="ml-1.5 rounded bg-white/10 px-1 py-0.5 align-middle text-[9px] font-bold text-white/50">SENT</span>}
                  </div>
                  <span className="font-mono font-bold text-[#F7CC63] shrink-0">{gbp(lineUnitPrice(line) * line.qty)}</span>
                </div>
                {line.conversationalModifiers && line.conversationalModifiers.length > 0 && (
                  <div className="pl-3 flex flex-wrap gap-1 mt-1">
                    {line.conversationalModifiers.map((mod, idx) => (
                      <span key={idx} className={`px-1.5 py-0.5 text-[9px] rounded font-bold uppercase tracking-tight ${mod.type === 'no' ? 'bg-rose-500/20 text-rose-200' : 'bg-white/10 text-white/80'}`}>
                        {modifierText(mod)}
                      </span>
                    ))}
                  </div>
                )}
                {lineExtras(line).map((x) => (
                  <p key={x.id} className="pl-3 text-[11px] text-white/75 flex justify-between gap-2">
                    <span>
                      + {x.count > 1 ? `${x.count}× ` : ''}
                      {x.label}
                    </span>
                    <span className="font-mono text-white/50">{gbp(x.unit * x.count)}</span>
                  </p>
                ))}
                {line.salads && line.salads.length > 0 && <p className="pl-3 text-[11px] text-emerald-300/90">🥗 Salad: {saladsText(line)}</p>}
                {line.sauces.length > 0 && <p className="pl-3 text-[11px] text-[#EFE0B0]/80">Sauce: {saucesText(line)}</p>}
                {line.meal && (
                  <p className="pl-3 text-[11px] font-bold text-emerald-300 flex justify-between gap-2">
                    <span>+ Meal: {mealText(line)}</span>
                    <span className="font-mono text-white/50">{gbp(MEAL_DEAL.price)}</span>
                  </p>
                )}
                {line.notes && <p className="pl-3 text-[11px] italic text-rose-200">* {line.notes}</p>}
                {typeof line.priceOverridePence === 'number' && <p className="pl-3 text-[11px] font-bold text-sky-300">Price changed to {gbp(line.priceOverridePence)}</p>}

                {isSelected && !paying && (
                  <div className="mt-2 pt-1.5 border-t border-white/10 flex flex-wrap items-center justify-between gap-1.5" onClick={(e) => e.stopPropagation()}>
                    <div className="flex items-center gap-1">
                      <button type="button" disabled={sent} onClick={() => handleUpdateLineQty(line.lineId, -1)} className="grid h-8 w-8 place-items-center rounded-lg bg-white/10 text-white font-bold hover:bg-white/20 disabled:opacity-30" aria-label="One fewer">
                        −
                      </button>
                      <span className="font-mono text-sm font-bold text-white w-6 text-center">{line.qty}</span>
                      <button type="button" disabled={sent} onClick={() => handleUpdateLineQty(line.lineId, 1)} className="grid h-8 w-8 place-items-center rounded-lg bg-white/10 text-white font-bold hover:bg-white/20 disabled:opacity-30" aria-label="One more">
                        +
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center gap-1">
                      {editable && (
                        <button type="button" onClick={() => setWizard({ product: product!, editLineId: line.lineId })} className="rounded-lg px-2 py-1.5 text-[11px] font-bold bg-white/10 text-white/85 hover:bg-white/20">
                          ✎ Edit
                        </button>
                      )}
                      <button type="button" disabled={sent} onClick={() => setIsLineNoteModalOpen(true)} className="rounded-lg px-2 py-1.5 text-[11px] font-bold bg-white/10 text-white/85 hover:bg-white/20 disabled:opacity-30">
                        Note
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPriceOverrideLineId(line.lineId)
                          setPriceOverrideInput((lineUnitPrice(line) / 100).toFixed(2))
                        }}
                        className="rounded-lg px-2 py-1.5 text-[11px] font-bold bg-white/10 text-white/85 hover:bg-white/20"
                        title="Change the price (manager PIN)"
                      >
                        £ Price
                      </button>
                      <button type="button" onClick={handleDeleteSelectedLine} className="rounded-lg px-2 py-1.5 text-[11px] font-bold bg-red-950/60 border border-red-500/40 text-red-300 hover:bg-red-900">
                        {sent ? 'Void' : 'Delete'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )
          })
        )}
      </div>

      {/* Totals (EPOS: items, discount / total, due, tax) */}
      <div className="p-2.5 border-t border-white/10 bg-black/60 space-y-1 text-xs shrink-0">
        <div className="flex justify-between text-white/70 text-[11px]">
          <span>Items: {itemCount} &bull; Subtotal</span>
          <span className="font-mono font-bold">{gbp(subtotalPence)}</span>
        </div>
        {discountPence > 0 && (
          <div className="flex justify-between font-bold text-[#F7CC63] text-[11px] gap-2">
            <span className="truncate">Discount{discountReason ? ` (${discountReason})` : ''}</span>
            <span className="font-mono shrink-0">
              −{gbp(discountPence)}
              {!paying && (
                <button type="button" onClick={handleClearDiscount} className="ml-1 text-white/40 hover:text-white" aria-label="Remove discount">
                  ✕
                </button>
              )}
            </span>
          </div>
        )}
        {tipPence > 0 && (
          <div className="flex justify-between font-bold text-emerald-300 text-[11px]">
            <span>Gratuity</span>
            <span className="font-mono">
              +{gbp(tipPence)}
              {!paying && (
                <button type="button" onClick={() => setTipPence(0)} className="ml-1 text-white/40 hover:text-white" aria-label="Remove gratuity">
                  ✕
                </button>
              )}
            </span>
          </div>
        )}
        {showVat && (
          <div className="flex justify-between text-white/40 text-[10px]">
            <span>VAT included{orderType === 'eat_in' ? ' (eat in)' : ''}</span>
            <span className="font-mono">{gbp(vatIncludedPence)}</span>
          </div>
        )}
        <div className="flex justify-between items-baseline pt-1 border-t border-white/15">
          <span className="font-black text-sm text-white uppercase tracking-wider">Total</span>
          <span className="font-mono text-2xl font-black text-[#F5C044]">{gbp(totalDuePence)}</span>
        </div>
      </div>

      {/* EPOS function keys + Delete / Order / Pay */}
      <div className="p-2 border-t border-white/10 bg-[#081A12] space-y-1.5 shrink-0">
        {!paying && (
          <div className="grid grid-cols-4 gap-1.5 text-[10px] font-bold uppercase tracking-wide">
            {(
              [
                { icon: '➕', label: 'Misc item', run: () => setIsCustomItemModalOpen(true) },
                { icon: '🖨️', label: 'Print bill', run: printBill, needsLines: true },
                { icon: '⏸️', label: 'Hold', run: handleHoldTicket, needsLines: true, disabled: !!settlingOrder },
                { icon: '🔓', label: 'No sale', run: () => requireManagerAuth('No sale', 'Open the cash drawer without a sale', () => setIsNoSaleModalOpen(true)) },
                { icon: '🏷️', label: 'Discount', run: () => openPayment('discount'), needsLines: true },
                { icon: '💝', label: 'Gratuity', run: () => setIsTipOpen(true), needsLines: true },
                { icon: '🧾', label: 'Petty cash', run: () => setCashMovement('petty') },
                { icon: '💷', label: 'Adjust float', run: () => requireManagerAuth('Adjust Float', 'Pay cash into or out of the till drawer float', () => setCashMovement('float')) },
              ] as { icon: string; label: string; run: () => void; needsLines?: boolean; disabled?: boolean }[]
            ).map((k) => (
              <button
                key={k.label}
                type="button"
                disabled={k.disabled || (k.needsLines && cartLines.length === 0)}
                onClick={() => {
                  playPOSTouchTone('tap')
                  k.run()
                }}
                className="flex min-h-[3.25rem] flex-col items-center justify-center gap-0.5 rounded-xl border border-white/10 bg-white/5 px-1 py-1.5 text-white/80 hover:bg-white/10 active:scale-95 disabled:opacity-30"
              >
                <span className="text-sm" aria-hidden>{k.icon}</span>
                <span className="leading-tight text-center">{k.label}</span>
              </button>
            ))}
          </div>
        )}
        <div className="grid grid-cols-[1fr_1.2fr_1.5fr] gap-1.5">
          <button
            type="button"
            disabled={cartLines.length === 0 || paying !== null}
            onClick={handleVoidTicket}
            className="rounded-xl border border-rose-500/50 bg-rose-950/30 py-3.5 text-xs font-black uppercase tracking-wider text-rose-300 hover:bg-rose-900/50 disabled:opacity-30"
          >
            Delete
          </button>
          <button
            type="button"
            disabled={cartLines.length === 0 || (settlingOrder !== null && unsent.length === 0) || paying !== null}
            onClick={() => (settlingOrder ? void sendExtras() : handleSendToKitchen())}
            className="rounded-xl border border-orange-400/60 bg-orange-500/15 py-3.5 text-xs font-black uppercase tracking-wider text-orange-200 hover:bg-orange-500/25 disabled:opacity-30"
            title={settlingOrder ? 'Send the new items to the kitchen, take payment later (F8)' : 'Send to the kitchen now, take payment on collection (F8)'}
          >
            {settlingOrder ? 'Send extras' : 'Order'}
          </button>
          <button
            type="button"
            disabled={cartLines.length === 0 || paying !== null}
            onClick={() => openPayment('payment')}
            className="rounded-xl bg-[#F5C044] py-3.5 text-sm font-black uppercase tracking-wider text-ink shadow-glow hover:bg-[#F7CC63] disabled:opacity-30"
            title="Take payment (F4)"
          >
            Pay {cartLines.length > 0 ? gbp(totalDuePence) : ''}
          </button>
        </div>
        {lastOrder && !paying && (
          <button type="button" onClick={() => reprintReceipt(lastOrder)} className="w-full pt-0.5 text-center text-[11px] font-bold text-[#F7CC63]/90 hover:underline">
            🖨️ Reprint last receipt (#{lastOrder.shortId})
          </button>
        )}
      </div>
    </aside>
  )

  const rejectRefund = rejectingOrder ? getCancelRefund(rejectingOrder) : null

  const renderTicket = (ord: Order) => (
    <TicketCard
      key={ord.id}
      ord={ord}
      handleStatusChange={handleKitchenStatusChange}
      handleOpenRejectModal={handleOpenRejectModal}
      setPrintingOrder={reprintKitchenTicket}
      sendOrderToDrivers={sendOrderToDrivers}
      stationFilter={kdsStationFilter}
      onTakePayment={handleSettleOpenCheck}
      actor={actor}
    />
  )

  return (
    // 100dvh, not 100vh: on iPad/phone browsers 100vh runs under the toolbar and hid the Pay row.
    <div className="relative h-screen supports-[height:100dvh]:h-dvh w-full bg-portal-dark text-slate-100 flex flex-col overflow-hidden select-none font-body">
      <FixedAmbientBackdrop variant="portal" />

      {/* Top bar: menu, till, status, mode toggle, orders */}
      <header className="h-14 border-b border-white/10 bg-[#0E291E] px-2 sm:px-3 flex items-center justify-between gap-2 shrink-0 z-20">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => setIsSideMenuOpen(true)}
            className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-white/15 bg-white/5 text-lg text-white hover:bg-white/15"
            aria-label="Till menu"
            aria-haspopup="dialog"
          >
            ☰
          </button>
          <div className="min-w-0">
            <p className="flex items-center gap-1.5 font-mono text-xs font-black tracking-wider text-white">
              <span className="h-2 w-2 rounded-full bg-emerald-400" aria-hidden />
              {tillName.toUpperCase()}
            </p>
            <p className="hidden truncate text-[10px] text-white/50 sm:block">
              {user?.name} • Shift #{shift.shiftNumber} • {currentTime.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}
            </p>
          </div>

          {/* Unified Mode Switcher: Till Register vs Kitchen Flow */}
          <div className="ml-1 sm:ml-2 flex items-center rounded-xl border border-white/15 bg-black/40 p-0.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                playPOSTouchTone('tap')
                setTerminalMode('till')
              }}
              className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-black transition ${
                terminalMode === 'till'
                  ? 'bg-[#F5C044] text-ink shadow'
                  : 'text-white/70 hover:text-white hover:bg-white/5'
              }`}
              title="Switch to Counter Till (F1)"
            >
              <span>🥔</span>
              <span className="hidden sm:inline">Till</span>
              {cartLines.length > 0 && (
                <span className="grid h-4 min-w-4 place-items-center rounded-full bg-[#0E291E] px-1 font-mono text-[9px] font-black text-[#F5C044]">
                  {cartLines.reduce((n, l) => n + l.qty, 0)}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                playPOSTouchTone('tap')
                setTerminalMode('kitchen')
              }}
              className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-black transition ${
                terminalMode === 'kitchen'
                  ? 'bg-[#F5C044] text-ink shadow'
                  : 'text-white/70 hover:text-white hover:bg-white/5'
              }`}
              title="Switch to Live Kitchen Display Flow (F1)"
            >
              <span>👨‍🍳</span>
              <span className="hidden sm:inline">Kitchen Flow</span>
              {activeKitchenCount > 0 && (
                <span className="grid h-4 min-w-4 place-items-center rounded-full bg-rose-500 px-1 font-mono text-[9px] font-black text-white animate-pulse">
                  {activeKitchenCount}
                </span>
              )}
            </button>
          </div>
        </div>

        <div className="flex min-w-0 items-center gap-2">
          <div className="flex items-center gap-1.5 min-w-0 overflow-x-auto scrollbar-none [&>*]:shrink-0 py-1">
          {isOnline ? (
            <SyncStatusPill compact />
          ) : (
            <span className="inline-flex bg-rose-950/60 border border-rose-500/40 text-rose-300 items-center gap-1.5 rounded-xl px-2 py-1 text-[10px] font-bold" title="Offline — sales are saved on this till and upload when the connection returns">
              <span className="h-1.5 w-1.5 rounded-full bg-rose-400 animate-pulse" />
              OFFLINE
            </span>
          )}

          {/* Alarm sound status & volume settings */}
          <div className="flex items-center rounded-xl border border-white/15 bg-white/5 overflow-hidden">
            <button
              type="button"
              onClick={() => {
                const nextEnabled = !tillSettings.soundAlerts
                updateTillSettings({ soundAlerts: nextEnabled })
                setFlash(nextEnabled ? 'Order alarms active' : 'Order alarms muted')
              }}
              className={`px-2 py-1.5 text-xs font-bold transition hover:bg-white/10 ${
                !tillSettings.soundAlerts ? 'text-[#F5C044] bg-[#F5C044]/10' : 'text-emerald-400'
              }`}
              title={!tillSettings.soundAlerts ? 'Alarms muted — tap to enable sound' : 'Alarms active — tap to mute'}
              aria-label="Alarm mute toggle"
            >
              {!tillSettings.soundAlerts ? '🔇' : '🔔'}
            </button>
            <button
              type="button"
              onClick={() => setIsSoundSettingsOpen(true)}
              className="px-1.5 py-1.5 text-xs text-white/50 hover:text-white hover:bg-white/10 border-l border-white/10"
              title="Alert sound settings"
              aria-label="Sound settings"
            >
              ⚙️
            </button>
          </div>

          <button
            type="button"
            onClick={() => setIsTimeclockOpen(true)}
            className={`rounded-xl border px-2.5 py-1.5 text-xs font-bold transition flex items-center gap-1 ${
              myClock ? (isOnBreak(myClock) ? 'border-[#F5C044]/40 bg-[#D9A430]/10 text-[#F7CC63]' : 'border-emerald-400/40 bg-emerald-500/10 text-emerald-300') : 'border-white/20 bg-white/10 text-white/70 hover:bg-white/20'
            }`}
            title="Time clock"
            aria-label="Time clock"
          >
            <span>⏱️</span>
            <span className="hidden xl:inline font-mono">{myClock ? (isOnBreak(myClock) ? 'On break' : formatDuration(workedMs(myClock))) : 'Clock in'}</span>
          </button>

          {activeAlerts.length > 0 && (
            <button
              type="button"
              onClick={() => setIsOnlineOrdersModalOpen(true)}
              className="rounded-xl bg-gradient-to-r from-rose-600 to-red-600 px-3 py-1.5 font-body text-xs font-black text-white shadow-glow hover:from-rose-500 hover:to-red-500 transition animate-bounce flex items-center gap-1.5 ring-2 ring-rose-400"
            >
              <span className="text-sm">🚨</span>
              <span>
                {activeAlerts.length} New Online Order{activeAlerts.length > 1 ? 's' : ''}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setOrdersTab(openChecksCount > 0 ? 'open' : heldTickets.length > 0 ? 'held' : 'complete')}
            className={`rounded-xl border px-2.5 py-1.5 text-xs font-bold transition flex items-center gap-1.5 ${openChecksCount + heldTickets.length > 0 ? 'border-[#F5C044]/60 bg-[#D9A430]/15 text-[#EFE0B0]' : 'border-white/20 bg-white/10 text-white/80 hover:bg-white/20'}`}
            title="Held, open and completed orders — receipts and refunds"
          >
            <span>📋</span>
            <span>Orders</span>
            {openChecksCount + heldTickets.length > 0 && (
              <span className="grid h-4 min-w-4 place-items-center rounded-full bg-[#F5C044] px-1 font-mono text-[10px] font-black text-ink">{openChecksCount + heldTickets.length}</span>
            )}
          </button>

          <RefreshButton />
          <FullscreenButton />
          </div>

          {/* Outside the scrolling row, so it is always in reach */}
          <button
            type="button"
            onClick={() => handleSignOffOperator()}
            className="shrink-0 rounded-xl bg-rose-600/90 px-3 py-2 text-xs font-black text-white transition hover:bg-rose-500 active:scale-95"
            title="Sign off (F12) — the till and the sale stay open"
          >
            Sign off
          </button>
        </div>
      </header>

      <TerminalAuthorityBanner
        actor={actor}
        requireManagerAuth={requireManagerAuth}
        onClaimed={() => setFlash('This is now the main till')}
        onOpenSoftwareModal={() => setShowSoftwareModal(true)}
      />

      {storageFull && (
        <div role="alert" className="shrink-0 bg-red-700 px-4 py-2.5 text-center text-sm font-bold text-white">
          This till is out of storage space. New orders may not save. Tell the manager.
        </div>
      )}

      <div className="flex-1 flex overflow-hidden">
        {terminalMode === 'kitchen' ? (
          /* ================= UNIFIED KITCHEN DISPLAY VIEW ================= */
          <div className="flex-1 flex flex-col min-w-0 bg-[#081A12] overflow-hidden">
            {/* Kitchen Header Control Bar */}
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-[#0E291E]/80 px-3 py-2">
              <div className="flex items-center gap-3">
                <div className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full bg-emerald-400 animate-pulse" />
                  <h2 className="text-sm font-black uppercase tracking-wider text-white">Kitchen</h2>
                </div>
                <div className="hidden sm:flex items-center gap-1.5 text-xs text-white/60">
                  <span className="rounded-md bg-[#F5C044]/20 px-2 py-0.5 font-bold text-[#F7CC63]">
                    {newOrders.length} New
                  </span>
                  <span className="rounded-md bg-orange-400/20 px-2 py-0.5 font-bold text-orange-300">
                    {bakingOrders.length} Cooking
                  </span>
                  <span className="rounded-md bg-emerald-400/20 px-2 py-0.5 font-bold text-emerald-300">
                    {dispatchedOrders.length} Ready
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1" role="group" aria-label="Kitchen station filter">
                  {KITCHEN_STATIONS.map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => setKdsStationFilter(st.id)}
                      className={`rounded-lg border px-2 py-1 text-[11px] font-bold transition flex items-center gap-1 ${
                        kdsStationFilter === st.id
                          ? 'border-[#F5C044] bg-[#F5C044] text-ink font-black'
                          : 'border-white/10 bg-white/5 text-white/70 hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      <span>{st.icon}</span>
                      <span className="hidden xl:inline">{st.shortLabel}</span>
                    </button>
                  ))}
                </div>
                {cartLines.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      playPOSTouchTone('tap')
                      setTerminalMode('till')
                    }}
                    className="flex items-center gap-1.5 rounded-xl border border-blue-400/50 bg-blue-600/30 px-3 py-1.5 text-xs font-bold text-blue-200 hover:bg-blue-600/50 transition"
                  >
                    <span>🛒</span>
                    <span>Till Cart ({cartLines.length} items • {gbp(totalDuePence)})</span>
                  </button>
                )}
                <div className="relative w-44 sm:w-60">
                  <input
                    type="search"
                    value={kdsSearchQuery}
                    onChange={(e) => setKdsSearchQuery(e.target.value)}
                    placeholder="Search kitchen orders..."
                    className="w-full rounded-xl border border-white/10 bg-black/50 px-3 py-1.5 text-xs text-white placeholder-white/40 focus:border-[#F5C044] focus:outline-none"
                  />
                  {kdsSearchQuery && (
                    <button
                      type="button"
                      onClick={() => setKdsSearchQuery('')}
                      className="absolute right-2.5 top-1.5 text-xs text-white/40 hover:text-white"
                    >
                      ✕
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setIsStockOpen(true)}
                  className="rounded-xl border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-white/10"
                  title="86 items / Mark sold out"
                >
                  📦 86 Stock
                </button>
              </div>
            </div>

            {/* All Day Summary Counter Bar */}
            <div className="px-3 pt-2">
              <AllDayBar orders={[...newOrders, ...bakingOrders, ...dispatchedOrders]} stationFilter={kdsStationFilter} />
              <div className="max-h-[45vh] overflow-y-auto overscroll-contain">
                <LaterOrders orders={laterOrders} now={currentTime} renderCard={renderTicket} />
                <EarlierOrders orders={earlierOrders} actor={actor} renderCard={renderTicket} />
              </div>
            </div>

            {/* Kanban Columns */}
            <div className="flex-1 overflow-x-auto overflow-y-hidden p-3">
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 h-full min-w-[700px] lg:min-w-0">
                {/* Column 1: New / Pending */}
                <div className="flex flex-col min-h-0 rounded-2xl border border-white/10 bg-black/30 p-2.5">
                  <div className="flex items-center justify-between pb-2 mb-2 border-b border-white/10">
                    <h3 className="font-black text-xs uppercase tracking-wider text-[#F7CC63] flex items-center gap-1.5">
                      <span>📝</span>
                      <span>New</span>
                    </h3>
                    <span className="rounded-full bg-[#F5C044]/20 px-2 py-0.5 font-mono text-[11px] font-black text-[#F7CC63]">
                      {newOrders.length}
                    </span>
                  </div>
                  <div className="flex-1 overflow-y-auto space-y-2.5 pr-1">
                    {newOrders.map(renderTicket)}
                    {newOrders.length === 0 && (
                      <div className="py-12 text-center text-xs text-white/30 italic">Nothing new</div>
                    )}
                  </div>
                </div>

                {/* Column 2: In Oven / Prep */}
                <div className="flex flex-col min-h-0 rounded-2xl border border-white/10 bg-black/30 p-2.5">
                  <div className="flex items-center justify-between pb-2 mb-2 border-b border-white/10">
                    <h3 className="font-black text-xs uppercase tracking-wider text-orange-300 flex items-center gap-1.5">
                      <span>🍳</span>
                      <span>Cooking</span>
                    </h3>
                    <span className="rounded-full bg-orange-400/20 px-2 py-0.5 font-mono text-[11px] font-black text-orange-300">
                      {bakingOrders.length}
                    </span>
                  </div>
                  <div className="flex-1 overflow-y-auto space-y-2.5 pr-1">
                    {bakingOrders.map(renderTicket)}
                    {bakingOrders.length === 0 && (
                      <div className="py-12 text-center text-xs text-white/30 italic">Nothing cooking</div>
                    )}
                  </div>
                </div>

                {/* Column 3: Ready / Dispatch */}
                <div className="flex flex-col min-h-0 rounded-2xl border border-white/10 bg-black/30 p-2.5">
                  <div className="flex items-center justify-between pb-2 mb-2 border-b border-white/10">
                    <h3 className="font-black text-xs uppercase tracking-wider text-emerald-300 flex items-center gap-1.5">
                      <span>🛵</span>
                      <span>Ready</span>
                    </h3>
                    <span className="rounded-full bg-emerald-400/20 px-2 py-0.5 font-mono text-[11px] font-black text-emerald-300">
                      {dispatchedOrders.length}
                    </span>
                  </div>
                  <div className="flex-1 overflow-y-auto space-y-2.5 pr-1">
                    {dispatchedOrders.map(renderTicket)}
                    {dispatchedOrders.length === 0 && (
                      <div className="py-12 text-center text-xs text-white/30 italic">Nothing waiting</div>
                    )}
                  </div>
                </div>

                {/* Column 4: Completed */}
                <div className="flex flex-col min-h-0 rounded-2xl border border-white/10 bg-black/30 p-2.5">
                  <div className="flex items-center justify-between pb-2 mb-2 border-b border-white/10">
                    <h3 className="font-black text-xs uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                      <span>✓</span>
                      <span>Done today</span>
                    </h3>
                    <span className="rounded-full bg-white/10 px-2 py-0.5 font-mono text-[11px] font-bold text-white/60">
                      {completedOrders.length}
                    </span>
                  </div>
                  <div className="flex-1 overflow-y-auto space-y-2.5 pr-1">
                    {completedOrders.slice(0, 15).map(renderTicket)}
                    {completedOrders.length === 0 && (
                      <div className="py-12 text-center text-xs text-white/30 italic">Nothing yet</div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        ) : paying ? (
          <PaymentScreen
            key={settlingOrder?.id || 'ticket'}
            className="fixed inset-0 z-[45] lg:static lg:z-auto flex-1"
            initialTab={paying}
            title={ticketTitle}
            subtotalPence={subtotalPence}
            discountPence={discountPence}
            discountLabel={discountReason}
            tipPence={tipPence}
            vatPence={vatIncludedPence}
            showVat={showVat}
            lines={cartLines}
            tipPromptEnabled={tillSettings.tipPrompt}
            tenders={tenders}
            onTendersChange={setTenders}
            covers={covers}
            onCoversChange={setCovers}
            splitItemsDisabledReason={settlingOrder ? 'This order was already sent to the kitchen as one ticket — split it by guest instead.' : undefined}
            onSetTip={setTipPence}
            onApplyComp={handleApplyComp}
            onApplyFixedDiscount={handleApplyFixedDiscount}
            onClearDiscount={handleClearDiscount}
            onSplitItems={handleSplitItems}
            onSplitOne={handleSplitOne}
            onComplete={completePayment}
            onClose={() => setPaying(null)}
          />
        ) : (
          <section className="flex-1 flex flex-col min-w-0 bg-[#081A12]">
            {/* Live Kitchen Status Stream Bar inside Till mode */}
            <div className="flex items-center justify-between border-b border-white/10 bg-[#0E291E]/90 px-3 py-1.5 text-xs shrink-0">
              <div className="flex items-center gap-2 overflow-x-auto scrollbar-none">
                <span className="font-bold text-white/60 uppercase tracking-wider text-[10px]">Kitchen status:</span>
                <button
                  type="button"
                  onClick={() => {
                    playPOSTouchTone('tap')
                    setTerminalMode('kitchen')
                  }}
                  className={`flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-bold transition ${
                    newOrders.length > 0 ? 'bg-[#D9A430]/20 text-[#F7CC63] border border-[#D9A430]/30 animate-pulse' : 'bg-white/5 text-white/60'
                  }`}
                  title="View pending online and counter orders in kitchen"
                >
                  <span>📝</span>
                  <span>{newOrders.length} New</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    playPOSTouchTone('tap')
                    setTerminalMode('kitchen')
                  }}
                  className={`flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-bold transition ${
                    bakingOrders.length > 0 ? 'bg-orange-500/20 text-orange-300 border border-orange-500/30' : 'bg-white/5 text-white/60'
                  }`}
                  title="View orders currently baking in the oven"
                >
                  <span>🍳</span>
                  <span>{bakingOrders.length} Cooking</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    playPOSTouchTone('tap')
                    setTerminalMode('kitchen')
                  }}
                  className={`flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-bold transition ${
                    dispatchedOrders.length > 0 ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30' : 'bg-white/5 text-white/60'
                  }`}
                  title="View orders ready for pickup or driver delivery"
                >
                  <span>🛵</span>
                  <span>{dispatchedOrders.length} Ready</span>
                </button>
              </div>
              <button
                type="button"
                onClick={() => {
                  playPOSTouchTone('tap')
                  setTerminalMode('kitchen')
                }}
                className="hidden sm:flex items-center gap-1 text-[11px] font-bold text-[#F7CC63] hover:text-[#EFE0B0] transition shrink-0 ml-2"
              >
                <span>Kitchen Flow →</span>
              </button>
            </div>

            {/* Breadcrumb + search (EPOS: HOME › JUST SPUDS) */}
            <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-white/10 bg-[#0E291E]/60 px-2.5 py-2">
              <nav className="flex min-w-0 items-center gap-1.5 text-xs font-black uppercase tracking-wider" aria-label="Menu path">
                <button
                  type="button"
                  onClick={() => {
                    setBrowse('HOME')
                    setSearchQuery('')
                  }}
                  className={`rounded-lg px-2.5 py-1.5 ${browse === 'HOME' && !searchQuery ? 'bg-white/10 text-white' : 'text-white/60 hover:bg-white/10 hover:text-white'}`}
                >
                  Home
                </button>
                {(browse !== 'HOME' || searchQuery) && (
                  <>
                    <span className="text-white/30" aria-hidden>
                      ›
                    </span>
                    <span className="truncate text-[#F7CC63]">{searchQuery ? `“${searchQuery}”` : browseLabel}</span>
                  </>
                )}
              </nav>
              <div className="ml-auto flex min-w-[10rem] flex-1 items-center gap-1.5 sm:flex-none sm:w-64">
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="🔍 Search the menu"
                  className="w-full rounded-xl border border-white/10 bg-black/50 px-3 py-2 text-xs text-white placeholder-white/40 focus:border-[#F5C044] focus:outline-none"
                  aria-label="Search the menu"
                />
                <button type="button" onClick={() => setIsBarcodeModalOpen(true)} className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-white/10 bg-white/5 text-sm hover:bg-white/15" title="Barcode / SKU" aria-label="Barcode or SKU">
                  📟
                </button>
              </div>
            </div>

            {/* Category bar — one tap between categories. Wraps on a till screen so
                every category is always in view (EPOS); scrolls sideways on a phone. */}
            <div className="flex shrink-0 gap-1.5 overflow-x-auto scrollbar-none px-2.5 py-2 [&>button]:shrink-0 md:flex-wrap md:overflow-visible">
              {[{ id: 'FAVOURITES', label: '★ Favourites' }, ...categories].map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    setBrowse(c.id)
                    setSearchQuery('')
                  }}
                  className={`rounded-full border px-3 py-1.5 text-[11px] font-black uppercase tracking-wider transition ${
                    browse === c.id && !searchQuery ? 'border-[#F7CC63] bg-[#F5C044] text-ink' : 'border-white/10 bg-white/5 text-white/75 hover:bg-white/10'
                  }`}
                >
                  {c.label}
                </button>
              ))}
            </div>

            <div className="flex-1 overflow-y-auto overscroll-contain p-2.5 pb-24 lg:pb-3">
              {browse === 'HOME' && !searchQuery ? (
                <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-2.5">
                  {[{ id: 'FAVOURITES', label: '★ Favourites' }, ...categories].map((c) => {
                    const count = c.id === 'FAVOURITES' ? storeProducts.filter((p) => favouriteIds.has(p.id)).length : storeProducts.filter((p) => p.category === c.id).length
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => {
                          playPOSTouchTone('tap')
                          setBrowse(c.id)
                        }}
                        className={`flex min-h-[96px] flex-col justify-between rounded-2xl border bg-gradient-to-br p-3 text-left shadow-md transition hover:brightness-125 active:scale-95 ${
                          CATEGORY_TILE[c.id] || 'from-white/15 to-white/5 border-white/20 text-white'
                        }`}
                      >
                        <span className="text-sm font-black uppercase tracking-wider leading-tight">{c.label}</span>
                        <span className="text-[11px] font-bold opacity-70">
                          {count} item{count === 1 ? '' : 's'}
                        </span>
                      </button>
                    )
                  })}
                  <button
                    type="button"
                    onClick={() => setIsCustomItemModalOpen(true)}
                    className="flex min-h-[96px] flex-col justify-between rounded-2xl border border-dashed border-purple-400/50 bg-purple-500/10 p-3 text-left text-purple-100 hover:bg-purple-500/20 active:scale-95"
                  >
                    <span className="text-sm font-black uppercase tracking-wider">➕ Misc item</span>
                    <span className="text-[11px] font-bold opacity-70">Any name, any price</span>
                  </button>
                </div>
              ) : visibleProducts.length === 0 ? (
                <p className="rounded-2xl border border-dashed border-white/15 p-10 text-center text-xs text-white/45">{searchQuery ? 'Nothing on the menu matches that.' : 'No items in this category yet.'}</p>
              ) : (
                <div className="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-2.5 auto-rows-max content-start">
                  {visibleProducts.map((prod) => {
                    const soldOut = isSoldOut(prod)
                    const low = !soldOut && typeof prod.stockQuantity === 'number' && prod.stockQuantity <= (prod.lowStockThreshold ?? 5)
                    return (
                      <button
                        key={prod.id}
                        type="button"
                        disabled={soldOut}
                        onClick={() => handleItemClick(prod)}
                        className={`relative flex min-h-[96px] flex-col justify-between rounded-2xl border p-3 text-left shadow-md transition ${
                          soldOut ? 'cursor-not-allowed border-red-500/20 bg-[#0E291E]/40 opacity-55' : 'border-white/15 bg-[#0E291E] hover:border-[#F5C044] hover:bg-[#163829] active:scale-95'
                        }`}
                      >
                        <span className={`line-clamp-2 text-[13px] font-black leading-tight ${soldOut ? 'text-white/50' : 'text-white'}`}>{prod.name}</span>
                        <span className="mt-2 flex items-end justify-between gap-1">
                          <span className="font-mono text-sm font-black text-[#F7CC63]">{gbp(sellPrice(prod, 'store'))}</span>
                          {soldOut ? (
                            <span className="rounded bg-red-950/90 border border-red-500/60 px-1.5 text-[9px] font-black text-red-300">SOLD OUT</span>
                          ) : low ? (
                            <span className="rounded bg-[#D9A430]/20 border border-[#F5C044]/50 px-1.5 text-[9px] font-bold text-[#F7CC63]">{prod.stockQuantity} left</span>
                          ) : null}
                        </span>
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
          </section>
        )}

        {/* Tablet / phone: total bar that opens the ticket sheet */}
        {terminalMode === 'till' && !isTicketSheetOpen && !paying && (
          <div className="lg:hidden fixed inset-x-0 bottom-0 z-30 border-t border-white/10 bg-[#0E291E]/95 backdrop-blur px-3 py-2 flex items-center gap-2 shadow-2xl">
            <button type="button" onClick={() => setIsTicketSheetOpen(true)} className="flex-1 flex items-center justify-between rounded-xl border border-white/15 bg-white/5 px-3 py-2.5 text-left" aria-label="View ticket">
              <span className="text-xs font-bold text-white">
                🧾 {itemCount} item{itemCount === 1 ? '' : 's'}
                {settlingOrder && <span className="ml-1 text-[#F7CC63]">• #{settlingOrder.shortId}</span>}
              </span>
              <span className="font-mono text-lg font-black text-[#F7CC63]">{gbp(totalDuePence)}</span>
            </button>
            <button type="button" onClick={() => openPayment('payment')} disabled={cartLines.length === 0} className="rounded-xl bg-[#F5C044] px-4 py-2.5 text-xs font-black uppercase tracking-wider text-ink shadow-glow disabled:opacity-40">
              Pay
            </button>
          </div>
        )}

        {terminalMode === 'till' && ticketPanel}
      </div>

      {flash && (
        <div className="pointer-events-none fixed bottom-20 left-1/2 z-[70] max-w-[calc(100vw-2rem)] -translate-x-1/2 rounded-full border border-emerald-400/40 bg-[#0E291E]/95 px-4 py-2 text-center text-xs font-bold text-emerald-300 shadow-2xl backdrop-blur lg:bottom-5" role="status">
          {flash}
        </div>
      )}

      {/* ---------------------------------------------------- screens & pop-ups */}
      {wizard && <ItemOptionsWizard product={wizard.product} initial={wizard.editLineId ? cartLines.find((l) => l.lineId === wizard.editLineId) : undefined} onClose={() => setWizard(null)} onConfirm={handleWizardConfirm} />}

      {ordersTab && (
        <OrdersScreen
          initialTab={ordersTab}
          actor={actor}
          onClose={() => setOrdersTab(null)}
          onRecallHeld={handleRecallHeld}
          onSettle={handleSettleOpenCheck}
          onReprint={reprintReceipt}
          requireManagerAuth={requireManagerAuth}
          onFlash={setFlash}
        />
      )}

      {isSideMenuOpen && (
        <TillSideMenu
          tillName={tillName}
          userName={actor}
          shiftNumber={shift.shiftNumber}
          floatPence={shift.startingFloat}
          canReprint={Boolean(lastOrder)}
          isManager={isAdminConsoleRole(user?.role)}
          onAction={handleSideMenu}
          onClose={() => setIsSideMenuOpen(false)}
        />
      )}

      {cashMovement && <CashMovementModal kind={cashMovement} staffName={actor} onClose={() => setCashMovement(null)} onDone={setFlash} />}

      {isStockOpen && <StockModal onClose={() => setIsStockOpen(false)} actor={actor} requireManagerAuth={requireManagerAuth} />}

      {isCloseTillOpen && (
        <CloseTillScreen
          shift={shift}
          userName={closingBy || actor}
          blindClose={tillSettings.blindShiftClose}
          heldCount={heldTickets.length}
          openChecksDue={getOpenChecksDueToday()}
          onBack={() => setIsCloseTillOpen(false)}
          onOpenOrders={(tab) => setOrdersTab(tab)}
          onShowReport={(report) => setEodReport({ report, autoPrint: false })}
          onShowHistory={() => setIsHistoryOpen(true)}
          onClosed={(closed) => {
            setIsCloseTillOpen(false)
            setEodReport({ report: closed.report || reportForShift(closed), autoPrint: true, signOffAfter: true })
          }}
        />
      )}

      {reportModals}

      {isShortcutsOpen && (
        <SimpleDialog title="Keyboard shortcuts" onClose={() => setIsShortcutsOpen(false)}>
          <ul className="space-y-1.5 text-sm">
            {[
              ['F1', 'Switch between Counter Till and Kitchen Flow'],
              ['F4 / F5', 'Take payment'],
              ['F8', 'Order — send to the kitchen, pay later'],
              ['F9', 'Hold the ticket'],
              ['F12', 'Switch operator / Sign off (shift & sale stay open)'],
              ['F2, / or Ctrl+K', 'Search the menu'],
              ['Enter (payment)', 'Cash for the amount shown'],
              ['Esc', 'Back / close'],
            ].map(([k, v]) => (
              <li key={k} className="flex justify-between gap-3">
                <span className="font-mono text-[#F7CC63]">{k}</span>
                <span className="text-white/75 text-right">{v}</span>
              </li>
            ))}
          </ul>
        </SimpleDialog>
      )}

      {isTipOpen && (
        <TipDialog
          current={tipPence}
          onClose={() => setIsTipOpen(false)}
          onSet={(p) => {
            setTipPence(p)
            setIsTipOpen(false)
          }}
        />
      )}

      {isNoSaleModalOpen && (
        <SimpleDialog title="🔓 No sale — open drawer" onClose={() => setIsNoSaleModalOpen(false)}>
          <p className="text-xs text-white/60">Why is the drawer being opened?</p>
          <div className="mt-3 space-y-2">
            {['Making change for a customer', 'Checking the float', 'Coin refill from the safe', 'Manager check'].map((reason) => (
              <button
                key={reason}
                type="button"
                onClick={() => {
                  performNoSaleDrawerKick(actor, reason)
                  setIsNoSaleModalOpen(false)
                  void printDrawerSlip(`No sale: ${reason}`, actor).then((r) => setFlash(`${r.message} (${reason})`))
                }}
                className="w-full rounded-xl border border-white/10 bg-white/5 p-3 text-left text-xs font-bold text-white hover:bg-[#F5C044] hover:text-ink transition"
              >
                {reason}
              </button>
            ))}
          </div>
        </SimpleDialog>
      )}

      {isSettingsModalOpen && <TillSettingsModal onClose={() => setIsSettingsModalOpen(false)} actor={actor} />}

      {/* Automatic updates wait while a sale is being rung up (components/UpdateBanner). */}
      {(cartLines.length > 0 || settlingOrder) && <span hidden data-update-blocker="ticket" />}

      {saleComplete && (
        <SaleCompleteModal
          order={saleComplete.order}
          changeDuePence={saleComplete.changeDuePence}
          tenderLabel={saleComplete.tenderLabel}
          actor={actor}
          printStatus={saleComplete.printStatus}
          onPrint={(o) => printOrderReceipt(o, { cashTendered: saleComplete.cashTendered, changeDue: saleComplete.totalChangePence })}
          onNewSale={() => {
            setSaleComplete(null)
            if (tillSettings.lockAfterSale) {
              logout()
              setPinError('Sale complete — next person, enter your PIN.')
            }
          }}
        />
      )}

      {isTimeclockOpen && <TimeclockModal onClose={() => setIsTimeclockOpen(false)} user={user} />}
      {isCustomerLookupOpen && <CustomerLookupModal onClose={() => setIsCustomerLookupOpen(false)} onAttach={handleAttachCustomer} />}

      {priceOverrideLineId && (
        <div className="fixed inset-0 z-50 flex items-center [align-items:safe_center] justify-center overflow-y-auto p-4 bg-black/85 backdrop-blur-md" role="dialog" aria-modal="true" aria-label="Change price">
          <form
            onSubmit={(e) => {
              e.preventDefault()
              handleApplyPriceOverride()
            }}
            className="w-full max-w-xs rounded-3xl border border-sky-400/40 bg-[#0E291E] p-5 shadow-2xl space-y-3 text-white font-body"
          >
            <div className="flex items-center justify-between border-b border-white/10 pb-2">
              <h3 className="font-bold text-sm">£ Change price</h3>
              <button type="button" onClick={() => setPriceOverrideLineId(null)} className="text-white/60 hover:text-white" aria-label="Close">
                ✕
              </button>
            </div>
            <p className="text-[11px] text-white/60">New price each for {cartLines.find((l) => l.lineId === priceOverrideLineId)?.name}. Manager PIN required.</p>
            <div className="flex items-center gap-2 font-mono">
              <span className="text-white/60">£</span>
              <input
                type="number"
                inputMode="decimal"
                min={0}
                step={0.05}
                autoFocus
                required
                value={priceOverrideInput}
                onChange={(e) => setPriceOverrideInput(e.target.value)}
                className="flex-1 rounded-xl border border-white/10 bg-black/60 px-3 py-2 text-right text-xl text-white focus:border-sky-400 focus:outline-none"
              />
            </div>
            <button type="submit" disabled={priceOverrideInput.trim() === ''} className="w-full rounded-xl bg-sky-400 py-2.5 text-xs font-black uppercase tracking-wider text-ink hover:bg-sky-300 disabled:opacity-40">
              Apply →
            </button>
          </form>
        </div>
      )}

      {lineVoidTarget && (
        <SimpleDialog title="Void sent item" onClose={() => setLineVoidTarget(null)}>
          <p className="text-[11px] text-white/60">
            {lineVoidTarget.qty}× {lineVoidTarget.name} has already gone to the kitchen. Pick a reason — a manager PIN confirms it.
          </p>
          <label className="mt-3 flex min-h-[48px] items-center gap-3 rounded-xl border border-white/10 bg-white/5 px-3 text-sm font-bold">
            <input type="checkbox" checked={lineVoidMade} onChange={(e) => setLineVoidMade(e.target.checked)} className="h-6 w-6 shrink-0 accent-[#F5C044]" />
            <span>
              Already made
              <span className="block text-[11px] font-normal text-white/60">{lineVoidMade ? 'It is wasted: stock does not go back.' : 'It goes back into stock.'}</span>
            </span>
          </label>
          <div className="mt-3 space-y-1.5">
            {['Customer changed mind', 'Wrong item rung up', 'Kitchen unable to make', 'Quality issue / remake', 'Duplicate line'].map((reason) => (
              <button
                key={reason}
                type="button"
                onClick={() => handleVoidOpenCheckLine(lineVoidTarget, reason)}
                className="w-full rounded-xl border border-white/10 bg-white/5 p-2.5 text-left text-xs font-bold text-white hover:bg-rose-400 hover:text-ink transition"
              >
                {reason}
              </button>
            ))}
          </div>
        </SimpleDialog>
      )}

      {isOnlineOrdersModalOpen && activeAlerts.length > 0 && !rejectingOrder && (
        <NewOrderAlertModal
          alerts={activeAlerts}
          orders={allOrdersList}
          soundState={alertSoundState}
          onAccept={handleAcceptOnlineOrder}
          onDecline={handleOpenRejectModal}
          onSilence={dismissOrderAlert}
          onOpenSoundSettings={() => setIsSoundSettingsOpen(true)}
          // With the setting on, the ticket printed when the order arrived; with it off the shop does not want one.
          printByDefault={false}
          alreadyPrinted={tillSettings.autoPrintOnline}
        />
      )}

      {isSoundSettingsOpen && (
        <AlertSoundSettingsModal
          onClose={() => setIsSoundSettingsOpen(false)}
          actor={actor}
        />
      )}

      {rejectingOrder && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/85 backdrop-blur-md" role="dialog" aria-modal="true" aria-label="Decline order">
          <div className="w-full max-w-md rounded-3xl border border-rose-500/50 bg-[#0E291E] p-6 shadow-2xl space-y-4 text-white font-body">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div>
                <h3 className="font-black text-sm text-rose-300">Decline Order #{rejectingOrder.shortId || rejectingOrder.id.slice(-4)}</h3>
                <p className="text-[11px] text-white/60">{rejectingOrder.customer?.name} • {gbp(rejectingOrder.payment?.total || 0)}</p>
              </div>
              <button type="button" onClick={() => setRejectingOrder(null)} className="text-white/60 hover:text-white" aria-label="Close">✕</button>
            </div>
            
            <p className="text-xs text-white/70">
              {rejectingOrder.source === 'WEBSITE' ? 'Pick a reason. The customer sees it on their order page.' : 'Pick a reason.'}
            </p>
            {rejectRefund && rejectRefund.amount > 0 && (
              <p role="alert" className="rounded-xl border border-[#F5C044]/50 bg-[#163829] p-3 text-sm font-bold text-white">
                This order is paid. Give back{' '}
                {[rejectRefund.cash > 0 && `${gbp(rejectRefund.cash)} cash`, rejectRefund.card > 0 && `${gbp(rejectRefund.card)} on the card machine`].filter(Boolean).join(' and ')}. A manager confirms it.
              </p>
            )}

            <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
              {REJECTION_REASON_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    setRejectionPresetId(p.id)
                    setCustomRejectionText(p.defaultText)
                  }}
                  className={`w-full text-left p-2.5 rounded-xl border text-xs font-bold transition ${
                    rejectionPresetId === p.id
                      ? 'border-rose-400 bg-rose-500/20 text-rose-200'
                      : 'border-white/10 bg-white/5 text-white/80 hover:bg-white/10'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <div>
              <label className="text-[10px] font-bold uppercase tracking-wider text-white/50 block mb-1">Reason</label>
              <textarea
                value={customRejectionText}
                onChange={(e) => setCustomRejectionText(e.target.value)}
                rows={3}
                placeholder="Type explanation to customer..."
                className="w-full rounded-xl border border-white/15 bg-black/50 p-2.5 text-xs text-white placeholder-white/40 focus:border-rose-400 focus:outline-none"
              />
            </div>

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setRejectingOrder(null)}
                className="flex-1 rounded-xl border border-white/10 bg-white/5 py-2.5 text-xs font-bold text-white/70 hover:bg-white/15"
              >
                Keep Order
              </button>
              <button
                type="button"
                onClick={handleConfirmRejection}
                className="flex-1 rounded-xl bg-rose-600 py-2.5 text-xs font-black uppercase tracking-wider text-white hover:bg-rose-500 shadow-glow"
              >
                {rejectRefund && rejectRefund.amount > 0 ? 'Cancel & refund' : 'Cancel order'}
              </button>
            </div>
          </div>
        </div>
      )}

      {isLineNoteModalOpen && selectedLineId && (
        <LineNoteModal
          onClose={() => setIsLineNoteModalOpen(false)}
          initialNote={cartLines.find((l) => l.lineId === selectedLineId)?.notes || ''}
          onSave={(note) => {
            setCartLines((prev) => prev.map((l) => (l.lineId === selectedLineId ? { ...l, notes: note || undefined } : l)))
            setIsLineNoteModalOpen(false)
          }}
        />
      )}


      {isFastSearchOpen && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto pt-16 px-4 bg-black/85 backdrop-blur-md" role="dialog" aria-modal="true" aria-label="Find an item" onKeyDown={(e) => e.key === 'Escape' && setIsFastSearchOpen(false)}>
          <div className="w-full max-w-xl rounded-3xl border border-[#F5C044]/50 bg-[#0E291E] p-5 shadow-2xl space-y-4 text-white font-body">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <h3 className="font-black text-sm text-white">🔍 Find an item</h3>
              <button type="button" onClick={() => setIsFastSearchOpen(false)} className="text-white/60 hover:text-white" aria-label="Close">
                ✕
              </button>
            </div>
            <input
              type="text"
              autoFocus
              value={fastSearchInput}
              onChange={(e) => setFastSearchInput(e.target.value)}
              placeholder="Type spud, coke, tuna…"
              className="w-full rounded-2xl border border-[#F5C044]/40 bg-black/50 px-4 py-3 text-sm font-bold text-white placeholder:text-white/40 focus:outline-none focus:ring-2 focus:ring-[#F5C044]"
            />
            <div className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
              {storeProducts
                .filter((p) => {
                  const q = fastSearchInput.toLowerCase().trim()
                  return !q || p.name.toLowerCase().includes(q) || p.category.toLowerCase().includes(q) || p.description.toLowerCase().includes(q)
                })
                .slice(0, 12)
                .map((product) => (
                  <button
                    key={product.id}
                    type="button"
                    disabled={isSoldOut(product)}
                    onClick={() => {
                      handleItemClick(product)
                      setIsFastSearchOpen(false)
                      setFastSearchInput('')
                    }}
                    className="w-full flex items-center justify-between gap-2 p-2.5 rounded-xl border border-white/10 bg-white/5 hover:bg-[#F5C044] hover:text-ink transition text-left disabled:opacity-40"
                  >
                    <span className="text-xs font-black">{product.name}</span>
                    <span className="font-mono text-xs font-black">{isSoldOut(product) ? 'Sold out' : gbp(sellPrice(product, 'store'))}</span>
                  </button>
                ))}
            </div>
          </div>
        </div>
      )}

      {phoneStep && (
        <PhoneOrderModal
          initial={currentPhoneDetails()}
          onSave={continuePhoneStep}
          onSkip={() => continuePhoneStep(currentPhoneDetails())}
          onClose={() => setPhoneStep(null)}
        />
      )}

      {confirmPutBack && settlingOrder && (
        <SimpleDialog title={`#${settlingOrder.shortId}: items not sent yet`} onClose={() => setConfirmPutBack(null)}>
          <p className="text-sm text-white/80">The kitchen does not have {unsent.map((l) => `${l.qty}× ${l.name}`).join(', ')}.</p>
          <div className="mt-4 grid gap-2">
            <button
              type="button"
              onClick={() => {
                const { then } = confirmPutBack
                setConfirmPutBack(null)
                if (!sendExtras()) return
                putBack()
                then()
              }}
              className="min-h-[52px] rounded-xl bg-[#F5C044] px-4 text-sm font-black text-ink hover:bg-[#F7CC63]"
            >
              Send them to the kitchen
            </button>
            <button
              type="button"
              onClick={() => {
                const { then } = confirmPutBack
                setConfirmPutBack(null)
                logAuditEvent(actor, 'pos.extras_removed', `#${settlingOrder.shortId}`, unsent.map((l) => `${l.qty}x ${l.name}`).join(', '))
                putBack()
                then()
              }}
              className="min-h-[52px] rounded-xl border border-rose-500/40 bg-rose-950/40 px-4 text-sm font-bold text-rose-200 hover:bg-rose-900/60"
            >
              Take them off
            </button>
            <button type="button" onClick={() => setConfirmPutBack(null)} className="min-h-[48px] rounded-xl border border-white/15 px-4 text-sm font-bold text-white/80 hover:bg-white/10">
              Stay on this order
            </button>
          </div>
        </SimpleDialog>
      )}

      {managerAuthModal}

      {notice && (
        <div className="fixed inset-0 z-[90] flex items-center [align-items:safe_center] justify-center overflow-y-auto bg-black/85 p-4 backdrop-blur-md" role="alertdialog" aria-modal="true" aria-label={notice.title}>
          <div className="w-full max-w-md space-y-4 rounded-3xl border-2 border-[#F5C044] bg-[#0E291E] p-6 text-white shadow-2xl">
            <h3 className="text-xl font-black">{notice.title}</h3>
            <p className="text-base leading-relaxed text-white/85">{notice.text}</p>
            <button type="button" onClick={() => setNotice(null)} className="min-h-[52px] w-full rounded-xl bg-[#F5C044] text-base font-black text-ink hover:bg-[#F7CC63]">
              OK
            </button>
          </div>
        </div>
      )}

      {isBarcodeModalOpen && (
        <SimpleDialog title="📟 Barcode / SKU" onClose={() => setIsBarcodeModalOpen(false)}>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (!barcodeInput.trim()) return
              const found = getProductByBarcode(barcodeInput)
              if (found) {
                handleItemClick(found)
                setIsBarcodeModalOpen(false)
                setBarcodeInput('')
              } else {
                setFlash(`No product matches ${barcodeInput}`)
              }
            }}
            className="space-y-3"
          >
            <input
              type="text"
              autoFocus
              value={barcodeInput}
              onChange={(e) => setBarcodeInput(e.target.value)}
              placeholder="Scan a barcode or type a SKU"
              className="w-full rounded-xl border border-sky-400/40 bg-black/60 px-4 py-3 font-mono text-base font-bold text-white placeholder:text-white/40 focus:outline-none focus:ring-2 focus:ring-sky-400"
            />
            <button type="submit" className="w-full rounded-xl bg-sky-500 py-3 text-xs font-black uppercase text-ink hover:bg-sky-400 shadow transition">
              Add item →
            </button>
          </form>
        </SimpleDialog>
      )}

      {isCustomItemModalOpen && <CustomItemModal onClose={() => setIsCustomItemModalOpen(false)} onAddCustomItem={handleAddCustomLineItem} />}

      <TerminalSoftwareEnrollmentModal
        isOpen={showSoftwareModal}
        onClose={() => setShowSoftwareModal(false)}
        onFlash={(msg) => setFlash(msg)}
      />
    </div>
  )
}

function SimpleDialog({ title, onClose, children, wide = false }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="fixed inset-0 z-[60] flex items-center [align-items:safe_center] justify-center overflow-y-auto p-4 bg-black/85 backdrop-blur-md" role="dialog" aria-modal="true" aria-label={title}>
      <div className={`w-full ${wide ? 'max-w-lg' : 'max-w-sm'} rounded-3xl border border-white/15 bg-[#0E291E] p-5 shadow-2xl text-white font-body`}>
        <div className="mb-3 flex items-center justify-between gap-2 border-b border-white/10 pb-2">
          <h3 className="font-bold text-sm text-white">{title}</h3>
          <button type="button" onClick={onClose} className="grid h-8 w-8 place-items-center rounded-full text-white/60 hover:bg-white/10 hover:text-white" aria-label="Close">
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}

function TipDialog({ current, onClose, onSet }: { current: number; onClose: () => void; onSet: (pence: number) => void }) {
  const [custom, setCustom] = useState(current > 0 ? (current / 100).toFixed(2) : '')
  return (
    <SimpleDialog title="💝 Gratuity" onClose={onClose}>
      <p className="text-xs text-white/60">Tips are kept apart from sales on the end-of-day report.</p>
      <div className="mt-3 grid grid-cols-4 gap-2">
        {[0, 50, 100, 200].map((t) => (
          <button key={t} type="button" onClick={() => onSet(t)} className={`rounded-xl py-3 text-sm font-black transition ${current === t ? 'bg-[#F5C044] text-ink' : 'bg-white/5 text-white hover:bg-white/10'}`}>
            {t === 0 ? 'None' : gbp(t)}
          </button>
        ))}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          const pence = Math.round((parseFloat(custom) || 0) * 100)
          if (pence >= 0 && pence <= 10000) onSet(pence)
        }}
        className="mt-3 flex gap-2"
      >
        <input
          type="text"
          inputMode="decimal"
          value={custom}
          onChange={(e) => /^\d*\.?\d{0,2}$/.test(e.target.value) && setCustom(e.target.value)}
          placeholder="Other amount"
          className="min-w-0 flex-1 rounded-xl border border-white/10 bg-black/50 px-3 py-2.5 font-mono text-sm text-white focus:border-[#F5C044] focus:outline-none"
        />
        <button type="submit" className="rounded-xl bg-[#F5C044] px-4 text-xs font-black uppercase text-ink hover:bg-[#F7CC63]">
          Set
        </button>
      </form>
    </SimpleDialog>
  )
}

function CustomItemModal({ onClose, onAddCustomItem }: { onClose: () => void; onAddCustomItem: (name: string, pricePence: number, station: 'spuds' | 'grill' | 'drinks') => void }) {
  const [name, setName] = useState('Misc item')
  const [priceString, setPriceString] = useState('')
  const [station, setStation] = useState<'spuds' | 'grill' | 'drinks'>('spuds')
  const parsed = parseFloat(priceString) || 0

  const handleNumpad = (val: string) => {
    playPOSTouchTone('tap')
    if (val === '⌫') return setPriceString((prev) => prev.slice(0, -1))
    if (val === '.') return setPriceString((prev) => (prev.includes('.') ? prev : prev ? `${prev}.` : '0.'))
    if (priceString.includes('.')) {
      const parts = priceString.split('.')
      if (parts[1] && parts[1].length >= 2) return
    }
    if (priceString.replace('.', '').length >= 5) return
    setPriceString((prev) => (prev === '0' ? val : `${prev}${val}`))
  }

  return (
    <SimpleDialog title="➕ Misc item" onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (parsed <= 0) return
          onAddCustomItem(name, Math.round(parsed * 100), station)
        }}
        className="space-y-3"
      >
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="What is it?"
          className="w-full rounded-xl border border-white/20 bg-white/5 px-3 py-2 text-sm text-white font-bold focus:border-purple-400 focus:outline-none"
          required
        />
        <div className="flex flex-wrap gap-1">
          {['Misc item', 'Extra filling', 'Side', 'Special', 'Price adjustment'].map((preset) => (
            <button key={preset} type="button" onClick={() => setName(preset)} className="rounded-lg bg-white/10 px-2 py-1 text-[11px] text-white/80 hover:bg-purple-600 hover:text-white transition">
              {preset}
            </button>
          ))}
        </div>
        <div className="flex items-center justify-between rounded-xl border-2 border-[#F5C044]/40 bg-black/50 px-3 py-2">
          <span className="text-2xl font-black text-[#F5C044]">£</span>
          <span className="font-mono text-2xl font-black text-white">{priceString || '0.00'}</span>
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', '⌫'].map((d) => (
            <button key={d} type="button" onClick={() => handleNumpad(d)} className="h-11 rounded-xl bg-white/10 border border-white/10 font-mono text-base font-bold text-white hover:bg-white/20 active:scale-95 transition" aria-label={d === '⌫' ? 'Delete digit' : d}>
              {d}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          {([
            ['spuds', '🥔 Oven'],
            ['grill', '🔥 Grill'],
            ['drinks', '🥤 Front'],
          ] as ['spuds' | 'grill' | 'drinks', string][]).map(([id, label]) => (
            <button key={id} type="button" onClick={() => setStation(id)} className={`py-2 rounded-xl text-[11px] font-bold border transition ${station === id ? 'bg-[#F5C044] text-ink border-[#F5C044] font-black' : 'bg-white/5 border-white/10 text-white/70'}`}>
              {label}
            </button>
          ))}
        </div>
        <button type="submit" disabled={parsed <= 0} className="w-full rounded-full bg-[#F5C044] py-3 font-body text-xs font-black uppercase tracking-wider text-ink hover:bg-[#F7CC63] transition disabled:opacity-40">
          Add {parsed > 0 ? `£${parsed.toFixed(2)}` : ''} to the bill
        </button>
      </form>
    </SimpleDialog>
  )
}

function LineNoteModal({ onClose, initialNote, onSave }: { onClose: () => void; initialNote: string; onSave: (note: string) => void }) {
  const [noteText, setNoteText] = useState(initialNote)
  return (
    <SimpleDialog title="Note for the kitchen" onClose={onClose}>
      <input
        type="text"
        value={noteText}
        onChange={(e) => setNoteText(e.target.value)}
        placeholder="e.g. allergy, well done, cut in half"
        className="w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 text-sm text-white focus:outline-none focus:border-[#F5C044]"
        autoFocus
      />
      <div className="mt-2 flex flex-wrap gap-1">
        {['Extra crispy', 'Well done', 'Cut in half', 'Separate box', 'Allergy — see customer'].map((preset) => (
          <button key={preset} type="button" onClick={() => setNoteText((prev) => (prev ? `${prev}, ${preset}` : preset))} className="rounded-lg bg-white/10 px-2 py-1 text-[11px] text-white/80 hover:bg-white/20">
            +{preset}
          </button>
        ))}
      </div>
      <button type="button" onClick={() => onSave(noteText.trim())} className="mt-3 w-full rounded-full bg-[#F5C044] py-2.5 text-xs font-black uppercase text-ink hover:bg-[#F7CC63]">
        Save note
      </button>
    </SimpleDialog>
  )
}
