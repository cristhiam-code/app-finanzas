const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const config = fs.readFileSync(path.join(__dirname, "../js/shared/config.js"), "utf8");

function environmentFor(hostname) {
  const context = { window: { location: { hostname } } };
  vm.createContext(context);
  vm.runInContext(config + "\nglobalThis.__environment = NUCLEO_ENV; globalThis.__url = SUPA_URL;", context);
  return { environment: context.__environment, url: context.__url };
}

test("the NÚCLEO Preview deployment is routed to the test Supabase project", () => {
  const result = environmentFor("app-finanzas-du39q3x86-drosalud.vercel.app");
  assert.equal(result.environment, "test");
  assert.equal(result.url, "https://bgkdyrctlzynaqepusej.supabase.co");
});

test("unknown preview aliases and local hosts default to the test project", () => {
  assert.equal(environmentFor("app-finanzas-git-feat-nucleo-liquid-glass-preview-drosalud.vercel.app").environment, "test");
  assert.equal(environmentFor("localhost").environment, "test");
});

test("only the explicitly allowlisted production domain selects production", () => {
  const result = environmentFor("app-finanzas-drosalud.vercel.app");
  assert.equal(result.environment, "production");
  assert.equal(result.url, "https://cdjosmnezexndxuiaktw.supabase.co");
});
