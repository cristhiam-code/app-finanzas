const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.join(__dirname, "..");

test("linked legacy debts are counted once alongside active credit balances", () => {
  const context = {
    A: {},
    S: {
      creditContracts: [{
        id: "credit-1",
        sourceLegacyDebtId: "legacy-1",
        direction: "payable",
        status: "active",
        principal: 500,
      }],
      creditTransactions: [],
      creditInstallments: [],
      creditAllocations: [],
    },
  };
  context.globalThis = context;
  vm.createContext(context);
  vm.runInContext(
    fs.readFileSync(path.join(root, "js/features/credits.js"), "utf8"),
    context,
  );

  const summary = context.CreditModule.debtSummary([
    { id: "legacy-1", bal: 500, intDue: 40, cuDue: 100 },
    { id: "legacy-2", bal: 200, intDue: 20, cuDue: 30 },
  ]);

  assert.equal(summary.balance, 700);
  assert.equal(summary.pending, 50);
});
