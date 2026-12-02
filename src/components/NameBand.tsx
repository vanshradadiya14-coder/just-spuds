import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { getOnlineProducts, subscribeMenu } from '../services/menuStore'
import { useReducedMotion } from '../hooks/useReducedMotion'

export default function NameBand() {
  const [products, setProducts] = useState(() => getOnlineProducts())
  const reduced = useReducedMotion()

  useEffect(() => {
    return subscribeMenu(() => {
      setProducts(getOnlineProducts())
    })
  }, [])

  const food = products.filter((p) =>
    ['SPUDS', 'BAGUETTES', 'PANINIS', 'SALADS'].includes(p.category),
  )
  const rows = [
    { items: food.filter((_, i) => i % 2 === 0), seconds: 64, reverse: false },
    { items: food.filter((_, i) => i % 2 === 1), seconds: 76, reverse: true },
  ].filter((r) => r.items.length > 0)

  return (
    <section
      aria-label="Our menu highlights"
      className="on-dark relative isolate overflow-hidden border-b border-white/[0.08] bg-[#13100E] py-10 sm:py-14"
    >
      <div className="flex flex-col gap-2 sm:gap-3">
        {rows.map((row, r) => {
          const loop = [...row.items, ...row.items, ...row.items, ...row.items]
          return (
            <div key={r} className="marquee-row flex">
              <ul
                className={`flex shrink-0 items-center ${reduced ? '' : 'animate-marquee'}`}
                style={
                  reduced
                    ? undefined
                    : {
                        animationDuration: `${row.seconds}s`,
                        animationDirection: row.reverse ? 'reverse' : 'normal',
                      }
                }
              >
                {loop.map((p, i) => {
                  const echo = i >= row.items.length
                  return (
                    <li
                      key={`${p.id}-${i}`}
                      className="flex shrink-0 items-center"
                      aria-hidden={echo || undefined}
                    >
                      <Link
                        to={`/menu/${p.id}`}
                        tabIndex={echo ? -1 : undefined}
                        className="band-name display whitespace-nowrap px-5 text-[34px] leading-none sm:px-8 sm:text-[60px] lg:text-[78px]"
                      >
                        {p.name}
                      </Link>
                      <span aria-hidden className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400/35" />
                    </li>
                  )
                })}
              </ul>
            </div>
          )
        })}
      </div>

      {/* Seamless edge feathering matching #13100E */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-y-0 left-0 w-16 sm:w-36"
        style={{ background: 'linear-gradient(to right, #13100E, transparent)' }}
      />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-y-0 right-0 w-16 sm:w-36"
        style={{ background: 'linear-gradient(to left, #13100E, transparent)' }}
      />
    </section>
  )
}
