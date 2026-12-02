import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import Reveal from './Reveal'
import RevealImage from './RevealImage'
import { type CategoryId } from '../data/menu'
import { getCategories, getOnlineProducts, subscribeMenu } from '../services/menuStore'
import { gbp } from '../utils/format'

const FOOD: CategoryId[] = ['SPUDS', 'WRAPS', 'RICE_BOXES', 'BAGUETTES', 'PANINIS', 'SALADS']

export default function Range() {
  const [products, setProducts] = useState(() => getOnlineProducts())

  useEffect(() => {
    return subscribeMenu(() => {
      setProducts(getOnlineProducts())
    })
  }, [])

  const activeCategories = getCategories()

  const tiles = FOOD.map((id) => {
    const cat = activeCategories.find((c) => c.id === id)
    if (!cat) return null
    const items = products.filter((p) => p.category === id)
    const from = items.reduce((m, p) => Math.min(m, p.price), Infinity)
    return { cat, items, from, lead: items[0] }
  }).filter((t): t is NonNullable<typeof t> => t !== null && t.items.length > 0)

  const extras = activeCategories.filter(
    (c) => !FOOD.includes(c.id) && products.some((p) => p.category === c.id),
  )

  return (
    <section className="relative overflow-hidden border-y border-[#101B2D]/[0.07] bg-[#F3EDE0] py-20 sm:py-28">
      <div className="mx-auto max-w-[1400px] px-5 sm:px-8">
        <Reveal>
          <div className="flex flex-col gap-5 border-b border-[#101B2D]/10 pb-8 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <div className="flex items-center gap-3">
                <span className="font-mono text-[11px] text-[#B96A09]">02</span>
                <span className="h-px w-6 bg-[#B96A09]/35" aria-hidden />
                <span className="font-body text-[10px] font-semibold uppercase tracking-[0.26em] text-[#5B6472]">
                  The Counter Menu
                </span>
              </div>
              <h2 className="mt-4 display display-tight text-[40px] sm:text-[60px] text-[#101B2D]">
                Six ways to eat <span className="italic text-[#B96A09]">well</span>
              </h2>
            </div>
            <Link
              to="/menu"
              className="ul-draw shrink-0 self-start sm:self-auto font-body text-[11px] font-semibold uppercase tracking-[0.2em] text-[#101B2D] hover:text-[#B96A09] transition-colors"
            >
              See full menu →
            </Link>
          </div>
        </Reveal>

        <ul className="mt-10 sm:mt-12 grid grid-cols-2 gap-3.5 sm:gap-6 lg:grid-cols-3 lg:gap-7">
          {tiles.map((t, i) => (
            <li key={t.cat.id}>
              <Link
                to={`/menu#${t.cat.id}`}
                className="editorial-card group flex h-full flex-col overflow-hidden rounded-[22px] sm:rounded-[26px] p-2.5 sm:p-3.5 hover:-translate-y-1"
              >
                <div className="relative aspect-square sm:aspect-[4/3] overflow-hidden rounded-[16px] sm:rounded-[20px] bg-[#FBF8F1]">
                  <RevealImage
                    src={t.lead.image}
                    alt={t.cat.label}
                    fallbackLabel={t.cat.label}
                    className="h-full w-full"
                    imgClassName="transition-transform duration-[900ms] ease-cine group-hover:scale-[1.07]"
                    cover
                    delay={i * 0.05}
                  />
                  <span className="absolute bottom-2.5 right-2.5 rounded-full bg-[#101B2D]/90 px-3 py-1 font-body text-[10px] font-semibold tracking-[0.06em] text-[#F4B43A] backdrop-blur-md tabular-nums">
                    From {gbp(t.from)}
                  </span>
                </div>

                <div className="flex flex-1 flex-col justify-between px-1.5 pt-3.5 pb-1 sm:px-2 sm:pt-4">
                  <div>
                    <div className="flex items-baseline justify-between gap-2">
                      <h3 className="display text-[18px] sm:text-[23px] leading-tight text-[#101B2D] group-hover:text-[#B96A09] transition-colors">
                        {t.cat.label}
                      </h3>
                      <span className="hidden sm:inline font-mono text-[10px] text-[#5B6472] shrink-0">
                        {t.items.length} dishes
                      </span>
                    </div>
                    <p className="mt-1.5 font-body text-[12px] sm:text-[13px] leading-relaxed text-[#4A5568] line-clamp-2">
                      {t.cat.blurb}
                    </p>
                  </div>

                  <div className="mt-3.5 flex items-center justify-between border-t border-[#101B2D]/[0.07] pt-3 font-body text-[10px] font-semibold uppercase tracking-[0.18em] text-[#5B6472] group-hover:text-[#101B2D] transition-colors">
                    <span>{t.items.length} options</span>
                    <span className="transition-transform duration-300 group-hover:translate-x-1">→</span>
                  </div>
                </div>
              </Link>
            </li>
          ))}
        </ul>

        {extras.length > 0 && (
          <Reveal>
            <div className="mt-10 flex flex-wrap items-center justify-center gap-x-3 gap-y-2 border-t border-[#101B2D]/10 pt-7 font-body text-[12px] text-[#4A5568]">
              <span className="uppercase tracking-[0.18em] text-[10px] font-semibold text-[#5B6472]">Also serving</span>
              {extras.map((c) => (
                <Link
                  key={c.id}
                  to={`/menu#${c.id}`}
                  className="rounded-full border border-[#101B2D]/15 bg-white px-3.5 py-1 text-[11px] font-medium text-[#101B2D] transition hover:border-amber-600/50 hover:text-[#B96A09]"
                >
                  {c.label}
                </Link>
              ))}
            </div>
          </Reveal>
        )}
      </div>
    </section>
  )
}
