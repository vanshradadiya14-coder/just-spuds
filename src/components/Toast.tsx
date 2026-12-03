import { AnimatePresence, motion } from 'framer-motion'
import { useCart } from '../hooks/useCart'
import SmartImage from './SmartImage'

export default function Toast() {
  const { toasts, dismissToast } = useCart()

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed bottom-24 right-4 z-[150] flex flex-col gap-2.5 sm:bottom-6 sm:right-6"
    >
      <AnimatePresence>
        {toasts.map((t) => (
          <motion.div
            key={t.id}
            layout
            initial={{ opacity: 0, y: 16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, scale: 0.94, y: 8 }}
            transition={{ duration: 0.32, ease: [0.16, 1, 0.3, 1] }}
            drag="x"
            dragConstraints={{ left: 0, right: 100 }}
            onDragEnd={(_, info) => {
              if (Math.abs(info.offset.x) > 60 || Math.abs(info.velocity.x) > 300) {
                dismissToast(t.id)
              }
            }}
            className="pointer-events-auto flex items-center gap-3.5 rounded-2xl border border-white/15 bg-[#0E291E]/95 px-4 py-3 text-white shadow-[0_18px_40px_-10px_rgba(14,41,30,0.6)] backdrop-blur-xl"
          >
            {t.image ? (
              <div className="h-10 w-10 shrink-0 overflow-hidden rounded-xl bg-white/10 ring-1 ring-white/15">
                <SmartImage src={t.image} alt="" className="h-full w-full" cover />
              </div>
            ) : (
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#F5C044]/20 text-[#F5C044]">
                <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M20 6 9 17l-5-5" />
                </svg>
              </span>
            )}
            <div className="min-w-0 pr-2">
              <p className="font-editorial text-[13px] font-bold text-white">{t.title}</p>
              {t.subtitle && (
                <p className="truncate font-editorial text-[11px] text-white/70">{t.subtitle}</p>
              )}
            </div>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                e.preventDefault()
                dismissToast(t.id)
              }}
              onPointerDown={(e) => e.stopPropagation()}
              className="ml-auto flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-white/65 transition hover:bg-white/10 hover:text-white active:scale-90"
              aria-label="Dismiss notification"
            >
              <svg viewBox="0 0 16 16" className="pointer-events-none h-3.5 w-3.5" fill="none" stroke="currentColor">
                <path d="M4 4l8 8M12 4l-8 8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  )
}
