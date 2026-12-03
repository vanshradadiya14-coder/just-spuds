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
        title="Build your spud,"
        titleItalic="topped your way"
        blurb="Start with a steaming, fluffy British King Edward jacket potato or bowl, then layer melted cheeses, hearty fillings, fresh salads, and house dressings."
        compact
      />
      <div className="pb-6">
        <div className="mx-auto max-w-3xl px-4 sm:px-8">
          <FulfillmentSwitcher tone="light" />
        </div>
      </div>
      <Builder embedded />
    </div>
  )
}
