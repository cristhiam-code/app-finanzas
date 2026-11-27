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
      ? (item.direction === "income" ? "Préstamo recibido" : "Préstamo entregado")
      : item.direction === "income" ? "Pago recibido de crédito" : "Pago de crédito";
    return "Gasto";
  };
  const rows = month.rows.map(item => {
    const category = item.source === "incomes"
      ? (item.kind === "loan" ? "Préstamo recibido" : "Ingreso propio")
      : item.cat || "Sin categoría";
    let description;
    if (item.source === "payments") {
      const parts = Finance.parts(item);
      const breakdown = parts.allocationKnown
        ? `Capital ${money(parts.capital)} · intereses ${money(parts.interest)} · cargos ${money(parts.fees)}`
        : `Desglose sin confirmar${parts.balanceReductionKnown ? ` · reducción de saldo ${money(parts.balanceReduction)}` : ""}`;
      description = (item.note?.trim() ? item.note.trim() + " · " : "") + "Deuda: " + item.title + " · " + breakdown;
    } else if (item.source === "creditTransactions") {
      description = (item.transactionType === "disbursement" ? "Desembolso de crédito: " : "Movimiento de crédito: ") + item.title +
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
  const cardY = periodY + 9, cardH = 27, gap = 3, cardW = (pageWidth - 30 - gap * 4) / 5;
  const cards = [
    { label: "INGRESOS PROPIOS", value: money(month.ownIncome), color: [53, 96, 77] },
    { label: "GASTOS ORDINARIOS", value: money(month.ordinaryExpenses), color: [170, 78, 53] },
    { label: "INTERESES + CARGOS", value: money(month.interestPaid + month.debtFeesPaid), color: [170, 78, 53] },
    { label: "CAPITAL PAGADO", value: money(month.debtPrincipalPaid), color: muted },
    { label: month.economicResultComplete ? "RESULTADO ECONOMICO" : "RESULTADO PARCIAL", value: money(month.economicResult), color: blue }
  ];
  cards.forEach((card, i) => {
    const x = 15 + i * (cardW + gap);
    const isNet = i === 4;
    doc.setFillColor(...(isNet ? blue : paper));
    doc.setDrawColor(...(isNet ? blue : line));
    doc.roundedRect(x, cardY, cardW, cardH, 2, 2, "FD");
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);
    doc.setTextColor(...(isNet ? [225, 233, 255] : muted));
    doc.text(card.label, x + 3, cardY + 7);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(isNet ? 12 : 10);
    doc.setTextColor(...(isNet ? [255, 255, 255] : card.color));
    doc.text(card.value, x + 3, cardY + 18, { maxWidth: cardW - 6 });
  });

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(...muted);
  const countY = cardY + cardH + 7;
  doc.text("Movimientos incluidos: " + month.rows.length, 15, countY);
  doc.text("Flujo de caja: " + money(month.cashFlowChange) + (month.cashFlowComplete ? "" : " · PARCIAL"), pageWidth - 15, countY, { align: "right" });
  if (month.financingInflows > 0) {
    doc.setFontSize(7);
    doc.text("Préstamos recibidos (financiación, no ingreso propio): " + money(month.financingInflows), 15, countY + 4.5);
  }
  doc.setFontSize(7);
  doc.text("El capital pagado afecta el flujo de caja, no el resultado. Las compras con tarjeta son gasto, pero no salida de efectivo hasta su pago.", 15, countY + (month.financingInflows > 0 ? 8 : 4.5));
  const incompleteNotes = month.completenessNotes || [];
  const hasIncompleteData = incompleteNotes.length > 0 || month.cashFlowComplete === false;
  if (hasIncompleteData) {
    doc.setTextColor(170, 78, 53);
    const note = incompleteNotes.join(" ") || "No se pudieron verificar todos los movimientos del período.";
    const noteLines = doc.splitTextToSize(note, pageWidth - 30).slice(0, 2);
    doc.text(noteLines, 15, countY + (month.financingInflows > 0 ? 13 : 9));
  }

  const tableStartY = countY + (month.financingInflows > 0 ? 13 : 9) + (hasIncompleteData ? 9 : 0);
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
        data.cell.styles.textColor = ["Ingreso propio", "Préstamo recibido"].includes(type)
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
  const capital = month.debtPrincipalPaid;
  const interest = month.embeddedInterestPaid;
  const fees = month.debtFeesPaid;
  const row = (title, value) => `<div class="report-row"><span>${esc(title)}</span><strong>${cop(value)}</strong></div>`;
  const f = $('f');
  f.onclick = null; f.oninput = null; f.onsubmit = e => e.preventDefault();
  f.classList.remove("settings-panel", "help-panel", "category-panel");
  f.classList.add("report-panel");
  f.innerHTML = `<header class="report-head"><h2>Reporte de ${esc(mLabel(key))}</h2><button type="button" id="x" class="settings-close" aria-label="Cerrar reporte">×</button></header>${row('Ingresos propios', month.ownIncome)}${row('Préstamos recibidos (financiación)', month.financingInflows)}${row('Gastos ordinarios', month.ordinaryExpenses)}${row('Intereses y cargos pagados', month.interestPaid + month.debtFeesPaid)}${row(month.economicResultComplete ? 'Resultado económico' : 'Resultado económico (parcial)', month.economicResult)}${row('Salidas totales de dinero', month.cashOutflow)}${row('Abonos a capital (no son gasto)', month.debtPrincipalPaid)}${row('Reducción de saldo consolidado (no equivale a capital)', month.consolidatedBalanceReduction || 0)}${row('Reducción conocida en pagos sin desglose', month.unclassifiedBalanceReduction || 0)}${row(`Pagos sin desglose confirmado (${month.unclassifiedPaymentCount || 0})`, month.unclassifiedPaymentAmount || 0)}${row(month.cashFlowComplete ? 'Cambio del flujo de caja' : 'Cambio del flujo de caja (parcial)', month.cashFlowChange)}${month.completenessNotes?.length ? `<p class="notice">${month.completenessNotes.map(esc).join(' ')}</p>` : ''}<h3>Salidas por categoría</h3>${Object.entries(categories).sort((a, b) => b[1] - a[1]).map(([c, v]) => row(c, v)).join('') || '<p>Sin salidas registradas.</p>'}<h3>Detalle de pagos de deudas y créditos</h3>${row('Capital que redujo tus deudas', capital)}${row('Reducción de saldo consolidado', month.consolidatedBalanceReduction || 0)}${row('Capital prestado a terceros (no gasto)', month.creditPrincipalLent || 0)}${row('Capital recuperado de préstamos (no ingreso)', month.creditPrincipalRecovered || 0)}${row('Intereses incluidos en pagos de deuda y crédito', interest)}${row('Intereses registrados como gasto independiente', month.standaloneInterestPaid || 0)}${row('Otros cargos', fees)}<p class="field-help">Los intereses y cargos afectan el resultado económico. El capital reduce la deuda y el efectivo, pero no es un gasto de consumo; por eso no aparece en las categorías de gastos. Los pagos sin desglose confirmado se muestran aparte y no se atribuyen automáticamente a capital ni a intereses.${month.unclassifiedPaymentCount ? ' El resultado económico es parcial hasta clasificar esos pagos.' : ''}${month.cashFlowComplete === false ? ' El flujo de caja y el presupuesto también son parciales porque no se pudieron verificar todos los movimientos de créditos.' : ''}</p>`;

  openModal(); $('x').onclick = () => closeForm(true);
};


// INFORME DE DEUDAS: saldo actual y trazabilidad de todos los pagos registrados.
A.exportDebtPdf = async () => {
  const button = document.querySelector('[data-a="exportDebtPdf"]');
  if (button) { button.disabled = true; button.textContent = "Preparando informe…"; }
  try {
    const JsPDF = await loadPdfLibraries();
    const debts = calc();
    const payments = [...S.payments].sort((a, b) =>
      a.date.localeCompare(b.date) || String(a.id).localeCompare(String(b.id))
    );
    const creditContracts = (S.creditContracts || []).filter(credit => credit.direction === "payable");
    const payableCreditIds = new Set(creditContracts.map(credit => credit.id));
    const creditPayments = (S.creditTransactions || []).filter(transaction =>
      transaction.transactionType === "payment" && transaction.cashDirection === "outflow" && !transaction.isVoided && payableCreditIds.has(transaction.creditId)
    );
    const creditPaidPrincipal = creditPayments.reduce((sum, transaction) => sum + Number(transaction.principalAmount || 0), 0);
    const creditInterestPaid = creditPayments.reduce((sum, transaction) => sum + Number(transaction.interestAmount || 0), 0);
    const creditFeesPaid = creditPayments.reduce((sum, transaction) => sum + Number(transaction.feesAmount || 0), 0);
    const creditBalanceFor = credit => Math.max(0, Number(credit.principal || 0) -
      creditPayments.filter(transaction => transaction.creditId === credit.id)
        .reduce((sum, transaction) => sum + Number(transaction.principalAmount || 0), 0));
    const creditDataVerified = S.creditReady === true && !S.creditError && !S.creditIntegrityError;
    const legacyPaymentsVerified = payments.every(payment => Finance.parts(payment).allocationKnown) &&
      debts.every(debt => !debt.balanceProvisional);
    const debtDataVerified = creditDataVerified && legacyPaymentsVerified;
    const creditName = id => S.creditContracts?.find(credit => credit.id === id)?.name || "Crédito archivado";
    const doc = new JsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
    const width = doc.internal.pageSize.getWidth();
    const ink = [30, 41, 59], blue = [30, 58, 138], muted = [100, 116, 139];
    const money = value => "$ " + new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 }).format(Math.round(Number(value) || 0));
    const generated = new Date().toLocaleString("es-CO", { dateStyle: "long", timeStyle: "short" });
    const debtName = id => S.debts.find(d => d.id === id)?.name || "Deuda archivada";

    doc.setTextColor(...blue);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(20);
    doc.text("NUCLEO FINANZAS", 14, 17);
    doc.setFontSize(13);
    doc.text(debtDataVerified ? "Informe general de deudas" : "Informe general de deudas · PARCIAL", 14, 26);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(...muted);
    doc.text("Generado: " + generated, width - 14, 17, { align: "right" });

    const linkedLegacyIds = Finance.linkedLegacyDebtIds(S);
    const totalInitial = (S.debts || []).reduce((sum, debt) => sum + Number(debt.initialAmount || 0), 0) +
      creditContracts.filter(credit => !linkedLegacyIds.has(credit.sourceLegacyDebtId))
        .reduce((sum, credit) => sum + Number(credit.principal || 0), 0);
    const totalCapitalPaid = payments.reduce((sum, payment) => sum + Finance.parts(payment).capital, 0) + creditPaidPrincipal;
    const totalBalance = debts.reduce((sum, debt) => sum + debt.bal, 0) +
      creditContracts.reduce((sum, credit) => sum + creditBalanceFor(credit), 0);
    const totalInterest = payments.reduce((sum, payment) => sum + Finance.parts(payment).interest, 0) + creditInterestPaid;
    const totalFees = payments.reduce((sum, payment) => sum + Finance.parts(payment).fees, 0) + creditFeesPaid;
    const totalBalanceReduction = payments.reduce((sum, payment) => sum + Finance.parts(payment).balanceReduction, 0) + creditPaidPrincipal;
    const unclassifiedPayments = payments.filter(payment => !Finance.parts(payment).allocationKnown);
    const unclassifiedPaymentAmount = unclassifiedPayments.reduce((sum, payment) => {
      const split = Finance.parts(payment);
      return sum + Math.max(0, Number(payment.amount || 0) - (split.balanceReductionKnown ? split.balanceReduction : 0));
    }, 0);
    const summary = [
      ["Saldo inicial", money(totalInitial)],
      ["Capital abonado", money(totalCapitalPaid)],
      ["Reducción de saldo", money(totalBalanceReduction)],
      ["Saldo pendiente", money(totalBalance)],
      ["Intereses", money(totalInterest)],
      ["Otros cargos", money(totalFees)],
      [`Sin desglose (${unclassifiedPayments.length})`, money(unclassifiedPaymentAmount)]
    ];
    let x = 14;
    const cardWidth = (width - 28 - 16) / summary.length;
    summary.forEach(([label, value]) => {
      doc.setFillColor(246, 248, 252);
      doc.setDrawColor(220, 226, 239);
      doc.roundedRect(x, 33, cardWidth, 17, 2, 2, "FD");
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7);
      doc.setTextColor(...muted);
      doc.text(label.toUpperCase(), x + 3, 39);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(10);
      doc.setTextColor(...ink);
      doc.text(value, x + 3, 46);
      x += cardWidth + 4;
    });

    const debtRows = [
      ...(S.debts || []).filter(debt => linkedLegacyIds.has(debt.id)).map(debt => [
        debt.name + " · historial migrado",
        money(debt.initialAmount),
        money(payments.filter(payment => payment.debtId === debt.id)
          .reduce((sum, payment) => sum + Finance.parts(payment).capital, 0)),
        "Trasladada al crédito actual",
        "Historial anterior",
        String(payments.filter(payment => payment.debtId === debt.id).length)
      ]),
      ...debts.map(debt => [
        debt.name, money(debt.initialAmount), money(debt.cap), money(debt.bal),
        debt.interestStatus === "frozen" ? "Congelado · sin nuevos intereses"
          : debt.interestStatus === "none" ? "No genera intereses"
          : debt.interestEstimateKnown === false ? "Por confirmar · no estimable"
          : debt.interestMode === "percentage"
            ? (String(debt.interestRate || 0) + "% " + (debt.interestPeriod === "annual" ? "anual" : "mensual"))
            : money(debt.monthlyInterest), String(payments.filter(payment => payment.debtId === debt.id).length)
      ]),
      ...creditContracts.map(credit => [
        credit.name, money(credit.principal),
        money(creditPayments.filter(payment => payment.creditId === credit.id)
          .reduce((sum, payment) => sum + Number(payment.principalAmount || 0), 0)),
        money(creditBalanceFor(credit)),
        "Crédito relacional · " + String(credit.interestMode || "condiciones registradas"),
        String(creditPayments.filter(payment => payment.creditId === credit.id).length)
      ]),
    ];
    if (!debtDataVerified) {
      const reasons = [];
      if (!creditDataVerified) reasons.push("No se pudieron verificar los datos del módulo de créditos.");
      if (!legacyPaymentsVerified) reasons.push("Hay pagos o saldos tradicionales sin desglose confirmado.");
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8);
      doc.setTextColor(170, 78, 53);
      doc.text("PARCIAL: " + reasons.join(" "), 14, 56);
    }
    doc.autoTable({
      startY: debtDataVerified ? 62 : 66,
      head: [["Deuda", "Saldo inicial", "Capital abonado confirmado", "Saldo actual", "Condición de interés", "Pagos"]],
      body: debtRows.length ? debtRows : [["—", "—", "—", "—", "Sin deudas registradas", "0"]],
      theme: "grid",
      styles: { font: "helvetica", fontSize: 8, textColor: ink, cellPadding: 3, overflow: "linebreak" },
      headStyles: { fillColor: blue, textColor: [255, 255, 255] },
      columnStyles: { 0: { cellWidth: 68 }, 1: { halign: "right" }, 2: { halign: "right" }, 3: { halign: "right" }, 4: { halign: "right" }, 5: { halign: "center" } }
    });

    let nextY = doc.lastAutoTable.finalY + 10;
    if (nextY > 175) { doc.addPage(); nextY = 18; }
    doc.setFont("helvetica", "bold");
    doc.setFontSize(12);
    doc.setTextColor(...blue);
    doc.text("Historial de pagos", 14, nextY);
    const historyRows = [
      ...payments.map(payment => {
        const parts = Finance.parts(payment);
        const note = parts.allocationKnown
          ? (payment.note || "—")
          : "SIN DESGLOSE" + (parts.balanceReductionKnown ? " · reducción conocida" : " · reducción por confirmar") + " · " + (payment.note || "Sin nota");
        return [payment.date, debtName(payment.debtId), money(parts.capital), money(parts.balanceReduction), money(parts.interest), money(parts.fees), money(payment.amount), note];
      }),
      ...creditPayments.map(payment => [
        payment.date, creditName(payment.creditId), money(payment.principalAmount),
        money(payment.principalAmount), money(payment.interestAmount), money(payment.feesAmount),
        money(payment.amount), "Crédito relacional"
      ]),
    ].sort((a, b) => a[0].localeCompare(b[0]));
    doc.autoTable({
      startY: nextY + 4,
      head: [["Fecha", "Deuda", "Capital", "Saldo reducido", "Intereses", "Cargos", "Total pagado", "Nota"]],
      body: historyRows.length ? historyRows : [["—", "Sin pagos registrados", "—", "—", "—", "—", "—", "—"]],
      theme: "grid",
      styles: { font: "helvetica", fontSize: 6.5, textColor: ink, cellPadding: 2, overflow: "linebreak" },
      headStyles: { fillColor: blue, textColor: [255, 255, 255] },
      columnStyles: { 0: { cellWidth: 21 }, 1: { cellWidth: 43 }, 2: { halign: "right" }, 3: { halign: "right" }, 4: { halign: "right" }, 5: { halign: "right" }, 6: { halign: "right" }, 7: { cellWidth: 58 } },
      didDrawPage: () => {
        const page = doc.internal.getNumberOfPages();
        doc.setFont("helvetica", "normal");
        doc.setFontSize(7);
        doc.setTextColor(...muted);
        doc.text("NUCLEO Finanzas · Informe de deudas", 14, doc.internal.pageSize.getHeight() - 8);
        doc.text("Página " + page, width - 14, doc.internal.pageSize.getHeight() - 8, { align: "right" });
      }
    });
    doc.save("Nucleo_Informe_Deudas_" + today() + ".pdf");
    toast("Informe de deudas generado");
  } catch (error) {
    toast(error.message || "No se pudo generar el informe", "err");
  } finally {
    if (button) { button.disabled = false; button.textContent = "Descargar informe PDF"; }
  }
};
