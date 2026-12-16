/**
 * STAFF TIME CLOCK
 * ----------------
 * Clock in / break / clock out from the till, the way Square Shifts and the
 * Toast timeclock work: a PIN punches you in without opening the register.
 * Timecards are kept in localStorage and mirrored across tabs.
 */
import { logAuditEvent } from './auditStore'
import { markRecordChanged, registerEpochHandler, registerRecords, registerUnpairedHandler } from './cloudSync'
import { isoMs, stampAfter } from './sync/stamp'
import { setItemMakingRoom } from './sync/storageSpace'
import type { AuthUser } from './authStore'

export interface TimeclockBreak {
  start: string
  end?: string
}

export interface TimeclockEntry {
  id: string
  staffId: string
  staffName: string
  role: AuthUser['role']
  clockIn: string
  clockOut?: string
  breaks: TimeclockBreak[]
  /** Last change — punches can come from the till and the admin console. */
  updatedAt?: string
}

const STORAGE_KEY = 'just_spuds_timeclock_v1'
const CHANNEL = 'just_spuds_timeclock_bus'

let entries: TimeclockEntry[] = []
const listeners = new Set<(entries: TimeclockEntry[]) => void>()

let channel: BroadcastChannel | null = null
if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
  channel = new BroadcastChannel(CHANNEL)
  channel.onmessage = () => {
    load()
    notify()
  }
}

function load() {
  if (typeof window === 'undefined') return
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    entries = raw ? JSON.parse(raw) : []
  } catch {
    entries = []
  }
}

function persist(changedId?: string) {
  if (typeof window === 'undefined') return
  if (changedId) {
    entries = entries.map((e) => (e.id === changedId ? { ...e, updatedAt: stampAfter(e.updatedAt) } : e))
    markRecordChanged('timeclock', changedId)
  }
  if (setItemMakingRoom(STORAGE_KEY, JSON.stringify(entries.slice(0, 2000)))) channel?.postMessage({ type: 'TIMECLOCK_UPDATED' })
  notify()
}

function notify() {
  const snapshot = entries.map((e) => ({ ...e, breaks: [...e.breaks] }))
  listeners.forEach((l) => l(snapshot))
}

load()

export function subscribeTimeclock(listener: (entries: TimeclockEntry[]) => void): () => void {
  listeners.add(listener)
  listener(entries.map((e) => ({ ...e, breaks: [...e.breaks] })))
  return () => listeners.delete(listener)
}

export function getTimeclockEntries(): TimeclockEntry[] {
  return entries.map((e) => ({ ...e, breaks: [...e.breaks] }))
}

/** Where a person's newest open entry is. An older one can exist: a clock-out they forgot. */
function openIndex(staffId: string): number {
  let found = -1
  entries.forEach((e, i) => {
    if (e.staffId === staffId && !e.clockOut && (found < 0 || isoMs(e.clockIn) > isoMs(entries[found].clockIn))) found = i
  })
  return found
}

/** The newest open (not clocked out) entry for a member of staff, if any. */
export function getActiveTimeclockEntry(staffId: string): TimeclockEntry | undefined {
  const e = entries[openIndex(staffId)]
  return e ? { ...e, breaks: [...e.breaks] } : undefined
}

/** Nobody works this long: an entry still open after it is a forgotten clock-out. */
export const FORGOTTEN_CLOCK_OUT_MS = 14 * 60 * 60 * 1000

/** The person forgot to clock out: a manager has to enter the real finish time. Leave it out of hours totals. */
export function needsFinishTime(entry: Pick<TimeclockEntry, 'clockIn' | 'clockOut'>, now = Date.now()): boolean {
  return !entry.clockOut && now - isoMs(entry.clockIn) > FORGOTTEN_CLOCK_OUT_MS
}

export function isOnBreak(entry: TimeclockEntry | undefined): boolean {
  return !!entry && entry.breaks.some((b) => !b.end)
}

export function clockIn(user: AuthUser): TimeclockEntry {
  const existing = entries[openIndex(user.id)]
  if (existing && !needsFinishTime(existing)) return { ...existing }
  const entry: TimeclockEntry = {
    id: `tc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    staffId: user.id,
    staffName: user.name,
    role: user.role,
    clockIn: new Date().toISOString(),
    breaks: [],
  }
  entries = [entry, ...entries]
  persist(entry.id)
  logAuditEvent(user.name, 'timeclock.clock_in', user.name, new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))
  return { ...entry }
}

export function clockOut(staffId: string, actor?: string): TimeclockEntry | undefined {
  const idx = openIndex(staffId)
  if (idx < 0) return undefined
  const now = new Date().toISOString()
  const entry = entries[idx]
  const breaks = entry.breaks.map((b) => (b.end ? b : { ...b, end: now }))
  const updated = { ...entry, clockOut: now, breaks }
  entries = entries.map((e, i) => (i === idx ? updated : e))
  persist(updated.id)
  logAuditEvent(actor || entry.staffName, 'timeclock.clock_out', entry.staffName, `${formatDuration(workedMs(updated))} worked`)
  return { ...updated }
}

/**
 * A manager enters or corrects when someone finished. By entry, not by person:
 * somebody who forgot to clock out may already be clocked in again.
 */
export function closeTimecard(entryId: string, atIso: string, actor: string): { ok: boolean; entry?: TimeclockEntry; message: string } {
  const entry = entries.find((e) => e.id === entryId)
  if (!entry) return { ok: false, message: 'This timecard is no longer there.' }
  const at = isoMs(atIso)
  if (!at) return { ok: false, message: 'Enter the date and time they finished.' }
  const started = isoMs(entry.clockIn)
  if (at <= started) return { ok: false, message: 'The finish time must be after they clocked in.' }
  if (at > Date.now()) return { ok: false, message: 'The finish time cannot be in the future.' }
  if (entries.some((e) => e.staffId === entry.staffId && e.id !== entry.id && isoMs(e.clockIn) > started && isoMs(e.clockIn) < at)) {
    return { ok: false, message: `${entry.staffName} clocked in again before that time.` }
  }
  const finish = new Date(at).toISOString()
  const updated: TimeclockEntry = {
    ...entry,
    clockOut: finish,
    // A break cannot run past the end of the shift.
    breaks: entry.breaks.filter((b) => isoMs(b.start) < at).map((b) => (b.end && isoMs(b.end) <= at ? b : { ...b, end: finish })),
  }
  entries = entries.map((e) => (e.id === entry.id ? updated : e))
  persist(entry.id)
  const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
  logAuditEvent(
    actor,
    'timeclock.corrected',
    entry.staffName,
    `Finish time ${entry.clockOut ? `changed from ${when(entry.clockOut)} to` : 'set to'} ${when(finish)}. ${formatDuration(workedMs(updated))} worked`,
  )
  return { ok: true, entry: { ...updated }, message: `Saved: ${entry.staffName} finished ${when(finish)}.` }
}

export function startBreak(staffId: string): TimeclockEntry | undefined {
  const idx = openIndex(staffId)
  if (idx < 0 || entries[idx].breaks.some((b) => !b.end)) return undefined
  const updated = { ...entries[idx], breaks: [...entries[idx].breaks, { start: new Date().toISOString() }] }
  entries = entries.map((e, i) => (i === idx ? updated : e))
  persist(updated.id)
  logAuditEvent(updated.staffName, 'timeclock.break_start', updated.staffName)
  return { ...updated }
}

export function endBreak(staffId: string): TimeclockEntry | undefined {
  const idx = openIndex(staffId)
  if (idx < 0) return undefined
  const now = new Date().toISOString()
  const updated = { ...entries[idx], breaks: entries[idx].breaks.map((b) => (b.end ? b : { ...b, end: now })) }
  entries = entries.map((e, i) => (i === idx ? updated : e))
  persist(updated.id)
  logAuditEvent(updated.staffName, 'timeclock.break_end', updated.staffName)
  return { ...updated }
}

/** Milliseconds on the clock, excluding breaks. Open entries count up to now. */
export function workedMs(entry: TimeclockEntry, now = Date.now()): number {
  const end = entry.clockOut ? new Date(entry.clockOut).getTime() : now
  const gross = Math.max(0, end - new Date(entry.clockIn).getTime())
  const breakMs = entry.breaks.reduce((sum, b) => {
    const bEnd = b.end ? new Date(b.end).getTime() : now
    return sum + Math.max(0, bEnd - new Date(b.start).getTime())
  }, 0)
  return Math.max(0, gross - breakMs)
}

export function formatDuration(ms: number): string {
  const mins = Math.round(ms / 60000)
  const h = Math.floor(mins / 60)
  const m = mins % 60
  return h > 0 ? `${h}h ${m.toString().padStart(2, '0')}m` : `${m}m`
}

/** Entries that started on or after `since`, newest first. */
export function getTimecardsSince(since: Date): TimeclockEntry[] {
  const t = since.getTime()
  return getTimeclockEntries().filter((e) => new Date(e.clockIn).getTime() >= t)
}

/** Entries that started from `from` up to (not including) `to`, e.g. last week or last month. Newest first. */
export function getTimecardsBetween(from: Date, to: Date): TimeclockEntry[] {
  return getTimecardsSince(from).filter((e) => isoMs(e.clockIn) < to.getTime())
}

if (typeof window !== 'undefined') {
  registerRecords({
    collection: 'timeclock',
    limit: 400,
    get: (id) => entries.find((e) => e.id === id),
    apply: (items) => {
      const byId = new Map(entries.map((e) => [e.id, e]))
      let changed = false
      ;(items as TimeclockEntry[]).forEach((e) => {
        if (!e || !e.id) return
        const prev = byId.get(e.id)
        if (!prev || isoMs(e.updatedAt) > isoMs(prev.updatedAt)) {
          byId.set(e.id, e)
          changed = true
        }
      })
      if (!changed) return
      entries = [...byId.values()].sort((a, b) => b.clockIn.localeCompare(a.clockIn))
      if (setItemMakingRoom(STORAGE_KEY, JSON.stringify(entries.slice(0, 2000)))) channel?.postMessage({ type: 'TIMECLOCK_UPDATED' })
      notify()
    },
  })
  registerEpochHandler((at) => {
    entries = entries.filter((e) => e.clockIn >= at)
    localStorage.setItem(STORAGE_KEY, JSON.stringify(entries))
    notify()
  })
  registerUnpairedHandler(() => {
    entries = []
    localStorage.removeItem(STORAGE_KEY)
    notify()
  })
}
