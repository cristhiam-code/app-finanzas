const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const context = {
  esc: value => String(value),
  cop: value => `$${Number(value).toLocaleString("en-US")}`,
};
vm.createContext(context);
vm.runInContext(
  fs.readFileSync(path.join(__dirname, "../js/ui/views.js"), "utf8"),
  context,
);

test("expense chart combines legacy and credit interest under one financial category", () => {
  const expenses = [
    { cat: "Mercado", amount: 353635 },
    { cat: "Gastos financieros", amount: 180000 },
    { cat: "Intereses y cargos de créditos", amount: 51971 },
    { cat: "Transporte", amount: 17000 },
    { cat: "Mecateo", amount: 8000 },
  ];
  const groups = context.expenseCategoryGroups(expenses);

  assert.deepEqual(
    JSON.parse(JSON.stringify(groups)),
    [
      { name: "Mercado", amount: 353635 },
      { name: "Intereses y cargos", amount: 231971 },
      { name: "Transporte", amount: 17000 },
      { name: "Mecateo", amount: 8000 },
    ],
  );
  assert.equal(groups.reduce((sum, group) => sum + group.amount, 0), 610606);
});

test("expense chart announces grouped totals and preserves separate ordinary categories", () => {
  const html = context.expenseCategoriesHTML([
    { cat: "Gastos financieros", amount: 180000 },
    { cat: "Intereses y cargos de créditos", amount: 51971 },
    { cat: "Mercado", amount: 353635 },
  ]);

  assert.match(html, /aria-label="Gastos clasificados \$585,606\./);
  assert.match(html, /Intereses y cargos<\/span><strong>\$231,971<\/strong>/);
  assert.match(html, /Mercado<\/span><strong>\$353,635<\/strong>/);
  assert.doesNotMatch(html, /Gastos financieros<\/span>/);
  assert.doesNotMatch(html, /Intereses y cargos de créditos<\/span>/);
});

test("summary uses dedicated fine-line icons for the four unchanged indicators", () => {
  for (const icon of ["banknote", "shoppingBag", "badgePercent", "scale"]) {
    assert.match(context.nucleoIcon(icon), /<svg class="lucide-icon"/);
  }
});

test("debt summary progress and principal use current-month debt payment aggregates", () => {
  const metrics = context.debtSummaryMetrics({
    debtPaid: 150,
    rows: [
      { source: "payments", parts: { capital: 80, interest: 15 } },
      { source: "creditTransactions", transactionType: "payment", direction: "expense", parts: { capital: 40 } },
      { source: "creditTransactions", transactionType: "payment", direction: "income", parts: { capital: 90 } },
      { source: "expenses", parts: { capital: 100 } },
    ],
  }, 100);

  assert.deepEqual(JSON.parse(JSON.stringify(metrics)), {
    paid: 150,
    paidPrincipal: 120,
    paidPercentage: 60,
  });
});

test("debt summary matches the approved card layout and masks all financial values", () => {
  const month = {
    debtPaid: 150,
    cashFlow: -75,
    result: 25,
    rows: [{ source: "payments", parts: { capital: 120 } }],
  };
  const visible = context.debtSummaryCard(1000, 100, month, "diciembre");

  assert.match(visible, /Tus deudas/);
  assert.match(visible, /Deuda total actual/);
  assert.match(visible, /Pendiente este mes/);
  assert.match(visible, /Pagado este mes/);
  assert.match(visible, /60 % de lo que tocaba pagar en diciembre/);
  assert.match(visible, /Capital abonado/);
  assert.match(visible, /data-i="debts">Ver deudas/);
  assert.match(visible, /flujo de caja es <strong>−\$75<\/strong> y el resultado, <strong>\+\$25<\/strong>/);

  vm.runInContext("debtCardValuesVisible = false", context);
  const hidden = context.debtSummaryCard(1000, 100, month, "diciembre");
  assert.match(hidden, />Mostrar</);
  assert.match(hidden, /Porcentaje oculto/);
  assert.doesNotMatch(hidden, /\$1,000|\$100|\$150|\$120|aria-valuenow=/);
  assert.match(hidden, /width:0%/);
});
