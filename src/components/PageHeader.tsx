import Reveal from './Reveal'

export default function PageHeader({
  eyebrow, title, titleItalic, blurb, compactMobile = false, compact = false,
}: { eyebrow: string; title: string; titleItalic?: string; blurb?: string; ghost?: string; compactMobile?: boolean; compact?: boolean }) {
  const isCompact = compactMobile || compact
  return (
    <header
      className={
        isCompact
          ? 'bg-[#FAF8F4] pb-6 pt-28 sm:pb-8 sm:pt-32'
          : 'bg-[#FAF8F4] pb-8 pt-28 sm:pb-12 sm:pt-36'
      }
    >
      <div className="mx-auto max-w-[1400px] px-5 sm:px-8">
        <Reveal>
          <p className="font-editorial text-[12px] font-bold uppercase tracking-[0.2em] text-[#1D5C3E]">
            {eyebrow}
          </p>
          <h1 className="mt-2 font-editorial text-[40px] sm:text-[64px] lg:text-[74px] font-extrabold leading-[0.95] text-[#0E291E]">
            {title}{' '}
            {titleItalic && (
              <span className="font-serif-accent italic font-normal text-[#1D5C3E] text-[48px] sm:text-[74px] lg:text-[86px]">
                {titleItalic}
              </span>
            )}
          </h1>
          {blurb && (
            <p className="hidden sm:block mt-4 max-w-xl font-editorial text-[15px] leading-relaxed text-[#4E5C55]">
              {blurb}
            </p>
          )}
        </Reveal>
      </div>
    </header>
  )
}
