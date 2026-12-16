import { useEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { reportPrintTime } from '../services/silentPrint'
import { receiptMarginMm, receiptWidthMm } from '../services/printerBridge'

/**
 * Renders a thermal slip straight under <body>, hidden on screen, so printing
 * it does not depend on the pop-up it was opened from. Content inside a fixed,
 * scrolling pop-up prints only the first page — a full end-of-day report runs
 * to a metre of paper, so it must flow from the top of the page instead.
 *
 * `widthMm` is the printable width (72 mm on an 80 mm roll, 48 mm on 58 mm);
 * it defaults to this till's printer setting.
 */
export default function PrintSlip({ id, children, widthMm, marginMm }: { id: string; children: ReactNode; widthMm?: number; marginMm?: number }) {
  const [host, setHost] = useState<HTMLElement | null>(null)

  useEffect(() => {
    const el = document.createElement('div')
    el.className = 'print-slip-root'
    el.id = `print-slip-${id}`
    document.body.appendChild(el)
    setHost(el)
    return () => {
      el.remove()
    }
  }, [id])

  useEffect(() => {
    host?.style.setProperty('--slip-w', `${widthMm ?? receiptWidthMm()}mm`)
    host?.style.setProperty('--slip-ml', `${marginMm ?? receiptMarginMm()}mm`)
  }, [host, widthMm, marginMm])

  return host ? createPortal(children, host) : null
}

let endPrevious: (() => void) | null = null

/**
 * Prints only the slip rendered by <PrintSlip id={id}>. `onDone` is called once,
 * when the browser has finished with the slip and its content may change.
 */
export function printSlip(id: string, onDone: () => void = () => {}) {
  // An earlier slip's clean-up must not take the print styles off this one.
  endPrevious?.()
  const target = document.getElementById(`print-slip-${id}`)
  if (!target) {
    onDone()
    return
  }
  document.body.classList.add('printing-slip')
  target.classList.add('print-active')
  let released = false
  const release = () => {
    if (released) return
    released = true
    onDone()
  }
  const timers: number[] = []
  const cleanup = () => {
    if (endPrevious !== cleanup) return
    endPrevious = null
    timers.forEach((t) => window.clearTimeout(t))
    document.body.classList.remove('printing-slip')
    target.classList.remove('print-active')
    window.removeEventListener('afterprint', cleanup)
    release()
  }
  endPrevious = cleanup
  window.addEventListener('afterprint', cleanup)
  try {
    const started = performance.now()
    window.print()
    reportPrintTime(performance.now() - started)
  } catch (err) {
    console.warn('Printing failed:', err)
    cleanup()
    return
  }
  // Some browsers print in the background and never say when they are done:
  // let the next slip through, and take the print styles off much later.
  if (!released) timers.push(window.setTimeout(release, 3000), window.setTimeout(cleanup, 60_000))
}
