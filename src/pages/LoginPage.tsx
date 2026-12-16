import PinInput from '../components/PinInput'
import { useState, useEffect, useCallback } from 'react'
import { useNavigate, useSearchParams, Link } from 'react-router-dom'
import {
  signInWithPin,
  usingServerSignIn,
  loginAdminConsoleVerified,
  loginWithGoogle,
  getCurrentUser,
  homePortalForRole,
  isAdminConsoleRole,
  MANAGEMENT_ROLES,
  SHOP_FLOOR_ROLES,
} from '../services/authStore'
import { useDocumentMeta } from '../hooks/useDocumentMeta'
import FixedAmbientBackdrop from '../components/FixedAmbientBackdrop'
import { detectSubdomain } from '../App'
import { playPOSTouchTone } from '../services/printerBridge'
import FullscreenButton from '../components/FullscreenButton'
import {
  getLocalDeviceName,
  isTerminalEnrolled,
  isStoreHardwareLockEnforced,
  hasAdminPasskey,
} from '../services/terminalLockStore'
import { isDevicePaired, isServerAuth, subscribeServerAuth } from '../services/serverAuthState'
import PairDeviceScreen from '../components/PairDeviceScreen'
import { LOGO_SMALL } from '../data/webpImages'

export default function LoginPage() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const subdomain = detectSubdomain()
  const tabParam = params.get('tab')
  // Only ever go back to a path on this site: "//evil.com" or "/\evil.com" would leave it.
  const requested = params.get('redirect') || ''
  const rawRedirect = /^\/(?![/\\])[^\\\s]*$/.test(requested) ? requested : ''

  const portalMode: 'admin' | 'pos' | 'customer' =
    subdomain === 'admin' || tabParam === 'admin' || rawRedirect.startsWith('/admin')
      ? 'admin'
      : subdomain === 'pos' ||
        tabParam === 'staff' ||
        ['/pos', '/till', '/staff', '/cfd', '/customer-display', '/driver'].some((p) => rawRedirect.startsWith(p))
      ? 'pos'
      : 'customer'

  const isDriverTarget = rawRedirect.startsWith('/driver')
  const defaultTarget =
    portalMode === 'admin'
      ? subdomain === 'admin'
        ? '/'
        : rawRedirect || '/admin'
      : portalMode === 'pos'
      ? subdomain === 'pos'
        ? '/'
        : rawRedirect || '/pos'
      : rawRedirect || '/'

  useDocumentMeta({
    title:
      portalMode === 'pos'
        ? 'Store Till & POS Station Sign In | Just Spuds'
        : portalMode === 'admin'
        ? 'Store Admin Security Gate | Just Spuds'
        : 'Sign In | Just Spuds Aylesbury',
    description: 'Secure sign in for Just Spuds Aylesbury portals.',
  })

  // PIN & Passkey state
  const [pin, setPin] = useState('')
  const [passkey, setPasskey] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [loadingGoogle, setLoadingGoogle] = useState(false)
  const [timeStr, setTimeStr] = useState(() =>
    new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
  )

  const terminalEnrolled = isTerminalEnrolled()
  const hardwareLockActive = isStoreHardwareLockEnforced() && !isDriverTarget
  const [passkeyRequested, setPasskeyRequested] = useState(false)
  const [verifying, setVerifying] = useState(false)
  // Server sign-in: PINs only work on a device the shop has paired.
  const [serverMode, setServerMode] = useState(() => isServerAuth())
  const [paired, setPaired] = useState(() => isDevicePaired())
  const needsPairing = serverMode && !paired && portalMode !== 'customer'

  useEffect(() => {
    const unsub = subscribeServerAuth(() => {
      setServerMode(isServerAuth())
      // Pairing itself is reported by the pairing screen once enrolment is done too.
      if (!isDevicePaired()) setPaired(false)
    })
    void usingServerSignIn().then((on) => setServerMode(on))
    return unsub
  }, [])
  const requirePasskey = (portalMode === 'admin' || (portalMode === 'pos' && hardwareLockActive && !terminalEnrolled)) && (hasAdminPasskey() || passkeyRequested)

  // Keep live clock running for POS terminal aesthetic
  useEffect(() => {
    const timer = setInterval(() => {
      setTimeStr(new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' }))
    }, 1000)
    return () => clearInterval(timer)
  }, [])

  const submitPinLogin = useCallback(
    async (pinToUse: string) => {
      const cleanPin = pinToUse.trim()
      if (!cleanPin || verifying) return

      // Admin console, or the owner enrolling a new store device: checked against
      // the shop's security settings on the server (passkey), not just this browser.
      const adminGate = portalMode === 'admin' || (portalMode === 'pos' && hardwareLockActive && !terminalEnrolled)
      if (adminGate) {
        setVerifying(true)
        const res = await loginAdminConsoleVerified(cleanPin, requirePasskey ? passkey : undefined)
        setVerifying(false)
        if (res.ok) {
          playPOSTouchTone('action')
          navigate(defaultTarget, { replace: true })
        } else {
          if (res.needPasskey) setPasskeyRequested(true)
          setError(
            portalMode === 'pos' && !res.needPasskey
              ? '🔒 This device is not enrolled as a store terminal yet. Only the Store Admin PIN can enrol new store hardware.'
              : res.message || 'Invalid Admin PIN. Only Store Admin can access this console.',
          )
          playPOSTouchTone('numpad')
          setPin('')
        }
        return
      }

      if (portalMode === 'pos') {

        // The till and kitchen admit shop-floor staff only. The courier hub
        // (/driver) admits drivers and managers — a driver PIN is still refused on the till.
        const allowedRoles = isDriverTarget ? (['DRIVER', ...MANAGEMENT_ROLES] as const) : SHOP_FLOOR_ROLES
        setVerifying(true)
        const res = await signInWithPin(cleanPin, [...allowedRoles])
        setVerifying(false)
        if (res.ok) {
          playPOSTouchTone('action')
          navigate(defaultTarget, { replace: true })
        } else {
          setError(res.message || 'Invalid PIN. Only authorized Manager, Staff, or Admin PINs can sign in.')
          playPOSTouchTone('numpad')
          setPin('')
        }
      }
    },
    [portalMode, requirePasskey, passkey, defaultTarget, navigate, hardwareLockActive, terminalEnrolled, isDriverTarget, verifying, serverMode],
  )

  const handleKeypadPress = useCallback((num: string) => {
    playPOSTouchTone('numpad')
    setError(null)
    setPin((prev) => (prev.length < 8 ? prev + num : prev))
  }, [])

  const handleClear = useCallback(() => {
    playPOSTouchTone('tap')
    setPin('')
    setError(null)
  }, [])

  const handleBackspace = useCallback(() => {
    playPOSTouchTone('tap')
    setPin((prev) => prev.slice(0, -1))
    setError(null)
  }, [])

  // Support physical keyboard numpad on POS & Admin login screens
  useEffect(() => {
    if (portalMode === 'customer' || needsPairing) return
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return
      if (/^\d$/.test(e.key)) {
        e.preventDefault()
        handleKeypadPress(e.key)
      } else if (e.key === 'Backspace') {
        e.preventDefault()
        handleBackspace()
      } else if (e.key === 'Escape') {
        e.preventDefault()
        handleClear()
      } else if (e.key === 'Enter' && pin.length >= 4) {
        e.preventDefault()
        submitPinLogin(pin)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [portalMode, pin, handleKeypadPress, handleBackspace, handleClear, submitPinLogin, needsPairing])

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    submitPinLogin(pin)
  }

  const handleGoogleSignIn = async () => {
    setLoadingGoogle(true)
    setError(null)
    try {
      const res = await loginWithGoogle()
      if (res.ok && res.user) {
        navigate(defaultTarget || homePortalForRole(res.user.role) || '/')
      } else {
        setError(res.message || 'Google sign in failed.')
      }
    } catch (err: any) {
      setError(err.message || 'An unexpected error occurred during Google sign in.')
    } finally {
      setLoadingGoogle(false)
    }
  }

  const currentUser = getCurrentUser()

  /* =========================================================================
     VIEW 1: DEDICATED IN-STORE POS & STAFF TERMINAL (/pos, /staff, /driver)
     - 100% viewport height, NO scrollbar, NO customer links, NO admin tabs.
     - Enforces Store Hardware Enrollment for in-store till & KDS.
     ========================================================================= */
  if (portalMode === 'pos') {
    return (
      <div className="relative h-[100dvh] w-screen overflow-hidden flex flex-col justify-between items-center bg-[#081A12] font-body text-slate-100 select-none p-3 sm:p-4">
        <FixedAmbientBackdrop variant="portal" />

        {/* TOP STATUS BAR */}
        <header className="relative z-10 w-full flex items-center justify-between border-b border-white/10 pb-2 px-2 shrink-0">
          <div className="flex min-w-0 items-center gap-3">
            <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#F5C044] text-xl font-black text-ink shadow-sm">
              🥔
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="whitespace-nowrap font-display text-sm font-black tracking-wider text-white">JUST SPUDS</span>
                <span className="hidden sm:inline rounded bg-[#F5C044]/20 px-1.5 py-0.5 text-[10px] font-black uppercase tracking-wider text-[#F7CC63] border border-[#F5C044]/30">
                  IN-STORE POS REGISTER
                </span>
                <span
                  className={`rounded px-1.5 py-0.5 text-[10px] font-black uppercase tracking-wider border ${
                    terminalEnrolled
                      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
                      : 'bg-rose-500/20 text-rose-300 border-rose-500/30'
                  }`}
                >
                  {terminalEnrolled ? '✓ Shop device' : '🔒 Not a shop device yet'}
                </span>
              </div>
              <p className="truncate text-[11px] text-slate-400">
                {getLocalDeviceName()}<span className="hidden sm:inline"> &bull; Market Square, Aylesbury</span>
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-3">
            <div className="hidden sm:flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-1 font-mono text-xs text-[#F7CC63]">
              <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
              <span>{timeStr}</span>
            </div>
            <FullscreenButton />
          </div>
        </header>

        {/* CENTER AUTHENTICATION CARD (FITS 100% WITHOUT SCROLLING) */}
        <main className="relative z-10 flex-1 min-h-0 w-full flex items-center justify-center overflow-y-auto py-2">
          {needsPairing ? (
            <PairDeviceScreen portal={isDriverTarget ? 'driver' : 'pos'} onDone={() => setPaired(true)} />
          ) : (
          <div className="w-full max-w-sm rounded-3xl border border-[#D9A430]/30 bg-[#0E291E]/95 p-4 sm:p-6 shadow-2xl backdrop-blur-xl flex flex-col justify-center">
            {/* Terminal Title */}
            <div className="text-center mb-3">
              <div className="mx-auto mb-2 grid h-12 w-12 place-items-center rounded-2xl bg-[#F5C044] text-2xl shadow-lg ring-2 ring-[#F5C044]/50">
                👨‍🍳
              </div>
              <h1 className="text-lg sm:text-xl font-black text-white uppercase tracking-wider">
                In-Store Till Sign-In
              </h1>
              <p className="text-[11px] text-slate-400">
                {hardwareLockActive && !terminalEnrolled
                  ? '🔒 Device not enrolled — Enter Store Admin PIN to enroll this store machine'
                  : 'Enter your 4–8 digit PIN to unlock store terminal'}
              </p>
            </div>

            {/* If currently signed in on an enrolled terminal, offer fast continue */}
            {currentUser && SHOP_FLOOR_ROLES.includes(currentUser.role) && (!hardwareLockActive || terminalEnrolled) && (
              <div className="mb-3 rounded-xl border border-emerald-500/30 bg-emerald-950/40 p-2 text-center text-xs text-emerald-200 flex items-center justify-between">
                <span>Signed in as <strong>{currentUser.name}</strong></span>
                <button
                  type="button"
                  onClick={() => navigate(defaultTarget, { replace: true })}
                  className="rounded-lg bg-emerald-600 px-2 py-0.5 font-bold text-white text-[11px] hover:bg-emerald-500"
                >
                  Open Till &rarr;
                </button>
              </div>
            )}

            {/* PIN Dots Indicator (supports 4–8 digits) */}
            <div className="mb-3 flex justify-center gap-2.5">
              {Array.from({ length: Math.max(4, pin.length) }).map((_, idx) => {
                const filled = pin.length > idx
                return (
                  <div
                    key={idx}
                    className={`h-3.5 w-3.5 rounded-full border-2 transition-all duration-150 ${
                      filled
                        ? 'border-[#F5C044] bg-[#F5C044] shadow-glow scale-110'
                        : 'border-slate-600 bg-[#163829]'
                    }`}
                  />
                )
              })}
            </div>

            {/* Error Message */}
            {error && (
              <div className="mb-3 rounded-xl border border-red-500/40 bg-red-950/60 p-2 text-center text-[11px] font-semibold text-red-200">
                {error}
              </div>
            )}

            {/* Numeric Keypad (Optimized Touch Targets) */}
            <form onSubmit={handleManualSubmit} className="space-y-2">
              <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
                {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((num) => (
                  <button
                    key={num}
                    type="button"
                    onClick={() => handleKeypadPress(num)}
                    className="h-11 sm:h-12 rounded-2xl border border-white/10 bg-[#163829]/80 font-mono text-lg sm:text-xl font-black text-white hover:bg-[#1D4433] active:scale-95 active:bg-[#F5C044] active:text-slate-950 transition shadow-sm"
                  >
                    {num}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={handleClear}
                  className="h-11 sm:h-12 rounded-2xl border border-rose-500/30 bg-rose-950/40 font-body text-xs font-bold text-rose-300 hover:bg-rose-900/60 active:scale-95 transition"
                >
                  Clear
                </button>
                <button
                  type="button"
                  onClick={() => handleKeypadPress('0')}
                  className="h-11 sm:h-12 rounded-2xl border border-white/10 bg-[#163829]/80 font-mono text-lg sm:text-xl font-black text-white hover:bg-[#1D4433] active:scale-95 active:bg-[#F5C044] active:text-slate-950 transition shadow-sm"
                >
                  0
                </button>
                <button
                  type="button"
                  onClick={handleBackspace}
                  className="h-11 sm:h-12 rounded-2xl border border-white/10 bg-[#163829]/80 font-body text-sm font-bold text-[#F7CC63] hover:bg-[#1D4433] active:scale-95 transition"
                  title="Backspace"
                >
                  ⌫
                </button>
              </div>

              <button
                type="submit"
                disabled={pin.length < 4}
                className="w-full rounded-2xl bg-[#F5C044] py-2.5 sm:py-3 font-body text-xs font-black uppercase tracking-wider text-slate-950 shadow-glow hover:bg-[#F7CC63] active:scale-[0.99] transition mt-2 disabled:opacity-40"
              >
                {verifying
                  ? 'Checking…'
                  : hardwareLockActive && !terminalEnrolled
                  ? 'Check manager PIN & set up this device →'
                  : 'Unlock Store Terminal →'}
              </button>
            </form>
          </div>
          )}
        </main>

        {/* BOTTOM TERMINAL FOOTER */}
        <footer className="relative z-10 w-full border-t border-white/10 pt-2 px-2 flex items-center justify-between text-[11px] text-slate-500 shrink-0">
          <span>Shop devices only</span>
          <span className="font-mono text-slate-400">Just Spuds till</span>
        </footer>
      </div>
    )
  }

  /* =========================================================================
     VIEW 2: DEDICATED STORE ADMIN SECURITY VAULT (/admin)
     - Strictly Admin / Owner ONLY (No Cashiers, Kitchen Staff, Drivers, or Supervisors).
     - Enforces Admin Vault session + optional Secondary Admin Master Passkey.
     ========================================================================= */
  if (portalMode === 'admin') {
    return (
      <div className="relative h-[100dvh] w-screen overflow-hidden flex flex-col justify-between items-center bg-[#081A12] font-body text-slate-100 select-none p-4">
        <FixedAmbientBackdrop variant="portal" />

        <header className="relative z-10 w-full flex items-center justify-between border-b border-white/10 pb-2 px-2 shrink-0">
          <div className="flex items-center gap-3">
            <div className="grid h-9 w-9 place-items-center rounded-xl bg-[#F5C044] text-xl font-black text-ink shadow-sm">
              🛡️
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-display text-sm font-black tracking-wider text-white">JUST SPUDS</span>
                <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-black uppercase tracking-wider text-rose-300 border border-rose-500/30">
                  MANAGERS ONLY
                </span>
              </div>
              <p className="text-[11px] text-slate-400">Owner and managers &bull; locks after 15 minutes idle</p>
            </div>
          </div>
          <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-1 font-mono text-xs text-[#F7CC63]">
            <span>{timeStr}</span>
          </div>
        </header>

        <main className="relative z-10 flex-1 min-h-0 w-full flex items-center justify-center overflow-y-auto py-2">
          {needsPairing ? (
            <PairDeviceScreen portal="admin" onDone={() => setPaired(true)} />
          ) : (
          <div className="w-full max-w-sm rounded-3xl border border-[#D9A430]/30 bg-[#0E291E]/95 p-6 shadow-2xl backdrop-blur-xl flex flex-col justify-center">
            <div className="text-center mb-4">
              <div className="mx-auto mb-2 grid h-12 w-12 place-items-center rounded-2xl bg-[#F5C044] text-2xl shadow-lg ring-2 ring-[#F5C044]/50">
                🔒
              </div>
              <h1 className="text-xl font-black text-white uppercase tracking-wider">Back office</h1>
              <p className="text-xs text-slate-400 mt-0.5">
                Enter your manager PIN
              </p>
            </div>

            {currentUser && !isAdminConsoleRole(currentUser.role) && (
              <div className="mb-3 rounded-xl border border-[#D9A430]/40 bg-[#0A1F17]/50 p-2 text-center text-[11px] text-[#EFE0B0]">
                ⚠️ Currently signed in on till as <strong>{currentUser.name} ({currentUser.role})</strong>. Only an Admin PIN can unlock this console.
              </div>
            )}

            {error && (
              <div className="mb-3 rounded-xl border border-red-500/40 bg-red-950/60 p-2.5 text-center text-xs font-semibold text-red-200">
                {error}
              </div>
            )}

            {/* PIN Dots (4–8 digits) */}
            <div className="mb-3 flex justify-center gap-2.5">
              {Array.from({ length: Math.max(4, pin.length) }).map((_, idx) => (
                <div
                  key={idx}
                  className={`h-3.5 w-3.5 rounded-full border-2 transition-all duration-150 ${
                    pin.length > idx
                      ? 'border-[#F5C044] bg-[#F5C044] shadow-glow scale-110'
                      : 'border-slate-600 bg-[#163829]'
                  }`}
                />
              ))}
            </div>

            <form onSubmit={handleManualSubmit} className="space-y-2.5">
              {requirePasskey && (
                <div>
                  <PinInput inputMode="text"
                    value={passkey}
                    onChange={(e) => setPasskey(e.target.value)}
                    placeholder="Admin Master Passkey (Required)"
                    aria-label="Admin Master Passkey"
                    className="w-full rounded-xl border border-[#F5C044]/40 bg-[#081A12] px-3 py-2 text-center font-mono text-xs text-white focus:border-[#F5C044] focus:outline-none"
                  />
                </div>
              )}

              <div className="grid grid-cols-3 gap-2">
                {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((num) => (
                  <button
                    key={num}
                    type="button"
                    onClick={() => handleKeypadPress(num)}
                    className="h-11 rounded-2xl border border-white/10 bg-[#163829]/80 font-mono text-xl font-bold text-white hover:bg-[#1D4433] active:scale-95 active:bg-[#F5C044] active:text-slate-950 transition"
                  >
                    {num}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={handleClear}
                  className="h-11 rounded-2xl border border-rose-500/30 bg-rose-950/40 font-body text-xs font-bold text-rose-300 hover:bg-rose-900/60 active:scale-95 transition"
                >
                  Clear
                </button>
                <button
                  type="button"
                  onClick={() => handleKeypadPress('0')}
                  className="h-11 rounded-2xl border border-white/10 bg-[#163829]/80 font-mono text-xl font-bold text-white hover:bg-[#1D4433] active:scale-95 active:bg-[#F5C044] active:text-slate-950 transition"
                >
                  0
                </button>
                <button
                  type="button"
                  onClick={handleBackspace}
                  className="h-11 rounded-2xl border border-white/10 bg-[#163829]/80 font-body text-sm font-bold text-[#F7CC63] hover:bg-[#1D4433] active:scale-95 transition"
                >
                  ⌫
                </button>
              </div>

              <button
                type="submit"
                disabled={pin.length < 4}
                className="w-full rounded-2xl bg-[#F5C044] py-3 font-body text-xs font-black uppercase tracking-wider text-slate-950 shadow-glow hover:bg-[#F7CC63] transition mt-2 disabled:opacity-40"
              >
                {verifying ? 'Checking…' : <>Open back office &rarr;</>}
              </button>
            </form>
          </div>
          )}
        </main>

        <footer className="relative z-10 w-full border-t border-white/10 pt-2 px-2 flex items-center justify-between text-xs text-slate-500 shrink-0">
          <span>Managers only</span>
          <span className="font-mono text-slate-400">Back office</span>
        </footer>
      </div>
    )
  }

  /* =========================================================================
     VIEW 3: PUBLIC STOREFRONT CUSTOMER LOGIN (www.justspuds.uk)
     - 1-Click Google sign in, customer favorites and order history.
     ========================================================================= */
  return (
    <div className="relative min-h-[100svh] flex flex-col items-center justify-center bg-[#FAF8F4] px-4 py-12 select-none">
      <div className="editorial-card w-full max-w-md rounded-[32px] p-8 sm:p-10 space-y-6">
        <div className="text-center">
          <img
            src={LOGO_SMALL}
            alt="Just Spuds"
            className="mx-auto mb-4 h-16 w-16 rounded-full object-cover ring-2 ring-[#0E291E]/10 shadow-sm"
          />
          <p className="font-editorial text-[11px] font-bold uppercase tracking-[0.22em] text-[#1D5C3E]">
            Just Spuds · Aylesbury
          </p>
          <h1 className="mt-2 font-editorial text-[32px] font-extrabold text-[#0E291E]">Customer Account</h1>
          <p className="font-editorial text-[14px] text-[#4E5C55] mt-1.5">
            Fast checkout, saved details, and live order tracking.
          </p>
        </div>

        {currentUser && (
          <div className="rounded-2xl bg-[#EAF3EE] border border-[#1D5C3E]/20 p-4 text-xs text-[#0E291E] flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="font-bold truncate">Signed in as {currentUser.name}</p>
              <p className="text-[11px] text-[#4E5C55] truncate">{currentUser.email}</p>
            </div>
            <Link
              to="/menu"
              className="shrink-0 rounded-full bg-[#0E291E] text-white px-4 py-2 text-[11px] font-bold hover:bg-[#183D2E]"
            >
              Menu →
            </Link>
          </div>
        )}

        <div className="space-y-4">
          {error && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs text-rose-700 font-editorial">
              {error}
            </div>
          )}

          <button
            type="button"
            disabled={loadingGoogle}
            onClick={handleGoogleSignIn}
            className="w-full rounded-full border border-[#0E291E]/15 bg-white py-3.5 px-5 font-editorial text-[13px] font-bold text-[#0E291E] shadow-xs hover:border-[#0E291E] hover:bg-[#FAF8F4] active:scale-[0.99] transition flex items-center justify-center gap-3 disabled:opacity-60"
          >
            {loadingGoogle ? (
              <div className="flex items-center gap-2">
                <div className="h-4 w-4 animate-spin rounded-full border-2 border-[#1D5C3E] border-t-transparent" />
                <span>Signing in with Google…</span>
              </div>
            ) : (
              <>
                <svg className="h-5 w-5" viewBox="0 0 24 24">
                  <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z" />
                  <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.25v3.15C3.26 21.36 7.34 24 12 24Z" />
                  <path fill="#FBBC05" d="M5.28 14.27c-.25-.72-.38-1.49-.38-2.27s.13-1.55.38-2.27V6.58H1.25C.45 8.18 0 10.04 0 12s.45 3.82 1.25 5.42l4.03-3.15Z" />
                  <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.34 0 3.26 2.64 1.25 6.58l4.03 3.15c.95-2.83 3.6-4.98 6.72-4.98Z" />
                </svg>
                <span>Continue with Google</span>
              </>
            )}
          </button>
        </div>

        <div className="border-t border-[#0E291E]/10 pt-5 text-center">
          <Link to="/" className="font-editorial text-[12px] font-bold text-[#4E5C55] hover:text-[#0E291E] transition">
            ← Return to storefront
          </Link>
        </div>
      </div>
    </div>
  )
}
