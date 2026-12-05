/* global VERSION, SHELL */
// Chomptron service worker. server.js serves this file at /sw.js with two lines prepended:
//   const VERSION = "<hash of the app shell files>";
//   const SHELL = [<the app shell URLs>];
// A deploy that changes any shell file changes VERSION, so sw.js changes byte-for-byte and
// installed apps pick up the new version on their next launch.

const SHELL_CACHE = `chomptron-shell-${VERSION}`;
const FONT_CACHE = "chomptron-fonts";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      // cache: "reload" skips the HTTP cache, so the new version never stores stale files
      .then((cache) =>
        cache.addAll(SHELL.map((url) => new Request(url, { cache: "reload" }))),
      )
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter(
              (key) =>
                key.startsWith("chomptron-shell-") && key !== SHELL_CACHE,
            )
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  // Recipe and plan calls (/api/*) and /mcp are POSTs: always the network, never cached.
  if (request.method !== "GET") return;
  const url = new URL(request.url);

  if (url.origin === self.location.origin) {
    if (url.pathname.startsWith("/api/") || url.pathname === "/mcp") return;
    // The page and its files come from one cached version, so a deploy never pairs new HTML
    // with old JS. Share links (/?…) open the cached page too. Anything not in the shell
    // (sitemap, health checks) goes to the network as usual.
    const key =
      request.mode === "navigate" && url.pathname === "/" ? "/" : request;
    event.respondWith(
      caches
        .match(key, { cacheName: SHELL_CACHE, ignoreSearch: true })
        .then((hit) => hit || fetch(request)),
    );
    return;
  }

  // Google Fonts: serve what's cached, refresh it in the background, so the app keeps its
  // look offline.
  if (
    url.hostname === "fonts.googleapis.com" ||
    url.hostname === "fonts.gstatic.com"
  ) {
    event.respondWith(
      caches.open(FONT_CACHE).then((cache) =>
        cache.match(request).then((hit) => {
          const fresh = fetch(request)
            .then((response) => {
              if (response.ok || response.type === "opaque")
                cache.put(request, response.clone());
              return response;
            })
            .catch(() => hit);
          return hit || fresh;
        }),
      ),
    );
  }
});
