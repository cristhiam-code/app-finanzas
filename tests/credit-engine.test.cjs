const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const context = {};
context.globalThis = context;
vm.runInNewContext(
  fs.readFileSync(path.join(__dirname, "../js/core/credit-engine.js"), "utf8"),
  context,
);
const CreditEngine = context.CreditEngine;
const plain = value => JSON.parse(JSON.stringify(value));

const baseContract = overrides => ({
  direction: "payable",
  principal: 1_200_000,
  startDate: "2026-01-01",
  firstDueDate: "2026-01-31",
  frequency: "monthly",
  installmentCount: 6,
  interestMode: "balance",
  rate: 0.02,
  rateUnit: "monthly_effective",
  fixedInterestAmount: 20_000,
  feePerInstallment: 0,
  singleInterestMode: "simple",
  ...overrides,
});

test("validates civil dates and creates anchored monthly schedules", () => {
  const schedule = CreditEngine.generateSchedule(baseContract({
    principal: 100,
    startDate: "2026-01-01",
    firstDueDate: "2026-01-31",
    installmentCount: 3,
    interestMode: "fixed_period",
    fixedInterestAmount: 0,
  }));
  assert.deepEqual(plain(schedule.map(row => row.dueDate)), ["2026-01-31", "2026-02-28", "2026-03-31"]);
  assert.deepEqual(plain(schedule.map(row => row.principalDue)), [33, 33, 34]);
  assert.equal(CreditEngine.parseDate("2026-02-29"), null);
});

test("generates four distinct amortization profiles and sums principal exactly", () => {
  const balance = CreditEngine.generateSchedule(baseContract({ interestMode: "balance" }));
  const fixedPeriod = CreditEngine.generateSchedule(baseContract({ interestMode: "fixed_period" }));
  const fixedInstallment = CreditEngine.generateSchedule(baseContract({ interestMode: "fixed_installment" }));
  const bullet = CreditEngine.generateSchedule(baseContract({
    interestMode: "single_due",
    frequency: "once",
    firstDueDate: "2026-07-01",
  }));

  assert.equal(balance.reduce((sum, row) => sum + row.principalDue, 0), 1_200_000);
  assert.equal(fixedPeriod.reduce((sum, row) => sum + row.principalDue, 0), 1_200_000);
  assert.equal(fixedInstallment.reduce((sum, row) => sum + row.principalDue, 0), 1_200_000);
  assert.equal(bullet.length, 1);
  assert.equal(bullet[0].principalDue, 1_200_000);
  assert.ok(balance[0].totalDue > balance.at(-1).totalDue);
  assert.equal(fixedPeriod[0].interestDue, 20_000);
  assert.equal(fixedPeriod.at(-1).interestDue, 20_000);
  assert.ok(Math.abs(fixedInstallment[0].totalDue - fixedInstallment.at(-1).totalDue) <= 5);
  assert.ok(bullet[0].interestDue > 0);
});

test("supports weekly and 15-day due dates", () => {
  const weekly = CreditEngine.generateSchedule(baseContract({
    principal: 400,
    frequency: "weekly",
    installmentCount: 3,
    interestMode: "fixed_period",
    fixedInterestAmount: 0,
  }));
  const biweekly = CreditEngine.generateSchedule(baseContract({
    principal: 400,
    frequency: "biweekly",
    installmentCount: 3,
    interestMode: "fixed_period",
    fixedInterestAmount: 0,
  }));
  assert.deepEqual(plain(weekly.map(row => row.dueDate)), ["2026-01-31", "2026-02-07", "2026-02-14"]);
  assert.deepEqual(plain(biweekly.map(row => row.dueDate)), ["2026-01-31", "2026-02-15", "2026-03-02"]);
});

test("automatically applies partial payments to the oldest due installment", () => {
  const schedule = CreditEngine.generateSchedule(baseContract({
    principal: 600,
    startDate: "2026-01-01",
    firstDueDate: "2026-01-31",
    installmentCount: 3,
    interestMode: "fixed_period",
    fixedInterestAmount: 20,
  }));
  const result = CreditEngine.allocatePayment(schedule, [], 50, "2026-01-31");
  assert.deepEqual(plain(result.allocations), [{ installmentNo: 1, principal: 30, interest: 20, fees: 0 }]);
  assert.equal(result.applied, 50);
  assert.equal(result.unallocated, 0);
  assert.equal(CreditEngine.installmentState(schedule[0], result.allocations, "2026-01-31").status, "partial");
  assert.equal(CreditEngine.installmentState(schedule[0], result.allocations, "2026-02-01").status, "overdue");
});

test("manual allocations reject excess and future dates unless marked as advance", () => {
  const schedule = CreditEngine.generateSchedule(baseContract({
    principal: 200,
    startDate: "2026-01-01",
    firstDueDate: "2026-02-01",
    installmentCount: 2,
    interestMode: "fixed_period",
    fixedInterestAmount: 0,
  }));
  assert.throws(() => CreditEngine.allocatePayment(schedule, [], 50, "2026-01-15", {
    method: "manual",
    allocations: [{ installmentNo: 1, principal: 50 }],
  }), /cuota futura/);
  assert.throws(() => CreditEngine.allocatePayment(schedule, [], 150, "2026-02-01", {
    method: "manual",
    allocations: [{ installmentNo: 1, principal: 150 }],
  }), /supera el saldo/);
});

test("recasts only future installments after an extraordinary principal payment", () => {
  const contract = baseContract({ interestMode: "fixed_installment" });
  const schedule = CreditEngine.generateSchedule(contract);
  const revised = CreditEngine.recastSchedule(contract, schedule, [], 100_000, {
    reductionMode: "installment",
    asOfDate: "2026-02-01",
  });
  assert.equal(revised.length, schedule.length);
  assert.equal(revised[0].dueDate, schedule[0].dueDate);
  assert.equal(revised.reduce((sum, row) => sum + row.principalDue, 0), 1_100_000);
  assert.ok(revised[1].totalDue < schedule[1].totalDue);
});

test("recasts a single-due credit after an early principal payment", () => {
  const contract = baseContract({
    interestMode: "single_due",
    frequency: "once",
    principal: 1_000_000,
    startDate: "2026-01-01",
    firstDueDate: "2026-12-31",
    rate: 0.12,
    rateUnit: "annual_effective",
    feePerInstallment: 5_000,
  });
  const original = CreditEngine.generateSchedule(contract);
  const revised = CreditEngine.recastSchedule(contract, original, [], 200_000, {
    reductionMode: "installment",
    asOfDate: "2026-07-01",
  });
  assert.equal(revised.length, 1);
  assert.equal(revised[0].principalDue, 800_000);
  assert.equal(revised[0].dueDate, "2026-12-31");
  assert.ok(revised[0].interestDue < original[0].interestDue);
  assert.equal(revised[0].feesDue, 5_000);
});

test("rejects recasting a single-due credit after a due installment allocation", () => {
  const contract = baseContract({
    interestMode: "single_due",
    frequency: "once",
    principal: 1_000,
    startDate: "2026-01-01",
    firstDueDate: "2026-12-31",
  });
  const schedule = CreditEngine.generateSchedule(contract);
  assert.throws(() => CreditEngine.recastSchedule(contract, schedule, [
    { installmentNo: 1, principal: 100, interest: 0, fees: 0 },
  ], 50, {
    reductionMode: "installment",
    asOfDate: "2026-07-01",
  }), /pago parcial del vencimiento único/);
});

test("rejects malformed or contradictory credit terms", () => {
  assert.throws(() => CreditEngine.generateSchedule(baseContract({ principal: 0 })), /capital/);
  assert.throws(() => CreditEngine.generateSchedule(baseContract({
    frequency: "once",
    interestMode: "balance",
  })), /frecuencia recurrente/);
});

test("supports consecutive partial payments without over-allocating a component", () => {
  const schedule = CreditEngine.generateSchedule(baseContract({
    principal: 300,
    startDate: "2026-01-01",
    firstDueDate: "2026-01-31",
    installmentCount: 3,
    interestMode: "fixed_period",
    fixedInterestAmount: 20,
  }));
  const first = CreditEngine.allocatePayment(schedule, [], 10, "2026-01-31");
  const second = CreditEngine.allocatePayment(schedule, first.allocations, 15, "2026-01-31");
  const combined = [...first.allocations, ...second.allocations];
  assert.deepEqual(plain(combined), [
    { installmentNo: 1, principal: 0, interest: 10, fees: 0 },
    { installmentNo: 1, principal: 0, interest: 10, fees: 0 },
    { installmentNo: 1, principal: 5, interest: 0, fees: 0 },
  ]);
  const state = CreditEngine.installmentState(schedule[0], combined, "2026-01-31");
  assert.equal(state.paidAmount, 25);
  assert.equal(state.remainingAmount, schedule[0].totalDue - 25);
  assert.equal(state.status, "partial");
});

test("combines a partial installment payment with an extraordinary principal reduction", () => {
  const contract = baseContract({
    principal: 1_200_000,
    startDate: "2026-01-01",
    firstDueDate: "2026-01-31",
    installmentCount: 6,
    interestMode: "balance",
    rate: 0.02,
    rateUnit: "monthly_effective",
  });
  const schedule = CreditEngine.generateSchedule(contract);
  const partial = CreditEngine.allocatePayment(schedule, [], 30_000, "2026-01-31");
  const revised = CreditEngine.recastSchedule(
    contract,
    schedule,
    partial.allocations,
    100_000,
    { reductionMode: "installment", asOfDate: "2026-01-31" },
  );
  const frozen = revised.find(row => row.installmentNo === 1);
  const future = revised.filter(row => row.installmentNo !== 1);
  const paidPrincipal = partial.allocations.reduce((sum, row) => sum + row.principal, 0);
  assert.equal(frozen.principalDue, schedule[0].principalDue);
  assert.equal(frozen.interestDue, schedule[0].interestDue);
  assert.equal(future.reduce((sum, row) => sum + row.principalDue, 0),
    1_200_000 - paidPrincipal - 100_000 - (schedule[0].principalDue - paidPrincipal));
  assert.equal(revised.reduce((sum, row) => sum + row.principalDue, 0), 1_100_000);
  assert.equal(revised[0].dueDate, schedule[0].dueDate);
});

test("rejects automatic overpayment when no future installment is eligible", () => {
  const schedule = CreditEngine.generateSchedule(baseContract({
    principal: 100,
    startDate: "2026-01-01",
    firstDueDate: "2026-01-31",
    installmentCount: 1,
    interestMode: "fixed_period",
    fixedInterestAmount: 0,
  }));
  const result = CreditEngine.allocatePayment(schedule, [], 150, "2026-01-31");
  assert.equal(result.applied, 100);
  assert.equal(result.unallocated, 50);
});
