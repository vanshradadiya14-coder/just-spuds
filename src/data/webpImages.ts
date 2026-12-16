/**
 * SMALL COPIES OF THE PHOTOGRAPHS
 *
 * Each photo below also exists as a WebP next to it under /public/assets, with
 * ".webp" added to its name: 800 px wide, quality 80, about 60 KB instead of
 * about 1 MB. Screens load that one and fall back to the original.
 *
 * If you replace a photo, make its .webp again, or delete the .webp and its line
 * here. Otherwise the old picture stays on the site. A photo that is not listed
 * simply loads as it is.
 */
const WITH_WEBP = new Set([
  'drinks/coca-cola.png',
  'drinks/coffee/coffee-promo.png',
  'drinks/coke-zero.png',
  'drinks/fanta.png',
  'drinks/orange-juice.png',
  'drinks/red-bull.png',
  'drinks/spring-water.png',
  'drinks/sprite.png',
  'drinks/thick-shake/shake-promo.png',
  'food/baguette/baguette-feature.png',
  'food/baguette/bbq-chicken.png',
  'food/baguette/chicken-mayo.png',
  'food/baguette/chicken-tikka.png',
  'food/baguette/coronation.png',
  'food/baguette/plain-chicken.png',
  'food/baguette/tuna-crunch.png',
  'food/baguette/tuna-mayo.png',
  'food/panini/cheese-tomato.png',
  'food/panini/panini-feature.png',
  'food/panini/pulled-chicken.png',
  'food/panini/tuna-cheese.png',
  'food/paninis/steak-onion-panini.jpg',
  'food/pita/pita-feature.png',
  'food/rice-bowl/rice-bowl-feature.png',
  'food/rice_boxes/lamb-steak-box.jpg',
  'food/salad/chicken-salad.png',
  'food/salad/garden-salad.png',
  'food/salad/just-salad.png',
  'food/salad/salad-feature.png',
  'food/salad/tuna-salad.png',
  'food/spuds/chilli-con-carne.png',
  'food/spuds/great-british-classic.jpg',
  'food/spuds/great-british-classic.png',
  'food/spuds/just-a-spud.png',
  'food/spuds/just-cheese.png',
  'food/spuds/just-chicken.png',
  'food/spuds/mexican-fiesta.png',
  'food/spuds/spud-father.png',
  'food/spuds/tuna-mayo.png',
  'food/wraps/beef-steak-tikka-wrap.png',
  'food/wraps/chicken-periperi-tikka-wrap.png',
  'food/wraps/lamb-steak-tikka-wrap.png',
  'food/wraps/peri-peri-wrap.jpg',
  'heritage/aylesbury-market.png',
  'heritage/just-spuds-today.png',
  'heritage/victorian-potato-seller.png',
])

/** The round logo at screen size. The full logo.png (947 KB) is for sharing and app icons. */
export const LOGO_SMALL = '/assets/brand/logo-192.webp'

/** The small copy of a local photo ("/assets/food/…"), if it has one. */
export function webpCopy(src: string): string | undefined {
  const key = src.replace(/^\/?assets\//, '')
  return WITH_WEBP.has(key) ? `/assets/${key}.webp` : undefined
}
