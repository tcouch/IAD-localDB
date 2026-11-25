import React from 'react'
import ReactDOM from 'react-dom/client'
import { RouterProvider } from '@tanstack/react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { router } from './router'
import { preload } from './db/client'

// Start downloading/opening the SQLite database straight away, in parallel
// with React rendering.
preload()

// The database is immutable for the lifetime of the page (a new version
// arrives via the service worker update prompt), so never refetch.
const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: Infinity, gcTime: 5 * 60 * 1000, retry: false } },
})

// Import global styles
import './index.css'

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </React.StrictMode>,
) 