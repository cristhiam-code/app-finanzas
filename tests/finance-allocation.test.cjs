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


test("pago con desglose conocido reduce el resultado solo por intereses y cargos", () => {
  const state = {
    debts: [{ id: "d1", name: "Deuda", monthlyInterest: 0 }],
    payments: [{
      id: "p1", debtId: "d1", date: "2026-11-12", amount: 100000, type: "mixto",
      parts: { capital: 70000, interest: 25000, fees: 5000, unclassified: 0 }
    }],
    expenses: [], incomes: [], creditContracts: [], creditTransactions: []
  };
  const month = Finance.month(state, "2026-11");
  assert.equal(month.outgoing, 100000);
  assert.equal(month.cashFlow, -100000);
  assert.equal(month.result, -30000);
  assert.equal(month.debtPaid, 100000);
  assert.equal(month.expenses.length, 1);
  assert.equal(month.expenses[0].amount, 30000);
  assert.equal(month.expenses[0].cat, "Intereses y cargos de deudas");
});

test("un pago de capital puro no se registra como gasto económico", () => {
  const state = {
    debts: [{ id: "d1", name: "Deuda", monthlyInterest: 0, installmentAmount: 100000 }],
    payments: [{
      id: "p1", debtId: "d1", date: "2026-11-12", amount: 100000, type: "capital",
      parts: { capital: 100000, interest: 0, fees: 0, unclassified: 0 }
    }],
    expenses: [], incomes: [], creditContracts: [], creditTransactions: []
  };
  const month = Finance.month(state, "2026-11");
  assert.equal(month.outgoing, 100000);
  assert.equal(month.cashFlow, -100000);
  assert.equal(month.result, 0);
  assert.equal(month.debtPaid, 100000);
  assert.equal(month.expenses.length, 0);
});

test("un pago con desglose no confirmado afecta caja pero no inventa resultado económico", () => {
  const state = {
    debts: [{ id: "d1", name: "Deuda", monthlyInterest: 50000 }],
    payments: [{
      id: "p1", debtId: "d1", date: "2026-11-12", amount: 80000, type: "sin_desglose",
      parts: { capital: 0, interest: 0, fees: 0, unclassified: 80000 }
    }],
    expenses: [], incomes: [], creditContracts: [], creditTransactions: []
  };
  const month = Finance.month(state, "2026-11");
  assert.equal(month.outgoing, 80000);
  assert.equal(month.cashFlow, -80000);
  assert.equal(month.result, 0);
  assert.equal(month.debtPaid, 80000);
  assert.equal(month.expenses.length, 0);
});


test("advierte posible duplicidad de intereses sin eliminar ni fusionar movimientos", () => {
  const state = {
    debts: [{ id: "d1", name: "Deuda", monthlyInterest: 0 }],
    payments: [{
      id: "p1", debtId: "d1", date: "2026-11-12", amount: 100000, type: "mixto",
      parts: { capital: 70000, interest: 25000, fees: 5000, unclassified: 0 }
    }],
    expenses: [
      { id: "e1", date: "2026-11-12", cat: "Intereses", amount: 30000, note: "Pago de interés" }
    ],
    incomes: [], creditContracts: [], creditTransactions: []
  };
  const month = Finance.month(state, "2026-11");
  assert.equal(month.interestOverlap.possible, true);
  assert.equal(month.interestOverlap.manualCount, 1);
  assert.equal(month.interestOverlap.manualTotal, 30000);
  assert.equal(month.interestOverlap.paymentCount, 1);
  assert.equal(month.interestOverlap.paymentTotal, 30000);
  // La detección informa, pero no cambia caja, resultado ni historial.
  assert.equal(month.outgoing, 130000);
  assert.equal(month.result, -60000);
  assert.equal(month.rows.length, 2);
});


test("advierte posible duplicidad entre gasto manual e interés de crédito nuevo", () => {
  const state = {
    debts: [],
    payments: [],
    expenses: [
      { id: "manual-interest", date: "2026-11-20", cat: "Intereses", amount: 12000 }
    ],
    incomes: [],
    creditContracts: [{ id: "credit-1", name: "Crédito" }],
    creditTransactions: [{
      id: "credit-payment", creditId: "credit-1", transactionType: "payment",
      date: "2026-11-20", amount: 50000, principalAmount: 38000,
      interestAmount: 12000, feesAmount: 0, cashDirection: "outflow"
    }]
  };
  const month = Finance.month(state, "2026-11");
  assert.equal(month.interestOverlap.possible, true);
  assert.equal(month.interestOverlap.creditCount, 1);
  assert.equal(month.interestOverlap.creditTotal, 12000);
  assert.equal(month.outgoing, 62000);
  assert.equal(month.result, -24000);
  assert.equal(month.rows.length, 2);
});
