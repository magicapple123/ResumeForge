/* ResumeForge browser preview service worker.
 * Generated from frontend/scripts/browser-sw.template.js by build-browser-sw.mjs.
 * Do not edit dist sw.js by hand.
 */
"use strict";

const SW_BUILD = __SW_BUILD__;

const CACHE_PREFIX = SW_BUILD.cachePrefix;
const CACHE_NAME = SW_BUILD.cacheName;
const BASE_PATH = SW_BUILD.base;
const NAVIGATION_FALLBACK = SW_BUILD.navigationFallback;
const PRECACHE_URLS = SW_BUILD.precacheUrls;
const SW_VERSION_INFO = Object.freeze({
  version: SW_BUILD.version,
  commit: SW_BUILD.commit,
  builtAt: SW_BUILD.builtAt,
  cacheName: CACHE_NAME,
  base: BASE_PATH,
});

// Requests whose path contains one of these exact segments are never read from or written to Cache Storage.
const FORBIDDEN_SEGMENTS = new Set([
  "api",
  "auth",
  "login",
  "logout",
  "oauth",
  "token",
  "tokens",
  "secret",
  "secrets",
  "backup",
  "backups",
  "export",
  "exports",
  "download",
  "downloads",
  "upload",
  "uploads",
]);
const STATIC_ASSET_EXTENSIONS = /\.(?:js|css|wasm|woff2?|ttf|otf|png|jpe?g|svg|webp|ico)$/i;

function isForbiddenPathname(pathname) {
  const segments = pathname.toLowerCase().split("/").filter(Boolean);
  return segments.some((segment) => FORBIDDEN_SEGMENTS.has(segment));
}

function isWithinScope(pathname) {
  if (BASE_PATH === "/") return pathname.startsWith("/");
  const scopeRoot = BASE_PATH.slice(0, -1);
  return pathname === scopeRoot || pathname.startsWith(BASE_PATH);
}

function isStaticAssetPathname(pathname) {
  if (!isWithinScope(pathname) || isForbiddenPathname(pathname)) return false;
  if (!pathname.startsWith(BASE_PATH)) return false;
  const relative = pathname.slice(BASE_PATH.length);
  if (!relative) return false;
  if (
    relative === "browser/browser-version.json" ||
    relative === "browser/manifest.webmanifest" ||
    relative === "browser/empty-v7.db"
  )
    return true;
  if (/^browser\/icons\/[A-Za-z0-9._-]+\.png$/i.test(relative)) return true;
  if (/^(?:resumeforge-icon(?:-[\w-]+)?|apple-touch-icon(?:-[\w-]+)?)\.png$/i.test(relative))
    return true;
  // Lazy OCR assets are cached only after the user actually runs job-screenshot recognition.
  if (relative.startsWith("ocr/") && /\.(?:js|wasm|gz)$/i.test(relative)) return true;
  return relative.startsWith("assets/") && STATIC_ASSET_EXTENSIONS.test(relative);
}

async function broadcast(payload) {
  const windowClients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  for (const client of windowClients) {
    try {
      client.postMessage(payload);
    } catch (error) {
      // A closed tab must not stop delivery to the remaining windows.
    }
  }
}

async function postVersionTo(source) {
  const message = { type: "SW_VERSION", version: SW_VERSION_INFO };
  if (source && typeof source.postMessage === "function") {
    source.postMessage(message);
    return;
  }
  await broadcast(message);
}

async function handleNavigation(request) {
  let response = null;
  try {
    // Network-first: prefer fresh HTML; fall back to the cached app shell when offline or when a static host returns 404 for a deep link.
    response = await fetch(request, { cache: "no-store" });
  } catch (error) {
    response = null;
  }
  if (response && response.ok) return response;
  try {
    const cache = await caches.open(CACHE_NAME);
    const fallback = await cache.match(NAVIGATION_FALLBACK, { ignoreVary: true });
    if (fallback) return fallback;
  } catch (error) {
    // Cache Storage unavailable: return the network response/error below.
  }
  return response || Response.error();
}

async function handleStatic(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request, { ignoreSearch: true, ignoreVary: true });
  if (cached) return cached;
  const response = await fetch(request);
  // Only successful same-origin basic responses enter Cache Storage; opaque/cors/error responses never do.
  if (response && response.ok && response.type === "basic") {
    try {
      await cache.put(request, response.clone());
    } catch (error) {
      // Quota or storage failures must not break the network response.
    }
  }
  return response;
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      const requests = PRECACHE_URLS.map((url) => new Request(url, { cache: "reload" }));
      await cache.addAll(requests);
    })(),
  );
  // A new worker stays waiting until the page confirms SKIP_WAITING; never activates on its own.
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      const stale = keys.filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME);
      await Promise.all(stale.map((key) => caches.delete(key)));
      await self.clients.claim();
      await broadcast({ type: "SW_ACTIVATED", version: SW_VERSION_INFO });
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (!request || request.method !== "GET") return;
  let url;
  try {
    url = new URL(request.url);
  } catch (error) {
    return;
  }
  // Never intercept cross-origin requests, API calls, backups/downloads or credential endpoints.
  if (url.origin !== self.location.origin) return;
  if (isForbiddenPathname(url.pathname)) return;
  if (request.mode === "navigate") {
    if (!isWithinScope(url.pathname)) return;
    event.respondWith(handleNavigation(request));
    return;
  }
  if (!isStaticAssetPathname(url.pathname)) return;
  event.respondWith(handleStatic(request));
});

self.addEventListener("message", (event) => {
  const data = event && event.data;
  if (!data || typeof data !== "object") return;
  if (data.type === "SKIP_WAITING") {
    event.waitUntil(self.skipWaiting());
    return;
  }
  if (data.type === "GET_VERSION") {
    event.waitUntil(postVersionTo(event.source));
  }
});
