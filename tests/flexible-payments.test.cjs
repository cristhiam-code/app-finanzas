const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

function loadCalculation() {
  const context = {
    S: { debts: [], payments: [] },
    mk: () => "2026-11",
    Finance: { parts: payment => payment.parts || { capital: 0, interest: 0, fees: 0 } },
  };
  vm.createContext(context);
  vm.runInContext(
    fs.readFileSync(path.join(__dirname, "../js/core/calculations.js"), "utf8"),
    context,
  );
  return context;
}

test("extra principal reduces balance but does not replace the fixed monthly installment", () => {
  const context = loadCalculation();
  context.S.debts = [{
    id: "debt-1", name: "Deuda sintética", initialAmount: 1000,
    monthlyInterest: 0, installmentAmount: 100, totalInstallments: 10, dueDay: 15,
  }];
  context.S.payments = [{
    id: "extra-1", debtId: "debt-1", date: "2026-11-03", amount: 150,
    paymentKind: "extra_principal", parts: { capital: 150, interest: 0, fees: 0 },
  }];

  const debt = context.calc()[0];
  assert.equal(debt.bal, 850);
  assert.equal(debt.cuDue, 100);
  assert.equal(debt.done, 0);
});

test("a fixed installment satisfies the monthly capital commitment and counts toward installments", () => {
  const context = loadCalculation();
  context.S.debts = [{
    id: "debt-1", name: "Deuda sintética", initialAmount: 1000,
    monthlyInterest: 0, installmentAmount: 100, totalInstallments: 10, dueDay: 15,
  }];
  context.S.payments = [
    { id: "extra-1", debtId: "debt-1", date: "2026-11-03", amount: 150, paymentKind: "extra_principal", parts: { capital: 150, interest: 0, fees: 0 } },
    { id: "fixed-1", debtId: "debt-1", date: "2026-11-10", amount: 100, paymentKind: "installment", parts: { capital: 100, interest: 0, fees: 0 } },
  ];

  const debt = context.calc()[0];
  assert.equal(debt.bal, 750);
  assert.equal(debt.cuDue, 0);
  assert.equal(debt.done, 1);
});
