import { useState } from 'react'
import Reveal from './Reveal'
import { FAQS } from '../data/site'

export default function FAQSection() {
  const [openIndex, setOpenIndex] = useState<number | null>(0)

  const toggle = (i: number) => {
    setOpenIndex(openIndex === i ? null : i)
  }

  return (
    <section className="border-t border-[#1E1E1C]/[0.08] bg-[#EAE8E3] py-20 sm:py-28">
      <div className="mx-auto max-w-[860px] px-5 sm:px-8">
        <Reveal>
          <div className="text-center">
            <span className="font-body text-[10px] font-semibold uppercase tracking-[0.26em] text-[#9A5B1E]">
              Questions &amp; Answers
            </span>
            <h2 className="mt-3 display display-tight text-[36px] sm:text-[52px] text-[#1E1E1C]">
              Frequently <span className="italic text-[#9A5B1E]">asked</span>
            </h2>
            <p className="mt-3 font-body text-[14px] text-[#57554F]">
              Everything you need to know about our baking, dietary options, and Market Square visits.
            </p>
          </div>
        </Reveal>

        <div className="mt-12 divide-y divide-[#1E1E1C]/10 border-y border-[#1E1E1C]/10">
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
                    <span className="font-display text-[19px] sm:text-[21px] text-[#1E1E1C] group-hover:text-[#9A5B1E] transition-colors">
                      {faq.q}
                    </span>
                    <span
                      className={`grid h-8 w-8 shrink-0 place-items-center rounded-full border border-[#1E1E1C]/15 text-sm transition-all duration-300 ${
                        isOpen ? 'rotate-45 bg-[#1E1E1C] border-[#1E1E1C] text-white' : 'bg-white text-[#1E1E1C]'
                      }`}
                    >
                      +
                    </span>
                  </button>
                  {isOpen && (
                    <div className="pb-6 pr-10 font-body text-[14px] leading-relaxed text-[#57554F]">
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
