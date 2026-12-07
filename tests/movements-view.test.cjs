const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const context = {
  esc: value => String(value ?? ""),
  cop: value => `$${Number(value || 0).toLocaleString("en-US")}`,
  shortDate: date => date,
  mLabel: key => key,
  S: { closed: {} },
};
vm.createContext(context);
vm.runInContext(fs.readFileSync(path.join(__dirname, "../js/ui/views.js"), "utf8"), context);
const UI = vm.runInContext("MOVEMENT_UI", context);

const rows = [
  { uid: "expense:1", id: "1", date: "2026-12-04", title: "Media tarde", cat: "Mecateo", amount: 51000, direction: "expense", source: "expenses", action: "editExp", deleteAction: "delExp" },
  { uid: "income:2", id: "2", date: "2026-12-04", title: "Drosalud", cat: "Ingreso", amount: 58800, direction: "income", source: "incomes", action: "editInc", deleteAction: "delInc" },
  { uid: "expense:3", id: "3", date: "2026-12-03", title: "Arriendo", cat: "Arriendo", amount: 850000, direction: "expense", source: "expenses", action: "editExp", deleteAction: "delExp" },
  { uid: "payment:4", id: "4", date: "2026-12-03", title: "Banco", cat: "Pagos de deudas", amount: 100000, direction: "expense", source: "payments", action: "editPay", deleteAction: "delPay", parts: { capital: 80000, interest: 20000, fees: 0 } },
];
const month = { rows, incoming: 58800, outgoing: 1001000 };
const view = () => context.movementsViewHTML(month, "Diciembre 2026");
const reset = () => { UI.filter = "all"; UI.openId = null; UI.menuOpen = false; };

test("el total de cada día es entradas menos salidas de ese día", () => {
  reset();
  assert.equal(context.movementSignedTotal(rows.slice(0, 2)), 7800);
  assert.equal(context.movementSignedTotal(rows.slice(2)), -950000);
});

test("los filtros reparten cada movimiento en un solo grupo", () => {
  for (const row of rows) {
    const matches = ["income", "expense", "debts"].filter(id => context.movementMatchesFilter(row, id));
    assert.equal(matches.length, 1, row.uid);
    assert.equal(context.movementMatchesFilter(row, "all"), true);
  }
});

test("la vista muestra totales del mes, días y botón ⋯ con reporte y PDF", () => {
  reset();
  let html = view();
  assert.match(html, /Movimientos/);
  assert.match(html, /\+\$58,800/);
  assert.match(html, /−\$1,001,000/);
  assert.match(html, /4 movimientos/);
  assert.equal((html.match(/class="mv-day"/g) || []).length, 2);
  assert.doesNotMatch(html, /mvReport/);
  UI.menuOpen = true;
  html = view();
  assert.match(html, /data-a="mvReport"/);
  assert.match(html, /data-a="mvPdf"/);
  reset();
});

test("el filtro Deudas deja solo pagos y conserva los totales del mes", () => {
  reset();
  UI.filter = "debts";
  const html = view();
  assert.match(html, /1 de 4 movimientos/);
  assert.match(html, /Banco/);
  assert.doesNotMatch(html, /Arriendo/);
  assert.match(html, /\+\$58,800/);
  reset();
});

test("al tocar una fila aparece el detalle con las acciones existentes", () => {
  reset();
  assert.doesNotMatch(view(), /data-a="editExp"/);
  UI.openId = "payment:4";
  const html = view();
  assert.match(html, /Capital \$80,000 · intereses \$20,000/);
  assert.match(html, /data-a="editPay"/);
  assert.match(html, /data-a="delPay"/);
  reset();
});
