/**
 * WHEN THE BROWSER'S STORAGE IS FULL
 * ----------------------------------
 * Everything on a till lives in localStorage, which holds about 5 million
 * characters. Stores that keep history register here how to drop the part that
 * is already on the server; a write that does not fit asks them to, then tries
 * again. A write that still fails says so, and staff screens show a warning.
 */

/** Level 0 drops what nobody will miss on this device, level 1 as much as is safe. */
type SpaceSaver = (level: number) => void

const LEVELS = 2
const savers = new Set<SpaceSaver>()
const failedKeys = new Set<string>()
const listeners = new Set<(full: boolean) => void>()

export function registerSpaceSaver(fn: SpaceSaver) {
  savers.add(fn)
}

export function makeRoom(level: number) {
  savers.forEach((fn) => {
    try {
      fn(level)
    } catch (err) {
      console.warn('[storage] could not free space', err)
    }
  })
}

/** Remember whether the last write of this key fitted. */
export function noteWrite(key: string, fitted: boolean) {
  const was = failedKeys.size > 0
  if (fitted) failedKeys.delete(key)
  else failedKeys.add(key)
  const is = failedKeys.size > 0
  if (was !== is) listeners.forEach((fn) => fn(is))
}

/** Writes a value, freeing old history if it does not fit. False = it is not stored. */
export function setItemMakingRoom(key: string, value: string): boolean {
  for (let level = 0; level <= LEVELS; level++) {
    try {
      localStorage.setItem(key, value)
      noteWrite(key, true)
      return true
    } catch (err) {
      if (level === LEVELS) console.error(`[storage] "${key}" could not be saved`, err)
      else makeRoom(level)
    }
  }
  noteWrite(key, false)
  return false
}

/** True while something on this device could not be saved. */
export function isStorageFull(): boolean {
  return failedKeys.size > 0
}

/** For a warning on staff screens. Calls back straight away with the current state. */
export function subscribeStorageFull(fn: (full: boolean) => void): () => void {
  listeners.add(fn)
  fn(isStorageFull())
  return () => listeners.delete(fn)
}
