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
    <section className="relative overflow-hidden border-t border-[#0E291E]/[0.08] bg-[#F2EFE8] py-20 sm:py-28">
      <div className="mx-auto max-w-[1400px] px-5 sm:px-8">
        <Reveal>
          <div className="flex flex-col items-center text-center">
            {ratingVerified ? (
              <div className="inline-flex items-center gap-2 rounded-full border border-[#0E291E]/15 bg-white px-4 py-1.5 font-body text-[10px] font-semibold uppercase tracking-[0.2em] text-[#0E291E]">
                <span className="text-[#D9A430]">★★★★★</span>
                <span>{SITE.stats.rating} on Google · {SITE.stats.reviewCount}+ local reviews</span>
              </div>
            ) : (
              <span className="font-body text-[10px] font-semibold uppercase tracking-[0.26em] text-[#1D5C3E]">
                Aylesbury Community
              </span>
            )}

            <h2 className="mt-4 display display-tight text-[38px] sm:text-[58px] text-[#0E291E]">
              {reviews.length ? (
                <>Loved by <span className="italic text-[#1D5C3E]">Aylesbury</span></>
              ) : (
                <>Tried us? <span className="italic text-[#1D5C3E]">Tell Aylesbury.</span></>
              )}
            </h2>

            <p className="mt-4 max-w-lg font-body text-[14px] sm:text-[15px] leading-relaxed text-[#4E5C55]">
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
                      <div className="flex text-[#D9A430] text-xs tracking-wide">
                        {Array.from({ length: r.rating }).map((_, idx) => (
                          <span key={idx}>★</span>
                        ))}
                      </div>
                      <span className="font-body text-[11px] text-[#5A6560]">{r.date}</span>
                    </div>

                    <h3 className="mt-4 font-display text-[17px] leading-snug text-[#0E291E]">
                      &ldquo;{r.title}&rdquo;
                    </h3>
                    <p className="mt-2.5 font-body text-[13px] leading-relaxed text-[#4E5C55]">
                      {r.text}
                    </p>
                  </div>

                  <div className="mt-6 flex items-center justify-between gap-2 border-t border-[#0E291E]/[0.08] pt-4">
                    <div>
                      <p className="font-body text-[12px] font-semibold text-[#0E291E]">{r.author}</p>
                      <p className="font-body text-[10px] text-[#5A6560]">{r.location}</p>
                    </div>
                    <span className="rounded-full bg-[#FAF8F4] border border-[#0E291E]/10 px-2.5 py-1 font-body text-[9px] font-semibold uppercase tracking-[0.1em] text-[#4E5C55] shrink-0">
                      {r.item}
                    </span>
                  </div>
                </div>
              </Reveal>
            ))}
          </div>
        )}


        <div className="mt-9 text-center">
          <a
            href={reviewUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2.5 rounded-full border border-[#0E291E]/20 bg-white px-7 py-3.5 font-body text-[11px] font-semibold uppercase tracking-[0.18em] text-[#0E291E] transition hover:border-[#0E291E] hover:bg-[#0E291E] hover:text-white active:scale-95"
          >
            <span className="text-[#D9A430]">★</span>
            <span>Leave a Google Review</span>
            <span>→</span>
          </a>
        </div>
      </div>
    </section>
  )
}
