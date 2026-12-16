import { useState, useSyncExternalStore } from 'react'
import { isStaffAddress } from '../services/appUpdate'
import { isWindows, printBoxSeen, subscribePrintBox } from '../services/silentPrint'
import { downloadDesktopLauncher } from '../services/terminalLockStore'

/** Shown after the browser asked which printer to use: offers the one-time fix. */
export default function SilentPrintBanner() {
  const seen = useSyncExternalStore(subscribePrintBox, printBoxSeen)
  const [state, setState] = useState<'offer' | 'downloaded' | 'closed'>('offer')
  if (!seen || state === 'closed' || !isWindows() || !isStaffAddress()) return null

  return (
    <div role="status" className="fixed bottom-3 left-3 z-[190] flex max-w-[min(36rem,calc(100vw-1.5rem))] flex-wrap items-center gap-3 rounded-2xl border border-[#F5C044]/60 bg-[#0E291E] p-3 text-white shadow-2xl">
      <p className="min-w-[14rem] flex-1 text-sm leading-snug">
        {state === 'offer' ? (
          <>
            <b>Stop the print box.</b> Set this till up once and receipts print on their own.
          </>
        ) : (
          <>
            <b>Now open the downloaded file</b> “Just Spuds Till Setup”, choose the receipt printer, and use the new desktop icon from then on.
          </>
        )}
      </p>
      {state === 'offer' && (
        <button
          type="button"
          onClick={() => {
            downloadDesktopLauncher('windows')
            setState('downloaded')
          }}
          className="min-h-[44px] rounded-xl bg-[#F5C044] px-4 text-sm font-black text-ink hover:bg-[#F7CC63]"
        >
          Set up now
        </button>
      )}
      <button type="button" onClick={() => setState('closed')} className="min-h-[44px] rounded-xl border border-white/20 px-4 text-sm font-bold hover:bg-white/10">
        {state === 'offer' ? 'Later' : 'OK'}
      </button>
    </div>
  )
}
