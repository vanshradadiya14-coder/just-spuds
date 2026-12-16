import { useEffect, useState } from 'react'
import { getSyncStatus, isOrderUploadPending, subscribeSyncStatus } from '../services/cloudSync'
import { subscribeOrders } from '../services/orderStore'

const check = (orderId?: string) => Boolean(orderId) && getSyncStatus().state !== 'off' && isOrderUploadPending(orderId as string)

/** True while this order is only on this phone and the shop has not received it. */
export function useUploadPending(orderId?: string): boolean {
  const [pending, setPending] = useState(() => check(orderId))
  useEffect(() => {
    const update = () => setPending(check(orderId))
    const stopSync = subscribeSyncStatus(update)
    const stopOrders = subscribeOrders(update)
    update()
    return () => {
      stopSync()
      stopOrders()
    }
  }, [orderId])
  return pending
}
