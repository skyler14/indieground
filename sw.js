const CACHE_PREFIX = "indieground-";
const SHELL_CACHE = `${CACHE_PREFIX}shell-v3`;
const ASSET_CACHE = `${CACHE_PREFIX}assets-v3`;
const APP_ROOT = new URL("./", self.registration.scope).pathname;
const APP_SHELL = [
  APP_ROOT,
  new URL("manifest.webmanifest", self.registration.scope).pathname,
  new URL("icons/icon.svg", self.registration.scope).pathname,
  new URL("icons/maskable.svg", self.registration.scope).pathname,
];
const DEV_HOSTS = new Set(["localhost", "127.0.0.1"]);

const isDevelopmentHost = DEV_HOSTS.has(self.location.hostname);

const clearIndiegroundCaches = async () => {
  const keys = await caches.keys();
  await Promise.all(keys.filter((key) => key.startsWith(CACHE_PREFIX)).map((key) => caches.delete(key)));
};

if (isDevelopmentHost) {
  self.addEventListener("install", () => {
    self.skipWaiting();
  });

  self.addEventListener("activate", (event) => {
    event.waitUntil(
      (async () => {
        await clearIndiegroundCaches();
        await self.registration.unregister();

        const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
        await Promise.all(clients.map((client) => client.navigate(client.url)));
      })(),
    );
  });
} else {
  self.addEventListener("install", (event) => {
    event.waitUntil(caches.open(SHELL_CACHE).then((cache) => cache.addAll(APP_SHELL)));
    self.skipWaiting();
  });

  self.addEventListener("activate", (event) => {
    event.waitUntil(
      caches.keys().then((keys) =>
        Promise.all(
          keys
            .filter((key) => ![SHELL_CACHE, ASSET_CACHE].includes(key))
            .map((key) => caches.delete(key)),
        ),
      ),
    );
    self.clients.claim();
  });

  self.addEventListener("fetch", (event) => {
    const { request } = event;

    if (request.method !== "GET") {
      return;
    }

    if (request.mode === "navigate") {
      event.respondWith(
        fetch(request).catch(async () => {
          const cache = await caches.open(SHELL_CACHE);
          return cache.match(APP_ROOT) || Response.error();
        }),
      );
      return;
    }

    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then(async (response) => {
            if (!response.ok || !request.url.startsWith(self.location.origin)) {
              return response;
            }

            const cache = await caches.open(ASSET_CACHE);
            cache.put(request, response.clone());
            return response;
          }),
      ),
    );
  });
}
