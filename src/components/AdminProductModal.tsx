import { useState, useEffect, type ChangeEvent } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { type Product, type CategoryId } from '../data/menu'
import { getCategories, getExtras, getProductById, getProducts, getStoreSettings, saveStoreSettings } from '../services/menuStore'
import AllergenPicker from '../pages/admin/components/AllergenPicker'
import { idFromName, parsePounds, toAllergenChoices } from '../pages/admin/components/adminForms'
import { IMAGE_PRESETS, isUploadedPhoto, shrinkPhoto } from '../pages/admin/components/photoUpload'
import { listsGluten } from '../utils/allergens'
import { gbp } from '../utils/format'
import SmartImage from './SmartImage'

interface AdminProductModalProps {
  isOpen: boolean
  onClose: () => void
  /** False when the item could not be stored; the form then stays open and says so. */
  onSave: (product: Product) => boolean
  initialProduct?: Product | null
}

export default function AdminProductModal({
  isOpen,
  onClose,
  onSave,
  initialProduct,
}: AdminProductModalProps) {
  const activeCategories = getCategories()
  const toppings = getExtras()

  const [name, setName] = useState('')
  const [category, setCategory] = useState<CategoryId>('SPUDS')
  const [isAddingCategory, setIsAddingCategory] = useState(false)
  const [newCategoryName, setNewCategoryName] = useState('')
  const [priceGbp, setPriceGbp] = useState('6.45')
  /** Blank = the till charges the website price. */
  const [storePriceGbp, setStorePriceGbp] = useState('')
  const [size, setSize] = useState('Regular')
  const [description, setDescription] = useState('')
  const [baseFillingsInput, setBaseFillingsInput] = useState('')
  const [image, setImage] = useState('/assets/food/spuds/great-british-classic.png')
  const [customImage, setCustomImage] = useState('')
  const [selectedExtras, setSelectedExtras] = useState<string[]>([])
  const [vegetarian, setVegetarian] = useState(false)
  const [glutenFree, setGlutenFree] = useState(false)
  const [halalFriendly, setHalalFriendly] = useState(false)
  const [mealEligible, setMealEligible] = useState(true)
  const [calories, setCalories] = useState<number | ''>('')
  const [protein, setProtein] = useState('')
  const [carbs, setCarbs] = useState('')
  const [fat, setFat] = useState('')
  const [allergens, setAllergens] = useState<string[]>([])
  const [barcode, setBarcode] = useState('')
  const [costPriceGbp, setCostPriceGbp] = useState('')
  const [vatRate, setVatRate] = useState<number>(20)
  const [stockQuantity, setStockQuantity] = useState<number>(45)
  const [stockTouched, setStockTouched] = useState(false)
  const [lowStockThreshold, setLowStockThreshold] = useState<number>(5)
  const [channelVisibility, setChannelVisibility] = useState<'all' | 'in_store_only' | 'online_only'>('all')
  const [error, setError] = useState('')
  const [photoNote, setPhotoNote] = useState<{ bad: boolean; text: string } | null>(null)

  useEffect(() => {
    setStockTouched(false)
    setError('')
    setPhotoNote(null)
    if (initialProduct) {
      setName(initialProduct.name)
      setCategory(initialProduct.category)
      setPriceGbp((initialProduct.price / 100).toFixed(2))
      setStorePriceGbp(typeof initialProduct.storePrice === 'number' ? (initialProduct.storePrice / 100).toFixed(2) : '')
      setSize(initialProduct.size || 'Regular')
      setDescription(initialProduct.description)
      setBaseFillingsInput(initialProduct.baseToppings ? initialProduct.baseToppings.join(', ') : '')
      setImage(initialProduct.image)
      setCustomImage(initialProduct.image.startsWith('data:') || initialProduct.image.startsWith('http') ? initialProduct.image : '')
      setSelectedExtras(initialProduct.extras || getExtras().map((e) => e.id))
      setVegetarian(initialProduct.vegetarian)
      setGlutenFree(initialProduct.glutenFree ?? false)
      setHalalFriendly(initialProduct.halalFriendly ?? false)
      setMealEligible(initialProduct.mealEligible)
      setCalories(initialProduct.calories ?? '')
      setProtein(initialProduct.protein ?? '')
      setCarbs(initialProduct.carbs ?? '')
      setFat(initialProduct.fat ?? '')
      setAllergens(toAllergenChoices(initialProduct.allergens))
      setBarcode(initialProduct.barcode || '')
      setCostPriceGbp(typeof initialProduct.costPrice === 'number' ? (initialProduct.costPrice / 100).toFixed(2) : '')
      setVatRate(initialProduct.vatRate ?? 20)
      setStockQuantity(initialProduct.stockQuantity ?? 45)
      setLowStockThreshold(initialProduct.lowStockThreshold ?? 5)
      setChannelVisibility(initialProduct.channelVisibility || 'all')
    } else {
      // New item defaults
      setName('')
      setCategory('SPUDS')
      setPriceGbp('6.45')
      setStorePriceGbp('')
      setSize('Regular')
      setDescription('')
      setBaseFillingsInput('')
      setImage('/assets/food/spuds/great-british-classic.png')
      setCustomImage('')
      setSelectedExtras(getExtras().map((e) => e.id))
      setVegetarian(false)
      setGlutenFree(false)
      setHalalFriendly(false)
      setMealEligible(true)
      setCalories('')
      setProtein('')
      setCarbs('')
      setFat('')
      setAllergens([])
      setBarcode('')
      setCostPriceGbp('')
      setVatRate(20)
      setStockQuantity(45)
      setLowStockThreshold(5)
      setChannelVisibility('all')
    }
  }, [initialProduct, isOpen])

  if (!isOpen) return null

  const handleFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    // So picking the same file again after a failure still does something.
    e.target.value = ''
    if (!file) return
    setPhotoNote({ bad: false, text: 'Making the photo smaller...' })
    const res = await shrinkPhoto(file)
    if (!res.ok) return setPhotoNote({ bad: true, text: res.message })
    setCustomImage(res.dataUrl)
    setImage(res.dataUrl)
    // Every uploaded photo is downloaded with the menu by every customer.
    const others = getProducts().filter((p) => p.id !== initialProduct?.id && isUploadedPhoto(p.image)).length
    setPhotoNote(
      others >= 3
        ? { bad: true, text: `Photo added. ${others} other items already use uploaded photos. More than a few make the website and tills slower, so use a ready-made photo where you can.` }
        : { bad: false, text: 'Photo added. Save the item to use it.' },
    )
  }

  const handleExtraToggle = (extraId: string) => {
    setSelectedExtras((prev) =>
      prev.includes(extraId) ? prev.filter((id) => id !== extraId) : [...prev, extraId]
    )
  }

  const handleAddNewCategory = () => {
    if (!newCategoryName.trim()) {
      setIsAddingCategory(false)
      return
    }
    const newId = newCategoryName.trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_')
    const settings = getStoreSettings()
    const custom = settings.customCategories || []
    
    // Check if exists
    if (!activeCategories.find(c => c.id === newId)) {
      settings.customCategories = [...custom, { id: newId, label: newCategoryName.trim(), blurb: '' }]
      saveStoreSettings(settings)
    }
    
    setCategory(newId)
    setNewCategoryName('')
    setIsAddingCategory(false)
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    if (!name.trim()) return setError('Give the item a name.')

    const pricePence = parsePounds(priceGbp)
    if (pricePence === null) return setError('Website price: type an amount such as 6.45.')
    // Blank, or the same as the website, means one price everywhere.
    const storePenceRaw = storePriceGbp.trim() === '' ? undefined : parsePounds(storePriceGbp)
    if (storePenceRaw === null) return setError('Till price: type an amount such as 5.95, or tap "Same".')
    const storePricePence = storePenceRaw !== pricePence ? storePenceRaw : undefined
    const costPricePence = costPriceGbp.trim() === '' ? undefined : parsePounds(costPriceGbp)
    if (costPricePence === null) return setError('Cost price: type an amount such as 1.80, or leave it blank.')

    // Other tills and the website may have changed this item while the form was open:
    // everything the form does not edit comes from the item as it is now.
    const base = initialProduct ? getProductById(initialProduct.id) ?? initialProduct : undefined
    const id = base?.id ?? (idFromName(name) || `prod-${Date.now()}`)
    if (!base && getProductById(id)) return setError(`"${getProductById(id)!.name}" is already on the menu. Use a different name, or edit that item.`)

    if (allergens.length === 0) {
      if (!base) return setError('Tick the allergens in this item, or "None of the 14".')
      if (!window.confirm(`No allergens are set for ${base.name}. Customers will be told to ask staff.\n\nSave it anyway?`)) return
    }

    const code = barcode.trim()
    const sameBarcode = code ? getProducts().find((p) => p.id !== id && p.barcode === code) : undefined
    if (sameBarcode && !window.confirm(`Barcode ${code} is already on ${sameBarcode.name}, so a scan may add the wrong item.\n\nSave it anyway?`)) return

    const productToSave: Product = {
      ...(base ?? { model: null, video: null, sauces: true, available: true }),
      id,
      name: name.trim(),
      category,
      price: pricePence,
      storePrice: storePricePence,
      size,
      description: description.trim(),
      image: customImage.trim() || image,
      extras: selectedExtras,
      vegetarian,
      glutenFree: glutenFree && !listsGluten(allergens),
      halalFriendly,
      mealEligible,
      baseToppings: baseFillingsInput
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      ...(base?.tags ? { tags: base.tags.filter((t) => (vegetarian || !/vegetarian/i.test(t)) && (halalFriendly || !/halal/i.test(t))) } : {}),
      calories: calories === '' ? undefined : calories,
      protein: protein.trim() || undefined,
      carbs: carbs.trim() || undefined,
      fat: fat.trim() || undefined,
      allergens,
      barcode: code || undefined,
      costPrice: costPricePence,
      vatRate,
      // An untouched count stays as it is now: sales keep changing it while the form is open.
      stockQuantity: base && !stockTouched ? base.stockQuantity : stockQuantity,
      lowStockThreshold: Number(lowStockThreshold) || 5,
      channelVisibility,
    }

    if (!onSave(productToSave)) {
      return setError(
        isUploadedPhoto(productToSave.image)
          ? 'Could not save: the photo is too large or this device is out of storage. Pick a ready-made photo and try again.'
          : 'Could not save: this device is out of storage.',
      )
    }
    onClose()
  }

  return (
    <AnimatePresence>
      <div
        className="fixed inset-0 z-[200] flex items-center [align-items:safe_center] justify-center p-3 sm:p-5 bg-black/80 backdrop-blur-md overflow-y-auto"
        role="dialog"
        aria-modal="true"
      >
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 20 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 20 }}
          className="relative w-full max-w-5xl rounded-3xl bg-[#0E291E] border border-[#F5C044]/40 p-6 text-slate-100 shadow-2xl my-auto max-h-[94vh] flex flex-col font-body"
        >
          {/* Top Bar */}
          <div className="flex items-center justify-between border-b border-white/10 pb-4 mb-4 shrink-0">
            <div className="flex items-center gap-3">
              <span className="grid h-10 w-10 place-items-center rounded-2xl bg-[#F5C044] text-xl text-ink shadow-glow font-bold">
                {initialProduct ? '✏️' : '➕'}
              </span>
              <div>
                <h2 className="display text-xl font-bold text-white">
                  {initialProduct ? `Edit Food Item: ${initialProduct.name}` : 'Add Completely New Food Item'}
                </h2>
                <p className="font-body text-xs text-white/60">
                  Configure food name, pricing, fillings/varieties, custom photo upload, and dietary traits
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="grid h-9 w-9 place-items-center rounded-full bg-white/10 text-white/70 hover:bg-white/20 hover:text-white transition"
            >
              ✕
            </button>
          </div>

          {/* Modal Form & Live Preview Grid */}
          <form onSubmit={handleSubmit} className="overflow-y-auto space-y-6 pr-1">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
              
              {/* Left Column: Form Inputs */}
              <div className="md:col-span-7 space-y-4">
                
                {/* 1. Name & Category */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-[#F7CC63] mb-1">
                      Dish / Food Name *
                    </label>
                    <input
                      type="text"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="e.g. Cheesy Truffle Jacket Spud"
                      className="w-full rounded-xl border border-white/20 bg-white/10 px-3.5 py-2 font-body text-xs text-white placeholder:text-white/40 focus:border-[#F5C044] focus:outline-none"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-[11px] font-bold uppercase tracking-wider text-[#F7CC63]">
                        Menu Category *
                      </label>
                      {!isAddingCategory && (
                        <button
                          type="button"
                          onClick={() => setIsAddingCategory(true)}
                          className="text-[10px] text-emerald-400 hover:text-emerald-300 font-bold"
                        >
                          + Add New
                        </button>
                      )}
                    </div>
                    {isAddingCategory ? (
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={newCategoryName}
                          onChange={(e) => setNewCategoryName(e.target.value)}
                          placeholder="e.g. Desserts"
                          className="w-full rounded-xl border border-emerald-500/40 bg-white/10 px-3.5 py-2 font-body text-xs text-white placeholder:text-white/40 focus:border-emerald-400 focus:outline-none"
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault()
                              handleAddNewCategory()
                            }
                          }}
                        />
                        <button
                          type="button"
                          onClick={handleAddNewCategory}
                          className="rounded-xl bg-emerald-500 px-3 py-2 font-body text-xs font-black text-slate-900 hover:bg-emerald-400"
                        >
                          Save
                        </button>
                      </div>
                    ) : (
                      <select
                        value={category}
                        onChange={(e) => setCategory(e.target.value as CategoryId)}
                        className="w-full rounded-xl border border-white/20 bg-[#163829] px-3.5 py-2 font-body text-xs text-white focus:border-[#F5C044] focus:outline-none"
                      >
                        {activeCategories.map((cat) => (
                          <option key={cat.id} value={cat.id}>
                            {cat.label}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                </div>

                {/* 2. Price, Variety/Portion Size, Description */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-[#F7CC63] mb-1">
                      Website price (£) *
                    </label>
                    <div className="relative">
                      <span className="absolute left-3 top-2 font-bold text-[#F5C044] text-xs">£</span>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        required
                        value={priceGbp}
                        onChange={(e) => setPriceGbp(e.target.value)}
                        placeholder="6.45"
                        className="w-full rounded-xl border border-white/20 bg-white/10 pl-7 pr-3 py-2 font-mono text-xs text-white focus:border-[#F5C044] focus:outline-none font-bold"
                      />
                    </div>
                    {/* The till charges the website price unless the owner sets a counter price here. */}
                    {storePriceGbp === '' ? (
                      <button
                        type="button"
                        onClick={() => setStorePriceGbp(priceGbp || '0.00')}
                        className="mt-1.5 text-[11px] font-bold text-cyan-300 hover:text-cyan-200"
                      >
                        + Charge a different price at the till
                      </button>
                    ) : (
                      <div className="mt-1.5">
                        <label className="block text-[11px] font-bold uppercase tracking-wider text-cyan-300 mb-1">
                          Till price (£)
                        </label>
                        <div className="flex items-center gap-1.5">
                          <div className="relative flex-1">
                            <span className="absolute left-3 top-2 font-bold text-cyan-300 text-xs">£</span>
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              value={storePriceGbp}
                              onChange={(e) => setStorePriceGbp(e.target.value)}
                              aria-label="Till price"
                              className="w-full rounded-xl border border-cyan-400/40 bg-white/10 pl-7 pr-3 py-2 font-mono text-xs text-white focus:border-cyan-400 focus:outline-none font-bold"
                            />
                          </div>
                          <button
                            type="button"
                            onClick={() => setStorePriceGbp('')}
                            title="Charge the website price at the till too"
                            className="rounded-xl border border-white/20 px-2.5 py-2 text-[11px] font-bold text-white/60 hover:bg-white/10"
                          >
                            Same
                          </button>
                        </div>
                        <p className="mt-1 text-[10px] text-white/40">What the counter charges. The website still charges the price above.</p>
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-[#F7CC63] mb-1">
                      Variety / Portion Size
                    </label>
                    <input
                      type="text"
                      value={size}
                      onChange={(e) => setSize(e.target.value)}
                      placeholder="e.g. Jumbo Loaded, Regular, Double"
                      className="w-full rounded-xl border border-white/20 bg-white/10 px-3 py-2 font-body text-xs text-white placeholder:text-white/40 focus:border-[#F5C044] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-[#F7CC63] mb-1">
                      Menu Description
                    </label>
                    <input
                      type="text"
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      placeholder="Crispy King Edward skin, steaming fluffy..."
                      className="w-full rounded-xl border border-white/20 bg-white/10 px-3.5 py-2 font-body text-xs text-white placeholder:text-white/40 focus:border-[#F5C044] focus:outline-none"
                    />
                  </div>
                </div>

                {/* 2b. Central EPOS & Stock Control */}
                <div className="rounded-2xl bg-sky-500/10 border border-sky-500/30 p-3.5 space-y-3">
                  <div className="flex items-center justify-between">
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-sky-300">
                      📦 Central EPOS &amp; Inventory Parameters
                    </label>
                    <span className="text-[10px] text-sky-400 font-mono">Syncs Till &amp; Web</span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-white/70 mb-1">
                        Barcode / SKU
                      </label>
                      <input
                        type="text"
                        value={barcode}
                        onChange={(e) => setBarcode(e.target.value)}
                        placeholder="e.g. 50601234001"
                        className="w-full rounded-xl border border-white/20 bg-white/10 px-3 py-1.5 font-mono text-xs text-white focus:border-sky-400 focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold uppercase text-white/70 mb-1">
                        Cost Price (£)
                      </label>
                      <div className="relative">
                        <span className="absolute left-2.5 top-1.5 font-bold text-[#F5C044] text-xs">£</span>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          placeholder="not set"
                          value={costPriceGbp}
                          onChange={(e) => setCostPriceGbp(e.target.value)}
                          className="w-full rounded-xl border border-white/20 bg-white/10 pl-6 pr-2.5 py-1.5 font-mono text-xs text-white focus:border-sky-400 focus:outline-none font-bold"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold uppercase text-white/70 mb-1">
                        VAT Rate (%)
                      </label>
                      <select
                        value={vatRate}
                        onChange={(e) => setVatRate(Number(e.target.value))}
                        className="w-full rounded-xl border border-white/20 bg-[#163829] px-3 py-1.5 font-mono text-xs text-white focus:border-sky-400 focus:outline-none"
                      >
                        <option value={20}>20% (Standard Hot Food)</option>
                        <option value={0}>0% (Zero-Rated / Cold Groceries)</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-white/70 mb-1">
                        Stock Quantity (Units)
                      </label>
                      <input
                        type="number"
                        min="0"
                        value={stockQuantity}
                        onChange={(e) => {
                          setStockTouched(true)
                          setStockQuantity(Math.max(0, parseInt(e.target.value) || 0))
                        }}
                        className="w-full rounded-xl border border-white/20 bg-white/10 px-3 py-1.5 font-mono text-xs text-white focus:border-sky-400 focus:outline-none font-bold"
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold uppercase text-white/70 mb-1">
                        Low-Stock Alert Level
                      </label>
                      <input
                        type="number"
                        min="1"
                        value={lowStockThreshold}
                        onChange={(e) => setLowStockThreshold(parseInt(e.target.value) || 5)}
                        className="w-full rounded-xl border border-white/20 bg-white/10 px-3 py-1.5 font-mono text-xs text-white focus:border-sky-400 focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold uppercase text-white/70 mb-1">
                        Channel Visibility
                      </label>
                      <select
                        value={channelVisibility}
                        onChange={(e) => setChannelVisibility(e.target.value as Product['channelVisibility'] & string)}
                        className="w-full rounded-xl border border-white/20 bg-[#163829] px-2.5 py-1.5 text-xs text-white focus:border-sky-400 focus:outline-none font-medium"
                      >
                        <option value="all">🌐 Online &amp; In-Store Till</option>
                        <option value="in_store_only">🖥️ In-Store Till Only (Counter Exclusive)</option>
                        <option value="online_only">🌐 Website Delivery Only</option>
                      </select>
                    </div>
                  </div>
                </div>

                {/* 3. Included Fillings & Base Toppings (Request 1: Fillings & Variety) */}
                <div className="rounded-2xl bg-[#D9A430]/10 border border-[#D9A430]/30 p-3.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-[#F7CC63]">
                      🥔 Included Fillings &amp; Default Toppings (Comma Separated)
                    </label>
                    <span className="text-[10px] text-[#F5C044] font-mono">Drives 3D Potato Build</span>
                  </div>
                  <input
                    type="text"
                    value={baseFillingsInput}
                    onChange={(e) => setBaseFillingsInput(e.target.value)}
                    placeholder="e.g. Mature British Cheddar, Heinz Baked Beanz, Garlic Mayo, Crispy Shallots"
                    className="w-full rounded-xl border border-[#F5C044]/40 bg-black/40 px-3.5 py-2 font-body text-xs text-white placeholder:text-white/40 focus:border-[#F5C044] focus:outline-none"
                  />
                  <p className="text-[10px] text-[#EFE0B0]/70">
                    List all toppings included by default on this dish. Customers can view these fillings and add extra toppings during checkout.
                  </p>
                </div>

                {/* 4. CUSTOM PHOTO SELECTION (Request 2: Custom Photo File Upload & URL) */}
                <div className="rounded-2xl bg-white/5 border border-white/10 p-3.5 space-y-3">
                  <div className="flex items-center justify-between">
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-[#F7CC63]">
                      📸 Food Item Photo (Select Preset, Upload Custom File, or Paste URL)
                    </label>
                    {customImage && (
                      <span className="text-[10px] font-bold text-emerald-400 bg-emerald-950/60 px-2 py-0.5 rounded border border-emerald-500/40">
                        ✓ Custom Photo Selected
                      </span>
                    )}
                  </div>

                  {/* Photo File Upload Button */}
                  <div className="flex items-center gap-3">
                    <label className="cursor-pointer rounded-xl bg-[#F5C044] px-4 py-2 text-xs font-black uppercase text-ink shadow hover:bg-[#F7CC63] transition flex items-center gap-1.5 shrink-0">
                      <span>📁</span>
                      <span>Upload Custom Photo File</span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handleFileUpload}
                        className="hidden"
                      />
                    </label>
                    <span className="text-xs text-white/50">or select preset gallery below:</span>
                  </div>

                  {/* Preset Gallery Grid */}
                  <div className="grid grid-cols-5 gap-2">
                    {IMAGE_PRESETS.map((preset) => (
                      <button
                        key={preset.url}
                        type="button"
                        onClick={() => {
                          setImage(preset.url)
                          setCustomImage('')
                        }}
                        className={`h-12 rounded-xl overflow-hidden border-2 transition ${
                          image === preset.url && !customImage
                            ? 'border-[#F5C044] shadow-glow scale-105'
                            : 'border-white/10 opacity-60 hover:opacity-100'
                        }`}
                        title={preset.label}
                      >
                        <SmartImage src={preset.url} alt="" className="h-full w-full" cover />
                      </button>
                    ))}
                  </div>

                  {photoNote && (
                    <p role="status" className={`rounded-xl border px-3 py-2 text-xs font-bold ${photoNote.bad ? 'border-red-500/60 bg-red-950/50 text-red-100' : 'border-emerald-500/40 bg-emerald-950/50 text-emerald-200'}`}>
                      {photoNote.text}
                    </p>
                  )}

                  {/* Custom Photo URL Input */}
                  <input
                    type="text"
                    value={isUploadedPhoto(customImage) ? '' : customImage}
                    onChange={(e) => {
                      setCustomImage(e.target.value)
                      if (e.target.value.trim()) setImage(e.target.value.trim())
                    }}
                    placeholder={isUploadedPhoto(customImage) ? 'Using your uploaded photo. Paste a link to replace it.' : 'Or paste custom photo URL (/assets/... or https://...)'}
                    className="w-full rounded-xl border border-white/20 bg-white/10 px-3.5 py-1.5 font-body text-xs text-white placeholder:text-white/40 focus:border-[#F5C044] focus:outline-none"
                  />
                </div>

                {/* 5. Allowed Extra Toppings Selection */}
                <div className="rounded-2xl bg-white/5 border border-white/10 p-3 space-y-2">
                  <span className="block text-[10px] font-bold uppercase tracking-wider text-[#F7CC63]">
                    🧀 Available Extra Topping Customization Options
                  </span>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                    {toppings.map((extra) => (
                      <label key={extra.id} className="flex items-center gap-2 cursor-pointer text-[11px]">
                        <input
                          type="checkbox"
                          checked={selectedExtras.includes(extra.id)}
                          onChange={() => handleExtraToggle(extra.id)}
                          className="rounded accent-[#F5C044]"
                        />
                        <span className="text-white/80">{extra.label}</span>
                      </label>
                    ))}
                  </div>
                </div>

                {/* 6. Dietary Badges & Nutrition */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="rounded-2xl bg-white/5 border border-white/10 p-3 space-y-2">
                    <span className="block text-[10px] font-bold uppercase tracking-wider text-[#F5C044]">
                      Dietary &amp; Meal Deal Badges
                    </span>
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={vegetarian}
                          onChange={(e) => setVegetarian(e.target.checked)}
                          className="rounded accent-[#F5C044]"
                        />
                        <span>🌱 Vegetarian</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={glutenFree && !listsGluten(allergens)}
                          disabled={listsGluten(allergens)}
                          title={listsGluten(allergens) ? 'This item lists gluten' : undefined}
                          onChange={(e) => setGlutenFree(e.target.checked)}
                          className="rounded accent-[#F5C044]"
                        />
                        <span>🌾 Gluten-Free</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={halalFriendly}
                          onChange={(e) => setHalalFriendly(e.target.checked)}
                          className="rounded accent-[#F5C044]"
                        />
                        <span>🌙 Halal</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={mealEligible}
                          onChange={(e) => setMealEligible(e.target.checked)}
                          className="rounded accent-[#F5C044]"
                        />
                        <span>🥤 Meal Deal</span>
                      </label>
                    </div>
                  </div>

                  <div className="rounded-2xl bg-white/5 border border-white/10 p-3 space-y-2">
                    <span className="block text-[10px] font-bold uppercase tracking-wider text-white/50">
                      Nutritional Macros
                    </span>
                    <div className="grid grid-cols-4 gap-2">
                      <div>
                        <span className="text-[10px] text-white/50 block">Calories</span>
                        <input
                          type="number"
                          value={calories}
                          onChange={(e) => setCalories(e.target.value === '' ? '' : Math.max(0, parseInt(e.target.value, 10) || 0))}
                          className="w-full rounded-lg border border-white/20 bg-white/10 px-2 py-1 font-mono text-xs text-white"
                        />
                      </div>
                      <div>
                        <span className="text-[10px] text-white/50 block">Protein</span>
                        <input
                          type="text"
                          value={protein}
                          onChange={(e) => setProtein(e.target.value)}
                          className="w-full rounded-lg border border-white/20 bg-white/10 px-2 py-1 font-mono text-xs text-white"
                        />
                      </div>
                      <div>
                        <span className="text-[10px] text-white/50 block">Carbs</span>
                        <input
                          type="text"
                          value={carbs}
                          onChange={(e) => setCarbs(e.target.value)}
                          className="w-full rounded-lg border border-white/20 bg-white/10 px-2 py-1 font-mono text-xs text-white"
                        />
                      </div>
                      <div>
                        <span className="text-[10px] text-white/50 block">Fat</span>
                        <input
                          type="text"
                          value={fat}
                          onChange={(e) => setFat(e.target.value)}
                          className="w-full rounded-lg border border-white/20 bg-white/10 px-2 py-1 font-mono text-xs text-white"
                        />
                      </div>
                    </div>
                  </div>
                </div>

                {/* Allergens */}
                <div>
                  <span className="block text-[11px] font-bold uppercase tracking-wider text-white/60 mb-1.5">
                    Allergens in this item {!initialProduct && '*'}
                  </span>
                  <AllergenPicker value={allergens} onChange={setAllergens} />
                  {allergens.length === 0 && <p className="mt-1.5 text-[11px] text-[#F7CC63]">Nothing chosen yet. Customers are told to ask staff.</p>}
                </div>
              </div>

              {/* Right Column: Live Storefront Card Preview */}
              <div className="md:col-span-5 flex flex-col justify-between space-y-4">
                <div>
                  <span className="block text-[11px] font-bold uppercase tracking-wider text-[#F5C044] mb-2">
                    Customer Menu Card Live Preview
                  </span>
                  <div className="rounded-3xl border border-white/20 bg-gradient-to-b from-[#163829] to-[#0E291E] p-5 shadow-2xl space-y-3">
                    <div className="aspect-[4/3] w-full rounded-2xl overflow-hidden bg-black/30 relative">
                      <SmartImage
                        src={customImage.trim() || image}
                        alt={name || 'Product'}
                        className="h-full w-full"
                        cover
                      />
                      <span className="absolute top-2.5 right-2.5 rounded-full bg-[#F5C044] px-3 py-1 font-mono text-xs font-black text-ink shadow-md">
                        {gbp(parsePounds(priceGbp) ?? 0)}
                      </span>
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-[10px] font-bold text-[#F5C044] uppercase tracking-wider">
                          {category} &bull; {size}
                        </span>
                        <div className="flex items-center gap-1">
                          {vegetarian && <span className="text-[10px]">🌱</span>}
                          {glutenFree && !listsGluten(allergens) && <span className="text-[10px]">🌾</span>}
                          {halalFriendly && <span className="text-[10px]">🌙</span>}
                        </div>
                      </div>

                      <h4 className="display text-base text-white font-bold">{name || 'Item Name'}</h4>
                      <p className="font-body text-xs text-white/60 line-clamp-2 mt-0.5">
                        {description || 'Crisp King Edward skin roasted hot & fresh.'}
                      </p>

                      {baseFillingsInput.trim() && (
                        <div className="mt-2.5 rounded-xl bg-[#F5C044]/10 border border-[#F5C044]/30 p-2 text-[11px] text-[#F7CC63]">
                          <strong>Fillings included:</strong> {baseFillingsInput}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-between border-t border-white/10 pt-2 text-[10px] text-white/50 font-mono">
                      <span>{calories === '' ? 'No nutrition shown' : `${calories} kcal`}</span>
                      {(protein || carbs || fat) && (
                        <span>P: {protein || '-'} &bull; C: {carbs || '-'} &bull; F: {fat || '-'}</span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="space-y-3 pt-2">
                  {error && (
                    <p role="alert" className="rounded-xl border-2 border-red-500 bg-red-950/60 px-3 py-2 text-xs font-bold text-red-100">
                      {error}
                    </p>
                  )}
                  <button
                    type="submit"
                    className="w-full rounded-2xl bg-[#F5C044] py-3.5 font-body text-xs font-black uppercase tracking-wider text-ink shadow-glow hover:bg-[#F7CC63] transition"
                  >
                    {initialProduct ? '✓ Save Product Changes' : '✨ Publish New Food Item to Menu'} →
                  </button>
                  <button
                    type="button"
                    onClick={onClose}
                    className="w-full rounded-2xl border border-white/20 bg-white/5 py-2.5 font-body text-xs font-bold text-white/70 hover:bg-white/10"
                  >
                    Cancel
                  </button>
                </div>
              </div>

            </div>
          </form>
        </motion.div>
      </div>
    </AnimatePresence>
  )
}
