const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const context = {};
context.globalThis = context;
vm.runInNewContext(
  fs.readFileSync(path.join(__dirname, "../js/core/finance.js"), "utf8"),
  context,
);
const Finance = context.Finance;

const state = {
  debts: [{ id: "debt-1", name: "Tarjeta" }],
  payments: [
    { id: "payment-1", debtId: "debt-1", date: "2026-06-03", amount: 100, type: "interes" },
  ],
  incomes: [
    { id: "income-1", date: "2026-06-04", source: "Salario", gross: 1000, cost: 30, kind: "own" },
  ],
  expenses: [
    { id: "expense-1", date: "2026-06-05", amount: 50, cat: "Mercado" },
    { id: "expense-2", date: "2026-07-05", amount: 900, cat: "Arriendo" },
  ],
};

test("monthly totals preserve legacy payments and income costs", () => {
  const month = Finance.month(state, "2026-06");

  assert.equal(month.incoming, 1000);
  assert.equal(month.outgoing, 180);
  assert.equal(month.result, 820);
  assert.equal(month.ownIncome, 1000);
  assert.equal(month.netIncome, 970);
  assert.equal(month.debtPaid, 100);
  assert.equal(month.rows.length, 4);
});

test("monthly totals match when reusing movements across month queries", () => {
  const allMovements = Finance.movements(state);
  const withDefaultMovements = Finance.month(state, "2026-06");
  const withReusedMovements = Finance.month(state, "2026-06", allMovements);
  const followingMonth = Finance.month(state, "2026-07", allMovements);

  assert.deepEqual(
    JSON.parse(JSON.stringify(withReusedMovements)),
    JSON.parse(JSON.stringify(withDefaultMovements)),
  );
  assert.equal(followingMonth.incoming, 0);
  assert.equal(followingMonth.outgoing, 900);
  assert.equal(followingMonth.result, -900);
  assert.equal(followingMonth.rows.length, 1);
});
