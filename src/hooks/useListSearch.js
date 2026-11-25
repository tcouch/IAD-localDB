import { useEffect, useState } from 'react'
import { useQuery, keepPreviousData } from '@tanstack/react-query'
import { getCounts } from '../db/queries'

export function useDebounced(value, ms = 150) {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), ms)
    return () => clearTimeout(t)
  }, [value, ms])
  return debounced
}

/**
 * Runs a list/search query against the SQLite worker.
 * `fn(q, ...args)` must resolve to { rows, correctedQuery, ms }.
 * Previous results stay on screen while the next query runs, so typing
 * doesn't flash the loading spinner.
 */
export function useListSearch(name, fn, q, ...args) {
  const debouncedQ = useDebounced(q)
  const query = useQuery({
    queryKey: [name, debouncedQ, ...args],
    queryFn: () => fn(debouncedQ, ...args),
    placeholderData: keepPreviousData,
  })
  const { data: counts } = useQuery({ queryKey: ['counts'], queryFn: getCounts })
  return {
    rows: query.data?.rows ?? [],
    correctedQuery: query.data?.correctedQuery ?? null,
    ms: query.data?.ms ?? null,
    total: counts?.[name] ?? null,
    isLoading: query.isPending,
    isFetching: query.isFetching,
  }
}
