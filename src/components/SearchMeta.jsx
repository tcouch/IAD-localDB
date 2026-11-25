// "N results in X ms" line under a list page's search box, plus a note when
// the typo fallback replaced the query.
export function SearchMeta({ count, ms, correctedQuery, searching }) {
  return (
    <div className="mt-3 text-sm text-gray-500 flex flex-wrap gap-x-4 gap-y-1">
      <span>
        {count.toLocaleString()} {count === 1 ? 'result' : 'results'}
        {ms != null && <> in {ms < 10 ? ms.toFixed(1) : Math.round(ms)} ms (SQLite)</>}
      </span>
      {searching && correctedQuery && (
        <span className="text-amber-700">
          No exact matches. Showing results for <em className="font-medium">{correctedQuery}</em>
        </span>
      )}
    </div>
  )
}
