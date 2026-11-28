const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

function loadSimulator(simulations) {
  const context = {
    S: { agreementSimulations: simulations, agreementLoading: false },
    A: {},
    document: { addEventListener() {} },
  };
  context.globalThis = context;
  vm.runInNewContext(
    fs.readFileSync(path.join(__dirname, "../js/features/agreement-simulator.js"), "utf8"),
    context,
  );
  return context;
}

test("independent simulator renders all installments instead of truncating the schedule", () => {
  const schedule = Array.from({ length: 12 }, (_, index) => ({
    installmentNo: index + 1,
    dueDate: new Date(Date.UTC(2026, index, 18)).toISOString().slice(0, 10),
    openingBalance: 1_200_000 - index * 100_000,
    principalDue: 100_000,
    interestDue: 84_000 - index * 7_000,
    feesDue: 0,
    totalDue: 184_000 - index * 7_000,
  }));
  const context = loadSimulator([{
    id: "simulation-1",
    title: "Propuesta de prueba",
    status: "draft",
    terms: { interestMode: "balance", frequency: "monthly" },
    schedule,
    updatedAt: "2026-11-28T12:00:00.000Z",
  }]);

  const html = context.AgreementSimulator.html();
  assert.match(html, /Simulador de acuerdos/);
  assert.match(html, /no suman ingresos, gastos, pagos, deudas ni afectan tus indicadores/i);
  assert.match(html, /Ver cronograma completo \(12 cuotas\)/);
  assert.equal((html.match(/<tr>/g) || []).length, 13, "one header row plus all 12 installments");
  for (let installment = 1; installment <= 12; installment++) {
    assert.match(html, new RegExp(`<th>${installment}<\\/th>`));
  }
});

test("simulator exposes separate edit, duplicate, PDF, transfer and delete actions", () => {
  const context = loadSimulator([{
    id: "simulation-2",
    title: "Negociación",
    status: "proposed",
    terms: { interestMode: "fixed_installment", frequency: "monthly" },
    schedule: [{ installmentNo: 1, dueDate: "2026-12-18", openingBalance: 1000, principalDue: 1000, interestDue: 0, feesDue: 0, totalDue: 1000 }],
    updatedAt: "2026-11-28T12:00:00.000Z",
  }]);
  const html = context.AgreementSimulator.html();
  for (const action of ["agreementEdit", "agreementDuplicate", "agreementPdf", "agreementTransfer", "agreementDelete"]) {
    assert.match(html, new RegExp(`data-a="${action}"`));
  }
});

test("agreement PDF uses the native NÚCLEO jsPDF and AutoTable document system", () => {
  const source = fs.readFileSync(path.join(__dirname, "../js/features/agreement-simulator.js"), "utf8");
  assert.match(source, /jspdf@2\.5\.2/);
  assert.match(source, /jspdf-autotable@3\.8\.4/);
  assert.match(source, /new JsPDF\(\{orientation:"landscape",unit:"mm",format:"a4"\}\)/);
  assert.match(source, /doc\.autoTable\(/);
  assert.match(source, /PROPUESTA DE ACUERDO DE PAGO/);
  assert.match(source, /TOTAL DE LA PROPUESTA/);
  assert.match(source, /Propuesta no vinculante/);
  assert.doesNotMatch(source, /window\.open\("",\s*"_blank"\)/);
});
