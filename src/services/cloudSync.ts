/**
 * CROSS-DEVICE SYNC ENGINE
 * ------------------------
 * The shop runs on several devices at once — customer phones, the counter
 * till, the kitchen display, the driver app, the owner's laptop. Every store
 * in this app is local-first (instant, works offline); this module keeps them
 * in step through Supabase.
 *
 *  - Documents   whole JSON blobs, last write wins: the menu, prices, sold-out
 *                flags, store hours, the online-ordering switch, kitchen pause,
 *                promo codes, drivers, the staff roster.
 *  - Stock       one count per product, changed by deltas so two tills selling
 *                the same item at once both count.
 *  - Records     append/update streams: till shifts (Z-reports), timecards,
 *                the audit log.
 *  - Orders      pushed through an outbox that survives reloads and retries
 *                until the network is back, so a sale is never lost.
 *
 * Who writes what: customer devices only push their own orders and the stock
 * those orders use; everything else is published by staff devices (a device
 * where a staff PIN has been used). Customer devices never download other
 * people's orders.
 *
 * "Start trading fresh" publishes a new epoch: every device drops the orders,
 * shifts, timecards and audit entries from before it, so pre-launch test data
 * disappears everywhere without deleting anything server-side.
 */
import type { Order } from './orderStore'
import type { KvRow, RemoteBackend, RpcResult, StockRow } from './sync/backend'
import { isSupabaseConfigured } from './supabaseConfig'
import {
  clearDevicePairing,
  getDeviceToken,
  getOrderToken,
  isOrdersServer,
  isServerAuth,
  getServerAuthMode,
  setOrderToken,
  setOrdersServer,
  setServerAuthMode,
  subscribeServerAuth,
} from './serverAuthState'
import { orderToRow, rowToOrder } from './supabaseOrderSync'
import { mergeOrderEdits } from './sync/mergeOrders'
import { isoMs, stampAfter } from './sync/stamp'
import { setItemMakingRoom } from './sync/storageSpace'

const STORE_ID: string = (import.meta as { env?: Record<string, string> }).env?.VITE_STORE_ID || 'just_spuds'
export const DOC_PREFIX = `${STORE_ID}::doc::`
export const PRIVATE_DOC_PREFIX = `${STORE_ID}::priv::`
export const RECORD_PREFIX = `${STORE_ID}::rec::`
const EPOCH_DOC = 'system.epoch'

const META_KEY = 'just_spuds_sync_meta_v1'
const STAFF_DEVICE_KEY = 'just_spuds_staff_device_v1'
const DEVICE_ID_KEY = 'just_spuds_device_id_v1'
const EPOCH_KEY = 'just_spuds_sync_epoch_v1'
const ORDER_OUTBOX_KEY = 'just_spuds_order_outbox_v1'
/** The server's copy each queued edit started from, so it can be merged with changes made elsewhere meanwhile. */
const ORDER_BASE_KEY = 'just_spuds_order_base_v1'
const STOCK_OUTBOX_KEY = 'just_spuds_stock_outbox_v1'
const RECORD_OUTBOX_KEY = 'just_spuds_record_outbox_v1'

const STAFF_FULL_ORDER_WINDOW_MS = 45 * 24 * 60 * 60 * 1000
const STAFF_POLL_ORDER_WINDOW_MS = 12 * 60 * 60 * 1000
const POLL_MS = 20_000
/** Orders per request when uploading: a till that was offline for a day must not have to send it all in one go. */
const ORDER_BATCH = 100
/** Shared documents are compared with the server's again before an upload if the last look is older than this. */
const DOCS_FRESH_MS = 60_000

// ---------------------------------------------------------------------------
// Small storage helpers
// ---------------------------------------------------------------------------

const hasStorage = () => typeof localStorage !== 'undefined'

function readJSON<T>(key: string, fallback: T): T {
  if (!hasStorage()) return fallback
  try {
    const raw = localStorage.getItem(key)
    return raw == null ? fallback : (JSON.parse(raw) as T)
  } catch {
    return fallback
  }
}

/** False = it could not be stored, even after old history was cleared out. */
function writeJSON(key: string, value: unknown): boolean {
  if (!hasStorage()) return true
  return setItemMakingRoom(key, JSON.stringify(value))
}

let lastStamp = 0
/** Strictly increasing ISO timestamps from this device, so two edits in the same millisecond still order. */
function stamp(): string {
  lastStamp = Math.max(Date.now(), lastStamp + 1)
  return new Date(lastStamp).toISOString()
}

export function getDeviceId(): string {
  let id = hasStorage() ? localStorage.getItem(DEVICE_ID_KEY) : null
  if (!id) {
    id = `dev-${Math.random().toString(36).slice(2, 10)}`
    if (hasStorage()) localStorage.setItem(DEVICE_ID_KEY, id)
  }
  return id
}

// ---------------------------------------------------------------------------
// Who is this device?
// ---------------------------------------------------------------------------

type AccessProbe = () => { staff: boolean; management: boolean }
let accessProbe: AccessProbe = () => ({ staff: false, management: false })

/** authStore tells us who is signed in (kept as a callback to avoid an import cycle). */
export function setAccessProbe(probe: AccessProbe) {
  accessProbe = probe
}

/** A device where any staff PIN has been used. It stays a staff device after the PIN screen locks. */
export function isStaffDevice(): boolean {
  if (accessProbe().staff) return true
  return hasStorage() && localStorage.getItem(STAFF_DEVICE_KEY) === '1'
}

export function markStaffDevice() {
  if (!hasStorage()) return
  const was = localStorage.getItem(STAFF_DEVICE_KEY) === '1'
  localStorage.setItem(STAFF_DEVICE_KEY, '1')
  if (!was && started) {
    // Became a staff device: pull the shop-wide data and widen the order feed.
    resubscribe()
    void syncNow({ fullOrders: true })
  }
}

const canPublish = () => isStaffDevice()
/** Only a signed-in manager may create a shop-wide document that does not exist yet. */
const canSeed = () => accessProbe().management

// ---------------------------------------------------------------------------
// Status for the UI
// ---------------------------------------------------------------------------

export interface SyncStatus {
  /** 'off' = no backend configured (local only). */
  state: 'off' | 'connecting' | 'synced' | 'offline'
  lastSyncAt?: string
  pending: number
  lastError?: string
  staffDevice: boolean
  /** A shop device that lost its pairing: nothing uploads until a manager pairs it again. */
  unpaired: boolean
}

let status: SyncStatus = { state: 'off', pending: 0, staffDevice: false, unpaired: false }
const statusListeners = new Set<(s: SyncStatus) => void>()

function countPending(): number {
  const meta = readJSON<Record<string, DocMeta>>(META_KEY, {})
  const dirtyDocs = Object.values(meta).filter((m) => m.dirty).length
  return (
    dirtyDocs +
    readJSON<string[]>(ORDER_OUTBOX_KEY, []).length +
    readJSON<StockOp[]>(STOCK_OUTBOX_KEY, []).length +
    readJSON<string[]>(RECORD_OUTBOX_KEY, []).length
  )
}

/** The server only takes writes from paired devices, and this shop device is not (or no longer) one. */
const isUnpairedStaffDevice = () => (isServerAuth() || isOrdersServer()) && !getDeviceToken() && isStaffDevice()

const offlineStatus = (): Partial<SyncStatus> => ({
  state: 'offline',
  lastError: isUnpairedStaffDevice()
    ? 'This device is not paired — changes are saved here and will upload once a manager pairs it.'
    : 'Could not reach the server — changes are saved on this device and will upload automatically.',
})

function setStatus(patch: Partial<SyncStatus>) {
  status = { ...status, ...patch, pending: countPending(), staffDevice: isStaffDevice(), unpaired: isUnpairedStaffDevice() }
  const snap = { ...status }
  statusListeners.forEach((l) => l(snap))
}

export function getSyncStatus(): SyncStatus {
  return { ...status, pending: countPending(), staffDevice: isStaffDevice(), unpaired: isUnpairedStaffDevice() }
}

export function subscribeSyncStatus(fn: (s: SyncStatus) => void): () => void {
  statusListeners.add(fn)
  fn(getSyncStatus())
  return () => statusListeners.delete(fn)
}

// ---------------------------------------------------------------------------
// Documents
// ---------------------------------------------------------------------------

export interface DocSpec {
  name: string
  storageKey: string
  /**
   * Staff-only documents (blocked numbers, driver details) — customer devices never fetch them.
   * A function when it depends on the database: with the old sign-in, drivers sign in on
   * phones that are no shop device yet, so their list has to stay where those can read it.
   */
  private?: boolean | (() => boolean)
  /** Strip device-local parts before publishing (e.g. stock counts, which sync separately). */
  toRemote?: (local: unknown) => unknown
  /** Merge the published copy into this device's copy. */
  fromRemote?: (remote: unknown, local: unknown) => unknown
  /** Tell the owning store its data changed underneath it. */
  notify: () => void
}

interface DocMeta {
  dirty?: boolean
  localAt?: string
  remoteAt?: string
}

interface DocEnvelope {
  data: unknown
  at: string
  by?: string
}

const docs = new Map<string, DocSpec>()

export function registerDoc(spec: DocSpec) {
  docs.set(spec.name, spec)
}

const isPrivate = (spec: DocSpec) => (typeof spec.private === 'function' ? spec.private() : Boolean(spec.private))
const docKey = (spec: DocSpec) => `${isPrivate(spec) ? PRIVATE_DOC_PREFIX : DOC_PREFIX}${spec.name}`

const ROSTER_DOC = 'staff.roster'
/** Customers' browsers have no use for these, and no business holding them. */
const STAFF_LISTS = [ROSTER_DOC, 'drivers']
const isCustomerOfServerShop = () => isServerAuth() && !isStaffDevice()

// -- The menu is one document, but two people rarely edit the same dish. What
// the server last had is remembered field by field, so an edit made while this
// device was offline can be put onto a newer menu instead of replacing it.

const MENU_DOC = 'menu.products'
const MENU_SEEN_KEY = 'just_spuds_menu_seen_v1'
type MenuItem = { id: string } & Record<string, unknown>
type MenuSeen = Record<string, Record<string, string>>

/** Short fingerprint of a value (a product photo can be a very long string). */
function fingerprint(value: unknown): string {
  const text = JSON.stringify(value) ?? ''
  let h = 5381
  for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0
  return `${h.toString(36)}.${text.length.toString(36)}`
}

const menuItems = (data: unknown) => (Array.isArray(data) ? (data as MenuItem[]).filter((p) => p && typeof p.id === 'string') : [])

function rememberMenu(data: unknown) {
  if (!canPublish()) return
  const seen: MenuSeen = {}
  menuItems(data).forEach((p) => {
    seen[p.id] = Object.fromEntries(Object.entries(p).map(([k, v]) => [k, fingerprint(v)]))
  })
  writeJSON(MENU_SEEN_KEY, seen)
}

/** The server's newer menu with this device's unsent edits on top, or null when there are none. */
function reapplyMenuEdits(remoteData: unknown, localData: unknown): MenuItem[] | null {
  const seen = readJSON<MenuSeen | null>(MENU_SEEN_KEY, null)
  if (!seen) return null
  const local = menuItems(localData)
  const localIds = new Set(local.map((p) => p.id))
  const byId = new Map(menuItems(remoteData).map((p) => [p.id, p]))
  let edited = false
  const out = new Map(byId)
  const added: MenuItem[] = []
  local.forEach((p) => {
    const before = seen[p.id]
    const remote = byId.get(p.id)
    if (!before) {
      // Added here. (Already on the server too: that copy is newer.)
      if (!remote) {
        added.push(p)
        edited = true
      }
      return
    }
    if (!remote) return // taken off the menu elsewhere
    const next = { ...remote }
    new Set([...Object.keys(p), ...Object.keys(before)]).forEach((k) => {
      if (before[k] === (p[k] === undefined ? undefined : fingerprint(p[k]))) return
      // A field the server never had may just be a default filled in on this device.
      if (before[k] === undefined && remote[k] !== undefined) return
      if (fingerprint(remote[k]) === fingerprint(p[k])) return
      if (p[k] === undefined) delete next[k]
      else next[k] = p[k]
      edited = true
    })
    out.set(p.id, next)
  })
  // Deleted here, and not touched by anyone since.
  Object.keys(seen).forEach((id) => {
    const remote = byId.get(id)
    if (localIds.has(id) || !remote) return
    if (Object.keys(remote).some((k) => seen[id][k] !== fingerprint(remote[k]))) return
    out.delete(id)
    edited = true
  })
  return edited ? [...added, ...out.values()] : null
}

/** Call after a store writes a synced document locally. Customer devices never publish. */
export function markDocChanged(name: string) {
  if (!docs.has(name) || !canPublish()) return
  const meta = readJSON<Record<string, DocMeta>>(META_KEY, {})
  meta[name] = { ...meta[name], dirty: true, localAt: stampEdit(meta[name]) }
  writeJSON(META_KEY, meta)
  scheduleFlush()
}

/** An edit is newer than the copy it changed, even when this device's clock is slow. */
const stampEdit = (m?: DocMeta) => stampAfter(stamp(), m?.localAt, m?.remoteAt)

/** Manual override from the admin sync panel: this device's copy becomes everyone's. */
export async function publishAllDocs(): Promise<boolean> {
  if (!canPublish()) return false
  const meta = readJSON<Record<string, DocMeta>>(META_KEY, {})
  docs.forEach((spec) => {
    if (hasStorage() && localStorage.getItem(spec.storageKey) != null) meta[spec.name] = { ...meta[spec.name], dirty: true, localAt: stampEdit(meta[spec.name]) }
  })
  writeJSON(META_KEY, meta)
  return flushDocs(true)
}

/** When this device last saw the server's copy of the shared documents. */
let docsPulledAt = 0

async function flushDocs(overwrite = false): Promise<boolean> {
  if (!backend) return false
  const waiting = Object.entries(readJSON<Record<string, DocMeta>>(META_KEY, {})).some(([name, m]) => m.dirty && m.localAt && docs.has(name))
  if (!waiting) return true
  // Back from being offline or asleep: someone may have changed the prices
  // since. Take theirs first, or Monday's menu would undo Tuesday's.
  if (!overwrite && Math.abs(Date.now() - docsPulledAt) > DOCS_FRESH_MS && !(await pullDocs())) return false
  const meta = readJSON<Record<string, DocMeta>>(META_KEY, {})
  const rows: KvRow[] = []
  const sent: Record<string, string> = {}
  for (const [name, m] of Object.entries(meta)) {
    const spec = docs.get(name)
    if (!m.dirty || !spec || !m.localAt) continue
    const raw = hasStorage() ? localStorage.getItem(spec.storageKey) : null
    if (raw == null) continue
    let local: unknown
    try {
      local = JSON.parse(raw)
    } catch {
      continue
    }
    const envelope: DocEnvelope = { data: spec.toRemote ? spec.toRemote(local) : local, at: m.localAt, by: getDeviceId() }
    rows.push({ key: docKey(spec), value: envelope, updatedAt: m.localAt })
    sent[name] = m.localAt
  }
  if (rows.length === 0) return true
  const ok = await putRows(rows)
  if (ok) {
    const after = readJSON<Record<string, DocMeta>>(META_KEY, {})
    Object.entries(sent).forEach(([name, at]) => {
      // Only clear it if nothing changed while the request was in flight.
      if (after[name]?.localAt === at) after[name] = { dirty: false, localAt: at, remoteAt: at }
    })
    writeJSON(META_KEY, after)
    const menu = rows.find((r) => r.key === `${DOC_PREFIX}${MENU_DOC}`)
    if (menu) rememberMenu((menu.value as DocEnvelope).data)
  }
  return ok
}

function applyDocRow(row: KvRow): void {
  let name: string
  if (row.key.startsWith(DOC_PREFIX)) name = row.key.slice(DOC_PREFIX.length)
  else if (row.key.startsWith(PRIVATE_DOC_PREFIX)) name = row.key.slice(PRIVATE_DOC_PREFIX.length)
  else return

  const env = row.value as DocEnvelope | null
  if (!env || typeof env !== 'object' || typeof env.at !== 'string') return

  if (name === EPOCH_DOC) {
    applyEpoch(env.data as Epoch)
    return
  }

  const spec = docs.get(name)
  // (A document that became private leaves an old public copy behind: ignore that one.)
  if (!spec || row.key !== docKey(spec)) return
  if (isPrivate(spec) && !isStaffDevice()) return
  if (STAFF_LISTS.includes(name) && isCustomerOfServerShop()) return

  const meta = readJSON<Record<string, DocMeta>>(META_KEY, {})
  const m = meta[name] || {}
  if (m.remoteAt === env.at && !m.dirty) return
  if (m.dirty && m.localAt && m.localAt > env.at) return // ours is newer; it is on its way up

  const local = readJSON<unknown>(spec.storageKey, null)
  // Someone else changed it after our own unsent edit. For the menu both count.
  const merged = name === MENU_DOC && m.dirty && local ? reapplyMenuEdits(env.data, spec.toRemote ? spec.toRemote(local) : local) : null
  const data = merged || env.data
  if (!writeJSON(spec.storageKey, spec.fromRemote ? spec.fromRemote(data, local) : data)) return
  if (name === MENU_DOC) rememberMenu(env.data)
  meta[name] = merged ? { dirty: true, localAt: stampAfter(env.at), remoteAt: env.at } : { dirty: false, localAt: env.at, remoteAt: env.at }
  writeJSON(META_KEY, meta)
  spec.notify()
  if (merged) scheduleFlush()
}

const LAST_PULL_KEY = 'just_spuds_sync_last_pull_v1'

/**
 * What this device knows about a shared document: 'remote' (it has the shop's
 * copy), 'absent' (it asked the server and there is none yet) or 'unknown'
 * (it has never managed to ask — e.g. a fresh, offline browser).
 */
export function getDocSyncState(name: string): 'remote' | 'absent' | 'unknown' {
  const meta = readJSON<Record<string, DocMeta>>(META_KEY, {})
  if (meta[name]?.remoteAt) return 'remote'
  const last = readJSON<{ at: string; present: string[]; askedPrivate?: boolean } | null>(LAST_PULL_KEY, null)
  if (!last) return 'unknown'
  if (last.present.includes(name)) return 'remote'
  // An unpaired device is told nothing about private documents: that is not "there is none".
  const spec = docs.get(name)
  return spec && isPrivate(spec) && !last.askedPrivate ? 'unknown' : 'absent'
}

async function pullDocs(): Promise<boolean> {
  if (!backend) return false
  const staff = isStaffDevice()
  // ('unknown' does not count: a locked database answers an unpaired device with an empty list as well.)
  const askedPrivate = staff && (getServerAuthMode() === 'legacy' || (isServerAuth() && Boolean(getDeviceToken())))
  const lists = await Promise.all([backend.listKv(DOC_PREFIX), staff ? listRows(PRIVATE_DOC_PREFIX) : Promise.resolve([] as KvRow[])])
  if (lists.some((l) => l === null)) return false
  const rows = ([] as KvRow[]).concat(...(lists as KvRow[][]))
  // Once the owner takes the staff list off the public key, paired devices still get it from the server.
  if (askedPrivate && isServerAuth() && !rows.some((r) => r.key === `${DOC_PREFIX}${ROSTER_DOC}`)) {
    const listed = await listRows(`${DOC_PREFIX}${ROSTER_DOC}`, { checked: true })
    if (!listed) return false
    rows.push(...listed)
  }
  // The epoch goes first: it decides what the rest of this pull may keep.
  rows.sort((a, b) => (a.key.endsWith(EPOCH_DOC) ? -1 : b.key.endsWith(EPOCH_DOC) ? 1 : 0))
  rows.forEach(applyDocRow)
  docsPulledAt = Date.now()
  writeJSON(LAST_PULL_KEY, {
    at: new Date().toISOString(),
    askedPrivate,
    present: rows.map((r) => r.key.slice(r.key.startsWith(DOC_PREFIX) ? DOC_PREFIX.length : PRIVATE_DOC_PREFIX.length)),
  })

  if (isCustomerOfServerShop()) forgetStaffLists()
  if (askedPrivate) await movePublicDocs(rows)

  if (canSeed()) {
    const present = new Set(rows.map((r) => r.key))
    docs.forEach((spec) => {
      if (isPrivate(spec) && !askedPrivate) return
      if (!present.has(docKey(spec)) && hasStorage() && localStorage.getItem(spec.storageKey) != null) markDocChanged(spec.name)
    })
  }
  return true
}

/** Earlier versions downloaded the staff and driver lists to every visitor: delete those copies. */
function forgetStaffLists() {
  const meta = readJSON<Record<string, DocMeta>>(META_KEY, {})
  const held = STAFF_LISTS.filter((name) => meta[name]?.remoteAt && docs.has(name))
  if (held.length === 0) return
  held.forEach((name) => {
    localStorage.removeItem(docs.get(name)!.storageKey)
    delete meta[name]
  })
  writeJSON(META_KEY, meta)
  held.forEach((name) => docs.get(name)!.notify())
}

/**
 * Moves a list that used to be public (drivers: names, phones, number plates)
 * to its private key. First the private copy is uploaded; once the server has
 * that, the public one is emptied.
 */
async function movePublicDocs(rows: KvRow[]) {
  for (const spec of docs.values()) {
    if (typeof spec.private !== 'function' || !isPrivate(spec)) continue
    const old = rows.find((r) => r.key === `${DOC_PREFIX}${spec.name}`)
    const env = old?.value as DocEnvelope | null | undefined
    if (!old || !env || !Array.isArray(env.data) || env.data.length === 0) continue
    if (rows.some((r) => r.key === docKey(spec))) {
      const at = stampAfter(env.at)
      await putRows([{ key: old.key, value: { data: [], at, by: getDeviceId() } satisfies DocEnvelope, updatedAt: at }])
      continue
    }
    const unsent = readJSON<Record<string, DocMeta>>(META_KEY, {})[spec.name]?.dirty
    if (!unsent && !writeJSON(spec.storageKey, env.data)) continue
    markDocChanged(spec.name)
    spec.notify()
  }
}

// ---------------------------------------------------------------------------
// Stock
// ---------------------------------------------------------------------------

interface StockOp {
  id: string
  delta?: number
  set?: number
}

interface StockSpec {
  /** Write counts that came from another device into the local menu. */
  apply(rows: StockRow[]): void
  /** This device's current counts. */
  levels(): StockRow[]
}

let stockSpec: StockSpec | null = null

export function registerStock(spec: StockSpec) {
  stockSpec = spec
}

/** Any device, customers included: an order changes stock wherever it is placed. */
export function queueStockDelta(id: string, delta: number) {
  if (!delta) return
  pushStockOp({ id, delta })
}

export function queueStockSet(id: string, qty: number) {
  pushStockOp({ id, set: Math.max(0, Math.round(qty)) })
}

function pushStockOp(op: StockOp) {
  const ops = readJSON<StockOp[]>(STOCK_OUTBOX_KEY, [])
  ops.push(op)
  writeJSON(STOCK_OUTBOX_KEY, ops.slice(-500))
  scheduleFlush()
}

/** Stock writes once the server owns it: only a paired device may set counts. */
async function putStockRows(rows: StockRow[]): Promise<boolean> {
  if (!backend) return false
  if (!isOrdersServer()) return backend.putStock(rows)
  const device = getDeviceToken()
  if (!device || !backend.rpc) return false
  const res = await backend.rpc('jsp_stock_put', { p_device: device, p_rows: rows.map((r) => ({ id: r.id, remaining_count: r.qty, updated_at: r.updatedAt || new Date().toISOString() })) })
  await noteDenied(res)
  return res.ok && res.data === true
}

async function flushStock(): Promise<boolean> {
  if (!backend || !stockSpec) return false
  const ops = readJSON<StockOp[]>(STOCK_OUTBOX_KEY, [])
  if (ops.length === 0) return true
  if (isOrdersServer() && !getDeviceToken()) {
    // A till that lost its pairing sold these: they go up once it is paired again.
    if (isStaffDevice()) return false
    // A customer's browser: the server took (or returned) the stock itself when
    // it accepted the order or the cancellation. Nothing to send.
    writeJSON(STOCK_OUTBOX_KEY, readJSON<StockOp[]>(STOCK_OUTBOX_KEY, []).slice(ops.length))
    return true
  }
  const remote = await backend.listStock()
  if (!remote) return false
  const counts = new Map(remote.map((r) => [r.id, r.qty]))
  const local = new Map(stockSpec.levels().map((r) => [r.id, r.qty]))
  const touched = new Set<string>()
  for (const op of ops) {
    touched.add(op.id)
    if (typeof op.set === 'number') counts.set(op.id, op.set)
    else if (counts.has(op.id)) counts.set(op.id, Math.max(0, (counts.get(op.id) || 0) + (op.delta || 0)))
    // No shared count yet: this device's count (which already includes the change) becomes it.
    else counts.set(op.id, local.get(op.id) ?? 0)
  }
  const rows = [...touched].map((id) => ({ id, qty: counts.get(id) ?? 0 }))
  const ok = await putStockRows(rows)
  if (ok) {
    const remaining = readJSON<StockOp[]>(STOCK_OUTBOX_KEY, []).slice(ops.length)
    writeJSON(STOCK_OUTBOX_KEY, remaining)
    const stillPending = new Set(remaining.map((o) => o.id))
    stockSpec.apply(rows.filter((r) => !stillPending.has(r.id)))
  }
  return ok
}

function applyStockRows(rows: StockRow[]) {
  if (!stockSpec || rows.length === 0) return
  const pending = new Set(readJSON<StockOp[]>(STOCK_OUTBOX_KEY, []).map((o) => o.id))
  const fresh = rows.filter((r) => !pending.has(r.id))
  if (fresh.length) stockSpec.apply(fresh)
}

async function pullStock(): Promise<boolean> {
  if (!backend || !stockSpec) return false
  const rows = await backend.listStock()
  if (!rows) return false
  applyStockRows(rows)
  if (canSeed()) {
    const have = new Set(rows.map((r) => r.id))
    stockSpec.levels().forEach((r) => {
      if (!have.has(r.id)) queueStockSet(r.id, r.qty)
    })
  }
  return true
}

// ---------------------------------------------------------------------------
// Records (shifts, timecards, audit log)
// ---------------------------------------------------------------------------

export interface RecordSpec {
  collection: string
  /** The current local copy of a record, for publishing. */
  get(id: string): ({ updatedAt?: string } & object) | undefined
  /** Merge records published by other devices (the store decides last-write-wins). */
  apply(items: unknown[]): void
  /** How many of the newest records to fetch. */
  limit?: number
}

const records = new Map<string, RecordSpec>()

export function registerRecords(spec: RecordSpec) {
  records.set(spec.collection, spec)
}

/** Records of this collection that the server does not have yet. */
export function pendingRecordIds(collection: string): Set<string> {
  const prefix = `${collection}::`
  return new Set(readJSON<string[]>(RECORD_OUTBOX_KEY, []).filter((k) => k.startsWith(prefix)).map((k) => k.slice(prefix.length)))
}

export function markRecordChanged(collection: string, id: string) {
  if (!records.has(collection) || !canPublish()) return
  const outbox = readJSON<string[]>(RECORD_OUTBOX_KEY, [])
  const key = `${collection}::${id}`
  if (!outbox.includes(key)) outbox.push(key)
  writeJSON(RECORD_OUTBOX_KEY, outbox.slice(-2000))
  scheduleFlush()
}

async function flushRecords(): Promise<boolean> {
  if (!backend) return false
  const outbox = readJSON<string[]>(RECORD_OUTBOX_KEY, [])
  if (outbox.length === 0) return true
  const rows: KvRow[] = []
  const now = stamp()
  outbox.forEach((key) => {
    const sep = key.indexOf('::')
    const spec = records.get(key.slice(0, sep))
    const item = spec?.get(key.slice(sep + 2))
    if (item) rows.push({ key: `${RECORD_PREFIX}${key}`, value: item, updatedAt: item.updatedAt || now })
  })
  const ok = rows.length === 0 ? true : await putRows(rows)
  if (ok) {
    const after = readJSON<string[]>(RECORD_OUTBOX_KEY, [])
    writeJSON(RECORD_OUTBOX_KEY, after.filter((k) => !outbox.includes(k)))
  }
  return ok
}

async function pullRecords(): Promise<boolean> {
  if (!backend || !isStaffDevice()) return true
  const since = getEpochAt()
  const results = await Promise.all(
    [...records.values()].map(async (spec) => {
      const rows = await listRows(`${RECORD_PREFIX}${spec.collection}::`, { limit: spec.limit || 300, since })
      if (!rows) return false
      if (rows.length) spec.apply(rows.map((r) => r.value))
      return true
    }),
  )
  return results.every(Boolean)
}

function applyRecordRow(row: KvRow) {
  if (!isStaffDevice()) return
  const rest = row.key.slice(RECORD_PREFIX.length)
  const spec = records.get(rest.slice(0, rest.indexOf('::')))
  if (!spec) return
  const since = getEpochAt()
  if (since && row.updatedAt && row.updatedAt < since) return
  spec.apply([row.value])
}

// ---------------------------------------------------------------------------
// Orders
// ---------------------------------------------------------------------------

interface OrderSpec {
  get(id: string): Order | undefined
  /** Merge orders from other devices; the store keeps the newer copy of each. */
  apply(orders: Order[]): void
  /** The server's copy replaces ours whatever the timestamps say (an edit the server refused). */
  replace?(orders: Order[]): void
  /** The server refused to create this order: show the customer why. */
  rejected?(id: string, message: string): void
  /** Too late to send this order now (an ASAP order from hours ago, a booked time that has passed)? */
  expired?(order: Order): boolean
  /** Cancelled on one device, paid on another: leave a trace for the manager. */
  paidButCancelled?(order: Order): void
  /** Orders this browser placed as a customer (for customer devices). */
  customerIds(): string[]
  /** Customer devices keep only their own orders. */
  pruneToCustomer(ids: string[]): void
  /** Drop everything created before this time (new epoch). */
  wipeBefore(iso: string): void
}

let orderSpec: OrderSpec | null = null

export function registerOrders(spec: OrderSpec) {
  orderSpec = spec
}

const orderOutbox = () => readJSON<string[]>(ORDER_OUTBOX_KEY, [])
const orderBases = () => readJSON<Record<string, Order>>(ORDER_BASE_KEY, {})

/** Orders changed here that the server does not have yet. */
export function pendingOrderIds(): Set<string> {
  return new Set(orderOutbox())
}

/**
 * Any device: queue orders for upload. They stay queued until the server has them.
 * `before` holds each order as it was before this edit (nothing for a new order).
 * False = they could not be queued, so they would never reach the shop's server.
 */
export function markOrdersChanged(ids: string[], before?: Map<string, Order>): boolean {
  if (ids.length === 0) return true
  const outbox = orderOutbox()
  const bases = orderBases()
  let widened = false
  let basesChanged = false
  ids.forEach((id) => {
    if (!outbox.includes(id)) {
      outbox.push(id)
      const base = before?.get(id)
      if (base) bases[id] = base
      else delete bases[id]
      basesChanged = true
    }
    if (!isStaffDevice() && !subscribedOrderIds.includes(id)) widened = true
  })
  if (!writeJSON(ORDER_OUTBOX_KEY, outbox)) return false
  if (basesChanged) writeJSON(ORDER_BASE_KEY, bases)
  scheduleFlush(120)
  if (widened && started) resubscribe()
  return true
}

/**
 * Drop uploaded orders from the outbox — unless they changed again while the
 * upload was in flight. Those stay, and start from the copy that was sent.
 */
function settleOrderOutbox(done: Set<string>, sent: Map<string, Order>) {
  const bases = orderBases()
  const left = orderOutbox().filter((id) => {
    if (!done.has(id)) return true
    const current = orderSpec!.get(id)
    const changedAgain = Boolean(current) && current!.updatedAt !== sent.get(id)?.updatedAt
    if (changedAgain && sent.has(id)) bases[id] = sent.get(id)!
    else delete bases[id]
    return changedAgain
  })
  writeJSON(ORDER_OUTBOX_KEY, left)
  writeJSON(ORDER_BASE_KEY, bases)
}

/** What the server said about an order this browser tried to place — the checkout waits for it. */
const placements = new Map<string, { state: 'placed' | 'rejected'; message?: string }>()
/** Orders the checkout screen is waiting to hear about. */
const awaitingPlacement = new Set<string>()
const noteUploaded = (ids: Iterable<string>) => {
  for (const id of ids) if (awaitingPlacement.has(id)) placements.set(id, { state: 'placed' })
}

async function flushOrders(): Promise<boolean> {
  if (!backend || !orderSpec) return false
  const outbox = orderOutbox()
  if (outbox.length === 0) return true
  const orders = outbox.map((id) => orderSpec!.get(id)).filter((o): o is Order => Boolean(o))
  const gone = new Set(outbox.filter((id) => !orders.some((o) => o.id === id)))
  if (gone.size > 0) settleOrderOutbox(gone, new Map())
  if (orders.length === 0) return true
  const server = backend
  if (!isOrdersServer()) return uploadMerged(orders, (list) => server.upsertOrders(list))
  const device = getDeviceToken()
  if (!device) return flushCustomerOrders(orders)
  return uploadMerged(orders, async (list) => {
    if (!server.rpc) return false
    const res = await server.rpc('jsp_orders_put', { p_device: device, p_rows: list.map(orderToRow) })
    await noteDenied(res)
    return res.ok && res.data === true
  })
}

/** The server's current copies of these orders; null = it could not be asked. */
async function fetchServerCopies(ids: string[]): Promise<Order[] | null> {
  if (!backend) return null
  if (!isOrdersServer()) return backend.fetchOrders({ ids, limit: ids.length })
  if (!backend.rpc) return null
  const res = await backend.rpc('jsp_orders_list', { p_device: getDeviceToken(), p_since: null, p_limit: ids.length, p_ids: ids })
  await noteDenied(res)
  return res.ok && Array.isArray(res.data) ? (res.data as OrderRow[]).map(rowToOrder) : null
}

/**
 * Uploads whole orders, after merging in what other devices did to them since
 * this one last heard (see sync/mergeOrders). Without that, a kitchen screen
 * coming back online would undo a payment or a void made on the till meanwhile.
 */
async function uploadMerged(orders: Order[], put: (list: Order[]) => Promise<boolean>): Promise<boolean> {
  for (let i = 0; i < orders.length; i += ORDER_BATCH) {
    const batch = orders.slice(i, i + ORDER_BATCH)
    const copies = await fetchServerCopies(batch.map((o) => o.id))
    if (!copies) return false
    const onServer = new Map(copies.map((o) => [o.id, o]))
    const bases = orderBases()
    const merged: Order[] = []
    const list = batch.map((o) => {
      const remote = onServer.get(o.id)
      const untouched = !remote || [bases[o.id], o].some((c) => c && isoMs(c.updatedAt) === isoMs(remote.updatedAt))
      if (untouched) return o
      const both = { ...mergeOrderEdits(bases[o.id], o, remote), updatedAt: stampAfter(remote.updatedAt, o.updatedAt) }
      merged.push(both)
      return both
    })
    if (!(await put(list))) return false
    const ids = new Set(batch.map((o) => o.id))
    const sent = new Map(batch.map((o) => [o.id, o]))
    // Show the merged order here too, unless someone is already changing it again (then it stays queued).
    const show = merged.filter((m) => orderSpec!.get(m.id)?.updatedAt === sent.get(m.id)!.updatedAt)
    settleOrderOutbox(ids, sent)
    if (show.length > 0) (orderSpec!.replace || orderSpec!.apply)(show)
    noteUploaded(ids)
    merged.forEach((m) => {
      const isBoth = (o?: Order) => o?.status === 'cancelled' && o.payment.status === 'paid'
      if (isBoth(m) && !isBoth(onServer.get(m.id))) orderSpec!.paidButCancelled?.(m)
    })
  }
  return true
}

type SaveAnswer = { ok?: boolean; error?: string; token?: string; message?: string; unchanged?: boolean }

/** Orders being withdrawn by the customer: they must not be sent at the same moment. */
const withdrawing = new Set<string>()

/**
 * Does the shop already have this order, although this phone has no tracking
 * key for it (the answer got lost on the way)? On a match the key is stored.
 */
async function recoverOrderKey(o: Order): Promise<'found' | 'missing' | 'unknown'> {
  if (getOrderToken(o.id)) return 'found'
  const digits = (o.customer?.phone || '').replace(/\D/g, '').slice(-6)
  if (!backend?.rpc) return 'unknown'
  const res = await backend.rpc('jsp_track_lookup', { p_ref: o.id, p_verify: digits })
  if (!res.ok) return 'unknown'
  const data = (res.data || {}) as { ok?: boolean; error?: string; id?: string; token?: string }
  if (data.ok && data.id === o.id && data.token) {
    setOrderToken(o.id, data.token)
    return 'found'
  }
  // (Too many tries from this address says nothing about the order.)
  return data.error === 'not_found' ? 'missing' : 'unknown'
}

const NEVER_SENT = 'It never reached the shop, so nothing was made. Please order again.'

/**
 * Once the server owns orders nobody writes the table directly. A paired
 * (staff) device upserts through `jsp_orders_put` (above). A customer's browser
 * sends each order to `jsp_customer_order_save`, which checks and prices a new
 * order itself, and afterwards only accepts a cancel (while still "placed") or
 * a review, with that order's tracking key. A refusal is final — the order
 * leaves the outbox and the customer is told; a network failure leaves it queued.
 */
async function flushCustomerOrders(all: Order[]): Promise<boolean> {
  const server = backend
  if (!server?.rpc || !orderSpec) return false
  const save = (o: Order) => server.rpc!('jsp_customer_order_save', { p_row: orderToRow(o), p_token: getOrderToken(o.id) })
  const done = new Set<string>()
  const sent = new Map(all.map((o) => [o.id, o]))
  const serverWins: string[] = []
  const refused = new Map<string, string>()
  let ok = true

  // A till that lost its pairing is not a customer: its sales wait here until it
  // is paired again. Only what was ordered on the website in this browser may go.
  let orders = all
  if (isStaffDevice()) {
    const own = new Set(orderSpec.customerIds())
    orders = all.filter((o) => own.has(o.id) && o.source === 'WEBSITE')
    if (orders.length < all.length) ok = false
  }

  for (const o of orders) {
    if (withdrawing.has(o.id)) continue
    const cancelled = o.status === 'cancelled'
    if (!getOrderToken(o.id) && (cancelled || orderSpec.expired?.(o))) {
      // Not wanted any more. Never send it as a new order; but if the shop does have it, carry on as normal.
      const there = await recoverOrderKey(o)
      if (there === 'unknown') {
        ok = false
        continue
      }
      if (there === 'missing') {
        done.add(o.id)
        placements.set(o.id, { state: 'rejected', message: NEVER_SENT })
        if (!cancelled) refused.set(o.id, NEVER_SENT)
        continue
      }
    }
    let hadKey = Boolean(getOrderToken(o.id))
    let res = await save(o)
    if (res.ok && (res.data as SaveAnswer | null)?.error === 'forbidden' && !hadKey) {
      // "Belongs to someone else": most likely our own order, whose answer never arrived.
      const there = await recoverOrderKey(o)
      if (there === 'unknown') {
        ok = false
        continue
      }
      if (there === 'found') {
        hadKey = true
        res = await save(o)
      }
    }
    if (!res.ok) {
      ok = false
      continue
    }
    const data = (res.data || {}) as SaveAnswer
    done.add(o.id)
    if (data.ok) {
      if (data.token) setOrderToken(o.id, data.token)
      placements.set(o.id, { state: 'placed' })
      // The server kept its own copy (it ignores edits from a browser): show that one.
      if (data.unchanged) serverWins.push(o.id)
    } else {
      const message = data.message || 'The shop could not accept this order. Please call us.'
      placements.set(o.id, { state: 'rejected', message })
      if (hadKey) serverWins.push(o.id) // e.g. too late to cancel: the kitchen's copy stands
      else refused.set(o.id, message)
    }
  }
  settleOrderOutbox(done, sent)
  refused.forEach((message, id) => orderSpec!.rejected?.(id, message))
  // (An order changed again meanwhile is still queued: its change goes first.)
  const waiting = pendingOrderIds()
  const pull = serverWins.filter((id) => !waiting.has(id))
  if (pull.length > 0) await pullOrdersByIds(pull, true)
  return ok
}

/**
 * Is this web order still only on this phone? (It was placed without a
 * connection, or the shop has not answered yet.) Changes are announced through
 * subscribeSyncStatus; syncNow() tries again.
 */
export function isOrderUploadPending(orderId: string): boolean {
  return orderOutbox().includes(orderId) && !getOrderToken(orderId) && orderSpec?.get(orderId)?.status === 'placed'
}

/**
 * The customer cancels an order the shop may never have received.
 *  'withdrawn'    it never got there, and now never will
 *  'sent'         the shop has it: cancel it the normal way
 *  'unreachable'  the shop can't be asked right now
 */
export async function withdrawUnsentOrder(orderId: string): Promise<'withdrawn' | 'sent' | 'unreachable'> {
  const order = orderSpec?.get(orderId)
  if (!backend || !order) return 'unreachable'
  withdrawing.add(orderId)
  try {
    if (flushing) await flushing.catch(() => false)
    if (!orderOutbox().includes(orderId)) return 'sent'
    let there: 'found' | 'missing' | 'unknown'
    if (isOrdersServer()) there = await recoverOrderKey(order)
    else {
      const copies = await fetchServerCopies([orderId])
      there = copies ? (copies.length > 0 ? 'found' : 'missing') : 'unknown'
    }
    if (there === 'unknown') return 'unreachable'
    if (there === 'missing') {
      settleOrderOutbox(new Set([orderId]), new Map([[orderId, orderSpec?.get(orderId) || order]]))
      setStatus({})
      return 'withdrawn'
    }
    if (isOrdersServer()) await pullOrdersByIds([orderId], true)
    return 'sent'
  } finally {
    withdrawing.delete(orderId)
  }
}

type OrderRow = Parameters<typeof rowToOrder>[0]

/** Fetch specific orders through the server functions and merge them (`force` = the server's copy replaces ours). */
async function pullOrdersByIds(ids: string[], force = false): Promise<boolean> {
  if (!backend?.rpc || !orderSpec || ids.length === 0) return true
  const device = getDeviceToken()
  let res: RpcResult
  if (device) {
    res = await backend.rpc('jsp_orders_list', { p_device: device, p_since: null, p_limit: ids.length, p_ids: ids })
  } else {
    const refs = ids.map((id) => ({ id, token: getOrderToken(id) })).filter((r) => r.token)
    if (refs.length === 0) return true
    res = await backend.rpc('jsp_customer_orders', { p_refs: refs })
  }
  await noteDenied(res)
  if (!res.ok || !Array.isArray(res.data)) return false
  const list = (res.data as OrderRow[]).map(rowToOrder)
  if (force && orderSpec.replace) orderSpec.replace(list)
  else applyRemoteOrders(list)
  return true
}

/**
 * Checkout calls this right after queueing a new order: upload it now and say
 * what the server decided, so a refused order (sold out, prices changed, shop
 * closed) is reported on the checkout screen instead of on a tracking page.
 * 'queued' = the server could not be reached; the order uploads when it can.
 */
export async function confirmOrderPlaced(orderId: string, timeoutMs = 12_000): Promise<{ state: 'placed' | 'queued' | 'rejected'; message?: string }> {
  if (!backend) return { state: 'queued' }
  placements.delete(orderId)
  awaitingPlacement.add(orderId)
  const attempt = (async () => {
    // A flush already under way may have started before this order was queued.
    if (flushing) await flushing.catch(() => false)
    await flushAll().catch(() => false)
  })()
  await Promise.race([attempt, new Promise((resolve) => setTimeout(resolve, timeoutMs))])
  awaitingPlacement.delete(orderId)
  const decided = placements.get(orderId)
  if (decided) return decided
  if (orderOutbox().includes(orderId)) return { state: 'queued' }
  // Gone from the queue without an answer here: another tab of this browser sent
  // it. Only call it placed when there is proof; otherwise send it (again).
  const local = orderSpec?.get(orderId)
  if (local?.status === 'cancelled') return { state: 'rejected', message: local.cancellation?.reason }
  if (!isOrdersServer() || getOrderToken(orderId)) return { state: 'placed' }
  markOrdersChanged([orderId])
  return { state: 'queued' }
}

/**
 * "Track my order" on a phone that didn't place it: the order number plus the
 * phone's last digits, the postcode or the email. On a match the server hands
 * over that order's tracking key and the order is fetched.
 */
export async function lookupOrderOnServer(ref: string, verify: string): Promise<{ ok: boolean; id?: string; message?: string }> {
  if (!backend?.rpc || !isOrdersServer()) return { ok: false }
  const res = await backend.rpc('jsp_track_lookup', { p_ref: ref.trim(), p_verify: verify.trim() })
  if (!res.ok) return { ok: false, message: "Couldn't reach the shop. Check your connection and try again." }
  const data = (res.data || {}) as { ok?: boolean; id?: string; token?: string; message?: string }
  if (!data.ok || !data.id || !data.token) return { ok: false, message: data.message }
  setOrderToken(data.id, data.token)
  await pullOrdersByIds([data.id], true)
  return { ok: true, id: data.id }
}

function applyRemoteOrders(list: Order[]) {
  if (!orderSpec || list.length === 0) return
  const pending = pendingOrderIds()
  const since = getEpochAt()
  const fresh = list.filter((o) => !pending.has(o.id) && (!since || o.createdAt >= since))
  if (!isStaffDevice()) {
    const mine = new Set(orderSpec.customerIds())
    const own = fresh.filter((o) => mine.has(o.id))
    if (own.length) orderSpec.apply(own)
    return
  }
  if (fresh.length) orderSpec.apply(fresh)
}

async function pullOrders(full: boolean): Promise<boolean> {
  if (!backend || !orderSpec) return false
  if (isOrdersServer()) return pullOrdersFromServer(full)
  if (isStaffDevice()) {
    const window = full ? STAFF_FULL_ORDER_WINDOW_MS : STAFF_POLL_ORDER_WINDOW_MS
    let since = new Date(Date.now() - window).toISOString()
    const epochAt = getEpochAt()
    if (epochAt && epochAt > since) since = epochAt
    const list = await backend.fetchOrders({ since, limit: full ? 1500 : 400 })
    if (!list) return false
    applyRemoteOrders(list)
    return true
  }
  const ids = orderSpec.customerIds()
  orderSpec.pruneToCustomer(ids)
  if (ids.length === 0) return true
  const list = await backend.fetchOrders({ ids })
  if (!list) return false
  applyRemoteOrders(list)
  return true
}

/** A paired device lists the shop's orders; a customer's browser asks for its own, each by its tracking key. */
async function pullOrdersFromServer(full: boolean): Promise<boolean> {
  if (!backend?.rpc || !orderSpec) return false
  const device = getDeviceToken()
  if (device && isStaffDevice()) {
    const window = full ? STAFF_FULL_ORDER_WINDOW_MS : STAFF_POLL_ORDER_WINDOW_MS
    let since = new Date(Date.now() - window).toISOString()
    const epochAt = getEpochAt()
    if (epochAt && epochAt > since) since = epochAt
    const res = await backend.rpc('jsp_orders_list', { p_device: device, p_since: since, p_limit: full ? 1500 : 400, p_ids: null })
    await noteDenied(res)
    if (!res.ok || !Array.isArray(res.data)) return false
    applyRemoteOrders((res.data as OrderRow[]).map(rowToOrder))
    return true
  }
  const ids = orderSpec.customerIds()
  if (!isStaffDevice()) orderSpec.pruneToCustomer(ids)
  return pullOrdersByIds(ids)
}

/** Customer tracking page: an order this device has not seen (e.g. link opened on another phone). */
export async function fetchOrderById(id: string): Promise<Order | null> {
  if (!backend || !orderSpec) return null
  if (isOrdersServer()) {
    await pullOrdersByIds([id], true)
    return orderSpec.get(id) || null
  }
  const list = await backend.fetchOrders({ ids: [id] })
  const found = list?.[0]
  if (!found) return null
  if (!pendingOrderIds().has(found.id)) orderSpec.apply([found])
  return orderSpec.get(found.id) || found
}

// ---------------------------------------------------------------------------
// Epoch — "start trading fresh"
// ---------------------------------------------------------------------------

export interface Epoch {
  id: string
  at: string
  by?: string
}

const epochHandlers = new Set<(atIso: string) => void>()

export function registerEpochHandler(fn: (atIso: string) => void) {
  epochHandlers.add(fn)
}

export function getEpoch(): Epoch | null {
  return readJSON<Epoch | null>(EPOCH_KEY, null)
}

export function getEpochAt(): string | undefined {
  return getEpoch()?.at
}

function applyEpoch(epoch: Epoch | null) {
  if (!epoch || typeof epoch.id !== 'string' || typeof epoch.at !== 'string') return
  if (getEpoch()?.id === epoch.id) return
  writeJSON(EPOCH_KEY, epoch)
  orderSpec?.wipeBefore(epoch.at)
  epochHandlers.forEach((fn) => fn(epoch.at))
  // Anything still queued from before the reset is test data too.
  const keepOrders = readJSON<string[]>(ORDER_OUTBOX_KEY, []).filter((id) => {
    const o = orderSpec?.get(id)
    return o ? o.createdAt >= epoch.at : false
  })
  writeJSON(ORDER_OUTBOX_KEY, keepOrders)
  writeJSON(ORDER_BASE_KEY, Object.fromEntries(Object.entries(orderBases()).filter(([id]) => keepOrders.includes(id))))
  writeJSON(RECORD_OUTBOX_KEY, [])
  setStatus({})
}

/**
 * Publishes a new epoch. Needs the network: a reset that only one device knew
 * about would leave the others showing the old data.
 */
export async function startFresh(actor: string): Promise<{ ok: boolean; message: string }> {
  if (!backend) return { ok: false, message: 'Cloud sync is not configured, so there is nothing to reset across devices.' }
  const epoch: Epoch = { id: `ep-${Math.random().toString(36).slice(2, 10)}`, at: stamp(), by: actor }
  const ok = await putRows([
    { key: `${DOC_PREFIX}${EPOCH_DOC}`, value: { data: epoch, at: epoch.at, by: getDeviceId() } satisfies DocEnvelope, updatedAt: epoch.at },
  ])
  if (!ok) return { ok: false, message: 'Could not reach the server. Check the internet connection and try again.' }
  applyEpoch(epoch)
  return { ok: true, message: 'Fresh start published. Every device clears its old orders, shifts, timecards and audit entries as it syncs.' }
}

// ---------------------------------------------------------------------------
// Server sign-in (supabase/migrations/20261028_staff_security.sql)
// ---------------------------------------------------------------------------

/**
 * Writes. Once the shop's database checks PINs itself, the settings table is
 * read-only to the public key: documents and records go through a function
 * that checks this device is paired. An unpaired device keeps its changes
 * queued until a manager pairs it.
 */
async function putRows(rows: KvRow[]): Promise<boolean> {
  if (!backend) return false
  if (!isServerAuth()) return backend.putKv(rows)
  const token = getDeviceToken()
  if (!token || !backend.rpc) return false
  const res = await backend.rpc('jsp_sync_put', {
    p_device: token,
    p_rows: rows.map((r) => ({ store_id: r.key, settings: r.value, updated_at: r.updatedAt })),
  })
  await noteDenied(res)
  return res.ok && res.data === true
}

/**
 * Reads. Public documents come straight from the table; private ones only to a
 * paired device. `checked` asks for public ones the same way as private ones.
 */
async function listRows(prefix: string, opts?: { limit?: number; since?: string; checked?: boolean }): Promise<KvRow[] | null> {
  if (!backend) return null
  if (!isServerAuth() || (prefix.startsWith(DOC_PREFIX) && !opts?.checked)) return backend.listKv(prefix, opts)
  const token = getDeviceToken()
  if (!token || !backend.rpc) return []
  const res = await backend.rpc('jsp_sync_list', { p_device: token, p_prefix: prefix, p_since: opts?.since ?? null, p_limit: opts?.limit ?? null })
  await noteDenied(res)
  if (!res.ok || !Array.isArray(res.data)) return null
  return (res.data as { store_id: string; settings: unknown; updated_at: string }[]).map((r) => ({
    key: r.store_id,
    value: r.settings,
    updatedAt: r.updated_at,
  }))
}

let lastDeniedCheck = 0

/**
 * The server refused this device. If a manager unpaired it, close it: forget the
 * pairing, so the open screen goes back to "Pair this device" instead of showing
 * the last orders for ever. A refusal can have other reasons, so ask first.
 */
async function noteDenied(res: RpcResult): Promise<void> {
  if (res.ok || res.kind !== 'denied' || !getDeviceToken()) return
  if (Math.abs(Date.now() - lastDeniedCheck) < 60_000) return
  lastDeniedCheck = Date.now()
  await checkStillPaired()
}

async function checkStillPaired(): Promise<void> {
  const token = getDeviceToken()
  if (!token || !backend?.rpc) return
  const dev = await backend.rpc('jsp_device_status', { p_device: token })
  if (dev.ok && (dev.data as { paired?: boolean } | null)?.paired === false && getDeviceToken() === token) clearDevicePairing()
}

/** Stores that hold customers' or staff details which must not stay on an unpaired device. */
const unpairedHandlers = new Set<() => void>()

export function registerUnpairedHandler(fn: () => void) {
  unpairedHandlers.add(fn)
}

let wasPaired = Boolean(getDeviceToken())
subscribeServerAuth(() => {
  const paired = Boolean(getDeviceToken())
  const lost = wasPaired && !paired
  wasPaired = paired
  if (!lost) return
  // Never throw away sales that only exist here; a manager has to pair it again for those.
  const unsent = pendingOrderIds().size > 0 || readJSON<string[]>(RECORD_OUTBOX_KEY, []).length > 0
  if (!unsent && !localStorage.getItem('just_spuds_till_active_shift_v1')) {
    unpairedHandlers.forEach((fn) => fn())
    localStorage.removeItem('just_spuds_offline_pins_v1')
  }
  setStatus({})
})

let resolveBackendReady: () => void = () => {}
const backendReady = new Promise<void>((resolve) => {
  resolveBackendReady = resolve
})

/**
 * Call a database function. Waits briefly for the Supabase client, which loads
 * as its own chunk just after the first render.
 */
export async function callServer(fn: string, args: Record<string, unknown>): Promise<RpcResult> {
  if (!backend && !startedWithoutBackend && isSupabaseConfigured) {
    await Promise.race([backendReady, new Promise((resolve) => setTimeout(resolve, 8000))])
  }
  if (!backend) {
    return isCloudSyncConfigured()
      ? { ok: false, kind: 'network', message: 'Not connected to the shop server yet.' }
      : { ok: false, kind: 'missing', message: 'No shop server is configured.' }
  }
  if (!backend.rpc) return { ok: false, kind: 'missing', message: 'This server has no sign-in functions.' }
  return backend.rpc(fn, args)
}

/**
 * Does the shop's database check PINs itself? And is this device still paired
 * (a manager may have unpaired it from another device)?
 */
export async function refreshServerAuth(): Promise<void> {
  if (!backend) return
  if (!backend.rpc) {
    setServerAuthMode('legacy')
    return
  }
  const hadOrders = isOrdersServer()
  const res = await backend.rpc('jsp_auth_status', {})
  const features = res.ok ? (res.data as { enabled?: boolean; orders?: boolean } | null) : null
  if (features?.enabled) setServerAuthMode('server')
  else if (!res.ok && res.kind === 'missing') setServerAuthMode('legacy')
  if (features?.orders) setOrdersServer()
  // Orders just moved behind the server: listen for pings instead of table changes.
  if (!hadOrders && isOrdersServer() && started) resubscribe()
  if (isServerAuth()) await checkStillPaired()
}

// ---------------------------------------------------------------------------
// Scheduling
// ---------------------------------------------------------------------------

let backend: RemoteBackend | null = null
let started = false
let flushTimer: ReturnType<typeof setTimeout> | null = null
let pollTimer: ReturnType<typeof setInterval> | null = null
let unsubscribeRealtime: (() => void) | null = null
let subscribedOrderIds: string[] = []
let useTimers = true
let tick = 0
let flushing: Promise<boolean> | null = null

function scheduleFlush(delay = 400) {
  if (!started || !useTimers) return
  if (flushTimer) clearTimeout(flushTimer)
  flushTimer = setTimeout(() => {
    flushTimer = null
    void flushAll()
  }, delay)
}

/** Something changed while an upload was running, so that upload does not carry it. */
let flushAgain = false

async function flushAll(withDocs = true): Promise<boolean> {
  if (!backend) return false
  if (flushing) {
    flushAgain = true
    return flushing
  }
  flushing = (async () => {
    const results = await Promise.all([flushOrders(), flushStock(), flushRecords(), withDocs ? flushDocs() : true])
    return results.every(Boolean)
  })()
  try {
    const ok = await flushing
    setStatus(ok ? {} : offlineStatus())
    return ok
  } finally {
    flushing = null
    if (flushAgain) {
      flushAgain = false
      scheduleFlush(50)
    }
  }
}

/** Push sales, stock and records, then pull, then push documents. Resolves true when the server answered every call. */
export async function syncNow(opts: { fullOrders?: boolean } = {}): Promise<boolean> {
  if (!backend) return false
  // Every few minutes a device still on the old sign-in asks again, so running
  // the migration switches open tills over without a reload.
  if ((!isServerAuth() || !isOrdersServer()) && tick > 0 && tick % 15 === 0) await refreshServerAuth()
  // Documents wait for the pull: a newer menu on the server beats what this
  // device changed before it went offline.
  const pushed = await flushAll(false)
  const staff = isStaffDevice()
  tick += 1
  const pulls = await Promise.all([
    pullDocs(),
    opts.fullOrders || tick % 2 === 1 ? pullStock() : Promise.resolve(true),
    pullOrders(Boolean(opts.fullOrders)),
    staff && (opts.fullOrders || tick % 3 === 1) ? pullRecords() : Promise.resolve(true),
  ])
  // Documents, and anything the pull queued. (An upload already running left the documents out.)
  if (flushing) await flushing.catch(() => false)
  const finished = countPending() > 0 ? await flushAll() : true
  const ok = pushed && pulls.every(Boolean) && finished
  setStatus(ok ? { state: 'synced', lastSyncAt: new Date().toISOString(), lastError: undefined } : offlineStatus())
  return ok
}

const pingedOrders = new Set<string>()
let pingTimer: ReturnType<typeof setTimeout> | null = null

/** Several pings in a burst (a rush, or one order's status moving twice) become one fetch. */
function queueOrderPing(id: string) {
  pingedOrders.add(id)
  if (pingTimer) return
  pingTimer = setTimeout(() => {
    pingTimer = null
    const ids = [...pingedOrders]
    pingedOrders.clear()
    void pullOrdersByIds(ids)
  }, 250)
}

function resubscribe() {
  if (!backend) return
  unsubscribeRealtime?.()
  const staff = isStaffDevice()
  subscribedOrderIds = staff ? [] : orderSpec?.customerIds() || []
  unsubscribeRealtime = backend.subscribe(
    {
      // Realtime cannot filter by key prefix, so a subscriber receives every
      // row — audit entries and timecards included. Only staff devices
      // subscribe; customer browsers pick up menu/settings changes by polling.
      kv: staff
        ? (row) => {
            if (row.key.startsWith(RECORD_PREFIX)) applyRecordRow(row)
            else applyDocRow(row)
          }
        : undefined,
      stock: (row) => applyStockRows([row]),
      order: (o) => applyRemoteOrders([o]),
      // Server-owned orders: we are told an order changed and fetch it properly.
      orderPing: isOrdersServer()
        ? (id) => {
            if (staff || subscribedOrderIds.includes(id) || orderSpec?.customerIds().includes(id)) queueOrderPing(id)
          }
        : undefined,
    },
    staff ? 'all' : subscribedOrderIds.length ? subscribedOrderIds : null,
  )
}

export interface StartOptions {
  backend: RemoteBackend | null
  /** Tests drive syncNow() by hand. */
  timers?: boolean
}

let startedWithoutBackend = false

/** The sync file could not be loaded yet and is being tried again (main.tsx). */
export function noteBackendLoading() {
  if (backend || startedWithoutBackend) return
  setStatus({ state: 'offline', lastError: 'Connecting to the shop server. Sales are saved on this device and upload automatically.' })
}

export async function startCloudSync(opts: StartOptions): Promise<void> {
  stopCloudSync()
  backend = opts.backend
  useTimers = opts.timers !== false
  startedWithoutBackend = !backend
  if (!backend) {
    setStatus({ state: 'off' })
    return
  }
  started = true
  resolveBackendReady()
  setStatus({ state: 'connecting' })
  // Before the first call: if the line hangs on it, polling still goes ahead.
  if (useTimers && typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    pollTimer = setInterval(() => {
      // A background customer tab has nothing to show; staff screens keep polling
      // as the backstop for realtime (a kitchen tablet may sit behind another app).
      if (!isStaffDevice() && typeof document !== 'undefined' && document.visibilityState === 'hidden') return
      void syncNow()
    }, POLL_MS)
    window.addEventListener('online', onOnline)
    document.addEventListener?.('visibilitychange', onVisible)
  }
  await refreshServerAuth()
  resubscribe()
  await syncNow({ fullOrders: true })
}

export function stopCloudSync() {
  started = false
  if (flushTimer) clearTimeout(flushTimer)
  if (pollTimer) clearInterval(pollTimer)
  flushTimer = null
  pollTimer = null
  unsubscribeRealtime?.()
  unsubscribeRealtime = null
  if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
    window.removeEventListener('online', onOnline)
    document.removeEventListener?.('visibilitychange', onVisible)
  }
}

function onOnline() {
  void syncNow()
}

function onVisible() {
  if (typeof document !== 'undefined' && document.visibilityState === 'visible') void syncNow()
}

/**
 * True once a backend is running — or, before start-up finishes, whenever
 * Supabase is configured for this build. Answering "no" during the first
 * second would let a fresh browser accept the published starter PINs.
 */
export function isCloudSyncConfigured(): boolean {
  if (backend !== null) return true
  return !startedWithoutBackend && isSupabaseConfigured
}
