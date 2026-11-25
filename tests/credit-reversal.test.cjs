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

test("anulled credit payments disappear from movements and monthly cash totals", () => {
  const state = {
    debts: [], expenses: [], payments: [], incomes: [], creditContracts: [],
    creditTransactions: [
      { id: "active", creditId: "c1", transactionType: "payment", date: "2026-11-10", amount: 150, principalAmount: 100, interestAmount: 40, feesAmount: 10, cashDirection: "outflow", isVoided: false },
      { id: "voided", creditId: "c1", transactionType: "payment", date: "2026-11-11", amount: 90, principalAmount: 60, interestAmount: 20, feesAmount: 10, cashDirection: "outflow", isVoided: true },
    ],
  };
  const movements = Finance.movements(state);
  assert.deepEqual(Array.from(movements, row => row.id), ["active"]);
  assert.equal(movements[0].deleteAction, "creditReversePayment");
  const month = Finance.month(state, "2026-11", movements);
  assert.equal(month.outgoing, 150);
  assert.equal(month.debtPaid, 150);
  assert.equal(month.result, -50);
});

test("credit disbursements remain protected and cannot be presented as payment reversals", () => {
  const state = {
    debts: [], expenses: [], payments: [], incomes: [], creditContracts: [],
    creditTransactions: [
      { id: "disbursement", creditId: "c1", transactionType: "disbursement", date: "2026-11-01", amount: 500, principalAmount: 500, interestAmount: 0, feesAmount: 0, cashDirection: "inflow" },
    ],
  };
  const row = Finance.movements(state)[0];
  assert.equal(row.transactionType, "disbursement");
  assert.equal(row.nonEditable, true);
  assert.equal(row.deleteAction, null);
});
