const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.join(__dirname, "..");
const actions = fs.readFileSync(path.join(root, "js/ui/actions.js"), "utf8");
const movementForms = fs.readFileSync(path.join(root, "js/ui/movement-forms.js"), "utf8");

test("debt initial capital is not editable after a payment exists", () => {
  assert.match(actions, /const hasPayments = S\.payments\.some\(payment => payment\.debtId === i\)/);
  assert.match(actions, /\.\.\.\(!hasPayments \? \[\{ k: "ia"/);
  assert.match(actions, /const initialAmount = hasPayments \? d\.initialAmount : num\(v\.ia\)/);
  assert.match(actions, /if \(!hasPayments\) update\.initialAmount = initialAmount/);
});

test("a debt with payment history cannot be deleted", () => {
  assert.match(actions, /if \(S\.payments\.some\(p => p\.debtId === id\)\) throw Error\("Esta deuda tiene pagos/);
});

test("editing a payment preserves and locks its original debt association", () => {
  assert.match(movementForms, /if \(existing && isPayment\) \{\s*\$\("field-d"\)\.disabled = true;/);
  assert.match(movementForms, /fixedDebt\.name = "d";\s*fixedDebt\.value = existing\.debtId;/);
  assert.match(movementForms, /input\.disabled = !debtMode \|\| \(existing && isPayment && \(key === "d" \|\| key === "paymentKind"\)\)/);
});

test("payment edits retain date locks and exact capital-interest-fee validation", () => {
  assert.match(movementForms, /checkOpen\(v\.date\);\s*if \(existing\) checkOpen\(existing\.date\);/);
  assert.match(movementForms, /Finance\.validatePayment\(payment\)/);
});
