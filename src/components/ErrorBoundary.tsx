import { Component, type ErrorInfo, type ReactNode } from 'react'
import { getBusinessDetails } from '../services/menuStore'
import { canReloadSafely, isMissingFileError, isStaffAddress, recoveryReload } from '../services/appUpdate'
import { SITE } from '../data/site'

interface Props {
  children: ReactNode
  fallback?: ReactNode
}

interface State {
  hasError: boolean
  error: Error | null
  /** Checking for a new version, or already reloading. */
  updating: boolean
  /** "Reload" was tapped with no internet and no copy of the app on this device. */
  noInternet: boolean
}

const isCustomerScreen = () => /^\/(cfd|customer-display)(\/|$)/.test(window.location.pathname)

export default class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    error: null,
    updating: false,
    noInternet: false,
  }

  private timers: number[] = []

  public static getDerivedStateFromError(error: Error): Partial<State> {
    return { hasError: true, error, updating: isMissingFileError(error), noInternet: false }
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('Antigravity Caught UI Render Exception:', error, errorInfo)
    if (this.props.fallback) return
    const missing = isMissingFileError(error)
    if (missing) void this.recover()
    // Nobody may be standing at a kitchen or customer screen to press the button.
    if (isStaffAddress()) {
      if (!missing) this.timers.push(window.setTimeout(this.recover, 10_000))
      this.timers.push(window.setInterval(this.recover, 60_000))
    }
    if (missing || isStaffAddress()) window.addEventListener('online', this.recover)
  }

  public componentWillUnmount() {
    this.stopRecovering()
  }

  private stopRecovering() {
    this.timers.forEach((t) => window.clearTimeout(t))
    this.timers = []
    window.removeEventListener('online', this.recover)
  }

  /** The screen is already lost here, so a reload interrupts nothing. */
  private recover = async () => {
    const going = await recoveryReload({ evenIfBusy: true })
    if (this.state.updating !== going) this.setState({ updating: going })
  }

  private handleReset = async () => {
    if (!(await canReloadSafely())) {
      this.setState({ noInternet: true })
      return
    }
    window.location.reload()
  }

  /** Back to the screen before this one, without a reload: that one is still loaded. */
  private handleBack = () => {
    window.addEventListener(
      'popstate',
      () => {
        this.stopRecovering()
        this.setState({ hasError: false, error: null, updating: false, noInternet: false })
      },
      { once: true },
    )
    window.history.back()
  }

  private renderStaff(missing: boolean) {
    if (this.state.updating || isCustomerScreen()) {
      return (
        <div role="status" className="flex min-h-screen items-center justify-center bg-[#081A12] p-6 text-center font-body">
          <p className="text-2xl font-black text-[#F5C044]">{isCustomerScreen() ? 'One moment, please…' : 'Updating…'}</p>
        </div>
      )
    }
    const offline = this.state.noInternet || !navigator.onLine
    const button = 'min-h-14 w-full rounded-2xl px-4 py-3 text-base font-black transition'
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#081A12] p-6 font-body text-slate-100">
        <div role="alert" className="w-full max-w-md space-y-4 rounded-3xl border border-[#F5C044]/30 bg-[#0E291E] p-6 text-center shadow-2xl">
          <h1 className="text-2xl font-black text-white">{offline ? 'No internet' : 'This screen stopped'}</h1>
          <p className="text-sm leading-relaxed text-slate-300">
            {offline
              ? 'This screen needs the internet to open. It comes back by itself when the connection returns.'
              : 'Your open sale and saved sales are kept on this device. Reload to carry on.'}
          </p>
          {missing && window.history.length > 1 && (
            <button type="button" onClick={this.handleBack} className={`${button} bg-[#F5C044] text-slate-950 hover:bg-[#F7CC63]`}>
              Go back
            </button>
          )}
          <button
            type="button"
            onClick={() => void this.handleReset()}
            className={`${button} ${missing ? 'border border-white/20 bg-white/5 text-white hover:bg-white/15' : 'bg-[#F5C044] text-slate-950 hover:bg-[#F7CC63]'}`}
          >
            Reload the till
          </button>
          <p className="break-words text-xs text-slate-500">{this.state.error?.message}</p>
        </div>
      </div>
    )
  }

  public render() {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback
      }

      const missing = isMissingFileError(this.state.error)
      if (isStaffAddress()) return this.renderStaff(missing)
      if (missing) {
        const offline = this.state.noInternet || !navigator.onLine
        return (
          <div className="min-h-[80vh] flex items-center justify-center p-6 bg-paper">
            <div role="status" className="w-full max-w-md rounded-3xl border border-ink/10 bg-white p-8 text-center shadow-2xl">
              <h2 className="display text-2xl text-ink">
                {this.state.updating ? 'Updating…' : offline ? 'No internet connection' : 'We have just updated the site'}
              </h2>
              {!this.state.updating && (
                <>
                  <p className="mt-2 font-body text-sm text-slate-600">
                    {offline ? 'Check your connection, then try again.' : 'Tap below to carry on.'} Your basket is saved.
                  </p>
                  <button
                    type="button"
                    onClick={() => void this.handleReset()}
                    className="mt-6 min-h-12 w-full rounded-full bg-[#0E291E] px-6 py-3 font-body text-sm font-black text-white transition hover:bg-[#163829]"
                  >
                    {offline ? 'Try again' : 'Refresh'}
                  </button>
                </>
              )}
            </div>
          </div>
        )
      }

      return (
        <div className="min-h-[80vh] flex items-center justify-center p-6 bg-paper">
          <div className="w-full max-w-lg rounded-3xl border border-ink/10 bg-white p-8 sm:p-10 shadow-2xl text-center">
            <div className="mx-auto mb-4 grid h-16 w-16 place-items-center rounded-2xl bg-[#F5C044]/20 text-3xl">
              🥔
            </div>
            
            <span className="font-body text-[11px] font-black uppercase tracking-wider text-[#1D5C3E] bg-[#F2EFE8] px-3 py-1 rounded-full">
              Something Took an Unexpected Turn
            </span>

            <h2 className="display text-3xl text-ink mt-3">
              Don't worry, we're on it!
            </h2>

            <p className="font-body text-xs text-slate-600 mt-2 leading-relaxed">
              We encountered a temporary hiccup loading this screen. Your saved cart and orders are safe in your browser.
            </p>
            {this.state.noInternet && (
              <p role="status" className="mt-3 font-body text-sm font-bold text-[#1D5C3E]">
                No internet connection. Check it, then refresh again.
              </p>
            )}

            <div className="mt-6 flex flex-col sm:flex-row items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => void this.handleReset()}
                className="w-full sm:w-auto rounded-full bg-ink px-6 py-3 font-body text-xs font-black uppercase tracking-wider text-white shadow hover:bg-[#163829] transition"
              >
                ↻ Refresh &amp; Restore Page
              </button>

              <a
                href={getBusinessDetails().phoneHref}
                className="w-full sm:w-auto rounded-full border border-ink/15 bg-white px-6 py-3 font-body text-xs font-bold text-ink hover:bg-paper transition"
              >
                📞 Call Shop ({SITE.town})
              </a>
            </div>

            <p className="mt-6 font-mono text-[10px] text-slate-400 border-t border-ink/8 pt-4">
              Error code: {this.state.error?.message || 'UNEXPECTED_RENDER_EXCEPTION'}
            </p>
          </div>
        </div>
      )
    }

    return this.props.children
  }
}
