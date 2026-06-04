const CACHE_PREFIX = "indieground-";

const clearIndiegroundCaches = async () => {
  if (!("caches" in window)) {
    return;
  }

  const keys = await window.caches.keys();
  await Promise.all(keys.filter((key) => key.startsWith(CACHE_PREFIX)).map((key) => window.caches.delete(key)));
};

export const registerServiceWorker = async () => {
  if (!("serviceWorker" in navigator)) {
    return;
  }

  if (!import.meta.env.PROD) {
    try {
      const registrations = await navigator.serviceWorker.getRegistrations();
      await Promise.all(registrations.map((registration) => registration.unregister()));
      await clearIndiegroundCaches();
    } catch (error) {
      console.error("Failed to clean up development service workers", error);
    }

    return;
  }

  try {
    await navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" });
  } catch (error) {
    console.error("Failed to register service worker", error);
  }
};
