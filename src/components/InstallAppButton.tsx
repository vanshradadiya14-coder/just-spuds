import { useState, useEffect } from 'react'
import {
  isRunningStandalone,
  canInstallApp,
  subscribeInstallPrompt,
  triggerInstallPrompt,
} from '../services/installPromptStore'

export default function InstallAppButton({ className }: { className?: string }) {
  const [canInstall, setCanInstall] = useState(() => canInstallApp())
  const [isStandalone, setIsStandalone] = useState(() => isRunningStandalone())
  const [showModal, setShowModal] = useState(false)

  useEffect(() => {
    return subscribeInstallPrompt((avail) => {
      setCanInstall(avail)
      setIsStandalone(isRunningStandalone())
    })
  }, [])

  if (isStandalone) {
    return null // Already running inside installed desktop app
  }

  const handleInstallClick = async () => {
    if (canInstall) {
      await triggerInstallPrompt()
    } else {
      setShowModal(true)
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={handleInstallClick}
        className={
          className ||
          'inline-flex items-center gap-1.5 rounded-xl border border-[#F5C044]/40 bg-[#F5C044]/15 px-3 py-1.5 font-body text-xs font-bold text-[#F7CC63] hover:bg-[#F5C044] hover:text-ink transition shadow-sm'
        }
        title="Install as dedicated Desktop Software / Till App"
      >
        <span aria-hidden>📲</span>
        <span>Install App</span>
      </button>

      {/* Instructions Modal if browser requires manual omnibox install */}
      {showModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="relative w-full max-w-md rounded-3xl border border-[#F5C044]/40 bg-[#0E291E] p-6 text-white shadow-2xl font-body">
            <button
              type="button"
              onClick={() => setShowModal(false)}
              className="absolute right-4 top-4 grid h-8 w-8 place-items-center rounded-full bg-white/10 text-white/70 hover:text-white"
            >
              ✕
            </button>

            <div className="mb-4 flex items-center gap-3">
              <div className="grid h-12 w-12 place-items-center rounded-2xl bg-[#F5C044] text-2xl text-ink font-black">
                🥔
              </div>
              <div>
                <h3 className="text-lg font-bold text-white">Install Just Spuds</h3>
                <p className="text-xs text-[#F5C044] font-semibold">Dedicated Standalone Mode</p>
              </div>
            </div>

            <p className="mb-4 text-xs text-slate-300 leading-relaxed">
              To install this software as a standalone desktop window without browser tabs:
            </p>

            <div className="space-y-3 rounded-2xl border border-white/10 bg-white/5 p-4 text-xs">
              <div className="flex items-start gap-2.5">
                <span className="font-bold text-[#F5C044] text-sm">1.</span>
                <div>
                  <p className="font-bold text-white">Browser Address Bar Icon</p>
                  <p className="text-slate-400">
                    Look at the far right of your address bar (next to the star ⭐). Click the{' '}
                    <span className="font-mono bg-white/10 px-1 py-0.5 rounded text-[#F7CC63]">💻 (Install)</span> monitor icon.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-2.5 border-t border-white/10 pt-2.5">
                <span className="font-bold text-[#F5C044] text-sm">2.</span>
                <div>
                  <p className="font-bold text-white">Chrome / Edge Menu (⋮)</p>
                  <p className="text-slate-400">
                    Click the 3 vertical dots in the top-right corner &rarr;{' '}
                    <span className="text-white font-semibold">Save and share</span> /{' '}
                    <span className="text-white font-semibold">Apps</span> &rarr;{' '}
                    <span className="text-[#F7CC63] font-semibold">Install Just Spuds...</span>
                  </p>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowModal(false)}
              className="mt-5 w-full rounded-2xl bg-[#F5C044] py-2.5 text-xs font-black uppercase tracking-wider text-ink hover:bg-[#F7CC63] transition"
            >
              Got it, thanks!
            </button>
          </div>
        </div>
      )}
    </>
  )
}
