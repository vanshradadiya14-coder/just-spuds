import { useState } from 'react'
import Reveal from './Reveal'
import { FAQS } from '../data/site'

export default function FAQSection() {
  const [openIndex, setOpenIndex] = useState<number | null>(0)

  const toggle = (i: number) => {
    setOpenIndex(openIndex === i ? null : i)
  }

  return (
    <section className="border-t border-[#14110F]/[0.08] bg-[#F3ECE2] py-20 sm:py-28">
      <div className="mx-auto max-w-[860px] px-5 sm:px-8">
        <Reveal>
          <div className="text-center">
            <span className="font-body text-[10px] font-semibold uppercase tracking-[0.26em] text-amber-800">
              Questions &amp; Answers
            </span>
            <h2 className="mt-3 display display-tight text-[36px] sm:text-[52px] text-[#14110F]">
              Frequently <span className="italic text-amber-800">asked</span>
            </h2>
            <p className="mt-3 font-body text-[14px] text-[#63564C]">
              Everything you need to know about our baking, dietary options, and Market Square visits.
            </p>
          </div>
        </Reveal>

        <div className="mt-12 divide-y divide-[#14110F]/10 border-y border-[#14110F]/10">
          {FAQS.map((faq, i) => {
            const isOpen = openIndex === i
            return (
              <Reveal key={i} delay={i * 0.04}>
                <div>
                  <button
                    type="button"
                    onClick={() => toggle(i)}
                    aria-expanded={isOpen}
                    className="flex w-full items-center justify-between py-5 text-left gap-4 group"
                  >
                    <span className="font-display text-[19px] sm:text-[21px] text-[#14110F] group-hover:text-amber-800 transition-colors">
                      {faq.q}
                    </span>
                    <span
                      className={`grid h-8 w-8 shrink-0 place-items-center rounded-full border border-[#14110F]/15 text-sm transition-all duration-300 ${
                        isOpen ? 'rotate-45 bg-[#14110F] border-[#14110F] text-white' : 'bg-white text-[#14110F]'
                      }`}
                    >
                      +
                    </span>
                  </button>
                  {isOpen && (
                    <div className="pb-6 pr-10 font-body text-[14px] leading-relaxed text-[#63564C]">
                      {faq.a}
                    </div>
                  )}
                </div>
              </Reveal>
            )
          })}
        </div>
      </div>
    </section>
  )
}
