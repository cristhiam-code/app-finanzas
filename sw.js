// SERVICE WORKER: almacena solo la estructura estática de la app, nunca datos financieros.
const CACHE_NAME = "nucleo-shell-v20";
const APP_SHELL = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./css/styles.css",
  "./js/shared/config.js",
  "./js/shared/utils.js",
  "./js/shared/version.js",
  "./js/core/state.js",
  "./js/core/finance.js",
  "./js/core/calculations.js",
  "./js/data/local-storage.js",
  "./js/data/offline-store.js",
  "./js/data/supabase.js",
  "./js/features/debt-simulator.js",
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
  "./js/ui/views.js",
  "./js/app/admin.js",
  "./js/app/auth.js",
  "./js/app/main.js",
  "./icons/apple-touch-icon.png",
  "./icons/icon-192.png",
  "./icons/icon-512.png"
];
const SUPABASE_LIB_URL = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.117.2";

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(async cache => {
        await cache.addAll(APP_SHELL);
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
    event.respondWith(caches.open(CACHE_NAME).then(async cache => {
      const cached = await cache.match(SUPABASE_LIB_URL);
      if (cached) return cached;
      const response = await fetch(request);
      if (response.ok) await cache.put(SUPABASE_LIB_URL, response.clone());
      return response;
    }));
    return;
  }
  if (url.origin !== self.location.origin) return;

  // Nunca interceptar Auth, REST, Storage ni respuestas que puedan contener datos privados.
  if (/\/(auth|rest|storage|realtime)\/v1\//.test(url.pathname)) return;

  const isShellAsset = APP_SHELL.some(path => new URL(path, self.location.href).pathname === url.pathname);
  if (!isShellAsset) return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).then(response => {
        const copy = response.clone();
        caches.open(CACHE_NAME).then(cache => cache.put("./index.html", copy));
        return response;
      }).catch(() => caches.match("./index.html"))
    );
    return;
  }

  event.respondWith(
    caches.match(request).then(cached => {
      if (cached) return cached;
      return fetch(request).then(response => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(request, copy));
        }
        return response;
      });
    })
  );
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true })
      .then(clients => clients.length ? clients[0].focus() : self.clients.openWindow("./"))
  );
});