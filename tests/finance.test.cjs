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

test("monthly totals treat own income as net and do not subtract a second product cost", () => {
  const month = Finance.month(state, "2026-06");

  assert.equal(month.incoming, 1000);
  assert.equal(month.outgoing, 150);
  assert.equal(month.result, 850);
  assert.equal(month.ownIncome, 1000);
  assert.equal(month.netIncome, 1000);
  assert.equal(month.expenses.reduce((total, row) => total + row.amount, 0), 150);
  assert.equal(month.debtPaid, 100);
  assert.equal(month.rows.length, 3);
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

test("new credit principal affects cash flow but not income or expenses", () => {
  const monthState = {
    debts: [{ id: "debt-1", name: "Histórica" }],
    payments: [{ id: "legacy-payment", debtId: "debt-1", date: "2026-06-03", amount: 50, type: "capital" }],
    incomes: [
      { id: "salary", date: "2026-06-04", source: "Salario", gross: 1000, cost: 0, kind: "own" },
      { id: "legacy-loan", date: "2026-06-05", source: "Préstamo antiguo", gross: 500, cost: 0, kind: "loan" },
    ],
    expenses: [{ id: "market", date: "2026-06-06", amount: 100, cat: "Mercado" }],
    creditContracts: [{ id: "payable", name: "Crédito recibido" }, { id: "receivable", name: "Préstamo entregado" }],
    creditTransactions: [
      { id: "disbursement", creditId: "payable", transactionType: "disbursement", date: "2026-06-07", amount: 80000, principalAmount: 80000, interestAmount: 0, feesAmount: 0, cashDirection: "inflow" },
      { id: "payment-out", creditId: "payable", transactionType: "payment", date: "2026-06-08", amount: 1100, principalAmount: 1000, interestAmount: 80, feesAmount: 20, cashDirection: "outflow" },
      { id: "payment-in", creditId: "receivable", transactionType: "payment", date: "2026-06-09", amount: 550, principalAmount: 500, interestAmount: 40, feesAmount: 10, cashDirection: "inflow" },
    ],
  };
  const month = Finance.month(monthState, "2026-06");

  assert.equal(month.incoming, 82050);
  assert.equal(month.outgoing, 1250);
  assert.equal(month.cashFlow, 80800);
  assert.equal(month.result, 850);
  assert.equal(month.ownIncome, 1050);
  assert.equal(month.netIncome, 1050);
  // Incluye pagos salientes y excluye pagos recibidos de créditos por cobrar.
  assert.equal(month.debtPaid, 1150);
  assert.equal(month.expenses.reduce((total, row) => total + row.amount, 0), 200);
  assert.equal(month.expenses.find(row => row.id === "payment-out").cat, "Intereses y cargos de créditos");
  assert.equal(month.rows.filter(row => row.source === "creditTransactions").length, 3);
});


test("voided credit payments are excluded from cash, debt paid, and monthly movements", () => {
  const monthState = {
    debts: [],
    payments: [],
    incomes: [],
    expenses: [],
    creditContracts: [{ id: "receivable", name: "Prueba de edición" }],
    creditTransactions: [
      { id: "disbursement", creditId: "receivable", transactionType: "disbursement", date: "2026-11-25", amount: 20000, principalAmount: 20000, interestAmount: 0, feesAmount: 0, cashDirection: "outflow" },
      { id: "old-payment", creditId: "receivable", transactionType: "payment", date: "2026-11-25", amount: 5000, principalAmount: 5000, interestAmount: 0, feesAmount: 0, cashDirection: "inflow", isVoided: true },
      { id: "replacement-payment", creditId: "receivable", transactionType: "payment", date: "2026-11-25", amount: 6000, principalAmount: 6000, interestAmount: 0, feesAmount: 0, cashDirection: "inflow", isVoided: false },
    ],
  };
  const month = Finance.month(monthState, "2026-11");

  assert.equal(month.incoming, 6000);
  assert.equal(month.outgoing, 20000);
  assert.equal(month.cashFlow, -14000);
  assert.equal(month.result, 0);
  assert.equal(month.debtPaid, 0);
  assert.equal(month.rows.length, 2);
  assert.deepEqual(JSON.parse(JSON.stringify(month.rows.map(row => row.id).sort())), ["disbursement", "replacement-payment"]);
});

test("legacy debt principal is excluded from expenses and result; interest and fees remain expenses", () => {
  const monthState = {
    debts: [{ id: "debt-1", name: "Préstamo personal" }],
    payments: [{
      id: "mixed-payment", debtId: "debt-1", date: "2026-11-12", amount: 1125, type: "mixto",
      parts: { capital: 1000, interest: 100, fees: 25 },
    }],
    incomes: [
      { id: "salary", date: "2026-11-10", source: "Salario", gross: 2000, cost: 0, kind: "own" },
      { id: "loan", date: "2026-11-11", source: "Préstamo recibido", gross: 5000, cost: 0, kind: "loan" },
    ],
    expenses: [{ id: "market", date: "2026-11-13", amount: 400, cat: "Mercado" }],
  };
  const month = Finance.month(monthState, "2026-11");

  assert.equal(month.incoming, 7000);
  assert.equal(month.outgoing, 1525);
  assert.equal(month.cashFlow, 5475);
  assert.equal(month.ownIncome, 2000);
  assert.equal(month.result, 1475);
  assert.equal(month.netIncome, 2000);
  assert.equal(month.debtPaid, 1125);
  assert.equal(month.expenses.reduce((total, row) => total + row.amount, 0), 525);
  assert.deepEqual(
    JSON.parse(JSON.stringify(month.expenses.map(row => row.cat).sort())),
    ["Intereses y cargos de deudas", "Mercado"],
  );
});

test("legacy principal-only debt payment and received loan do not affect financial result", () => {
  const monthState = {
    debts: [{ id: "debt-1", name: "Deuda de capital" }],
    payments: [{ id: "principal", debtId: "debt-1", date: "2026-11-14", amount: 900, type: "capital" }],
    incomes: [{ id: "loan", date: "2026-11-14", source: "Préstamo", gross: 3000, cost: 0, kind: "loan" }],
    expenses: [],
  };
  const month = Finance.month(monthState, "2026-11");

  assert.equal(month.incoming, 3000);
  assert.equal(month.outgoing, 900);
  assert.equal(month.cashFlow, 2100);
  assert.equal(month.result, 0);
  assert.equal(month.ownIncome, 0);
  assert.equal(month.debtPaid, 900);
  assert.equal(month.expenses.length, 0);
});

test("legacy payment edit and deletion recalculate cash, result, and debt paid without duplication", () => {
  const original = {
    debts: [{ id: "debt-legacy", name: "Deuda tradicional" }],
    payments: [{
      id: "payment-legacy", debtId: "debt-legacy", date: "2026-11-18",
      amount: 500, type: "mixto",
      parts: { capital: 400, interest: 50, fees: 50 },
    }],
    incomes: [],
    expenses: [],
  };
  const beforeEdit = Finance.month(original, "2026-11");
  assert.equal(beforeEdit.outgoing, 500);
  assert.equal(beforeEdit.cashFlow, -500);
  assert.equal(beforeEdit.result, -100);
  assert.equal(beforeEdit.debtPaid, 500);
  assert.equal(beforeEdit.expenses.reduce((sum, row) => sum + row.amount, 0), 100);

  const edited = {
    ...original,
    payments: [{
      ...original.payments[0],
      amount: 700,
      parts: { capital: 600, interest: 50, fees: 50 },
    }],
  };
  const afterEdit = Finance.month(edited, "2026-11");
  assert.equal(afterEdit.rows.filter(row => row.source === "payments").length, 1);
  assert.equal(afterEdit.outgoing, 700);
  assert.equal(afterEdit.cashFlow, -700);
  assert.equal(afterEdit.result, -100);
  assert.equal(afterEdit.debtPaid, 700);
  assert.equal(afterEdit.expenses.reduce((sum, row) => sum + row.amount, 0), 100);

  const deleted = { ...original, payments: [] };
  const afterDelete = Finance.month(deleted, "2026-11");
  assert.equal(afterDelete.outgoing, 0);
  assert.equal(afterDelete.cashFlow, 0);
  assert.equal(afterDelete.result, 0);
  assert.equal(afterDelete.debtPaid, 0);
  assert.equal(afterDelete.expenses.length, 0);
});
