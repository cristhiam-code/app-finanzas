const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const read = file => fs.readFileSync(path.join(root, file), "utf8");

let ensureCalls = 0;
const context = {
  esc: value => String(value).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;"),
  cop: value => `$${Number(value).toLocaleString("en-US")}`,
  mk: () => "2026-12",
  mLabel: key => key,
  nextMonthKey: () => "2026-12",
  S: { cloud: true, ready: true, profileName: "Cristhiam Botero", email: "a@b.co" },
  scheduleRender: () => {},
  supaClient: async () => ({}),
  ProfileAvatar: { cachedUrl: null, ensureLoaded: async () => { ensureCalls++; } },
};
vm.createContext(context);
vm.runInContext(read("js/ui/views.js"), context);
context.globalThis = context;

test("los tres íconos nuevos existen y el menú usa íconos distintos entre sí", () => {
  for (const name of ["calculator", "pie", "sliders", "info"]) {
    assert.match(context.nucleoIcon(name), /^<svg /, name);
  }
  const nav = read("js/ui/navigation.js");
  const icons = [...nav.matchAll(/data-i="([a-z-]+)"[^>]*><span aria-hidden="true">\$\{nucleoIcon\("([a-z]+)"\)\}/g)].map(m => m[2]);
  const settings = nav.match(/data-a="settings"[^>]*><span aria-hidden="true">\$\{nucleoIcon\("([a-z]+)"\)\}/)[1];
  const all = [...icons, settings];
  assert.equal(new Set(all).size, all.length, `íconos repetidos: ${all.join(", ")}`);
  assert.ok(["calculator", "pie", "sliders"].every(n => all.includes(n)));
});

test("encabezado del mes en curso: punto, estado accesible y foto con inicial", () => {
  const html = context.dashboardHeaderHTML("2026-12", false);
  assert.match(html, /class="live-dot"/);
  assert.match(html, /period-status period-status--live"><span class="live-status">Mes en curso/);
  assert.match(html, /data-a="profileEdit" aria-label="Abrir mi perfil"><span aria-hidden="true">C<\/span>/);
  assert.doesNotMatch(html, /<img/);
});

test("con foto en caché el encabezado muestra la imagen", () => {
  context.ProfileAvatar.cachedUrl = "https://x.test/a.jpg?t=1&u=2";
  const html = context.dashboardHeaderHTML("2026-12", false);
  assert.match(html, /<img src="https:\/\/x\.test\/a\.jpg\?t=1&amp;u=2" alt="Foto de perfil">/);
  context.ProfileAvatar.cachedUrl = null;
});

test("mes cerrado conserva Mes cerrado y Reabrir; futuro y pasado conservan su comportamiento", () => {
  const closed = context.dashboardHeaderHTML("2026-12", true);
  assert.match(closed, /<span>Mes cerrado<\/span><button class="s" data-a="open">Reabrir<\/button>/);
  assert.doesNotMatch(closed, /period-status--live/);
  assert.doesNotMatch(closed, /live-dot/);
  context.mk = () => "2026-11";
  assert.match(context.dashboardHeaderHTML("2026-12", false), /Mes futuro · planificación/);
  context.mk = () => "2027-01";
  assert.match(context.dashboardHeaderHTML("2026-12", false), /period-status"><\/div>/);
  context.mk = () => "2026-12";
});

test("la tarjeta de Resultado trae el botón ⓘ plegado y conserva la explicación y la nota", () => {
  const month = { result: -663142, financeIncome: 5000 };
  let html = context.resultCardHTML(month, true);
  assert.match(html, /data-a="resultHelp" aria-label="¿Cómo se calcula el resultado\?" aria-expanded="false" aria-controls="result-help"/);
  assert.match(html, /<p id="result-help" class="result-help" hidden>Suma tus ingresos propios/);
  assert.match(html, /<p class="result-note">Incluye \$5,000/);
  assert.doesNotMatch(html.match(/<p class="result-note"[^>]*>/)[0], /hidden/);
  assert.match(context.resultCardHTML(month, false), /No disponible/);
  vm.runInContext("resultHelpOpen = true", context);
  html = context.resultCardHTML(month, true);
  assert.match(html, /aria-expanded="true"/);
  assert.doesNotMatch(html, /id="result-help" class="result-help" hidden/);
  vm.runInContext("resultHelpOpen = false", context);
});

test("la carga de la foto es idempotente, no bloquea y tolera errores", async () => {
  ensureCalls = 0;
  context.headerAvatarEnsure();
  context.headerAvatarEnsure();
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(ensureCalls, 1);
  context.S.email = "otra@cuenta.co";
  context.supaClient = async () => { throw new Error("sin red"); };
  assert.doesNotThrow(() => context.headerAvatarEnsure());
  await new Promise(resolve => setTimeout(resolve, 10));
});

test("estructura: render() no espera nada, no hay addEventListener nuevo y el CSS trae las reglas", () => {
  const views = read("js/ui/views.js");
  const body = views.slice(views.indexOf("function render()"), views.indexOf("function render()") + 6000);
  assert.doesNotMatch(body.slice(0, body.indexOf("\nfunction ", 20) > 0 ? body.indexOf("\nfunction ", 20) : undefined), /\bawait\b/);
  assert.doesNotMatch(read("js/ui/navigation.js").slice(read("js/ui/navigation.js").indexOf("A.resultHelp")), /addEventListener/);
  const css = read("css/liquid-glass.css");
  for (const rule of ["#app .header-avatar", "period-status--live", ".result-card .result-help[hidden]", "#app .dashboard-header > .mobile-period { display:contents; }"]) {
    assert.ok(css.includes(rule), rule);
  }
});
