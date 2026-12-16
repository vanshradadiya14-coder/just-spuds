import { useEffect, useMemo, useState } from 'react'
import { adjustProductStock, getCategories, getProducts, getSauces, isListedInStore, isProductSoldOut, subscribeMenu } from '../../services/menuStore'
import { getMenuStockOverrides, optionStockKey, subscribeStock, syncStockOverrideAfterCount, toggleItemStock, type StockOptionKind } from '../../services/orderStore'
import { extrasFor, FRESH_SALAD_OPTIONS, type Option, type Product } from '../../data/menu'

/**
 * EPOS "Stock": what is left of each item, and the 86 switch (sold out now).
 * The 86 switch is the same one the kitchen screen uses, so it reaches the
 * website and every till at once. Changing a count needs a manager PIN.
 * Toppings, sauces and salads have the switch but no count.
 */
export default function StockModal({
  onClose,
  actor,
  requireManagerAuth,
}: {
  onClose: () => void
  actor: string
  requireManagerAuth: (title: string, description: string, onApproved: (managerName: string) => void) => void
}) {
  const [products, setProducts] = useState<Product[]>(() => getProducts())
  const [overrides, setOverrides] = useState<Record<string, boolean>>(() => getMenuStockOverrides())
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState<{ id: string; value: string } | null>(null)
  /** Counted as in stock, but somebody had marked it sold out. */
  const [stillOff, setStillOff] = useState<Product | null>(null)

  useEffect(() => subscribeMenu(() => setProducts(getProducts())), [])
  useEffect(() => subscribeStock(setOverrides), [])

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase()
    const list = products.filter(isListedInStore).filter((p) => !q || p.name.toLowerCase().includes(q))
    return getCategories()
      .map((c) => ({ category: c, items: list.filter((p) => p.category === c.id) }))
      .filter((g) => g.items.length > 0)
  }, [products, query])

  const optionGroups = useMemo(() => {
    const q = query.trim().toLowerCase()
    // One switch per topping: the same cheese goes on spuds, wraps and paninis.
    const toppings = new Map<string, Option>()
    products.forEach((p) => extrasFor(p).forEach((o) => toppings.has(o.id) || toppings.set(o.id, o)))
    const all: { kind: StockOptionKind; label: string; options: Option[] }[] = [
      { kind: 'extra', label: 'Toppings', options: [...toppings.values()] },
      { kind: 'sauce', label: 'Sauces', options: getSauces() },
      { kind: 'salad', label: 'Salads', options: FRESH_SALAD_OPTIONS },
    ]
    return all.map((g) => ({ ...g, options: g.options.filter((o) => !q || o.label.toLowerCase().includes(q)) })).filter((g) => g.options.length > 0)
  }, [products, query])

  const saveCount = () => {
    // An empty box is not a count of zero.
    if (!editing || editing.value.trim() === '') return
    const qty = Math.max(0, Math.round(Number(editing.value)))
    const product = products.find((p) => p.id === editing.id)
    if (!product || !Number.isFinite(qty)) return
    requireManagerAuth('Stock count', `${product.name}: ${product.stockQuantity ?? 0} → ${qty}`, (mgr) => {
      adjustProductStock(product.id, qty, mgr || actor, 'Till stock count')
      setEditing(null)
      setStillOff(syncStockOverrideAfterCount(product.id, qty) === 'still_off' ? product : null)
    })
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center [align-items:safe_center] justify-center overflow-y-auto bg-black/85 p-3 backdrop-blur-md" role="dialog" aria-modal="true" aria-label="Stock">
      <div className="flex w-full max-w-2xl max-h-[calc(100dvh-1.5rem)] flex-col overflow-hidden rounded-3xl border border-white/15 bg-[#0E291E] text-white shadow-2xl font-body">
        <div className="flex shrink-0 items-center gap-2 border-b border-white/10 p-4">
          <div className="min-w-0 flex-1">
            <h3 className="text-base font-black">Stock</h3>
            <p className="text-[11px] text-white/55">“Sold out” takes an item off the till and the website straight away.</p>
          </div>
          <button type="button" onClick={onClose} className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white/10 text-white/60 hover:text-white" aria-label="Close stock">
            ✕
          </button>
        </div>
        <div className="shrink-0 px-4 pt-3">
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find an item" className="w-full rounded-xl border border-white/10 bg-black/50 px-3 py-2.5 text-sm text-white placeholder-white/30 focus:border-[#F5C044] focus:outline-none" />
        </div>
        {stillOff && (
          <div role="alert" className="mx-4 mt-3 flex shrink-0 flex-wrap items-center gap-2 rounded-xl border border-[#F5C044]/50 bg-[#163829] p-3">
            <p className="min-w-0 flex-1 text-sm font-bold">{stillOff.name} is still marked as sold out. Put it back on sale?</p>
            <button type="button" onClick={() => setStillOff(null)} className="min-h-[44px] rounded-xl border border-white/20 px-4 text-sm font-bold text-white/80 hover:bg-white/10">
              No
            </button>
            <button
              type="button"
              onClick={() => {
                toggleItemStock(stillOff.id, true)
                setStillOff(null)
              }}
              className="min-h-[44px] rounded-xl bg-[#F5C044] px-4 text-sm font-black text-ink hover:bg-[#F7CC63]"
            >
              Yes
            </button>
          </div>
        )}
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-4">
          {groups.map(({ category, items }) => (
            <div key={category.id}>
              <p className="mb-1.5 text-[11px] font-black uppercase tracking-wider text-[#F7CC63]">{category.label}</p>
              <ul className="space-y-1.5">
                {items.map((p) => {
                  const soldOut = isProductSoldOut(p, overrides)
                  const low = !soldOut && typeof p.stockQuantity === 'number' && p.stockQuantity <= (p.lowStockThreshold ?? 5)
                  const isEditing = editing?.id === p.id
                  return (
                    <li key={p.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-white/10 bg-black/30 px-3 py-2">
                      <span className="min-w-0 flex-1 truncate text-sm font-bold">{p.name}</span>
                      {isEditing ? (
                        <span className="flex items-center gap-1">
                          <input
                            type="number"
                            min={0}
                            autoFocus
                            value={editing.value}
                            onChange={(e) => setEditing({ id: p.id, value: e.target.value })}
                            onKeyDown={(e) => e.key === 'Enter' && saveCount()}
                            className="w-20 rounded-lg border border-white/15 bg-black/60 px-2 py-1.5 text-right font-mono text-sm text-white focus:border-[#F5C044] focus:outline-none"
                            aria-label={`New count for ${p.name}`}
                          />
                          <button type="button" onClick={saveCount} className="rounded-lg bg-[#F5C044] px-2.5 py-1.5 text-[11px] font-black text-ink">
                            Save
                          </button>
                          <button type="button" onClick={() => setEditing(null)} className="rounded-lg px-2 py-1.5 text-[11px] text-white/60">
                            ✕
                          </button>
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setEditing({ id: p.id, value: String(p.stockQuantity ?? 0) })}
                          className={`rounded-lg border px-2.5 py-1.5 font-mono text-xs font-bold ${low ? 'border-[#F5C044]/50 text-[#F7CC63]' : 'border-white/15 text-white/70'} hover:bg-white/10`}
                          title="Change the count (manager PIN)"
                        >
                          {p.stockQuantity ?? 0} left
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => toggleItemStock(p.id, soldOut)}
                        className={`w-28 rounded-lg py-1.5 text-[11px] font-black uppercase transition ${soldOut ? 'bg-rose-500 text-white' : 'bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30'}`}
                        aria-pressed={soldOut}
                      >
                        {soldOut ? 'Sold out' : 'On sale'}
                      </button>
                    </li>
                  )
                })}
              </ul>
            </div>
          ))}
          {optionGroups.map((g) => (
            <div key={g.kind}>
              <p className="mb-1.5 text-[11px] font-black uppercase tracking-wider text-[#F7CC63]">{g.label}</p>
              <ul className="grid gap-1.5 sm:grid-cols-2">
                {g.options.map((o) => {
                  const key = optionStockKey(g.kind, o.id)
                  const soldOut = overrides[key] === false
                  return (
                    <li key={key} className="flex items-center gap-2 rounded-xl border border-white/10 bg-black/30 px-3 py-2">
                      <span className="min-w-0 flex-1 truncate text-sm font-bold">{o.label}</span>
                      <button
                        type="button"
                        onClick={() => toggleItemStock(key, soldOut)}
                        className={`min-h-[40px] w-24 shrink-0 rounded-lg text-[11px] font-black uppercase transition ${soldOut ? 'bg-rose-500 text-white' : 'bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30'}`}
                        aria-pressed={soldOut}
                        aria-label={`${o.label}: ${soldOut ? 'sold out' : 'on sale'}`}
                      >
                        {soldOut ? 'Sold out' : 'On sale'}
                      </button>
                    </li>
                  )
                })}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
