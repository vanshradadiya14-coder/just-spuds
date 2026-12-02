import { useEffect, useRef } from 'react'
import SmartImage from './SmartImage'
import { useReducedMotion } from '../hooks/useReducedMotion'

/**
 * Editorial food stage: subtle pointer parallax + soft studio light pool.
 */
export default function ProductStage({
  src,
  alt,
  className = '',
  tone = 'dark',
}: {
  src: string
  alt: string
  className?: string
  tone?: 'dark' | 'light'
  parallax?: boolean
}) {
  const obj = useRef<HTMLDivElement>(null)
  const reduced = useReducedMotion()

  useEffect(() => {
    if (reduced) return
    const el = obj.current
    if (!el) return

    const onMove = (e: PointerEvent) => {
      const w = window.innerWidth || 1
      const h = window.innerHeight || 1
      const x = ((e.clientX / w) * 2 - 1) * 9
      const y = ((e.clientY / h) * 2 - 1) * 6
      const rot = ((e.clientX / w) * 2 - 1) * 1.4
      el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) rotate(${rot.toFixed(1)}deg)`
    }

    window.addEventListener('pointermove', onMove, { passive: true })
    return () => {
      window.removeEventListener('pointermove', onMove)
    }
  }, [reduced])

  return (
    <div className={`relative ${className}`}>
      {/* Studio light pool behind dish */}
      <div
        aria-hidden
        className="pointer-events-none absolute left-1/2 top-1/2 h-[108%] w-[108%] -translate-x-1/2 -translate-y-1/2"
        style={{
          background:
            tone === 'dark'
              ? 'radial-gradient(circle at 50% 48%, rgba(245,194,73,0.16), rgba(255,255,255,0.04) 40%, transparent 68%)'
              : 'radial-gradient(circle at 50% 48%, rgba(255,255,255,0.9), rgba(20,17,15,0.04) 52%, transparent 72%)',
        }}
      />

      <div ref={obj} className="relative will-change-transform transition-transform duration-150 ease-out">
        <div className={reduced ? '' : 'float-idle'}>
          <SmartImage
            src={src}
            alt={alt}
            className="aspect-square w-full"
            imgClassName={
              tone === 'dark'
                ? 'drop-shadow-[0_36px_54px_rgba(0,0,0,0.65)]'
                : 'drop-shadow-[0_28px_44px_rgba(20,17,15,0.22)]'
            }
            eager
          />
        </div>
      </div>

      {/* Contact shadow */}
      <div
        aria-hidden
        className="pointer-events-none absolute bottom-[3%] left-1/2 h-[6%] w-[52%] -translate-x-1/2 rounded-[50%]"
        style={{
          background:
            tone === 'dark'
              ? 'radial-gradient(ellipse, rgba(0,0,0,0.58), transparent 72%)'
              : 'radial-gradient(ellipse, rgba(20,17,15,0.18), transparent 72%)',
        }}
      />
    </div>
  )
}
