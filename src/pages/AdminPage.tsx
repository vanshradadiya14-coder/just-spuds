import PinInput from '../components/PinInput'
import { useState, useEffect, useMemo, useRef } from 'react'
import { Link } from 'react-router-dom'
import {
  getDeliverySettings,
  saveDeliverySettings,
  subscribeDeliverySettings,
  type StoreDeliverySettings,
} from '../services/deliverySettingsStore'
import {
  subscribeOrders,
  cancelOrder,
  getCancelRefund,
  getStatusChangeBlocker,
  syncStockOverrideAfterCount,
  getMenuStockOverrides,
  subscribeStock,
  toggleItemStock,
  getKitchenPauseState,
  resumeKitchenOrders,
  subscribeKitchenPause,
  getDetailedBusinessAnalytics,
  generateZReport,
  isInTimeframe,
  isPaidSale,
  netPaid,
  refundedPence,
  tenderTotals,
  exportOrdersCSV,
  exportCustomersCSV,
  injectSimulatedRushOrders,
  updateOrderStatus,
  type Order,
  type KitchenPauseState,
  type TimeRange,
  type ZReportData,
} from '../services/orderStore'
import {
  getProducts,
  saveProduct,
  deleteProduct,
  adjustProductStock,
  getLowStockProducts,
  getProductById,
  isProductSoldOut,
  getExtras,
  getSauces,
  getPromoCodes,
  isDefaultPromo,
  isPromoExpired,
  savePromoCode,
  deletePromoCode,
  getStoreSettings,
  saveStoreSettings,
  getCategories,
  getConfiguredHours,
  resetMenuToDefaults,
  getMenuBackupTime,
  restoreMenuBackup,
  batchAdjustCategoryPrices,
  subscribeMenu,
  type PromoCode,
  type StoreSettings,
} from '../services/menuStore'
import {
  getCurrentUser,
  subscribeAuth,
  loginAdminConsoleVerified,
  currentSessionToken,
  logout,
  hasRole,
  isPinTaken,
  ADMIN_CONSOLE_ROLES,
  type AuthUser,
} from '../services/authStore'
import {
  getDrivers,
  createDriver,
  updateDriverProfile,
  setDriverPin,
  subscribeDrivers,
  type DriverProfile,
} from '../services/driverStore'
import { hasSeparateStorePrice, sellPrice, type Product, type Option } from '../data/menu'
import ThermalReceipt from '../components/ThermalReceipt'
import AdminZReportModal from '../components/AdminZReportModal'
import AdminProductModal from '../components/AdminProductModal'
import ManualOrderFixModal from '../components/ManualOrderFixModal'
import CreateManualOrderModal from '../components/CreateManualOrderModal'
import { gbp, cx } from '../utils/format'
import SmartImage from '../components/SmartImage'
import FixedAmbientBackdrop from '../components/FixedAmbientBackdrop'
import FullscreenButton from '../components/FullscreenButton'
import InstallAppButton from '../components/InstallAppButton'
import { useDocumentMeta } from '../hooks/useDocumentMeta'
import { useFullscreen } from '../hooks/useFullscreen'
import AdminLiveOrders from './admin/components/AdminLiveOrders'
import TillShiftHistory from './admin/components/TillShiftHistory'
import StaffTimecards from './admin/components/StaffTimecards'
import StaffAccounts from './admin/components/StaffAccounts'
import OpenTillsNow from './admin/components/OpenTillsNow'
import OptionsEditor from './admin/components/OptionsEditor'
import DeliveryRulesForm from './admin/components/DeliveryRulesForm'
import { courtesyVoucher, describeHoursChanges, describeProductChanges, promoBenefit, readPromoForm } from './admin/components/adminForms'
import { canCancel, cancelPrompt, getNextStatus, OUT_WITH_DRIVER_HINT } from './admin/components/orderLabels'
import GoLivePanel from './admin/components/GoLivePanel'
import SyncStatusPill from '../components/SyncStatusPill'
import MenuPopover from '../components/MenuPopover'
import { usingDefaultPins } from '../services/staffRoster'
import { isVatRegistered, ordersVat } from '../services/vat'
import { validateNewPin } from '../services/staffRoster'
import { isServerAuth } from '../services/serverAuthState'
import { adminPeople, adminSavePerson, adminSetPin, type ServerPerson } from '../services/staffAuth'
import AlertSoundSettingsModal from '../components/staff/AlertSoundSettingsModal'
import { dismissOrderAlert, subscribeOrderAlerts, type OnlineOrderAlert } from '../services/alertSoundBus'
import { startOnlineOrderAlertWatcher } from '../services/orderAlerts'
import { getAuditLogs, logAuditEvent, subscribeAuditLogs, type AuditLogItem } from '../services/auditStore'
import {
  getBlacklistEntries,
  subscribeBlacklist,
  blacklistPhone,
  unblacklistPhone,
  type BlacklistEntry,
} from '../services/blacklistStore'

type AdminTab = 'golive' | 'overview' | 'reports' | 'inventory' | 'orders' | 'products' | 'toppings' | 'promos' | 'crm' | 'delivery' | 'drivers' | 'staff' | 'audit'

export default function AdminPage() {
  const [user, setUser] = useState<AuthUser | null>(() => getCurrentUser())

  useDocumentMeta({
    title: 'Management Console & Executive Analytics',
    description: 'Store management portal, live sales analytics, menu control, and staff administration for Just Spuds.',
  })
  const [orders, setOrders] = useState<Order[]>([])
  const [products, setProducts] = useState<Product[]>(() => getProducts())
  const [extras, setExtras] = useState<Option[]>(() => getExtras())
  const [sauces, setSauces] = useState<Option[]>(() => getSauces())
  const [promos, setPromos] = useState<PromoCode[]>(() => getPromoCodes())
  const [storeSettings, setStoreSettingsState] = useState<StoreSettings>(() => getStoreSettings())
  const [drivers, setDrivers] = useState<DriverProfile[]>(() => getDrivers())
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>(() => getAuditLogs())
  const [blacklistEntries, setBlacklistEntries] = useState<BlacklistEntry[]>(() => getBlacklistEntries())

  // Manual resolution & creation modals
  const [fixingOrder, setFixingOrder] = useState<Order | null>(null)
  const [isCreateManualOrderOpen, setIsCreateManualOrderOpen] = useState(false)
  const [newBlacklistPhoneInput, setNewBlacklistPhoneInput] = useState('')
  const [newBlacklistReasonInput, setNewBlacklistReasonInput] = useState('')

  const [activeTab, setActiveTab] = useState<AdminTab>(() => (usingDefaultPins().length > 0 ? 'golive' : 'overview'))
  const [timeframe, setTimeframe] = useState<TimeRange>('today')
  const [stockOverrides, setStockOverrides] = useState<Record<string, boolean>>(() => getMenuStockOverrides())

  const activeCategories = getCategories()

  const [searchQuery, setSearchQuery] = useState('')
  const [productSearchQuery, setProductSearchQuery] = useState('')
  const [productCategoryFilter, setProductCategoryFilter] = useState<string>('ALL')
  const [crmSearchQuery, setCrmSearchQuery] = useState('')
  const [driverSearchQuery, setDriverSearchQuery] = useState('')
  const [orderStatusFilter, setOrderStatusFilter] = useState<'all' | 'new' | 'active' | 'delivery' | 'pickup' | 'completed' | 'cancelled'>('all')
  const [inventorySearch, setInventorySearch] = useState('')
  const [inventoryCategoryFilter, setInventoryCategoryFilter] = useState<string>('ALL')

  // Modals state
  const [editingProduct, setEditingProduct] = useState<Product | null>(null)
  const [isProductModalOpen, setIsProductModalOpen] = useState(false)
  const [printingOrder, setPrintingOrder] = useState<Order | null>(null)
  const [zReportData, setZReportData] = useState<ZReportData | null>(null)
  const [isZReportOpen, setIsZReportOpen] = useState(false)

  // Driver Modal state
  const [isDriverModalOpen, setIsDriverModalOpen] = useState(false)
  const [editingDriver, setEditingDriver] = useState<DriverProfile | null>(null)
  const [driverFormName, setDriverFormName] = useState('')
  const [driverFormPhone, setDriverFormPhone] = useState('')
  const [driverFormEmail, setDriverFormEmail] = useState('')
  const [driverFormVehicle, setDriverFormVehicle] = useState<DriverProfile['vehicleType']>('Electric Moped')
  const [driverFormReg, setDriverFormReg] = useState('')
  const [driverFormPin, setDriverFormPin] = useState('')
  const [driverFormError, setDriverFormError] = useState<string | null>(null)
  // Server sign-in: who has a PIN and whose is still temporary (Drivers tab).
  const [serverPeople, setServerPeople] = useState<Record<string, ServerPerson>>({})
  const refreshServerPeople = async () => {
    const token = currentSessionToken()
    if (!isServerAuth() || !token) return
    const res = await adminPeople(token)
    if (res.ok) setServerPeople(Object.fromEntries(res.people.map((p) => [p.id, p])))
  }
  useEffect(() => {
    if (activeTab === 'drivers') void refreshServerPeople()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab])

  // New Promo Code Form state
  const [newPromoCode, setNewPromoCode] = useState('')
  const [newPromoDiscount, setNewPromoDiscount] = useState('10')
  const [newPromoType, setNewPromoType] = useState<'percent' | 'fixed'>('percent')
  const [newPromoMinOrder, setNewPromoMinOrder] = useState('10.00')
  const [newPromoDesc, setNewPromoDesc] = useState('')
  const [promoError, setPromoError] = useState('')

  /** When the menu was last reset on this device, while that can still be undone. */
  const [menuBackupAt, setMenuBackupAt] = useState(() => getMenuBackupTime())
  /** The day the daily Z report is opened for (Reports tab). Blank = today. */
  const [zReportDay, setZReportDay] = useState('')

  // Hours and banner being edited: new data must not replace them before Save.
  const settingsDirtyRef = useRef(false)
  const [settingsDirty, setSettingsDirtyState] = useState(false)
  const setSettingsDirty = (dirty: boolean) => {
    settingsDirtyRef.current = dirty
    setSettingsDirtyState(dirty)
  }
  const editStoreSettings = (change: (s: StoreSettings) => StoreSettings) => {
    setSettingsDirty(true)
    setStoreSettingsState(change)
  }

  // Current authenticated manager session
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(() => getCurrentUser())
  useEffect(() => {
    return subscribeAuth((u) => setCurrentUser(u))
  }, [])

  const [currentTime, setCurrentTime] = useState(new Date())
  const { supported: canFullscreen, isFullscreen, toggle: toggleFullScreen } = useFullscreen()
  const [kitchenPause, setKitchenPauseState] = useState<KitchenPauseState>(() => getKitchenPauseState())
  const [deliverySettings, setDeliverySettingsState] = useState<StoreDeliverySettings>(() => getDeliverySettings())

  // New web orders nobody has accepted yet — same alarm as the KDS and till.
  const [newOrderAlerts, setNewOrderAlerts] = useState<OnlineOrderAlert[]>([])
  const [isSoundSettingsOpen, setIsSoundSettingsOpen] = useState(false)
  // Occasional header actions live in one "More" menu so the header fits a phone.
  const [isHeaderMoreOpen, setIsHeaderMoreOpen] = useState(false)
  const headerMoreRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!isHeaderMoreOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsHeaderMoreOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [isHeaderMoreOpen])

  // PIN gate state
  const [adminPin, setAdminPin] = useState('')
  const [adminPinError, setAdminPinError] = useState<string | null>(null)

  useEffect(() => {
    const unsubAuth = subscribeAuth((u) => setUser(u))
    const unsubOrders = subscribeOrders((all) => setOrders(all))
    const unsubDrivers = subscribeDrivers((all) => setDrivers(all))
    const unsubPause = subscribeKitchenPause((kp) => setKitchenPauseState(kp))
    const unsubDeliverySettings = subscribeDeliverySettings((ds) => setDeliverySettingsState(ds))
    const unsubAudit = subscribeAuditLogs((logs) => setAuditLogs(logs))
    const unsubBlacklist = subscribeBlacklist((list) => setBlacklistEntries(list))
    const unsubMenu = subscribeMenu(() => {
      setProducts(getProducts())
      setExtras(getExtras())
      setSauces(getSauces())
      setPromos(getPromoCodes())
      if (!settingsDirtyRef.current) setStoreSettingsState(getStoreSettings())
    })
    const stopAlertWatcher = startOnlineOrderAlertWatcher()
    const unsubAlerts = subscribeOrderAlerts(setNewOrderAlerts)
    const unsubStock = subscribeStock(setStockOverrides)
    const timer = setInterval(() => setCurrentTime(new Date()), 1000)

    return () => {
      unsubAuth()
      unsubOrders()
      unsubDrivers()
      unsubPause()
      unsubDeliverySettings()
      unsubAudit()
      unsubBlacklist()
      unsubMenu()
      stopAlertWatcher()
      unsubAlerts()
      unsubStock()
      clearInterval(timer)
    }
  }, [])

  const actor = user?.name || 'Store Manager'

  const handleAcceptNewOrder = (orderId: string) => {
    if (!updateOrderStatus(orderId, 'accepted', { actor })) {
      alert('This order could not be accepted. Open it under Live Orders to see why.')
      return
    }
    dismissOrderAlert(orderId)
  }

  const handleAdminPinSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const res = await loginAdminConsoleVerified(adminPin)
    if (res.ok) {
      setAdminPin('')
      setAdminPinError(null)
    } else {
      setAdminPin('')
      setAdminPinError(res.message)
    }
  }

  const isAuthorized = hasRole(user, ADMIN_CONSOLE_ROLES)

  // Detailed business analytics for overview tab
  const analytics = useMemo(() => {
    return getDetailedBusinessAnalytics(orders, timeframe)
  }, [orders, timeframe])

  // Filter orders by timeframe for the Reports tab
  const timeframeOrders = useMemo(() => orders.filter((o) => !o.isTest && isInTimeframe(o, timeframe)), [orders, timeframe])
  const vatRegistered = isVatRegistered()

  // Comprehensive multi-dimensional report metrics
  const reportMetrics = useMemo(() => {
    // Takings are what was paid for — an unpaid web order is not revenue yet.
    const validOrders = timeframeOrders.filter(isPaidSale)
    // Same rule as the Z report: nothing was paid for a complimentary order, so it has no refund.
    const refundedOrders = timeframeOrders.filter(
      (o) => (o.payment.status === 'paid' || o.payment.status === 'refunded') && o.payment.method !== 'complimentary' && refundedPence(o) > 0,
    )

    // What the shop kept: refunds are already taken off here and in every split below.
    const grossRevenuePence = validOrders.reduce((acc, o) => acc + netPaid(o), 0)
    // From each product's VAT rate; tips are outside the scope of VAT.
    const vatPence = vatRegistered ? ordersVat(validOrders, refundedPence).vat : 0
    const netRevenuePence = grossRevenuePence - vatPence
    const totalDiscountsPence = validOrders.reduce((acc, o) => acc + (o.payment?.discount || 0), 0)
    const totalRefundsPence = refundedOrders.reduce((acc, o) => acc + refundedPence(o), 0)

    // Sales by Source Channel
    const sourceStats = {
      WEBSITE: { label: '🌐 Website Online Orders', count: 0, revenue: 0 },
      TILL: { label: '🖥️ Till Counter Sales', count: 0, revenue: 0 },
      PHONE: { label: '📞 Phone Orders', count: 0, revenue: 0 },
      STAFF: { label: '👤 Staff Counter Direct', count: 0, revenue: 0 },
    }
    validOrders.forEach((o) => {
      const src = o.source
      if (sourceStats[src]) {
        sourceStats[src].count++
        sourceStats[src].revenue += netPaid(o)
      } else {
        sourceStats.WEBSITE.count++
        sourceStats.WEBSITE.revenue += netPaid(o)
      }
    })

    // Sales by Payment Tender
    const tenders = tenderTotals(validOrders)
    const tenderStats = {
      card: { label: '💳 Card', ...tenders.card },
      cash: { label: '💵 Cash', ...tenders.cash },
      digital: { label: '📱 Apple / Google Pay & links', ...tenders.digital },
      ...(tenders.other.count > 0 ? { other: { label: '❔ Not recorded / no charge', ...tenders.other } } : {}),
    }

    // Product Sales Breakdown & Margins
    const productSalesMap: Record<string, { name: string; qty: number; revenue: number; cost: number }> = {}
    validOrders.forEach((o) => {
      o.lines.forEach((l) => {
        const prod = products.find((p) => p.id === l.productId || p.name === l.name)
        const unitCost = prod?.costPrice ?? Math.round(l.base * 0.32)
        const unitPrice = l.base
        const key = l.productId || l.name
        if (!productSalesMap[key]) {
          productSalesMap[key] = {
            name: l.name,
            qty: 0,
            revenue: 0,
            cost: 0,
          }
        }
        productSalesMap[key].qty += l.qty || 1
        productSalesMap[key].revenue += unitPrice * (l.qty || 1)
        productSalesMap[key].cost += unitCost * (l.qty || 1)
      })
    })
    const productProfitabilityList = Object.values(productSalesMap)
      .map((p) => {
        const profit = p.revenue - p.cost
        const marginPct = p.revenue > 0 ? Math.round((profit / p.revenue) * 100) : 0
        return { ...p, profit, marginPct }
      })
      .sort((a, b) => b.revenue - a.revenue)

    // Staff Performance
    const staffSalesMap: Record<string, { count: number; total: number }> = {}
    validOrders.forEach((o) => {
      const cashier =
        o.kitchenNotes?.match(/Cashier: ([^•\n]+)/)?.[1]?.trim() ||
        (o.source === 'WEBSITE' ? 'Online Storefront' : 'Counter Cashier')
      if (!staffSalesMap[cashier]) {
        staffSalesMap[cashier] = { count: 0, total: 0 }
      }
      staffSalesMap[cashier].count++
      staffSalesMap[cashier].total += netPaid(o)
    })
    const staffPerformanceList = Object.entries(staffSalesMap)
      .map(([name, data]) => ({
        name,
        ...data,
      }))
      .sort((a, b) => b.total - a.total)

    return {
      grossRevenuePence,
      netRevenuePence,
      vatPence,
      totalDiscountsPence,
      totalRefundsPence,
      sourceStats,
      tenderStats,
      productProfitabilityList,
      staffPerformanceList,
      validOrdersCount: validOrders.length,
      refundedOrders,
    }
  }, [timeframeOrders, products, vatRegistered])

  // 1-Click Comprehensive Financial & Channel CSV Exporter
  const handleExportComprehensiveReportCSV = () => {
    const headers = [
      'Order ID',
      'Source',
      'Date Time',
      'Customer',
      'Fulfilment',
      'Payment Tender',
      'Payment Status',
      'Total (£)',
      'Refunded (£)',
      ...(vatRegistered ? ['VAT (£)'] : []),
      'Discount (£)',
      'Status',
      'Items',
    ]

    const rows = timeframeOrders.map((o) => {
      const src = o.source
      const totalGbp = ((o.payment?.total || 0) / 100).toFixed(2)
      const vatGbp = ((isPaidSale(o) ? ordersVat([o], refundedPence).vat : 0) / 100).toFixed(2)
      const discGbp = ((o.payment?.discount || 0) / 100).toFixed(2)
      const itemsSummary = o.lines.map((l) => `${l.qty}x ${l.name}`).join('; ')

      return [
        `"${o.shortId}"`,
        `"${src}"`,
        `"${new Date(o.createdAt).toLocaleString()}"`,
        `"${o.customer.name.replace(/"/g, '""')}"`,
        `"${o.fulfilment}"`,
        `"${o.payment?.method || 'card'}"`,
        `"${o.payment?.status || ''}"`,
        totalGbp,
        (refundedPence(o) / 100).toFixed(2),
        ...(vatRegistered ? [vatGbp] : []),
        discGbp,
        `"${o.status}"`,
        `"${itemsSummary.replace(/"/g, '""')}"`,
      ].join(',')
    })

    const summarySection = [
      `"JUST SPUDS - EXECUTIVE REPORT (${timeframe.toUpperCase()})"`,
      `"Generated: ${new Date().toLocaleString()}"`,
      `"Takings after refunds: £${(reportMetrics.grossRevenuePence / 100).toFixed(2)}"`,
      ...Object.values(reportMetrics.tenderStats).map((s) => `"  ${s.label.replace(/^\S+ /, '')}: £${(s.amount / 100).toFixed(2)}"`),
      ...(vatRegistered
        ? [
            `"Takings without VAT: £${(reportMetrics.netRevenuePence / 100).toFixed(2)}"`,
            `"VAT (product rates): £${(reportMetrics.vatPence / 100).toFixed(2)}"`,
          ]
        : [`"Not VAT-registered"`]),
      `"Total Discounts: £${(reportMetrics.totalDiscountsPence / 100).toFixed(2)}"`,
      `"Refunds (already taken off): £${(reportMetrics.totalRefundsPence / 100).toFixed(2)}"`,
      '',
    ].join('\n')

    const csvContent = 'data:text/csv;charset=utf-8,' + encodeURIComponent(summarySection + headers.join(',') + '\n' + rows.join('\n'))
    const link = document.createElement('a')
    link.setAttribute('href', csvContent)
    link.setAttribute('download', `just_spuds_report_${timeframe}_${new Date().toISOString().slice(0, 10)}.csv`)
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
  }

  /** The count is back up, but somebody marked the item sold out by hand. */
  const offerBackOnSale = (prod: Product) => {
    if (window.confirm(`${prod.name} has stock again but is marked sold out. Put it back on sale?`)) toggleItemStock(prod.id, true)
  }

  const handleQuickAdjustStock = (productId: string, delta: number) => {
    const prod = products.find((p) => p.id === productId)
    if (!prod) return
    const current = typeof prod.stockQuantity === 'number' ? prod.stockQuantity : 45
    const next = Math.max(0, current + delta)
    if (!adjustProductStock(productId, next, actor, `Manual quick adjust (${delta > 0 ? '+' : ''}${delta})`)) return
    const stillOff = syncStockOverrideAfterCount(productId, next) === 'still_off'
    if (stillOff && current <= 0) offerBackOnSale(prod)
    setProducts(getProducts())
  }

  const lowStockProducts = useMemo(() => getLowStockProducts(), [products])

  // Filtered orders list
  const filteredOrders = useMemo(() => {
    return orders.filter((ord) => {
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase()
        const matchId = ord.shortId.toLowerCase().includes(q)
        const matchName = ord.customer.name.toLowerCase().includes(q)
        const matchPhone = ord.customer.phone.toLowerCase().includes(q)
        if (!matchId && !matchName && !matchPhone) return false
      }
      if (orderStatusFilter === 'new') {
        return ord.status === 'placed'
      }
      if (orderStatusFilter === 'active') {
        return !['delivered', 'collected', 'cancelled'].includes(ord.status)
      }
      if (orderStatusFilter === 'delivery') {
        return ord.fulfilment === 'delivery'
      }
      if (orderStatusFilter === 'pickup') {
        return ord.fulfilment === 'pickup'
      }
      if (orderStatusFilter === 'completed') {
        return ['delivered', 'collected'].includes(ord.status)
      }
      if (orderStatusFilter === 'cancelled') {
        return ord.status === 'cancelled'
      }
      return true
    })
  }, [orders, searchQuery, orderStatusFilter])

  // Filtered products list
  const filteredProducts = useMemo(() => {
    return products.filter((p) => {
      if (productCategoryFilter !== 'ALL' && p.category !== productCategoryFilter) {
        return false
      }
      if (productSearchQuery.trim()) {
        const q = productSearchQuery.toLowerCase()
        return p.name.toLowerCase().includes(q) || p.description.toLowerCase().includes(q)
      }
      return true
    })
  }, [products, productCategoryFilter, productSearchQuery])

  // Filtered CRM customers list
  const filteredCrmCustomers = useMemo(() => {
    if (!crmSearchQuery.trim()) return analytics.crmCustomers
    const q = crmSearchQuery.toLowerCase()
    return analytics.crmCustomers.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q) ||
        (c.postcode && c.postcode.toLowerCase().includes(q))
    )
  }, [analytics.crmCustomers, crmSearchQuery])

  const handleOpenZReport = (day = new Date()) => {
    const report = generateZReport(orders, day)
    setZReportData(report)
    setIsZReportOpen(true)
  }

  const handleRefundCancel = (orderId: string) => {
    const target = orders.find((o) => o.id === orderId)
    if (!target) return
    if (!canCancel(target)) {
      alert(target.status === 'out_for_delivery' ? OUT_WITH_DRIVER_HINT : 'This order is already finished.')
      return
    }
    const ask = cancelPrompt(target.shortId, getCancelRefund(target))
    if (!ask.ok) {
      alert(ask.text)
      return
    }
    const reason = window.prompt(ask.text, 'Customer requested cancellation')
    if (reason === null) return
    if (!reason.trim()) {
      alert('Not cancelled: type a reason first.')
      return
    }
    const res = cancelOrder(orderId, reason.trim(), { actor })
    // The message says what to give back, and whether a till recorded it.
    if (!res.ok || res.refund) alert(res.message)
  }

  const handleAdvanceStatus = (orderId: string) => {
    const target = orders.find((o) => o.id === orderId)
    const next = target && getNextStatus(target)
    if (!target || !next) return
    const blocker = getStatusChangeBlocker(target, next)
    if (blocker) {
      alert(blocker)
      return
    }
    let paidBy: 'cash' | 'driver_device' | undefined
    if (next === 'delivered' && target.payment.status.startsWith('pending') && target.payment.method !== 'complimentary') {
      const answer = window.prompt(
        `How did the customer pay the driver ${gbp(target.payment.total)} for #${target.shortId}? Type "cash" or "card".`,
        target.payment.method === 'cash' ? 'cash' : 'card',
      )
      if (answer === null) return
      const how = answer.trim().toLowerCase()
      if (how !== 'cash' && how !== 'card') {
        alert('Not changed: type "cash" or "card".')
        return
      }
      paidBy = how === 'cash' ? 'cash' : 'driver_device'
    }
    if (!updateOrderStatus(orderId, next, { actor, paidBy })) alert('Not saved. Refresh this page and try again.')
  }

  const handleStockToggle = (product: Product) => {
    if (!isProductSoldOut(product, stockOverrides)) {
      toggleItemStock(product.id, false)
      logAuditEvent(actor, 'menu.sold_out', product.name, 'marked sold out')
      return
    }
    if ((product.stockQuantity ?? 0) <= 0) {
      // "On sale" with nothing left would never sell out again, so ask for the new count.
      const answer = window.prompt(`${product.name}: the stock count is 0. How many do you have now?`, '')
      if (answer === null) return
      const qty = Number(answer.trim())
      if (!answer.trim() || !Number.isInteger(qty) || qty < 1) {
        alert('Not changed: type a whole number, 1 or more.')
        return
      }
      if (!adjustProductStock(product.id, qty, actor, 'Back on sale')) {
        alert('Not saved. This device may be out of storage.')
        return
      }
      setProducts(getProducts())
      syncStockOverrideAfterCount(product.id, qty)
    } else if (product.available === false) {
      // Put the item itself back on sale: a forced "on" would keep selling it after the count reaches 0.
      saveProduct({ ...(getProductById(product.id) ?? product), available: true })
      setProducts(getProducts())
    }
    toggleItemStock(product.id, true)
    logAuditEvent(actor, 'menu.sold_out', product.name, 'back on sale')
  }

  const handleSaveProduct = (prod: Product): boolean => {
    const before = getProductById(prod.id)
    if (!saveProduct(prod)) return false
    setProducts(getProducts())
    const after = getProductById(prod.id) ?? prod
    if (!before) {
      logAuditEvent(actor, 'menu.product_added', after.name, `price ${gbp(after.price)}, allergens: ${after.allergens?.join(', ') || 'not set'}`)
      return true
    }
    const changes = describeProductChanges(before, after)
    if (changes.length > 0) logAuditEvent(actor, 'menu.product_changed', after.name, changes.join(', '))
    const count = after.stockQuantity ?? 0
    if (count !== (before.stockQuantity ?? 0) && syncStockOverrideAfterCount(after.id, count) === 'still_off') offerBackOnSale(after)
    return true
  }

  const handleDeleteProduct = (productId: string, productName: string) => {
    if (window.confirm(`Are you sure you want to permanently delete "${productName}" from the menu?`)) {
      deleteProduct(productId)
      logAuditEvent(actor, 'menu.product_deleted', productName)
      setProducts(getProducts())
    }
  }

  const handleBatchAdjustPrices = (deltaPence: number) => {
    const label = deltaPence > 0 ? `+${gbp(deltaPence)}` : `-${gbp(Math.abs(deltaPence))}`
    if (window.confirm(`Adjust prices by ${label} across category "${productCategoryFilter}"?`)) {
      const count = batchAdjustCategoryPrices(productCategoryFilter, deltaPence)
      setProducts(getProducts())
      if (count > 0) logAuditEvent(actor, 'menu.prices_changed', productCategoryFilter === 'ALL' ? 'All categories' : productCategoryFilter, `${label} on ${count} items`)
      alert(count > 0 ? `✓ Updated prices on ${count} products!` : 'No prices were changed.')
    }
  }

  const handleSimulateRush = () => {
    if (
      !window.confirm(
        'This creates 2 TEST orders (1 delivery, 1 collection). They ring the alarm on every staff screen until accepted or declined. They do not count in the sales figures. Continue?',
      )
    )
      return
    injectSimulatedRushOrders()
  }

  const handleIssueCustomerVoucher = (custName: string) => {
    const promo = courtesyVoucher(custName)
    savePromoCode(promo)
    setPromos(getPromoCodes())
    logAuditEvent(actor, 'promo.added', promo.code, `${promoBenefit(promo)} for ${custName}`)
    void navigator.clipboard?.writeText(promo.code).catch(() => undefined)
    // prompt() so the code can be copied even where the clipboard is blocked.
    window.prompt(`£5 voucher for ${custName}, for orders over £10. It stops working after 30 days. It can be used more than once, so pause it under Promo Vouchers when it has been used.`, promo.code)
  }

  const onlineDriversCount = useMemo(() => drivers.filter((d) => d.isOnline).length, [drivers])
  const activeDeliveriesList = useMemo(
    () => orders.filter((o) => o.fulfilment === 'delivery' && !['delivered', 'cancelled', 'collected'].includes(o.status)),
    [orders]
  )

  const handleOpenAddDriver = () => {
    setEditingDriver(null)
    setDriverFormName('')
    setDriverFormEmail('')
    setDriverFormPhone('')
    setDriverFormVehicle('Electric Moped')
    setDriverFormReg('')
    setDriverFormPin('')
    setDriverFormError(null)
    setIsDriverModalOpen(true)
  }

  const handleOpenEditDriver = (driver: DriverProfile) => {
    setEditingDriver(driver)
    setDriverFormName(driver.name)
    setDriverFormEmail(driver.email)
    setDriverFormPhone(driver.phone)
    setDriverFormVehicle(driver.vehicleType)
    setDriverFormReg(driver.vehicleReg)
    setDriverFormPin('')
    setDriverFormError(null)
    setIsDriverModalOpen(true)
  }

  /** Which details changed, never the phone number or PIN itself. */
  const logDriverChange = (pinChanged: boolean) => {
    if (!editingDriver) return
    const changes = [
      driverFormName.trim() !== editingDriver.name && `name ${editingDriver.name} -> ${driverFormName.trim()}`,
      driverFormPhone.trim() !== editingDriver.phone && 'phone changed',
      driverFormEmail.trim() !== editingDriver.email && 'email changed',
      driverFormVehicle !== editingDriver.vehicleType && `vehicle ${editingDriver.vehicleType} -> ${driverFormVehicle}`,
      driverFormReg.trim().toUpperCase() !== editingDriver.vehicleReg && 'registration changed',
      pinChanged && 'PIN changed',
    ].filter(Boolean)
    if (changes.length > 0) logAuditEvent(actor, 'driver.changed', driverFormName.trim(), changes.join(', '))
  }

  const handleSaveDriverSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!driverFormName.trim() || !driverFormPhone.trim()) return
    const pin = driverFormPin.trim()
    if (isServerAuth()) {
      await saveDriverOnServer(pin)
      return
    }
    // PINs are hashed; a blank field on edit keeps the current one.
    if (pin || !editingDriver) {
      const check = validateNewPin(pin, editingDriver?.id, (p) => isPinTaken(p, editingDriver?.id))
      if (!check.ok) {
        setDriverFormError(check.message)
        return
      }
    }

    if (editingDriver) {
      updateDriverProfile({
        id: editingDriver.id,
        name: driverFormName.trim(),
        email: driverFormEmail.trim(),
        phone: driverFormPhone.trim(),
        vehicleType: driverFormVehicle,
        vehicleReg: driverFormReg.trim().toUpperCase(),
      })
      if (pin) setDriverPin(editingDriver.id, pin)
      logDriverChange(Boolean(pin))
    } else {
      createDriver({
        name: driverFormName.trim(),
        email: driverFormEmail.trim() || `${driverFormName.toLowerCase().replace(/\s+/g, '.')}@justspuds.uk`,
        phone: driverFormPhone.trim(),
        avatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80',
        vehicleType: driverFormVehicle,
        vehicleReg: driverFormReg.trim().toUpperCase() || 'AY24 SPD',
        status: 'ACTIVE',
        isOnline: false,
        pin,
      })
      logAuditEvent(actor, 'driver.added', driverFormName.trim())
    }
    setDrivers(getDrivers())
    setIsDriverModalOpen(false)
  }

  /**
   * With server sign-in a driver's account and PIN live on the server (the PIN
   * a manager sets is temporary: the driver picks their own at first sign-in);
   * the shared driver list keeps only the profile.
   */
  const saveDriverOnServer = async (pin: string) => {
    const token = currentSessionToken()
    if (!token) {
      setDriverFormError('Sign in again to manage drivers.')
      return
    }
    if (pin && !/^\d{4,8}$/.test(pin)) {
      setDriverFormError('PINs are 4 to 8 digits.')
      return
    }
    if (!editingDriver && !pin) {
      setDriverFormError('Set a temporary PIN for the new driver.')
      return
    }
    const id = editingDriver?.id || `usr-driver-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`
    const saved = await adminSavePerson(token, { id, kind: 'driver', name: driverFormName.trim(), email: driverFormEmail.trim() })
    if (!saved.ok) {
      setDriverFormError(saved.message)
      return
    }
    if (pin) {
      const set = await adminSetPin(token, id, pin)
      if (!set.ok) {
        setDriverFormError(set.message)
        if (!editingDriver) return
      }
    }
    const profile = {
      name: driverFormName.trim(),
      email: driverFormEmail.trim() || `${driverFormName.toLowerCase().replace(/\s+/g, '.')}@justspuds.uk`,
      phone: driverFormPhone.trim(),
      vehicleType: driverFormVehicle,
    }
    if (editingDriver) {
      updateDriverProfile({ id, ...profile, vehicleReg: driverFormReg.trim().toUpperCase() })
      logDriverChange(Boolean(pin))
    } else {
      createDriver({
        ...profile,
        id,
        avatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80',
        vehicleReg: driverFormReg.trim().toUpperCase() || 'AY24 SPD',
        status: 'ACTIVE',
        isOnline: false,
        pin: '',
      })
      logAuditEvent(actor, 'driver.added', driverFormName.trim())
    }
    setDrivers(getDrivers())
    void refreshServerPeople()
    setIsDriverModalOpen(false)
  }

  const handleToggleDriverStatus = async (driverId: string, currentStatus: DriverProfile['status']) => {
    const nextStatus: DriverProfile['status'] = currentStatus === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE'
    if (isServerAuth()) {
      const token = currentSessionToken()
      const res = token ? await adminSavePerson(token, { id: driverId, kind: 'driver', active: nextStatus === 'ACTIVE' }) : null
      if (!res?.ok) {
        window.alert(res?.message || 'Sign in again to manage drivers.')
        return
      }
    }
    updateDriverProfile({ id: driverId, status: nextStatus })
    logAuditEvent(actor, 'driver.status', drivers.find((d) => d.id === driverId)?.name || driverId, nextStatus === 'ACTIVE' ? 'active again' : 'suspended')
    setDrivers(getDrivers())
  }

  const handleAddPromo = (e: React.FormEvent) => {
    e.preventDefault()
    const result = readPromoForm({ code: newPromoCode, type: newPromoType, discount: newPromoDiscount, minOrder: newPromoMinOrder, description: newPromoDesc })
    if (!result.ok) return setPromoError(result.message)
    setPromoError('')
    const { promo } = result
    const existing = promos.find((p) => p.code.toUpperCase() === promo.code)
    if (existing && !window.confirm(`${promo.code} already exists (${promoBenefit(existing)}). Replace it with ${promoBenefit(promo)}?`)) return

    savePromoCode(promo)
    logAuditEvent(actor, existing ? 'promo.changed' : 'promo.added', promo.code, `${existing ? `${promoBenefit(existing)} -> ` : ''}${promoBenefit(promo)}, minimum order ${gbp(promo.minOrderPence || 0)}`)
    setNewPromoCode('')
    setNewPromoDesc('')
    setPromos(getPromoCodes())
  }

  const handleTogglePromo = (promo: PromoCode) => {
    savePromoCode({ ...promo, active: !promo.active })
    logAuditEvent(actor, promo.active ? 'promo.paused' : 'promo.resumed', promo.code)
    setPromos(getPromoCodes())
  }

  const handleDeletePromo = (code: string) => {
    if (window.confirm(`Delete voucher code "${code}"?`)) {
      deletePromoCode(code)
      logAuditEvent(actor, 'promo.deleted', code)
      setPromos(getPromoCodes())
    }
  }

  const handleSaveSettings = (e: React.FormEvent) => {
    e.preventDefault()
    const { weeklyHours, announcementBanner } = storeSettings
    const badDay = Object.entries(weeklyHours || {}).find(([, d]) => !d.isClosed && (!d.openTime || !d.closeTime))
    if (badDay) {
      alert(`${badDay[0]}: fill in both the opening and the closing time, or tick Closed.`)
      return
    }
    // Only what this form edits. The rest (phone, VAT number, categories) may have changed elsewhere since.
    const saved = getStoreSettings()
    const banner = { ...saved.announcementBanner, text: announcementBanner.text.trim(), enabled: announcementBanner.enabled }
    const changes = [
      ...describeHoursChanges(saved.weeklyHours, weeklyHours),
      ...(banner.text !== saved.announcementBanner.text ? [`banner text "${banner.text}"`] : []),
      ...(banner.enabled !== saved.announcementBanner.enabled ? [`banner switched ${banner.enabled ? 'on' : 'off'}`] : []),
    ]
    // Cleared first, so the saved settings fill the form again.
    setSettingsDirty(false)
    saveStoreSettings({ ...saved, weeklyHours, announcementBanner: banner })
    setStoreSettingsState(getStoreSettings())
    if (changes.length > 0) logAuditEvent(actor, 'store.hours_and_banner', 'Website and till', changes.join(', '))
    alert(changes.length > 0 ? '✓ Saved.' : 'Nothing changed.')
  }

  const handleDiscardSettings = () => {
    setSettingsDirty(false)
    setStoreSettingsState(getStoreSettings())
  }

  const refreshMenu = () => {
    setProducts(getProducts())
    setExtras(getExtras())
    setSauces(getSauces())
    setMenuBackupAt(getMenuBackupTime())
  }

  const handleResetAllMenu = () => {
    const typed = window.prompt(
      'This deletes products, toppings and sauces you added, and puts all prices, photos and allergens back to the original list, on the website and every till.\n\nStock counts, vouchers, opening hours and shop details stay.\n\nType RESET to continue:',
      '',
    )
    if (typed === null) return
    if (typed.trim().toUpperCase() !== 'RESET') {
      alert('Nothing was changed.')
      return
    }
    const replaced = resetMenuToDefaults()
    refreshMenu()
    if (replaced === null) {
      alert('The menu could not be reset. This device may be out of storage.')
      return
    }
    logAuditEvent(actor, 'menu.reset', 'Whole menu', `${replaced} products replaced by the original list`)
  }

  const handleUndoReset = () => {
    if (!window.confirm('Bring back the menu as it was before the reset? Menu changes made since then are lost.')) return
    const ok = restoreMenuBackup()
    refreshMenu()
    if (ok) logAuditEvent(actor, 'menu.reset_undone', 'Whole menu')
    else alert('The old menu could not be brought back.')
  }

  const longRangeNote = (timeframe === '30days' || timeframe === 'all') && (
    <p className="font-body text-xs text-white/60">
      These figures cover the orders kept on this device. A busy device clears its oldest finished orders; the closed tills under Reports are always kept.
    </p>
  )

  /** One list for the phone picker and the button row, so no section can be missing from either. */
  const tabs: { id: AdminTab; icon: string; label: string; badge?: string; tone?: string }[] = [
    { id: 'golive', icon: '🚀', label: 'Go-Live' },
    { id: 'overview', icon: '📊', label: 'Overview' },
    { id: 'reports', icon: '📈', label: 'Reports & Sales' },
    { id: 'inventory', icon: '📦', label: 'Stock & Inventory', badge: lowStockProducts.length ? `${lowStockProducts.length} low` : '', tone: 'bg-rose-500 text-white' },
    {
      id: 'orders',
      icon: '📋',
      label: 'Live Orders',
      badge: newOrderAlerts.length ? `${newOrderAlerts.length} new` : analytics.activeCount ? String(analytics.activeCount) : '',
      tone: newOrderAlerts.length ? 'bg-rose-500 text-white animate-pulse' : 'bg-[#D9A430] text-ink',
    },
    { id: 'products', icon: '🥔', label: 'Product Studio', badge: String(products.length), tone: 'bg-black/30 text-white' },
    { id: 'toppings', icon: '🧀', label: 'Toppings & Sauces' },
    { id: 'promos', icon: '🎟️', label: 'Promo Vouchers' },
    { id: 'crm', icon: '👥', label: 'Customer CRM' },
    { id: 'delivery', icon: '⚙️', label: 'Store & Delivery Ops' },
    { id: 'drivers', icon: '🚚', label: 'Drivers & Fleet', badge: onlineDriversCount ? `${onlineDriversCount} online` : '', tone: 'bg-emerald-500 text-ink' },
    { id: 'staff', icon: '👨‍🍳', label: 'Staff Accounts' },
    { id: 'audit', icon: '🛡️', label: 'Audit Trail' },
  ]

  if (!isAuthorized) {
    return (
      <div className="relative min-h-screen bg-portal-dark text-slate-100 flex flex-col items-center justify-center p-4 overflow-hidden">
        {/* Dynamic High-Tech Portal Ambient Engine */}
        <FixedAmbientBackdrop variant="portal" />
        <div className="pointer-events-none absolute h-[500px] w-[500px] rounded-full bg-gradient-to-tr from-[#D9A430]/20 via-emerald-500/10 to-transparent blur-[120px]" />

        <div className="relative z-10 mb-6 flex items-center gap-3">
          <Link
            to="/"
            className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/5 px-4 py-2 font-body text-xs font-bold text-white hover:bg-white/15 transition backdrop-blur-md"
          >
            <span>←</span>
            <span>Customer Website</span>
          </Link>
          <Link
            to="/staff"
            className="inline-flex items-center gap-1.5 rounded-full border border-[#F5C044]/40 bg-[#F5C044]/10 px-4 py-2 font-body text-xs font-bold text-[#F7CC63] hover:bg-[#F5C044] hover:text-ink transition backdrop-blur-md"
          >
            <span>👨‍🍳</span>
            <span>Staff KDS</span>
          </Link>
        </div>

        <div className="relative z-10 w-full max-w-sm rounded-3xl border border-[#F5C044]/40 bg-[#0E291E]/90 backdrop-blur-xl p-8 shadow-2xl text-center ring-1 ring-[#F5C044]/20">
          <div className="mx-auto mb-4 grid h-16 w-16 place-items-center rounded-2xl bg-[#F5C044] text-3xl text-ink shadow-glow">
            🔒
          </div>
          <h1 className="display text-2xl text-white font-bold">Admin Management Gate</h1>
          
          {user && !hasRole(user, ADMIN_CONSOLE_ROLES) && user.role !== 'CUSTOMER' ? (
            <p className="rounded-xl border border-[#F5C044]/40 bg-[#0A1F17]/40 p-2.5 font-body text-xs text-[#F7CC63] mt-2 mb-4 text-left">
              ⚠️ <strong>Restricted Account:</strong> Non-admin staff accounts do not have permission to view revenue, audit logs, or edit menu pricing. Only the Store Admin / Owner PIN can unlock this console.
            </p>
          ) : (
            <p className="font-body text-xs text-white/60 mt-1 mb-6">
              Enter Store Admin / Owner PIN to unlock sales, menu and staff controls.
            </p>
          )}

          <form onSubmit={handleAdminPinSubmit} className="space-y-4">
            <PinInput
              maxLength={8}
              value={adminPin}
              onChange={(e) => setAdminPin(e.target.value)}
              placeholder="••••"
              autoFocus
              className="w-full rounded-2xl border border-white/20 bg-white/10 px-4 py-3 text-center font-mono text-3xl tracking-[0.5em] text-white focus:border-[#F5C044] focus:outline-none"
            />

            <div className="grid grid-cols-3 gap-2 pt-2">
              {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((num) => (
                <button
                  key={num}
                  type="button"
                  onClick={() => setAdminPin((prev) => (prev.length < 8 ? prev + num : prev))}
                  className="rounded-xl border border-white/10 bg-white/5 py-3 font-mono text-lg font-bold text-white hover:bg-white/15 active:scale-95"
                >
                  {num}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setAdminPin('')}
                className="rounded-xl border border-red-500/20 bg-red-950/20 py-3 font-body text-xs font-bold text-red-400 hover:bg-red-900/40"
              >
                Clear
              </button>
              <button
                type="button"
                onClick={() => setAdminPin((prev) => (prev.length < 8 ? prev + '0' : prev))}
                className="rounded-xl border border-white/10 bg-white/5 py-3 font-mono text-lg font-bold text-white hover:bg-white/15"
              >
                0
              </button>
              <button
                type="button"
                onClick={() => setAdminPin((prev) => prev.slice(0, -1))}
                className="rounded-xl border border-white/10 bg-white/5 py-3 font-body text-xs font-bold text-white hover:bg-white/15"
              >
                ⌫
              </button>
            </div>

            {adminPinError && (
              <p className="rounded-xl bg-red-950/50 border border-red-500/40 p-2.5 font-body text-xs text-red-300">
                {adminPinError}
              </p>
            )}

            <button
              type="submit"
              className="w-full rounded-full bg-[#F5C044] py-3.5 font-body text-xs font-black uppercase tracking-wider text-ink shadow-glow hover:bg-[#F7CC63] transition"
            >
              Authenticate as Admin →
            </button>
          </form>

          <p className="mt-6 text-[11px] text-white/40">
            Supervisors, managers and the owner only &bull; Kitchen screen: <Link to="/staff" className="text-[#F7CC63] underline">/staff</Link>
          </p>
        </div>
      </div>
    )
  }

  return (
    // overflow-x-clip (not overflow-hidden) so sticky table headers keep working.
    <div className="relative min-h-screen bg-portal-dark text-slate-100 pb-20 pt-3 sm:pt-6 overflow-x-clip">
      {/* High-Tech Terminal Ambient Backdrop */}
      <FixedAmbientBackdrop variant="portal" />
      <div className="relative z-10 mx-auto max-w-[1700px] px-3 sm:px-6">

        {/* TOP EXECUTIVE BAR */}
        <div className="flex flex-col 2xl:flex-row 2xl:items-center justify-between gap-3 border-b border-white/10 pb-4 mb-5 sm:mb-6">
          <div className="flex min-w-0 items-center gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-[#F5C044] text-xl text-ink shadow-glow sm:h-12 sm:w-12 sm:text-2xl">
              🥔
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="display text-lg sm:text-2xl text-white font-bold tracking-wide">
                  <span className="hidden sm:inline">JUST SPUDS &bull; </span>ADMIN
                </h1>
                <span className="rounded-full bg-[#F5C044]/20 border border-[#F5C044]/40 px-2.5 py-0.5 text-[10px] font-black uppercase text-[#F7CC63]">
                  {(user?.role || 'SUPER ADMIN').replace(/_/g, ' ')}
                </span>
              </div>
              <p className="truncate font-body text-xs text-white/60">
                <span className="hidden sm:inline">Aylesbury Market Square Flagship &bull; </span>Signed in: <strong>{user?.name}</strong>
              </p>
            </div>
          </div>

          {/* Quick Actions — everyday ones visible, the rest under "More" */}
          <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 [&>*]:shrink-0">
            <div className="hidden sm:block rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 font-mono text-xs font-bold text-[#F7CC63]">
              🕒 {currentTime.toLocaleTimeString()}
            </div>

            <SyncStatusPill />

            {kitchenPause.isPaused ? (
              <button
                type="button"
                onClick={resumeKitchenOrders}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-1.5 font-body text-xs font-black uppercase tracking-wider text-ink shadow hover:bg-emerald-400 transition animate-pulse"
              >
                <span>▶️ Resume Live Orders</span>
              </button>
            ) : (
              (() => {
                // Today's configured hours (Store Ops), not the legacy single open/close pair.
                const h = getConfiguredHours(currentTime)
                const fmt = (d: number) => `${String(Math.floor(d)).padStart(2, '0')}:${String(Math.round((d % 1) * 60)).padStart(2, '0')}`
                const now = currentTime.getHours() + currentTime.getMinutes() / 60
                const open = !h.isClosed && now >= h.openHour && now < h.closeHour
                return (
                  <span
                    className={cx(
                      'inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-bold',
                      open ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400' : 'border-white/15 bg-white/5 text-white/60',
                    )}
                  >
                    <span className={cx('h-2 w-2 rounded-full', open ? 'bg-emerald-400 animate-pulse' : 'bg-white/40')} />
                    {h.isClosed ? 'Closed today' : `${open ? 'Open' : 'Closed'} · ${fmt(h.openHour)}–${fmt(h.closeHour)}`}
                  </span>
                )
              })()
            )}

            {/* Online Ordering Launch Toggle — confirmed and audited: one tap opens or shuts the whole website. */}
            <button
              type="button"
              onClick={() => {
                const nextState = !deliverySettings.isOnlineOrderingEnabled
                const question = nextState
                  ? 'Switch online ordering ON? Customers will be able to place real orders from the website straight away.'
                  : 'Switch online ordering OFF? The website stops taking new orders immediately (orders already placed are not affected).'
                if (!window.confirm(question)) return
                saveDeliverySettings({ isOnlineOrderingEnabled: nextState })
                logAuditEvent(user?.name || 'Admin', 'store.online_ordering', 'Website', nextState ? 'switched ON' : 'switched OFF')
              }}
              className={cx(
                'inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 font-body text-xs font-black uppercase tracking-wider transition shadow',
                deliverySettings.isOnlineOrderingEnabled
                  ? 'bg-emerald-500 text-ink hover:bg-emerald-400'
                  : 'bg-[#D9A430]/20 text-[#F7CC63] border border-[#F5C044]/50 hover:bg-[#D9A430]/30'
              )}
              title="Turn online ordering (delivery & pick-up) on or off for the whole website"
              aria-pressed={deliverySettings.isOnlineOrderingEnabled}
            >
              <span>{deliverySettings.isOnlineOrderingEnabled ? '🟢 Online Orders: ON' : '⏸️ Online Orders: OFF'}</span>
            </button>

            <button
              type="button"
              onClick={() => handleOpenZReport()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#F5C044] px-3 py-1.5 font-body text-xs font-black uppercase tracking-wider text-ink shadow hover:bg-[#F7CC63] transition"
            >
              <span>🧾</span>
              <span>Z-Report</span>
            </button>

            <Link
              to="/pos"
              className="hidden 2xl:inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3 py-1.5 font-body text-xs font-black text-ink shadow hover:bg-emerald-400 transition"
              title="Open Counter Till with Cash Drawer"
            >
              <span>🥔</span>
              <span>Till</span>
            </Link>

            <Link
              to="/staff"
              className="hidden 2xl:inline-flex items-center gap-1.5 rounded-xl border border-[#F5C044]/40 bg-[#F5C044]/10 px-3 py-1.5 font-body text-xs font-bold text-[#F7CC63] hover:bg-[#F5C044] hover:text-ink transition"
            >
              <span>👨‍🍳</span>
              <span>KDS</span>
            </Link>

            <InstallAppButton />
            <FullscreenButton />

            {/* Manager Session & Quick Lock */}
            {currentUser && (
              <div className="flex items-center gap-2 pl-1 border-l border-white/10">
                <div className="hidden 2xl:block text-right leading-tight">
                  <p className="font-body text-xs font-bold text-white truncate max-w-[120px]">{currentUser.name}</p>
                  <p className="font-body text-[10px] text-[#F5C044] font-semibold">{currentUser.role.replace('_', ' ')}</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    logout()
                    window.location.href = '/login?tab=admin'
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-red-500/40 bg-red-500/15 px-2.5 py-1.5 font-body text-xs font-bold text-red-300 hover:bg-red-500 hover:text-white transition shadow-sm"
                  title="Lock Admin Console & Sign Out"
                >
                  <span aria-hidden>🔒</span>
                  <span>Lock</span>
                </button>
              </div>
            )}

            <div>
              <button
                ref={headerMoreRef}
                type="button"
                onClick={() => setIsHeaderMoreOpen((v) => !v)}
                className={cx(
                  'inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 font-body text-xs font-bold transition',
                  isHeaderMoreOpen ? 'border-[#F5C044] bg-[#F5C044] text-ink' : 'border-white/20 bg-white/5 text-white hover:bg-white/15',
                )}
                aria-haspopup="menu"
                aria-expanded={isHeaderMoreOpen}
              >
                <span aria-hidden>☰</span>
                <span>More</span>
              </button>
              {isHeaderMoreOpen && (
                <MenuPopover anchorRef={headerMoreRef} onClose={() => setIsHeaderMoreOpen(false)} label="Admin tools">
                    {(
                      [
                        { icon: '🥔', label: 'Counter till', to: '/pos', className: '2xl:hidden' },
                        { icon: '👨‍🍳', label: 'Kitchen display', to: '/staff', className: '2xl:hidden' },
                        { icon: '⚡', label: 'Send 2 test orders', hint: 'Practise the alarm and printer', run: handleSimulateRush },
                        { icon: '🔔', label: 'Alert sound', hint: 'Choose, upload or test the alarm', run: () => setIsSoundSettingsOpen(true) },
                        { icon: '📥', label: 'Export ledger (CSV)', hint: 'Every order in this browser', run: () => exportOrdersCSV(orders) },
                        { icon: '🔒', label: 'Lock console', hint: 'Sign out and return to PIN screen', run: () => { logout(); window.location.href = '/login?tab=admin' } },
                        ...(canFullscreen ? [{ icon: isFullscreen ? '🗗' : '⛶', label: isFullscreen ? 'Exit full screen' : 'Full screen', run: toggleFullScreen }] : []),
                      ] as { icon: string; label: string; hint?: string; to?: string; className?: string; run?: () => void }[]
                    ).map((item) =>
                      item.to ? (
                        <Link
                          key={item.label}
                          role="menuitem"
                          to={item.to}
                          className={cx('flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-bold text-white hover:bg-white/10', item.className)}
                        >
                          <span aria-hidden>{item.icon}</span>
                          {item.label}
                        </Link>
                      ) : (
                        <button
                          key={item.label}
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setIsHeaderMoreOpen(false)
                            item.run?.()
                          }}
                          className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-white hover:bg-white/10"
                        >
                          <span aria-hidden>{item.icon}</span>
                          <span className="min-w-0">
                            <span className="block text-sm font-bold">{item.label}</span>
                            {item.hint && <span className="block text-[11px] text-white/50">{item.hint}</span>}
                          </span>
                        </button>
                      ),
                    )}
                </MenuPopover>
              )}
            </div>
          </div>
        </div>

        {/* NEW ONLINE ORDERS WAITING FOR ACCEPTANCE */}
        {newOrderAlerts.length > 0 && (
          <div className="mb-6 rounded-2xl border-2 border-rose-500/70 bg-gradient-to-r from-rose-950/70 via-[#0E291E] to-[#0E291E] p-4 shadow-2xl animate-alarm">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="grid h-11 w-11 place-items-center rounded-2xl bg-rose-500 text-2xl shadow-glow animate-bell">🔔</span>
                <div>
                  <p className="font-body text-sm font-black text-white">
                    {newOrderAlerts.length} new online order{newOrderAlerts.length > 1 ? 's' : ''} waiting to be accepted
                  </p>
                  <p className="font-body text-[11px] text-rose-200/90">The alarm rings on every staff screen until each one is accepted, declined or silenced.</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Link to="/staff" className="rounded-xl bg-[#F5C044] px-3.5 py-2 font-body text-xs font-black text-ink shadow hover:bg-[#F7CC63]">
                  👨‍🍳 Open KDS
                </Link>
                <button
                  type="button"
                  onClick={() => newOrderAlerts.forEach((a) => dismissOrderAlert(a.orderId))}
                  className="rounded-xl border border-white/20 bg-white/5 px-3 py-2 font-body text-xs font-bold text-white/70 hover:bg-white/15 hover:text-white"
                  title="Stops the alarm; the orders stay in the kitchen queue"
                >
                  🔕 Silence all
                </button>
              </div>
            </div>
            <ul className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {newOrderAlerts
                .slice()
                .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime())
                .map((a) => (
                  <li key={a.orderId} className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-black/40 px-3 py-2">
                    <div className="min-w-0">
                      <p className="truncate font-body text-xs font-bold text-white">
                        <span className="font-mono text-[#F7CC63]">#{a.shortId}</span> &bull; {a.customerName} &bull; {gbp(a.total)}
                        {a.fulfilment && <span className="ml-1 text-white/50">{a.fulfilment === 'delivery' ? '🛵' : '🛍️'}</span>}
                      </p>
                      <p className="truncate font-body text-[11px] text-white/50">{a.itemsSummary}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleAcceptNewOrder(a.orderId)}
                      className="shrink-0 rounded-lg bg-emerald-500 px-3 py-1.5 font-body text-[11px] font-black text-ink hover:bg-emerald-400"
                    >
                      ✓ Accept
                    </button>
                  </li>
                ))}
            </ul>
          </div>
        )}

        {/* PRIMARY NAVIGATION TABS */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4 mb-6">
          {/* Phones: one native picker instead of 13 buttons wrapping over 7 rows. */}
          <label className="block w-full md:hidden">
            <span className="mb-1 block text-[10px] font-black uppercase tracking-wider text-white/50">Section</span>
            <select
              value={activeTab}
              onChange={(e) => setActiveTab(e.target.value as AdminTab)}
              className="w-full rounded-xl border border-[#F5C044]/40 bg-[#0E291E] px-3 py-2.5 font-body text-sm font-bold text-white focus:border-[#F5C044] focus:outline-none"
            >
              {tabs.map((t) => (
                <option key={t.id} value={t.id}>
                  {`${t.icon} ${t.label}${t.badge ? ` (${t.badge})` : ''}`}
                </option>
              ))}
            </select>
          </label>
          <div className="hidden md:flex flex-wrap items-center gap-2">
            {tabs.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={cx(
                  'rounded-xl px-4 py-2 font-body text-xs font-bold transition flex items-center gap-1.5',
                  activeTab === t.id ? 'bg-[#F5C044] text-ink font-black shadow-glow' : 'text-white/70 hover:text-white bg-white/5'
                )}
              >
                <span>{t.icon}</span>
                <span>{t.label}</span>
                {t.badge && <span className={cx('rounded-full px-1.5 text-[10px] font-black', t.tone)}>{t.badge}</span>}
              </button>
            ))}
          </div>

          {(activeTab === 'overview' || activeTab === 'reports') && (
            <div className="no-scrollbar flex max-w-full items-center gap-1 overflow-x-auto rounded-2xl border border-white/10 bg-white/5 p-1 sm:gap-1.5 [&>button]:shrink-0">
              {(
                [
                  { key: 'today', label: 'Today' },
                  { key: 'yesterday', label: 'Yesterday' },
                  { key: '7days', label: '7 Days' },
                  { key: '30days', label: '30 Days' },
                  { key: 'all', label: 'All' },
                ] as const
              ).map((t) => (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setTimeframe(t.key)}
                  className={cx(
                    'rounded-xl px-3 py-1.5 font-body text-xs font-bold transition',
                    timeframe === t.key
                      ? 'bg-[#F5C044] text-ink font-black shadow'
                      : 'text-white/60 hover:text-white'
                  )}
                >
                  {t.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {activeTab === 'golive' && (
          <GoLivePanel user={user} onGoTo={(tab) => setActiveTab(tab)} onSimulateRush={handleSimulateRush} />
        )}

        {/* ============================================================== */}
        {/* TAB 1: EXECUTIVE OVERVIEW                                      */}
        {/* ============================================================== */}
        {activeTab === 'overview' && (
          <div className="space-y-8">
            <OpenTillsNow onOpenReports={() => setActiveTab('reports')} />
            {longRangeNote}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3.5">
              <div className="rounded-3xl border border-[#F5C044]/30 bg-gradient-to-br from-[#0A1F17]/20 via-[#0E291E] to-[#0E291E] p-5 shadow-lg">
                <span className="font-body text-[10px] font-bold uppercase tracking-wider text-[#F7CC63]/80">
                  Gross Revenue
                </span>
                <p className="display text-3xl text-[#F5C044] font-bold mt-1">
                  {gbp(analytics.grossRevenue)}
                </p>
                <div className="mt-2 flex items-center justify-between text-[10px] text-white/60">
                  <span title="Estimate: takings less ~32% food cost">Est. net: {gbp(analytics.estimatedNetProfit)}</span>
                  <span className="text-emerald-400 font-bold">{analytics.grossRevenue > 0 ? `~${analytics.grossMarginPercent}% margin` : ''}</span>
                </div>
              </div>

              <div className="rounded-3xl border border-white/10 bg-white/5 p-5 shadow-lg">
                <span className="font-body text-[10px] font-bold uppercase tracking-wider text-white/50">
                  Completed Orders
                </span>
                <p className="display text-3xl text-white font-bold mt-1">
                  {analytics.completedCount}
                </p>
                <div className="mt-2 flex items-center gap-2 text-[10px]">
                  <span className="text-[#F7CC63] font-bold">🛵 {analytics.deliveryPercent}% Del.</span>
                  <span className="text-slate-400">&bull;</span>
                  <span className="text-emerald-400 font-bold">🛍️ {analytics.pickupPercent}% Pick.</span>
                </div>
              </div>

              <div className="rounded-3xl border border-white/10 bg-white/5 p-5 shadow-lg">
                <span className="font-body text-[10px] font-bold uppercase tracking-wider text-white/50">
                  Avg Order Value (AOV)
                </span>
                <p className="display text-3xl text-white font-bold mt-1">
                  {analytics.completedCount > 0 ? gbp(analytics.aovPence) : '—'}
                </p>
                <span className="text-[10px] text-white/60 font-semibold mt-2 block">
                  {analytics.completedCount > 0 ? `Across ${analytics.completedCount} completed order${analytics.completedCount === 1 ? '' : 's'}` : 'No completed orders yet'}
                </span>
              </div>

              <div className="rounded-3xl border border-white/10 bg-white/5 p-5 shadow-lg">
                <span className="font-body text-[10px] font-bold uppercase tracking-wider text-white/50">
                  Avg Prep Time
                </span>
                <p className="display text-3xl text-[#F7CC63] font-bold mt-1">
                  {analytics.avgPrepTimeMins === null ? '—' : `${analytics.avgPrepTimeMins}m`}
                </p>
                <span
                  className={cx(
                    'text-[10px] font-semibold mt-2 block',
                    analytics.avgPrepTimeMins === null ? 'text-white/50' : analytics.avgPrepTimeMins <= 18 ? 'text-emerald-400' : 'text-rose-400',
                  )}
                >
                  {analytics.avgPrepTimeMins === null
                    ? 'Placed → ready, once orders complete'
                    : analytics.avgPrepTimeMins <= 18
                    ? '✓ Within the 18-min target'
                    : '⚠ Over the 18-min target'}
                </span>
              </div>

              <div className="rounded-3xl border border-white/10 bg-white/5 p-5 shadow-lg">
                <span className="font-body text-[10px] font-bold uppercase tracking-wider text-white/50">
                  Staff Tip Pool
                </span>
                <p className="display text-3xl text-emerald-400 font-bold mt-1">
                  {gbp(analytics.tipsTotal)}
                </p>
                <span className="text-[10px] text-white/60 font-semibold mt-2 block">
                  100% to Kitchen &amp; Drivers
                </span>
              </div>

              <div className="rounded-3xl border border-emerald-500/30 bg-gradient-to-br from-emerald-950/30 via-[#0E291E] to-[#0E291E] p-5 shadow-lg">
                <span className="font-body text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                  Aggregator Savings
                </span>
                <p className="display text-3xl text-emerald-400 font-bold mt-1">
                  {gbp(analytics.aggregatorSavingsPence)}
                </p>
                <span className="text-[10px] text-emerald-300/80 font-semibold mt-2 block">
                  Kept in-house (0% commission)
                </span>
              </div>
            </div>

            {/* CHARTS */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-7 rounded-3xl border border-white/10 bg-white/5 p-4 sm:p-6 shadow-xl space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="display text-lg text-white font-bold">
                      Hourly Rush-Hour Heatmap
                    </h2>
                    <p className="font-body text-xs text-white/60">
                      Order volume across operating hours ({storeSettings.openTime} – {storeSettings.closeTime})
                    </p>
                  </div>
                  {(() => {
                    const busiest = analytics.hourlyRush.reduce((best, s) => (s.count > best.count ? s : best), analytics.hourlyRush[0])
                    return busiest && busiest.count > 0 ? (
                      <span className="text-[10px] text-[#F5C044] font-bold">● Busiest: {busiest.label} ({busiest.count} order{busiest.count === 1 ? '' : 's'})</span>
                    ) : (
                      <span className="text-[10px] text-white/40 font-bold">No orders in this period yet</span>
                    )
                  })()}
                </div>

                <div className="pt-4">
                  <div className="grid grid-cols-12 gap-2 h-44 items-end border-b border-white/10 pb-2">
                    {analytics.hourlyRush.map((slot) => {
                      const maxCount = Math.max(...analytics.hourlyRush.map((s) => s.count), 1)
                      const heightPercent = slot.count === 0 ? 3 : Math.max(12, Math.round((slot.count / maxCount) * 100))
                      const isPeak = slot.count > 0 && slot.count === maxCount

                      return (
                        <div key={slot.hour} className="flex flex-col items-center h-full justify-end group">
                          <span className="text-[9px] font-mono text-white/70 opacity-0 group-hover:opacity-100 transition mb-1 font-bold">
                            {slot.count}
                          </span>
                          <div
                            style={{ height: `${heightPercent}%` }}
                            className={cx(
                              'w-full rounded-t-xl transition-all duration-500 group-hover:brightness-125 cursor-pointer relative',
                              isPeak ? 'bg-gradient-to-t from-[#D9A430] to-[#F7CC63] shadow-glow' : 'bg-white/20'
                            )}
                            title={`${slot.label}: ${slot.count} orders (${gbp(slot.revenue)})`}
                          />
                        </div>
                      )
                    })}
                  </div>
                  <div className="grid grid-cols-12 gap-2 pt-2 text-center text-[9px] font-mono text-white/50">
                    {analytics.hourlyRush.map((slot) => (
                      <span key={slot.hour} className="truncate">
                        {slot.label}
                      </span>
                    ))}
                  </div>
                </div>
              </div>

              <div className="lg:col-span-5 rounded-3xl border border-white/10 bg-white/5 p-4 sm:p-6 shadow-xl space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="display text-lg text-white font-bold">
                    7-Day Revenue Trend
                  </h2>
                  <span className="text-xs font-mono font-bold text-[#F5C044]">
                    {gbp(analytics.dailyRevenue.reduce((s, d) => s + d.revenue, 0))}
                  </span>
                </div>

                <div className="pt-4 space-y-3">
                  {analytics.dailyRevenue.every((d) => d.revenue === 0) && (
                    <p className="text-[11px] text-white/40">No takings recorded in the last 7 days.</p>
                  )}
                  {analytics.dailyRevenue.map((day) => {
                    const maxRev = Math.max(...analytics.dailyRevenue.map((d) => d.revenue), 1)
                    const barPercent = Math.round((day.revenue / maxRev) * 100)
                    return (
                      <div key={day.date} className="flex items-center gap-3 text-xs">
                        <span className="font-mono text-[11px] text-white/60 w-16 shrink-0">
                          {day.label}
                        </span>
                        <div className="flex-1 h-3 rounded-full bg-white/10 overflow-hidden">
                          <div
                            style={{ width: `${barPercent}%` }}
                            className="h-full rounded-full bg-gradient-to-r from-[#D9A430] to-[#F7CC63] transition-all duration-700"
                          />
                        </div>
                        <span className="font-mono font-bold text-white text-[11px] w-16 text-right shrink-0">
                          {gbp(day.revenue)}
                        </span>
                      </div>
                    )
                  })}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ============================================================== */}
        {/* TAB: COMPREHENSIVE REPORTS & FINANCIAL AUDIT                  */}
        {/* ============================================================== */}
        {activeTab === 'reports' && (
          <div className="space-y-6">
            {/* Header & Export Bar */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-[#0E291E]/60 p-5 rounded-3xl border border-white/10 shadow-xl backdrop-blur-md">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-2xl">📈</span>
                  <h2 className="display text-xl text-white font-black tracking-wide">
                    Executive Sales &amp; Commercial Financial Report
                  </h2>
                </div>
                <p className="font-body text-xs text-white/60 mt-1">
                  Paid orders from the website, till and phone, after refunds.{vatRegistered ? ' VAT is worked out from each product’s rate.' : ''}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-2 font-body text-xs font-bold text-white/70">
                  Z report for
                  <input
                    type="date"
                    value={zReportDay}
                    onChange={(e) => setZReportDay(e.target.value)}
                    className="rounded-xl border border-white/20 bg-[#163829] px-3 py-2.5 font-mono text-xs text-white [color-scheme:dark] focus:border-[#F5C044] focus:outline-none"
                  />
                </label>
                <button
                  type="button"
                  onClick={() => handleOpenZReport(zReportDay ? new Date(`${zReportDay}T12:00:00`) : new Date())}
                  className="rounded-xl border border-[#F5C044]/50 bg-[#F5C044]/10 px-4 py-2.5 font-body text-xs font-bold text-[#F7CC63] hover:bg-[#F5C044]/25"
                >
                  🧾 {zReportDay ? 'Open' : 'Open today'}
                </button>
                <button
                  type="button"
                  onClick={handleExportComprehensiveReportCSV}
                  className="rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-600 px-5 py-3 font-body text-xs font-black text-slate-950 hover:brightness-110 shadow-lg shadow-emerald-500/20 transition flex items-center gap-2"
                >
                  <span>📥</span>
                  <span>Export Financial Report (CSV)</span>
                </button>
              </div>
            </div>

            {longRangeNote}

            {/* Financial Overview KPI Cards */}
            <div className={cx('grid grid-cols-2 gap-3', vatRegistered ? 'md:grid-cols-3 lg:grid-cols-6' : 'lg:grid-cols-4')}>
              <div className="rounded-2xl border border-white/10 bg-[#0E291E]/80 p-4">
                <div className="font-body text-[11px] font-bold uppercase tracking-wider text-white/50">Takings</div>
                <div className="font-mono text-2xl font-black text-white mt-1">{gbp(reportMetrics.grossRevenuePence)}</div>
                <div className="font-body text-[10px] text-white/40 mt-0.5">{reportMetrics.validOrdersCount} paid orders, after refunds{vatRegistered ? '' : '. Not VAT-registered'}</div>
              </div>

              {vatRegistered && (
              <>
              <div className="rounded-2xl border border-white/10 bg-[#0E291E]/80 p-4">
                <div className="font-body text-[11px] font-bold uppercase tracking-wider text-white/50">Net Sales (Ex VAT)</div>
                <div className="font-mono text-2xl font-black text-[#F5C044] mt-1">{gbp(reportMetrics.netRevenuePence)}</div>
                <div className="font-body text-[10px] text-white/40 mt-0.5">Excluding Tax</div>
              </div>

              <div className="rounded-2xl border border-white/10 bg-[#0E291E]/80 p-4">
                <div className="font-body text-[11px] font-bold uppercase tracking-wider text-white/50">VAT (product rates)</div>
                <div className="font-mono text-2xl font-black text-teal-400 mt-1">{gbp(reportMetrics.vatPence)}</div>
                <div className="font-body text-[10px] text-white/40 mt-0.5">From each product’s rate</div>
              </div>
              </>
              )}

              <div className="rounded-2xl border border-white/10 bg-[#0E291E]/80 p-4">
                <div className="font-body text-[11px] font-bold uppercase tracking-wider text-white/50">Discounts &amp; Promos</div>
                <div className="font-mono text-2xl font-black text-purple-400 mt-1">{gbp(reportMetrics.totalDiscountsPence)}</div>
                <div className="font-body text-[10px] text-white/40 mt-0.5">Vouchers &amp; Overrides</div>
              </div>

              <div className="rounded-2xl border border-white/10 bg-[#0E291E]/80 p-4">
                <div className="font-body text-[11px] font-bold uppercase tracking-wider text-white/50">Total Refunds</div>
                <div className="font-mono text-2xl font-black text-rose-400 mt-1">{gbp(reportMetrics.totalRefundsPence)}</div>
                <div className="font-body text-[10px] text-white/40 mt-0.5">{reportMetrics.refundedOrders.length} refunded, already taken off</div>
              </div>

              <div className="rounded-2xl border border-white/10 bg-[#0E291E]/80 p-4">
                <div className="font-body text-[11px] font-bold uppercase tracking-wider text-white/50">Avg Order Value</div>
                <div className="font-mono text-2xl font-black text-cyan-400 mt-1">
                  {gbp(reportMetrics.validOrdersCount > 0 ? Math.round(reportMetrics.grossRevenuePence / reportMetrics.validOrdersCount) : 0)}
                </div>
                <div className="font-body text-[10px] text-white/40 mt-0.5">Per Transaction</div>
              </div>
            </div>

            {/* Middle Grid: Channel Performance & Tender Distribution */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Sales by Source Channel */}
              <div className="rounded-3xl border border-white/10 bg-[#0E291E]/70 p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="font-body text-sm font-black text-white uppercase tracking-wider flex items-center gap-2">
                    <span>📡</span> Sales by Channel / Source
                  </h3>
                  <span className="font-body text-xs text-white/50">One Central Core</span>
                </div>

                <div className="space-y-3">
                  {Object.entries(reportMetrics.sourceStats).map(([srcKey, data]) => {
                    const pct = reportMetrics.grossRevenuePence > 0 ? Math.round((data.revenue / reportMetrics.grossRevenuePence) * 100) : 0
                    return (
                      <div key={srcKey} className="p-3.5 rounded-2xl bg-white/5 border border-white/5 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="font-body text-xs font-bold text-white">{data.label}</span>
                          <div className="text-right">
                            <span className="font-mono text-sm font-black text-[#F5C044]">{gbp(data.revenue)}</span>
                            <span className="font-body text-[11px] text-white/50 ml-2">({data.count} orders • {pct}%)</span>
                          </div>
                        </div>
                        <div className="h-2 w-full bg-white/10 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-gradient-to-r from-[#D9A430] to-[#F7CC63] rounded-full transition-all duration-500"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>

              {/* How it was paid: the lines add up to the takings */}
              <div className="rounded-3xl border border-white/10 bg-[#0E291E]/70 p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="font-body text-sm font-black text-white uppercase tracking-wider flex items-center gap-2">
                    <span>💳</span> Payment Tender Reconciliation
                  </h3>
                  <span className="font-body text-xs text-white/50">Till &amp; Web Combined</span>
                </div>

                <div className="space-y-3">
                  {Object.entries(reportMetrics.tenderStats).map(([tenderKey, data]) => {
                    const pct = reportMetrics.grossRevenuePence > 0 ? Math.round((data.amount / reportMetrics.grossRevenuePence) * 100) : 0
                    return (
                      <div key={tenderKey} className="p-3.5 rounded-2xl bg-white/5 border border-white/5 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="font-body text-xs font-bold text-white">{data.label}</span>
                          <div className="text-right">
                            <span className="font-mono text-sm font-black text-emerald-400">{gbp(data.amount)}</span>
                            <span className="font-body text-[11px] text-white/50 ml-2">({data.count} orders • {pct}%)</span>
                          </div>
                        </div>
                        <div className="h-2 w-full bg-white/10 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-gradient-to-r from-emerald-500 to-teal-400 rounded-full transition-all duration-500"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            </div>

            {/* Product Profitability & Performance Table */}
            <div className="rounded-3xl border border-white/10 bg-[#0E291E]/70 p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-body text-sm font-black text-white uppercase tracking-wider flex items-center gap-2">
                    <span>🥔</span> Product Margin &amp; Profitability Performance
                  </h3>
                  <p className="font-body text-xs text-white/50 mt-0.5">
                    Breakdown of items sold, gross sales, estimated food costs, and gross operating profit.
                  </p>
                </div>
                <span className="font-mono text-xs font-bold text-white/60 bg-white/5 px-3 py-1 rounded-xl border border-white/10">
                  {reportMetrics.productProfitabilityList.length} unique products sold
                </span>
              </div>

              {reportMetrics.productProfitabilityList.length === 0 ? (
                <div className="text-center py-10 font-body text-sm text-white/50 bg-white/5 rounded-2xl border border-white/5">
                  No product sales recorded for this timeframe.
                </div>
              ) : (
                <div className="overflow-x-auto rounded-2xl border border-white/10">
                  <table className="w-full text-left font-body text-xs">
                    <thead className="bg-white/5 text-[11px] font-black uppercase tracking-wider text-white/60 border-b border-white/10">
                      <tr>
                        <th className="p-3">Product Name</th>
                        <th className="p-3 text-center">Qty Sold</th>
                        <th className="p-3 text-right">Revenue</th>
                        <th className="p-3 text-right">Est. Food Cost</th>
                        <th className="p-3 text-right">Gross Profit</th>
                        <th className="p-3 text-right">Margin %</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5 text-white/90">
                      {reportMetrics.productProfitabilityList.map((p, idx) => (
                        <tr key={idx} className="hover:bg-white/5 transition">
                          <td className="p-3 font-bold text-white">{p.name}</td>
                          <td className="p-3 text-center font-mono font-bold">{p.qty}</td>
                          <td className="p-3 text-right font-mono font-bold text-[#F5C044]">{gbp(p.revenue)}</td>
                          <td className="p-3 text-right font-mono text-white/60">{gbp(p.cost)}</td>
                          <td className="p-3 text-right font-mono font-black text-emerald-400">{gbp(p.profit)}</td>
                          <td className="p-3 text-right font-mono">
                            <span className={cx(
                              'px-2 py-0.5 rounded-full text-[10px] font-black',
                              p.marginPct >= 65 ? 'bg-emerald-500/20 text-emerald-300' :
                              p.marginPct >= 50 ? 'bg-[#D9A430]/20 text-[#F7CC63]' :
                              'bg-rose-500/20 text-rose-300'
                            )}>
                              {p.marginPct}%
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Bottom Grid: Staff Performance & Refund Void Log */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Staff Cashier Performance */}
              <div className="rounded-3xl border border-white/10 bg-[#0E291E]/70 p-5 space-y-4">
                <h3 className="font-body text-sm font-black text-white uppercase tracking-wider flex items-center gap-2">
                  <span>👨‍🍳</span> Cashier &amp; Staff Terminal Activity
                </h3>
                <div className="overflow-x-auto rounded-2xl border border-white/10">
                  <table className="w-full text-left font-body text-xs">
                    <thead className="bg-white/5 text-[11px] font-black uppercase tracking-wider text-white/60 border-b border-white/10">
                      <tr>
                        <th className="p-3">Staff Member / Terminal</th>
                        <th className="p-3 text-center">Transactions</th>
                        <th className="p-3 text-right">Total Rung Up</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5 text-white/90">
                      {reportMetrics.staffPerformanceList.map((s, idx) => (
                        <tr key={idx} className="hover:bg-white/5 transition">
                          <td className="p-3 font-bold text-white">{s.name}</td>
                          <td className="p-3 text-center font-mono font-bold">{s.count}</td>
                          <td className="p-3 text-right font-mono font-black text-[#F5C044]">{gbp(s.total)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Refund & Void Audit Trail */}
              <div className="rounded-3xl border border-white/10 bg-[#0E291E]/70 p-5 space-y-4">
                <h3 className="font-body text-sm font-black text-white uppercase tracking-wider flex items-center gap-2">
                  <span>🛡️</span> Refunds
                </h3>
                {reportMetrics.refundedOrders.length === 0 ? (
                  <div className="text-center py-8 font-body text-xs text-white/50 bg-white/5 rounded-2xl border border-white/5">
                    No refunds in this period.
                  </div>
                ) : (
                  <div className="overflow-x-auto rounded-2xl border border-white/10 max-h-60 overflow-y-auto">
                    <table className="w-full text-left font-body text-xs">
                      <thead className="bg-white/5 text-[11px] font-black uppercase tracking-wider text-white/60 border-b border-white/10 sticky top-0">
                        <tr>
                          <th className="p-2.5">Order ID</th>
                          <th className="p-2.5">Customer</th>
                          <th className="p-2.5">Refunded</th>
                          <th className="p-2.5">Reason</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/5 text-white/90">
                        {reportMetrics.refundedOrders.map((o) => (
                          <tr key={o.id} className="hover:bg-white/5 transition">
                            <td className="p-2.5 font-mono font-bold text-rose-400">{o.shortId}</td>
                            <td className="p-2.5 font-bold text-white">{o.customer.name}</td>
                            <td className="p-2.5 font-mono font-black text-rose-400">{gbp(refundedPence(o))}{refundedPence(o) < o.payment.total && <span className="font-normal text-white/50"> of {gbp(o.payment.total)}</span>}</td>
                            <td className="p-2.5 text-[11px] text-white/60">{o.payment.refunds?.map((r) => `${r.reason} (${r.staff}${r.tillShiftId ? '' : ', not on a till'})`).join('; ') || o.cancellation?.reason || o.payment.manualAdjustment?.reason || '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>

            <TillShiftHistory />
          </div>
        )}

        {/* ============================================================== */}
        {/* TAB: CENTRAL STOCK & UNIFIED INVENTORY                        */}
        {/* ============================================================== */}
        {activeTab === 'inventory' && (
          <div className="space-y-6">
            {/* Header with Search and Actions */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-[#0E291E]/60 p-5 rounded-3xl border border-white/10 shadow-xl backdrop-blur-md">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-2xl">📦</span>
                  <h2 className="display text-xl text-white font-black tracking-wide">
                    Central Stock &amp; Unified Inventory
                  </h2>
                </div>
                <p className="font-body text-xs text-white/60 mt-1">
                  Single source of truth for physical till &amp; website. Live stock deductions, barcode lookup, cost price, and channel visibility.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setEditingProduct(null)
                    setIsProductModalOpen(true)
                  }}
                  className="rounded-2xl bg-[#F5C044] px-4 py-2.5 font-body text-xs font-black text-slate-950 hover:bg-[#F7CC63] shadow-lg shadow-[#F5C044]/20 transition flex items-center gap-2"
                >
                  <span>➕</span>
                  <span>Add New Product</span>
                </button>
              </div>
            </div>

            {/* Inventory KPI Summary Cards */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div className="rounded-2xl border border-white/10 bg-[#0E291E]/80 p-4">
                <div className="font-body text-[11px] font-bold uppercase tracking-wider text-white/50">Total Catalog Items</div>
                <div className="font-mono text-2xl font-black text-white mt-1">{products.length}</div>
                <div className="font-body text-[10px] text-white/40 mt-0.5">Dishes, Sides &amp; Drinks</div>
              </div>

              <div className="rounded-2xl border border-white/10 bg-[#0E291E]/80 p-4">
                <div className="font-body text-[11px] font-bold uppercase tracking-wider text-white/50">Total Stock On Hand</div>
                <div className="font-mono text-2xl font-black text-teal-400 mt-1">
                  {products.reduce((acc, p) => acc + (p.stockQuantity ?? 45), 0)} units
                </div>
                <div className="font-body text-[10px] text-white/40 mt-0.5">Across All Categories</div>
              </div>

              <div className="rounded-2xl border border-white/10 bg-[#0E291E]/80 p-4">
                <div className="font-body text-[11px] font-bold uppercase tracking-wider text-white/50">Low-Stock Warnings</div>
                <div className="font-mono text-2xl font-black text-[#F5C044] mt-1">{lowStockProducts.length}</div>
                <div className="font-body text-[10px] text-white/40 mt-0.5">Below Minimum Threshold</div>
              </div>

              <div className="rounded-2xl border border-white/10 bg-[#0E291E]/80 p-4">
                <div className="font-body text-[11px] font-bold uppercase tracking-wider text-white/50">Out of Stock (OOS)</div>
                <div className="font-mono text-2xl font-black text-rose-400 mt-1">
                  {products.filter((p) => (p.stockQuantity ?? 45) <= 0).length}
                </div>
                <div className="font-body text-[10px] text-white/40 mt-0.5">Blocked From Checkout</div>
              </div>
            </div>

            {/* Filter bar */}
            <div className="flex flex-col md:flex-row items-center justify-between gap-3 bg-white/5 p-4 rounded-2xl border border-white/10">
              <div className="flex flex-1 w-full md:w-auto items-center gap-2">
                <span className="text-white/40 text-sm">🔍</span>
                <input
                  type="text"
                  placeholder="Search by product name, category, or barcode / SKU..."
                  value={inventorySearch}
                  onChange={(e) => setInventorySearch(e.target.value)}
                  className="w-full rounded-xl bg-white/5 border border-white/10 px-3 py-2 font-body text-xs text-white placeholder-white/40 focus:outline-none focus:border-[#F5C044]"
                />
              </div>

              <div className="flex items-center gap-2 overflow-x-auto w-full md:w-auto pb-1 md:pb-0">
                <button
                  type="button"
                  onClick={() => setInventoryCategoryFilter('ALL')}
                  className={cx(
                    'px-3 py-1.5 rounded-xl font-body text-xs font-bold transition shrink-0',
                    inventoryCategoryFilter === 'ALL' ? 'bg-[#F5C044] text-slate-950 font-black' : 'bg-white/5 text-white/70 hover:text-white'
                  )}
                >
                  All Categories
                </button>
                {activeCategories.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setInventoryCategoryFilter(c.id)}
                    className={cx(
                      'px-3 py-1.5 rounded-xl font-body text-xs font-bold transition shrink-0',
                      inventoryCategoryFilter === c.id ? 'bg-[#F5C044] text-slate-950 font-black' : 'bg-white/5 text-white/70 hover:text-white'
                    )}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Central Inventory Table */}
            <div className="rounded-3xl border border-white/10 bg-[#0E291E]/70 p-5 space-y-4">
              <div className="overflow-x-auto rounded-2xl border border-white/10">
                <table className="w-full text-left font-body text-xs">
                  <thead className="bg-white/5 text-[11px] font-black uppercase tracking-wider text-white/60 border-b border-white/10">
                    <tr>
                      <th className="p-3">Barcode / SKU</th>
                      <th className="p-3">Product Name</th>
                      <th className="p-3">Category</th>
                      <th className="p-3 text-right">Retail Price</th>
                      <th className="p-3 text-right">Cost Price</th>
                      <th className="p-3 text-center">Channel Visibility</th>
                      <th className="p-3 text-center">Live Stock Qty</th>
                      <th className="p-3 text-center">Threshold</th>
                      <th className="p-3 text-center">On sale</th>
                      <th className="p-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5 text-white/90">
                    {products
                      .filter((p) => {
                        if (inventoryCategoryFilter !== 'ALL' && p.category !== inventoryCategoryFilter) return false
                        if (inventorySearch.trim()) {
                          const q = inventorySearch.toLowerCase()
                          const matchName = p.name.toLowerCase().includes(q)
                          const matchCategory = p.category.toLowerCase().includes(q)
                          const matchBarcode = p.barcode?.toLowerCase().includes(q)
                          return matchName || matchCategory || matchBarcode
                        }
                        return true
                      })
                      .map((p) => {
                        const stock = p.stockQuantity ?? 45
                        const threshold = p.lowStockThreshold ?? 10
                        const isLow = stock <= threshold && stock > 0
                        const isOos = stock <= 0
                        const channel = p.channelVisibility || 'all'
                        const soldOut = isProductSoldOut(p, stockOverrides)

                        return (
                          <tr key={p.id} className="hover:bg-white/5 transition">
                            <td className="p-3 font-mono font-bold text-white/60">
                              {p.barcode ? (
                                <span className="px-2 py-0.5 rounded bg-white/10 text-white font-mono text-[10px]">
                                  {p.barcode}
                                </span>
                              ) : (
                                <span className="text-white/30 text-[11px]">—</span>
                              )}
                            </td>
                            <td className="p-3 font-bold text-white">
                              <div className="flex items-center gap-2">
                                <span className="truncate max-w-[180px]">{p.name}</span>
                                {isOos && (
                                  <span className="px-1.5 py-0.2 rounded bg-rose-500/20 text-rose-300 font-black text-[9px] border border-rose-500/30">
                                    OOS
                                  </span>
                                )}
                                {isLow && (
                                  <span className="px-1.5 py-0.2 rounded bg-[#D9A430]/20 text-[#F7CC63] font-black text-[9px] border border-[#D9A430]/30">
                                    LOW
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="p-3 text-white/60 capitalize">{p.category}</td>
                            <td className="p-3 text-right font-mono font-bold text-[#F5C044]">
                              {gbp(p.price)}
                              {hasSeparateStorePrice(p) && (
                                <span className="block text-[10px] font-bold text-cyan-300" title="What the till charges">till {gbp(sellPrice(p, 'store'))}</span>
                              )}
                            </td>
                            <td className="p-3 text-right font-mono text-white/50">{gbp(p.costPrice ?? Math.round(p.price * 0.32))}</td>
                            <td className="p-3 text-center">
                              <span className={cx(
                                'px-2 py-0.5 rounded-full text-[10px] font-black',
                                channel === 'all' ? 'bg-emerald-500/20 text-emerald-300' :
                                channel === 'in_store_only' ? 'bg-[#D9A430]/20 text-[#F7CC63]' :
                                'bg-cyan-500/20 text-cyan-300'
                              )}>
                                {channel === 'all' ? '🌐 Till & Web' : channel === 'in_store_only' ? '🏪 In-Store Only' : '💻 Online Only'}
                              </span>
                            </td>
                            <td className="p-3 text-center">
                              <div className="flex items-center justify-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleQuickAdjustStock(p.id, -5)}
                                  className="h-6 w-6 rounded bg-white/10 font-mono text-[10px] font-black text-white hover:bg-rose-500 hover:text-white transition"
                                  title="Reduce stock by 5"
                                >
                                  -5
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleQuickAdjustStock(p.id, -1)}
                                  className="h-6 w-6 rounded bg-white/10 font-mono text-xs font-bold text-white hover:bg-rose-500 hover:text-white transition"
                                  title="Reduce stock by 1"
                                >
                                  -1
                                </button>
                                <span className={cx(
                                  'font-mono font-black text-sm px-2 min-w-[2.5rem] text-center',
                                  isOos ? 'text-rose-400' : isLow ? 'text-[#F5C044]' : 'text-emerald-400'
                                )}>
                                  {stock}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleQuickAdjustStock(p.id, 1)}
                                  className="h-6 w-6 rounded bg-white/10 font-mono text-xs font-bold text-white hover:bg-emerald-500 hover:text-white transition"
                                  title="Increase stock by 1"
                                >
                                  +1
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleQuickAdjustStock(p.id, 5)}
                                  className="h-6 w-6 rounded bg-white/10 font-mono text-[10px] font-black text-white hover:bg-emerald-500 hover:text-white transition"
                                  title="Increase stock by 5"
                                >
                                  +5
                                </button>
                              </div>
                            </td>
                            <td className="p-3 text-center font-mono text-white/50 text-[11px]">&le; {threshold}</td>
                            <td className="p-3 text-center">
                              <button
                                type="button"
                                onClick={() => handleStockToggle(p)}
                                className={cx(
                                  'px-2 py-0.5 rounded-full text-[10px] font-black transition',
                                  soldOut ? 'bg-rose-500/20 text-rose-400 hover:bg-rose-500/30' : 'bg-emerald-500/20 text-emerald-400 hover:bg-emerald-500/30'
                                )}
                              >
                                {soldOut ? 'Sold out' : 'On sale'}
                              </button>
                            </td>
                            <td className="p-3 text-right">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingProduct(p)
                                  setIsProductModalOpen(true)
                                }}
                                className="px-2.5 py-1 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold transition"
                              >
                                ✏️ Edit
                              </button>
                            </td>
                          </tr>
                        )
                      })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* ============================================================== */}
        {/* TAB 2: LIVE ORDERS STREAM                                      */}
        {/* ============================================================== */}
        {activeTab === 'orders' && (
          <AdminLiveOrders
            allOrders={orders}
            orderStatusFilter={orderStatusFilter}
            setOrderStatusFilter={setOrderStatusFilter}
            searchQuery={searchQuery}
            setSearchQuery={setSearchQuery}
            filteredOrders={filteredOrders}
            exportOrdersCSV={exportOrdersCSV}
            handleAdvanceStatus={handleAdvanceStatus}
            setPrintingOrder={setPrintingOrder}
            handleRefundCancel={handleRefundCancel}
            setFixingOrder={setFixingOrder}
            setIsCreateManualOrderOpen={setIsCreateManualOrderOpen}
          />
        )}

        {/* ============================================================== */}
        {/* TAB 3: PRODUCT STUDIO (FULL CRUD & BATCH PRICE ADJUSTER)       */}
        {/* ============================================================== */}
        {activeTab === 'products' && (
          <div className="space-y-6">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div>
                <h2 className="display text-xl text-white font-bold">
                  Menu &amp; Product Management Studio (Full CRUD)
                </h2>
                <p className="font-body text-xs text-white/60">
                  Add new dishes, batch adjust prices, update photos, edit dietary tags, or delete items.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={handleResetAllMenu}
                  className="rounded-xl border border-white/20 bg-white/5 px-3 py-2 font-body text-xs font-bold text-white hover:bg-white/10"
                >
                  🔄 Reset to original menu
                </button>
                {menuBackupAt && (
                  <button
                    type="button"
                    onClick={handleUndoReset}
                    className="rounded-xl border border-[#F5C044]/50 bg-[#F5C044]/10 px-3 py-2 font-body text-xs font-bold text-[#F7CC63] hover:bg-[#F5C044]/25"
                  >
                    ↩ Undo reset of {new Date(menuBackupAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setEditingProduct(null)
                    setIsProductModalOpen(true)
                  }}
                  className="rounded-xl bg-[#F5C044] px-4 py-2 font-body text-xs font-black uppercase tracking-wider text-ink shadow-glow hover:bg-[#F7CC63] transition flex items-center gap-1.5"
                >
                  <span>➕</span>
                  <span>Add New Menu Item</span>
                </button>
              </div>
            </div>

            {/* Quick Batch Price Adjuster Banner */}
            <div className="rounded-2xl border border-[#F5C044]/30 bg-[#0A1F17]/20 p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <span className="text-lg">🏷️</span>
                <div>
                  <p className="font-body text-xs font-bold text-[#F7CC63]">
                    Quick Batch Price Adjuster ({productCategoryFilter} items)
                  </p>
                  <p className="text-[11px] text-white/60">
                    Quickly shift prices up or down for inflation, promotions, or ingredient cost changes.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleBatchAdjustPrices(50)}
                  className="rounded-xl border border-emerald-500/40 bg-emerald-950/40 px-3 py-1.5 font-mono text-xs font-bold text-emerald-300 hover:bg-emerald-500 hover:text-slate-950 transition"
                >
                  +£0.50
                </button>
                <button
                  type="button"
                  onClick={() => handleBatchAdjustPrices(-50)}
                  className="rounded-xl border border-red-500/40 bg-red-950/40 px-3 py-1.5 font-mono text-xs font-bold text-red-300 hover:bg-red-500 hover:text-white transition"
                >
                  -£0.50
                </button>
                <button
                  type="button"
                  onClick={() => handleBatchAdjustPrices(100)}
                  className="rounded-xl border border-emerald-500/40 bg-emerald-950/40 px-3 py-1.5 font-mono text-xs font-bold text-emerald-300 hover:bg-emerald-500 hover:text-slate-950 transition"
                >
                  +£1.00
                </button>
                <button
                  type="button"
                  onClick={() => handleBatchAdjustPrices(-100)}
                  className="rounded-xl border border-red-500/40 bg-red-950/40 px-3 py-1.5 font-mono text-xs font-bold text-red-300 hover:bg-red-500 hover:text-white transition"
                >
                  -£1.00
                </button>
              </div>
            </div>

            {/* Category & Search Filter */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setProductCategoryFilter('ALL')}
                  className={cx(
                    'rounded-xl px-3 py-1.5 font-body text-xs font-bold transition',
                    productCategoryFilter === 'ALL'
                      ? 'bg-[#F5C044] text-ink font-black shadow'
                      : 'bg-white/5 text-white/70 hover:text-white'
                  )}
                >
                  All Categories
                </button>
                {activeCategories.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setProductCategoryFilter(c.id)}
                    className={cx(
                      'rounded-xl px-3 py-1.5 font-body text-xs font-bold transition',
                      productCategoryFilter === c.id
                        ? 'bg-[#F5C044] text-ink font-black shadow'
                        : 'bg-white/5 text-white/70 hover:text-white'
                    )}
                  >
                    {c.label}
                  </button>
                ))}
              </div>

              <input
                type="text"
                value={productSearchQuery}
                onChange={(e) => setProductSearchQuery(e.target.value)}
                placeholder="Search products by title or description..."
                className="rounded-2xl border border-white/20 bg-white/10 px-4 py-2 font-body text-xs text-white placeholder:text-white/40 focus:border-[#F5C044] focus:outline-none w-full sm:w-72"
              />
            </div>

            {/* Products Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
              {filteredProducts.map((product) => {
                const isOutOfStock = isProductSoldOut(product, stockOverrides)
                return (
                  <div
                    key={product.id}
                    className={cx(
                      'rounded-3xl border p-5 flex flex-col justify-between gap-4 transition-all',
                      isOutOfStock
                        ? 'border-red-500/40 bg-red-950/20 shadow-lg'
                        : 'border-white/10 bg-white/5 hover:border-white/20'
                    )}
                  >
                    <div className="space-y-3">
                      <div className="aspect-[4/3] w-full rounded-2xl overflow-hidden bg-black/30 relative">
                        <SmartImage src={product.image} alt={product.name} className="h-full w-full" cover />
                        <span className="absolute top-2.5 right-2.5 rounded-full bg-[#F5C044] px-2.5 py-0.5 font-mono text-xs font-black text-ink shadow">
                          {gbp(product.price)}
                        </span>
                        {hasSeparateStorePrice(product) && (
                          <span className="absolute top-2.5 left-2.5 rounded-full bg-cyan-500 px-2.5 py-0.5 font-mono text-[10px] font-black text-slate-950 shadow" title="What the till charges">
                            till {gbp(sellPrice(product, 'store'))}
                          </span>
                        )}
                        {product.vegetarian && (
                          <span className="absolute bottom-2.5 left-2.5 rounded-lg bg-emerald-950/80 border border-emerald-400/40 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                            🌱 Veg
                          </span>
                        )}
                      </div>

                      <div>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-[#F5C044]">
                          {product.category}
                        </span>
                        <h3 className="font-body text-sm font-bold text-white mt-0.5">{product.name}</h3>
                        <p className="font-body text-[11px] text-white/60 line-clamp-2 mt-1">
                          {product.description}
                        </p>
                      </div>
                    </div>

                    <div className="space-y-2 pt-2 border-t border-white/10">
                      {/* Stock 86'ing Button */}
                      <button
                        type="button"
                        onClick={() => handleStockToggle(product)}
                        className={cx(
                          'w-full rounded-xl py-2 font-body text-[11px] font-black uppercase tracking-wider transition shadow',
                          isOutOfStock ? 'bg-red-500 text-white' : 'bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 hover:bg-emerald-500 hover:text-slate-950'
                        )}
                      >
                        {isOutOfStock ? '🔴 86’d (Sold Out)' : '🟢 In Stock'}
                      </button>

                      {/* Edit & Delete Action Row */}
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingProduct(product)
                            setIsProductModalOpen(true)
                          }}
                          className="rounded-xl border border-white/20 bg-white/5 py-1.5 font-body text-xs font-bold text-[#F7CC63] hover:bg-white/15 transition"
                        >
                          ✏️ Edit Item
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteProduct(product.id, product.name)}
                          className="rounded-xl border border-red-500/30 bg-red-950/20 py-1.5 font-body text-xs font-bold text-red-400 hover:bg-red-900/40 transition"
                        >
                          🗑️ Delete
                        </button>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {/* ============================================================== */}
        {/* TAB 4: EXTRA TOPPINGS & SAUCES STUDIO                          */}
        {/* ============================================================== */}
        {activeTab === 'toppings' && <OptionsEditor extras={extras} sauces={sauces} actor={actor} />}

        {/* ============================================================== */}
        {/* TAB 5: PROMO CODES & DISCOUNTS MANAGER                         */}
        {/* ============================================================== */}
        {activeTab === 'promos' && (
          <div className="space-y-6">
            <div>
              <h2 className="display text-xl text-white font-bold">
                Promotional Vouchers &amp; Discount Code Manager
              </h2>
              <p className="font-body text-xs text-white/60">
                Create voucher codes with a percentage or a fixed amount off. Pause a code to stop it working.
              </p>
            </div>

            {/* Add Promo Code Form */}
            <div className="rounded-3xl border border-white/10 bg-white/5 p-4 sm:p-6">
              <h3 className="display text-base text-white font-bold mb-4">Create New Promotional Voucher</h3>
              <form onSubmit={handleAddPromo} className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-3">
                <div>
                  <label className="block text-[10px] uppercase font-bold text-white/60 mb-1">Voucher Code</label>
                  <input
                    type="text"
                    required
                    value={newPromoCode}
                    onChange={(e) => setNewPromoCode(e.target.value.toUpperCase())}
                    placeholder="e.g. SPUD20"
                    className="w-full rounded-xl border border-white/20 bg-white/10 px-3 py-2 font-mono text-xs text-white uppercase font-bold focus:border-[#F5C044] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[10px] uppercase font-bold text-white/60 mb-1">Discount Type</label>
                  <select
                    value={newPromoType}
                    onChange={(e) => setNewPromoType(e.target.value as 'percent' | 'fixed')}
                    className="w-full rounded-xl border border-white/20 bg-[#163829] px-3 py-2 font-body text-xs text-white focus:border-[#F5C044] focus:outline-none"
                  >
                    <option value="percent">Percentage (%) Off</option>
                    <option value="fixed">Fixed Amount (£) Off</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] uppercase font-bold text-white/60 mb-1">
                    {newPromoType === 'percent' ? 'Discount %' : 'Discount £'}
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    required
                    value={newPromoDiscount}
                    onChange={(e) => setNewPromoDiscount(e.target.value)}
                    placeholder="10"
                    className="w-full rounded-xl border border-white/20 bg-white/10 px-3 py-2 font-mono text-xs text-white font-bold focus:border-[#F5C044] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[10px] uppercase font-bold text-white/60 mb-1">Min Order (£)</label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={newPromoMinOrder}
                    onChange={(e) => setNewPromoMinOrder(e.target.value)}
                    placeholder="10.00"
                    className="w-full rounded-xl border border-white/20 bg-white/10 px-3 py-2 font-mono text-xs text-white focus:border-[#F5C044] focus:outline-none"
                  />
                </div>

                <div className="flex items-end">
                  <button
                    type="submit"
                    className="w-full rounded-xl bg-[#F5C044] py-2.5 font-body text-xs font-black uppercase text-ink shadow hover:bg-[#F7CC63] transition"
                  >
                    + Create Voucher
                  </button>
                </div>
              </form>
              {promoError && (
                <p role="alert" className="mt-3 font-body text-xs font-bold text-red-300">
                  {promoError}
                </p>
              )}
            </div>

            {/* Active Promo Codes List */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {promos.map((p) => {
                const expired = isPromoExpired(p)
                const live = p.active && !expired
                const builtIn = isDefaultPromo(p.code)
                return (
                  <div key={p.code} className={cx('rounded-3xl border p-5 space-y-3', live ? 'border-[#F5C044]/30 bg-white/5' : 'border-white/10 bg-black/20')}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className={cx('rounded-xl px-3 py-1 font-mono text-xs font-black shadow', live ? 'bg-[#F5C044] text-ink' : 'bg-white/10 text-white/60')}>{p.code}</span>
                      <span
                        className={cx(
                          'rounded-full border px-2.5 py-0.5 text-[10px] font-black uppercase',
                          live ? 'border-emerald-500/40 bg-emerald-500/20 text-emerald-300' : 'border-white/20 bg-white/5 text-white/60',
                        )}
                      >
                        {expired ? 'Expired' : p.active ? 'Active' : builtIn ? 'Ended' : 'Paused'}
                      </span>
                    </div>

                    <p className="font-body text-xs text-white font-bold">{p.description}</p>

                    <div className="text-[11px] text-white/60 space-y-1">
                      <p>Benefit: <strong className="text-emerald-400">{promoBenefit(p)}</strong></p>
                      <p>Minimum order: {gbp(p.minOrderPence || 0)}</p>
                      {p.expiresAt && (
                        <p>{expired ? 'Stopped working on' : 'Works until'} {new Date(p.expiresAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</p>
                      )}
                    </div>

                    <div className="flex gap-2 pt-1">
                      {!expired && (
                        <button
                          type="button"
                          onClick={() => handleTogglePromo(p)}
                          className="flex-1 rounded-xl border border-white/20 bg-white/5 py-2.5 font-body text-xs font-bold text-white hover:bg-white/15"
                        >
                          {builtIn ? (p.active ? 'End this offer' : 'Bring back') : p.active ? 'Pause' : 'Resume'}
                        </button>
                      )}
                      {/* A built-in voucher is ended, not deleted: it would be added back. */}
                      {!builtIn && (
                        <button
                          type="button"
                          onClick={() => handleDeletePromo(p.code)}
                          className="flex-1 rounded-xl border border-red-500/30 bg-red-950/20 py-2.5 font-body text-xs font-bold text-red-400 hover:bg-red-900/40"
                        >
                          Delete ✕
                        </button>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {/* ============================================================== */}
        {/* TAB 6: CUSTOMER CRM (WITH DIRECT VIP COURTESY VOUCHERS)        */}
        {/* ============================================================== */}
        {activeTab === 'crm' && (
          <div className="space-y-6">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div>
                <h2 className="display text-xl text-white font-bold">
                  Customer Intelligence &amp; Marketing CRM
                </h2>
                <p className="font-body text-xs text-white/60">
                  Track repeat customer frequencies, top spenders, and issue courtesy VIP promo vouchers directly.
                </p>
              </div>

              <div className="flex items-center gap-3">
                <input
                  type="text"
                  value={crmSearchQuery}
                  onChange={(e) => setCrmSearchQuery(e.target.value)}
                  placeholder="Search customer name, phone, email..."
                  className="rounded-2xl border border-white/20 bg-white/10 px-4 py-2 font-body text-xs text-white placeholder:text-white/40 focus:border-[#F5C044] focus:outline-none w-full sm:w-72"
                />
                <button
                  type="button"
                  onClick={() => exportCustomersCSV(filteredCrmCustomers)}
                  className="rounded-xl bg-[#F5C044] px-4 py-2 font-body text-xs font-black uppercase tracking-wider text-ink shadow hover:bg-[#F7CC63] whitespace-nowrap flex items-center gap-1.5"
                >
                  <span>📥</span>
                  <span>Export CRM (CSV)</span>
                </button>
              </div>
            </div>

            <div className="rounded-3xl border border-white/10 bg-white/5 overflow-x-auto custom-scrollbar shadow-2xl">
              <table className="w-full min-w-[760px] text-left font-body text-xs">
                <thead className="border-b border-white/10 bg-white/5 text-[10px] font-bold uppercase text-white/50">
                  <tr>
                    <th className="p-4">Customer</th>
                    <th className="p-4">Contact Info</th>
                    <th className="p-4">Delivery Postcode</th>
                    <th className="p-4">Total Orders</th>
                    <th className="p-4">Lifetime Spend</th>
                    <th className="p-4">Favorite Dish</th>
                    <th className="p-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {filteredCrmCustomers.map((cust, idx) => (
                    <tr key={cust.id} className="hover:bg-white/[0.02] transition">
                      <td className="p-4 flex items-center gap-3">
                        <span className="grid h-8 w-8 place-items-center rounded-full bg-[#F5C044]/20 font-bold text-[#F7CC63] text-xs">
                          {cust.name.charAt(0)}
                        </span>
                        <div>
                          <p className="font-bold text-white">{cust.name}</p>
                          <span className="text-[10px] text-[#F5C044] font-bold">
                            {idx === 0 ? '👑 Top Spud Fan' : idx < 3 ? '⭐ Regular' : 'Customer'}
                          </span>
                        </div>
                      </td>

                      <td className="p-4">
                        <p className="font-mono text-white/90">{cust.phone}</p>
                        <p className="text-[11px] text-white/50">{cust.email}</p>
                      </td>

                      <td className="p-4 font-mono font-bold text-white/80">
                        {cust.postcode || 'In-Store Pickup'}
                      </td>

                      <td className="p-4">
                        <span className="rounded-lg bg-white/10 px-2.5 py-1 font-mono font-bold text-white">
                          {cust.orderCount} orders
                        </span>
                      </td>

                      <td className="p-4 font-bold text-emerald-400 text-sm">
                        {gbp(cust.totalSpend)}
                      </td>

                      <td className="p-4 text-white/80 max-w-xs truncate">
                        {cust.favoriteItem}
                      </td>

                      <td className="p-4 text-right">
                        <button
                          type="button"
                          onClick={() => handleIssueCustomerVoucher(cust.name)}
                          className="rounded-lg border border-[#F5C044]/40 bg-[#F5C044]/10 px-2.5 py-1 text-[11px] font-bold text-[#F7CC63] hover:bg-[#F5C044] hover:text-ink transition"
                          title="Generate a £5.00 courtesy voucher code for this customer"
                        >
                          🎁 Issue £5 Voucher
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* FRAUD & ABUSE PREVENTION: BLACKLIST ROSTER */}
            <div className="rounded-3xl border border-red-500/30 bg-red-950/10 p-6 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-red-500/20 pb-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-xl">🚨</span>
                    <h3 className="display text-lg text-white font-bold">
                      Fraud Prevention: Flagged &amp; Blacklisted Phone Numbers
                    </h3>
                  </div>
                  <p className="font-body text-xs text-white/60">
                    Blocks abusive customers or prank callers from ordering with pay-on-arrival / counter payment.
                  </p>
                </div>
                <span className="rounded-full bg-red-500/20 border border-red-500/40 px-3 py-1 text-xs font-bold text-red-300">
                  {blacklistEntries.length} Blocked
                </span>
              </div>

              {/* Add Blacklist Form */}
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  if (!newBlacklistPhoneInput.trim()) return
                  blacklistPhone(
                    newBlacklistPhoneInput,
                    newBlacklistReasonInput.trim() || 'Manual block by admin',
                    user?.name || 'Store Manager'
                  )
                  setNewBlacklistPhoneInput('')
                  setNewBlacklistReasonInput('')
                }}
                className="flex flex-col sm:flex-row gap-2"
              >
                <input
                  type="tel"
                  required
                  placeholder="Telephone number to block (e.g. 07700 900123)"
                  value={newBlacklistPhoneInput}
                  onChange={(e) => setNewBlacklistPhoneInput(e.target.value)}
                  className="rounded-xl border border-white/20 bg-[#163829] px-3.5 py-2 text-xs text-white placeholder:text-white/40 focus:border-red-400 focus:outline-none flex-1"
                />
                <input
                  type="text"
                  placeholder="Reason for block (e.g. Fake address / refused delivery)"
                  value={newBlacklistReasonInput}
                  onChange={(e) => setNewBlacklistReasonInput(e.target.value)}
                  className="rounded-xl border border-white/20 bg-[#163829] px-3.5 py-2 text-xs text-white placeholder:text-white/40 focus:border-red-400 focus:outline-none flex-1"
                />
                <button
                  type="submit"
                  className="rounded-xl bg-red-500 px-4 py-2 font-bold text-xs uppercase text-white hover:bg-red-400 transition whitespace-nowrap shadow"
                >
                  🚫 Block Number
                </button>
              </form>

              {/* Blacklist Table */}
              {blacklistEntries.length === 0 ? (
                <p className="text-xs text-white/50 italic py-2">
                  No telephone numbers are currently blacklisted. You can flag malicious numbers directly from any live order.
                </p>
              ) : (
                <div className="divide-y divide-white/10 rounded-xl border border-white/10 bg-black/20 overflow-hidden">
                  {blacklistEntries.map((entry) => (
                    <div
                      key={entry.id}
                      className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold text-red-300">{entry.phone}</span>
                          {entry.customerName && (
                            <span className="text-white font-bold">({entry.customerName})</span>
                          )}
                        </div>
                        <p className="text-[11px] text-white/60 mt-0.5">
                          Reason: <span className="text-white/80">{entry.reason}</span> • Blocked by {entry.blockedBy} on {new Date(entry.blockedAt).toLocaleDateString()}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => unblacklistPhone(entry.phone)}
                        className="rounded-lg border border-emerald-500/40 bg-emerald-500/20 px-3 py-1 font-bold text-emerald-300 hover:bg-emerald-500/30 transition text-xs whitespace-nowrap self-start sm:self-auto"
                      >
                        🟢 Unblock Number
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ============================================================== */}
        {/* TAB 7: STORE OPERATIONS & OPERATING HOURS                      */}
        {/* ============================================================== */}
        {activeTab === 'delivery' && (
          <div className="space-y-6">
            <div>
              <h2 className="display text-xl text-white font-bold flex items-center gap-2">
                <span>⚙️</span>
                <span>Store Operating Parameters &amp; Delivery Settings</span>
              </h2>
              <p className="font-body text-xs text-white/60">
                Opening hours, the announcement banner and delivery charges.
              </p>
            </div>

            {/* DYNAMIC DELIVERY FEE & COURIER PAYOUT CONFIGURATION CARD */}
            <div className="rounded-3xl border-2 border-[#F5C044]/40 bg-gradient-to-br from-[#0E291E] via-[#0E291E]/90 to-[#0A1F17]/30 p-6 sm:p-8 shadow-2xl space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/10 pb-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="grid h-9 w-9 place-items-center rounded-xl bg-[#F5C044] text-lg text-ink font-bold shadow-glow">
                      🛵
                    </span>
                    <h3 className="display text-lg text-white font-bold">Delivery Charge &amp; Courier Earnings Control</h3>
                  </div>
                  <p className="font-body text-xs text-white/60 mt-1">
                    Delivery charge, free delivery, minimum order, distance, and the words customers see while ordering is off.
                  </p>
                </div>
                <span className="rounded-full bg-emerald-500/20 border border-emerald-500/40 px-3.5 py-1 text-xs font-black uppercase tracking-wider text-emerald-400 self-start sm:self-auto">
                  ● Active Charge: £{(deliverySettings.deliveryFeePence / 100).toFixed(2)}
                </span>
              </div>

              <DeliveryRulesForm settings={deliverySettings} actor={actor} />
            </div>

            <form onSubmit={handleSaveSettings} className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {/* Store Hours */}
                <div className="rounded-3xl border border-white/10 bg-white/5 p-4 sm:p-6 space-y-4 md:col-span-2">
                  <h3 className="display text-lg text-white font-bold">🕒 Daily Operating Hours</h3>
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                    {['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map((day) => {
                      const daily = storeSettings.weeklyHours?.[day] || { openTime: '11:00', closeTime: '22:00', isClosed: false }
                      return (
                        <div key={day} className="flex flex-wrap items-center gap-x-4 gap-y-2 bg-white/5 p-3 rounded-2xl border border-white/5">
                          <div className="w-24 shrink-0 font-bold text-white/90">{day}</div>
                          <label className="flex cursor-pointer items-center gap-2">
                            <input
                              type="checkbox"
                              checked={daily.isClosed}
                              onChange={(e) => editStoreSettings(s => ({
                                ...s,
                                weeklyHours: {
                                  ...s.weeklyHours,
                                  [day]: { ...(s.weeklyHours?.[day] || daily), isClosed: e.target.checked }
                                }
                              }))}
                              className="h-4 w-4 rounded bg-white/10 border-white/20 text-[#D9A430] focus:ring-[#D9A430]/50 cursor-pointer"
                            />
                            <span className="text-[10px] uppercase font-bold text-white/60">Closed</span>
                          </label>
                          {!daily.isClosed && (
                            <div className="flex basis-full items-center gap-2 sm:ml-auto sm:max-w-[220px] sm:flex-1 sm:basis-auto">
                              <input
                                type="time"
                                value={daily.openTime}
                                onChange={(e) => editStoreSettings(s => ({
                                  ...s,
                                  weeklyHours: {
                                    ...s.weeklyHours,
                                    [day]: { ...(s.weeklyHours?.[day] || daily), openTime: e.target.value }
                                  }
                                }))}
                                className="w-full rounded-xl border border-white/20 bg-white/10 px-2 py-1.5 font-mono text-xs text-white text-center"
                              />
                              <span className="text-white/40 font-bold text-[10px]">to</span>
                              <input
                                type="time"
                                value={daily.closeTime}
                                onChange={(e) => editStoreSettings(s => ({
                                  ...s,
                                  weeklyHours: {
                                    ...s.weeklyHours,
                                    [day]: { ...(s.weeklyHours?.[day] || daily), closeTime: e.target.value }
                                  }
                                }))}
                                className="w-full rounded-xl border border-white/20 bg-white/10 px-2 py-1.5 font-mono text-xs text-white text-center"
                              />
                            </div>
                          )}
                          {daily.isClosed && (
                            <div className="basis-full text-center py-1.5 text-[10px] text-red-400 font-bold uppercase tracking-wider bg-red-500/10 rounded-xl sm:ml-auto sm:max-w-[220px] sm:flex-1 sm:basis-auto">
                              Closed All Day
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                  <p className="text-[10px] text-white/50 leading-relaxed mt-2">
                    Store pickup and delivery cutoffs are automatically calculated (15m and 30m prior to closing, respectively).
                  </p>
                </div>

                {/* Announcement Banner */}
                <div className="rounded-3xl border border-white/10 bg-white/5 p-4 sm:p-6 space-y-4">
                  <h3 className="display text-lg text-white font-bold">📢 Top Announcement Banner</h3>
                  <label className="flex min-h-[40px] cursor-pointer items-center gap-3">
                    <input
                      type="checkbox"
                      checked={storeSettings.announcementBanner.enabled}
                      onChange={(e) =>
                        editStoreSettings((s) => ({
                          ...s,
                          announcementBanner: { ...s.announcementBanner, enabled: e.target.checked },
                        }))
                      }
                      className="h-5 w-5 cursor-pointer rounded border-white/20 bg-white/10 text-[#D9A430] focus:ring-[#D9A430]/50"
                    />
                    <span className="font-body text-xs font-bold text-white">Show the banner to customers</span>
                  </label>
                  <div>
                    <label htmlFor="banner-text" className="block text-[10px] uppercase font-bold text-white/60 mb-1">Banner Text</label>
                    <input
                      id="banner-text"
                      maxLength={120}
                      type="text"
                      value={storeSettings.announcementBanner.text}
                      onChange={(e) =>
                        editStoreSettings((s) => ({
                          ...s,
                          announcementBanner: { ...s.announcementBanner, text: e.target.value },
                        }))
                      }
                      className="w-full rounded-xl border border-white/20 bg-white/10 px-3 py-2 font-body text-xs text-white"
                    />
                    <p className="mt-1.5 text-[11px] text-white/50">
                      {/aggregator markup/i.test(storeSettings.announcementBanner.text)
                        ? 'This is the old built-in text. Its savings claim was never checked, so the website does not show it. Write your own.'
                        : 'Shown at the top of the website, on phones too. Keep it short.'}
                    </p>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-3">
                {settingsDirty && (
                  <>
                    <span className="font-body text-xs font-bold text-[#F7CC63]">Unsaved changes</span>
                    <button
                      type="button"
                      onClick={handleDiscardSettings}
                      className="rounded-2xl border border-white/20 bg-white/5 px-5 py-3 font-body text-xs font-bold text-white hover:bg-white/15"
                    >
                      Discard
                    </button>
                  </>
                )}
                <button
                  type="submit"
                  className="rounded-2xl bg-[#F5C044] px-6 py-3 font-body text-xs font-black uppercase tracking-wider text-ink shadow-glow hover:bg-[#F7CC63] transition"
                >
                  ✓ Save hours and banner
                </button>
              </div>
            </form>
          </div>
        )}

        {/* ============================================================== */}
        {/* TAB 8: DRIVERS & FLEET OPERATIONS STUDIO                       */}
        {/* ============================================================== */}
        {activeTab === 'drivers' && (
          <div className="space-y-6">
            {/* Header & Action */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div>
                <h2 className="display text-xl text-white font-bold flex items-center gap-2">
                  <span>🚚</span>
                  <span>Courier Fleet &amp; Live Dispatch Board</span>
                </h2>
                <p className="font-body text-xs text-white/60">
                  Manage Just Spuds couriers, online dispatch availability, PIN logins, and live delivery allocations.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <input
                  type="text"
                  value={driverSearchQuery}
                  onChange={(e) => setDriverSearchQuery(e.target.value)}
                  placeholder="Search courier name, phone, plate..."
                  className="rounded-2xl border border-white/20 bg-white/10 px-4 py-2 font-body text-xs text-white placeholder:text-white/40 focus:border-[#F5C044] focus:outline-none w-full sm:w-64"
                />
                <button
                  type="button"
                  onClick={handleOpenAddDriver}
                  className="rounded-xl bg-[#F5C044] px-4 py-2 font-body text-xs font-black uppercase tracking-wider text-ink shadow hover:bg-[#F7CC63] flex items-center gap-1.5 whitespace-nowrap"
                >
                  <span>+</span>
                  <span>Register Courier</span>
                </button>
              </div>
            </div>

            {/* Fleet KPI Cards */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 font-body">
              <div className="rounded-3xl border border-white/10 bg-white/5 p-4 space-y-1">
                <span className="text-[10px] uppercase font-bold text-white/50 block">Registered Fleet</span>
                <span className="display text-2xl text-white font-bold">{drivers.length} Couriers</span>
                <span className="text-[11px] text-white/40 block">Market Square Hub</span>
              </div>
              <div className="rounded-3xl border border-emerald-500/30 bg-emerald-500/10 p-4 space-y-1">
                <span className="text-[10px] uppercase font-bold text-emerald-300 block">Online Now</span>
                <span className="display text-2xl text-emerald-400 font-bold">{onlineDriversCount} Active</span>
                <span className="text-[11px] text-emerald-300/80 block">Ready to accept orders</span>
              </div>
              <div className="rounded-3xl border border-[#F5C044]/30 bg-[#F5C044]/10 p-4 space-y-1">
                <span className="text-[10px] uppercase font-bold text-[#F7CC63] block">Live Deliveries</span>
                <span className="display text-2xl text-[#F5C044] font-bold">{activeDeliveriesList.length} In Progress</span>
                <span className="text-[11px] text-[#F7CC63]/80 block">En route or preparing</span>
              </div>
              <div className="rounded-3xl border border-white/10 bg-white/5 p-4 space-y-1">
                <span className="text-[10px] uppercase font-bold text-white/50 block">Fleet Completed</span>
                <span className="display text-2xl text-white font-bold">
                  {orders.filter((o) => o.fulfilment === 'delivery' && o.status === 'delivered').length} Drops
                </span>
                <span className="text-[11px] text-white/40 block">Delivered safely</span>
              </div>
            </div>

            {/* LIVE ACTIVE DELIVERIES TABLE */}
            <div className="rounded-3xl border border-white/10 bg-white/5 overflow-hidden shadow-2xl space-y-0">
              <div className="p-4 border-b border-white/10 bg-white/[0.02] flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="text-base">🛵</span>
                  <h3 className="font-body text-xs font-bold uppercase tracking-wider text-white">
                    Live Dispatch &amp; Active Runs ({activeDeliveriesList.length})
                  </h3>
                </div>
                <span className="text-[11px] text-[#F5C044] font-mono">● Real-Time Feed</span>
              </div>

              {activeDeliveriesList.length === 0 ? (
                <div className="p-6 text-center text-xs text-white/40 font-body">
                  No delivery orders currently on the road.
                </div>
              ) : (
                <div className="overflow-x-auto custom-scrollbar">
                <table className="w-full min-w-[720px] text-left font-body text-xs">
                  <thead className="border-b border-white/10 bg-white/5 text-[10px] font-bold uppercase text-white/50">
                    <tr>
                      <th className="p-3.5">Order</th>
                      <th className="p-3.5">Customer &amp; Area</th>
                      <th className="p-3.5">Assigned Courier</th>
                      <th className="p-3.5">Delivery Status</th>
                      <th className="p-3.5">Delivery PIN</th>
                      <th className="p-3.5 text-right">Value</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06]">
                    {activeDeliveriesList.map((ord) => (
                      <tr key={ord.id} className="hover:bg-white/[0.02] transition">
                        <td className="p-3.5 font-mono font-bold text-[#F5C044]">
                          #{ord.shortId}
                        </td>
                        <td className="p-3.5">
                          <p className="font-bold text-white">{ord.customer.name}</p>
                          <p className="text-[11px] text-white/50">{ord.customer.postcode || 'Aylesbury'}</p>
                        </td>
                        <td className="p-3.5">
                          {ord.deliveryDetails?.assignedDriverName || ord.driver?.name ? (
                            <div className="flex items-center gap-2">
                              <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 font-bold text-emerald-300 text-[11px]">
                                🛵 {ord.deliveryDetails?.assignedDriverName || ord.driver?.name}
                              </span>
                            </div>
                          ) : (
                            <span className="rounded-full bg-[#D9A430]/20 px-2 py-0.5 font-bold text-[#F7CC63] text-[11px] animate-pulse">
                              ⏳ Waiting for Courier Claim
                            </span>
                          )}
                        </td>
                        <td className="p-3.5">
                          <span className="rounded-lg bg-white/10 px-2.5 py-1 text-[10px] font-black uppercase text-white">
                            {ord.status.replace(/_/g, ' ')}
                          </span>
                        </td>
                        <td className="p-3.5 font-mono font-bold text-[#F7CC63]">
                          {ord.deliveryDetails?.deliveryPin || '—'}
                        </td>
                        <td className="p-3.5 text-right font-bold text-white">
                          {gbp(ord.payment.total)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </div>
              )}
            </div>

            {/* DRIVER ACCOUNTS ROSTER */}
            <div className="rounded-3xl border border-white/10 bg-white/5 overflow-hidden shadow-2xl">
              <div className="p-4 border-b border-white/10 bg-white/[0.02] flex items-center justify-between">
                <h3 className="font-body text-xs font-bold uppercase tracking-wider text-white">
                  Fleet Roster &amp; Credentials ({drivers.length})
                </h3>
              </div>

              <div className="overflow-x-auto custom-scrollbar">
              <table className="w-full min-w-[720px] text-left font-body text-xs">
                <thead className="border-b border-white/10 bg-white/5 text-[10px] font-bold uppercase text-white/50">
                  <tr>
                    <th className="p-4">Courier</th>
                    <th className="p-4">Vehicle &amp; Registration</th>
                    <th className="p-4">Contact</th>
                    <th className="p-4">Terminal PIN</th>
                    <th className="p-4">Live Availability</th>
                    <th className="p-4">Account Status</th>
                    <th className="p-4">Lifetime Drops</th>
                    <th className="p-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {drivers
                    .filter((d) =>
                      d.name.toLowerCase().includes(driverSearchQuery.toLowerCase()) ||
                      d.vehicleReg.toLowerCase().includes(driverSearchQuery.toLowerCase()) ||
                      d.phone.includes(driverSearchQuery)
                    )
                    .map((drv) => (
                      <tr key={drv.id} className="hover:bg-white/[0.02] transition">
                        <td className="p-4 flex items-center gap-3">
                          <img
                            src={drv.avatar}
                            alt={drv.name}
                            className="h-9 w-9 rounded-xl border border-[#F5C044]/40 object-cover"
                          />
                          <div>
                            <p className="font-bold text-white">{drv.name}</p>
                          </div>
                        </td>

                        <td className="p-4">
                          <p className="font-bold text-white">{drv.vehicleType}</p>
                          <span className="font-mono text-[11px] text-[#F5C044] bg-black/40 px-1.5 py-0.5 rounded border border-white/10">
                            {drv.vehicleReg}
                          </span>
                        </td>

                        <td className="p-4">
                          <p className="font-mono text-white">{drv.phone}</p>
                          <p className="text-[11px] text-white/50">{drv.email}</p>
                        </td>

                        <td className="p-4 font-body text-[11px] font-bold">
                          {isServerAuth() ? (
                            !serverPeople[drv.id]?.hasPin ? (
                              <span className="text-red-300">No PIN yet ⚠</span>
                            ) : serverPeople[drv.id].mustChange ? (
                              <span className="text-[#F7CC63]">Temporary PIN</span>
                            ) : (
                              <span className="text-emerald-300">Own PIN ✓</span>
                            )
                          ) : drv.defaultPin ? (
                            <span className="text-red-300">Starter PIN ⚠</span>
                          ) : (
                            <span className="text-emerald-300">Own PIN ✓</span>
                          )}
                        </td>

                        <td className="p-4">
                          <span
                            className={cx(
                              'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-black uppercase tracking-wider',
                              drv.isOnline
                                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                                : 'bg-white/5 text-white/50 border border-white/10'
                            )}
                          >
                            <span className={cx('h-1.5 w-1.5 rounded-full', drv.isOnline ? 'bg-emerald-400 animate-pulse' : 'bg-slate-500')} />
                            {drv.isOnline ? 'ONLINE' : 'OFFLINE'}
                          </span>
                        </td>

                        <td className="p-4">
                          <button
                            type="button"
                            onClick={() => handleToggleDriverStatus(drv.id, drv.status)}
                            className={cx(
                              'rounded-lg px-2.5 py-1 text-[10px] font-black uppercase transition',
                              drv.status === 'ACTIVE'
                                ? 'bg-emerald-500/20 text-emerald-300 hover:bg-red-500/20 hover:text-red-300'
                                : 'bg-red-500/20 text-red-300 hover:bg-emerald-500/20 hover:text-emerald-300'
                            )}
                            title="Click to toggle between ACTIVE and SUSPENDED"
                          >
                            {drv.status} (Toggle)
                          </button>
                        </td>

                        <td className="p-4 font-mono font-bold text-white">
                          {drv.deliveriesCompletedCount} drops
                        </td>

                        <td className="p-4 text-right">
                          <button
                            type="button"
                            onClick={() => handleOpenEditDriver(drv)}
                            className="rounded-lg border border-white/20 bg-white/5 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-white/15 transition"
                          >
                            ✏️ Edit Courier
                          </button>
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
              </div>
            </div>
          </div>
        )}

        {/* ============================================================== */}
        {/* TAB 9: STAFF ROSTER                                            */}
        {/* ============================================================== */}
        {activeTab === 'staff' && (
          <div className="space-y-6">
          <StaffTimecards actor={user?.name || 'Manager'} />
          <StaffAccounts user={user} />
          </div>
        )}

        {/* ============================================================== */}
        {/* TAB 9: AUDIT LOGS                                              */}
        {/* ============================================================== */}
        {activeTab === 'audit' && (
          <div className="rounded-3xl border border-white/10 bg-white/5 p-4 sm:p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="display text-xl text-white font-bold">Audit Trail</h2>
                <p className="font-body text-xs text-white/60">
                  Who changed what: prices, products, stock, vouchers, hours, delivery charges, drivers, refunds, cancellations, manual fixes and blocked numbers. The newest 500 entries are kept.
                </p>
              </div>
              <span className="rounded-full bg-emerald-500/20 border border-emerald-500/30 px-3 py-1 text-xs font-bold text-emerald-300 whitespace-nowrap self-start sm:self-auto">
                ● Live Events ({auditLogs.length})
              </span>
            </div>

            <div className="space-y-2 font-mono text-xs max-h-[600px] overflow-y-auto pr-1">
              {auditLogs.map((log) => (
                <div
                  key={log.id}
                  className="rounded-xl border border-white/10 bg-white/[0.02] p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[#F5C044] font-bold">
                      [{new Date(log.timestamp).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit' })}]
                    </span>
                    <strong className="text-white bg-white/10 px-2 py-0.5 rounded text-[11px]">{log.actor}</strong>
                    <span className="text-emerald-400 font-bold">➔ {log.action}</span>
                    <span className="text-[#F7CC63] font-bold font-mono">({log.target})</span>
                    {log.details && (
                      <span className="text-white/60 text-[11px] break-words min-w-0">— {log.details}</span>
                    )}
                  </div>
                  <span className="text-[10px] text-white/40 font-mono">{log.ip}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* PRODUCT ADD / EDIT MODAL */}
      <AdminProductModal
        isOpen={isProductModalOpen}
        onClose={() => setIsProductModalOpen(false)}
        onSave={handleSaveProduct}
        initialProduct={editingProduct}
      />

      {/* COURIER DRIVER ADD / EDIT MODAL */}
      {isDriverModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center [align-items:safe_center] justify-center overflow-y-auto p-4 bg-black/80 backdrop-blur-md font-body">
          <div className="w-full max-w-md rounded-3xl border border-white/20 bg-[#0E291E] p-6 sm:p-8 shadow-2xl space-y-5 text-white">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div className="flex items-center gap-2">
                <span className="text-2xl">🛵</span>
                <h3 className="display text-lg text-white font-bold">
                  {editingDriver ? `Edit Courier: ${editingDriver.name}` : 'Register New Courier'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsDriverModalOpen(false)}
                className="text-white/60 hover:text-white text-lg"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveDriverSubmit} className="space-y-4">
              <div>
                <label className="block text-[11px] uppercase font-bold text-white/60 mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Jordan Miller"
                  value={driverFormName}
                  onChange={(e) => setDriverFormName(e.target.value)}
                  className="w-full rounded-xl border border-white/20 bg-white/10 px-3.5 py-2.5 text-xs text-white placeholder:text-white/40 focus:border-[#F5C044] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] uppercase font-bold text-white/60 mb-1">Phone Number</label>
                  <input
                    type="tel"
                    required
                    placeholder="07700 900..."
                    value={driverFormPhone}
                    onChange={(e) => setDriverFormPhone(e.target.value)}
                    className="w-full rounded-xl border border-white/20 bg-white/10 px-3.5 py-2.5 text-xs text-white placeholder:text-white/40 focus:border-[#F5C044] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] uppercase font-bold text-white/60 mb-1">
                    {editingDriver ? 'New PIN (blank = keep)' : isServerAuth() ? 'Temporary PIN' : 'Sign-in PIN'}
                  </label>
                  <PinInput
                    inputMode="numeric"
                    required={!editingDriver}
                    maxLength={8}
                    placeholder="4–8 digits"
                    value={driverFormPin}
                    onChange={(e) => {
                      setDriverFormPin(e.target.value.replace(/\D/g, ''))
                      setDriverFormError(null)
                    }}
                    className="w-full rounded-xl border border-white/20 bg-white/10 px-3.5 py-2.5 text-xs font-mono font-bold text-[#F7CC63] text-center placeholder:text-white/40 focus:border-[#F5C044] focus:outline-none"
                  />
                </div>
              </div>

              {driverFormError && (
                <p className="rounded-xl border border-red-500/40 bg-red-950/40 p-2.5 text-xs font-bold text-red-200">{driverFormError}</p>
              )}

              <div>
                <label className="block text-[11px] uppercase font-bold text-white/60 mb-1">Email Address</label>
                <input
                  type="email"
                  placeholder="courier@justspuds.uk"
                  value={driverFormEmail}
                  onChange={(e) => setDriverFormEmail(e.target.value)}
                  className="w-full rounded-xl border border-white/20 bg-white/10 px-3.5 py-2.5 text-xs text-white placeholder:text-white/40 focus:border-[#F5C044] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] uppercase font-bold text-white/60 mb-1">Vehicle Type</label>
                  <select
                    value={driverFormVehicle}
                    onChange={(e) => setDriverFormVehicle(e.target.value as DriverProfile['vehicleType'])}
                    className="w-full rounded-xl border border-white/20 bg-[#163829] px-3 py-2.5 text-xs text-white focus:border-[#F5C044] focus:outline-none"
                  >
                    <option value="Electric Moped">Electric Moped</option>
                    <option value="Car">Car</option>
                    <option value="Motorcycle">Motorcycle</option>
                    <option value="E-Bike">Cargo E-Bike</option>
                    <option value="Van">Van</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] uppercase font-bold text-white/60 mb-1">Registration / Plate</label>
                  <input
                    type="text"
                    placeholder="AY24 SPD"
                    value={driverFormReg}
                    onChange={(e) => setDriverFormReg(e.target.value)}
                    className="w-full rounded-xl border border-white/20 bg-white/10 px-3.5 py-2.5 text-xs font-mono uppercase text-white placeholder:text-white/40 focus:border-[#F5C044] focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex gap-3 pt-3">
                <button
                  type="button"
                  onClick={() => setIsDriverModalOpen(false)}
                  className="flex-1 rounded-xl border border-white/20 bg-white/5 py-3 text-xs font-bold text-white/70 hover:bg-white/10"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 rounded-xl bg-[#F5C044] py-3 text-xs font-black uppercase text-ink shadow hover:bg-[#F7CC63] transition"
                >
                  {editingDriver ? 'Save Changes' : 'Create Courier'} &rarr;
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* END-OF-DAY FINANCIAL Z-REPORT MODAL */}
      {isZReportOpen && zReportData && (
        <AdminZReportModal
          isOpen={isZReportOpen}
          onClose={() => setIsZReportOpen(false)}
          report={zReportData}
        />
      )}

      {/* THERMAL POS RECEIPT PREVIEW / PRINT MODAL */}
      {printingOrder && (
        <ThermalReceipt order={printingOrder} onClose={() => setPrintingOrder(null)} isModal={true} staff />
      )}

      {isSoundSettingsOpen && (
        <AlertSoundSettingsModal onClose={() => setIsSoundSettingsOpen(false)} actor={user?.name || 'Super Admin'} />
      )}

      {/* MANUAL ORDER PROBLEM FIXER MODAL */}
      {fixingOrder && (
        <ManualOrderFixModal
          order={fixingOrder}
          isOpen={true}
          onClose={() => setFixingOrder(null)}
          currentActorName={user?.name || 'Super Admin'}
          onOrderUpdated={(updated) => {
            setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)))
          }}
        />
      )}

      {/* CREATE MANUAL PHONE / COUNTER ORDER MODAL */}
      <CreateManualOrderModal
        isOpen={isCreateManualOrderOpen}
        onClose={() => setIsCreateManualOrderOpen(false)}
        currentActorName={user?.name || 'Super Admin'}
      />
    </div>
  )
}
