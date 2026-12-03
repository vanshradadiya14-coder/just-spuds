import Builder from '../components/Builder'
import PageHeader from '../components/PageHeader'
import FulfillmentSwitcher from '../components/FulfillmentSwitcher'
import { useCart } from '../hooks/useCart'
import { useDocumentMeta } from '../hooks/useDocumentMeta'

export default function BuildPage() {
  const { fulfilment } = useCart()

  useDocumentMeta({
    title: 'Craft Your Own Spud — Build Your Fresh Baked Potato',
    description:
      'Customise your hot oven-baked potato with fresh fillings, grated mature cheddar, baked beans, crispy bacon, and artisan dressings.',
  })

  return (
    <>
      <PageHeader
        ghost="CRAFT"
        eyebrow={fulfilment === 'delivery' ? 'Local Delivery Active' : 'Store Pick Up Active'}
        title="Craft Your Spud"
        titleItalic="topped your way"
        blurb="Start with a steaming British King Edward jacket potato or bowl, then layer melted cheeses, hearty fillings, fresh salads, and house dressings."
      />
      <div className="border-b border-[#1E1E1C]/10 bg-[#EAE8E3] py-4">
        <div className="mx-auto max-w-3xl px-4">
          <FulfillmentSwitcher tone="light" />
        </div>
      </div>
      <Builder embedded />
    </>
  )
}
