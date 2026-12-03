import Reveal from './Reveal'
import { GhostType } from './Backdrop'

export default function PageHeader({
  eyebrow, title, titleItalic, blurb, ghost, compactMobile = false, compact = false,
}: {
  eyebrow: string
  title: string
  titleItalic?: string
  blurb?: string
  ghost?: string
  compactMobile?: boolean
  /** One-line title and little height, so a page like the menu shows food on the first screen. */
  compact?: boolean
}) {
  return (
    <header
      className={
        compact
          ? 'relative overflow-hidden border-b border-[#101B2D]/10 bg-[#FBF8F1] pb-6 pt-24 sm:pb-8 sm:pt-28'
          : compactMobile
          ? 'relative overflow-hidden border-b border-[#101B2D]/10 bg-[#FBF8F1] pb-7 pt-28 sm:pb-12 sm:pt-36'
          : 'relative overflow-hidden border-b border-[#101B2D]/10 bg-[#FBF8F1] pb-10 pt-28 sm:pb-14 sm:pt-40'
      }
    >
      {/* Soft warm sunlit corner bloom */}
      <div
        aria-hidden
        className="pointer-events-none absolute -top-24 right-0 h-[360px] w-[520px]"
        style={{
          background: 'radial-gradient(ellipse at 70% 30%, rgba(244, 180, 58, 0.16), transparent 68%)',
        }}
      />
      {ghost && !compact && (
        <GhostType tone="light" className="hidden sm:block -right-[3%] bottom-[-24%] text-[22vw] text-[#101B2D]/[0.04]">
          {ghost}
        </GhostType>
      )}
      <div className="relative mx-auto max-w-[1400px] px-5 sm:px-8">
        <Reveal>
          <div className="flex items-center gap-3">
            <span className="h-px w-7 bg-[#D98A16]" aria-hidden />
            <span className="font-body text-[10px] font-bold uppercase tracking-[0.26em] text-[#B96A09]">
              {eyebrow}
            </span>
          </div>
          <h1
            className={
              compact
                ? 'mt-2 sm:mt-3 display display-tight text-[34px] sm:text-[48px] lg:text-[54px] text-[#101B2D]'
                : 'mt-3 sm:mt-4 display display-tight text-[38px] sm:text-[64px] lg:text-[78px] text-[#101B2D]'
            }
          >
            {title}
            {titleItalic && (
              <span className={compact ? 'ml-3 hidden italic text-[#B96A09] sm:inline' : 'block italic text-[#B96A09]'}>
                {titleItalic}
              </span>
            )}
          </h1>
          {blurb && (
            <p className={compact ? 'hidden sm:block mt-2 max-w-2xl font-body text-[14px] leading-relaxed text-[#4A5568]' : 'hidden sm:block mt-4 max-w-xl font-body text-[15px] leading-relaxed text-[#4A5568]'}>
              {blurb}
            </p>
          )}
        </Reveal>
      </div>
    </header>
  )
}
