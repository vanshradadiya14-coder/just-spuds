import PinInput from '../PinInput'
import { useState, useEffect } from 'react'
import {
  getLocalDeviceId,
  getLocalDeviceName,
  setLocalDeviceName,
  getMasterTerminalInfo,
  isMasterTerminal,
  enrollAndClaimMasterTerminal,
  releaseMasterTerminal,
  subscribeMasterTerminal,
  downloadDesktopLauncher,
  getLocalEnrollmentToken,
  type MasterTerminalInfo,
} from '../../services/terminalLockStore'
import {
  canInstallApp,
  isRunningStandalone,
  subscribeInstallPrompt,
  triggerInstallPrompt,
} from '../../services/installPromptStore'
import { isManagerOrAdmin, getCurrentUser, verifyManagerPinAsync } from '../../services/authStore'
import { playPOSTouchTone } from '../../services/printerBridge'

interface TerminalSoftwareEnrollmentModalProps {
  isOpen: boolean
  onClose: () => void
  onFlash?: (msg: string) => void
}

export default function TerminalSoftwareEnrollmentModal({
  isOpen,
  onClose,
  onFlash,
}: TerminalSoftwareEnrollmentModalProps) {
  const [masterInfo, setMasterInfo] = useState<MasterTerminalInfo | null>(() => getMasterTerminalInfo())
  const [isMaster, setIsMaster] = useState(() => isMasterTerminal())
  const [stationName, setStationName] = useState(() => getLocalDeviceName())
  const [isStandalone, setIsStandalone] = useState(() => isRunningStandalone())
  const [canInstall, setCanInstall] = useState(() => canInstallApp())

  // Manager Authorization State
  const currentUser = getCurrentUser()
  const userIsManager = isManagerOrAdmin(currentUser?.role)
  const [managerAuthorized, setManagerAuthorized] = useState(() => userIsManager)
  const [managerPin, setManagerPin] = useState('')
  const [managerPinError, setManagerPinError] = useState<string | null>(null)

  useEffect(() => {
    const unsubMaster = subscribeMasterTerminal((info) => {
      setMasterInfo(info)
      setIsMaster(isMasterTerminal())
    })
    const unsubInstall = subscribeInstallPrompt((avail) => {
      setCanInstall(avail)
      setIsStandalone(isRunningStandalone())
    })
    return () => {
      unsubMaster()
      unsubInstall()
    }
  }, [])

  if (!isOpen) return null

  const handleVerifyManagerPin = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!managerPin.trim()) return
    const res = await verifyManagerPinAsync(managerPin)
    if (res.ok) {
      playPOSTouchTone('action')
      setManagerAuthorized(true)
      setManagerPinError(null)
    } else {
      playPOSTouchTone('numpad')
      setManagerPinError(res.message || 'Invalid Manager PIN.')
      setManagerPin('')
    }
  }

  const handleEnrollMaster = () => {
    playPOSTouchTone('action')
    const actor = currentUser?.name || 'Store Manager'
    enrollAndClaimMasterTerminal(actor, stationName)
    onFlash?.(`✅ "${stationName}" is now the main till.`)
  }

  const handleTransferMaster = () => {
    playPOSTouchTone('action')
    const actor = currentUser?.name || 'Store Manager'
    releaseMasterTerminal(actor)
    enrollAndClaimMasterTerminal(actor, stationName)
    onFlash?.(`✅ Master Register Authority transferred to this workstation!`)
  }

  const handleInstallClick = async () => {
    playPOSTouchTone('tap')
    const res = await triggerInstallPrompt()
    if (res?.outcome === 'accepted') {
      onFlash?.('📲 Software installation started!')
    }
  }

  const handleDownloadLauncher = (platform: 'windows' | 'mac' | 'linux') => {
    playPOSTouchTone('tap')
    downloadDesktopLauncher(platform)
    onFlash?.('Downloaded. Open the file from your downloads to finish.')
  }

  const enrollmentToken = getLocalEnrollmentToken()
  const deviceId = getLocalDeviceId()

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/80 p-3 sm:p-4 backdrop-blur-md font-body select-none">
      <div className="relative w-full max-w-xl max-h-[92vh] overflow-y-auto rounded-3xl border border-[#D9A430]/40 bg-[#0E291E] text-white shadow-2xl p-5 sm:p-6 space-y-5">
        
        {/* CLOSE BUTTON */}
        <button
          type="button"
          onClick={onClose}
          className="absolute right-4 top-4 grid h-8 w-8 place-items-center rounded-full bg-white/10 text-white/70 hover:bg-white/20 hover:text-white transition"
        >
          ✕
        </button>

        {/* MODAL HEADER */}
        <div className="flex items-center gap-3 border-b border-white/10 pb-4">
          <div className="grid h-12 w-12 place-items-center rounded-2xl bg-[#F5C044] text-2xl text-slate-950 font-black shadow-lg">
            🛡️
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-black text-white uppercase tracking-wider">
                Store Terminal Authority &amp; Software
              </h2>
              <span className="rounded bg-[#F5C044]/20 px-2 py-0.5 text-[10px] font-black uppercase tracking-wider text-[#F7CC63] border border-[#F5C044]/30">
                Shop device
              </span>
            </div>
            <p className="text-xs text-slate-400">
              Station hardware pairing, single register authority &amp; offline launchers
            </p>
          </div>
        </div>

        {/* MANAGER AUTHORIZATION GATE (IF NOT ALREADY AUTHORIZED) */}
        {!managerAuthorized ? (
          <div className="rounded-2xl border border-[#D9A430]/30 bg-[#D9A430]/10 p-5 text-center space-y-4">
            <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-[#F5C044]/20 text-2xl text-[#F7CC63]">
              🔑
            </div>
            <div>
              <h3 className="text-base font-bold text-white">Manager Authorization Required</h3>
              <p className="text-xs text-slate-300 mt-1">
                Downloading till software or altering hardware station authority requires Store Owner or Manager approval.
              </p>
            </div>

            <form onSubmit={handleVerifyManagerPin} className="max-w-xs mx-auto space-y-3">
              <PinInput
                maxLength={8}
                value={managerPin}
                onChange={(e) => setManagerPin(e.target.value)}
                placeholder="Manager PIN"
                autoFocus
                className="w-full rounded-xl border border-[#F5C044]/40 bg-[#081A12] py-2.5 text-center font-mono text-2xl tracking-[0.4em] text-white focus:border-[#F5C044] focus:outline-none"
              />
              {managerPinError && (
                <p className="text-xs font-semibold text-rose-400">{managerPinError}</p>
              )}
              <button
                type="submit"
                className="w-full rounded-xl bg-[#F5C044] py-2.5 font-body text-xs font-black uppercase tracking-wider text-slate-950 hover:bg-[#F7CC63] transition"
              >
                Set up this till &rarr;
              </button>
            </form>
          </div>
        ) : (
          /* AUTHORIZED MANAGEMENT PANEL */
          <div className="space-y-5">
            
            {/* SECTION 1: MASTER REGISTER AUTHORITY STATUS */}
            <div className="rounded-2xl border border-white/10 bg-[#081A12]/70 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-black uppercase tracking-wider text-[#F5C044]">
                  1. Register Authority Status
                </span>
                {isMaster ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-[11px] font-bold text-emerald-300 border border-emerald-500/30">
                    <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
                    Master Register (Active)
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-500/20 px-2.5 py-0.5 text-[11px] font-bold text-rose-300 border border-rose-500/30">
                    <span className="h-2 w-2 rounded-full bg-rose-400" />
                    Secondary Screen (Orders Only)
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                <div className="rounded-xl bg-white/5 p-2.5">
                  <p className="text-slate-400 text-[11px]">Device ID</p>
                  <p className="font-mono font-bold text-slate-200 truncate">{deviceId}</p>
                </div>
                <div className="rounded-xl bg-white/5 p-2.5">
                  <p className="text-slate-400 text-[11px]">Enrolled Token</p>
                  <p className="font-mono font-bold text-[#F7CC63] truncate">
                    {enrollmentToken || 'Not yet enrolled'}
                  </p>
                </div>
              </div>

              {/* Station Nickname Input */}
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Station Friendly Name</label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={stationName}
                    onChange={(e) => {
                      setStationName(e.target.value)
                      setLocalDeviceName(e.target.value)
                    }}
                    className="flex-1 rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-white focus:border-[#F5C044] focus:outline-none"
                    placeholder="e.g. Counter Till #1"
                  />
                  {!isMaster ? (
                    <button
                      type="button"
                      onClick={handleTransferMaster}
                      className="rounded-xl bg-[#F5C044] px-3 py-1.5 text-xs font-black uppercase tracking-wider text-slate-950 hover:bg-[#F7CC63] transition"
                    >
                      Make Master Till
                    </button>
                  ) : !enrollmentToken ? (
                    <button
                      type="button"
                      onClick={handleEnrollMaster}
                      className="rounded-xl bg-[#F5C044] px-3 py-1.5 text-xs font-black uppercase tracking-wider text-slate-950 hover:bg-[#F7CC63] transition"
                    >
                      Enroll Station
                    </button>
                  ) : null}
                </div>
              </div>

              {masterInfo && !isMaster && (
                <p className="text-[11px] text-rose-300 bg-rose-950/40 border border-rose-500/20 rounded-xl p-2">
                  🔒 Register authority is currently bound to <strong>{masterInfo.name}</strong>. Transferring authority here will switch that machine into Kitchen Expediter mode.
                </p>
              )}
            </div>

            {/* SECTION 2: STANDALONE SOFTWARE INSTALLATION */}
            <div className="rounded-2xl border border-white/10 bg-[#081A12]/70 p-4 space-y-3">
              <span className="text-xs font-black uppercase tracking-wider text-[#F5C044]">
                2. Install Standalone Software Program
              </span>
              <p className="text-xs text-slate-300">
                Runs Just Spuds POS in a distraction-free, dedicated full-screen software window without browser tabs or address bars.
              </p>

              {isStandalone ? (
                <div className="rounded-xl bg-emerald-950/50 border border-emerald-500/30 p-3 text-xs text-emerald-300 flex items-center gap-2">
                  <span>✅</span>
                  <span><strong>Standalone Mode Active:</strong> This terminal is currently running inside the dedicated software window!</span>
                </div>
              ) : canInstall ? (
                <button
                  type="button"
                  onClick={handleInstallClick}
                  className="w-full rounded-2xl bg-gradient-to-r from-[#D9A430] to-[#F5C044] py-3 text-xs font-black uppercase tracking-wider text-slate-950 shadow-glow hover:from-[#F5C044] hover:to-[#F7CC63] transition flex items-center justify-center gap-2"
                >
                  <span>📲</span>
                  <span>Install Official POS App on this Computer &rarr;</span>
                </button>
              ) : (
                <div className="rounded-xl bg-white/5 border border-white/10 p-3 text-xs text-slate-300 space-y-2">
                  <p className="font-bold text-white">Manual Standalone Window Setup:</p>
                  <p className="text-slate-400 leading-relaxed">
                    Look at the far right of your browser address bar next to the star (⭐). Click the <span className="text-[#F7CC63] font-mono">💻 (Install)</span> monitor icon or click Chrome menu (⋮) &rarr; <strong>Save and share</strong> &rarr; <strong>Install Just Spuds...</strong>
                  </p>
                </div>
              )}
            </div>

            {/* SECTION 3: DOWNLOAD DESKTOP LAUNCHERS (.BAT / .COMMAND / .SH) */}
            <div className="rounded-2xl border border-white/10 bg-[#081A12]/70 p-4 space-y-3">
              <span className="text-xs font-black uppercase tracking-wider text-[#F5C044]">
                3. Print without the “choose printer” box
              </span>
              <p className="text-xs text-slate-300">
                Download this once on the till and open it. It asks which printer prints receipts, then puts a Just Spuds Till icon on the desktop.
              </p>
              <p className="rounded-xl border border-[#F5C044]/40 bg-[#D9A430]/15 p-2.5 text-xs font-bold text-[#F7CC63]">
                Always open the till with that icon. Receipts then print as soon as you press Print.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => handleDownloadLauncher('windows')}
                  className="rounded-xl border border-white/15 bg-white/5 p-3 text-left hover:bg-white/10 hover:border-[#F5C044]/50 transition group"
                >
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-lg">🪟</span>
                    <span className="text-[10px] font-bold text-[#F5C044] uppercase">.BAT</span>
                  </div>
                  <p className="text-xs font-bold text-white group-hover:text-[#F7CC63]">Windows Till</p>
                  <p className="text-[10px] text-slate-400">Just Spuds Till Setup.bat</p>
                </button>

                <button
                  type="button"
                  onClick={() => handleDownloadLauncher('mac')}
                  className="rounded-xl border border-white/15 bg-white/5 p-3 text-left hover:bg-white/10 hover:border-[#F5C044]/50 transition group"
                >
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-lg">🍎</span>
                    <span className="text-[10px] font-bold text-[#F5C044] uppercase">.COMMAND</span>
                  </div>
                  <p className="text-xs font-bold text-white group-hover:text-[#F7CC63]">macOS Station</p>
                  <p className="text-[10px] text-slate-400">Launch-Store-POS.command</p>
                </button>

                <button
                  type="button"
                  onClick={() => handleDownloadLauncher('linux')}
                  className="rounded-xl border border-white/15 bg-white/5 p-3 text-left hover:bg-white/10 hover:border-[#F5C044]/50 transition group"
                >
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-lg">🐧</span>
                    <span className="text-[10px] font-bold text-[#F5C044] uppercase">.SH</span>
                  </div>
                  <p className="text-xs font-bold text-white group-hover:text-[#F7CC63]">Linux / Pi</p>
                  <p className="text-[10px] text-slate-400">Launch-Store-POS.sh</p>
                </button>
              </div>
            </div>

            <div className="pt-2 flex justify-end">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl bg-white/10 px-4 py-2 text-xs font-bold text-white hover:bg-white/20 transition"
              >
                Done
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
