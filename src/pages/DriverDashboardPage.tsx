import PinInput from '../components/PinInput'
import { useState, useEffect, useMemo, useRef } from 'react'
import { getBusinessDetails } from '../services/menuStore'
import {
  subscribeOrders,
  claimDeliveryOrder,
  driverArrivedAtStore,
  driverCollectedOrder,
  completeDriverDeliveryWithPin,
  bypassDeliveryPin,
  cancelDriverDelivery,
  failDriverDelivery,
  driverPayFor,
  type Order,
} from '../services/orderStore'
import {
  setDriverOnlineStatus,
  subscribeDrivers,
  getDriverTodayEarnings,
  type DriverProfile,
} from '../services/driverStore'
import { getCurrentUser, signInWithPin, logout, hasRole, verifyManagerPinAsync, type AuthUser } from '../services/authStore'
import {
  registerServiceWorker,
  getNotificationPermission,
  requestNotificationPermission,
  triggerDeliverySystemAlert,
  requestScreenWakeLock,
  releaseScreenWakeLock,
} from '../services/notificationService'
import { SITE } from '../data/site'
import { cx, gbp } from '../utils/format'
import { useDocumentMeta } from '../hooks/useDocumentMeta'
import FixedAmbientBackdrop from '../components/FixedAmbientBackdrop'

/** Nothing left to collect at the door. */
const isSettled = (o: Order) => !o.payment.status.startsWith('pending') || o.payment.total === 0

const addressOf = (o: Order) => (o.customer.streetAddress ? [o.customer.streetAddress, o.customer.postcode].filter(Boolean).join(', ') : '')

const deliveredOn = (o: Order) => new Date(o.deliveryDetails?.deliveredAt || o.createdAt)

/** How long a new driver's profile may take to arrive before the page says there is none. */
const PROFILE_WAIT_MS = 20_000

export default function DriverDashboardPage() {
  useDocumentMeta({
    title: 'Courier Hub | Just Spuds Aylesbury',
    description: 'Dedicated mobile delivery terminal for Just Spuds couriers',
  })

  const [currentUser, setCurrentUser] = useState<AuthUser | null>(getCurrentUser())
  const [pinInput, setPinInput] = useState('')
  const [pinError, setPinError] = useState('')
  const [orders, setOrders] = useState<Order[]>([])
  const [drivers, setDrivers] = useState<DriverProfile[]>([])
  const [activeTab, setActiveTab] = useState<'live' | 'history' | 'profile'>('live')
  const [historyFilter, setHistoryFilter] = useState<'today' | 'week' | 'month'>('today')
  const [notifPermission, setNotifPermission] = useState<NotificationPermission>(() => getNotificationPermission())

  // Modals
  const [showCancelModal, setShowCancelModal] = useState(false)
  const [cancelReason, setCancelReason] = useState('')
  const [cancelNote, setCancelNote] = useState('')
  const [showFailModal, setShowFailModal] = useState(false)
  const [failReason, setFailReason] = useState('')
  const [failNote, setFailNote] = useState('')
  const [pinModalOpen, setPinModalOpen] = useState(false)
  const [enteredPin, setEnteredPin] = useState('')
  const [paidBy, setPaidBy] = useState<'cash' | 'driver_device'>('driver_device')
  const [askManager, setAskManager] = useState(false)
  const [managerPin, setManagerPin] = useState('')
  const [checkingManager, setCheckingManager] = useState(false)
  const [pinVerifyError, setPinVerifyError] = useState('')
  const [claimToast, setClaimToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null)

  const prevRequestsCountRef = useRef(0)

  // Subscriptions and Service Worker Registration
  useEffect(() => {
    registerServiceWorker()
    const unsubOrders = subscribeOrders((all) => setOrders(all))
    const unsubDrivers = subscribeDrivers((all) => setDrivers(all))
    return () => {
      unsubOrders()
      unsubDrivers()
      releaseScreenWakeLock()
    }
  }, [])

  // Auto-dismiss claim toast
  useEffect(() => {
    if (!claimToast) return
    const timer = setTimeout(() => setClaimToast(null), claimToast.type === 'error' ? 8000 : 4000)
    return () => clearTimeout(timer)
  }, [claimToast])

  // Current Driver Profile
  const currentDriver: DriverProfile | undefined = useMemo(() => {
    if (!currentUser) return undefined
    return drivers.find((d) => d.id === currentUser.id)
  }, [currentUser, drivers])
  const profileMissing = Boolean(currentUser) && !currentDriver
  const [profileWaitOver, setProfileWaitOver] = useState(false)
  useEffect(() => {
    setProfileWaitOver(false)
    if (!profileMissing) return
    const t = setTimeout(() => setProfileWaitOver(true), PROFILE_WAIT_MS)
    return () => clearTimeout(t)
  }, [profileMissing])

  const [selectedDeliveryId, setSelectedDeliveryId] = useState<string | null>(null)
  const [showBuiltInMap, setShowBuiltInMap] = useState<boolean>(true)

  // Active deliveries assigned to this driver (Supports multi-order batching)
  const activeDeliveries: Order[] = useMemo(() => {
    if (!currentDriver) return []
    return orders.filter(
      (o) =>
        o.fulfilment === 'delivery' &&
        o.deliveryDetails?.assignedDriverId === currentDriver.id &&
        ['driver_assigned', 'driver_arrived_at_store', 'order_collected', 'out_for_delivery'].includes(o.status)
    )
  }, [orders, currentDriver])

  // Selected active delivery for detail card & navigation
  const activeDelivery: Order | undefined = useMemo(() => {
    return activeDeliveries.find((o) => o.id === selectedDeliveryId) || activeDeliveries[0]
  }, [activeDeliveries, selectedDeliveryId])
  const address = activeDelivery ? addressOf(activeDelivery) : ''

  // A pop-up belongs to one order. If the shop finishes or cancels that order
  // meanwhile, close it: what was typed must not be used for the next delivery.
  const modalOpen = pinModalOpen || showCancelModal || showFailModal
  const modalOrderGone = modalOpen && !activeDeliveries.some((o) => o.id === selectedDeliveryId)
  useEffect(() => {
    if (!modalOrderGone) return
    setPinModalOpen(false)
    setShowCancelModal(false)
    setShowFailModal(false)
    setClaimToast({ type: 'error', message: 'The shop has changed this order. It is not on your list any more.' })
  }, [modalOrderGone])

  // Available new delivery requests for online drivers (Allows couriers to batch up to 5 deliveries)
  const availableRequests: Order[] = useMemo(() => {
    if (!currentDriver || !currentDriver.isOnline) return []
    if (activeDeliveries.length >= 5) return []
    return orders.filter((o) => {
      if (o.fulfilment !== 'delivery') return false
      // Only dispatched orders are claimable.
      if (o.status !== 'ready_for_delivery') return false
      // Do not show if already assigned
      if (o.deliveryDetails?.assignedDriverId) return false
      // Do not show if this driver previously cancelled/dropped it
      if (o.deliveryDetails?.rejectedDriverIds?.includes(currentDriver.id)) return false
      return true
    })
  }, [orders, currentDriver, activeDeliveries])

  // Completed deliveries for this driver
  const completedDeliveries: Order[] = useMemo(() => {
    if (!currentDriver) return []
    return orders.filter(
      (o) =>
        o.fulfilment === 'delivery' &&
        o.deliveryDetails?.assignedDriverId === currentDriver.id &&
        o.status === 'delivered'
    )
  }, [orders, currentDriver])

  // Filtered History
  const filteredHistory = useMemo(() => {
    const now = new Date()
    return completedDeliveries.filter((o) => {
      const ordDate = deliveredOn(o)
      if (historyFilter === 'today') {
        return ordDate.toDateString() === now.toDateString()
      }
      if (historyFilter === 'week') {
        const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000)
        return ordDate >= weekAgo
      }
      return true
    })
  }, [completedDeliveries, historyFilter])

  const todayCount = completedDeliveries.filter((o) => deliveredOn(o).toDateString() === new Date().toDateString()).length

  // Handle PIN Login
  const handlePinSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setPinError('')
    const res = await signInWithPin(pinInput)
    if (res.ok && res.user) {
      if (res.user.role !== 'DRIVER' && res.user.role !== 'SUPER_ADMIN') {
        setPinError('This screen is for couriers. Ask a manager to set up your driver PIN in Admin → Drivers.')
        return
      }
      setCurrentUser(res.user)
      setPinInput('')
    } else {
      setPinError(res.message)
    }
  }

  // Trigger system notification & vibration when new deliveries land while online
  useEffect(() => {
    if (!currentDriver?.isOnline) return
    if (availableRequests.length > prevRequestsCountRef.current && availableRequests.length > 0) {
      const latest = availableRequests[0]
      triggerDeliverySystemAlert({
        shortId: latest.shortId,
        customer: { postcode: latest.customer.postcode },
        linesCount: latest.lines.length,
      })
    }
    prevRequestsCountRef.current = availableRequests.length
  }, [availableRequests, currentDriver?.isOnline])

  const handleRequestPushPermission = async () => {
    const ok = await requestNotificationPermission()
    setNotifPermission(ok ? 'granted' : 'denied')
  }

  // Handle Toggle Online / Offline
  const toggleOnline = async () => {
    if (!currentDriver) return
    const next = !currentDriver.isOnline
    setDriverOnlineStatus(currentDriver.id, next)
    if (next) {
      requestScreenWakeLock()
      if (notifPermission !== 'granted') {
        const ok = await requestNotificationPermission()
        setNotifPermission(ok ? 'granted' : 'denied')
      }
    } else {
      releaseScreenWakeLock()
    }
  }

  // Handle Claiming Delivery
  const handleClaim = (orderId: string) => {
    if (!currentDriver) return
    const res = claimDeliveryOrder(orderId, {
      id: currentDriver.id,
      name: currentDriver.name,
      phone: currentDriver.phone,
      vehicle: currentDriver.vehicleType,
      plate: currentDriver.vehicleReg,
      avatar: currentDriver.avatar,
      rating: currentDriver.rating,
      deliveriesCount: currentDriver.deliveriesCompletedCount,
    })

    if (res.ok) {
      setClaimToast({ type: 'success', message: `Delivery claimed! Navigate to Just Spuds to collect.` })
    } else {
      setClaimToast({ type: 'error', message: res.message })
    }
  }

  const showIfRefused = (res: { ok: boolean; message: string }) => {
    if (!res.ok) setClaimToast({ type: 'error', message: res.message })
    return res.ok
  }

  // Handle Status Progressions
  const handleArriveAtStore = (orderId: string) => {
    if (!currentDriver) return
    showIfRefused(driverArrivedAtStore(orderId, currentDriver.id))
  }

  const handleCollectOrder = (orderId: string) => {
    if (!currentDriver) return
    showIfRefused(driverCollectedOrder(orderId, currentDriver.id))
  }

  const handleCollectAllBatchedOrders = () => {
    if (!currentDriver || activeDeliveries.length === 0) return
    // Orders already on the way are not waiting at the shop.
    const waiting = activeDeliveries.filter((o) => o.status !== 'out_for_delivery')
    const refused = waiting
      .map((o) => {
        if (o.status === 'driver_assigned') driverArrivedAtStore(o.id, currentDriver.id)
        return driverCollectedOrder(o.id, currentDriver.id)
      })
      .filter((r) => !r.ok)
    const collected = waiting.length - refused.length
    if (refused.length > 0) {
      setClaimToast({ type: 'error', message: `${collected > 0 ? `${collected} collected. ` : ''}${refused.map((r) => r.message).join(' ')}` })
    } else {
      setClaimToast({ type: 'success', message: `${collected} order${collected === 1 ? '' : 's'} collected.` })
    }
  }

  const openPinModal = (order: Order) => {
    setSelectedDeliveryId(order.id)
    setPinVerifyError('')
    setEnteredPin('')
    setAskManager(false)
    setManagerPin('')
    setPaidBy(order.payment.method === 'cash' ? 'cash' : 'driver_device')
    setPinModalOpen(true)
  }

  const finishDelivery = (order: Order, res: { ok: boolean; message: string }) => {
    if (!res.ok) {
      setPinVerifyError(res.message)
      return
    }
    setPinModalOpen(false)
    setEnteredPin('')
    const pay = driverPayFor(order)
    setClaimToast({ type: 'success', message: `Delivery completed!${pay > 0 ? ` ${gbp(pay)} added to your earnings.` : ''}` })
  }

  const handleVerifyPinAndComplete = () => {
    if (!activeDelivery || !currentDriver) return
    setPinVerifyError('')
    finishDelivery(activeDelivery, completeDriverDeliveryWithPin(activeDelivery.id, currentDriver.id, enteredPin, false, isSettled(activeDelivery) ? undefined : paidBy))
  }

  const handleManagerBypassComplete = async () => {
    if (!activeDelivery || !currentDriver || checkingManager) return
    const order = activeDelivery
    setPinVerifyError('')
    setCheckingManager(true)
    const manager = await verifyManagerPinAsync(managerPin).catch(() => ({ ok: false, managerName: undefined, message: 'The PIN could not be checked. Ask the shop to complete this order.' }))
    setCheckingManager(false)
    setManagerPin('')
    if (!manager.ok) {
      setPinVerifyError(manager.message || 'That PIN is not a supervisor or manager PIN.')
      return
    }
    finishDelivery(
      order,
      bypassDeliveryPin(order.id, `Customer could not give the PIN to ${currentDriver.name}`, manager.managerName || 'Manager', isSettled(order) ? undefined : paidBy),
    )
  }

  const handleCancelDeliverySubmit = () => {
    if (!activeDelivery || !currentDriver || !cancelReason) return
    const res = cancelDriverDelivery(activeDelivery.id, currentDriver.id, cancelReason, cancelNote)
    setShowCancelModal(false)
    setCancelReason('')
    setCancelNote('')
    if (showIfRefused(res)) setClaimToast({ type: 'success', message: 'Delivery dropped. Other drivers can take it now.' })
  }

  const handleFailDeliverySubmit = () => {
    if (!activeDelivery || !currentDriver || !failReason) return
    const res = failDriverDelivery(activeDelivery.id, currentDriver.id, failReason, failNote)
    setShowFailModal(false)
    setFailReason('')
    setFailNote('')
    if (showIfRefused(res)) setClaimToast({ type: 'success', message: 'The shop has been told about the failed delivery.' })
  }

  const signOut = () => {
    logout()
    setCurrentUser(null)
  }

  // -------------------------------------------------------------
  // PIN LOGIN GATE IF NOT AUTHENTICATED
  // -------------------------------------------------------------
  // Use the shared hasRole gate rather than a hand-rolled role comparison. The
  // hand-rolled version skipped hasRole's `status !== 'ACTIVE'` rejection, so a
  // courier suspended by admin kept full terminal access and could still claim
  // deliveries — making the suspend button in the admin console useless.
  if (!hasRole(currentUser, ['DRIVER'])) {
    return (
      <div className="relative min-h-screen bg-portal-dark text-white flex flex-col items-center justify-center p-4 overflow-hidden">
        {/* Dynamic High-Tech Portal Ambient Engine */}
        <FixedAmbientBackdrop variant="portal" />
        <div className="pointer-events-none absolute h-[500px] w-[500px] rounded-full bg-gradient-to-tr from-[#D9A430]/20 via-emerald-500/10 to-transparent blur-[120px]" />

        <div className="relative z-10 w-full max-w-sm rounded-3xl border border-[#F5C044]/40 bg-[#0E291E]/90 p-6 sm:p-8 backdrop-blur-xl shadow-2xl space-y-6 ring-1 ring-[#F5C044]/20">
          <div className="text-center space-y-2">
            <div className="inline-flex h-16 w-16 items-center justify-center rounded-2xl bg-[#D9A430]/20 text-3xl text-[#F5C044] border border-[#D9A430]/30">
              🛵
            </div>
            <h1 className="display text-2xl text-white font-bold">Just Spuds Courier Hub</h1>
            <p className="font-body text-xs text-slate-400">
              Enter your Driver PIN to access the dispatch terminal
            </p>
          </div>

          <form onSubmit={handlePinSubmit} className="space-y-4">
            <div>
              <label className="block font-body text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2">
                Driver PIN
              </label>
              <PinInput
                inputMode="numeric"
                maxLength={8}
                autoFocus
                placeholder="• • • •"
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value)}
                className="w-full rounded-2xl border border-[#1D4433] bg-[#163829]/80 px-4 py-3.5 text-center text-2xl font-mono tracking-widest text-[#F5C044] placeholder:text-slate-600 focus:border-[#F5C044] focus:outline-none focus:ring-4 focus:ring-[#F5C044]/20"
              />
            </div>

            {pinError && (
              <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-400 text-center font-body">
                {pinError}
              </div>
            )}

            <button
              type="submit"
              className="w-full rounded-2xl bg-[#D9A430] py-3.5 font-body text-sm font-bold text-slate-950 uppercase tracking-wider hover:bg-[#F5C044] transition shadow-lg active:scale-95"
            >
              Sign In as Courier &rarr;
            </button>
          </form>
        </div>
      </div>
    )
  }

  // Never show another driver's jobs and earnings instead.
  if (!currentDriver) {
    return (
      <div className="relative min-h-screen bg-portal-dark text-white flex flex-col items-center justify-center p-4">
        <div className="w-full max-w-sm rounded-3xl border border-[#F5C044]/40 bg-[#0E291E] p-6 text-center font-body space-y-4" role="status">
          <h1 className="text-xl font-black">{profileWaitOver ? 'No driver profile for this login' : 'Waiting for your driver profile'}</h1>
          <p className="text-sm text-slate-300">
            {profileWaitOver
              ? `${currentUser?.name || 'This login'} is not in the driver list. Ask a manager to add you under Drivers in the back office.`
              : 'This can take a few seconds the first time.'}
          </p>
          <button type="button" onClick={signOut} className="w-full min-h-[48px] rounded-2xl bg-[#F5C044] text-sm font-black text-slate-950 hover:bg-[#F7CC63]">
            Sign out
          </button>
        </div>
      </div>
    )
  }

  // -------------------------------------------------------------
  // MAIN MOBILE-FIRST DRIVER DASHBOARD
  // -------------------------------------------------------------
  return (
    <div className="relative min-h-screen bg-portal-dark text-slate-100 flex flex-col max-w-lg mx-auto pb-20 border-x border-[#163829] shadow-2xl overflow-hidden">
      {/* Dynamic Courier Ambient Engine */}
      <FixedAmbientBackdrop variant="portal" />
      {/* TOAST ALERT */}
      {claimToast && (
        <div
          className={cx(
            'fixed top-4 left-1/2 -translate-x-1/2 z-50 rounded-2xl px-5 py-3 text-xs font-bold shadow-2xl border backdrop-blur-md flex items-center gap-2 max-w-sm animate-bounce',
            claimToast.type === 'success'
              ? 'bg-emerald-950/90 border-emerald-500 text-emerald-200'
              : 'bg-red-950/90 border-red-500 text-red-200'
          )}
        >
          <span>{claimToast.type === 'success' ? '✓' : '✕'}</span>
          <span>{claimToast.message}</span>
        </div>
      )}

      {/* TOP STATUS BAR & DRIVER PROFILE */}
      <header className="sticky top-0 z-30 border-b border-[#163829] bg-[#0E291E]/95 backdrop-blur-md p-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <img
              src={currentDriver.avatar}
              alt=""
              className="h-11 w-11 rounded-2xl border-2 border-[#F5C044] object-cover"
            />
            <div>
              <div className="flex items-center gap-1.5">
                <h1 className="font-body text-sm font-bold text-white">{currentDriver.name}</h1>
              </div>
              <p className="text-[11px] text-slate-400">
                {currentDriver.vehicleType} &bull; <span className="font-mono text-slate-300">{currentDriver.vehicleReg}</span>
              </p>
            </div>
          </div>

          {/* ONLINE / OFFLINE TOGGLE */}
          <button
            type="button"
            onClick={toggleOnline}
            className={cx(
              'flex items-center gap-2 rounded-full px-3.5 py-2 font-body text-xs font-bold uppercase tracking-wider transition shadow-md active:scale-95',
              currentDriver.isOnline
                ? 'bg-emerald-500 text-slate-950 ring-4 ring-emerald-500/20 animate-pulse'
                : 'bg-[#163829] text-slate-400 border border-[#1D4433]'
            )}
          >
            <span className={cx('h-2 w-2 rounded-full', currentDriver.isOnline ? 'bg-[#081A12]' : 'bg-slate-500')} />
            {currentDriver.isOnline ? 'ONLINE' : 'OFFLINE'}
          </button>
        </div>

        {/* METRICS ROW */}
        <div className="mt-3 grid grid-cols-2 gap-2 pt-2 border-t border-[#163829]/80 text-center font-body text-xs">
          <div className="rounded-xl bg-[#163829]/50 p-2 border border-[#163829]">
            <span className="text-[10px] uppercase text-slate-400 font-bold block">Today&apos;s Deliveries</span>
            <span className="display text-base text-[#F5C044] font-bold">
              {todayCount}
            </span>
          </div>
          <div className="rounded-xl bg-[#163829]/50 p-2 border border-[#163829]">
            <span className="text-[10px] uppercase text-slate-400 font-bold block">Today&apos;s Earnings</span>
            <span className="display text-base text-emerald-400 font-bold">
              {gbp(getDriverTodayEarnings(currentDriver))}
            </span>
          </div>
        </div>
      </header>

      {/* NAVIGATION TABS */}
      <div className="flex border-b border-[#163829] bg-[#0E291E]/50 p-1">
        <button
          type="button"
          onClick={() => setActiveTab('live')}
          className={cx(
            'flex-1 rounded-xl py-2 text-xs font-bold uppercase tracking-wider transition',
            activeTab === 'live' ? 'bg-[#D9A430] text-slate-950 shadow-md' : 'text-slate-400 hover:text-white'
          )}
        >
          🛵 Live Delivery {activeDelivery ? '(1 Active)' : availableRequests.length > 0 ? `(${availableRequests.length} New)` : ''}
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('history')}
          className={cx(
            'flex-1 rounded-xl py-2 text-xs font-bold uppercase tracking-wider transition',
            activeTab === 'history' ? 'bg-[#D9A430] text-slate-950 shadow-md' : 'text-slate-400 hover:text-white'
          )}
        >
          📜 History ({completedDeliveries.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('profile')}
          className={cx(
            'flex-1 rounded-xl py-2 text-xs font-bold uppercase tracking-wider transition',
            activeTab === 'profile' ? 'bg-[#D9A430] text-slate-950 shadow-md' : 'text-slate-400 hover:text-white'
          )}
        >
          👤 Account
        </button>
      </div>

      {/* CONTENT AREA */}
      <main className="flex-1 p-4 space-y-4">
        {/* PUSH NOTIFICATIONS PROMPT BANNER */}
        {notifPermission !== 'granted' && (
          <div className="rounded-2xl border border-[#D9A430]/40 bg-[#D9A430]/10 p-3.5 flex items-center justify-between gap-3 text-xs font-body text-[#EFE0B0]">
            <div className="flex items-center gap-2.5">
              <span className="text-lg">🔔</span>
              <div>
                <p className="font-bold text-white">Enable Dispatch Push Alerts</p>
                <p className="text-[11px] text-[#F7CC63]/80">Get audio chimes &amp; lock-screen alerts when spuds are ready for pickup.</p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleRequestPushPermission}
              className="rounded-xl bg-[#F5C044] px-3.5 py-1.5 text-[11px] font-black uppercase text-slate-950 hover:bg-[#F7CC63] shrink-0 shadow-md"
            >
              Enable
            </button>
          </div>
        )}

        {/* ========================================================= */}
        {/* TAB 1: LIVE DELIVERY & REQUESTS */}
        {/* ========================================================= */}
        {activeTab === 'live' && (
          <div className="space-y-4">
            {/* OFFLINE NOTICE */}
            {!currentDriver.isOnline && !activeDelivery && (
              <div className="rounded-3xl border border-[#163829] bg-[#0E291E]/60 p-6 text-center space-y-3">
                <span className="text-3xl">💤</span>
                <h3 className="display text-lg text-white font-bold">You are currently Offline</h3>
                <p className="font-body text-xs text-slate-400 max-w-xs mx-auto">
                  Switch your availability to <strong className="text-emerald-400">ONLINE</strong> at the top to receive incoming Just Spuds delivery requests.
                </p>
                <button
                  type="button"
                  onClick={toggleOnline}
                  className="rounded-full bg-emerald-500 px-6 py-2.5 font-body text-xs font-bold uppercase text-slate-950 shadow-lg hover:bg-emerald-400"
                >
                  Go Online Now &rarr;
                </button>
              </div>
            )}

            {/* 1. BATCHED DELIVERIES SWITCHER & ACTIVE CARDS */}
            {activeDeliveries.length > 0 && (
              <div className="space-y-4">
                {/* Batched Deliveries Header & Quick Actions */}
                <div className="rounded-2xl border border-[#D9A430]/40 bg-gradient-to-r from-[#D9A430]/20 via-[#D9A430]/10 to-[#0E291E] p-3 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 font-body text-xs text-[#F7CC63]">
                    <div className="flex items-center gap-2 font-bold">
                      <span className="text-base">📦</span>
                      <span>BATCHED DELIVERIES ACTIVE ({activeDeliveries.length})</span>
                    </div>
                    {activeDeliveries.some((o) => o.status === 'driver_assigned' || o.status === 'driver_arrived_at_store') && (
                      <button
                        type="button"
                        onClick={handleCollectAllBatchedOrders}
                        className="rounded-xl bg-emerald-500 px-3 py-1 font-body text-[10px] font-black uppercase text-slate-950 hover:bg-emerald-400 shadow transition flex items-center gap-1"
                      >
                        <span>🛍️ Collect All Batched Orders</span>
                      </button>
                    )}
                  </div>

                  {/* Delivery Selector Tabs (If 2+ active deliveries claimed) */}
                  {activeDeliveries.length > 1 && (
                    <div className="flex items-center gap-2 overflow-x-auto pb-1 font-body text-xs">
                      {activeDeliveries.map((ord) => (
                        <button
                          key={ord.id}
                          type="button"
                          onClick={() => setSelectedDeliveryId(ord.id)}
                          className={cx(
                            'flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition-all shrink-0',
                            ord.id === activeDelivery?.id
                              ? 'bg-[#F5C044] text-slate-950 shadow font-black scale-[1.02]'
                              : 'bg-[#163829] text-slate-300 hover:bg-[#1D4433] border border-[#1D4433]'
                          )}
                        >
                          <span>#{ord.shortId}</span>
                          <span className="text-[10px] opacity-80 uppercase">({ord.customer.postcode || 'HP20'})</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* SELECTED ACTIVE DELIVERY CARD */}
                {activeDelivery && (
                  <div className="rounded-3xl border-2 border-[#D9A430]/80 bg-[#0E291E] p-5 shadow-2xl space-y-4">
                    <div className="flex items-center justify-between border-b border-[#163829] pb-3">
                      <span className="rounded-full bg-[#D9A430]/20 px-3 py-1 font-mono text-xs font-bold text-[#F5C044] border border-[#D9A430]/30">
                        Order #{activeDelivery.shortId}
                      </span>
                      <span className="font-body text-[11px] font-bold uppercase tracking-wider text-emerald-400 flex items-center gap-1.5">
                        <span className="h-2 w-2 rounded-full bg-emerald-400 animate-ping" />
                        {activeDelivery.status === 'driver_assigned'
                          ? 'Heading to Store'
                          : activeDelivery.status === 'driver_arrived_at_store'
                          ? 'At Market Square Store'
                          : activeDelivery.status === 'out_for_delivery'
                          ? 'En Route to Customer'
                          : 'Active Task'}
                      </span>
                    </div>

                    {/* STEPPER PROGRESS */}
                    <div className="grid grid-cols-3 gap-1.5 text-center font-body text-[10px] font-bold">
                      <div
                        className={cx(
                          'rounded-xl p-2 border transition',
                          activeDelivery.status === 'driver_assigned'
                            ? 'bg-[#D9A430] text-slate-950 border-[#F5C044] font-black'
                            : 'bg-emerald-950/40 text-emerald-300 border-emerald-500/30'
                        )}
                      >
                        1. Go to Store
                      </div>
                      <div
                        className={cx(
                          'rounded-xl p-2 border transition',
                          activeDelivery.status === 'driver_arrived_at_store'
                            ? 'bg-[#D9A430] text-slate-950 border-[#F5C044] font-black'
                            : activeDelivery.status === 'out_for_delivery'
                            ? 'bg-emerald-950/40 text-emerald-300 border-emerald-500/30'
                            : 'bg-[#163829]/50 text-slate-500 border-[#163829]'
                        )}
                      >
                        2. Collect Spuds
                      </div>
                      <div
                        className={cx(
                          'rounded-xl p-2 border transition',
                          activeDelivery.status === 'out_for_delivery'
                            ? 'bg-[#D9A430] text-slate-950 border-[#F5C044] font-black'
                            : 'bg-[#163829]/50 text-slate-500 border-[#163829]'
                        )}
                      >
                        3. Deliver with PIN
                      </div>
                    </div>

                    {/* PICKUP STORE DETAILS */}
                    {activeDelivery.status === 'driver_assigned' && (
                      <div className="rounded-2xl border border-[#163829] bg-[#081A12]/60 p-4 space-y-2.5 font-body">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] uppercase font-bold text-[#F5C044] tracking-wider">Pickup Location:</span>
                          <a
                            href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${SITE.address.line1}, ${SITE.address.line2}, ${SITE.address.town} ${SITE.address.postcode}`)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="rounded-full bg-[#163829] border border-[#1D4433] px-3 py-1 text-[11px] font-bold text-[#F5C044] hover:bg-[#1D4433]"
                          >
                            📍 Open Maps Navigation
                          </a>
                        </div>
                        <p className="text-sm font-bold text-white">Just Spuds Market Square</p>
                        <p className="text-xs text-slate-400">{SITE.address.line1}, {SITE.address.line2}, {SITE.address.town} {SITE.address.postcode}</p>
                        <div className="pt-2">
                          <button
                            type="button"
                            onClick={() => handleArriveAtStore(activeDelivery.id)}
                            className="w-full rounded-2xl bg-[#D9A430] py-3 text-xs font-bold text-slate-950 uppercase tracking-wider hover:bg-[#F5C044] transition shadow-lg"
                          >
                            ✓ I Have Arrived at Store &rarr;
                          </button>
                        </div>
                      </div>
                    )}

                    {/* STORE COLLECTION CARD */}
                    {activeDelivery.status === 'driver_arrived_at_store' && (
                      <div className="rounded-2xl border border-[#163829] bg-[#081A12]/60 p-4 space-y-3 font-body">
                        <span className="text-[10px] uppercase font-bold text-[#F5C044] tracking-wider">Collection Checklist:</span>
                        <div className="space-y-1.5">
                          {activeDelivery.lines.map((line) => (
                            <div key={line.lineId} className="flex justify-between text-xs border-b border-[#163829]/60 pb-1">
                              <span className="text-white font-medium">{line.qty}x {line.name}</span>
                              <span className="text-slate-400 font-mono">{gbp(line.base * line.qty)}</span>
                            </div>
                          ))}
                        </div>
                        {activeDelivery.kitchenNotes && (
                          <p className="rounded-xl bg-[#D9A430]/10 border border-[#D9A430]/30 p-2.5 text-xs text-[#F7CC63]">
                            <strong>Kitchen Note:</strong> &ldquo;{activeDelivery.kitchenNotes}&rdquo;
                          </p>
                        )}
                        <button
                          type="button"
                          onClick={() => handleCollectOrder(activeDelivery.id)}
                          className="w-full rounded-2xl bg-emerald-500 py-3.5 text-xs font-bold text-slate-950 uppercase tracking-wider hover:bg-emerald-400 transition shadow-lg"
                        >
                          📦 Order Collected & Packed in Bag &rarr;
                        </button>
                      </div>
                    )}

                    {/* CUSTOMER DELIVERY DESTINATION WITH BUILT-IN MAP & GPS DIRECTIONS */}
                    {activeDelivery.status === 'out_for_delivery' && (
                      <div className="rounded-2xl border border-[#163829] bg-[#081A12]/60 p-4 space-y-4 font-body">
                        
                        {/* Header & Map App Switcher */}
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[#163829] pb-3">
                          <div className="flex items-center gap-2">
                            <span className="text-base animate-pulse">🛵</span>
                            <div>
                              <span className="text-[10px] uppercase font-bold text-[#F5C044] tracking-wider block">Customer Destination</span>
                              <h4 className="text-sm font-bold text-white">{activeDelivery.customer.name}</h4>
                            </div>
                          </div>
                          
                          {address && (
                            <button
                              type="button"
                              onClick={() => setShowBuiltInMap((prev) => !prev)}
                              className="min-h-[44px] rounded-full bg-[#F5C044] px-4 text-xs font-black text-slate-950 hover:bg-[#F7CC63] shadow transition self-start sm:self-auto"
                            >
                              {showBuiltInMap ? 'Hide map' : 'Show map'}
                            </button>
                          )}
                        </div>

                        {/* Customer Address & Delivery Note */}
                        <div className="space-y-1">
                          <p className="text-xs font-bold text-[#F7CC63]">
                            {address ? `📍 ${address}` : `No address, call the shop${activeDelivery.customer.postcode ? ` (${activeDelivery.customer.postcode})` : ''}`}
                          </p>
                          {activeDelivery.customer.instructions && (
                            <p className="rounded-xl bg-[#D9A430]/10 border border-[#D9A430]/30 p-2.5 text-xs text-[#F7CC63]">
                              🏠 <strong>Doorstep Note:</strong> &ldquo;{activeDelivery.customer.instructions}&rdquo;
                            </p>
                          )}
                        </div>

                        {/* PAYMENT COLLECTION NOTICE FOR DRIVER */}
                        {isSettled(activeDelivery) ? (
                          <div className="rounded-2xl border-2 border-emerald-400 bg-emerald-500/15 p-4">
                            <p className="text-lg font-black text-white">PAID: collect nothing</p>
                          </div>
                        ) : (
                          <div className="rounded-2xl border-2 border-[#F5C044] bg-[#D9A430]/15 p-4 space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <div>
                                <span className="text-[10px] uppercase font-bold text-[#F7CC63] tracking-wider block">Payment to Collect at Door</span>
                                <p className="text-lg font-black text-white">{gbp(activeDelivery.payment.total)}</p>
                              </div>
                              <span className="rounded-full bg-[#F5C044] px-3 py-1 font-mono text-xs font-black uppercase text-slate-950">
                                {activeDelivery.payment.method === 'cash' ? '💵 Cash' : '💳 Card'}
                              </span>
                            </div>
                            <p className="text-[11px] text-[#EFE0B0]/90 leading-snug">
                              The customer chose {activeDelivery.payment.method === 'cash' ? 'cash' : 'card'}. Take the payment before you hand over the food.
                            </p>
                          </div>
                        )}

                        {address && (
                          <>
                            {/* The map is a pin on the address, not a route. */}
                            {showBuiltInMap && (
                              <div className="rounded-2xl border border-[#163829] bg-[#0E291E] overflow-hidden shadow-2xl">
                                <p className="bg-[#081A12] p-2.5 text-xs font-bold text-white border-b border-[#163829]">Customer address</p>
                                <div className="relative aspect-video w-full bg-[#081A12]">
                                  <iframe
                                    title="Customer address on a map"
                                    width="100%"
                                    height="100%"
                                    frameBorder="0"
                                    scrolling="no"
                                    src={`https://maps.google.com/maps?q=${encodeURIComponent(`${address}, Aylesbury, UK`)}&t=&z=15&ie=UTF8&iwloc=&output=embed`}
                                    className="w-full h-full"
                                  />
                                </div>
                              </div>
                            )}

                            <div className="space-y-1.5 pt-1">
                              <span className="text-xs font-bold text-slate-300">Directions in</span>
                              <div className="grid grid-cols-3 gap-2 text-xs">
                                {[
                                  { label: 'Google Maps', href: `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(address)}` },
                                  { label: 'Apple Maps', href: `https://maps.apple.com/?daddr=${encodeURIComponent(address)}` },
                                  { label: 'Waze', href: `https://waze.com/ul?q=${encodeURIComponent(address)}&navigate=yes` },
                                ].map((app) => (
                                  <a
                                    key={app.label}
                                    href={app.href}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="grid min-h-[44px] place-items-center rounded-xl bg-[#163829] border border-[#1D4433] text-center font-bold text-slate-200 hover:bg-[#1D4433] transition"
                                  >
                                    {app.label}
                                  </a>
                                ))}
                              </div>
                            </div>
                          </>
                        )}

                        {/* CALL CUSTOMER & STORE */}
                        <div className="flex items-center gap-2 pt-1">
                          {activeDelivery.customer.phone && (
                            <a
                              href={`tel:${activeDelivery.customer.phone}`}
                              className="flex-1 rounded-xl bg-[#163829] border border-[#1D4433] py-3 text-center text-xs font-bold text-slate-200 hover:bg-[#1D4433]"
                            >
                              📞 Call Customer ({activeDelivery.customer.phone})
                            </a>
                          )}
                          <a
                            href={getBusinessDetails().phoneHref}
                            className={cx('rounded-xl bg-[#163829] border border-[#1D4433] px-3 py-3 text-center text-xs font-bold text-slate-200 hover:bg-[#1D4433]', !activeDelivery.customer.phone && 'flex-1')}
                          >
                            🏪 Call Store
                          </a>
                        </div>

                        {/* PIN VERIFICATION BUTTON */}
                        <button
                          type="button"
                          onClick={() => openPinModal(activeDelivery)}
                          className="w-full rounded-2xl bg-emerald-500 py-3.5 text-xs font-bold text-slate-950 uppercase tracking-wider hover:bg-emerald-400 transition shadow-lg"
                        >
                          🎉 Arrived at Doorstep (Enter Delivery PIN) &rarr;
                        </button>
                      </div>
                    )}

                    {/* DROP / ISSUE ACTIONS */}
                    <div className="flex items-center justify-between pt-2 border-t border-[#163829]/80 font-body text-xs">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedDeliveryId(activeDelivery.id)
                          setShowCancelModal(true)
                        }}
                        className="min-h-[44px] text-red-400 hover:text-red-300 underline font-semibold text-[11px]"
                      >
                        Cancel / Drop Task
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedDeliveryId(activeDelivery.id)
                          setShowFailModal(true)
                        }}
                        className="min-h-[44px] text-slate-400 hover:text-slate-300 text-[11px]"
                      >
                        Report Delivery Issue ⚠️
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* 2. AVAILABLE DELIVERY REQUESTS (WHEN ONLINE) */}
            {currentDriver.isOnline && activeDeliveries.length < 5 && (
              <div className="space-y-3 pt-2">
                <div className="flex items-center justify-between px-1">
                  <h2 className="font-body text-xs font-bold uppercase tracking-wider text-slate-400">
                    Available Orders to Pickup ({availableRequests.length})
                  </h2>
                </div>

                {availableRequests.length === 0 ? (
                  <div className="rounded-3xl border border-[#163829] bg-[#0E291E]/40 p-8 text-center space-y-3">
                    <span className="text-3xl animate-bounce">🛵</span>
                    <h3 className="display text-base text-white font-bold">Waiting for New Deliveries</h3>
                    <p className="font-body text-xs text-slate-400 max-w-xs mx-auto">
                      A delivery shows here when the kitchen sends it to the driver app.
                    </p>
                  </div>
                ) : (
                  availableRequests.map((req) => (
                    <div
                      key={req.id}
                      className="rounded-3xl border border-[#D9A430]/50 bg-[#0E291E] p-5 shadow-xl space-y-3 hover:border-[#F5C044] transition"
                    >
                      <div className="flex items-center justify-between">
                        <span className="rounded-full bg-[#D9A430]/20 px-2.5 py-0.5 font-mono text-xs font-bold text-[#F5C044] border border-[#D9A430]/30">
                          Order #{req.shortId}
                        </span>
                        {driverPayFor(req) > 0 && (
                          <span className="rounded-full bg-emerald-500/20 px-2.5 py-0.5 font-body text-[11px] font-bold text-emerald-300">
                            You earn {gbp(driverPayFor(req))}
                          </span>
                        )}
                      </div>

                      <div className="space-y-1 font-body text-xs">
                        <div className="flex items-center gap-1.5 text-white font-bold">
                          <span>📍 Delivery Area:</span>
                          <span className="text-[#F7CC63]">{req.customer.postcode || 'Aylesbury HP20'}</span>
                        </div>
                        <p className="text-slate-400 text-[11px]">
                          Pickup: Just Spuds Market Square &bull; {req.lines.reduce((s, l) => s + l.qty, 0)} Items &bull; {req.estimatedDeliveryTime}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleClaim(req.id)}
                        className="w-full rounded-2xl bg-[#D9A430] py-3 text-xs font-bold text-slate-950 uppercase tracking-wider hover:bg-[#F5C044] transition shadow-lg active:scale-95 flex items-center justify-center gap-2"
                      >
                        <span>ACCEPT DELIVERY</span>
                        <span className="font-mono text-slate-950 font-black">&rarr;</span>
                      </button>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        )}

        {/* ========================================================= */}
        {/* TAB 2: DELIVERY HISTORY */}
        {/* ========================================================= */}
        {activeTab === 'history' && (
          <div className="space-y-4">
            <div className="flex rounded-2xl bg-[#0E291E] p-1 border border-[#163829] font-body text-xs">
              <button
                type="button"
                onClick={() => setHistoryFilter('today')}
                className={cx(
                  'flex-1 rounded-xl py-2 font-bold transition',
                  historyFilter === 'today' ? 'bg-[#D9A430] text-slate-950' : 'text-slate-400 hover:text-white'
                )}
              >
                Today
              </button>
              <button
                type="button"
                onClick={() => setHistoryFilter('week')}
                className={cx(
                  'flex-1 rounded-xl py-2 font-bold transition',
                  historyFilter === 'week' ? 'bg-[#D9A430] text-slate-950' : 'text-slate-400 hover:text-white'
                )}
              >
                This Week
              </button>
              <button
                type="button"
                onClick={() => setHistoryFilter('month')}
                className={cx(
                  'flex-1 rounded-xl py-2 font-bold transition',
                  historyFilter === 'month' ? 'bg-[#D9A430] text-slate-950' : 'text-slate-400 hover:text-white'
                )}
              >
                All Time
              </button>
            </div>

            <div className="space-y-2.5">
              {filteredHistory.length === 0 ? (
                <div className="rounded-3xl border border-[#163829] bg-[#0E291E]/40 p-8 text-center text-xs text-slate-400 font-body">
                  No completed deliveries recorded in this period.
                </div>
              ) : (
                filteredHistory.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-2xl border border-[#163829] bg-[#0E291E] p-3.5 flex items-center justify-between font-body text-xs"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-[#F5C044]">#{item.shortId}</span>
                        <span className="text-slate-300 font-medium">{item.customer.name}</span>
                      </div>
                      <p className="text-[11px] text-slate-500">
                        {deliveredOn(item).toLocaleDateString('en-GB')} at{' '}
                        {deliveredOn(item).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })} &bull;{' '}
                        {item.customer.postcode || 'HP20'}
                      </p>
                    </div>
                    <div className="text-right">
                      {driverPayFor(item) > 0 && <span className="font-bold text-emerald-400 block">+{gbp(driverPayFor(item))}</span>}
                      <span className="text-[10px] text-emerald-300 bg-emerald-950/60 px-2 py-0.5 rounded-full border border-emerald-500/20">
                        Delivered ✓
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* ========================================================= */}
        {/* TAB 3: PROFILE & ACCOUNT */}
        {/* ========================================================= */}
        {activeTab === 'profile' && (
          <div className="space-y-4">
            <div className="rounded-3xl border border-[#163829] bg-[#0E291E] p-6 space-y-4 text-center">
              <img
                src={currentDriver.avatar}
                alt={currentDriver.name}
                className="h-20 w-20 rounded-3xl border-4 border-[#F5C044] mx-auto object-cover"
              />
              <div>
                <h3 className="display text-lg text-white font-bold">{currentDriver.name}</h3>
                <p className="font-body text-xs text-slate-400">{currentDriver.email}</p>
                <p className="font-body text-xs text-slate-400">{currentDriver.phone}</p>
              </div>

              <div className="grid grid-cols-2 gap-2 text-left pt-2 border-t border-[#163829] font-body text-xs">
                <div className="rounded-2xl bg-[#081A12]/60 p-3 border border-[#163829]">
                  <span className="text-[10px] uppercase text-slate-500 font-bold block">Vehicle Type</span>
                  <span className="text-white font-bold">{currentDriver.vehicleType}</span>
                </div>
                <div className="rounded-2xl bg-[#081A12]/60 p-3 border border-[#163829]">
                  <span className="text-[10px] uppercase text-slate-500 font-bold block">Registration</span>
                  <span className="font-mono text-[#F5C044] font-bold">{currentDriver.vehicleReg}</span>
                </div>
              </div>

              <button
                type="button"
                onClick={signOut}
                className="w-full rounded-2xl bg-[#163829] border border-[#1D4433] py-3 text-xs font-bold text-red-400 uppercase tracking-wider hover:bg-[#1D4433] transition"
              >
                Sign out
              </button>
            </div>
          </div>
        )}
      </main>

      {/* ========================================================= */}
      {/* DELIVERY PIN (OTP) VERIFICATION MODAL */}
      {/* ========================================================= */}
      {pinModalOpen && !modalOrderGone && activeDelivery && (
        <div className="fixed inset-0 z-50 flex items-center [align-items:safe_center] justify-center overflow-y-auto bg-[#081A12]/80 p-4 backdrop-blur-md">
          <div className="w-full max-w-sm rounded-3xl border border-[#163829] bg-[#0E291E] p-6 shadow-2xl space-y-4 font-body">
            <div className="text-center space-y-1">
              <span className="text-3xl">🔐</span>
              <h3 className="display text-lg text-white font-bold">Enter Delivery PIN</h3>
              <p className="text-xs text-slate-400">
                Ask <strong>{activeDelivery.customer.name}</strong> for the 4-digit PIN shown on their live tracking screen.
              </p>
            </div>

            {/* PAYMENT DUE NOTICE */}
            {isSettled(activeDelivery) ? (
              <p className="rounded-2xl border border-emerald-400 bg-emerald-500/15 p-3 text-center text-base font-black text-white">PAID: collect nothing</p>
            ) : (
              <div className="rounded-2xl border border-[#F5C044]/50 bg-[#D9A430]/15 p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-bold text-[#F7CC63]">Collect payment</span>
                  <span className="text-lg font-black tabular-nums text-white">{gbp(activeDelivery.payment.total)}</span>
                </div>
                <div role="group" aria-label="How the customer paid" className="grid grid-cols-2 gap-2">
                  {([['cash', 'Cash'], ['driver_device', 'Card']] as const).map(([value, text]) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => setPaidBy(value)}
                      aria-pressed={paidBy === value}
                      className={cx(
                        'min-h-[52px] rounded-xl border text-base font-black',
                        paidBy === value ? 'border-[#F7CC63] bg-[#F5C044] text-slate-950' : 'border-[#1D4433] bg-[#163829] text-slate-300',
                      )}
                    >
                      {paidBy === value && '✓ '}
                      {text}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div>
              <PinInput
                inputMode="numeric"
                maxLength={4}
                autoFocus
                placeholder="• • • •"
                value={enteredPin}
                onChange={(e) => setEnteredPin(e.target.value)}
                className="w-full rounded-2xl border border-[#1D4433] bg-[#081A12] px-4 py-3 text-center text-2xl font-mono tracking-widest text-emerald-400 placeholder:text-slate-600 focus:border-emerald-400 focus:outline-none"
              />
            </div>

            {pinVerifyError && (
              <p className="rounded-xl bg-red-500/10 border border-red-500/30 p-2.5 text-xs text-red-400 text-center">
                {pinVerifyError}
              </p>
            )}

            <div className="space-y-2 pt-2">
              <button
                type="button"
                onClick={handleVerifyPinAndComplete}
                className="w-full rounded-2xl bg-emerald-500 py-3.5 text-xs font-bold text-slate-950 uppercase tracking-wider hover:bg-emerald-400 transition shadow-lg"
              >
                Verify PIN & Complete Delivery ✓
              </button>

              {askManager ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault()
                    void handleManagerBypassComplete()
                  }}
                  className="space-y-2 rounded-2xl border border-[#1D4433] bg-[#163829]/60 p-3"
                >
                  <p className="text-xs text-slate-300">A manager enters their PIN here, or ask the shop to mark the order delivered on the till.</p>
                  <PinInput
                    maxLength={8}
                    autoFocus
                    placeholder="Manager PIN"
                    aria-label="Manager PIN"
                    value={managerPin}
                    onChange={(e) => setManagerPin(e.target.value)}
                    className="w-full rounded-xl border border-[#1D4433] bg-[#081A12] px-4 py-3 text-center text-lg font-mono tracking-widest text-[#F5C044] placeholder:text-slate-500 focus:border-[#F5C044] focus:outline-none"
                  />
                  <button type="submit" disabled={!managerPin.trim() || checkingManager} className="w-full min-h-[44px] rounded-xl bg-[#F5C044] text-xs font-black text-slate-950 disabled:opacity-50">
                    {checkingManager ? 'Checking...' : 'Complete without customer PIN'}
                  </button>
                </form>
              ) : (
                <button
                  type="button"
                  onClick={() => setAskManager(true)}
                  className="w-full min-h-[44px] rounded-2xl border border-[#1D4433] bg-[#163829] text-xs font-bold text-slate-300 hover:bg-[#1D4433] transition"
                >
                  Customer cannot find the PIN
                </button>
              )}

              <button
                type="button"
                onClick={() => setPinModalOpen(false)}
                className="w-full py-2 text-[11px] text-slate-400 hover:text-white"
              >
                Back
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* CANCEL / DROP DELIVERY MODAL */}
      {/* ========================================================= */}
      {showCancelModal && !modalOrderGone && activeDelivery && (
        <div className="fixed inset-0 z-50 flex items-center [align-items:safe_center] justify-center overflow-y-auto bg-[#081A12]/80 p-4 backdrop-blur-md">
          <div className="w-full max-w-sm rounded-3xl border border-red-500/40 bg-[#0E291E] p-6 shadow-2xl space-y-4 font-body">
            <div className="text-center space-y-1">
              <span className="text-3xl">⚠️</span>
              <h3 className="display text-lg text-white font-bold">Cancel Delivery Task</h3>
              <p className="text-xs text-slate-400">
                This order will be re-queued immediately for another available courier.
              </p>
            </div>

            <div className="space-y-2">
              <label className="block text-[11px] uppercase font-bold text-slate-400">Select Reason:</label>
              {[
                '🛵 Vehicle breakdown / Flat tyre',
                '🚨 Personal Emergency',
                '🏪 Long wait at store / Food delay',
                '⛈️ Severe weather / Blocked road',
                '❓ Other reason',
              ].map((reason) => (
                <button
                  key={reason}
                  type="button"
                  onClick={() => setCancelReason(reason)}
                  className={cx(
                    'w-full rounded-xl p-2.5 text-left text-xs font-semibold border transition',
                    cancelReason === reason
                      ? 'border-[#F5C044] bg-[#D9A430]/20 text-white'
                      : 'border-[#163829] bg-[#081A12]/60 text-slate-300 hover:border-[#1D4433]'
                  )}
                >
                  {reason}
                </button>
              ))}

              <textarea
                placeholder="Optional explanation note..."
                value={cancelNote}
                onChange={(e) => setCancelNote(e.target.value)}
                rows={2}
                className="w-full rounded-xl border border-[#1D4433] bg-[#081A12] p-2.5 text-xs text-white placeholder:text-slate-600 focus:outline-none"
              />
            </div>

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowCancelModal(false)}
                className="flex-1 rounded-xl bg-[#163829] py-3 text-xs font-bold text-slate-300 hover:bg-[#1D4433]"
              >
                Keep Order
              </button>
              <button
                type="button"
                disabled={!cancelReason}
                onClick={handleCancelDeliverySubmit}
                className="flex-1 rounded-xl bg-red-600 py-3 text-xs font-bold text-white disabled:opacity-50 hover:bg-red-500"
              >
                Confirm Drop
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* REPORT FAILED DELIVERY MODAL */}
      {/* ========================================================= */}
      {showFailModal && !modalOrderGone && activeDelivery && (
        <div className="fixed inset-0 z-50 flex items-center [align-items:safe_center] justify-center overflow-y-auto bg-[#081A12]/80 p-4 backdrop-blur-md">
          <div className="w-full max-w-sm rounded-3xl border border-red-500/40 bg-[#0E291E] p-6 shadow-2xl space-y-4 font-body">
            <div className="text-center space-y-1">
              <span className="text-3xl">❌</span>
              <h3 className="display text-lg text-white font-bold">Report Failed Delivery</h3>
              <p className="text-xs text-slate-400">
                Mark delivery as incomplete and alert Just Spuds management.
              </p>
            </div>

            <div className="space-y-2">
              <label className="block text-[11px] uppercase font-bold text-slate-400">Failure Reason:</label>
              {[
                '🚪 Customer unreachable / No answer at door',
                '📍 Address incorrect or inaccessible',
                '🚫 Customer refused delivery',
                '📦 Package damaged in transit',
              ].map((reason) => (
                <button
                  key={reason}
                  type="button"
                  onClick={() => setFailReason(reason)}
                  className={cx(
                    'w-full rounded-xl p-2.5 text-left text-xs font-semibold border transition',
                    failReason === reason
                      ? 'border-red-400 bg-red-500/20 text-white'
                      : 'border-[#163829] bg-[#081A12]/60 text-slate-300 hover:border-[#1D4433]'
                  )}
                >
                  {reason}
                </button>
              ))}

              <textarea
                placeholder="Required notes for store manager..."
                value={failNote}
                onChange={(e) => setFailNote(e.target.value)}
                rows={2}
                className="w-full rounded-xl border border-[#1D4433] bg-[#081A12] p-2.5 text-xs text-white placeholder:text-slate-600 focus:outline-none"
              />
            </div>

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowFailModal(false)}
                className="flex-1 rounded-xl bg-[#163829] py-3 text-xs font-bold text-slate-300 hover:bg-[#1D4433]"
              >
                Back
              </button>
              <button
                type="button"
                disabled={!failReason}
                onClick={handleFailDeliverySubmit}
                className="flex-1 rounded-xl bg-red-600 py-3 text-xs font-bold text-white disabled:opacity-50 hover:bg-red-500"
              >
                Submit Report
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
