// Prospect Scrap — minimal service worker scaffold.
// NOTE: This is intentionally a pass-through SW. No caching, no offline queue,
// no IndexedDB. Follow-up work will add a proper caching strategy and an
// offline request queue for prospect submissions.

self.addEventListener('install', (event) => {
  console.log('[sw] install');
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  console.log('[sw] activate');
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  // Pass-through: do not intercept. Follow-up agent will add caching here.
  return;
});
