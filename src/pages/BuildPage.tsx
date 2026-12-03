import Builder from '../components/Builder'
import PageHeader from '../components/PageHeader'
import FulfillmentSwitcher from '../components/FulfillmentSwitcher'
import { useCart } from '../hooks/useCart'
import { useDocumentMeta } from '../hooks/useDocumentMeta'

export default function BuildPage() {
  const { fulfilment } = useCart()

  useDocumentMeta({
    title: 'Build Your Own Spud — Fluffy Oven-Baked Jacket Potatoes',
    description:
      'Customise your hot oven-baked potato with fresh fillings, grated mature cheddar, baked beans, crispy bacon, and house dressings.',
  })

  return (
    <div className="bg-[#FAF8F4] text-[#0E291E]">
      <PageHeader
        eyebrow={fulfilment === 'delivery' ? 'Local Delivery Active' : 'Store Pick Up Active'}
        title="Build your spud"
        titleItalic="topped your way"
        blurb="Start with a steaming, fluffy British King Edward jacket potato or bowl, then layer melted cheeses, hearty fillings, fresh salads, and house dressings."
        badge="Live Macros & Pricing"
        backdropImage="/assets/food/spuds/chilli-con-carne.png"
        showcaseImages={{
          main: {
            src: '/assets/food/spuds/chilli-con-carne.png',
            alt: 'Slow-cooked Chilli Con Carne Fluffy Jacket Potato',
            label: 'Layer Your Own Flavour',
            sub: 'Cheddar · Chilli · Crisp Salad',
          },
          topRight: {
            src: '/assets/food/spuds/spud-father.png',
            alt: 'The Spud Father Loaded Potato',
          },
          bottomLeft: {
            src: '/assets/food/salad/salad-feature.png',
            alt: 'Crisp Complimentary Salad Fillings',
          },
        }}
        compact
      >
        <div className="max-w-3xl">
          <FulfillmentSwitcher tone="dark" />
        </div>
      </PageHeader>
      <div className="px-2 pb-4 pt-1 sm:px-3">
        <div className="overflow-hidden rounded-[28px] sm:rounded-[38px]">
          <Builder embedded />
        </div>
      </div>
    </div>
  )
}
