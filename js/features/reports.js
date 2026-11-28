// REPORTES: resumen en pantalla y extracto bancario PDF de NÚCLEO.
let pdfLibrariesPromise;

function loadPdfLibraries() {
  if (window.jspdf?.jsPDF && window.jspdf.jsPDF.API.autoTable) {
    return Promise.resolve(window.jspdf.jsPDF);
  }
  if (pdfLibrariesPromise) return pdfLibrariesPromise;

  const loadScript = (src) => new Promise((resolve, reject) => {
    const existing = [...document.scripts].find(s => s.src === src);
    if (existing?.dataset.loaded === "true") return resolve();
    const script = existing || document.createElement("script");
    script.src = src;
    script.onload = () => { script.dataset.loaded = "true"; resolve(); };
    script.onerror = () => reject(Error("No se pudo cargar el generador PDF. Revisa tu conexión."));
    if (!existing) document.head.appendChild(script);
  });

  pdfLibrariesPromise = (async () => {
    await loadScript("https://cdn.jsdelivr.net/npm/jspdf@2.5.2/dist/jspdf.umd.min.js");
    await loadScript("https://cdn.jsdelivr.net/npm/jspdf-autotable@3.8.4/dist/jspdf.plugin.autotable.min.js");
    if (!window.jspdf?.jsPDF?.API?.autoTable) throw Error("El generador de tablas PDF no está disponible.");
    return window.jspdf.jsPDF;
  })().catch(error => {
    pdfLibrariesPromise = null;
    throw error;
  });
  return pdfLibrariesPromise;
}

async function exportarExtractoPDF() {
  const key = S.viewM || mk();
  const JsPDF = await loadPdfLibraries();
  // Releer el estado después de cargar la librería para incluir los datos más recientes.
  const month = Finance.month(S, key);
  let holderName = "";
  try {
    const client = await supaClient();
    const { data, error } = await client.auth.getUser();
    if (error) throw error;
    holderName = String(data.user?.user_metadata?.full_name || "").trim();
  } catch (error) {
    console.warn("No se pudo consultar el nombre del titular para el extracto:", error);
  }
  holderName = holderName || S.email || "Usuario de NÚCLEO";
  const holderEmail = S.email || "";
  const doc = new JsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const blue = [30, 58, 138];
  const ink = [30, 41, 59];
  const muted = [100, 116, 139];
  const line = [219, 226, 239];
  const paper = [248, 250, 255];
  // Evita espacios no separables/símbolos Unicode que Helvetica puede dibujar mal en PDF.
  const money = value => "$ " + new Intl.NumberFormat("es-CO", {
    maximumFractionDigits: 0, useGrouping: true
  }).format(Math.round(Number(value) || 0));
  // Formato numérico compacto: evita que la fecha se corte en la columna.
  const dateLabel = value => {
    if (!value) return "—";
    const [y, m, d] = String(value).slice(0, 10).split("-").map(Number);
    return [String(d).padStart(2, "0"), String(m).padStart(2, "0"), String(y)].join("/");
  };
  const monthLabel = mLabel(key);
  const issued = new Date().toLocaleString("es-CO", {
    day: "2-digit", month: "long", year: "numeric",
    hour: "2-digit", minute: "2-digit"
  });
  const movementType = item => {
    if (item.source === "payments") return "Pago de deuda";
    if (item.source === "incomeCost") return "Costo asociado";
    if (item.source === "incomes") return item.kind === "loan" ? "Préstamo recibido" : "Ingreso propio";
    if (item.source === "creditTransactions") return item.transactionType === "disbursement"
      ? "Desembolso de crédito"
      : item.direction === "income" ? "Pago recibido de crédito" : "Pago de crédito";
    return "Gasto";
  };
  const rows = month.rows.map(item => {
    const category = item.source === "incomes"
      ? (item.kind === "loan" ? "Préstamo recibido" : "Ingreso propio")
      : item.cat || "Sin categoría";
    let description;
    if (item.source === "payments") {
      description = item.note?.trim()
        ? item.note.trim() + " · Deuda: " + item.title
        : "Abono a deuda: " + item.title;
    } else if (item.source === "creditTransactions") {
      description = (item.transactionType === "disbursement" ? "Desembolso de crédito: " : "Pago de crédito: ") + item.title +
        ` · Capital ${money(item.parts.capital)} · intereses ${money(item.parts.interest)} · cargos ${money(item.parts.fees)}`;
    } else if (item.source === "incomeCost") {
      description = "Costo de: " + String(item.title || "").replace(/^Costo · /, "");
    } else if (item.source === "incomes") {
      description = "Ingreso: " + item.title;
    } else {
      description = item.note?.trim() || "Sin descripción";
    }
    return [
      dateLabel(item.date),
      category,
      description,
      movementType(item),
      (item.direction === "income" ? "+ " : "- ") + money(item.amount)
    ];
  });

  // Cabecera institucional premium; las páginas siguientes usan un membrete compacto.
  const drawBrand = (compact = false) => {
    if (!compact) {
      doc.setFillColor(...blue);
      doc.rect(0, 0, pageWidth, 59, "F");
      try {
        const logo = doc.__nucleoLogo;
        if (logo?.complete && logo.naturalWidth) doc.addImage(logo, "PNG", 15, 10, 15, 15);
      } catch (_) {}
      doc.setTextColor(255, 255, 255);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(20);
      doc.text("NÚCLEO", 34, 20);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7);
      doc.setTextColor(220, 231, 255);
      doc.text("FINANZAS PERSONALES", 34, 26);
      doc.setDrawColor(100, 125, 184);
      doc.setLineWidth(0.35);
      doc.line(15, 32, pageWidth - 15, 32);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(7);
      doc.setTextColor(220, 231, 255);
      doc.text("TU ACTIVIDAD FINANCIERA", 15, 40);
      doc.setFontSize(21);
      doc.setTextColor(255, 255, 255);
      doc.text(monthLabel.charAt(0).toUpperCase() + monthLabel.slice(1), 15, 50);
      const [year, monthNumber] = key.split("-").map(Number);
      const lastDay = new Date(year, monthNumber, 0).getDate();
      const range = "01 – " + String(lastDay).padStart(2, "0") + " " +
        new Date(year, monthNumber - 1, 1).toLocaleDateString("es-CO", { month: "long" }) + " " + year;
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);
      doc.setTextColor(220, 231, 255);
      doc.text(range, pageWidth - 15, 50, { align: "right" });
      doc.setFontSize(7);
      doc.setFont("helvetica", "bold");
      doc.text("EXTRACTO MENSUAL", pageWidth - 15, 17, { align: "right" });
      return;
    }
    try {
      const logo = doc.__nucleoLogo;
      if (logo?.complete && logo.naturalWidth) doc.addImage(logo, "PNG", 15, 12, 12, 12);
    } catch (_) {}
    doc.setTextColor(...blue);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(16);
    doc.text("NÚCLEO", 31, 21);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);
    doc.setTextColor(...muted);
    doc.text("FINANZAS PERSONALES", 31, 26);
    doc.setDrawColor(...blue);
    doc.setLineWidth(0.7);
    doc.line(15, 34, pageWidth - 15, 34);
  };

  // Cargar el icono original sin impedir la descarga si no está disponible.
  try {
    const logo = new Image();
    logo.src = new URL("icons/apple-touch-icon.png", document.baseURI).href;
    await new Promise(resolve => {
      if (logo.complete) return resolve();
      logo.onload = resolve;
      logo.onerror = resolve;
    });
    if (logo.complete && logo.naturalWidth) doc.__nucleoLogo = logo;
  } catch (_) {}

  drawBrand();
  // Bloque de titular separado de la cabecera para facilitar la lectura.
  const holderY = 65;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  const holderLines = doc.splitTextToSize(holderName, pageWidth - 58).slice(0, 2);
  const holderHeight = 14 + holderLines.length * 4.5;
  doc.setFillColor(...paper);
  doc.setDrawColor(...line);
  doc.roundedRect(15, holderY, pageWidth - 30, holderHeight, 2, 2, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7);
  doc.setTextColor(...muted);
  doc.text("TITULAR DEL EXTRACTO", 19, holderY + 6);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(...ink);
  doc.text(holderLines, 19, holderY + 11);
  if (holderEmail) {
    doc.setFontSize(7);
    doc.setTextColor(...muted);
    doc.text(holderEmail, 19, holderY + 11 + holderLines.length * 4.5);
  }
  doc.setFontSize(7);
  doc.setTextColor(...muted);
  doc.text("Generado: " + issued, pageWidth - 19, holderY + 6, { align: "right" });
  const periodY = holderY + holderHeight;

  // Tres bloques de resumen, usando los mismos cálculos de la aplicación.
  const cardY = periodY + 9, cardH = 27, gap = 3, cardW = (pageWidth - 30 - gap * 3) / 4;
  const cards = [
    { label: "INGRESOS PROPIOS", value: money(month.ownIncome), color: [53, 96, 77] },
    { label: "SALIDAS DE DINERO", value: money(month.outgoing), color: [170, 78, 53] },
    { label: "FLUJO DE CAJA", value: money(month.cashFlow), color: [65, 92, 130] },
    { label: "RESULTADO DEL MES", value: money(month.result), color: blue }
  ];
  cards.forEach((card, i) => {
    const x = 15 + i * (cardW + gap);
    const isNet = i === 3;
    doc.setFillColor(...(isNet ? blue : paper));
    doc.setDrawColor(...(isNet ? blue : line));
    doc.roundedRect(x, cardY, cardW, cardH, 2, 2, "FD");
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);
    doc.setTextColor(...(isNet ? [225, 233, 255] : muted));
    doc.text(card.label, x + 3, cardY + 7);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.setTextColor(...(isNet ? [255, 255, 255] : card.color));
    doc.text(card.value, x + 3, cardY + 18, { maxWidth: cardW - 6 });
  });

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(...muted);
  const countY = cardY + cardH + 7;
  doc.text("Movimientos incluidos: " + month.rows.length, 15, countY);
  doc.text("Valores expresados en pesos colombianos (COP)", pageWidth - 15, countY, { align: "right" });
  const creditRows = month.rows.filter(item => item.source === "creditTransactions");
  const hasLoan = month.incomes.some(item => item.kind === "loan");
  const hasCreditCapital = creditRows.some(item => item.parts.capital > 0);
  if (hasLoan || hasCreditCapital) {
    doc.setFontSize(7);
    doc.text("* El flujo incluye capital de créditos; el capital nuevo no forma parte del resultado financiero.", 15, countY + 4.5);
  }

  const tableStartY = countY + (hasLoan || hasCreditCapital ? 10 : 5);
  doc.autoTable({
    startY: tableStartY,
    head: [["Fecha", "Categoría", "Descripción", "Tipo", "Monto"]],
    body: rows.length ? rows : [["—", "—", "No hay movimientos registrados en este período", "—", "—"]],
    theme: "grid",
    rowPageBreak: "avoid",
    margin: { top: 39, right: 15, bottom: 19, left: 15 },
    styles: {
      font: "helvetica", fontSize: 8, cellPadding: 3,
      textColor: ink, lineColor: line, lineWidth: 0.15,
      overflow: "linebreak", valign: "middle"
    },
    headStyles: { fillColor: blue, textColor: [255, 255, 255], fontStyle: "bold" },
    alternateRowStyles: { fillColor: [239, 244, 255] },
    columnStyles: {
      0: { cellWidth: 25, halign: "center", overflow: "ellipsize" },
      1: { cellWidth: 32, overflow: "linebreak" },
      2: { cellWidth: 59, overflow: "linebreak" },
      3: { cellWidth: 34, overflow: "linebreak" },
      4: { cellWidth: 30, halign: "right", overflow: "ellipsize" }
    },
    didParseCell(data) {
      if (data.column.index === 4) { data.cell.styles.halign = "right"; data.cell.styles.cellPadding = { top: 2.5, right: 2, bottom: 2.5, left: 1 }; }
      if (data.section === "body" && data.column.index === 3) {
        const type = String(data.cell.raw);
        const item = month.rows[data.row.index];
        data.cell.styles.textColor = item?.direction === "income"
          ? [53, 120, 78]
          : type === "Pago de deuda" ? [82, 101, 155] : [170, 78, 53];
        data.cell.styles.fontStyle = "bold";
      }
      if (data.section === "body" && data.column.index === 4) {
        data.cell.styles.halign = "right";
        if (String(data.cell.raw).startsWith("+")) data.cell.styles.textColor = [53, 120, 78];
        if (String(data.cell.raw).startsWith("-")) data.cell.styles.textColor = [170, 78, 53];
      }
    },
    didDrawPage(data) {
      if (data.pageNumber > 1) drawBrand(true);
      doc.setDrawColor(...line);
      doc.line(15, pageHeight - 15, pageWidth - 15, pageHeight - 15);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7);
      doc.setTextColor(...muted);
      doc.text("NÚCLEO Finanzas · Emitido: " + issued, 15, pageHeight - 9);
      doc.text("Página " + data.pageNumber, pageWidth - 15, pageHeight - 9, { align: "right" });
    }
  });

  doc.save("Nucleo_Extracto_" + key + ".pdf");
}

A.exportPdf = async () => {
  const button = document.querySelector('[data-a="exportPdf"]');
  if (button) { button.disabled = true; button.textContent = "Preparando PDF…"; }
  try {
    await exportarExtractoPDF();
    toast("Extracto PDF generado");
  } catch (error) {
    toast(error.message || "No se pudo generar el PDF", "err");
  } finally {
    if (button) { button.disabled = false; button.textContent = "Descargar extracto PDF"; }
  }
};

A.reporte = () => {
  const key = S.viewM || mk(), month = Finance.month(S, key);
  const categories = month.expenses.reduce((map, e) => { map[e.cat] = (map[e.cat] || 0) + e.amount; return map; }, {});
  const payments = S.payments.filter(p => p.date.startsWith(key));
  const interest = payments.reduce((s, p) => s + Finance.parts(p).interest, 0);
  const capital = payments.reduce((s, p) => s + Finance.parts(p).capital, 0);
  const fees = payments.reduce((s, p) => s + Finance.parts(p).fees, 0);
  const creditRows = Finance.movements(S).filter(item => item.source === "creditTransactions" && item.date.startsWith(key));
  const creditCapitalIn = creditRows.filter(item => item.direction === "income").reduce((sum, item) => sum + item.parts.capital, 0);
  const creditCapitalOut = creditRows.filter(item => item.direction === "expense").reduce((sum, item) => sum + item.parts.capital, 0);
  const creditFinanceIn = creditRows.filter(item => item.direction === "income").reduce((sum, item) => sum + item.parts.interest + item.parts.fees, 0);
  const creditFinanceOut = creditRows.filter(item => item.direction === "expense").reduce((sum, item) => sum + item.parts.interest + item.parts.fees, 0);
  const row = (title, value) => `<div class="report-row"><span>${esc(title)}</span><strong>${cop(value)}</strong></div>`;
  const f = $('f');
  f.onclick = null; f.oninput = null; f.onsubmit = e => e.preventDefault();
  f.classList.remove("settings-panel", "help-panel", "category-panel");
  f.classList.add("report-panel");
  f.innerHTML = `<header class="report-head"><h2>Reporte de ${esc(mLabel(key))}</h2><button type="button" id="x" class="settings-close" aria-label="Cerrar reporte">×</button></header>${row('Ingresos propios', month.ownIncome)}${row('Salidas de dinero', month.outgoing)}${row('Flujo de caja', month.cashFlow)}${row('Resultado financiero del mes', month.result)}<h3>Salidas por categoría</h3>${Object.entries(categories).sort((a, b) => b[1] - a[1]).map(([c, v]) => row(c, v)).join('') || '<p>Sin gastos clasificados.</p>'}<h3>Detalle de pagos de deudas anteriores</h3>${row('Capital que redujo tus deudas', capital)}${row('Intereses pagados', interest)}${row('Otros cargos', fees)}<h3>Detalle de créditos nuevos</h3>${row('Capital recibido o recuperado (no ingreso)', creditCapitalIn)}${row('Capital entregado o devuelto (no gasto)', creditCapitalOut)}${row('Intereses y cargos financieros recibidos', creditFinanceIn)}${row('Intereses y cargos financieros pagados', creditFinanceOut)}<p class="field-help">El capital de créditos nuevos afecta el flujo de caja, no el resultado financiero. Los pagos históricos conservan su clasificación original.</p>`;

  openModal(); $('x').onclick = () => closeForm(true);
};


// INFORME DE DEUDAS: saldo actual y trazabilidad de todos los pagos registrados.
A.exportDebtPdf = async () => {
  const button = document.querySelector('[data-a="exportDebtPdf"]');
  if (button) { button.disabled = true; button.textContent = "Preparando informe…"; }
  try {
    const JsPDF = await loadPdfLibraries();
    // Tomar una fotografía coherente del estado después de cargar las librerías.
    const legacyDebts = calc();
    const contracts = [...(S.creditContracts || [])];
    const transactions = (S.creditTransactions || []).filter(tx => tx.isVoided !== true);
    const payments = [...S.payments].sort((a, b) =>
      a.date.localeCompare(b.date) || String(a.id).localeCompare(String(b.id))
    );
    const linkedLegacyIds = new Set(contracts.map(c => c.sourceLegacyDebtId).filter(Boolean));
    const visibleLegacyDebts = legacyDebts.filter(debt => !linkedLegacyIds.has(debt.id));
    const creditStats = contracts.map(contract => {
      const rows = transactions.filter(tx => tx.creditId === contract.id);
      const principalPaid = rows
        .filter(tx => contract.direction === "payable" ? tx.cashDirection === "outflow" : tx.cashDirection === "inflow")
        .reduce((sum, tx) => sum + Number(tx.principalAmount || 0), 0);
      const principalDisbursed = rows
        .filter(tx => tx.transactionType === "disbursement")
        .reduce((sum, tx) => sum + Number(tx.principalAmount || 0), 0);
      const initial = Number(contract.principal || 0);
      const basis = initial || principalDisbursed;
      return {
        ...contract,
        initial: basis,
        principalPaid,
        balance: Math.max(0, basis - principalPaid),
        rows,
        interestPaid: rows.reduce((sum, tx) => sum + Number(tx.interestAmount || 0), 0),
        feesPaid: rows.reduce((sum, tx) => sum + Number(tx.feesAmount || 0), 0),
      };
    });
    const creditPayable = creditStats.filter(c => c.direction === "payable");
    const creditReceivable = creditStats.filter(c => c.direction === "receivable");
    const legacyPayments = payments.map(payment => {
      const parts = Finance.parts(payment);
      return {
        date: payment.date, name: S.debts.find(d => d.id === payment.debtId)?.name || "Deuda archivada",
        type: "Pago de deuda histórica", capital: parts.capital, interest: parts.interest,
        fees: parts.fees, amount: Number(payment.amount || 0), note: payment.note || "—",
      };
    });
    const creditHistory = transactions.map(tx => {
      const contract = contracts.find(c => c.id === tx.creditId);
      return {
        date: tx.date, name: contract?.name || "Crédito archivado",
        type: tx.transactionType === "disbursement" ? "Desembolso" :
          (contract?.direction === "receivable" ? "Pago recibido" : "Pago de crédito"),
        capital: Number(tx.principalAmount || 0), interest: Number(tx.interestAmount || 0),
        fees: Number(tx.feesAmount || 0), amount: Number(tx.amount || 0),
        note: tx.transactionType === "disbursement" ? "Entrega / recepción de capital" : "—",
      };
    });
    const history = [...legacyPayments, ...creditHistory].sort((a, b) =>
      a.date.localeCompare(b.date) || a.name.localeCompare(b.name)
    );
    const doc = new JsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
    const width = doc.internal.pageSize.getWidth();
    const ink = [30, 41, 59], blue = [30, 58, 138], muted = [100, 116, 139];
    const money = value => "$ " + new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 }).format(Math.round(Number(value) || 0));
    const generated = new Date().toLocaleString("es-CO", { dateStyle: "long", timeStyle: "short" });
    const totalLegacyInitial = visibleLegacyDebts.reduce((sum, debt) => sum + Number(debt.initialAmount || 0), 0);
    const totalLegacyPaid = visibleLegacyDebts.reduce((sum, debt) => sum + Number(debt.cap || 0), 0);
    const totalLegacyBalance = visibleLegacyDebts.reduce((sum, debt) => sum + Number(debt.bal || 0), 0);
    const totalCreditInitial = creditPayable.reduce((sum, c) => sum + c.initial, 0);
    const totalCreditPaid = creditPayable.reduce((sum, c) => sum + c.principalPaid, 0);
    const totalCreditBalance = creditPayable.reduce((sum, c) => sum + c.balance, 0);
    const totalInterest = history.reduce((sum, item) => sum + item.interest, 0);
    const totalFees = history.reduce((sum, item) => sum + item.fees, 0);
    const totalPayableBalance = totalLegacyBalance + totalCreditBalance;
    const summary = [
      ["Capital / saldo registrado", money(totalLegacyInitial + totalCreditInitial)],
      ["Capital abonado", money(totalLegacyPaid + totalCreditPaid)],
      ["Saldo por pagar", money(totalPayableBalance)],
      ["Intereses históricos", money(totalInterest)],
      ["Otros cargos registrados", money(totalFees)]
    ];

    doc.setTextColor(...blue); doc.setFont("helvetica", "bold"); doc.setFontSize(20);
    doc.text("NUCLEO FINANZAS", 14, 17);
    doc.setFontSize(13); doc.text("Informe general de deudas y créditos", 14, 26);
    doc.setFont("helvetica", "normal"); doc.setFontSize(8); doc.setTextColor(...muted);
    doc.text("Generado: " + generated, width - 14, 17, { align: "right" });

    doc.setFont("helvetica", "normal"); doc.setFontSize(7); doc.setTextColor(...muted);
    doc.text("Los intereses y cargos corresponden al acumulado histórico registrado; no representan necesariamente un saldo pendiente ni el valor del período actual.", 14, 53, { maxWidth: width - 28 });
    let x = 14;
    const cardWidth = (width - 28 - 16) / summary.length;
    summary.forEach(([label, value]) => {
      doc.setFillColor(246, 248, 252); doc.setDrawColor(220, 226, 239);
      doc.roundedRect(x, 33, cardWidth, 17, 2, 2, "FD");
      doc.setFont("helvetica", "normal"); doc.setFontSize(7); doc.setTextColor(...muted);
      doc.text(label.toUpperCase(), x + 3, 39);
      doc.setFont("helvetica", "bold"); doc.setFontSize(10); doc.setTextColor(...ink);
      doc.text(value, x + 3, 46); x += cardWidth + 4;
    });

    const debtRows = [
      ...visibleLegacyDebts.map(debt => [
        debt.name, "Histórica por pagar", money(debt.initialAmount), money(debt.cap),
        money(debt.bal), money(debt.monthlyInterest), String(payments.filter(p => p.debtId === debt.id).length)
      ]),
      ...creditPayable.map(c => [
        c.name, c.originatedCash ? "Crédito por pagar" : "Saldo inicial por pagar", money(c.initial), money(c.principalPaid),
        money(c.balance), "Según contrato", String(c.rows.filter(tx => tx.transactionType === "payment").length)
      ]),
      ...creditReceivable.map(c => [
        c.name, "Crédito por cobrar", money(c.initial), money(c.principalPaid),
        money(c.balance), "Según contrato", String(c.rows.filter(tx => tx.transactionType === "payment").length)
      ])
    ];
    doc.autoTable({
      startY: 56,
      head: [["Obligación", "Tipo", "Capital inicial", "Capital pagado/recuperado", "Saldo", "Interés", "Movimientos"]],
      body: debtRows.length ? debtRows : [["—", "—", "—", "—", "—", "—", "Sin obligaciones registradas"]],
      theme: "grid",
      styles: { font: "helvetica", fontSize: 7, textColor: ink, cellPadding: 2.5, overflow: "linebreak" },
      headStyles: { fillColor: blue, textColor: [255, 255, 255] },
      columnStyles: { 0: { cellWidth: 48 }, 1: { cellWidth: 34 }, 2: { halign: "right" }, 3: { halign: "right" }, 4: { halign: "right" }, 5: { halign: "right" }, 6: { halign: "center" } }
    });

    let nextY = doc.lastAutoTable.finalY + 8;
    if (nextY > 175) { doc.addPage(); nextY = 18; }
    doc.setFont("helvetica", "bold"); doc.setFontSize(11); doc.setTextColor(...blue);
    doc.text("Historial de pagos y desembolsos", 14, nextY);
    doc.autoTable({
      startY: nextY + 4,
      head: [["Fecha", "Obligación", "Movimiento", "Capital", "Intereses", "Cargos", "Total", "Nota"]],
      body: history.length ? history.map(item => [
        item.date, item.name, item.type, money(item.capital), money(item.interest),
        money(item.fees), money(item.amount), item.note
      ]) : [["—", "—", "—", "—", "—", "—", "—", "Sin movimientos registrados"]],
      theme: "grid",
      styles: { font: "helvetica", fontSize: 6.5, textColor: ink, cellPadding: 2, overflow: "linebreak" },
      headStyles: { fillColor: blue, textColor: [255, 255, 255] },
      columnStyles: { 0: { cellWidth: 21 }, 1: { cellWidth: 39 }, 2: { cellWidth: 34 }, 3: { halign: "right" }, 4: { halign: "right" }, 5: { halign: "right" }, 6: { halign: "right" }, 7: { cellWidth: 43 } },
      didDrawPage: () => {
        const page = doc.internal.getNumberOfPages();
        doc.setFont("helvetica", "normal"); doc.setFontSize(7); doc.setTextColor(...muted);
        doc.text("NUCLEO Finanzas · Informe de deudas", 14, doc.internal.pageSize.getHeight() - 8);
        doc.text("Página " + page, width - 14, doc.internal.pageSize.getHeight() - 8, { align: "right" });
      }
    });
    doc.save("Nucleo_Informe_Deudas_" + today() + ".pdf");
    toast("Informe de deudas generado");
  } catch (error) {
    toast(error.message || "No se pudo generar el informe", "err");
  } finally {
    if (button) { button.disabled = false; button.textContent = "Descargar informe de deudas PDF"; }
  }
};
