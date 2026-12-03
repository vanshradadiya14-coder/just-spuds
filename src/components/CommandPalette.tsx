import { useState, useEffect, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { motion, AnimatePresence } from 'framer-motion'
import { getOnlineProducts } from '../services/menuStore'
import { getOpeningHours } from '../hooks/useOpeningHours'
import { type Product } from '../data/menu'
import { gbp } from '../utils/format'
import SmartImage from './SmartImage'

interface CommandPaletteProps {
  isOpen: boolean
  onClose: () => void
  onOpen: () => void
}

export default function CommandPalette({ isOpen, onClose, onOpen }: CommandPaletteProps) {
  const [query, setQuery] = useState('')
  const [products, setProducts] = useState<Product[]>(() => getOnlineProducts())
  const navigate = useNavigate()

  useEffect(() => {
    if (isOpen) {
      setProducts(getOnlineProducts())
      setQuery('')
    }
  }, [isOpen])

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        if (isOpen) {
          onClose()
        } else {
          setProducts(getOnlineProducts())
          onOpen()
        }
      }
      if (e.key === 'Escape' && isOpen) {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, onClose, onOpen])

  const filteredProducts = useMemo(() => {
    if (!query.trim()) return products.slice(0, 6)
    const q = query.toLowerCase()
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q),
    )
  }, [products, query])

  const quickLinks = [
    { label: 'Craft Your Own Spud', path: '/build', desc: 'Build your meal from scratch with custom toppings' },
    { label: 'Visit Market Square', path: '/find-us', desc: `Aylesbury HP20 1SN · ${getOpeningHours().week}` },
    { label: 'Track Live Order', path: '/track', desc: 'Check live oven and delivery progress' },
    { label: 'Our Heritage Story', path: '/story', desc: 'British baked potato tradition since 1851' },
  ]

  const filteredQuickLinks = useMemo(() => {
    if (!query.trim()) return quickLinks
    const q = query.toLowerCase()
    return quickLinks.filter((l) => l.label.toLowerCase().includes(q) || l.desc.toLowerCase().includes(q))
  }, [query])

  if (!isOpen) return null

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-[200] flex items-start justify-center p-4 sm:p-6 md:p-20 overflow-y-auto" role="dialog" aria-modal="true" aria-label="Search menu">
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="fixed inset-0 bg-[#1E1E1C]/75 backdrop-blur-sm"
        />

        <motion.div
          initial={{ scale: 0.96, opacity: 0, y: -12 }}
          animate={{ scale: 1, opacity: 1, y: 0 }}
          exit={{ scale: 0.96, opacity: 0, y: -12 }}
          transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
          className="relative z-10 w-full max-w-2xl overflow-hidden rounded-[26px] border border-white/15 bg-[#1E1E1C] shadow-2xl text-white"
        >
          <div className="flex items-center gap-3 border-b border-white/10 px-5 py-4">
            <svg className="h-4 w-4 text-[#E3B25A] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="11" cy="11" r="7.5" />
              <path d="m20 20-3.8-3.8" />
            </svg>
            <input
              type="text"
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search spuds, paninis, salads, order tracker..."
              className="flex-1 bg-transparent font-body text-[15px] text-white placeholder:text-white/60 focus:outline-none"
            />
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-white/15 bg-white/[0.05] px-2.5 py-1 font-mono text-[10px] text-white/60 hover:text-white"
            >
              ESC
            </button>
          </div>

          <div className="max-h-[60vh] overflow-y-auto p-4 sm:p-5 space-y-5">
            {filteredProducts.length > 0 && (
              <div>
                <span className="px-1 font-body text-[10px] font-semibold uppercase tracking-[0.2em] text-[#E3B25A]/85">
                  Menu ({filteredProducts.length})
                </span>
                <div className="mt-2.5 grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {filteredProducts.map((product) => (
                    <button
                      key={product.id}
                      type="button"
                      onClick={() => {
                        onClose()
                        navigate(`/menu/${product.id}`)
                      }}
                      className="group flex items-center gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-2.5 text-left hover:border-[#E3B25A]/40 hover:bg-white/[0.07] transition"
                    >
                      <div className="h-12 w-12 rounded-xl overflow-hidden bg-black/40 shrink-0">
                        <SmartImage src={product.image} alt={product.name} className="h-full w-full" cover />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="font-display text-[15px] text-white truncate group-hover:text-[#E3B25A]">
                          {product.name}
                        </p>
                        <div className="flex items-center justify-between mt-0.5">
                          <span className="font-body text-[10px] uppercase tracking-wider text-white/60">
                            {product.category.replace('_', ' ')}
                          </span>
                          <span className="font-display text-sm text-[#E3B25A] tabular-nums">
                            {gbp(product.price)}
                          </span>
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {filteredQuickLinks.length > 0 && (
              <div>
                <span className="px-1 font-body text-[10px] font-semibold uppercase tracking-[0.2em] text-white/60">
                  Pages
                </span>
                <div className="mt-2.5 grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {filteredQuickLinks.map((link) => (
                    <button
                      key={link.path}
                      type="button"
                      onClick={() => {
                        onClose()
                        navigate(link.path)
                      }}
                      className="flex flex-col rounded-2xl border border-white/[0.08] bg-white/[0.03] p-3 text-left hover:border-[#E3B25A]/40 hover:bg-white/[0.07] transition"
                    >
                      <span className="font-body text-xs font-semibold text-white">{link.label}</span>
                      <span className="mt-0.5 font-body text-[11px] text-white/60">{link.desc}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {filteredProducts.length === 0 && filteredQuickLinks.length === 0 && (
              <div className="py-10 text-center">
                <p className="font-display text-lg text-white/80">No results for &ldquo;{query}&rdquo;</p>
                <p className="mt-1 font-body text-xs text-white/60">Try searching for cheddar, chilli, panini, or salad.</p>
              </div>
            )}
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  )
}
