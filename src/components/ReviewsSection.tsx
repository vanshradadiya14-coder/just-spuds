import Reveal from './Reveal'
import { REVIEWS, SITE } from '../data/site'
import { getBusinessDetails } from '../services/menuStore'

/**
 * Publishing made-up reviews or a made-up rating is a banned practice under
 * the UK's Digital Markets, Competition and Consumers Act 2024. Only entries
 * marked `verified: true` (real Google reviews) and a verified rating are shown.
 */
export default function ReviewsSection() {
  const reviews = REVIEWS.filter((r) => (r as { verified?: boolean }).verified === true)
  const ratingVerified = (SITE.stats as { ratingVerified?: boolean }).ratingVerified === true
  const reviewUrl = getBusinessDetails().social.googleReviews || 'https://maps.google.com/?q=Just+Spuds+Aylesbury'

  return (
    <section className="relative overflow-hidden border-t border-[#101B2D]/[0.08] bg-[#F3EDE0] py-20 sm:py-28">
      <div className="mx-auto max-w-[1400px] px-5 sm:px-8">
        <Reveal>
          <div className="flex flex-col items-center text-center">
            {ratingVerified ? (
              <div className="inline-flex items-center gap-2 rounded-full border border-[#101B2D]/15 bg-white px-4 py-1.5 font-body text-[10px] font-semibold uppercase tracking-[0.2em] text-[#101B2D]">
                <span className="text-amber-500">★★★★★</span>
                <span>{SITE.stats.rating} on Google · {SITE.stats.reviewCount}+ local reviews</span>
              </div>
            ) : (
              <span className="font-body text-[10px] font-semibold uppercase tracking-[0.26em] text-[#B96A09]">
                Aylesbury Community
              </span>
            )}

            <h2 className="mt-4 display display-tight text-[38px] sm:text-[58px] text-[#101B2D]">
              {reviews.length ? (
                <>Loved by <span className="italic text-[#B96A09]">Aylesbury</span></>
              ) : (
                <>Tried us? <span className="italic text-[#B96A09]">Tell Aylesbury.</span></>
              )}
            </h2>

            <p className="mt-4 max-w-lg font-body text-[14px] sm:text-[15px] leading-relaxed text-[#4A5568]">
              {reviews.length
                ? 'From Market Square shoppers to weekday lunch regulars, here is what our local community loves about Just Spuds.'
                : 'We are an independent local kitchen in Market Square, and every honest review helps neighbours find us.'}
            </p>
          </div>
        </Reveal>

        {reviews.length > 0 && (
          <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {reviews.map((r, i) => (
              <Reveal key={r.id} delay={i * 0.06}>
                <div className="editorial-card flex h-full flex-col justify-between rounded-[26px] p-6">
                  <div>
                    <div className="flex items-center justify-between">
                      <div className="flex text-amber-500 text-xs tracking-wide">
                        {Array.from({ length: r.rating }).map((_, idx) => (
                          <span key={idx}>★</span>
                        ))}
                      </div>
                      <span className="font-body text-[11px] text-[#5B6472]">{r.date}</span>
                    </div>

                    <h3 className="mt-4 font-display text-[17px] leading-snug text-[#101B2D]">
                      &ldquo;{r.title}&rdquo;
                    </h3>
                    <p className="mt-2.5 font-body text-[13px] leading-relaxed text-[#4A5568]">
                      {r.text}
                    </p>
                  </div>

                  <div className="mt-6 flex items-center justify-between gap-2 border-t border-[#101B2D]/[0.08] pt-4">
                    <div>
                      <p className="font-body text-[12px] font-semibold text-[#101B2D]">{r.author}</p>
                      <p className="font-body text-[10px] text-[#5B6472]">{r.location}</p>
                    </div>
                    <span className="rounded-full bg-[#FBF8F1] border border-[#101B2D]/10 px-2.5 py-1 font-body text-[9px] font-semibold uppercase tracking-[0.1em] text-[#4A5568] shrink-0">
                      {r.item}
                    </span>
                  </div>
                </div>
              </Reveal>
            ))}
          </div>
        )}

        {/* Kitchen Counter Figures Strip */}
        <Reveal delay={1.5}>
          <div className="mt-12 rounded-[28px] bg-[#101B2D] p-8 sm:p-10 text-white">
            <div className="grid gap-8 sm:grid-cols-3 sm:divide-x sm:divide-white/10 text-center">
              <div>
                <p className="display text-[38px] sm:text-[48px] text-[#F4B43A] tabular-nums">{SITE.stats.potatoesBaked}</p>
                <p className="mt-1.5 font-body text-[10px] font-semibold uppercase tracking-[0.22em] text-white/55">
                  Spuds Baked in Aylesbury
                </p>
              </div>
              <div>
                {ratingVerified ? (
                  <>
                    <p className="display text-[38px] sm:text-[48px] text-white tabular-nums">{SITE.stats.rating} / 5.0</p>
                    <p className="mt-1.5 font-body text-[10px] font-semibold uppercase tracking-[0.22em] text-white/55">
                      Google Rating ({SITE.stats.reviewCount}+ reviews)
                    </p>
                  </>
                ) : (
                  <>
                    <p className="display text-[38px] sm:text-[48px] text-white">20–30 min</p>
                    <p className="mt-1.5 font-body text-[10px] font-semibold uppercase tracking-[0.22em] text-white/55">
                      Fresh Batches From the Oven
                    </p>
                  </>
                )}
              </div>
              <div>
                <p className="display text-[38px] sm:text-[48px] text-[#F4B43A]">100%</p>
                <p className="mt-1.5 font-body text-[10px] font-semibold uppercase tracking-[0.22em] text-white/55">
                  British Farm Potatoes
                </p>
              </div>
            </div>
          </div>
        </Reveal>

        <div className="mt-9 text-center">
          <a
            href={reviewUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2.5 rounded-full border border-[#101B2D]/20 bg-white px-7 py-3.5 font-body text-[11px] font-semibold uppercase tracking-[0.18em] text-[#101B2D] transition hover:border-[#101B2D] hover:bg-[#101B2D] hover:text-white active:scale-95"
          >
            <span className="text-amber-500">★</span>
            <span>Leave a Google Review</span>
            <span>→</span>
          </a>
        </div>
      </div>
    </section>
  )
}
