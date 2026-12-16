import { useScreenAwake } from '../hooks/useScreenAwake'
import PinInput from '../components/PinInput'
import { useState, useEffect, useMemo, useRef } from 'react'
import { Link } from 'react-router-dom'
import {
  subscribeOrders,
  updateOrderStatus,
  sendOrderToDrivers,
  cancelOrder,
  getCancelRefund,
  getOrderById,
  getStatusChangeBlocker,
  undoCompletedOrder,
  isOnKitchenBoard,
  getEarlierKitchenOrders,
  getCompletedToday,
  splitHeldPreorders,
  preordersToStart,
  preorderSlotLabel,
  subscribeStock,
  toggleItemStock,
  optionStockKey,
  getKitchenPauseState,
  setKitchenPause,
  resumeKitchenOrders,
  subscribeKitchenPause,
  getKDSColumnBucket,
  PAUSE_REASON_PRESETS,
  type Order,
  type OrderStatus,
  type StatusChangeOptions,
  type KitchenPauseState,
} from '../services/orderStore'
import {
  getCurrentUser,
  subscribeAuth,
  signInWithPin,
  logout,
  hasRole,
  SHOP_FLOOR_ROLES,
  MANAGEMENT_ROLES,
  type AuthUser,
} from '../services/authStore'
import { getProducts, getSauces, isProductSoldOut, subscribeMenu } from '../services/menuStore'
import {
  dismissOrderAlert,
  previewAlertSound,
  subscribeAlertSoundState,
  subscribeOrderAlerts,
  type AlertSoundState,
  type OnlineOrderAlert,
} from '../services/alertSoundBus'
import { startOnlineOrderAlertWatcher } from '../services/orderAlerts'
import { getTillSettings, subscribeTillSettings, updateTillSettings, type TillSettings } from '../services/tillStore'
import { extrasFor, FRESH_SALAD_OPTIONS, sellPrice, type Option, type Product } from '../data/menu'
import TicketCard from './staff/TicketCard'
import AllDayBar from './staff/AllDayBar'
import KitchenClock from './staff/KitchenClock'
import { CompletedOrders, EarlierOrders, LaterOrders } from './staff/KitchenStrips'
import { newExtraItems, oldestFirst } from './staff/kitchenBoard'
import ThermalReceipt from '../components/ThermalReceipt'
import { printKitchenTicket } from '../services/receiptPrinter'
import { restoreDirectPrinter } from '../services/printerBridge'
import ManualOrderFixModal from '../components/ManualOrderFixModal'
import CreateManualOrderModal from '../components/CreateManualOrderModal'
import NewOrderAlertModal from '../components/staff/NewOrderAlertModal'
import AlertSoundSettingsModal from '../components/staff/AlertSoundSettingsModal'
import SyncStatusPill from '../components/SyncStatusPill'
import MenuPopover from '../components/MenuPopover'
import FixedAmbientBackdrop from '../components/FixedAmbientBackdrop'
import FullscreenButton from '../components/FullscreenButton'
import RefreshButton from '../components/RefreshButton'
import { cx, gbp } from '../utils/format'
import { KITCHEN_STATIONS, stationForLine, type KitchenStation } from '../utils/lineText'
import { useDocumentMeta } from '../hooks/useDocumentMeta'
import { useFullscreen } from '../hooks/useFullscreen'
import { getLocalDeviceName, isKitchenScreenDevice } from '../services/terminalLockStore'
import { subscribeSyncStatus } from '../services/cloudSync'
import { subscribeStorageFull } from '../services/sync/storageSpace'

type StaffTab = 'active' | 'new' | 'baking' | 'dispatched' | 'completed' | 'stock'

const REJECTION_REASON_PRESETS = [
  { id: 'out_of_stock', label: '🥔 Out of fresh King Edward potato stock', defaultText: 'We have temporarily run out of fresh jacket potato stock for this batch.' },
  { id: 'topping_unavailable', label: '🧀 Ingredient unavailable (custom topping sold out)', defaultText: 'One or more of your chosen toppings/fillings is currently sold out in kitchen.' },
  { id: 'rush_overload', label: '⏰ Kitchen at peak capacity (cannot fulfill in time)', defaultText: 'Kitchen is currently experiencing an extreme rush and cannot prepare your order to quality standard.' },
  { id: 'outside_radius', label: '🏠 Delivery address outside delivery radius', defaultText: 'Delivery address is outside our safe hot delivery perimeter in Aylesbury.' },
  { id: 'closing_early', label: '🚫 Store closing early for maintenance', defaultText: 'Kitchen is closing early for scheduled oven cleaning and maintenance.' },
  { id: 'not_collected', label: 'Never collected', defaultText: 'Your order was not collected, so it has been cancelled.' },
  { id: 'custom', label: '📝 Other / Custom Reason', defaultText: '' },
]

export default function StaffKDSPage() {
  useScreenAwake()
  const [user, setUser] = useState<AuthUser | null>(() => getCurrentUser())

  useDocumentMeta({
    title: 'Kitchen Display System (KDS) & Order Expediter',
    description: 'Real-time kitchen order display system and line expediter for Just Spuds Aylesbury.',
  })
  const [orders, setOrders] = useState<Order[]>([])
  const [products, setProducts] = useState<Product[]>(() => getProducts())
  const [activeTab, setActiveTab] = useState<StaffTab>('active')
  const [stockOverrides, setStockOverrides] = useState<Record<string, boolean>>({})
  const [searchQuery, setSearchQuery] = useState('')
  const [stationFilter, setStationFilter] = useState<'all' | KitchenStation>('all')
  const [channelFilter, setChannelFilter] = useState<'all' | 'delivery' | 'pickup' | 'scheduled'>('all')
  const [kitchenPause, setKitchenPauseState] = useState<KitchenPauseState>(() => getKitchenPauseState())

  // Incoming online order alarm — rings until someone accepts / declines / silences.
  const [alerts, setAlerts] = useState<OnlineOrderAlert[]>([])
  const [soundState, setSoundState] = useState<AlertSoundState>({ sounding: false, blocked: false, deferredToOtherTab: false, engine: null, enabled: true })
  const [tillSettings, setTillSettings] = useState<TillSettings>(() => getTillSettings())
  const [isSoundSettingsOpen, setIsSoundSettingsOpen] = useState(false)
  const [isMoreOpen, setIsMoreOpen] = useState(false)
  const [showFilters, setShowFilters] = useState(false)
  const moreButtonRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!isMoreOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsMoreOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [isMoreOpen])

  // Manual resolution and creation modals
  const [fixingOrder, setFixingOrder] = useState<Order | null>(null)
  const [isCreateManualOrderOpen, setIsCreateManualOrderOpen] = useState(false)

  // Pause Modal State
  const [isPauseModalOpen, setIsPauseModalOpen] = useState(false)
  const [selectedReasonCode, setSelectedReasonCode] = useState<KitchenPauseState['reasonCode']>('rush_capacity')
  const [customReasonText, setCustomReasonText] = useState<string>(PAUSE_REASON_PRESETS[0].defaultText)
  const [selectedDurationMins, setSelectedDurationMins] = useState<number>(20)

  // Order Rejection & Refund Modal State
  const [rejectingOrder, setRejectingOrder] = useState<Order | null>(null)
  const [rejectionPresetId, setRejectionPresetId] = useState<string>(REJECTION_REASON_PRESETS[0].id)
  const [customRejectionText, setCustomRejectionText] = useState<string>(REJECTION_REASON_PRESETS[0].defaultText)
  const [rejectionError, setRejectionError] = useState('')

  /** Short message at the bottom of the screen; `undoId` adds an Undo button for the order just completed. */
  const [notice, setNotice] = useState<{ text: string; undoId?: string } | null>(null)
  useEffect(() => {
    if (!notice) return
    const t = setTimeout(() => setNotice(null), 12_000)
    return () => clearTimeout(t)
  }, [notice])
  const [storageFull, setStorageFull] = useState(false)
  const [unpaired, setUnpaired] = useState(false)

  useEffect(() => {
    const unsub = subscribeMenu(() => {
      setProducts(getProducts())
    })
    return unsub
  }, [])

  // PIN login state for quick kitchen access
  const [pinInput, setPinInput] = useState('')
  const [pinError, setPinError] = useState<string | null>(null)

  // Thermal receipt modal state
  const [printingOrder, setPrintingOrder] = useState<Order | null>(null)
  // The board's clock: holds end and days change by it. The tickets count their own seconds.
  const [now, setNow] = useState(() => new Date())
  const { supported: canFullscreen, isFullscreen, toggle: toggleFullScreen } = useFullscreen()

  useEffect(() => {
    const unsubAuth = subscribeAuth((u) => setUser(u))
    const unsubOrders = subscribeOrders((all) => setOrders(all))
    const unsubPause = subscribeKitchenPause((kp) => setKitchenPauseState(kp))
    // The watcher runs even on the PIN screen so a locked kitchen tablet still rings.
    const stopWatcher = startOnlineOrderAlertWatcher()
    const unsubAlerts = subscribeOrderAlerts(setAlerts)
    const unsubSound = subscribeAlertSoundState(setSoundState)
    const unsubTill = subscribeTillSettings(setTillSettings)
    const unsubStock = subscribeStock(setStockOverrides)
    const unsubStorage = subscribeStorageFull(setStorageFull)
    const unsubSync = subscribeSyncStatus((s) => setUnpaired(s.unpaired))
    const timer = setInterval(() => setNow(new Date()), 15_000)
    void restoreDirectPrinter()
    return () => {
      unsubAuth()
      unsubOrders()
      unsubPause()
      unsubStock()
      stopWatcher()
      unsubAlerts()
      unsubSound()
      unsubTill()
      unsubStorage()
      unsubSync()
      clearInterval(timer)
    }
  }, [])

  // Browser tab title shows the count so a backgrounded KDS tab is still noticed.
  useEffect(() => {
    if (alerts.length === 0) return
    const previous = document.title
    document.title = `(${alerts.length}) NEW ORDER${alerts.length > 1 ? 'S' : ''} — Just Spuds KDS`
    return () => {
      document.title = previous
    }
  }, [alerts.length])

  // Ring once when a pre-order has to be started, and when the till adds items to a ticket that is already here.
  const heldRef = useRef<Set<string> | null>(null)
  const extrasRef = useRef<Map<string, number> | null>(null)
  useEffect(() => {
    if (orders.length === 0) return
    const { held, start } = preordersToStart(heldRef.current, orders, now)
    const { seen, added } = newExtraItems(extrasRef.current, orders)
    heldRef.current = held
    extrasRef.current = seen
    if (start.length === 0 && added.length === 0) return
    if (tillSettings.soundAlerts) previewAlertSound()
    setNotice({
      text: [
        ...start.map((o) => `Start pre-order #${o.shortId} now, for ${preorderSlotLabel(o, now)}.`),
        ...added.map((o) => `Extra items added to #${o.shortId}.`),
      ].join(' '),
    })
  }, [orders, now, tillSettings.soundAlerts])

  /** Changes an order and says so when it did not happen. */
  const changeStatus = (orderId: string, next: OrderStatus, options?: StatusChangeOptions): Order | undefined => {
    const changed = updateOrderStatus(orderId, next, options)
    if (!changed) {
      const current = getOrderById(orderId)
      setNotice({
        text: current
          ? `#${current.shortId}: ${getStatusChangeBlocker(current, next) || 'Not saved. This device may be out of storage space. Try again, or tell the manager.'}`
          : 'This order is no longer on this device.',
      })
    }
    return changed
  }

  const handleAcceptAlert = (order: Order, print: boolean, readyInMins?: number) => {
    const accepted = changeStatus(order.id, 'accepted', { readyInMins })
    // Not saved: it is still waiting, so keep ringing.
    if (!accepted && getOrderById(order.id)?.status === 'placed') return
    dismissOrderAlert(order.id)
    // Straight to the printer — the ticket, not a preview to click through.
    if (print && accepted) void printKitchenTicket(accepted)
  }

  const handleSilenceAlert = (orderId: string) => dismissOrderAlert(orderId)

  const toggleAlarmSound = () => updateTillSettings({ soundAlerts: !tillSettings.soundAlerts }, user?.name || 'Kitchen')


  const handlePinSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault()
    if (!pinInput.trim()) return
    const res = await signInWithPin(pinInput)
    if (res.ok) {
      setPinInput('')
      setPinError(null)
    } else {
      setPinError(res.message)
    }
  }

  const handleStatusChange = (orderId: string, nextStatus: OrderStatus, options?: StatusChangeOptions) => {
    const changed = changeStatus(orderId, nextStatus, options)
    if (changed && (nextStatus === 'delivered' || nextStatus === 'collected')) {
      setNotice({ text: `#${changed.shortId} marked as done.`, undoId: changed.id })
    }
  }

  const handleUndoDone = (orderId: string) => {
    const back = undoCompletedOrder(orderId, user?.name || 'Kitchen')
    setNotice({ text: back ? `#${back.shortId} is back on the screen.` : 'Could not undo. Find the order under Completed.' })
  }

  const handleOpenPauseModal = () => {
    setSelectedReasonCode('rush_capacity')
    setCustomReasonText(PAUSE_REASON_PRESETS[0].defaultText)
    setSelectedDurationMins(20)
    setIsPauseModalOpen(true)
  }

  const handleReasonCodeChange = (code: KitchenPauseState['reasonCode']) => {
    setSelectedReasonCode(code)
    const preset = PAUSE_REASON_PRESETS.find((p) => p.code === code)
    if (preset) {
      setCustomReasonText(preset.defaultText)
      setSelectedDurationMins(preset.suggestedMinutes)
    }
  }

  const handleConfirmPause = () => {
    const resumeAt = selectedDurationMins > 0
      ? new Date(Date.now() + selectedDurationMins * 60 * 1000).toISOString()
      : 'manual'
    setKitchenPause({
      isPaused: true,
      pausedAt: new Date().toISOString(),
      resumeAt,
      durationMinutes: selectedDurationMins,
      reasonCode: selectedReasonCode,
      reasonText: customReasonText.trim() || 'Kitchen temporarily paused.',
      pausedBy: user?.name || 'Kitchen',
    })
    setIsPauseModalOpen(false)
  }

  const handleResumeOrders = () => {
    resumeKitchenOrders()
  }

  /** Money already taken goes back over the till, by a manager. Null = this order can be declined here. */
  const paidRefusal = (order: Order) =>
    getCancelRefund(order).amount > 0 ? `#${order.shortId} is paid. Refund it on the till (Orders), then it can be cancelled.` : null

  const handleOpenRejectModal = (shown: Order) => {
    const order = getOrderById(shown.id) || shown
    const refusal = paidRefusal(order)
    if (refusal) {
      setNotice({ text: refusal })
      return
    }
    setRejectionError('')
    setRejectingOrder(order)
    handleSelectRejectionPreset(order.status === 'ready_for_pickup' ? 'not_collected' : REJECTION_REASON_PRESETS[0].id)
  }

  const handleSelectRejectionPreset = (presetId: string) => {
    setRejectionPresetId(presetId)
    const preset = REJECTION_REASON_PRESETS.find((p) => p.id === presetId)
    if (preset && preset.id !== 'custom') {
      setCustomRejectionText(preset.defaultText)
    } else if (preset && preset.id === 'custom') {
      setCustomRejectionText('')
    }
  }

  const handleConfirmRejection = () => {
    if (!rejectingOrder) return
    const reasonFinal = customRejectionText.trim() || 'Kitchen unavailable to prepare order.'
    // The till may have taken payment while this was open.
    const refusal = paidRefusal(getOrderById(rejectingOrder.id) || rejectingOrder)
    const res = refusal ? { ok: false, message: refusal } : cancelOrder(rejectingOrder.id, reasonFinal, { actor: user?.name || 'Kitchen' })
    if (!res.ok) {
      setRejectionError(res.message)
      return
    }
    dismissOrderAlert(rejectingOrder.id)
    setRejectingOrder(null)
    setNotice({ text: res.message })
  }

  // Filtered & station-routed orders
  const isSearching = searchQuery.trim() !== ''
  const isFiltered = stationFilter !== 'all' || channelFilter !== 'all'
  const filtersOpen = showFilters || isFiltered
  const { newOrders, bakingOrders, laterOrders, dispatchedOrders, completedOrders, earlierOrders } = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    const filtered = orders.filter((o) => {
      if (q) {
        const matchesOrder =
          o.shortId.toLowerCase().includes(q) ||
          o.customer.name.toLowerCase().includes(q) ||
          o.customer.phone.toLowerCase().includes(q) ||
          (o.customer.postcode || '').toLowerCase().includes(q) ||
          o.lines.some((l) => l.name.toLowerCase().includes(q))
        if (!matchesOrder) return false
      }
      if (stationFilter !== 'all' && !o.lines.some((l) => stationForLine(l) === stationFilter)) return false
      if (channelFilter === 'delivery' && o.fulfilment !== 'delivery') return false
      if (channelFilter === 'pickup' && o.fulfilment !== 'pickup') return false
      if (channelFilter === 'scheduled' && !o.isScheduled) return false
      return true
    })
    const inColumn = (list: Order[], column: ReturnType<typeof getKDSColumnBucket>) => list.filter((o) => getKDSColumnBucket(o.status) === column)
    // A search looks through every day; otherwise only today's work is on the board.
    const board = q ? filtered : filtered.filter((o) => isOnKitchenBoard(o, now))
    const cooking = inColumn(board, 'cooking')
    const { live, later } = q ? { live: cooking, later: [] } : splitHeldPreorders(cooking, now)
    return {
      newOrders: oldestFirst(inColumn(board, 'new'), now),
      bakingOrders: oldestFirst(live, now),
      laterOrders: later,
      dispatchedOrders: oldestFirst(inColumn(board, 'dispatch'), now),
      completedOrders: q ? inColumn(filtered, 'completed') : getCompletedToday(filtered, now),
      // Not narrowed by the station and channel buttons: nothing may be hidden without a trace.
      earlierOrders: q ? [] : getEarlierKitchenOrders(orders, now),
    }
  }, [orders, now, searchQuery, stationFilter, channelFilter])

  const optionGroups = useMemo(() => {
    const toppings = new Map<string, Option>()
    products.forEach((p) => extrasFor(p).forEach((o) => toppings.has(o.id) || toppings.set(o.id, o)))
    return [
      { kind: 'extra' as const, label: 'Toppings', options: [...toppings.values()] },
      { kind: 'sauce' as const, label: 'Sauces', options: getSauces() },
      { kind: 'salad' as const, label: 'Salads', options: FRESH_SALAD_OPTIONS },
    ]
  }, [products])

  // A device paired as the kitchen screen opens straight on the orders (like an
  // EPOS / Foodhub kitchen display); anywhere else a staff PIN is needed.
  const kitchenDevice = isKitchenScreenDevice()
  const isAuthorized = hasRole(user, SHOP_FLOOR_ROLES) || kitchenDevice

  if (!isAuthorized) {
    return (
      <div className="relative min-h-screen bg-portal-dark text-slate-100 flex flex-col items-center justify-center p-4 overflow-hidden">
        {/* Dynamic High-Tech Portal Ambient Engine */}
        <FixedAmbientBackdrop variant="portal" />
        <div className="pointer-events-none absolute h-[500px] w-[500px] rounded-full bg-gradient-to-tr from-[#D9A430]/20 via-emerald-500/10 to-transparent blur-[120px]" />

        <div className="relative z-10 mb-6 flex items-center gap-3">
          <Link
            to="/pos"
            className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/5 px-4 py-2 font-body text-xs font-bold text-white hover:bg-white/15 transition backdrop-blur-md"
          >
            <span>🥔</span>
            <span>Till</span>
          </Link>
          <Link
            to="/admin"
            className="inline-flex items-center gap-1.5 rounded-full border border-[#F5C044]/40 bg-[#F5C044]/10 px-4 py-2 font-body text-xs font-bold text-[#F7CC63] hover:bg-[#F5C044] hover:text-ink transition backdrop-blur-md"
          >
            <span>⚙️</span>
            <span>Back office</span>
          </Link>
          <FullscreenButton showLabel className="rounded-full px-4 py-2 backdrop-blur-md" />
        </div>

        {alerts.length > 0 && (
          <div className="relative z-10 mb-4 w-full max-w-sm rounded-2xl border-2 border-rose-500 bg-rose-950/60 p-3 text-center animate-alarm backdrop-blur-md">
            <p className="font-body text-sm font-black text-white">
              🔔 {alerts.length} new online order{alerts.length > 1 ? 's' : ''} waiting
            </p>
            <p className="font-body text-[11px] text-rose-200/90">Sign in to accept — the alarm keeps ringing until it's dealt with.</p>
          </div>
        )}

        <div className="relative z-10 w-full max-w-sm rounded-3xl border border-[#F5C044]/40 bg-[#0E291E]/90 backdrop-blur-xl p-8 shadow-2xl text-center ring-1 ring-[#F5C044]/20">
          <div className="mx-auto mb-4 grid h-16 w-16 place-items-center rounded-2xl bg-[#F5C044] text-3xl shadow-glow">
            👨‍🍳
          </div>
          <h1 className="display text-2xl text-white font-bold">Kitchen Display Terminal</h1>
          <p className="font-body text-xs text-white/60 mt-1 mb-6">
            Enter your staff PIN to open the kitchen screen.
          </p>

          <form onSubmit={handlePinSubmit} className="space-y-4">
            <PinInput
              maxLength={8}
              value={pinInput}
              onChange={(e) => setPinInput(e.target.value)}
              placeholder="••••"
              autoFocus
              className="w-full rounded-2xl border border-white/20 bg-white/10 px-4 py-3 text-center font-mono text-3xl tracking-[0.5em] text-white focus:border-[#F5C044] focus:outline-none"
            />

            {/* Numeric Keypad Buttons */}
            <div className="grid grid-cols-3 gap-2 pt-2">
              {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((num) => (
                <button
                  key={num}
                  type="button"
                  onClick={() => setPinInput((prev) => (prev.length < 8 ? prev + num : prev))}
                  className="rounded-xl border border-white/10 bg-white/5 py-3 font-mono text-lg font-bold text-white hover:bg-white/15 transition active:scale-95"
                >
                  {num}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setPinInput('')}
                className="rounded-xl border border-red-500/20 bg-red-950/20 py-3 font-body text-xs font-bold text-red-400 hover:bg-red-900/40"
              >
                Clear
              </button>
              <button
                type="button"
                onClick={() => setPinInput((prev) => (prev.length < 8 ? prev + '0' : prev))}
                className="rounded-xl border border-white/10 bg-white/5 py-3 font-mono text-lg font-bold text-white hover:bg-white/15"
              >
                0
              </button>
              <button
                type="button"
                onClick={() => setPinInput((prev) => prev.slice(0, -1))}
                className="rounded-xl border border-white/10 bg-white/5 py-3 font-body text-xs font-bold text-white hover:bg-white/15"
              >
                ⌫
              </button>
            </div>

            {pinError && (
              <p className="rounded-xl bg-red-950/50 border border-red-500/40 p-2.5 font-body text-xs text-red-300">
                {pinError}
              </p>
            )}

            <button
              type="submit"
              className="w-full rounded-full bg-[#F5C044] py-3.5 font-body text-xs font-black uppercase tracking-wider text-ink shadow-glow hover:bg-[#F7CC63] transition"
            >
              Sign In to Kitchen Display →
            </button>
          </form>
        </div>
      </div>
    )
  }

  // Changing a ticket's payment or total is a manager action, not a line cook's.
  const canManualFix = hasRole(user, MANAGEMENT_ROLES)

  const renderTicket = (ord: Order) => (
    <TicketCard
      key={ord.id}
      ord={ord}
      handleStatusChange={handleStatusChange}
      handleOpenRejectModal={handleOpenRejectModal}
      setPrintingOrder={setPrintingOrder}
      sendOrderToDrivers={sendOrderToDrivers}
      setFixingOrder={canManualFix ? setFixingOrder : undefined}
      stationFilter={stationFilter}
      actor={user?.name || 'Kitchen'}
    />
  )

  return (
    // overflow-x-clip (not overflow-hidden) so the sticky column headings keep working.
    <div className="relative min-h-screen bg-portal-dark text-slate-100 pb-20 pt-3 sm:pt-5 overflow-x-clip">
      {/* High-Tech Terminal Ambient Backdrop */}
      <FixedAmbientBackdrop variant="portal" />
      <div className="relative z-10 mx-auto max-w-[2560px] px-3 sm:px-5">

        {/* STAFF DEDICATED TOP BAR */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-white/10 pb-3 mb-4">
          <div className="flex min-w-0 items-center gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-[#F5C044] text-xl text-ink shadow-glow">
              👨‍🍳
            </span>
            <div className="min-w-0">
              <h1 className="display text-lg sm:text-xl text-white font-bold">Kitchen</h1>
              <p className="font-body text-xs text-white/60">
                {user ? <>Signed in: <strong>{user.name}</strong></> : <>{getLocalDeviceName()}</>}
              </p>
            </div>
          </div>

          {/* Header Action Tools — the everyday ones; the rest sit under "More". */}
          <div className="flex flex-wrap items-center gap-2 lg:justify-end [&>*]:shrink-0 [&_button]:min-h-[44px]">
            {/* Live Clock */}
            <div className="hidden xl:block rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 font-mono text-xs font-bold text-[#F7CC63]">
              🕒 <KitchenClock />
            </div>

            <SyncStatusPill />

            {/* New Manual Phone / Counter Order Button */}
            <button
              type="button"
              onClick={() => setIsCreateManualOrderOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#F5C044] px-3.5 py-1.5 font-body text-xs font-black text-ink shadow hover:bg-[#F7CC63] transition active:scale-95 whitespace-nowrap"
              title="Directly enter a phone-in or walk-in till order into KDS"
            >
              <span aria-hidden>📝</span>
              <span>
                + Phone<span className="hidden sm:inline"> / Till</span> Order
              </span>
            </button>

            {/* Kitchen Stream Pause/Resume Toggle */}
            {kitchenPause.isPaused ? (
              <button
                type="button"
                onClick={handleResumeOrders}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-1.5 font-body text-xs font-black uppercase tracking-wider text-ink shadow-glow hover:bg-emerald-400 transition animate-pulse"
                title="Click to resume accepting live orders immediately"
              >
                <span>▶️</span>
                <span>Resume Live Orders</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleOpenPauseModal}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#F5C044]/40 bg-[#D9A430]/10 px-3.5 py-1.5 font-body text-xs font-bold text-[#F7CC63] hover:bg-[#F5C044] hover:text-ink transition"
                title="Pause incoming online orders with a reason & duration"
              >
                <span>⏸️</span>
                <span>Pause Orders</span>
              </button>
            )}

            <div className="inline-flex items-stretch rounded-xl border border-white/20 bg-white/5 overflow-hidden">
              <button
                type="button"
                onClick={toggleAlarmSound}
                className={cx(
                  'inline-flex items-center gap-1.5 px-3 py-1.5 font-body text-xs font-bold transition',
                  tillSettings.soundAlerts ? 'text-white hover:bg-white/10' : 'bg-red-950/40 text-red-300 hover:bg-red-900/40',
                )}
                title={tillSettings.soundAlerts ? 'New-order alarm is on — click to mute' : 'New-order alarm is MUTED — click to turn on'}
                aria-pressed={tillSettings.soundAlerts}
              >
                <span>{tillSettings.soundAlerts ? '🔔' : '🔇'}</span>
                <span>{tillSettings.soundAlerts ? 'Alarm on' : 'Alarm muted'}</span>
              </button>
              <button
                type="button"
                onClick={() => setIsSoundSettingsOpen(true)}
                className="border-l border-white/10 px-2.5 text-xs text-white/70 hover:bg-white/10 hover:text-white"
                title="Alert sound settings — choose or upload the sound, volume, test"
                aria-label="Alert sound settings"
              >
                ⚙️
              </button>
            </div>

            <RefreshButton />
            <FullscreenButton />

            <div>
              <button
                ref={moreButtonRef}
                type="button"
                onClick={() => setIsMoreOpen((v) => !v)}
                className={cx(
                  'inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 font-body text-xs font-bold transition',
                  isMoreOpen ? 'border-[#F5C044] bg-[#F5C044] text-ink' : 'border-white/20 bg-white/5 text-white hover:bg-white/15',
                )}
                aria-haspopup="menu"
                aria-expanded={isMoreOpen}
              >
                <span aria-hidden>☰</span>
                <span>More</span>
              </button>
              {isMoreOpen && (
                <MenuPopover anchorRef={moreButtonRef} onClose={() => setIsMoreOpen(false)} label="Kitchen display tools" width={256}>
                    <Link role="menuitem" to="/pos" className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-bold text-emerald-300 hover:bg-white/10">
                      <span aria-hidden>🥔</span> Open counter till
                    </Link>
                    {hasRole(user, MANAGEMENT_ROLES) && (
                      <Link role="menuitem" to="/admin" className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-bold text-[#F7CC63] hover:bg-white/10">
                        <span aria-hidden>📊</span> Admin console
                      </Link>
                    )}
                    {canFullscreen && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setIsMoreOpen(false)
                          toggleFullScreen()
                        }}
                        className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-bold text-white hover:bg-white/10"
                      >
                        <span aria-hidden>{isFullscreen ? '🗗' : '⛶'}</span> {isFullscreen ? 'Exit full screen' : 'Full screen'}
                      </button>
                    )}
                    <Link role="menuitem" to="/" className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-bold text-white hover:bg-white/10">
                      <span aria-hidden>🌐</span> Customer website
                    </Link>
                </MenuPopover>
              )}
            </div>

            {/* A kitchen-screen device has nobody to sign off; a signed-in person does. */}
            {user && (
              <button
                type="button"
                onClick={logout}
                className="rounded-xl border border-red-500/30 bg-red-950/30 px-3 py-1.5 font-body text-xs font-bold text-red-300 hover:bg-red-900/50"
                aria-label="Sign off"
              >
                <span className="hidden sm:inline">Sign off </span>🔒
              </button>
            )}
          </div>
        </div>

        {storageFull && (
          <div role="alert" className="mb-4 rounded-2xl border-2 border-red-400 bg-red-700 p-4 font-body text-sm font-bold text-white">
            This device is out of storage space. New orders may not save. Tell the manager.
          </div>
        )}
        {unpaired && (
          <div role="alert" className="mb-4 rounded-2xl border-2 border-[#F5C044] bg-[#163829] p-4 font-body text-sm font-bold text-white">
            This device is not paired. Orders are kept here until a manager pairs it again.
          </div>
        )}

        {/* ACTIVE KITCHEN PAUSE ALERT BANNER */}
        {kitchenPause.isPaused && (
          <div className="mb-5 rounded-2xl border border-rose-500/50 bg-gradient-to-r from-rose-950 via-[#0E291E] to-rose-950 p-4 shadow-2xl flex flex-col md:flex-row md:items-center justify-between gap-3 animate-fade-in">
            <div className="flex items-start md:items-center gap-3">
              <span className="text-3xl shrink-0 mt-0.5 md:mt-0">⏸️</span>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full bg-rose-500 px-2.5 py-0.5 font-body text-[10px] font-black uppercase tracking-wider text-white">
                    Online Orders Paused
                  </span>
                  {kitchenPause.resumeAt && kitchenPause.resumeAt !== 'manual' && (
                    <span className="rounded-full bg-rose-900/80 border border-rose-400/40 px-2.5 py-0.5 font-mono text-[10px] font-bold text-rose-200">
                      Auto-resumes at ~{new Date(kitchenPause.resumeAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  )}
                  {kitchenPause.pausedBy && (
                    <span className="text-[11px] text-rose-300/80">
                      by <strong>{kitchenPause.pausedBy}</strong>
                    </span>
                  )}
                </div>
                <p className="font-body text-xs text-rose-100 mt-1 font-medium">
                  Notice: &ldquo;{kitchenPause.reasonText || 'Kitchen temporarily paused.'}&rdquo;
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleResumeOrders}
              className="rounded-xl bg-emerald-500 px-4 py-2 font-body text-xs font-black uppercase tracking-wider text-slate-950 shadow-glow hover:bg-emerald-400 transition shrink-0"
            >
              ▶️ Resume Orders Now
            </button>
          </div>
        )}

        {/* KITCHEN KANBAN BOARD */}
        <div className="flex flex-col flex-1 min-h-0">
          {/* One row. The filters stay folded away unless one is on, so nobody works from a half-hidden board. */}
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowFilters((v) => !v)}
              aria-expanded={filtersOpen}
              className="min-h-[44px] rounded-xl border border-white/20 bg-white/5 px-4 font-body text-xs font-bold text-white hover:bg-white/10"
            >
              Filter
            </button>
            {isFiltered && (
              <button
                type="button"
                onClick={() => {
                  setStationFilter('all')
                  setChannelFilter('all')
                }}
                className="min-h-[44px] rounded-xl bg-[#F5C044] px-4 font-body text-xs font-black text-ink hover:bg-[#F7CC63]"
              >
                Some orders are hidden. Show all
              </button>
            )}
            <div className="relative ml-auto min-w-0 flex-1 sm:w-64 sm:flex-none">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Find an order, name or item"
                aria-label="Find an order"
                className="w-full min-h-[44px] rounded-xl border border-white/20 bg-white/10 pl-4 pr-12 font-body text-sm text-white placeholder:text-white/60 focus:border-[#F5C044] focus:outline-none"
              />
              {searchQuery && (
                <button type="button" onClick={() => setSearchQuery('')} aria-label="Clear search" className="absolute inset-y-0 right-0 w-11 text-sm text-white/70 hover:text-white">
                  ✕
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => setActiveTab(activeTab === 'stock' ? 'active' : 'stock')}
              className={cx(
                'min-h-[44px] shrink-0 whitespace-nowrap rounded-xl px-4 font-body text-xs font-bold transition',
                activeTab === 'stock' ? 'bg-[#F5C044] text-ink' : 'border border-white/20 bg-white/5 text-white hover:bg-white/10',
              )}
            >
              {activeTab === 'stock' ? 'Back to orders' : 'Sold out / Stock'}
            </button>
          </div>

          {activeTab !== 'stock' && filtersOpen && (
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Kitchen station">
                {KITCHEN_STATIONS.map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => setStationFilter(st.id)}
                    aria-pressed={stationFilter === st.id}
                    className={cx(
                      'min-h-[44px] rounded-xl border px-3 font-body text-xs font-bold transition',
                      stationFilter === st.id ? 'border-[#F5C044] bg-[#F5C044] text-ink' : 'border-white/10 bg-white/5 text-white/80 hover:bg-white/10',
                    )}
                  >
                    {st.icon} {st.label}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Kind of order">
                {(
                  [
                    { id: 'all', label: 'All orders' },
                    { id: 'delivery', label: 'Delivery' },
                    { id: 'pickup', label: 'Pick up' },
                    { id: 'scheduled', label: 'Pre-orders' },
                  ] as const
                ).map((ch) => (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => setChannelFilter(ch.id)}
                    aria-pressed={channelFilter === ch.id}
                    className={cx(
                      'min-h-[44px] rounded-xl border px-3 font-body text-xs font-bold transition',
                      channelFilter === ch.id ? 'border-[#F5C044] bg-[#F5C044] text-ink' : 'border-white/10 bg-white/5 text-white/80 hover:bg-white/10',
                    )}
                  >
                    {ch.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {activeTab !== 'stock' && (
            <>
              {/* Held pre-orders have their own line below. */}
              <AllDayBar orders={[...newOrders, ...bakingOrders]} stationFilter={stationFilter} />
              <div className="flex flex-wrap items-start gap-x-3">
                <LaterOrders orders={laterOrders} now={now} renderCard={renderTicket} />
                <EarlierOrders orders={earlierOrders} actor={user?.name || 'Kitchen'} renderCard={renderTicket} />
              </div>
            </>
          )}

          {activeTab === 'stock' ? (
            /* TAB: STOCK AVAILABILITY */
            <div className="rounded-3xl border border-white/10 bg-white/5 p-4 sm:p-6 space-y-4 overflow-y-auto">
              <div className="border-b border-white/10 pb-4">
                <h2 className="display text-xl text-white">Kitchen Stock &amp; Ingredient Availability</h2>
                <p className="font-body text-xs text-white/60 mt-0.5">
                  Tap to take an item off sale or put it back. The website and every till follow straight away.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
                {products.map((product) => {
                  const isOutOfStock = isProductSoldOut(product, stockOverrides)
                  return (
                    <div
                      key={product.id}
                      className={cx(
                        'rounded-2xl border p-4 flex items-center justify-between gap-3 transition-all',
                        isOutOfStock
                          ? 'border-red-500/40 bg-red-950/20'
                          : 'border-white/10 bg-white/[0.03]'
                      )}
                    >
                      <div>
                        <p className="font-body text-xs font-bold text-white">{product.name}</p>
                        <p className="font-body text-[10px] text-white/50">{product.category} &bull; {gbp(sellPrice(product, 'store'))}</p>
                      </div>

                      <button
                        type="button"
                        onClick={() => toggleItemStock(product.id, isOutOfStock)}
                        className={cx(
                          'min-h-[44px] shrink-0 rounded-xl px-3 font-body text-[11px] font-black uppercase tracking-wider transition',
                          isOutOfStock
                            ? 'bg-red-500 text-white shadow'
                            : 'bg-emerald-500 text-slate-950'
                        )}
                      >
                        {isOutOfStock ? 'Sold Out ✕' : 'In Stock ✓'}
                      </button>
                    </div>
                  )
                })}
              </div>

              {optionGroups.map((group) => (
                <div key={group.kind}>
                  <h3 className="mb-2 font-body text-sm font-black text-[#F7CC63]">{group.label}</h3>
                  <div className="flex flex-wrap gap-2">
                    {group.options.map((o) => {
                      const key = optionStockKey(group.kind, o.id)
                      const soldOut = stockOverrides[key] === false
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() => toggleItemStock(key, soldOut)}
                          aria-pressed={soldOut}
                          className={cx(
                            'min-h-[44px] rounded-xl border px-3 font-body text-xs font-bold transition',
                            soldOut ? 'border-red-400 bg-red-500 text-white' : 'border-white/15 bg-white/5 text-white hover:bg-white/10',
                          )}
                        >
                          {o.label}: {soldOut ? 'Sold out' : 'On sale'}
                        </button>
                      )
                    })}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            /* KANBAN BOARD */
            <div className="flex-1 pb-4">
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1.2fr)_minmax(0,1.1fr)_minmax(0,0.7fr)] gap-4 items-start">
                
                {/* Column 1: NEW / PENDING */}
                <div className="min-w-0 flex flex-col gap-4 lg:border-r lg:border-white/10 lg:pr-4">
                  <div className="flex items-center justify-between sticky top-0 bg-[#081A12] py-2 z-10">
                    <h3 className="font-display text-lg font-bold text-[#F5C044] flex items-center gap-2">
                      New
                    </h3>
                    <span className="bg-[#F5C044]/20 text-[#F7CC63] rounded-full px-3 py-0.5 text-lg font-black tabular-nums">
                      {newOrders.length}
                    </span>
                  </div>
                  <div className="flex flex-col gap-4 pb-8 flex-1">
                    {newOrders.map(renderTicket)}
                    {newOrders.length === 0 && <div className="text-center text-white/60 text-sm py-8 font-body border border-dashed border-white/10 rounded-xl">No new orders</div>}
                  </div>
                </div>

                {/* Column 2: IN PREP / OVEN */}
                <div className="min-w-0 flex flex-col gap-4 lg:border-r lg:border-white/10 lg:pr-4">
                  <div className="flex items-center justify-between sticky top-0 bg-[#081A12] py-2 z-10">
                    <h3 className="font-display text-lg font-bold text-orange-400 flex items-center gap-2">
                      Cooking
                    </h3>
                    <span className="bg-orange-400/20 text-orange-300 rounded-full px-3 py-0.5 text-lg font-black tabular-nums">
                      {bakingOrders.length}
                    </span>
                  </div>
                  <div className="flex flex-col gap-4 pb-8 flex-1">
                    {bakingOrders.map(renderTicket)}
                    {bakingOrders.length === 0 && <div className="text-center text-white/60 text-sm py-8 font-body border border-dashed border-white/10 rounded-xl">Nothing cooking</div>}
                  </div>
                </div>

                {/* Column 3: READY / DISPATCH */}
                <div className="min-w-0 flex flex-col gap-4 lg:border-r lg:border-white/10 lg:pr-4">
                  <div className="flex items-center justify-between sticky top-0 bg-[#081A12] py-2 z-10">
                    <h3 className="font-display text-lg font-bold text-emerald-400 flex items-center gap-2">
                      Ready
                    </h3>
                    <span className="bg-emerald-400/20 text-emerald-300 rounded-full px-3 py-0.5 text-lg font-black tabular-nums">
                      {dispatchedOrders.length}
                    </span>
                  </div>
                  <div className="flex flex-col gap-4 pb-8 flex-1">
                    {dispatchedOrders.map(renderTicket)}
                    {dispatchedOrders.length === 0 && <div className="text-center text-white/60 text-sm py-8 font-body border border-dashed border-white/10 rounded-xl">Nothing waiting</div>}
                  </div>
                </div>

                {/* Column 4: COMPLETED */}
                <div className="min-w-0 flex flex-col gap-4">
                  <div className="flex items-center justify-between sticky top-0 bg-[#081A12] py-2 z-10">
                    <h3 className="font-display text-lg font-bold text-slate-400 flex items-center gap-2">
                      {isSearching ? 'Done' : 'Done today'}
                    </h3>
                    <span className="bg-white/10 text-white/60 rounded-full px-3 py-0.5 text-lg font-black tabular-nums">
                      {completedOrders.length}
                    </span>
                  </div>
                  <div className="flex flex-col gap-4 pb-8 flex-1">
                    <CompletedOrders orders={completedOrders.slice(0, 15)} renderCard={renderTicket} />
                    {completedOrders.length === 0 && <div className="text-center text-white/60 text-sm py-8 font-body border border-dashed border-white/10 rounded-xl">None yet</div>}
                  </div>
                </div>

              </div>
            </div>
          )}
        </div>
      {/* INCOMING ONLINE ORDER ALARM — hidden while a decision modal is up, the alarm itself keeps ringing */}
      {alerts.length > 0 && !rejectingOrder && !printingOrder && !fixingOrder && !isSoundSettingsOpen && (
        <NewOrderAlertModal
          alerts={alerts}
          orders={orders}
          soundState={soundState}
          // The till already printed the ticket when the order arrived.
          printByDefault={tillSettings.autoPrintOnline && !kitchenDevice}
          onAccept={handleAcceptAlert}
          onDecline={handleOpenRejectModal}
          onSilence={handleSilenceAlert}
          onOpenSoundSettings={() => setIsSoundSettingsOpen(true)}
        />
      )}

      {isSoundSettingsOpen && (
        <AlertSoundSettingsModal onClose={() => setIsSoundSettingsOpen(false)} actor={user?.name || 'Kitchen'} />
      )}

      {/* THERMAL POS RECEIPT PREVIEW / PRINT MODAL */}
      {printingOrder && (
        <ThermalReceipt order={printingOrder} onClose={() => setPrintingOrder(null)} isModal={true} kind="kitchen" staff />
      )}

      {/* DECLINE MODAL: unpaid or already refunded orders only */}
      {rejectingOrder && (
        <div className="fixed inset-0 z-50 flex items-center [align-items:safe_center] justify-center overflow-y-auto p-4 bg-black/80 backdrop-blur-md animate-fade-in">
          <div className="w-full max-w-lg rounded-3xl border border-red-500/50 bg-gradient-to-b from-[#0E291E] via-[#0E291E] to-[#081A12] p-6 sm:p-8 shadow-2xl text-slate-100 space-y-6">
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-3">
                <span className="grid h-12 w-12 place-items-center rounded-2xl bg-red-500/20 border border-red-500/40 text-2xl text-red-400 shadow-glow">
                  ❌
                </span>
                <div>
                  <h2 className="display text-xl text-white font-bold">
                    Reject Order #{rejectingOrder.shortId}
                  </h2>
                  <p className="font-body text-xs text-white/60">
                    {rejectingOrder.customer.name} &bull; Total: <strong className="text-[#F5C044]">{gbp(rejectingOrder.payment.total)}</strong>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setRejectingOrder(null)}
                className="rounded-full bg-white/10 p-2 text-xs text-white/70 hover:bg-white/20 hover:text-white"
              >
                ✕
              </button>
            </div>

            {/* Cancellation Notice Banner */}
            <div className="rounded-2xl border border-[#D9A430]/40 bg-[#0A1F17]/30 p-3.5 flex items-center gap-3 text-xs text-[#EFE0B0]">
              <span className="text-2xl">ℹ️</span>
              <div>
                <p className="font-bold text-[#F7CC63]">
                  {rejectingOrder.payment.status === 'refunded' ? 'Already refunded' : 'Nothing was paid'}
                </p>
                <p className="text-[11px] text-white/70 mt-0.5">
                  No money to give back. The customer sees the note below on their order page.
                </p>
              </div>
            </div>

            {/* Rejection Reason Selector */}
            <div>
              <label className="block font-body text-xs font-bold uppercase tracking-wider text-[#F7CC63] mb-2">
                1. Select Reason for Rejection:
              </label>
              <div className="space-y-2">
                {REJECTION_REASON_PRESETS.map((preset) => {
                  const isSelected = rejectionPresetId === preset.id
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => handleSelectRejectionPreset(preset.id)}
                      className={cx(
                        'w-full flex items-center justify-between rounded-xl border p-3 text-left font-body text-xs transition',
                        isSelected
                          ? 'border-red-400 bg-red-500/20 text-white font-bold shadow'
                          : 'border-white/10 bg-white/5 text-white/70 hover:border-white/20 hover:bg-white/10 hover:text-white'
                      )}
                    >
                      <span>{preset.label}</span>
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Custom / Live Explanation */}
            <div>
              <label className="block font-body text-xs font-bold uppercase tracking-wider text-[#F7CC63] mb-1.5">
                2. Customer Notification Note:
              </label>
              <textarea
                value={customRejectionText}
                onChange={(e) => setCustomRejectionText(e.target.value)}
                rows={3}
                required
                className="w-full rounded-2xl border border-white/20 bg-white/10 p-3 font-body text-xs text-white placeholder:text-white/40 focus:border-red-400 focus:outline-none"
                placeholder="Type explanation displayed to customer on their live order screen..."
              />
            </div>

            {rejectionError && (
              <p role="alert" className="rounded-xl border border-red-400 bg-red-950/60 p-3 font-body text-sm font-bold text-red-100">
                {rejectionError}
              </p>
            )}

            {/* Modal Actions */}
            <div className="flex items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => setRejectingOrder(null)}
                className="flex-1 rounded-full border border-white/20 bg-white/5 py-3 font-body text-xs font-bold text-white hover:bg-white/10"
              >
                Keep Order
              </button>
              <button
                type="button"
                onClick={handleConfirmRejection}
                className="flex-1 rounded-full bg-red-500 py-3 font-body text-xs font-black uppercase tracking-wider text-white shadow-glow hover:bg-red-400 transition"
              >
                Reject &amp; Decline Order
              </button>
            </div>
          </div>
        </div>
      )}

      {/* STAFF PAUSE ORDER MODAL */}
      {isPauseModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center [align-items:safe_center] justify-center overflow-y-auto p-4 bg-black/80 backdrop-blur-md animate-fade-in">
          <div className="w-full max-w-lg rounded-3xl border border-rose-500/40 bg-gradient-to-b from-[#0E291E] to-[#081A12] p-6 sm:p-8 shadow-2xl text-slate-100 space-y-6">
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-3">
                <span className="grid h-12 w-12 place-items-center rounded-2xl bg-rose-500/20 border border-rose-500/40 text-2xl text-rose-400">
                  ⏸️
                </span>
                <div>
                  <h2 className="display text-xl text-white font-bold">Pause Online Orders</h2>
                  <p className="font-body text-xs text-white/60">
                    Hold incoming customer orders and show a clear live notice.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsPauseModalOpen(false)}
                className="rounded-full bg-white/10 p-2 text-xs text-white/70 hover:bg-white/20 hover:text-white"
              >
                ✕
              </button>
            </div>

            {/* Reason Presets */}
            <div>
              <label className="block font-body text-xs font-bold uppercase tracking-wider text-[#F7CC63] mb-2">
                1. Select Reason for Pause:
              </label>
              <div className="grid gap-2">
                {PAUSE_REASON_PRESETS.map((preset) => {
                  const isSelected = selectedReasonCode === preset.code
                  return (
                    <button
                      key={preset.code}
                      type="button"
                      onClick={() => handleReasonCodeChange(preset.code)}
                      className={cx(
                        'flex items-center justify-between rounded-xl border p-3 text-left font-body text-xs transition',
                        isSelected
                          ? 'border-rose-400 bg-rose-500/20 text-white font-bold shadow'
                          : 'border-white/10 bg-white/5 text-white/70 hover:border-white/20 hover:bg-white/10 hover:text-white'
                      )}
                    >
                      <span>{preset.label}</span>
                      <span className="text-[10px] text-white/50">{preset.suggestedMinutes} mins default</span>
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Custom / Live Notice Message */}
            <div>
              <label className="block font-body text-xs font-bold uppercase tracking-wider text-[#F7CC63] mb-1.5">
                2. Live Message Shown to Customers:
              </label>
              <textarea
                value={customReasonText}
                onChange={(e) => setCustomReasonText(e.target.value)}
                rows={3}
                className="w-full rounded-2xl border border-white/20 bg-white/10 p-3 font-body text-xs text-white placeholder:text-white/40 focus:border-rose-400 focus:outline-none"
                placeholder="Explain why orders are paused so customers know when to return..."
              />
            </div>

            {/* Duration Selector */}
            <div>
              <label className="block font-body text-xs font-bold uppercase tracking-wider text-[#F7CC63] mb-2">
                3. Pause Duration:
              </label>
              <div className="grid grid-cols-5 gap-1.5">
                {[
                  { label: '15m', mins: 15 },
                  { label: '20m', mins: 20 },
                  { label: '30m', mins: 30 },
                  { label: '45m', mins: 45 },
                  { label: 'Manual', mins: 0 },
                ].map((dur) => (
                  <button
                    key={dur.label}
                    type="button"
                    onClick={() => setSelectedDurationMins(dur.mins)}
                    className={cx(
                      'rounded-xl border py-2.5 text-center font-body text-xs font-bold transition',
                      selectedDurationMins === dur.mins
                        ? 'border-rose-400 bg-rose-500 text-white shadow'
                        : 'border-white/10 bg-white/5 text-white/70 hover:bg-white/10'
                    )}
                  >
                    {dur.label}
                  </button>
                ))}
              </div>
              <p className="mt-2 font-body text-[11px] text-white/50">
                {selectedDurationMins > 0
                  ? `Will automatically resume at ~${new Date(Date.now() + selectedDurationMins * 60 * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                  : 'Orders will remain paused until staff manually clicks Resume.'}
              </p>
            </div>

            {/* Modal Actions */}
            <div className="flex items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => setIsPauseModalOpen(false)}
                className="flex-1 rounded-full border border-white/20 bg-white/5 py-3 font-body text-xs font-bold text-white hover:bg-white/10"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmPause}
                className="flex-1 rounded-full bg-rose-500 py-3 font-body text-xs font-black uppercase tracking-wider text-white shadow-glow hover:bg-rose-400 transition"
              >
                Confirm &amp; Pause Orders
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MANUAL ORDER PROBLEM FIXER MODAL */}
      {fixingOrder && (
        <ManualOrderFixModal
          order={fixingOrder}
          isOpen={true}
          onClose={() => setFixingOrder(null)}
          currentActorName={user?.name || 'Kitchen'}
          onOrderUpdated={(updated) => {
            setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)))
          }}
        />
      )}

      {/* CREATE MANUAL PHONE / COUNTER ORDER MODAL. The new ticket arrives through subscribeOrders. */}
      <CreateManualOrderModal
        isOpen={isCreateManualOrderOpen}
        onClose={() => setIsCreateManualOrderOpen(false)}
        currentActorName={user?.name || 'Kitchen'}
      />

      {/* Above the alarm pop-up (z-70), which can be what the message is about. */}
      {notice && (
        <div role="status" className="fixed inset-x-3 bottom-4 z-[80] mx-auto flex max-w-xl items-center gap-3 rounded-2xl border border-[#F5C044] bg-[#163829] p-4 font-body text-sm font-bold text-white shadow-2xl">
          <span className="min-w-0 flex-1">{notice.text}</span>
          {notice.undoId && (
            <button type="button" onClick={() => handleUndoDone(notice.undoId!)} className="min-h-[44px] shrink-0 rounded-xl bg-[#F5C044] px-4 font-black text-ink hover:bg-[#F7CC63]">
              Undo
            </button>
          )}
          <button type="button" onClick={() => setNotice(null)} className="min-h-[44px] shrink-0 rounded-xl border border-white/20 px-3 text-white/80 hover:bg-white/10" aria-label="Close message">
            ✕
          </button>
        </div>
      )}
    </div>
    </div>
  )
}
