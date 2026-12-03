import PageHeader from '../components/PageHeader'
import FindUs from '../components/FindUs'
import Values from '../components/Values'
import FAQSection from '../components/FAQSection'
import { useDocumentMeta } from '../hooks/useDocumentMeta'

export default function FindUsPage() {
  useDocumentMeta({
    title: 'Find Us — Market Square, Aylesbury HP20 1SN | Hours & Map',
    description:
      'Visit Just Spuds on historic Market Square in Aylesbury. Open daily 11:00–22:00. Hot counter pickup, seating, and town centre directions.',
  })
  return (
    <div className="bg-[#FAF8F4] text-[#0E291E]">
      <PageHeader
        eyebrow="Visit the Counter"
        title="Market"
        titleItalic="Square"
        blurb="Find us right by Brook House opposite the clock tower in Aylesbury — steaming hot fluffy spuds served straight from the oven every day."
        badge="HP20 1SN · Open Daily"
        backdropImage="/assets/heritage/just-spuds-today.png"
        showcaseImages={{
          main: {
            src: '/assets/heritage/just-spuds-today.png',
            alt: 'Just Spuds counter in Market Square, Aylesbury',
            label: 'Shop B, Brook House',
            sub: 'Market Square · HP20 1SN',
          },
          topRight: {
            src: '/assets/food/spuds/spud-father.png',
            alt: 'The Spud Father Jacket Potato',
          },
          bottomLeft: {
            src: '/assets/food/baguette/baguette-feature.png',
            alt: 'Fresh Crusty Baguettes',
          },
        }}
      />
      <FindUs embedded />
      <FAQSection />
      <Values />
    </div>
  )
}
