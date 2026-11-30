const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const context = { S: { debts: [], payments: [] }, mk: () => "2026-02" };
vm.createContext(context);
vm.runInContext(
  fs.readFileSync(path.join(__dirname, "../js/core/calculations.js"), "utf8"),
  context,
);

test("monthly first due date repeats on its anchor day", () => {
  assert.equal(context.monthlyDebtDueDate({ firstDueDate: "2026-01-15" }, "2026-02"), "2026-02-15");
  assert.equal(context.monthlyDebtDueDate({ firstDueDate: "2026-01-15" }, "2026-03"), "2026-03-15");
});

test("month-end anchors clamp safely in shorter months", () => {
  assert.equal(context.monthlyDebtDueDate({ firstDueDate: "2026-01-31" }, "2026-02"), "2026-02-28");
  assert.equal(context.monthlyDebtDueDate({ dueDay: 31 }, "2026-02"), "2026-02-28");
});

test("no due date is generated before the first contractual due month", () => {
  assert.equal(context.monthlyDebtDueDate({ firstDueDate: "2026-03-10" }, "2026-02"), null);
});

test("invalid calendar dates are rejected instead of silently reprogrammed", () => {
  assert.equal(context.monthlyDebtDueDate({ firstDueDate: "2026-02-30" }, "2026-03"), null);
});
