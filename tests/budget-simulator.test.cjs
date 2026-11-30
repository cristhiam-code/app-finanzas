const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const actions = fs.readFileSync(path.join(root, "js/ui/actions.js"), "utf8");
const simulator = fs.readFileSync(path.join(root, "js/features/debt-simulator.js"), "utf8");
const views = fs.readFileSync(path.join(root, "js/ui/views.js"), "utf8");

test("simulator reads the same debt-payment budget that the budget module stores", () => {
  assert.match(actions, /"Pagos de deudas": amount/);
  assert.match(actions, /settings\/budget/);
  assert.match(simulator, /S\.budget\["Pagos de deudas"\]/);
});

test("budget counts total outgoing debt payments and excludes credit receivables", () => {
  assert.match(views, /c === 'Pagos de deudas'\s*\? month\.debtPaid/);
  assert.match(views, /category !== 'Intereses y cargos de créditos'/);
});

test("simulator clearly discloses that it does not estimate late interest or rate changes", () => {
  assert.match(simulator, /No calcula intereses de mora por atraso ni cambios de tasa/);
});

test("debt simulation does not mutate the actual debt records", () => {
  const context = {};
  vm.createContext(context);
  vm.runInContext(simulator, context);
  const debts = [{
    id: "debt-1",
    name: "Préstamo",
    act: true,
    bal: 1_000,
    monthlyInterest: 20,
    installmentAmount: 100,
    priority: 1,
  }];
  const initialState = JSON.stringify(debts);
  const firstResult = context.simulate(debts, 200);
  const secondResult = context.simulate(debts, 200);

  assert.equal(JSON.stringify(debts), initialState);
  assert.equal(JSON.stringify(firstResult), JSON.stringify(secondResult));
});
