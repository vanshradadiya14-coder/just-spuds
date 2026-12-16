/**
 * The till stamps bookkeeping into an order's kitchen notes
 * ("[POS TILL #01] TAKEAWAY • OPEN CHECK • Cashier: Chloe • Buzzer #4").
 * The kitchen only needs the real instruction in the allergen box; the rest
 * belongs in small chips. Buzzer / table chips stay prominent — the pass needs them.
 */
export interface ParsedKitchenNotes {
  /** Buzzer / table — shown loud. */
  callouts: string[]
  /** Order type, cashier, till id — shown quiet. */
  meta: string[]
  /** Free-text instruction from the customer or cashier. */
  note: string
}

// Only the exact stamps the till writes count as bookkeeping, and only when they
// are the whole segment: "Phone me when ready, nut allergy" is a customer talking.
const TILL_PREFIX = /^(CASHIER|TILL|DISCOUNT|SPLIT TENDER):/i
const META_PATTERN = /^((TILL|PHONE|STAFF|WEBSITE|COUNTER)( ORDER)?|TAKEAWAY|EAT[ _]?IN|OPEN CHECK|POS TILL #?\s*\d+|SPLIT TENDER|EVEN SPLIT( BILL \d+-WAY)?)$/i
const CALLOUT_PATTERN = /^[^\p{L}\p{N}#]*(BUZZER|TABLE|TBL)\s*(#\s*.{1,20}|\d{1,3}[a-z]?)$/iu
/** Never hidden in a chip, however the rest of the segment reads ("Table #4 nut allergy"). */
const ALLERGY_PATTERN = /allerg|intoleran|coeliac|celiac|anaphyl|peanut|gluten|\bnuts?\b|\bdairy\b/i

export function parseKitchenNotes(raw?: string | null): ParsedKitchenNotes {
  if (!raw || !raw.trim()) return { callouts: [], meta: [], note: '' }
  const callouts: string[] = []
  const meta: string[] = []
  const note: string[] = []

  const classify = (segment: string) => {
    const s = segment.trim()
    if (!s) return
    if (TILL_PREFIX.test(s)) meta.push(s)
    else if (ALLERGY_PATTERN.test(s)) note.push(s)
    else if (CALLOUT_PATTERN.test(s)) callouts.push(s.replace(/^[\p{Emoji}\s]+/u, '').trim())
    else if (META_PATTERN.test(s)) meta.push(s)
    else note.push(s)
  }

  // Bracketed tags first, then the bullet-separated remainder.
  const rest = raw.replace(/\[([^\]]*)\]/g, (_m, inner: string) => {
    classify(inner)
    return ' • '
  })
  rest.split('•').forEach(classify)

  // "[TILL]" duplicates the source badge every card already shows.
  const quietMeta = meta.filter((m) => !/^(TILL|PHONE|STAFF|WEBSITE|COUNTER)( ORDER)?$/i.test(m.trim()))
  return { callouts: [...new Set(callouts)], meta: [...new Set(quietMeta)], note: note.join(' • ') }
}
