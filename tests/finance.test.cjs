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

test("monthly totals preserve legacy interest-only payments and income costs", () => {
  const month = Finance.month(state, "2026-06");
  assert.equal(month.incoming, 1000);
  assert.equal(month.outgoing, 180);
  assert.equal(month.result, 820);
  assert.equal(month.ownIncome, 1000);
  assert.equal(month.netIncome, 970);
  assert.equal(month.debtPaid, 100);
  assert.equal(month.interestPaid, 100);
  assert.equal(month.debtPrincipalPaid, 0);
  assert.equal(month.rows.length, 4);
});

test("loans are financing, not own income or economic profit", () => {
  const month = Finance.month({
    debts: [], expenses: [], payments: [],
    incomes: [{ id: "loan", date: "2026-06-01", source: "Banco", gross: 500000, cost: 0, kind: "loan" }]
  }, "2026-06");
  assert.equal(month.incoming, 500000);
  assert.equal(month.financingInflows, 500000);
  assert.equal(month.ownIncome, 0);
  assert.equal(month.result, 0);
  assert.equal(month.cashFlowChange, 500000);
});

test("principal repayment reduces cash and debt but is not an economic expense", () => {
  const month = Finance.month({
    debts: [{ id: "d", name: "Banco" }], incomes: [],
    expenses: [{ id: "rent", date: "2026-06-01", amount: 100000, cat: "Arriendo" }],
    payments: [{ id: "p", debtId: "d", date: "2026-06-02", amount: 300000, parts: { capital: 250000, interest: 40000, fees: 10000 } }]
  }, "2026-06");
  assert.equal(month.debtPrincipalPaid, 250000);
  assert.equal(month.interestPaid, 40000);
  assert.equal(month.debtFeesPaid, 10000);
  assert.equal(month.economicExpenses, 150000);
  assert.equal(month.result, -150000);
  assert.equal(month.cashOutflow, 400000);
  assert.equal(month.cashFlowChange, -400000);
});

test("refinancing keeps new loan separate from old debt principal repayment", () => {
  const month = Finance.month({
    debts: [{ id: "old", name: "Deuda anterior" }], expenses: [],
    incomes: [{ id: "new-loan", date: "2026-06-01", source: "Nuevo crédito", gross: 800000, kind: "loan" }],
    payments: [{ id: "old-payment", debtId: "old", date: "2026-06-02", amount: 800000, parts: { capital: 800000, interest: 0, fees: 0 } }]
  }, "2026-06");
  assert.equal(month.ownIncome, 0);
  assert.equal(month.financingInflows, 800000);
  assert.equal(month.debtPrincipalPaid, 800000);
  assert.equal(month.result, 0);
  assert.equal(month.cashFlowChange, 0);
});

test("legacy payment without split remains compatible", () => {
  const month = Finance.month({
    debts: [{ id: "d", name: "Banco" }], incomes: [], expenses: [],
    payments: [{ id: "p", debtId: "d", date: "2026-06-02", amount: 200, type: "cuota" }]
  }, "2026-06");
  assert.equal(month.debtPrincipalPaid, 200);
  assert.equal(month.interestPaid, 0);
  assert.equal(month.result, 0);
  assert.equal(month.cashOutflow, 200);
});

test("monthly totals match when reusing movements across month queries", () => {
  const allMovements = Finance.movements(state);
  const withDefaultMovements = Finance.month(state, "2026-06");
  const withReusedMovements = Finance.month(state, "2026-06", allMovements);
  const followingMonth = Finance.month(state, "2026-07", allMovements);
  assert.deepEqual(JSON.parse(JSON.stringify(withReusedMovements)), JSON.parse(JSON.stringify(withDefaultMovements)));
  assert.equal(followingMonth.incoming, 0);
  assert.equal(followingMonth.outgoing, 900);
  assert.equal(followingMonth.result, -900);
  assert.equal(followingMonth.rows.length, 1);
});
