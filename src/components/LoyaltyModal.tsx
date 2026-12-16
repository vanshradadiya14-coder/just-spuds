import { useState, useEffect } from 'react'
import {
  getLoyaltyState,
  subscribeLoyalty,
  redeemReward,
  AVAILABLE_REWARDS,
  type LoyaltyState,
} from '../services/loyaltyStore'
import { useCart } from '../hooks/useCart'
import { gbp } from '../utils/format'

interface LoyaltyModalProps {
  isOpen: boolean
  onClose: () => void
}

export default function LoyaltyModal({ isOpen, onClose }: LoyaltyModalProps) {
  const [loyalty, setLoyalty] = useState<LoyaltyState>(() => getLoyaltyState())
  const [statusMsg, setStatusMsg] = useState<{ text: string; success: boolean } | null>(null)
  const { applyPromo, open: openCart } = useCart()

  useEffect(() => {
    return subscribeLoyalty(setLoyalty)
  }, [])

  useEffect(() => {
    if (isOpen) setStatusMsg(null)
  }, [isOpen])

  if (!isOpen) return null

  const vouchers = (loyalty.vouchers || []).filter((v) => !v.usedAt)

  const handleUse = (code: string) => {
    const res = applyPromo(code)
    setStatusMsg({ text: res.message, success: res.ok })
    if (res.ok) {
      setTimeout(() => {
        onClose()
        openCart()
      }, 1200)
    }
  }

  const handleClaim = (rewardId: string) => {
    const res = redeemReward(rewardId)
    if (res.ok && res.promoCode) {
      const voucher = getLoyaltyState().vouchers.find((v) => v.code === res.promoCode)
      // The points are spent either way. Only say "on your basket" when it is.
      if (applyPromo(res.promoCode).ok) {
        setStatusMsg({ text: `${voucher?.title || 'Your voucher'} is on your basket.`, success: true })
        setTimeout(() => {
          onClose()
          openCart()
        }, 1200)
      } else {
        const when = voucher?.minOrderPence ? ` Use it when your basket is ${gbp(voucher.minOrderPence)} or more.` : ''
        setStatusMsg({ text: `Saved to your vouchers.${when}`, success: true })
      }
    } else {
      setStatusMsg({ text: res.message, success: false })
      setTimeout(() => setStatusMsg(null), 3000)
    }
  }

  // Tier metadata
  const tierBadges = {
    // Tiers are recognition only — no perks are promised that the shop doesn't deliver.
    BRONZE: { label: 'Bronze Spud Member', color: 'from-[#1D5C3E] to-[#0E291E]' },
    SILVER: { label: 'Silver Potato Connoisseur', color: 'from-slate-400 to-slate-600' },
    GOLDEN_VIP: { label: 'Golden King Edward VIP 👑', color: 'from-[#F5C044] to-yellow-500 text-ink' },
  }
  const currentTier = tierBadges[loyalty.tier]

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center overflow-y-auto p-4 bg-ink/80 backdrop-blur-md animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-label="The Spud Club Rewards"
    >
      <div className="relative w-full max-w-lg overflow-hidden rounded-3xl bg-white text-ink shadow-2xl border border-[#D9A430]/30 my-auto flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#D9A430]/20 bg-gradient-to-r from-[#D9A430]/15 via-[#F5C044]/10 to-transparent px-6 py-4">
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-2xl bg-[#F5C044] text-2xl shadow-glow">
              🥔
            </span>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="display text-xl font-bold text-ink">
                  The Spud Club
                </h3>
                <span className="rounded-full bg-[#F5C044] px-2 py-0.5 font-body text-[10px] font-black uppercase text-ink">
                  VIP Rewards
                </span>
              </div>
              <p className="font-body text-xs text-slate-600">
                Collect stamps, unlock points, and feast on free potatoes
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Spud Club"
            className="grid h-10 w-10 place-items-center rounded-full text-slate-500 hover:bg-ink/5 hover:text-ink transition"
          >
            ✕
          </button>
        </div>

        {statusMsg && (
          <div
            role="status"
            className={`px-4 py-2.5 text-center font-body text-xs font-bold ${
              statusMsg.success ? 'bg-emerald-700 text-white' : 'bg-rose-700 text-white'
            }`}
          >
            {statusMsg.text}
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* Member Card */}
          <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-ink via-[#0E291E] to-[#163829] p-6 text-white shadow-xl border border-[#D9A430]/30">
            <div className="pointer-events-none absolute -right-12 -top-12 h-44 w-44 rounded-full bg-[#F5C044]/15 blur-2xl" />
            
            <div className="flex items-center justify-between">
              <div>
                <span className="font-body text-[10px] font-black uppercase tracking-[0.2em] text-[#F5C044]">
                  Digital Pass &bull; Just Spuds Aylesbury
                </span>
                <h4 className="display text-2xl font-bold text-white mt-0.5">
                  Spud Club Pass
                </h4>
              </div>
              <span className={`rounded-full px-3 py-1 font-body text-[10px] font-black uppercase tracking-wider bg-gradient-to-r ${currentTier.color}`}>
                {currentTier.label}
              </span>
            </div>

            <div className="mt-6 flex items-baseline justify-between border-t border-white/10 pt-4">
              <div>
                <p className="font-body text-[10px] uppercase tracking-wider text-white/60">Available Balance</p>
                <p className="display text-3xl font-black text-[#F7CC63] tabular-nums">
                  {loyalty.points} <span className="font-body text-sm font-normal text-white/70">Points</span>
                </p>
              </div>
              <div className="text-right">
                <p className="font-body text-[10px] uppercase tracking-wider text-white/60">Free Spud Stamps</p>
                <p className="display text-2xl font-black text-[#E2DDD2] tabular-nums">
                  {loyalty.stamps} / 6
                </p>
              </div>
            </div>

            {/* Stamp Card Grid */}
            <div className="mt-4 rounded-2xl bg-black/40 p-3.5 border border-white/10">
              <div className="flex items-center justify-between text-[11px] font-bold text-[#E2DDD2] mb-2">
                <span>Free Meal Stamp Card:</span>
                <span>{6 - loyalty.stamps} more completed order{6 - loyalty.stamps === 1 ? '' : 's'} to a free spud</span>
              </div>
              <div className="grid grid-cols-6 gap-2">
                {[0, 1, 2, 3, 4, 5].map((idx) => {
                  const isFilled = idx < loyalty.stamps
                  const isGift = idx === 5
                  return (
                    <div
                      key={idx}
                      className={`aspect-square rounded-xl flex items-center justify-center font-bold text-base transition-all ${
                        isFilled
                          ? 'bg-[#F5C044] text-ink shadow-glow scale-105'
                          : isGift
                          ? 'border-2 border-dashed border-[#F5C044]/60 bg-[#D9A430]/10 text-[#F7CC63]'
                          : 'border border-white/15 bg-white/5 text-white/30'
                      }`}
                    >
                      {isFilled ? '🥔' : isGift ? '🎁' : idx + 1}
                    </div>
                  )
                })}
              </div>
            </div>
          </div>

          {vouchers.length > 0 && (
            <div className="space-y-3">
              <h4 className="font-body text-xs font-black uppercase tracking-wider text-ink">Your vouchers</h4>
              <ul className="grid gap-3">
                {vouchers.map((v) => (
                  <li key={v.code} className="flex items-center justify-between gap-3.5 rounded-2xl border border-[#F5C044] bg-[#F5C044]/10 p-3.5">
                    <div className="min-w-0">
                      <p className="font-body text-xs font-bold text-ink">{v.title}</p>
                      <p className="font-body text-[11px] text-slate-600">
                        Code <strong className="font-mono">{v.code}</strong>
                        {v.minOrderPence ? ` · basket of ${gbp(v.minOrderPence)} or more` : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleUse(v.code)}
                      className="shrink-0 rounded-full bg-[#0E291E] px-5 py-2.5 font-body text-[11px] font-bold text-white transition hover:bg-[#163829] active:scale-95"
                    >
                      Use
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Claimable Rewards */}
          <div className="space-y-3">
            <h4 className="font-body text-xs font-black uppercase tracking-wider text-ink flex items-center gap-1.5">
              <span>🎁</span>
              <span>Redeem Rewards from Points:</span>
            </h4>

            <div className="grid gap-3">
              {AVAILABLE_REWARDS.map((rew) => {
                const canAfford = loyalty.points >= rew.pointsCost
                return (
                  <div
                    key={rew.id}
                    className="flex items-center justify-between gap-3.5 rounded-2xl border border-ink/10 bg-[#FAF8F4]/60 p-3.5 transition hover:border-[#F5C044] hover:bg-[#FAF8F4]/40"
                  >
                    <div className="flex items-center gap-3">
                      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#F5C044]/20 text-xl text-[#1D5C3E]">
                        {rew.icon}
                      </span>
                      <div>
                        <h5 className="font-body text-xs font-bold text-ink">{rew.title}</h5>
                        <p className="font-body text-[11px] text-slate-500 leading-snug">{rew.description}</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleClaim(rew.id)}
                      disabled={!canAfford}
                      className={`shrink-0 rounded-full px-4 py-2 font-body text-[11px] font-bold uppercase tracking-wider transition ${
                        canAfford
                          ? 'bg-[#F5C044] text-ink shadow-sm hover:bg-[#F7CC63] active:scale-95'
                          : 'bg-slate-200 text-slate-400 cursor-not-allowed'
                      }`}
                    >
                      {rew.pointsCost} pts
                    </button>
                  </div>
                )
              })}
            </div>
          </div>

          {/* How to earn */}
          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-xs font-body text-slate-600 space-y-1.5">
            <p className="font-bold text-ink">💡 How Spud Club Works:</p>
            <ul className="list-disc pl-4 space-y-1 text-[11px]">
              <li>Earn 10 points for every £1 you spend ordering online, added once your order is collected or delivered.</li>
              <li>Every completed online order stamps your card. 6 stamps = a free spud voucher.</li>
              <li>Claiming a reward gives you a voucher you can use once. It stays under “Your vouchers” until you use it.</li>
              <li>Points and vouchers are kept on this device and browser.</li>
            </ul>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-ink/10 bg-slate-50 px-6 py-3.5">
          <p className="font-body text-[11px] text-slate-500">
            Terms: 1 voucher applicable per checkout. Non-transferable.
          </p>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full bg-ink px-6 py-2 font-body text-xs font-bold uppercase tracking-wider text-white hover:bg-[#163829] transition"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  )
}
