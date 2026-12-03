import Reveal from './Reveal'
import RevealImage from './RevealImage'
import { HERITAGE } from '../data/site'

export default function Story({ embedded = false }: { embedded?: boolean } = {}) {
  return (
    <section
      id="story"
      className={`relative overflow-hidden bg-[#FAF8F4] ${embedded ? 'pb-24 pt-12 sm:pb-32' : 'py-24 sm:py-32'}`}
    >
      <div className="mx-auto max-w-[1400px] px-5 sm:px-8">
        {!embedded && (
          <Reveal>
            <div className="flex flex-col gap-4 border-b border-[#0E291E]/10 pb-8 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <span className="font-editorial text-[12px] font-bold uppercase tracking-[0.2em] text-[#1D5C3E]">
                  British Culinary Heritage
                </span>
                <h2 className="mt-2 font-editorial text-[36px] sm:text-[54px] font-extrabold leading-[0.98] text-[#0E291E]">
                  The Story of the{' '}
                  <span className="font-serif-accent italic font-normal text-[#1D5C3E] text-[44px] sm:text-[64px]">
                    Jacket Potato
                  </span>
                </h2>
              </div>
              <p className="max-w-md font-editorial text-[14px] leading-relaxed text-[#4E5C55]">
                How a humble oven-baked potato became Britain&rsquo;s most enduring comfort food — from Victorian street cans to daily small-batch baking in Aylesbury.
              </p>
            </div>
          </Reveal>
        )}

        <div className="relative mt-10 sm:mt-16">
          <ol className="space-y-12 sm:space-y-20">
            {HERITAGE.map((h, i) => {
              const isEven = i % 2 === 0
              const quote =
                h.year === '1239'
                  ? 'Historic market squares have brought communities together for hot, wholesome hearth food for centuries.'
                  : h.year === '1851'
                  ? 'Hot, floury, and comforting on the coldest winter nights — the original British street food.'
                  : 'At Just Spuds, we honour this timeless British street food tradition with fresh small-batch baking every day in Aylesbury.'

              return (
                <Reveal as="li" key={h.year} delay={i * 0.08}>
                  <article
                    className={`editorial-card relative grid items-center gap-8 rounded-[32px] p-6 sm:p-10 lg:grid-cols-12 lg:gap-14 ${
                      !isEven ? 'lg:[&>figure]:col-start-7' : ''
                    }`}
                  >
                    <figure className="lg:col-span-6">
                      <div className="relative aspect-[16/10] overflow-hidden rounded-[24px] bg-[#EAE6DC]">
                        <RevealImage
                          src={h.image}
                          alt={h.alt}
                          fallbackLabel={h.year}
                          className="h-full w-full"
                          imgClassName="transition-transform duration-[900ms] ease-cine hover:scale-105"
                          cover
                        />
                      </div>
                      {h.source && (
                        <figcaption className="mt-3 font-editorial text-[11px] italic text-[#5A6560]">
                          Source: {h.source}
                        </figcaption>
                      )}
                    </figure>

                    <div className={`lg:col-span-6 ${!isEven ? 'lg:col-start-1 lg:row-start-1' : ''} lg:self-center`}>
                      <div className="flex items-center gap-3">
                        <span className="font-mono text-[11px] font-bold text-[#1D5C3E]">0{i + 1}</span>
                        <span className="h-px w-6 bg-[#1D5C3E]/35" aria-hidden="true" />
                        <span className="font-editorial text-[11px] font-bold uppercase tracking-[0.2em] text-[#1D5C3E]">
                          Era · {h.year}
                        </span>
                      </div>

                      {embedded ? (
                        <h2 className="mt-4 font-editorial text-[28px] sm:text-[38px] font-extrabold leading-[1.04] tracking-[-0.02em] text-[#0E291E]">
                          {h.title}
                        </h2>
                      ) : (
                        <h3 className="mt-4 font-editorial text-[28px] sm:text-[38px] font-extrabold leading-[1.04] tracking-[-0.02em] text-[#0E291E]">
                          {h.title}
                        </h3>
                      )}

                      <p className="mt-4 font-editorial text-[14px] sm:text-[15px] leading-[1.75] text-[#4E5C55]">
                        {h.body}
                      </p>

                      <blockquote className="mt-6 border-l-2 border-[#1D5C3E] pl-4 font-serif-accent text-[21px] italic leading-snug text-[#0E291E]">
                        &ldquo;{quote}&rdquo;
                      </blockquote>
                    </div>
                  </article>
                </Reveal>
              )
            })}
          </ol>
        </div>
      </div>
    </section>
  )
}
