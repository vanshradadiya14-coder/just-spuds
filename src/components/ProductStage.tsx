import SmartImage from './SmartImage'

/**
 * Full-bleed sculptural food photograph stage.
 * Displays studio food shots cleanly edge-to-edge without floating grey boxes.
 */
export default function ProductStage({
  src,
  alt,
  className = '',
}: {
  src: string
  alt: string
  className?: string
  tone?: 'dark' | 'light'
  parallax?: boolean
}) {
  return (
    <div className={`relative overflow-hidden rounded-[24px] shadow-[0_24px_54px_-20px_rgba(30, 30, 28,0.28)] ${className}`}>
      <SmartImage
        src={src}
        alt={alt}
        className="aspect-[4/3] sm:aspect-square w-full"
        cover
        eager
      />
    </div>
  )
}
