import Reveal from './Reveal'
import { PillarIcon } from './Brand'
import { SITE } from '../data/site'

export default function Values() {
  return (
    <section className="relative overflow-hidden border-b border-[#101B2D]/[0.08] bg-[#FBF8F1] py-20 sm:py-24">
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
                <div className="grid h-11 w-11 place-items-center rounded-2xl bg-[#F3EDE0] text-[#101B2D] transition-colors duration-300 group-hover:bg-[#F4B43A]">
                  <PillarIcon name={p.icon} className="h-5 w-5" />
                </div>
                <span className="font-mono text-[11px] tracking-[0.16em] text-[#5B6472]">
                  0{i + 1}
                </span>
              </div>

              <div className="mt-7">
                <h3 className="display text-[24px] text-[#101B2D]">{p.title}</h3>
                <p className="mt-2.5 font-body text-[14px] leading-relaxed text-[#4A5568]">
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
