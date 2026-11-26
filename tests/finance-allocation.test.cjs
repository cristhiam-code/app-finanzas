const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const context = { globalThis: {} };
vm.runInNewContext(fs.readFileSync("js/core/finance.js", "utf8"), context);
const Finance = context.globalThis.Finance;

test("pago sin desglose en deuda con intereses no reduce capital ni inventa gasto", () => {
  const debt = { id: "d1", monthlyInterest: 60000, installmentAmount: 0 };
  const payment = { amount: 100000, type: "cuota" };
  assert.deepEqual({ ...Finance.parts(payment, debt) }, {
    capital: 0, interest: 0, fees: 0, unclassified: 100000
  });
});

test("pago marcado como interés se reconoce como interés, no capital", () => {
  assert.deepEqual({ ...Finance.parts({ amount: 60000, type: "interes" }) }, {
    capital: 0, interest: 60000, fees: 0, unclassified: 0
  });
});

test("pago marcado explícitamente como capital reduce capital", () => {
  assert.deepEqual({ ...Finance.parts({ amount: 50000, type: "capital" }) }, {
    capital: 50000, interest: 0, fees: 0, unclassified: 0
  });
});

test("cuota de deuda sin interés y con plan de capital se reconoce como capital", () => {
  const debt = { monthlyInterest: 0, installmentAmount: 580000 };
  assert.deepEqual({ ...Finance.parts({ amount: 580000, type: "cuota" }, debt) }, {
    capital: 580000, interest: 0, fees: 0, unclassified: 0
  });
});

test("desglose mixto explícito se conserva exactamente", () => {
  const payment = {
    amount: 100000,
    parts: { capital: 70000, interest: 25000, fees: 5000, unclassified: 0 }
  };
  assert.deepEqual({ ...Finance.parts(payment) }, payment.parts);
});

test("pago sin desglose afecta caja por el total, sin alterar resultado económico", () => {
  const state = {
    debts: [{ id: "d1", name: "Deuda con interés", monthlyInterest: 60000 }],
    payments: [{ id: "p1", debtId: "d1", date: "2026-11-10", amount: 100000, type: "sin_desglose" }],
    expenses: [],
    incomes: [],
    creditContracts: [],
    creditTransactions: []
  };
  const month = Finance.month(state, "2026-11");
  assert.equal(month.outgoing, 100000);
  assert.equal(month.cashFlow, -100000);
  assert.equal(month.result, 0);
  assert.equal(month.expenses.length, 0);
});

test("un pago anulado se conserva en datos pero no aparece como movimiento ni afecta caja", () => {
  const state = {
    debts: [{ id: "d1", name: "Deuda", monthlyInterest: 0, installmentAmount: 100000 }],
    payments: [
      { id: "p1", debtId: "d1", date: "2026-11-10", amount: 100000, type: "capital", isVoided: true },
      { id: "p2", debtId: "d1", date: "2026-11-11", amount: 50000, type: "capital" }
    ],
    expenses: [],
    incomes: [],
    creditContracts: [],
    creditTransactions: []
  };
  const movements = Finance.movements(state);
  assert.deepEqual(JSON.parse(JSON.stringify(movements.map(row => row.id))), ["p2"]);
  const month = Finance.month(state, "2026-11", movements);
  assert.equal(month.outgoing, 50000);
  assert.equal(month.debtPaid, 50000);
  assert.equal(state.payments.length, 2);
  assert.equal(state.payments[0].isVoided, true);
});
