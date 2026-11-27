const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const context = { console };
vm.runInNewContext(fs.readFileSync("js/core/finance.js", "utf8"), context);
const Finance = context.Finance;

function monthFor(payment, income = []) {
  const state = {
    debts: [{ id: "esteban", name: "Esteban" }],
    expenses: [],
    payments: payment ? [{ id: "p1", debtId: "esteban", date: "2026-11-27", ...payment }] : [],
    incomes: income,
    creditContracts: [],
    creditTransactions: [],
  };
  return Finance.month(state, "2026-11");
}

test("solo intereses: salen de caja y son gasto financiero, sin reducir capital", () => {
  const month = monthFor({ amount: 180000, type: "mixto", parts: { capital: 0, interest: 180000, fees: 0 } });
  assert.equal(month.outgoing, 180000);
  assert.equal(month.cashFlow, -180000);
  assert.equal(month.result, -180000);
  assert.equal(month.expenses.length, 1);
  assert.equal(month.expenses[0].cat, "Gastos financieros");
  assert.equal(month.expenses[0].amount, 180000);
});

test("solo capital: sale de caja, pero no es gasto ni afecta el resultado", () => {
  const month = monthFor({ amount: 500000, type: "mixto", parts: { capital: 500000, interest: 0, fees: 0 } });
  assert.equal(month.outgoing, 500000);
  assert.equal(month.cashFlow, -500000);
  assert.equal(month.result, 0);
  assert.equal(month.expenses.length, 0);
});

test("pago mixto: solo intereses y cargos afectan el resultado", () => {
  const month = monthFor({ amount: 680000, type: "mixto", parts: { capital: 500000, interest: 150000, fees: 30000 } });
  assert.equal(month.outgoing, 680000);
  assert.equal(month.cashFlow, -680000);
  assert.equal(month.result, -180000);
  assert.equal(month.expenses.length, 1);
  assert.equal(month.expenses[0].amount, 180000);
});

test("préstamo recibido aumenta caja, pero no se considera ingreso ni resultado", () => {
  const month = monthFor(null, [{ id: "loan1", date: "2026-11-27", source: "Préstamo", gross: 3000000, kind: "loan" }]);
  assert.equal(month.incoming, 3000000);
  assert.equal(month.cashFlow, 3000000);
  assert.equal(month.ownIncome, 0);
  assert.equal(month.result, 0);
});
