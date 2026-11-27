const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const context = {
  esc: value => String(value),
  cop: value => String(value),
  mk: () => "2026-11",
  today: () => "2026-11-24",
};
vm.runInNewContext(
  fs.readFileSync(path.join(__dirname, "../js/features/monthly-plan.js"), "utf8"),
  context,
);

test("monthly plan includes relational credit installments but pauses extra-payment ranking", () => {
  const html = context.planHTML([
    { id: "legacy", name: "Deuda tradicional", act: true, bal: 2_000_000, intDue: 0, cuDue: 0, monthlyInterest: 20_000, estimatedMonthlyInterest: 20_000, interestStatus: "accruing", interestEstimateKnown: true, balanceType: "principal_only" },
  ], 1_000_000, 100_000, {
    month: "2026-11",
    ready: true,
    contracts: [{ id: "payable", name: "Crédito banco", direction: "payable", status: "active" }],
    installments: [{
      id: "i1", creditId: "payable", installmentNo: 1, dueDate: "2026-11-28",
      principalDue: 100_000, interestDue: 10_000, feesDue: 2_000, isCurrent: true,
    }],
    allocations: [],
  });
  assert.match(html, /Crédito banco/);
  assert.match(html, /no compara sus tasas con las deudas tradicionales/i);
  assert.doesNotMatch(html, /Reserva sugerida \(10% del excedente\)/);
  assert.doesNotMatch(html, /Abona a capital solo el excedente disponible/);
});

test("monthly plan deducts partial credit allocations and excludes receivables and future months", () => {
  const html = context.planHTML([], 1_000_000, 100_000, {
    month: "2026-11",
    ready: true,
    contracts: [
      { id: "payable", name: "Crédito por pagar", direction: "payable", status: "active" },
      { id: "receivable", name: "Préstamo por cobrar", direction: "receivable", status: "active" },
    ],
    installments: [
      { id: "i1", creditId: "payable", installmentNo: 1, dueDate: "2026-11-28", principalDue: 100_000, interestDue: 10_000, feesDue: 2_000, isCurrent: true },
      { id: "i2", creditId: "receivable", installmentNo: 1, dueDate: "2026-11-25", principalDue: 80_000, interestDue: 8_000, feesDue: 0, isCurrent: true },
      { id: "i3", creditId: "payable", installmentNo: 2, dueDate: "2026-12-28", principalDue: 100_000, interestDue: 10_000, feesDue: 0, isCurrent: true },
    ],
    allocations: [{ installmentId: "i1", principal: 40_000, interest: 10_000, fees: 0 }],
  });
  assert.match(html, /Crédito por pagar/);
  assert.match(html, /62000/);
  assert.doesNotMatch(html, /Préstamo por cobrar/);
  assert.doesNotMatch(html, /i3/);
  assert.match(html, /no compara sus tasas/i);
  assert.doesNotMatch(html, /Abona a capital solo el excedente disponible/);
});

test("monthly plan stops recommendations when credit installments cannot be verified", () => {
  const html = context.planHTML([], 1_000_000, 0, { ready: false, month: "2026-11" });
  assert.match(html, /no se pudieron verificar las cuotas de los créditos nuevos/i);
  assert.doesNotMatch(html, /Abona a capital solo el excedente disponible/);
});

test("monthly plan pauses recommendations when traditional debt payments are unclassified", () => {
  const html = context.planHTML([
    {
      id: "legacy", name: "Deuda con pago pendiente de conciliar", act: true,
      bal: 1_000_000, intDue: 0, cuDue: 100_000, monthlyInterest: 50_000,
      balanceProvisional: true, interestEstimateKnown: false,
    },
  ], 1_000_000, 100_000, { month: "2026-11", ready: true });
  assert.match(html, /No podemos preparar un plan fiable/);
  assert.doesNotMatch(html, /Abona a capital solo el excedente disponible/);
});


test("monthly plan pauses extra-payment recommendations when interest terms are unknown", () => {
  const html = context.planHTML([
    { id: "unknown", name: "Deuda sin condiciones confirmadas", act: true,
      bal: 500_000, intDue: 0, cuDue: 0, interestStatus: "unknown",
      interestEstimateKnown: false, balanceType: "unknown" },
  ], 1_000_000, 100_000, { month: "2026-11", ready: true });
  assert.match(html, /No podemos preparar un plan fiable todavía/);
  assert.doesNotMatch(html, /Abona a capital solo el excedente disponible/);
});

test("monthly plan can handle confirmed frozen-interest debts without inventing interest costs", () => {
  const html = context.planHTML([
    { id: "frozen", name: "Deuda con interés congelado", act: true,
      bal: 500_000, intDue: 0, cuDue: 0, monthlyInterest: 50_000,
      interestStatus: "frozen", interestEstimateKnown: true,
      balanceType: "consolidated_includes_interest" },
  ], 1_000_000, 100_000, { month: "2026-11", ready: true });
  assert.doesNotMatch(html, /Deuda con interés congelado · estimado/);
  assert.match(html, /No hay excedente prudente|Abona a capital solo el excedente disponible/);
});
