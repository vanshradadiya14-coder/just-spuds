import type { CSSProperties } from 'react'
import { printable, type ReceiptBlock } from '../services/receiptDoc'

/**
 * A slip drawn at the printer's printable width (66 mm by default on an 80 mm
 * roll, 46 mm on 58 mm): narrower than the paper, so nothing is lost off the
 * right edge on printers whose print head is narrower than the roll.
 *
 * Laid out like the delivery apps' slips: order type on a black bar, the order
 * number huge, item names a size up, everything else in plain, dark type.
 * Sizes are in points so the paper copy is the same size on every printer.
 */
export default function ReceiptPaper({ blocks, widthMm = 66 }: { blocks: ReceiptBlock[]; widthMm?: number }) {
  const narrow = widthMm < 56
  const sz = narrow
    ? { base: '9pt', sm: '8.5pt', lg: '10.5pt', big: '12pt', title: '13pt', banner: '13pt', number: '26pt' }
    : { base: '10.5pt', sm: '9.5pt', lg: '12.5pt', big: '14pt', title: '17pt', banner: '16pt', number: '34pt' }
  // Black areas must print even with the browser's "background graphics" off.
  const ink: CSSProperties = { WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' }
  // Options (indent 4) start exactly under the item name: the quantity column is 7 mm (6 on narrow paper).
  const qtyMm = narrow ? 6 : 7
  const indent = (n?: number) => (n ? `${(n * qtyMm) / 4}mm` : 0)

  return (
    <div
      className="receipt-paper bg-white text-black"
      style={{
        width: `${widthMm}mm`,
        boxSizing: 'border-box',
        fontFamily: 'Arial, Helvetica, sans-serif',
        fontSize: sz.base,
        lineHeight: 1.3,
        padding: '1mm 0.5mm',
        color: '#000',
        ...ink,
      }}
    >
      {blocks.map((b, i) => {
        switch (b.t) {
          case 'title':
            return (
              <p key={i} style={{ textAlign: 'center', fontWeight: 900, fontSize: sz.title, lineHeight: 1.1, margin: '0 0 1mm', letterSpacing: '0.03em' }}>
                {b.text}
              </p>
            )
          case 'banner':
            return (
              <p
                key={i}
                style={{
                  ...ink,
                  textAlign: 'center',
                  fontWeight: 900,
                  fontSize: sz.banner,
                  lineHeight: 1.15,
                  letterSpacing: '0.06em',
                  background: '#000',
                  color: '#fff',
                  padding: '1.2mm 1mm',
                  margin: '1.5mm 0 0',
                }}
              >
                {b.text}
              </p>
            )
          case 'number':
            return (
              <p key={i} style={{ textAlign: 'center', fontWeight: 900, fontSize: sz.number, lineHeight: 1.05, margin: '1.5mm 0 1.5mm', letterSpacing: '0.01em' }}>
                {b.text}
              </p>
            )
          case 'big':
            return (
              <p key={i} style={{ textAlign: 'center', fontWeight: 900, fontSize: sz.big, margin: '1mm 0' }}>
                {b.text}
              </p>
            )
          case 'center':
            return (
              <p key={i} style={{ textAlign: 'center', fontWeight: b.bold ? 700 : 400, fontSize: b.sm ? sz.sm : undefined, margin: 0, textWrap: 'balance', overflowWrap: 'anywhere' }}>
                {printable(b.text)}
              </p>
            )
          case 'text':
            return (
              <p
                key={i}
                style={{ fontWeight: b.bold || b.lg ? 700 : 400, fontSize: b.lg ? sz.lg : undefined, paddingLeft: indent(b.indent), margin: 0, overflowWrap: 'anywhere' }}
              >
                {printable(b.text)}
              </p>
            )
          case 'item':
            return (
              <div
                key={i}
                style={{
                  display: 'grid',
                  gridTemplateColumns: `${qtyMm}mm minmax(0, 1fr) auto`,
                  alignItems: 'baseline',
                  fontWeight: 700,
                  fontSize: sz.lg,
                  lineHeight: 1.2,
                  // Space between dishes, so each one reads as a block with its options.
                  marginTop: i > 0 && blocks[i - 1].t !== 'rule' ? '2mm' : 0,
                  marginBottom: '0.4mm',
                  breakInside: 'avoid',
                }}
              >
                <span>{b.qty}</span>
                <span style={{ overflowWrap: 'anywhere' }}>{printable(b.name)}</span>
                <span style={{ paddingLeft: '2mm', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{b.right}</span>
              </div>
            )
          case 'row':
            return (
              <div
                key={i}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'baseline',
                  gap: '2mm',
                  paddingLeft: indent(b.indent),
                  fontWeight: b.bold ? 700 : 400,
                  fontSize: b.big ? sz.big : b.lg ? sz.lg : undefined,
                  marginTop: b.lg ? '0.8mm' : undefined,
                }}
              >
                <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{printable(b.left)}</span>
                {b.right && <span style={{ flexShrink: 0, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{b.right}</span>}
              </div>
            )
          case 'inverse':
            return (
              <p key={i} style={{ textAlign: 'center', fontWeight: 900, border: '0.6mm solid #000', padding: '0.6mm 1mm', margin: '1mm 0', overflowWrap: 'anywhere' }}>
                {b.text}
              </p>
            )
          case 'rule':
            return <div key={i} style={{ borderTop: b.heavy ? '0.6mm solid #000' : '0.25mm solid #000', margin: b.heavy ? '1.4mm 0' : '1.8mm 0' }} />
          case 'gap':
            return <div key={i} style={{ height: '1.5mm' }} />
          default:
            return null
        }
      })}
    </div>
  )
}
