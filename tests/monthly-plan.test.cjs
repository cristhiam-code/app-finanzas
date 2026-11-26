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

test("monthly plan reserves unpaid current payable-credit installments", () => {
  const html = context.planHTML([], 1_000_000, 100_000, {
    month: "2026-11",
    asOfDate: "2026-11-24",
    ready: true,
    contracts: [
      { id: "payable", name: "Crédito banco", direction: "payable", status: "active" },
      { id: "receivable", name: "Préstamo a tercero", direction: "receivable", status: "active" },
    ],
    installments: [
      { id: "i1", creditId: "payable", installmentNo: 1, dueDate: "2026-11-28", principalDue: 100_000, interestDue: 10_000, feesDue: 2_000, isCurrent: true },
      { id: "i2", creditId: "receivable", installmentNo: 1, dueDate: "2026-11-25", principalDue: 80_000, interestDue: 8_000, feesDue: 0, isCurrent: true },
      { id: "i3", creditId: "payable", installmentNo: 2, dueDate: "2026-12-28", principalDue: 100_000, interestDue: 10_000, feesDue: 0, isCurrent: true },
    ],
    allocations: [
      { installmentId: "i1", principal: 40_000, interest: 10_000, fees: 0 },
    ],
  });

  assert.match(html, /Crédito banco/);
  assert.match(html, /62000/);
  assert.doesNotMatch(html, /Préstamo a tercero/);
  assert.doesNotMatch(html, /i3/);
});

test("monthly plan warns when credit installments could not be verified", () => {
  const html = context.planHTML([], 1_000_000, 0, { ready: false, month: "2026-11" });
  assert.match(html, /No pudimos verificar las cuotas/);
});


test("monthly plan clarifies that net monthly flow is not total available cash", () => {
  const html = context.planHTML([], 500_000, 650_000, {
    month: "2026-11",
    ready: true,
    contracts: [],
    installments: [],
    allocations: [],
  });
  assert.match(html, /Flujo neto registrado del mes: -150000/);
  assert.match(html, /No representa el saldo total de tus cuentas/);
  assert.match(html, /no deja un valor positivo para nuevas asignaciones/);
});
