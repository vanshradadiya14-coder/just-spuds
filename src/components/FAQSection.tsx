import { useState } from 'react'
import Reveal from './Reveal'
import { FAQS } from '../data/site'

export default function FAQSection() {
  const [openIndex, setOpenIndex] = useState<number | null>(0)

  const toggle = (i: number) => {
    setOpenIndex(openIndex === i ? null : i)
  }

  return (
    <section className="border-t border-[#0E291E]/[0.08] bg-[#F2EFE8]/70 py-20 sm:py-28">
      <div className="mx-auto max-w-[860px] px-5 sm:px-8">
        <Reveal>
          <div className="text-center">
            <span className="font-editorial text-[12px] font-bold uppercase tracking-[0.2em] text-[#1D5C3E]">
              Questions &amp; Answers
            </span>
            <h2 className="mt-2 font-editorial text-[36px] sm:text-[52px] font-extrabold leading-[0.98] text-[#0E291E]">
              Frequently{' '}
              <span className="font-serif-accent italic font-normal text-[#1D5C3E] text-[44px] sm:text-[64px]">
                asked
              </span>
            </h2>
            <p className="mt-3 font-editorial text-[15px] text-[#4E5C55]">
              Everything you need to know about our baking, dietary options, and Market Square visits.
            </p>
          </div>
        </Reveal>

        <div className="mt-12 divide-y divide-[#0E291E]/10 border-y border-[#0E291E]/10">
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
                    <span className="font-editorial text-[18px] sm:text-[20px] font-bold text-[#0E291E] group-hover:text-[#1D5C3E] transition-colors">
                      {faq.q}
                    </span>
                    <span
                      className={`grid h-8 w-8 shrink-0 place-items-center rounded-full border border-[#0E291E]/15 text-sm font-bold transition-all duration-300 ${
                        isOpen ? 'rotate-45 bg-[#0E291E] border-[#0E291E] text-[#F5C044]' : 'bg-white text-[#0E291E]'
                      }`}
                    >
                      +
                    </span>
                  </button>
                  {isOpen && (
                    <div className="pb-6 pr-10 font-editorial text-[14px] leading-relaxed text-[#4E5C55]">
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
