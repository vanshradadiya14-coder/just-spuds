import { useScreenAwake } from '../hooks/useScreenAwake'
import PinInput from '../components/PinInput'
import { useState, useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import {
  subscribeOrders,
  updateOrderStatus,
  sendOrderToDrivers,
  cancelOrder,
  subscribeStock,
  toggleItemStock,
  getKitchenPauseState,
  setKitchenPause,
  resumeKitchenOrders,
  subscribeKitchenPause,
  getKDSColumnBucket,
  PAUSE_REASON_PRESETS,
  type Order,
  type OrderStatus,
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
import { getProducts, subscribeMenu } from '../services/menuStore'
import {
  dismissOrderAlert,
  subscribeAlertSoundState,
  subscribeOrderAlerts,
  type AlertSoundState,
  type OnlineOrderAlert,
} from '../services/alertSoundBus'
import { startOnlineOrderAlertWatcher } from '../services/orderAlerts'
import { getTillSettings, subscribeTillSettings, updateTillSettings, type TillSettings } from '../services/tillStore'
import { sellPrice, type Product } from '../data/menu'
import TicketCard from './staff/TicketCard'
import AllDayBar from './staff/AllDayBar'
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
type StaffTab = 'active' | 'new' | 'baking' | 'dispatched' | 'completed' | 'stock'

const REJECTION_REASON_PRESETS = [
  { id: 'out_of_stock', label: '🥔 Out of fresh King Edward potato stock', defaultText: 'We have temporarily run out of fresh jacket potato stock for this batch.' },
  { id: 'topping_unavailable', label: '🧀 Ingredient unavailable (custom topping sold out)', defaultText: 'One or more of your chosen toppings/fillings is currently sold out in kitchen.' },
  { id: 'rush_overload', label: '⏰ Kitchen at peak capacity (cannot fulfill in time)', defaultText: 'Kitchen is currently experiencing an extreme rush and cannot prepare your order to quality standard.' },
  { id: 'outside_radius', label: '🏠 Delivery address outside delivery radius', defaultText: 'Delivery address is outside our safe hot delivery perimeter in Aylesbury.' },
  { id: 'closing_early', label: '🚫 Store closing early for maintenance', defaultText: 'Kitchen is closing early for scheduled oven cleaning and maintenance.' },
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
  const [currentTime, setCurrentTime] = useState(new Date())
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
    const timer = setInterval(() => setCurrentTime(new Date()), 1000)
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

  const handleAcceptAlert = (order: Order, print: boolean) => {
    const accepted = updateOrderStatus(order.id, 'accepted')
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

  const handleStatusChange = (orderId: string, nextStatus: OrderStatus) => {
    updateOrderStatus(orderId, nextStatus)
  }

  const handleStockToggle = (productId: string, current: boolean) => {
    toggleItemStock(productId, !current)
    setStockOverrides((prev) => ({ ...prev, [productId]: !current }))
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

  const handleOpenRejectModal = (order: Order) => {
    setRejectingOrder(order)
    setRejectionPresetId(REJECTION_REASON_PRESETS[0].id)
    setCustomRejectionText(REJECTION_REASON_PRESETS[0].defaultText)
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
    cancelOrder(rejectingOrder.id, reasonFinal)
    setRejectingOrder(null)
  }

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

  // Filtered & station-routed orders
  const filteredOrders = orders.filter((o) => {
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase()
      const matchesOrder =
        o.shortId.toLowerCase().includes(q) ||
        o.customer.name.toLowerCase().includes(q) ||
        o.customer.phone.toLowerCase().includes(q) ||
        (o.customer.postcode || '').toLowerCase().includes(q) ||
        o.lines.some((l) => l.name.toLowerCase().includes(q))
      if (!matchesOrder) return false
    }
    if (stationFilter !== 'all') {
      const hasStationItem = o.lines.some((l) => stationForLine(l) === stationFilter)
      if (!hasStationItem) return false
    }
    if (channelFilter === 'delivery' && o.fulfilment !== 'delivery') return false
    if (channelFilter === 'pickup' && o.fulfilment !== 'pickup') return false
    if (channelFilter === 'scheduled' && !o.isScheduled) return false
    return true
  })

  // Active counts using canonical KDS column buckets
  const newOrders = filteredOrders.filter((o) => getKDSColumnBucket(o.status) === 'new')
  const bakingOrders = filteredOrders.filter((o) => getKDSColumnBucket(o.status) === 'cooking')
  const dispatchedOrders = filteredOrders.filter((o) => getKDSColumnBucket(o.status) === 'dispatch')
  const completedOrders = filteredOrders.filter((o) => getKDSColumnBucket(o.status) === 'completed')

  // Filter list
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
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <h1 className="display text-lg sm:text-2xl text-white font-bold tracking-wide">
                  <span className="hidden 2xl:inline">JUST SPUDS &bull; </span>KITCHEN DISPLAY
                </h1>
                {hasRole(user, MANAGEMENT_ROLES) ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#D9A430]/20 border border-[#D9A430]/40 px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider text-[#F7CC63]">
                    👑 Store Manager
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 border border-emerald-500/40 px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider text-emerald-400">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                    👨‍🍳 {!user ? 'Kitchen screen' : user.role === 'KITCHEN_STAFF' ? 'Kitchen' : user.role === 'CASHIER' ? 'Cashier' : 'Staff'}
                  </span>
                )}
              </div>
              <p className="font-body text-xs text-white/60">
                {user ? <>Signed in: <strong>{user.name}</strong></> : <>Kitchen screen &bull; {getLocalDeviceName()}</>}
              </p>
            </div>
          </div>

          {/* Header Action Tools — the everyday ones; the rest sit under "More". */}
          <div className="flex flex-wrap items-center gap-2 lg:justify-end [&>*]:shrink-0">
            {/* Live Clock */}
            <div className="hidden sm:block rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 font-mono text-xs font-bold text-[#F7CC63]">
              🕒 {currentTime.toLocaleTimeString()}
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
          {/* Top Control Bar */}
          <div className="flex flex-col gap-3 border-b border-white/10 pb-4 mb-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <h2 className="text-xl font-display font-bold text-white whitespace-nowrap">Live Kitchen Flow</h2>
                <div className="flex items-center gap-2 whitespace-nowrap">
                  <span className="h-3 w-3 rounded-full bg-emerald-500 animate-pulse"></span>
                  <span className="text-xs text-white/60 font-body uppercase tracking-wider font-bold">Live Sync</span>
                </div>
              </div>

              <div className="flex w-full min-w-0 items-center gap-3 sm:w-auto sm:flex-1 sm:justify-end">
                <div className="relative flex-1 sm:flex-none sm:w-64 min-w-0">
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search order #, customer, item..."
                    className="w-full rounded-xl border border-white/20 bg-white/10 px-4 py-2 font-body text-xs text-white placeholder:text-white/40 focus:border-[#F5C044] focus:outline-none"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="absolute right-3 top-2 text-white/50 hover:text-white text-xs"
                    >
                      ✕
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab(activeTab === 'stock' ? 'active' : 'stock')}
                  className={cx(
                    'shrink-0 whitespace-nowrap rounded-xl px-4 py-2 font-body text-xs font-black uppercase tracking-wider transition shadow-glow',
                    activeTab === 'stock' ? 'bg-[#F5C044] text-ink' : 'bg-white/10 text-white hover:bg-white/20'
                  )}
                >
                  📦 86 Items / Stock
                </button>
              </div>
            </div>

            {/* Station Routing & Channel Filters */}
            {activeTab !== 'stock' && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Kitchen station filter">
                  {KITCHEN_STATIONS.map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => setStationFilter(st.id)}
                      className={cx(
                        'rounded-xl border px-3 py-1.5 font-body text-xs font-bold transition flex items-center gap-1.5',
                        stationFilter === st.id
                          ? 'border-[#F5C044] bg-[#F5C044] text-ink font-black shadow'
                          : 'border-white/10 bg-white/5 text-white/75 hover:bg-white/10 hover:text-white'
                      )}
                    >
                      <span>{st.icon}</span>
                      <span>{st.label}</span>
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Fulfilment channel filter">
                  {(
                    [
                      { id: 'all', label: 'All Channels' },
                      { id: 'delivery', label: '🛵 Delivery' },
                      { id: 'pickup', label: '🛍️ Pick Up' },
                      { id: 'scheduled', label: '📅 Pre-Orders' },
                    ] as const
                  ).map((ch) => (
                    <button
                      key={ch.id}
                      type="button"
                      onClick={() => setChannelFilter(ch.id)}
                      className={cx(
                        'rounded-xl border px-3 py-1.5 font-body text-[11px] font-bold transition',
                        channelFilter === ch.id
                          ? 'border-emerald-400 bg-emerald-400/20 text-emerald-200 font-black'
                          : 'border-white/10 bg-white/5 text-white/60 hover:bg-white/10 hover:text-white'
                      )}
                    >
                      {ch.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {activeTab !== 'stock' && <AllDayBar orders={filteredOrders} stationFilter={stationFilter} />}

          {activeTab === 'stock' ? (
            /* TAB: STOCK AVAILABILITY */
            <div className="rounded-3xl border border-white/10 bg-white/5 p-4 sm:p-6 space-y-4 overflow-y-auto">
              <div className="border-b border-white/10 pb-4">
                <h2 className="display text-xl text-white">Kitchen Stock &amp; Ingredient Availability</h2>
                <p className="font-body text-xs text-white/60 mt-0.5">
                  Toggle items on/off. Sold out items instantly update across customer apps in real-time.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
                {products.map((product) => {
                  const isOutOfStock = stockOverrides[product.id] === false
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
                        onClick={() => handleStockToggle(product.id, !isOutOfStock)}
                        className={cx(
                          'rounded-xl px-3 py-1.5 font-body text-[10px] font-black uppercase tracking-wider transition',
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
            </div>
          ) : (
            /* KANBAN BOARD */
            <div className="flex-1 pb-4">
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 xl:gap-5 items-start">
                
                {/* Column 1: NEW / PENDING */}
                <div className="min-w-0 flex flex-col gap-4 lg:border-r lg:border-white/10 lg:pr-4 xl:pr-5">
                  <div className="flex items-center justify-between sticky top-0 bg-[#081A12] py-2 z-10">
                    <h3 className="font-display text-lg font-bold text-[#F5C044] flex items-center gap-2">
                      📝 New &amp; Pending
                    </h3>
                    <span className="bg-[#F5C044]/20 text-[#F7CC63] rounded-full px-2.5 py-0.5 text-xs font-black">
                      {newOrders.length}
                    </span>
                  </div>
                  <div className="flex flex-col gap-4 overflow-y-auto pb-8 custom-scrollbar pr-2 flex-1">
                    {newOrders.map(ord => (
                      <TicketCard 
                        key={ord.id} 
                        ord={ord} 
                        handleStatusChange={handleStatusChange} 
                        handleOpenRejectModal={handleOpenRejectModal} 
                        setPrintingOrder={setPrintingOrder} 
                        sendOrderToDrivers={sendOrderToDrivers} 
                        setFixingOrder={canManualFix ? setFixingOrder : undefined}
                        stationFilter={stationFilter}
                      />
                    ))}
                    {newOrders.length === 0 && <div className="text-center text-white/30 text-xs py-8 font-body italic border border-dashed border-white/10 rounded-xl">No new tickets</div>}
                  </div>
                </div>

                {/* Column 2: IN PREP / OVEN */}
                <div className="min-w-0 flex flex-col gap-4 lg:border-r lg:border-white/10 lg:pr-4 xl:pr-5">
                  <div className="flex items-center justify-between sticky top-0 bg-[#081A12] py-2 z-10">
                    <h3 className="font-display text-lg font-bold text-orange-400 flex items-center gap-2">
                      🍳 In Oven (Baking)
                    </h3>
                    <span className="bg-orange-400/20 text-orange-300 rounded-full px-2.5 py-0.5 text-xs font-black">
                      {bakingOrders.length}
                    </span>
                  </div>
                  <div className="flex flex-col gap-4 overflow-y-auto pb-8 custom-scrollbar pr-2 flex-1">
                    {bakingOrders.map(ord => (
                      <TicketCard 
                        key={ord.id} 
                        ord={ord} 
                        handleStatusChange={handleStatusChange} 
                        handleOpenRejectModal={handleOpenRejectModal} 
                        setPrintingOrder={setPrintingOrder} 
                        sendOrderToDrivers={sendOrderToDrivers} 
                        setFixingOrder={canManualFix ? setFixingOrder : undefined}
                        stationFilter={stationFilter}
                      />
                    ))}
                    {bakingOrders.length === 0 && <div className="text-center text-white/30 text-xs py-8 font-body italic border border-dashed border-white/10 rounded-xl">Oven is empty</div>}
                  </div>
                </div>

                {/* Column 3: READY / DISPATCH */}
                <div className="min-w-0 flex flex-col gap-4 lg:border-r lg:border-white/10 lg:pr-4 xl:pr-5">
                  <div className="flex items-center justify-between sticky top-0 bg-[#081A12] py-2 z-10">
                    <h3 className="font-display text-lg font-bold text-emerald-400 flex items-center gap-2">
                      🛵 Ready for Dispatch
                    </h3>
                    <span className="bg-emerald-400/20 text-emerald-300 rounded-full px-2.5 py-0.5 text-xs font-black">
                      {dispatchedOrders.length}
                    </span>
                  </div>
                  <div className="flex flex-col gap-4 overflow-y-auto pb-8 custom-scrollbar pr-2 flex-1">
                    {dispatchedOrders.map(ord => (
                      <TicketCard 
                        key={ord.id} 
                        ord={ord} 
                        handleStatusChange={handleStatusChange} 
                        handleOpenRejectModal={handleOpenRejectModal} 
                        setPrintingOrder={setPrintingOrder} 
                        sendOrderToDrivers={sendOrderToDrivers} 
                        setFixingOrder={canManualFix ? setFixingOrder : undefined}
                        stationFilter={stationFilter}
                      />
                    ))}
                    {dispatchedOrders.length === 0 && <div className="text-center text-white/30 text-xs py-8 font-body italic border border-dashed border-white/10 rounded-xl">No waiting dispatches</div>}
                  </div>
                </div>

                {/* Column 4: COMPLETED */}
                <div className="min-w-0 flex flex-col gap-4">
                  <div className="flex items-center justify-between sticky top-0 bg-[#081A12] py-2 z-10">
                    <h3 className="font-display text-lg font-bold text-slate-400 flex items-center gap-2">
                      ✓ Completed (Recent)
                    </h3>
                    <span className="bg-white/10 text-white/60 rounded-full px-2.5 py-0.5 text-xs font-black">
                      {completedOrders.length}
                    </span>
                  </div>
                  <div className="flex flex-col gap-4 overflow-y-auto pb-8 custom-scrollbar pr-2 flex-1">
                    {completedOrders.slice(0, 15).map(ord => (
                      <TicketCard 
                        key={ord.id} 
                        ord={ord} 
                        handleStatusChange={handleStatusChange} 
                        handleOpenRejectModal={handleOpenRejectModal} 
                        setPrintingOrder={setPrintingOrder} 
                        sendOrderToDrivers={sendOrderToDrivers} 
                        setFixingOrder={canManualFix ? setFixingOrder : undefined}
                        stationFilter={stationFilter}
                      />
                    ))}
                    {completedOrders.length === 0 && <div className="text-center text-white/30 text-xs py-8 font-body italic border border-dashed border-white/10 rounded-xl">No recent completions</div>}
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
          printByDefault={tillSettings.autoPrintOnline}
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

      {/* REJECT & AUTOMATIC REFUND MODAL */}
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
                  {rejectingOrder.payment.status === 'paid' ? '100% Customer Refund' : 'No Online Payment Collected'}
                </p>
                <p className="text-[11px] text-white/70 mt-0.5">
                  {rejectingOrder.payment.status === 'paid'
                    ? `Confirming rejection will return ${gbp(rejectingOrder.payment.total)} to customer.`
                    : `No online charge was made. Customer will be notified that order #${rejectingOrder.shortId} was declined.`}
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

      {/* CREATE MANUAL PHONE / COUNTER ORDER MODAL */}
      <CreateManualOrderModal
        isOpen={isCreateManualOrderOpen}
        onClose={() => setIsCreateManualOrderOpen(false)}
        currentActorName={user?.name || 'Kitchen'}
        onOrderCreated={(newOrder) => {
          setOrders((prev) => [newOrder, ...prev])
        }}
      />
    </div>
    </div>
  )
}
