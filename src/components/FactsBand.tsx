import { useState, useEffect } from 'react'
import Reveal from './Reveal'
import { getOnlineProducts, getExtras, getSauces, subscribeMenu } from '../services/menuStore'
import { gbp } from '../utils/format'
import { type CategoryId } from '../data/menu'

const MAIN_CATEGORIES: readonly CategoryId[] = ['SPUDS', 'WRAPS', 'RICE_BOXES', 'BAGUETTES', 'PANINIS', 'SALADS']

export default function FactsBand() {
  const [products, setProducts] = useState(() => getOnlineProducts())
  const [extras, setExtras] = useState(() => getExtras())
  const [sauces, setSauces] = useState(() => getSauces())

  useEffect(() => {
    return subscribeMenu(() => {
      setProducts(getOnlineProducts())
      setExtras(getExtras())
      setSauces(getSauces())
    })
  }, [])

  const priced = products.filter((p) => p.price > 0)
  const mains = priced.filter((p) => MAIN_CATEGORIES.includes(p.category))
  const from = (mains.length ? mains : priced).reduce((min, p) => Math.min(min, p.price), Infinity)

  const facts = [
    { figure: `${priced.length}+`, label: 'Freshly prepared dishes' },
    { figure: gbp(from), label: 'Hot mains starting from' },
    { figure: `${extras.length}+`, label: 'Toppings & grated cheeses' },
    { figure: `${sauces.length}`, label: 'Complimentary house sauces' },
  ]

  return (
    <section className="on-dark relative overflow-hidden border-y border-white/[0.08] bg-[#14110F] py-16 sm:py-22">
      <div className="mx-auto max-w-[1400px] px-5 sm:px-8">
        <ul className="grid grid-cols-2 gap-y-10 sm:gap-y-12 lg:grid-cols-4 lg:divide-x lg:divide-white/10">
          {facts.map((f, i) => (
            <Reveal as="li" key={f.label} delay={i} className="px-4 text-center">
              <p className="display display-tight text-[42px] sm:text-[58px] lg:text-[66px] text-amber-300 tabular-nums">
                {f.figure}
              </p>
              <p className="mx-auto mt-3 max-w-[18ch] font-body text-[10px] font-semibold uppercase leading-relaxed tracking-[0.22em] text-white/55">
                {f.label}
              </p>
            </Reveal>
          ))}
        </ul>
      </div>
    </section>
  )
}
