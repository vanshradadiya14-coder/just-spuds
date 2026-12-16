/**
 * Soft gold glow behind the staff screens. It never moves: these screens stay
 * on all day, and an animation here kept the till's processor busy all day too.
 */
export default function FixedAmbientBackdrop(_props: { variant?: 'portal' }) {
  return (
    <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden contain-strict" aria-hidden="true">
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_70%_60%_at_50%_0%,rgba(245,158,11,0.12),transparent)]" />
      <div className="absolute -left-32 -top-32 h-[420px] w-[420px] rounded-full bg-[#D9A430]/10 blur-[120px]" />
      <div className="absolute -bottom-32 -right-32 h-[460px] w-[460px] rounded-full bg-[#B8892A]/[0.08] blur-[130px]" />
    </div>
  )
}
