/**
 * Is another pop-up open besides this one? Several till screens listen for
 * Enter on the whole window; only the one in front may act on it. Use it in a
 * capture-phase listener: by the bubble phase the other pop-up may have closed.
 */
export function otherDialogOpen(self: HTMLElement | null): boolean {
  return [...document.querySelectorAll('[role="dialog"], [role="alertdialog"]')].some((d) => !self?.contains(d))
}
