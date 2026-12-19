const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

function run(month, debt, payments) {
  const context = {
    S: { debts: [{ id: "d1", name: "Deuda", initialAmount: 1000, monthlyInterest: 100, ...debt }], payments },
    mk: () => month,
    Finance: { parts: payment => payment.parts || { capital: 0, interest: 0, fees: 0 } },
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../js/core/calculations.js"), "utf8"), context);
  return context.calc()[0];
}
const pay = (date, interest) => ({ id: date + interest, debtId: "d1", date, amount: interest, parts: { capital: 0, interest, fees: 0 } });

test("el interés no pagado de meses anteriores se acumula", () => {
  const d = run("2026-03", { firstPaymentDate: "2026-01-10" }, []);
  assert.equal(d.intDue, 300);
  assert.equal(d.intBehind, 200);
});

test("un pago parcial en enero deja el resto pendiente en marzo", () => {
  const d = run("2026-03", { firstPaymentDate: "2026-01-10" }, [pay("2026-01-12", 100)]);
  assert.equal(d.intDue, 200);
});

test("pagar el acumulado en el mes actual lo deja en cero", () => {
  const d = run("2026-03", { firstPaymentDate: "2026-01-10" }, [pay("2026-03-05", 300)]);
  assert.equal(d.intDue, 0);
  assert.equal(d.intBehind, 0);
});

test("un pago adelantado descuenta los meses siguientes", () => {
  assert.equal(run("2026-02", { firstPaymentDate: "2026-01-10" }, [pay("2026-01-12", 250)]).intDue, 0);
  assert.equal(run("2026-03", { firstPaymentDate: "2026-01-10" }, [pay("2026-01-12", 250)]).intDue, 50);
});

test("los pagos anteriores al mes de inicio no se cuentan", () => {
  const d = run("2026-12", { firstPaymentDate: "2026-12-15" }, [pay("2026-11-20", 60)]);
  assert.equal(d.intDue, 100);
});

test("en el primer mes se comporta como antes", () => {
  assert.equal(run("2026-12", { firstPaymentDate: "2026-12-15" }, []).intDue, 100);
  assert.equal(run("2026-12", { firstPaymentDate: "2026-12-15" }, [pay("2026-12-15", 100)]).intDue, 0);
});

test("antes del primer mes no hay interés exigible", () => {
  assert.equal(run("2026-11", { firstPaymentDate: "2026-12-15" }, []).intDue, 0);
});

test("una deuda antigua sin fechas conserva el cálculo del mes", () => {
  assert.equal(run("2026-03", {}, []).intDue, 100);
  assert.equal(run("2026-03", {}, [pay("2026-03-02", 40)]).intDue, 60);
});

test("con la fecha de primer vencimiento también se acumula", () => {
  const d = run("2026-04", { firstDueDate: "2026-02-15" }, [pay("2026-02-15", 100)]);
  assert.equal(d.intDue, 200);
});

test("una deuda saldada no genera interés pendiente", () => {
  const d = run("2026-03", { firstPaymentDate: "2026-01-10", initialAmount: 100 }, [
    { id: "c", debtId: "d1", date: "2026-02-01", amount: 100, parts: { capital: 100, interest: 0, fees: 0 } },
  ]);
  assert.equal(d.intDue, 0);
});
