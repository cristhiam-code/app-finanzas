const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const actions = fs.readFileSync(path.join(root, "js/ui/actions.js"), "utf8");
const movementForms = fs.readFileSync(path.join(root, "js/ui/movement-forms.js"), "utf8");

function loadActions(state) {
  const context = {
    S: state,
    crypto: { randomUUID: () => "new-debt-id" },
    num: value => Number(String(value || "").replaceAll(",", "")) || 0,
  };
  context.form = (...args) => { context.submit = args[2]; };
  context.globalThis = context;
  vm.createContext(context);
  vm.runInContext(actions, context);
  return context;
}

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

test("creating and editing debts persist the validated first due date", async () => {
  const writes = [];
  const state = {
    debts: [],
    payments: [],
    db: { doc: path => ({
      set: async value => writes.push({ path, value }),
      update: async value => writes.push({ path, value }),
    }) },
  };
  const context = loadActions(state);
  vm.runInContext("A.addDebt()", context);
  await context.submit({
    name: "Préstamo",
    ia: "100000",
    mi: "0",
    fp: "2026-01-31",
    ca: "10000",
    tc: "10",
  });
  assert.equal(writes[0].value.firstDueDate, "2026-01-31");
  assert.equal(writes[0].value.dueDay, null);

  state.debts = [{
    id: "debt-1",
    name: "Préstamo",
    initialAmount: 100000,
    monthlyInterest: 0,
    firstPaymentDate: "2026-01-31",
    firstDueDate: "2026-01-31",
    dueDay: null,
    installmentAmount: 10000,
    totalInstallments: 10,
  }];
  vm.runInContext('A.editDebt("debt-1")', context);
  await context.submit({
    name: "Préstamo actualizado",
    ia: "100000",
    mi: "0",
    fp: "2026-02-28",
    ca: "12000",
    tc: "9",
  });
  assert.equal(writes[1].value.firstDueDate, "2026-02-28");
  assert.equal(writes[1].value.dueDay, null);
});

test("debt forms reject impossible first due dates before writing", async () => {
  const writes = [];
  const context = loadActions({
    debts: [],
    payments: [],
    db: { doc: () => ({ set: async value => writes.push(value) }) },
  });
  vm.runInContext("A.addDebt()", context);
  await assert.rejects(context.submit({
    name: "Préstamo",
    ia: "100000",
    mi: "0",
    fp: "2026-02-30",
    ca: "",
    tc: "",
  }), /fecha del primer vencimiento no es válida/i);
  assert.equal(writes.length, 0);
});

test("profile metadata defaults preserve old full names and prefer a saved display name", () => {
  const context = loadActions({});
  const defaults = context.profileValuesFromMetadata({
    full_name: "Ana María Pérez",
    display_name: "Anita",
    phone: "+57 300 123 4567",
  }, "");
  assert.equal(defaults.firstName, "Ana");
  assert.equal(defaults.lastName, "María Pérez");
  assert.equal(defaults.displayName, "Anita");
  assert.equal(defaults.phone, "+57 300 123 4567");
});

test("profile updates validate fields and preserve unrelated auth metadata", async () => {
  const context = loadActions({});
  let updatedMetadata;
  const saved = await context.saveProfileDetails({
    auth: { updateUser: async ({ data }) => { updatedMetadata = data; return { error: null }; } },
  }, { age_confirmed: true, existing_setting: "keep" }, {
    firstName: "  Ana  ",
    lastName: "Pérez",
    phone: "+57 300 123 4567",
    displayName: "Anita",
  });
  assert.equal(saved.fullName, "Ana Pérez");
  assert.equal(updatedMetadata.first_name, "Ana");
  assert.equal(updatedMetadata.last_name, "Pérez");
  assert.equal(updatedMetadata.phone, "+57 300 123 4567");
  assert.equal(updatedMetadata.full_name, "Ana Pérez");
  assert.equal(updatedMetadata.display_name, "Anita");
  assert.equal(updatedMetadata.age_confirmed, true);
  assert.equal(updatedMetadata.existing_setting, "keep");
});

test("profile updates reject invalid names and phone numbers before saving", async () => {
  const context = loadActions({});
  let updateCalled = false;
  const client = {
    auth: { updateUser: async () => { updateCalled = true; return { error: null }; } },
  };
  await assert.rejects(context.saveProfileDetails(client, {}, {
    firstName: "Ana",
    lastName: "Pérez",
    phone: "12abc",
    displayName: "Anita",
  }), /teléfono debe tener entre 7 y 15 dígitos/i);
  await assert.rejects(context.saveProfileDetails(client, {}, {
    firstName: "",
    lastName: "Pérez",
    phone: "",
    displayName: "Anita",
  }), /nombre es obligatorio/i);
  assert.equal(updateCalled, false);
});
