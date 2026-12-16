import { useEffect, useState } from 'react'
import { getLoyaltyState, subscribeLoyalty, type RewardVoucher } from '../services/loyaltyStore'

/** Spud Club vouchers on this device that have not been used yet. */
export function useUnusedVouchers(): RewardVoucher[] {
  const [vouchers, setVouchers] = useState<RewardVoucher[]>(() => getLoyaltyState().vouchers || [])
  useEffect(() => subscribeLoyalty((s) => setVouchers(s.vouchers || [])), [])
  return vouchers.filter((v) => !v.usedAt)
}
