import PageHeader from '../components/PageHeader'
import Story from '../components/Story'
import Offer from '../components/Offer'
import { useDocumentMeta } from '../hooks/useDocumentMeta'

export default function StoryPage() {
  useDocumentMeta({
    title: 'Our Heritage — British Street Food Tradition & Fresh Baking',
    description:
      'Discover the heritage of the British jacket potato from Victorian street vendors to our modern kitchen in Aylesbury Market Square.',
  })
  return (
    <div className="bg-[#FAF8F4] text-[#0E291E]">
      <PageHeader
        eyebrow="The Heritage of the Spud"
        title="Britain's Original"
        titleItalic="Street Food"
        blurb="The humble jacket potato has nourished British workers and families for generations — from steaming Victorian street cans to fresh daily baking on Aylesbury Market Square."
        badge="Est. Market Square · Aylesbury"
        backdropImage="/assets/heritage/just-spuds-today.png"
        showcaseImages={{
          main: {
            src: '/assets/heritage/just-spuds-today.png',
            alt: 'Just Spuds counter on Aylesbury Market Square',
            label: 'Aylesbury Market Square',
            sub: 'Fresh small-batch baking daily',
          },
          topRight: {
            src: '/assets/heritage/aylesbury-market.png',
            alt: 'Historic Aylesbury Market Square heritage',
          },
          bottomLeft: {
            src: '/assets/food/spuds/great-british-classic.png',
            alt: 'Fluffy British King Edward Jacket Potato',
          },
        }}
      />
      <Story embedded />
      <Offer />
    </div>
  )
}
