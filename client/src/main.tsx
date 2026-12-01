import { QueryClient, QueryClientProvider, MutationCache } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router/dom';
import { ConfirmProvider } from './context/ConfirmContext';
import { ToastProvider } from './context/ToastContext';
import './index.css';
import { reloadForNewBuild, router } from './routes';
import { ApiError, api } from './services/api';
import type { SiteConfig } from './types';
import { setCloudName } from './utils/images';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
      // Retry network blips and 5xx (cold starts) but never 4xx.
      retry: (count, err) => count < 2 && (!(err instanceof ApiError) || err.status === 0 || err.status >= 500),
      retryDelay: (n) => Math.min(1000 * 2 ** n, 8000),
    },
    mutations: { retry: false },
  },
  mutationCache: new MutationCache(),
});

// Site config embedded in the HTML by the edge (see functions/_middleware.js):
// the first render already shows the real copy, so nothing shifts afterwards.
try {
  const embedded = document.getElementById('bf-config')?.textContent;
  if (embedded) {
    const cfg = JSON.parse(embedded) as SiteConfig;
    queryClient.setQueryData(['config'], cfg);
    setCloudName(cfg.cloudinaryCloud);
  }
} catch {
  /* fall back to fetching it */
}

// The first page's own data, embedded in the HTML by the server (product pages):
// shown at once with no extra round trip, then refreshed quietly in the
// background (updatedAt 0 = stale), which also fills in per-user parts.
try {
  const embedded = document.getElementById('bf-data')?.textContent;
  if (embedded) {
    const { key, data } = JSON.parse(embedded) as { key: unknown[]; data: unknown };
    queryClient.setQueryData(key, data, { updatedAt: 0 });
  }
} catch {
  /* fall back to fetching it */
}

// Learn the Cloudinary account once so image URLs can be resized.
void queryClient
  .fetchQuery({ queryKey: ['config'], queryFn: () => api<SiteConfig>('/api/config'), staleTime: 5 * 60_000 })
  .then((cfg) => {
    setCloudName(cfg.cloudinaryCloud);
    if (cfg.cfBeaconToken && !document.querySelector('script[data-cf-beacon]')) {
      // Cloudflare Web Analytics: cookieless, deferred, opt-in via env.
      const s = document.createElement('script');
      s.defer = true;
      s.src = 'https://static.cloudflareinsights.com/beacon.min.js';
      s.dataset.cfBeacon = JSON.stringify({ token: cfg.cfBeaconToken });
      document.body.appendChild(s);
    }
  })
  .catch(() => undefined);

// Vite's own signal that a preloaded file of the old build is gone.
window.addEventListener('vite:preloadError', (event) => {
  if (reloadForNewBuild()) event.preventDefault();
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <ConfirmProvider>
          <RouterProvider router={router} />
        </ConfirmProvider>
      </ToastProvider>
    </QueryClientProvider>
  </StrictMode>,
);
