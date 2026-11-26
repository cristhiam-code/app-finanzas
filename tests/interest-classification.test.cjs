const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const test = require("node:test");

function calculate(debt) {
  const context = {
    S: { debts: [debt], payments: [] },
    Finance: { parts: () => ({ capital: 0, interest: 0, fees: 0, unclassified: 0 }) },
    mk: () => "2026-11",
  };
  vm.runInNewContext(fs.readFileSync("js/core/calculations.js", "utf8"), context);
  return context.calc()[0];
}

test("las deudas históricas sin clasificación se tratan como interés estimado, nunca confirmado", () => {
  const debt = calculate({ id: "legacy", name: "Deuda", initialAmount: 500000, monthlyInterest: 50000 });
  assert.equal(debt.interestStatus, "estimated");
  assert.equal(debt.interestLabel, "Interés estimado · pendiente de verificación");
  assert.equal(debt.interestEvidence, "");
  assert.equal(debt.intDue, 50000);
});

test("una clasificación confirmada conserva la referencia de soporte sin alterar el cálculo", () => {
  const debt = calculate({
    id: "verified", name: "Deuda verificada", initialAmount: 500000, monthlyInterest: 50000,
    interestStatus: "confirmed", interestEvidence: "Pagaré firmado",
  });
  assert.equal(debt.interestStatus, "confirmed");
  assert.equal(debt.interestLabel, "Interés confirmado según soporte registrado");
  assert.equal(debt.interestEvidence, "Pagaré firmado");
  assert.equal(debt.intDue, 50000);
});
