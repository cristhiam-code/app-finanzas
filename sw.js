// SERVICE WORKER: almacena solo la estructura estática de la app, nunca datos financieros.
const CACHE_NAME = "nucleo-shell-v49";
const APP_SHELL = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./css/styles.css",
  "./css/liquid-glass.css",
  "./js/shared/config.js",
  "./js/shared/utils.js",
  "./js/shared/calculator.js",
  "./js/shared/version.js",
  "./js/core/state.js",
  "./js/core/finance.js",
  "./js/core/credit-engine.js",
  "./js/core/calculations.js",
  "./js/data/local-storage.js",
  "./js/data/offline-store.js",
  "./js/data/write-lock.js",
  "./js/data/session-cleanup.js",
  "./js/data/supabase.js",
  "./js/features/debt-simulator.js",
  "./js/features/profile-avatar.js",
  "./js/features/credits.js",
  "./js/features/agreement-simulator.js",
  "./js/features/help-center.js",
  "./css/agreement-simulator.css",
  "./js/features/restore-support.js",
  "./js/features/data-transfer.js",
  "./js/features/monthly-plan.js",
  "./js/features/payment-reminders.js",
  "./js/features/reports.js",
  "./js/ui/theme.js",
  "./js/ui/modal.js",
  "./js/ui/movement-forms.js",
  "./js/ui/actions.js",
  "./js/ui/navigation.js",
  "./js/ui/settings.js",
  "./js/ui/panels.js",
  "./js/ui/notifications.js",
  "./js/ui/confirm.js",
  "./js/ui/views.js",
  "./js/app/admin.js",
  "./js/app/auth.js",
  "./js/app/consent.js",
  "./js/app/main.js",
  "./icons/apple-touch-icon.png",
  "./icons/icon-192.png",
  "./icons/icon-512.png"
];
const NAVIGATION_NETWORK_TIMEOUT_MS = 1200;
const SUPABASE_LIB_URL = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.117.2";

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(async cache => {
        // Descarga los recursos ignorando la caché HTTP del navegador para que
        // una instalación nueva no vuelva a precargar archivos estáticos antiguos.
        await Promise.all(APP_SHELL.map(async path => {
          const assetUrl = new URL(path, self.registration.scope).href;
          const request = new Request(assetUrl, { cache: "reload" });
          const response = await fetch(request);
          if (!response.ok) {
            throw new Error(`No se pudo precargar ${path}: HTTP ${response.status}`);
          }
          await cache.put(request, response);
        }));
        // La librería de Supabase también debe quedar disponible para abrir una sesión ya existente offline.
        try { await cache.add(SUPABASE_LIB_URL); }
        catch (error) { console.warn("No se pudo precargar la librería de Supabase:", error); }
      })
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET") return;

  if (request.url === SUPABASE_LIB_URL) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(SUPABASE_LIB_URL);
      if (cached) return cached;
      try {
        const response = await fetch(request);
        if (response.ok) {
          try { await cache.put(SUPABASE_LIB_URL, response.clone()); }
          catch (error) { console.warn("No se pudo guardar la librería de Supabase en caché:", error); }
        }
        return response;
      } catch (error) {
        return new Response("La librería de Supabase no está disponible sin conexión.", {
          status: 503,
          statusText: "Service Unavailable",
          headers: { "Content-Type": "text/plain; charset=utf-8" }
        });
      }
    })());
    return;
  }

  if (url.origin !== self.location.origin) return;

  // Nunca interceptar Auth, REST, Storage ni respuestas que puedan contener datos privados.
  if (/\/(auth|rest|storage|realtime)\/v1\//.test(url.pathname)) return;

  const isShellAsset = APP_SHELL.some(path => new URL(path, self.location.href).pathname === url.pathname);
  if (!isShellAsset) return;

  if (request.mode === "navigate") {
    const cachePromise = caches.open(CACHE_NAME);
    const indexUrl = new URL("./index.html", self.location.href).href;
    const network = fetch(request).then(async response => {
      if (response.ok) {
        // La URL de caché es siempre index.html, sin parámetros de navegación.
        try { await (await cachePromise).put(indexUrl, response.clone()); }
        catch (error) { console.warn("No se pudo actualizar index.html en caché:", error); }
      }
      return response;
    });
    // Extiende la vida del evento desde su fase síncrona; la red sigue en segundo plano.
    event.waitUntil(network.catch(() => {}));
    event.respondWith((async () => {
      const cache = await cachePromise;
      const cached = await cache.match(indexUrl);
      if (!cached) {
        try { return await network; }
        catch (error) {
          return new Response(
            "<!doctype html><html lang=\"es\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>NÚCLEO sin conexión</title><body><h1>Sin conexión</h1><p>No fue posible cargar NÚCLEO. Comprueba tu conexión e inténtalo de nuevo.</p></body></html>",
            { status: 503, statusText: "Service Unavailable", headers: { "Content-Type": "text/html; charset=utf-8" } }
          );
        }
      }
      const timeout = new Promise(resolve => setTimeout(() => resolve(null), NAVIGATION_NETWORK_TIMEOUT_MS));
      try {
        const winner = await Promise.race([network, timeout]);
        return winner && winner.ok ? winner : cached;
      } catch (error) {
        return cached;
      }
    })());
    return;
  }

  // Network-first para HTML/CSS/JS del App Shell: evita servir indefinidamente
  // una versión antigua cuando hay conexión. La caché sigue siendo respaldo offline.
  const updateCache = caches.open(CACHE_NAME);
  const network = fetch(request).then(async response => {
    if (response.ok) {
      try { await (await updateCache).put(request, response.clone()); }
      catch (error) { console.warn("No se pudo actualizar un recurso estático en caché:", url.pathname, error); }
    }
    return response;
  });
  // No bloquear la apertura si la red está lenta: tras 2,5 s se usa la copia local.
  const timeout = new Promise(resolve => setTimeout(() => resolve(null), 2500));
  event.waitUntil(network.catch(() => {}));
  event.respondWith((async () => {
    const cache = await updateCache;
    const cached = await cache.match(request, { ignoreSearch: true });
    try {
      const winner = await Promise.race([network, timeout]);
      if (winner && winner.ok) return winner;
      if (cached) return cached;
      if (winner) return winner;
      return new Response("Este recurso no está disponible sin conexión.", {
        status: 503,
        statusText: "Service Unavailable",
        headers: { "Content-Type": "text/plain; charset=utf-8" }
      });
    } catch (error) {
      if (cached) return cached;
      return new Response("Este recurso no está disponible sin conexión.", {
        status: 503,
        statusText: "Service Unavailable",
        headers: { "Content-Type": "text/plain; charset=utf-8" }
      });
    }
  })());
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true })
      .then(clients => clients.length ? clients[0].focus() : self.clients.openWindow("./"))
  );
});
