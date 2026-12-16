/** Milliseconds of an ISO time (the server's '+00:00' with microseconds, or our 'Z'); 0 when missing or unreadable. */
export function isoMs(iso: string | null | undefined): number {
  return (iso && Date.parse(iso)) || 0
}

/**
 * A "last changed" time for an edit: now, but always later than the copies it
 * replaces. A tablet whose clock is slow would otherwise date its edit before
 * the copy it just changed, and every other device would throw the edit away.
 */
export function stampAfter(...previous: (string | null | undefined)[]): string {
  return new Date(Math.max(Date.now(), ...previous.map((p) => isoMs(p) + 1))).toISOString()
}
