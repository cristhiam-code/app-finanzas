const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "../js/data/supabase.js"), "utf8");
const start = source.indexOf("// PAGINACION_INICIO");
const end = source.indexOf("// PAGINACION_FIN");
assert.ok(start >= 0 && end > start, "no se encontró fetchAllRows");
const context = {};
vm.runInNewContext(`${source.slice(start, end)}\nthis.fetchAllRows = fetchAllRows;`, context);
const { fetchAllRows } = context;

// Simula la API: devuelve como máximo maxRows filas por respuesta.
function fakeApi(total, { maxRows = 1000, withCount = true } = {}) {
  const all = Array.from({ length: total }, (_, i) => ({ id: i }));
  const calls = [];
  const readPage = async (from, to, first) => {
    calls.push([from, to]);
    const data = all.slice(from, Math.min(to, from + maxRows - 1) + 1);
    return { data, error: null, count: first && withCount ? total : null };
  };
  return { readPage, calls };
}
const ids = rows => Array.from(rows, row => row.id);

test("lee todas las filas aunque superen una página", async () => {
  const { readPage } = fakeApi(1250);
  const rows = await fetchAllRows(readPage, 500);
  assert.equal(rows.length, 1250);
  assert.deepEqual(ids(rows), Array.from({ length: 1250 }, (_, i) => i));
});

test("con pocas filas hace una sola solicitud", async () => {
  const { readPage, calls } = fakeApi(236);
  assert.equal((await fetchAllRows(readPage, 500)).length, 236);
  assert.equal(calls.length, 1);
});

test("si la API devuelve menos filas que las pedidas, no corta los datos", async () => {
  const { readPage } = fakeApi(23, { maxRows: 5 });
  const rows = await fetchAllRows(readPage, 500);
  assert.deepEqual(ids(rows), Array.from({ length: 23 }, (_, i) => i));
});

test("sin total disponible sigue hasta recibir una página vacía", async () => {
  const { readPage } = fakeApi(1000, { withCount: false });
  assert.equal((await fetchAllRows(readPage, 500)).length, 1000);
});

test("una cuenta vacía devuelve una lista vacía", async () => {
  const { readPage } = fakeApi(0);
  assert.equal((await fetchAllRows(readPage, 500)).length, 0);
});

test("un error de lectura no devuelve datos parciales", async () => {
  let page = 0;
  const readPage = async () => (page++ === 0
    ? { data: [{ id: 1 }], error: null, count: 3 }
    : { data: null, error: Error("falló la red") });
  await assert.rejects(() => fetchAllRows(readPage, 1), /falló la red/);
});

test("readSnapshot pide un orden único y usa fetchAllRows", () => {
  assert.match(source, /fetchAllRows\(\(from, to, first\)/);
  assert.match(source, /\.order\("collection", \{ ascending: true \}\)\.order\("id", \{ ascending: true \}\)/);
});
