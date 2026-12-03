import Reveal from './Reveal'
import { PillarIcon } from './Brand'
import { SITE } from '../data/site'

export default function Values() {
  return (
    <section className="relative overflow-hidden border-t border-[#0E291E]/[0.08] bg-[#FAF8F4] py-20 sm:py-24">
      <div className="mx-auto max-w-[1400px] px-5 sm:px-8">
        <ul className="grid gap-6 md:grid-cols-3 md:gap-8">
          {SITE.pillars.map((p, i) => (
            <Reveal
              as="li"
              key={p.id}
              delay={i}
              className="editorial-card group flex flex-col justify-between rounded-[28px] p-7 sm:p-8"
            >
              <div className="flex items-center justify-between">
                <div className="grid h-12 w-12 place-items-center rounded-2xl bg-[#EAF3EE] text-[#1D5C3E] transition-colors duration-300 group-hover:bg-[#0E291E] group-hover:text-[#F5C044]">
                  <PillarIcon name={p.icon} className="h-5 w-5" />
                </div>
                <span className="font-mono text-[11px] font-bold tracking-[0.16em] text-[#5A6560]">
                  0{i + 1}
                </span>
              </div>

              <div className="mt-7">
                <h3 className="font-editorial text-[22px] font-extrabold text-[#0E291E]">{p.title}</h3>
                <p className="mt-2.5 font-editorial text-[14px] leading-relaxed text-[#4E5C55]">
                  {p.copy}
                </p>
              </div>
            </Reveal>
          ))}
        </ul>
      </div>
    </section>
  )
}
