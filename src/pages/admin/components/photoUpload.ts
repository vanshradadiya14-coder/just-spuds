/**
 * Product photos picked in the back office.
 *
 * The whole menu, photos included, goes to every customer phone and till, so a
 * photo is made small before it is saved. A photo straight from a phone camera
 * used to fill a till's storage.
 */

/** Ready-made photos to choose from. Every path must exist under public/ (checked by the tests). */
export const IMAGE_PRESETS = [
  { label: 'Classic Cheddar & Beans Spud', url: '/assets/food/spuds/great-british-classic.jpg' },
  { label: 'Peri-Peri Chicken Tikka Wrap', url: '/assets/food/wraps/peri-peri-wrap.jpg' },
  { label: 'Lamb Steak Tikka Rice Box', url: '/assets/food/rice_boxes/lamb-steak-box.jpg' },
  { label: 'Steak & Onion Panini Melt', url: '/assets/food/paninis/steak-onion-panini.jpg' },
  { label: 'Chilli Con Carne Spud', url: '/assets/food/spuds/chilli-con-carne.png' },
  { label: 'Tuna Mayo Spud', url: '/assets/food/spuds/tuna-mayo.png' },
  { label: 'Crisp Chicken Baguette', url: '/assets/food/baguette/plain-chicken.png' },
  { label: 'Greek Feta Salad', url: '/assets/food/salad/just-salad.png' },
  { label: 'Coke Zero Can', url: '/assets/drinks/coke-zero.png' },
]

/** Longest photo we store, in characters (about 90 KB of picture). */
export const MAX_PHOTO_CHARS = 120_000
const SIDES = [800, 640, 480]
const QUALITIES = [0.8, 0.65, 0.5]

export const isUploadedPhoto = (src: string | undefined): boolean => Boolean(src && src.startsWith('data:'))

/** Draws the photo at this size and quality and returns it as a data URL. */
export type PhotoEncoder = (side: number, quality: number) => string

/** The best version that is small enough, or null when even the smallest is too big. */
export function smallestGoodPhoto(encode: PhotoEncoder): string | null {
  for (const side of SIDES) {
    for (const quality of QUALITIES) {
      const url = encode(side, quality)
      if (url.startsWith('data:image/') && url.length <= MAX_PHOTO_CHARS) return url
    }
  }
  return null
}

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    const done = (fn: () => void) => {
      URL.revokeObjectURL(url)
      fn()
    }
    img.onload = () => done(() => resolve(img))
    img.onerror = () => done(() => reject(new Error('unreadable')))
    img.src = url
  })
}

/** Makes a picked photo small enough to store. The error text can be shown as it is. */
export async function shrinkPhoto(file: File): Promise<{ ok: true; dataUrl: string } | { ok: false; message: string }> {
  // Some phones send HEIC files without a type; those fail to open below.
  if (file.type && !file.type.startsWith('image/')) return { ok: false, message: 'That file is not a photo. Pick a JPG or PNG.' }
  let img: HTMLImageElement
  try {
    img = await loadImage(file)
  } catch {
    return { ok: false, message: 'This photo could not be opened. iPhone HEIC photos may not work here: save it as a JPG and try again.' }
  }
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  if (!ctx || !img.naturalWidth || !img.naturalHeight) return { ok: false, message: 'This photo could not be opened. Try another one.' }

  const photo = smallestGoodPhoto((side, quality) => {
    const scale = Math.min(1, side / Math.max(img.naturalWidth, img.naturalHeight))
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale))
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    const webp = canvas.toDataURL('image/webp', quality)
    if (webp.startsWith('data:image/webp')) return webp
    // Some Safari versions cannot make WebP and hand back a huge PNG instead.
    // JPEG has no see-through parts, so they get a white background.
    ctx.globalCompositeOperation = 'destination-over'
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.globalCompositeOperation = 'source-over'
    return canvas.toDataURL('image/jpeg', quality)
  })
  return photo ? { ok: true, dataUrl: photo } : { ok: false, message: 'This photo is still too big after shrinking. Pick a simpler or smaller one.' }
}
