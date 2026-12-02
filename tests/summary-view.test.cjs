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
