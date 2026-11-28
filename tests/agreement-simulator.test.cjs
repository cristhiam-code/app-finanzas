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
  assert.ok(source.includes('new JsPDF({orientation:"portrait",unit:"mm",format:"letter"})'));
  assert.doesNotMatch(source, /orientation:"landscape",unit:"mm",format:"a4"/);
  assert.match(source, /doc\.autoTable\(/);
  assert.match(source, /PROPUESTA DE ACUERDO DE PAGO/);
  assert.ok(source.includes('"Propuesta de acuerdo de pago"'));
  assert.ok(source.includes('"Simulación orientativa. No registra, crea ni modifica obligaciones en NÚCLEO."'));
  assert.doesNotMatch(source, /window\.open\("",\s*"_blank"\)/);
});

test("agreement PDF reconciles every installment and summary totals with the schedule", () => {
  const context = loadSimulator([]);
  const rows = Array.from({ length: 12 }, (_, index) => {
    const principalDue = 191_250;
    const interestDue = 160_650 - index * 13_387.5;
    return {
      installmentNo: index + 1,
      principalDue,
      interestDue,
      feesDue: 0,
      totalDue: principalDue + interestDue,
    };
  });

  const totals = context.AgreementSimulator.assertPdfScheduleIntegrity(rows);
  assert.equal(totals.principal, rows.reduce((sum, row) => sum + Math.round(row.principalDue), 0));
  assert.equal(totals.interest, rows.reduce((sum, row) => sum + Math.round(row.interestDue), 0));
  assert.equal(totals.fees, 0);
  assert.equal(totals.total, rows.reduce((sum, row) => sum + Math.round(row.totalDue), 0));
  for (const row of rows) {
    assert.equal(Math.round(row.principalDue) + Math.round(row.interestDue), Math.round(row.totalDue));
  }

  const inconsistent = rows.map(row => ({ ...row }));
  inconsistent[4].totalDue += 1;
  assert.throws(
    () => context.AgreementSimulator.assertPdfScheduleIntegrity(inconsistent),
    /total de la cuota 5 no coincide/i,
  );
});

test("agreement PDF layout uses full-width compact tables and one disclaimer", () => {
  const source = fs.readFileSync(path.join(__dirname, "../js/features/agreement-simulator.js"), "utf8");
  assert.match(source, /tableWidth:usable/);
  assert.match(source, /showHead:"everyPage"/);
  assert.match(source, /minCellHeight:4\.8/);
  assert.match(source, /foot,\s*showHead/);
  assert.ok(source.includes('"Simulación orientativa. No registra, crea ni modifica obligaciones en NÚCLEO."'));
  assert.match(source, /monthNames = \["ene","feb","mar","abr","may","jun","jul","ago","sep","oct","nov","dic"\]/);
  assert.match(source, /efectivo mensual/);
  assert.ok(source.includes("rateDisplayParts = {prefix,suffix}"));
  assert.match(source, /drawContinuationHeader/);
  assert.match(source, /personName.*counterpartyName.*creditorName.*debtorName/);
  assert.doesNotMatch(source, /Sept\./);
});

test("agreement PDF uses portrait Letter, 15 mm safe margins and DD/MM/YYYY dates", () => {
  const source = fs.readFileSync(path.join(__dirname, "../js/features/agreement-simulator.js"), "utf8");
  assert.ok(source.includes('new JsPDF({orientation:"portrait",unit:"mm",format:"letter"})'));
  assert.ok(source.includes('const marginX = 15, marginY = 15, contentWidth = pageWidth-marginX*2'));
  assert.ok(source.includes('doc.roundedRect(marginX,marginY,contentWidth,15'));
  assert.ok(source.includes('return String(date.getDate()).padStart(2,"0") + "/" + String(date.getMonth()+1).padStart(2,"0") + "/" + date.getFullYear()'));
  assert.ok(source.includes('const quotaWidth = 12, dateWidth = 26'));
  assert.ok(source.includes('const moneyWidth = (usable-quotaWidth-dateWidth)/moneyColumnCount'));
  assert.ok(source.includes('Array(moneyColumnCount).fill(moneyWidth)'));
  assert.ok(source.includes('margin:{top:25,right:marginX,bottom:marginY,left:marginX}'));
  assert.ok(source.includes("pageHeight-20"));
  assert.doesNotMatch(source, /orientation:"landscape",unit:"mm",format:"a4"/);
  assert.ok(source.includes("pageHeight-16"));
  assert.ok(source.includes('data.cell.styles.halign="right"'));
  assert.ok(source.includes('new JsPDF({orientation:"portrait",unit:"mm",format:"letter"})'));
});

test("final agreement PDF labels, totals alignment, explanatory note and page numbering", () => {
  const source = fs.readFileSync(path.join(__dirname, "../js/features/agreement-simulator.js"), "utf8");
  assert.ok(source.includes('doc.text("Preparada para: " + properName(item.title)'));
  assert.doesNotMatch(source, /label:"ROL"|value:role|"Deudor"|"Acreedor"/);
  assert.ok(source.includes('"PARÁMETROS DE LA SIMULACIÓN"'));
  assert.ok(source.includes('"Simulación orientativa. No registra, crea ni modifica obligaciones en NÚCLEO."'));
  assert.ok(source.includes('rateDisplayParts.prefix + "aprox. " + rateDisplayParts.suffix'));
  assert.ok(source.includes('data.section==="foot" && data.column.index===1) data.cell.styles.halign="left"'));
  assert.ok(source.includes('data.section==="foot" && data.column.index>=3) data.cell.styles.halign="right"'));
  assert.ok(source.includes('Interés calculado por períodos mensuales completos sobre el saldo inicial de cada cuota.'));
  assert.ok(source.includes('"Página "+page+" de "+totalPages'));
});


test("agreement schedule table fits the modal without horizontal overflow", () => {
  const styles = fs.readFileSync(path.join(__dirname, "../css/agreement-simulator.css"), "utf8");
  assert.match(styles, /\.credit-table\s*\{[^}]*min-width:0;[^}]*table-layout:fixed/s);
  assert.match(styles, /\.credit-table-wrap\s*\{\s*overflow-x:hidden;/);
  assert.match(styles, /\.credit-table td\s*\{[^}]*overflow-wrap:anywhere/s);
});
