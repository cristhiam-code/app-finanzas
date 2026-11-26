const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const test = require("node:test");

const context = { globalThis: {} };
vm.runInNewContext(fs.readFileSync("js/core/finance.js", "utf8"), context);
const Finance = context.globalThis.Finance;

test("conciliación integral: libro, caja, resultado y categorías cuadran sin contar capital como gasto", () => {
  const state = {
    debts: [{ id: "legacy", name: "Deuda anterior" }],
    payments: [
      { id: "paid", debtId: "legacy", date: "2026-11-04", amount: 150000, type: "mixed",
        parts: { capital: 100000, interest: 40000, fees: 10000, unclassified: 0 } },
      { id: "unknown", debtId: "legacy", date: "2026-11-05", amount: 30000, type: "unknown" },
      { id: "void", debtId: "legacy", date: "2026-11-06", amount: 90000, type: "capital", isVoided: true },
    ],
    incomes: [
      { id: "salary", date: "2026-11-01", source: "Trabajo", gross: 900000, cost: 50000, kind: "own" },
      { id: "loan", date: "2026-11-02", source: "Préstamo recibido", gross: 200000, cost: 0, kind: "loan" },
    ],
    expenses: [
      { id: "market", date: "2026-11-03", amount: 120000, cat: "Mercado" },
      { id: "manual-interest", date: "2026-11-04", amount: 15000, cat: "Intereses" },
    ],
    creditContracts: [{ id: "credit", name: "Crédito nuevo" }],
    creditTransactions: [
      { id: "disbursement", creditId: "credit", transactionType: "disbursement", date: "2026-11-07",
        amount: 300000, principalAmount: 300000, interestAmount: 0, feesAmount: 0, cashDirection: "inflow" },
      { id: "credit-payment", creditId: "credit", transactionType: "payment", date: "2026-11-08",
        amount: 80000, principalAmount: 60000, interestAmount: 15000, feesAmount: 5000, cashDirection: "outflow" },
    ],
  };

  const movements = Finance.movements(state);
  const month = Finance.month(state, "2026-11", movements);
  const totalIncoming = movements.filter(row => row.date.startsWith("2026-11") && row.direction === "income")
    .reduce((sum, row) => sum + row.amount, 0);
  const totalOutgoing = movements.filter(row => row.date.startsWith("2026-11") && row.direction === "expense")
    .reduce((sum, row) => sum + row.amount, 0);
  const categoryExpenses = month.expenses.reduce((sum, row) => sum + row.amount, 0);

  assert.equal(month.rows.length, 7);
  assert.equal(month.incoming, totalIncoming);
  assert.equal(month.outgoing, totalOutgoing);
  assert.equal(month.cashFlow, totalIncoming - totalOutgoing);
  assert.equal(month.cashFlow, 1_005_000);
  assert.equal(month.ownIncome, 900_000);
  assert.equal(categoryExpenses, 240_000);
  assert.equal(month.result, month.ownIncome - categoryExpenses);
  assert.equal(month.result, 660_000);
  assert.equal(month.debtPaid, 230_000);
  assert.equal(month.rows.some(row => row.id === "void"), false);
  assert.equal(month.interestOverlap.possible, true);
  // Los importes sin desglose afectan caja, pero no se asignan arbitrariamente a capital o gasto.
  assert.equal(month.expenses.some(row => row.id === "unknown"), false);
});

test("la suma del desglose de un pago nuevo debe coincidir exactamente con el total", () => {
  assert.throws(() => Finance.validatePayment({
    amount: 100000,
    parts: { capital: 70000, interest: 20000, fees: 5000, unclassified: 0 },
  }), /deben sumar exactamente/);
  assert.doesNotThrow(() => Finance.validatePayment({
    amount: 100000,
    parts: { capital: 70000, interest: 20000, fees: 5000, unclassified: 5000 },
  }));
});
