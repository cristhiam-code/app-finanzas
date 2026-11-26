const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const context = {
  S: {
    debts: [{
      id: "legacy-debt",
      name: "Deuda tradicional",
      initialAmount: 1000,
      monthlyInterest: 50,
      installmentAmount: 400,
      totalInstallments: 2,
      priority: 1,
    }],
    payments: [{
      id: "legacy-payment",
      debtId: "legacy-debt",
      date: "2026-11-18",
      amount: 500,
      type: "mixto",
      parts: { capital: 400, interest: 50, fees: 50 },
    }],
  },
  mk: () => "2026-11",
};
context.globalThis = context;

vm.runInNewContext(
  fs.readFileSync(path.join(__dirname, "../js/core/finance.js"), "utf8"),
  context,
);
vm.runInNewContext(
  fs.readFileSync(path.join(__dirname, "../js/core/calculations.js"), "utf8"),
  context,
);

test("legacy debt balance follows capital after a payment is edited or deleted", () => {
  const beforeEdit = context.calc()[0];
  assert.equal(beforeEdit.cap, 400);
  assert.equal(beforeEdit.int, 50);
  assert.equal(beforeEdit.bal, 600);

  context.S.payments = [{
    ...context.S.payments[0],
    amount: 700,
    parts: { capital: 600, interest: 50, fees: 50 },
  }];
  const afterEdit = context.calc()[0];
  assert.equal(afterEdit.cap, 600);
  assert.equal(afterEdit.int, 50);
  assert.equal(afterEdit.bal, 400);

  context.S.payments = [];
  const afterDelete = context.calc()[0];
  assert.equal(afterDelete.cap, 0);
  assert.equal(afterDelete.int, 0);
  assert.equal(afterDelete.bal, 1000);
  assert.equal(afterDelete.intDue, 50);
  assert.equal(afterDelete.cuDue, 400);
});


test("historical backup reconciles 13 legacy debts and 18 payments without inventing interest splits", () => {
  const debtRows = [
    ["d01", 300000, 60000, null],
    ["d03", 500000, 50000, null],
    ["d02", 500000, 50000, null],
    ["d04", 1000000, 100000, null],
    ["d08", 1740000, 0, 580000],
    ["d10", 2560000, 0, 320000],
    ["d06", 3000000, 180000, null],
    ["d07", 1200000, 0, 300000],
    ["d11", 2000000, 0, null],
    ["d12", 3000000, 0, null],
    ["d-deimer", 500000, 0, null],
    ["d-edinson-new", 850000, 70000, null],
    ["d-jhon-new", 1300000, 0, 217000],
  ];
  const historicalDebts = debtRows.map(([id, initialAmount, monthlyInterest, installmentAmount], index) => ({
    id,
    name: `Deuda histórica ${index + 1}`,
    initialAmount,
    monthlyInterest,
    installmentAmount,
    totalInstallments: installmentAmount ? Math.ceil(initialAmount / installmentAmount) : null,
    priority: index + 1,
  }));
  const historicalPayments = [
    ["d01", "interes", 60000],
    ["d03", "capital", 50000],
    ["d02", "interes", 50000],
    ["d08", "cuota", 580000],
    ["d10", "mixto", 320000, { capital: 320000, interest: 0, fees: 0 }],
    ["d07", "cuota", 300000],
    ["d10", "cuota", 320000],
    ["d10", "cuota", 320000],
    ["d10", "cuota", 320000],
    ["d10", "cuota", 320000],
    ["d10", "cuota", 320000],
    ["d07", "cuota", 300000],
    ["d07", "cuota", 300000],
    ["d08", "cuota", 580000],
    ["d07", "mixto", 300000, { capital: 300000, interest: 0, fees: 0 }],
    ["d-jhon-new", "mixto", 215000, { capital: 215000, interest: 0, fees: 0 }],
    ["d01", "interes", 60000],
    ["d03", "interes", 50000],
  ].map(([debtId, type, amount, parts], index) => ({
    id: `historical-payment-${index + 1}`,
    debtId,
    date: "2026-11-17",
    type,
    amount,
    ...(parts ? { parts } : {}),
  }));

  context.S = { debts: historicalDebts, payments: historicalPayments };
  const debts = context.calc();
  const sum = (key) => debts.reduce((total, debt) => total + debt[key], 0);

  assert.equal(debts.length, 13);
  assert.equal(historicalPayments.length, 18);
  assert.equal(sum("initialAmount"), 18450000);
  assert.equal(sum("cap"), 4545000);
  assert.equal(sum("int"), 220000);
  assert.equal(sum("bal"), 13905000);
  assert.equal(debts.find(debt => debt.id === "d07").bal, 0);
  assert.equal(debts.find(debt => debt.id === "d08").bal, 580000);
  assert.equal(debts.find(debt => debt.id === "d10").bal, 640000);
});
