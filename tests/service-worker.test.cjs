const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

function harness({ cached = null, fetchImpl = () => Promise.resolve(new Response("network")) } = {}) {
  const listeners = {};
  const timers = [];
  const entries = new Map();
  const cache = {
    match: async key => entries.get(typeof key === "string" ? key : key.url) || null,
    put: async (key, response) => entries.set(key, response.clone()),
    addAll: async () => {},
    add: async () => {},
  };
  const caches = {
    open: async () => cache,
    keys: async () => ["nucleo-shell-v41"],
    delete: async () => true,
  };
  const location = { href: "https://nucleo.test/app/index.html", origin: "https://nucleo.test" };
  const self = { location, addEventListener: (name, cb) => listeners[name] = cb, skipWaiting: async () => {}, clients: { claim: async () => {}, matchAll: async () => [], openWindow: async () => {} } };
  const context = {
    self, caches, fetch: fetchImpl, Response, URL, console,
    setTimeout: (callback, delay) => { timers.push({ callback, delay }); return timers.length; },
  };
  vm.runInNewContext(fs.readFileSync("sw.js", "utf8"), context);
  const indexUrl = new URL("./index.html", location.href).href;
  if (cached) entries.set(indexUrl, cached);
  function dispatch(request) {
    let responsePromise, waitPromise;
    const event = { request, respondWith: promise => responsePromise = promise, waitUntil: promise => waitPromise = promise };
    listeners.fetch(event);
    return { responsePromise, waitPromise, timers, entries, indexUrl, get intercepted() { return responsePromise !== undefined; }, fireTimer: () => timers.forEach(t => t.callback()) };
  }
  async function waitForTimer() {
    for (let attempt = 0; attempt < 50; attempt++) {
      if (timers.length > 0) return;
      await new Promise(resolve => setImmediate(resolve));
    }
    throw new Error("El Service Worker no registró el temporizador de navegación");
  }
  return { dispatch, entries, timers, indexUrl, waitForTimer };
}
const cachedPage = () => new Response("<main>shell-cache</main>", { status: 200 });
const request = () => ({ url: "https://nucleo.test/app/index.html", method: "GET", mode: "navigate" });

test("shell cache: una navegación lenta devuelve la copia al vencer 1200 ms", async () => {
  let resolveNetwork;
  const h = harness({ cached: cachedPage(), fetchImpl: () => new Promise(resolve => resolveNetwork = resolve) });
  const d = h.dispatch(request());
  await h.waitForTimer();
  d.fireTimer();
  const response = await d.responsePromise;
  assert.match(await response.text(), /shell-cache/);
  resolveNetwork(new Response("<main>network-new</main>"));
  await d.waitPromise;
  assert.match(await (await h.entries.get(h.indexUrl).clone()).text(), /network-new/);
});

test("shell cache: red rápida OK prevalece y actualiza index.html", async () => {
  const h = harness({ cached: cachedPage(), fetchImpl: async () => new Response("<main>fresh</main>") });
  const d = h.dispatch(request());
  const response = await d.responsePromise;
  assert.match(await response.text(), /fresh/);
  await d.waitPromise;
  assert.match(await h.entries.get(h.indexUrl).text(), /fresh/);
});

test("shell cache: fallo de red devuelve copia guardada", async () => {
  const h = harness({ cached: cachedPage(), fetchImpl: async () => { throw Error("offline"); } });
  const d = h.dispatch(request());
  assert.match(await (await d.responsePromise).text(), /shell-cache/);
  await d.waitPromise;
});

test("shell cache: respuesta HTTP 5xx devuelve copia guardada", async () => {
  const h = harness({ cached: cachedPage(), fetchImpl: async () => new Response("error", { status: 503 }) });
  const d = h.dispatch(request());
  assert.match(await (await d.responsePromise).text(), /shell-cache/);
  await d.waitPromise;
});

test("sin copia: navegación espera a que la red lenta responda", async () => {
  let resolveNetwork, settled = false;
  const h = harness({ fetchImpl: () => new Promise(resolve => resolveNetwork = resolve) });
  const d = h.dispatch(request());
  d.responsePromise.then(() => settled = true);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(settled, false);
  resolveNetwork(new Response("<main>first-network</main>"));
  assert.match(await (await d.responsePromise).text(), /first-network/);
});

test("sin copia: fallo de red conserva la página sin conexión status 503", async () => {
  const h = harness({ fetchImpl: async () => { throw Error("offline"); } });
  const d = h.dispatch(request());
  const response = await d.responsePromise;
  assert.equal(response.status, 503);
  assert.match(await response.text(), /NÚCLEO sin conexión/);
});

test("waitUntil conserva la red viva y permite actualizar cache después del timeout", async () => {
  let resolveNetwork;
  const h = harness({ cached: cachedPage(), fetchImpl: () => new Promise(resolve => resolveNetwork = resolve) });
  const d = h.dispatch(request());
  await h.waitForTimer();
  d.fireTimer();
  await d.responsePromise;
  resolveNetwork(new Response("<main>updated-after-timeout</main>"));
  await d.waitPromise;
  assert.match(await h.entries.get(h.indexUrl).text(), /updated-after-timeout/);
});

test("Auth, REST, Storage y Realtime no se interceptan", () => {
  const h = harness();
  for (const path of ["/auth/v1/token", "/rest/v1/app_data", "/storage/v1/object", "/realtime/v1/websocket"]) {
    const d = h.dispatch(({ url: "https://nucleo.test" + path, method: "GET", mode: "cors" }));
    assert.equal(d.intercepted, false, path);
  }
  const source = fs.readFileSync("sw.js", "utf8");
  assert.match(source, /auth\\|rest\\|storage\\|realtime/);
});

test("los recursos estáticos usan la red primero", async () => {
  const h = harness({ fetchImpl: async () => new Response("network-css") });
  const asset = "https://nucleo.test/app/css/styles.css";
  h.entries.set(asset, new Response("cached-css"));
  const d = h.dispatch({ url: asset, method: "GET", mode: "cors" });
  assert.equal(d.intercepted, true);
  assert.equal(await (await d.responsePromise).text(), "network-css");
});

test("los recursos estáticos usan la copia si no hay red", async () => {
  const h = harness({ fetchImpl: async () => { throw Error("offline"); } });
  const asset = "https://nucleo.test/app/css/styles.css";
  h.entries.set(asset, new Response("cached-css"));
  const d = h.dispatch({ url: asset, method: "GET", mode: "cors" });
  assert.equal(await (await d.responsePromise).text(), "cached-css");
});

test("Google Fonts no bloquea el primer pintado y dispone de noscript", () => {
  const html = fs.readFileSync("index.html", "utf8");
  assert.match(html, /fonts\.googleapis\.com[^>]*media="print" onload="this\.media='all'"/);
  assert.match(html, /<noscript>\s*<link[^>]*fonts\.googleapis\.com/);
});
