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

test("voided legacy payments remain in history but do not reduce debt or count interest", () => {
  context.S.payments = [
    {
      id: "voided-payment",
      debtId: "legacy-debt",
      date: "2026-11-18",
      amount: 500,
      type: "mixto",
      parts: { capital: 400, interest: 50, fees: 50 },
      isVoided: true,
    },
    {
      id: "active-payment",
      debtId: "legacy-debt",
      date: "2026-11-19",
      amount: 200,
      type: "capital",
    },
  ];

  const debt = context.calc()[0];
  assert.equal(debt.cap, 200);
  assert.equal(debt.int, 0);
  assert.equal(debt.bal, 800);
  assert.equal(debt.intDue, 50);
  assert.equal(context.S.payments.length, 2);
  assert.equal(context.S.payments[0].isVoided, true);
});
