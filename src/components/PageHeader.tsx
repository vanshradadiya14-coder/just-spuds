import { type ReactNode } from 'react'
import Reveal from './Reveal'
import SmartImage from './SmartImage'
import { webpCopy } from '../data/webpImages'

export interface PageHeaderShowcase {
  main: {
    src: string
    alt: string
    label?: string
    sub?: string
  }
  topRight?: {
    src: string
    alt: string
  }
  bottomLeft?: {
    src: string
    alt: string
  }
}

const DEFAULT_SHOWCASE: PageHeaderShowcase = {
  main: {
    src: '/assets/food/spuds/great-british-classic.png',
    alt: 'The Great British Classic Fluffy Jacket Potato',
    label: 'The Great British Classic',
    sub: 'Crispy skin · Fluffy centre',
  },
  topRight: {
    src: '/assets/food/panini/panini-feature.png',
    alt: 'Hot Pressed Paninis',
  },
  bottomLeft: {
    src: '/assets/food/wraps/chicken-periperi-tikka-wrap.png',
    alt: 'Toasted Peri-Peri Chicken Wrap',
  },
}

export default function PageHeader({
  eyebrow,
  title,
  titleItalic,
  blurb,
  badge,
  backdropImage,
  showcaseImages = DEFAULT_SHOWCASE,
  compactMobile = false,
  compact = false,
  children,
}: {
  eyebrow: string
  title: string
  titleItalic?: string
  blurb?: string
  badge?: string
  ghost?: string
  backdropImage?: string
  showcaseImages?: PageHeaderShowcase
  compactMobile?: boolean
  compact?: boolean
  children?: ReactNode
}) {
  const isCompact = compactMobile || compact
  const bgPhoto = backdropImage || showcaseImages.main.src

  return (
    <div className="bg-[#FAF8F4] px-2 pt-2 pb-2 sm:px-3 sm:pt-3">
      <header className="on-dark showcase-3d-surface relative overflow-hidden rounded-[28px] sm:rounded-[38px] text-white">
        {/* Atmospheric Photography Backdrop blended softly into the 3D Velvet Forest shade */}
        <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
          <img
            src={webpCopy(bgPhoto) || bgPhoto}
            alt=""
            className="h-full w-full object-cover opacity-20 scale-105 blur-[2px]"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-[#0A2118] via-[#0E291E]/90 to-[#0B2319]/65" />
          <div className="absolute inset-0 bg-gradient-to-t from-[#0A2118]/90 via-transparent to-[#0A2118]/50" />

          {/* 3D Sculptural Ambient Light Spheres */}
          <div
            className="absolute -right-24 -top-24 h-[380px] w-[380px] rounded-full opacity-80"
            style={{
              background:
                'radial-gradient(circle, rgba(245, 192, 68, 0.28) 0%, rgba(245, 192, 68, 0.08) 42%, transparent 70%)',
            }}
          />
          <div
            className="absolute -left-20 bottom-0 h-[320px] w-[320px] rounded-full opacity-75"
            style={{
              background:
                'radial-gradient(circle, rgba(38, 138, 94, 0.42) 0%, rgba(29, 92, 62, 0.12) 48%, transparent 72%)',
            }}
          />
          {/* Subtle 3D glass arc rim across upper right */}
          <div className="absolute right-[-8%] top-[-28%] h-[420px] w-[420px] rounded-full border border-white/[0.08]" />
          <div className="absolute right-[4%] top-[-14%] h-[280px] w-[280px] rounded-full border border-[#F5C044]/15" />
        </div>

        <div
          className={
            isCompact
              ? 'relative z-10 mx-auto max-w-[1400px] px-5 pt-[max(6rem,calc(var(--header-h)+1rem))] pb-6 sm:px-8 sm:pt-28 sm:pb-8 lg:px-10'
              : 'relative z-10 mx-auto max-w-[1400px] px-5 pt-[max(6rem,calc(var(--header-h)+1rem))] pb-8 sm:px-8 sm:pt-32 sm:pb-12 lg:px-10'
          }
        >
          <div className="grid items-center gap-8 lg:grid-cols-[1.12fr_0.88fr] lg:gap-10">
            {/* Left Editorial Typography */}
            <Reveal>
              <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3.5 py-1.5 backdrop-blur-md">
                <span className="h-1.5 w-1.5 rounded-full bg-[#F5C044]" />
                <p className="font-editorial text-[11px] font-bold uppercase tracking-[0.18em] text-[#F5C044]">
                  {eyebrow}
                </p>
              </div>

              <h1 className="mt-4 font-editorial text-[40px] sm:text-[58px] lg:text-[66px] font-extrabold leading-[0.95] tracking-[-0.03em] text-white">
                {title}
                {titleItalic && (
                  <>
                    {' '}
                    <span className="font-serif-accent italic font-normal text-[#F5C044] text-[48px] sm:text-[70px] lg:text-[80px] leading-[0.9]">
                      {titleItalic}
                    </span>
                  </>
                )}
              </h1>

              {blurb && (
                <p className="mt-4 max-w-xl font-editorial text-[14px] sm:text-[15px] leading-relaxed text-white/80">
                  {blurb}
                </p>
              )}

              {/* Compact Mobile Visual Trio (keeps mobile fast & appetizing without excessive height) */}
              <div className="mt-5 flex items-center gap-2.5 lg:hidden">
                <div className="h-14 w-20 overflow-hidden rounded-2xl border border-white/20 shadow-lg">
                  <SmartImage src={showcaseImages.main.src} alt={showcaseImages.main.alt} className="h-full w-full" cover />
                </div>
                {showcaseImages.topRight && (
                  <div className="h-14 w-16 overflow-hidden rounded-2xl border border-white/15 shadow-lg">
                    <SmartImage src={showcaseImages.topRight.src} alt={showcaseImages.topRight.alt} className="h-full w-full" cover />
                  </div>
                )}
                {showcaseImages.bottomLeft && (
                  <div className="h-14 w-16 overflow-hidden rounded-2xl border border-white/15 shadow-lg">
                    <SmartImage src={showcaseImages.bottomLeft.src} alt={showcaseImages.bottomLeft.alt} className="h-full w-full" cover />
                  </div>
                )}
                {badge && (
                  <span className="ml-auto hidden sm:inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/35 px-3 py-1.5 font-editorial text-[11px] font-semibold text-white/90 backdrop-blur-md">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                    {badge}
                  </span>
                )}
              </div>
            </Reveal>

            {/* Right 3D Floating Layered Food Photography Stage (Desktop) */}
            <div className="stage-3d relative hidden lg:block h-[250px] xl:h-[270px]">
              {/* Top-Right Satellite 3D Card */}
              {showcaseImages.topRight && (
                <div
                  className="animate-float-3d-b absolute -top-2 right-2 z-10 w-[165px] xl:w-[180px] aspect-[4/3] overflow-hidden rounded-[22px] border border-white/25 bg-[#163829] shadow-[0_24px_48px_-12px_rgba(0,0,0,0.65)]"
                >
                  <SmartImage
                    src={showcaseImages.topRight.src}
                    alt={showcaseImages.topRight.alt}
                    className="h-full w-full"
                    cover
                  />
                  <div className="pointer-events-none absolute inset-0 ring-1 ring-inset ring-white/20 rounded-[22px]" />
                </div>
              )}

              {/* Bottom-Left Satellite 3D Card */}
              {showcaseImages.bottomLeft && (
                <div
                  className="animate-float-3d-c absolute bottom-0 left-2 xl:left-4 z-30 w-[158px] xl:w-[172px] aspect-[4/3] overflow-hidden rounded-[22px] border border-white/25 bg-[#163829] shadow-[0_28px_52px_-12px_rgba(0,0,0,0.75)]"
                >
                  <SmartImage
                    src={showcaseImages.bottomLeft.src}
                    alt={showcaseImages.bottomLeft.alt}
                    className="h-full w-full"
                    cover
                  />
                  <div className="pointer-events-none absolute inset-0 ring-1 ring-inset ring-white/20 rounded-[22px]" />
                </div>
              )}

              {/* Focal Center 3D Hero Dish Card */}
              <div
                className="animate-float-3d-a absolute left-[18%] top-[10%] z-20 w-[290px] xl:w-[325px] aspect-[16/10] overflow-hidden rounded-[26px] border border-white/25 bg-[#163829] shadow-[0_36px_70px_-16px_rgba(0,0,0,0.82)]"
              >
                <SmartImage
                  src={showcaseImages.main.src}
                  alt={showcaseImages.main.alt}
                  className="h-full w-full"
                  cover
                />
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0A2118]/80 via-transparent to-white/10" />
                {showcaseImages.main.label && (
                  <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between gap-2 rounded-2xl border border-white/15 bg-black/45 px-3.5 py-2 backdrop-blur-md">
                    <div className="min-w-0">
                      <p className="truncate font-editorial text-[12px] font-bold text-white">
                        {showcaseImages.main.label}
                      </p>
                      {showcaseImages.main.sub && (
                        <p className="truncate font-editorial text-[10px] text-[#F5C044]">
                          {showcaseImages.main.sub}
                        </p>
                      )}
                    </div>
                    <span className="h-2 w-2 shrink-0 rounded-full bg-[#F5C044]" />
                  </div>
                )}
              </div>

              {/* Floating Glass Craft Badge */}
              {badge && (
                <div className="absolute bottom-2 right-4 z-30 inline-flex items-center gap-2 rounded-full border border-white/20 bg-black/50 px-4 py-2 font-editorial text-[11px] font-bold text-white shadow-xl backdrop-blur-xl">
                  <span className="h-2 w-2 rounded-full bg-emerald-400" />
                  <span>{badge}</span>
                </div>
              )}
            </div>
          </div>

          {/* Integrated Dark-Glass Dock (Fulfillment Switcher / Quick Controls) */}
          {children && (
            <div className="mt-7 border-t border-white/15 pt-5">
              {children}
            </div>
          )}
        </div>
      </header>
    </div>
  )
}
