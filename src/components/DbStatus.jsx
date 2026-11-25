// Header pill: database load progress, offline readiness and the
// service-worker "update available" prompt.
import { useRegisterSW } from 'virtual:pwa-register/react'
import { useDbStatus } from '../db/client'

const mb = (n) => `${(n / 1024 / 1024).toFixed(1)} MB`

const pill = 'inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium'

export function DbStatus() {
  const db = useDbStatus()
  const {
    offlineReady: [offlineReady],
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW()

  if (needRefresh) {
    return (
      <button
        type="button"
        onClick={() => updateServiceWorker(true)}
        className={`${pill} bg-amber-100 text-amber-800 hover:bg-amber-200`}
      >
        Update available: reload
      </button>
    )
  }

  if (db.state === 'error') {
    return <span className={`${pill} bg-red-100 text-red-800`} title={db.error}>Database failed to load</span>
  }

  if (db.state !== 'ready') {
    const pct = db.total ? Math.min(100, Math.round((db.loaded / db.total) * 100)) : null
    return (
      <span className={`${pill} bg-gray-100 text-gray-700`} role="status">
        <span className="h-2 w-2 rounded-full bg-gray-400 animate-pulse" />
        Loading database{pct != null ? ` ${pct}%` : '…'}
      </span>
    )
  }

  const { info } = db
  const controlled = typeof navigator !== 'undefined' && !!navigator.serviceWorker?.controller
  const offline = offlineReady || controlled
  const title = [
    `SQLite ${info.sqliteVersion}`,
    `Database ${mb(info.dbBytes)} (${mb(info.downloadBytes)} download)`,
    `Opened in ${info.loadMs} ms`,
    `Data version ${info.version}`,
  ].join('\n')

  return (
    <span className={`${pill} ${offline ? 'bg-green-100 text-green-800' : 'bg-primary-50 text-primary-700'}`} title={title}>
      <span className={`h-2 w-2 rounded-full ${offline ? 'bg-green-500' : 'bg-primary-500'}`} />
      {offline ? 'Offline ready' : 'Database ready'}
    </span>
  )
}
