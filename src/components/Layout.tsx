import { useEffect, useRef } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { useLocation, useOutlet } from 'react-router-dom'
import Navbar from './Navbar'
import Footer from './Footer'
import OrderBar from './OrderBar'
import ScrollProgress from './ScrollProgress'
import CartDrawer from './CartDrawer'
import Toast from './Toast'
import MobileAppDock from './MobileAppDock'
import StaffPortalDock from './StaffPortalDock'
import CookieConsent from './CookieConsent'
import { useReducedMotion } from '../hooks/useReducedMotion'
import { useOrderNotifications } from '../hooks/useOrderNotifications'

const ease = [0.16, 1, 0.3, 1] as const

/**
 * Customer storefront page shell and silky route transitions.
 */
export default function Layout() {
  const location = useLocation()
  const outlet = useOutlet()
  const reduced = useReducedMotion()

  const toTop = () => window.scrollTo(0, 0)

  if (reduced) {
    return (
      <Shell>
        <TopOnChange pathname={location.pathname} />
        {outlet}
      </Shell>
    )
  }

  return (
    <Shell>
      <AnimatePresence mode="wait" initial={false} onExitComplete={toTop}>
        <motion.div
          key={location.pathname}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{
            duration: 0.36,
            ease,
            opacity: { duration: 0.25 },
          }}
        >
          {outlet}
        </motion.div>
      </AnimatePresence>
    </Shell>
  )
}

function Shell({ children }: { children: React.ReactNode }) {
  // Mounted once for the whole customer storefront, so order-status notifications
  // work on any page rather than only while the tracking page is open.
  useOrderNotifications()

  return (
    <div className="min-h-screen bg-[#F5F4F1] text-[#1E1E1C] selection:bg-[#E3B25A]/40 selection:text-[#1E1E1C]">
      <div className="grain" aria-hidden />
      <Navbar />
      <ScrollProgress />
      {/* No z-index here: it trapped every page pop-up (item customiser, receipts)
          underneath the fixed header and bottom bars. */}
      <main id="main" tabIndex={-1} className="relative min-h-[60svh] focus:outline-none">
        {children}
      </main>
      <Footer />
      {/* Room for whichever bottom bar is showing (phone tab bar or desktop order
          rail), so the end of the footer is never stuck underneath it. */}
      <div aria-hidden className="h-[calc(max(var(--dock-h,0px),var(--orderbar-h,0px))+var(--consent-h,0px))]" />
      <OrderBar />
      <CartDrawer />
      <Toast />
      <MobileAppDock />
      <StaffPortalDock />
      <CookieConsent />
    </div>
  )
}

/** Reduced-motion path: no transition to wait on, so reset on change. */
function TopOnChange({ pathname }: { pathname: string }) {
  const seen = useRef(pathname)
  useEffect(() => {
    if (seen.current !== pathname) {
      seen.current = pathname
      window.scrollTo(0, 0)
    }
  }, [pathname])
  return null
}
