import { useEffect, useRef } from 'react'
import { useLocation } from 'react-router-dom'

/** Ultra-thin top reading indicator. */
export default function ScrollProgress() {
  const barRef = useRef<HTMLElement>(null)
  const { pathname } = useLocation()

  useEffect(() => {
    let frame = 0
    const el = barRef.current
    if (!el) return

    const measure = () => {
      frame = 0
      const h = document.documentElement
      const max = h.scrollHeight - h.clientHeight
      const p = max > 0 ? Math.min(1, Math.max(0, h.scrollTop / max)) : 0
      el.style.transform = `scaleX(${p})`
    }

    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(measure)
    }

    measure()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll, { passive: true })
    return () => {
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
      if (frame) cancelAnimationFrame(frame)
    }
  }, [pathname])

  return (
    <div className="fixed inset-x-0 top-0 z-[60] h-[2.5px] pointer-events-none text-[#F5C044]">
      <i ref={barRef} className="block h-full bg-current origin-left will-change-transform" style={{ transform: 'scaleX(0)' }} />
    </div>
  )
}
