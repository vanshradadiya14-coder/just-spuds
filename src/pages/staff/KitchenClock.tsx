import { useEffect, useState } from 'react'

/** Its own component, so the second hand does not redraw every ticket on the board. */
export default function KitchenClock() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(t)
  }, [])
  return <>{now.toLocaleTimeString()}</>
}
