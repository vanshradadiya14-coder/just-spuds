import { Suspense, lazy } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { isKitchenScreenDevice } from './services/terminalLockStore'
import Layout from './components/Layout'
import HomePage from './pages/HomePage'
import { CartProvider } from './hooks/useCart'
import ErrorBoundary from './components/ErrorBoundary'
import ReceiptPrintHost from './components/ReceiptPrintHost'
import UpdateBanner from './components/UpdateBanner'

/** Staff screens reached through the main site (/pos, /staff, /admin, /driver…). */
const isStaffPath = () =>
  typeof window !== 'undefined' && /^\/(pos|till|staff|admin|driver|cfd|customer-display)(\/|$)/.test(window.location.pathname)

const MenuPage = lazy(() => import('./pages/MenuPage'))
const ProductPage = lazy(() => import('./pages/ProductPage'))
const BuildPage = lazy(() => import('./pages/BuildPage'))
const StoryPage = lazy(() => import('./pages/StoryPage'))
const FindUsPage = lazy(() => import('./pages/FindUsPage'))
const OrderTrackingPage = lazy(() => import('./pages/OrderTrackingPage'))
const StaffKDSPage = lazy(() => import('./pages/StaffKDSPage'))
const StaffPOSPage = lazy(() => import('./pages/StaffPOSPage'))
const AdminPage = lazy(() => import('./pages/AdminPage'))
const LoginPage = lazy(() => import('./pages/LoginPage'))
const DriverDashboardPage = lazy(() => import('./pages/DriverDashboardPage'))
const CustomerFacingDisplayPage = lazy(() => import('./pages/CustomerFacingDisplayPage'))
const NotFoundPage = lazy(() => import('./pages/NotFoundPage'))

import ProtectedRoute from './components/ProtectedRoute'
import { ADMIN_CONSOLE_ROLES, MANAGEMENT_ROLES, SHOP_FLOOR_ROLES, type Role } from './services/authStore'

const DRIVER_PORTAL_ROLES: Role[] = ['DRIVER', ...MANAGEMENT_ROLES]

export type SubdomainMode = 'admin' | 'pos' | 'storefront'

export function detectSubdomain(): SubdomainMode {
  if (typeof window === 'undefined') return 'storefront'
  const hostname = window.location.hostname.toLowerCase()
  if (hostname.startsWith('admin.') || hostname === 'admin.localhost') return 'admin'
  if (
    hostname.startsWith('pos.') ||
    hostname.startsWith('till.') ||
    hostname.startsWith('staff.') ||
    hostname === 'pos.localhost'
  ) {
    return 'pos'
  }
  return 'storefront'
}

export default function App() {
  const subdomain = detectSubdomain()

  return (
    <ErrorBoundary>
      <BrowserRouter>
        <CartProvider>
          <Suspense
            fallback={
              <div className="flex min-h-[60vh] items-center justify-center">
                <div className="h-8 w-8 animate-spin rounded-full border-2 border-amber-500 border-t-transparent" />
              </div>
            }
          >
            {/* SUBDOMAIN 1: ADMIN MANAGEMENT (admin.justspuds.uk) */}
            {subdomain === 'admin' ? (
              <Routes>
                <Route
                  path="/"
                  element={
                    <ProtectedRoute allowedRoles={ADMIN_CONSOLE_ROLES} requireAdminVault portalName="Management Admin Console" loginTab="admin">
                      <AdminPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="admin/*"
                  element={
                    <ProtectedRoute allowedRoles={ADMIN_CONSOLE_ROLES} requireAdminVault portalName="Management Admin Console" loginTab="admin">
                      <AdminPage />
                    </ProtectedRoute>
                  }
                />
                <Route path="login" element={<LoginPage />} />
                <Route
                  path="*"
                  element={
                    <ProtectedRoute allowedRoles={ADMIN_CONSOLE_ROLES} requireAdminVault portalName="Management Admin Console" loginTab="admin">
                      <AdminPage />
                    </ProtectedRoute>
                  }
                />
              </Routes>
            ) : subdomain === 'pos' ? (
              /* SUBDOMAIN 2: IN-STORE TILL & KITCHEN (pos.justspuds.uk / till.justspuds.uk) */
              <Routes>
                <Route
                  path="/"
                  element={
                    <ProtectedRoute allowedRoles={SHOP_FLOOR_ROLES} requireStoreTerminal portalName="Food Till & POS" loginTab="staff">
                      {/* A device paired as the kitchen screen opens on the kitchen screen. */}
                      {isKitchenScreenDevice() ? <Navigate to="/staff" replace /> : <StaffPOSPage />}
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="pos/*"
                  element={
                    <ProtectedRoute allowedRoles={SHOP_FLOOR_ROLES} requireStoreTerminal portalName="Food Till & POS" loginTab="staff">
                      <StaffPOSPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="till/*"
                  element={
                    <ProtectedRoute allowedRoles={SHOP_FLOOR_ROLES} requireStoreTerminal portalName="Food Till & POS" loginTab="staff">
                      <StaffPOSPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="staff/*"
                  element={
                    <ProtectedRoute allowedRoles={SHOP_FLOOR_ROLES} requireStoreTerminal portalName="Kitchen Display System" loginTab="staff">
                      <StaffKDSPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="cfd"
                  element={
                    <ProtectedRoute allowedRoles={SHOP_FLOOR_ROLES} requireStoreTerminal portalName="Customer Facing Display" loginTab="staff">
                      <CustomerFacingDisplayPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="customer-display"
                  element={
                    <ProtectedRoute allowedRoles={SHOP_FLOOR_ROLES} requireStoreTerminal portalName="Customer Facing Display" loginTab="staff">
                      <CustomerFacingDisplayPage />
                    </ProtectedRoute>
                  }
                />
                {/* Back office on the till's own address: same paired device, same
                    sign-in — no second pairing or login on admin.justspuds.uk. */}
                <Route
                  path="admin/*"
                  element={
                    <ProtectedRoute allowedRoles={ADMIN_CONSOLE_ROLES} requireAdminVault portalName="Back office" loginTab="admin">
                      <AdminPage />
                    </ProtectedRoute>
                  }
                />
                <Route path="login" element={<LoginPage />} />
                <Route
                  path="*"
                  element={
                    <ProtectedRoute allowedRoles={SHOP_FLOOR_ROLES} requireStoreTerminal portalName="Food Till & POS" loginTab="staff">
                      <StaffPOSPage />
                    </ProtectedRoute>
                  }
                />
              </Routes>
            ) : (
              /* SUBDOMAIN 3: PUBLIC CUSTOMER STOREFRONT & SECURED PORTAL PATHS */
              <Routes>
                <Route element={<Layout />}>
                  <Route index element={<HomePage />} />
                  <Route path="menu" element={<MenuPage />} />
                  <Route path="menu/:id" element={<ProductPage />} />
                  <Route path="build" element={<BuildPage />} />
                  <Route path="story" element={<StoryPage />} />
                  <Route path="find-us" element={<FindUsPage />} />
                  <Route path="track/:orderId" element={<OrderTrackingPage />} />
                  <Route path="track" element={<OrderTrackingPage />} />
                  <Route path="*" element={<NotFoundPage />} />
                </Route>

                <Route
                  path="admin"
                  element={
                    <ProtectedRoute allowedRoles={ADMIN_CONSOLE_ROLES} requireAdminVault portalName="Management Admin Console" loginTab="admin">
                      <AdminPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="pos"
                  element={
                    <ProtectedRoute allowedRoles={SHOP_FLOOR_ROLES} requireStoreTerminal portalName="Food Till & POS" loginTab="staff">
                      <StaffPOSPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="till"
                  element={
                    <ProtectedRoute allowedRoles={SHOP_FLOOR_ROLES} requireStoreTerminal portalName="Food Till & POS" loginTab="staff">
                      <StaffPOSPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="staff"
                  element={
                    <ProtectedRoute allowedRoles={SHOP_FLOOR_ROLES} requireStoreTerminal portalName="Kitchen Display System" loginTab="staff">
                      <StaffKDSPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="cfd"
                  element={
                    <ProtectedRoute allowedRoles={SHOP_FLOOR_ROLES} requireStoreTerminal portalName="Customer Facing Display" loginTab="staff">
                      <CustomerFacingDisplayPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="customer-display"
                  element={
                    <ProtectedRoute allowedRoles={SHOP_FLOOR_ROLES} requireStoreTerminal portalName="Customer Facing Display" loginTab="staff">
                      <CustomerFacingDisplayPage />
                    </ProtectedRoute>
                  }
                />
                {/* Delivery drivers use their own phones: driver PIN, no in-store device lock. */}
                <Route
                  path="driver"
                  element={
                    <ProtectedRoute allowedRoles={DRIVER_PORTAL_ROLES} portalName="Driver App" loginTab="staff">
                      <DriverDashboardPage />
                    </ProtectedRoute>
                  }
                />
                <Route path="login" element={<LoginPage />} />
              </Routes>
            )}
          </Suspense>
          {/* Prints receipts / tickets straight away (no preview pop-up). */}
          <ReceiptPrintHost />
          {/* All-day staff screens: offer a reload when a new version is live. */}
          {(subdomain !== 'storefront' || isStaffPath()) && <UpdateBanner />}
        </CartProvider>
      </BrowserRouter>
    </ErrorBoundary>
  )
}

