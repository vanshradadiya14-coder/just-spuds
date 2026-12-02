import Reveal from './Reveal'
import { PillarIcon } from './Brand'
import { SITE } from '../data/site'

export default function Values() {
  return (
    <section className="relative overflow-hidden border-b border-[#14110F]/[0.08] bg-[#FAF6F0] py-20 sm:py-24">
      <div className="mx-auto max-w-[1400px] px-5 sm:px-8">
        <ul className="grid gap-6 md:grid-cols-3 md:gap-8">
          {SITE.pillars.map((p, i) => (
            <Reveal
              as="li"
              key={p.id}
              delay={i}
              className="editorial-card group flex flex-col justify-between rounded-[26px] p-7 sm:p-8"
            >
              <div className="flex items-center justify-between">
                <div className="grid h-11 w-11 place-items-center rounded-2xl bg-[#F3ECE2] text-[#14110F] transition-colors duration-300 group-hover:bg-amber-400">
                  <PillarIcon name={p.icon} className="h-5 w-5" />
                </div>
                <span className="font-mono text-[11px] tracking-[0.16em] text-[#6B5E53]">
                  0{i + 1}
                </span>
              </div>

              <div className="mt-7">
                <h3 className="display text-[24px] text-[#14110F]">{p.title}</h3>
                <p className="mt-2.5 font-body text-[14px] leading-relaxed text-[#63564C]">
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
