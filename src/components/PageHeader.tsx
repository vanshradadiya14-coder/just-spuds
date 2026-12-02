import Reveal from './Reveal'
import { GhostType } from './Backdrop'

export default function PageHeader({
  eyebrow, title, titleItalic, blurb, ghost, compactMobile = false,
}: { eyebrow: string; title: string; titleItalic?: string; blurb?: string; ghost?: string; compactMobile?: boolean }) {
  return (
    <header
      className={
        compactMobile
          ? 'on-dark relative overflow-hidden border-b border-white/[0.08] bg-ink-stock pb-7 pt-28 sm:pb-14 sm:pt-36'
          : 'on-dark relative overflow-hidden border-b border-white/[0.08] bg-ink-stock pb-10 pt-28 sm:pb-16 sm:pt-40'
      }
    >
      {ghost && (
        <GhostType className="hidden sm:block -right-[4%] bottom-[-22%] text-[24vw] text-white/[0.03]">
          {ghost}
        </GhostType>
      )}
      <div className="relative mx-auto max-w-[1400px] px-5 sm:px-8">
        <Reveal>
          <div className="flex items-center gap-3">
            <span className="h-px w-7 bg-amber-400/70" aria-hidden />
            <span className="font-body text-[10px] font-semibold uppercase tracking-[0.26em] text-amber-300">
              {eyebrow}
            </span>
          </div>
          <h1 className="mt-3 sm:mt-4 display display-tight text-[36px] sm:text-[64px] lg:text-[80px] text-white">
            {title}
            {titleItalic && (
              <span className="block italic text-amber-300/95">
                {titleItalic}
              </span>
            )}
          </h1>
          {blurb && (
            <p className="hidden sm:block mt-4 max-w-xl font-body text-[14px] leading-relaxed text-white/60">
              {blurb}
            </p>
          )}
        </Reveal>
      </div>
    </header>
  )
}
