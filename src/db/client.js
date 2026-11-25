// Main-thread side of the DB worker: a promise-based RPC plus a tiny
// observable status store for the loading indicator.
import { useSyncExternalStore } from 'react'

let worker = null
let nextId = 1
const pending = new Map()

let status = { state: 'idle', loaded: 0, total: 0, info: null, error: null }
const listeners = new Set()
const setStatus = (patch) => {
  status = { ...status, ...patch }
  listeners.forEach((l) => l())
}

function getWorker() {
  if (worker) return worker
  worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' })
  setStatus({ state: 'loading' })
  worker.onmessage = ({ data }) => {
    switch (data.type) {
      case 'progress':
        setStatus({ loaded: data.loaded, total: data.total })
        return
      case 'ready':
        setStatus({ state: 'ready', info: data.info })
        return
      case 'error':
        setStatus({ state: 'error', error: data.message })
        return
    }
    const p = pending.get(data.id)
    if (!p) return
    pending.delete(data.id)
    if (data.error) p.reject(new Error(data.error))
    else p.resolve({ result: data.result, ms: data.ms })
  }
  return worker
}

function call(op, args) {
  const w = getWorker()
  const id = nextId++
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject })
    w.postMessage({ id, op, args })
  })
}

/** Run arbitrary read-only SQL. Resolves to an array of row objects. */
export const query = async (sql, params = []) => (await call('query', { sql, params })).result

/** FTS5 search with typo fallback. Resolves to { rows, correctedQuery, ms }. */
export const search = async (table, q, filters = {}) => {
  const { result, ms } = await call('search', { table, q, filters })
  return { ...result, ms }
}

export const dbInfo = async () => (await call('info')).result

/** Start downloading/opening the DB as early as possible. */
export const preload = () => getWorker()

export function useDbStatus() {
  return useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => status,
  )
}
