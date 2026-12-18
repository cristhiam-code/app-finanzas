// SIMULADOR INDEPENDIENTE DE ACUERDOS: las propuestas nunca son compromisos financieros.
globalThis.AgreementSimulator = (() => {
  const COLLECTION = "agreement_simulations";
  const MODES = {
    balance: "Interés sobre saldo",
    fixed_period: "Interés fijo por período",
    fixed_installment: "Cuota fija (capital + intereses)",
    single_due: "Pago único al vencimiento"
  };
  const FREQ = { monthly: "Mensual", biweekly: "Cada 15 días", weekly: "Semanal", once: "Pago único" };
  let loading = false;

  const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));
  const currency = value => new Intl.NumberFormat("es-CO", { style:"currency", currency:"COP", maximumFractionDigits:0 }).format(Number(value)||0);
  const dateLabel = value => value ? new Date(value + "T12:00:00").toLocaleDateString("es-CO",{day:"2-digit",month:"short",year:"numeric"}) : "—";
  const toLocalYmd = (d) => {
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  };
  const defaultDate = () => toLocalYmd(new Date());
  const defaultNextMonth = () => {
    const d = new Date();
    d.setDate(1);
    d.setMonth(d.getMonth() + 1);
    return toLocalYmd(d);
  };

  async function load() {
    if (!S.db || loading) return;
    loading = true;
    S.agreementLoading = true;
    render();
    try { S.agreementSimulations = await S.db.agreements.list(); }
    finally {
      loading = false;
      S.agreementLoading = false;
      if (S.tab === "agreement-simulator") render();
    }
  }

  function contractFrom(values) {
    const mode = values.mode;
    return {
      id: crypto.randomUUID(), direction: values.direction, name: String(values.title||"").trim(),
      principal: num(values.principal), interestMode: mode,
      frequency: mode === "single_due" ? "once" : values.frequency,
      startDate: values.start_date, firstDueDate: values.first_due_date,
      installmentCount: mode === "single_due" ? 1 : Number(values.installment_count),
      rate: Number(values.rate||0)/100, rateUnit: values.rate_unit,
      fixedInterestAmount: num(values.fixed_interest_amount),
      feePerInstallment: num(values.fee_per_installment),
      singleInterestMode: values.single_interest_mode || "simple"
    };
  }

  function scheduleTable(rows) {
    const principal = rows.reduce((s,r)=>s+r.principalDue,0);
    const interest = rows.reduce((s,r)=>s+r.interestDue,0);
    const fees = rows.reduce((s,r)=>s+r.feesDue,0);
    return `<div class="credit-preview-summary"><strong>${rows.length} cuotas</strong><span>Capital ${currency(principal)}</span><span>Intereses ${currency(interest)}</span><span>Cargos ${currency(fees)}</span><span>Total ${currency(principal+interest+fees)}</span></div>
      <div class="credit-table-wrap"><table class="credit-table"><thead><tr><th>#</th><th>Vence</th><th>Saldo inicial</th><th>Capital</th><th>Interés</th><th>Cargos</th><th>Cuota</th></tr></thead><tbody>${rows.map(r=>`<tr><th>${r.installmentNo}</th><td>${dateLabel(r.dueDate)}</td><td>${currency(r.openingBalance)}</td><td>${currency(r.principalDue)}</td><td>${currency(r.interestDue)}</td><td>${currency(r.feesDue)}</td><td><strong>${currency(r.totalDue)}</strong></td></tr>`).join("")}</tbody></table></div>`;
  }

  function openForm(existing = null) {
    const formNode = $("f");
    const initial = existing?.terms || {};
    formNode.classList.remove("settings-panel","help-panel","category-panel","report-panel");
    formNode.classList.add("credit-form");
    formNode.dataset.dirty = "0";
    formNode.onclick = formNode.oninput = formNode.onsubmit = null;
    returnFocus = document.activeElement;
    formNode.innerHTML = `
      <div class="form-header"><div><span class="settings-kicker">PROPUESTA SIN COMPROMISO</span><h2>${existing ? "Editar simulación" : "Nueva simulación"}</h2></div><button type="button" class="form-close" data-agreement-close aria-label="Cerrar">×</button></div>
      <div class="credit-form-scroll">
        <p class="field-help">Esta propuesta es privada y no modifica tus créditos, deudas ni indicadores financieros. Puedes guardarla, duplicarla o descartarla.</p>
        <label>Nombre de la negociación</label><input name="title" maxlength="120" required placeholder="Ej. Acuerdo con Cristina" value="${escapeHtml(initial.title || "")}">
        <label>Tipo de obligación</label><select name="direction"><option value="payable">Por pagar · deuda que debo</option><option value="receivable">Por cobrar · dinero que me deben</option></select>
        <label>Capital o saldo a negociar (COP)</label><input name="principal" data-money-input inputmode="numeric" step="1" required value="${initial.principal || ""}">
        <label>Modalidad de interés</label><select name="mode">${Object.entries(MODES).map(([k,v])=>`<option value="${k}">${v}</option>`).join("")}</select>
        <div id="agreement-frequency-wrap"><label>Periodicidad</label><select name="frequency"><option value="monthly">Mensual</option><option value="biweekly">Cada 15 días</option><option value="weekly">Semanal</option></select></div>
        <label>Inicio del cálculo de intereses</label><input name="start_date" type="date" required value="${initial.startDate || defaultDate()}">
        <label>Primer vencimiento</label><input name="first_due_date" type="date" required value="${initial.firstDueDate || defaultNextMonth()}">
        <div id="agreement-count-wrap"><label>Número de cuotas</label><input name="installment_count" type="number" min="1" max="600" value="${initial.installmentCount || 12}"></div>
        <div id="agreement-rate-wrap"><label>Tasa efectiva (%)</label><input name="rate" type="number" min="0" max="999.999" step="0.000001" value="${initial.rate != null ? Number(initial.rate)*100 : 7}"></div>
        <div id="agreement-rate-unit-wrap"><label>Unidad de la tasa</label><select name="rate_unit"><option value="annual_effective">Efectiva anual</option><option value="monthly_effective">Efectiva mensual</option><option value="period_effective">Efectiva por período</option></select></div>
        <div id="agreement-fixed-wrap" hidden><label>Interés fijo por período (COP)</label><input name="fixed_interest_amount" data-money-input inputmode="numeric" step="1" value="${initial.fixedInterestAmount || 0}"></div>
        <div id="agreement-single-wrap" hidden><label>Interés del pago único</label><select name="single_interest_mode"><option value="simple">Simple</option><option value="compound">Compuesto</option></select></div>
        <label>Cargos por cuota (COP)</label><input name="fee_per_installment" data-money-input inputmode="numeric" step="1" value="${initial.feePerInstallment || 0}">
        <section class="credit-preview"><h3>Cronograma completo</h3><div id="agreement-preview"><p>Completa las condiciones para calcular.</p></div></section>
        <p id="agreement-error" class="bad" role="alert"></p>
      </div>
      <div class="form-actions"><button type="button" data-agreement-close>Cancelar</button><button type="submit" class="p">Guardar simulación</button></div>`;
    openModal();
    bindThousandsFormatting(formNode);
    formNode.querySelectorAll("[data-money-input]").forEach(formatThousandsInput);
    formNode.querySelectorAll("[data-agreement-close]").forEach(b=>b.onclick=closeForm);
    const set = (name,value) => { if(value != null && formNode.elements[name]) formNode.elements[name].value=value; };
    for (const name of ["direction","frequency","rate_unit","single_interest_mode"]) set(name, initial[name]);
    set("mode", initial.interestMode || initial.mode);
    set("rate", initial.rate != null ? Number(initial.rate)*100 : 7);
    set("rate_unit", initial.rateUnit || "monthly_effective");
    formNode.querySelectorAll("[data-money-input]").forEach(formatThousandsInput);
    const updatePreview = () => {
      const mode = formNode.elements.mode.value;
      $("agreement-frequency-wrap").hidden = mode === "single_due";
      $("agreement-count-wrap").hidden = mode === "single_due";
      $("agreement-rate-wrap").hidden = mode === "fixed_period";
      $("agreement-rate-unit-wrap").hidden = mode === "fixed_period";
      $("agreement-fixed-wrap").hidden = mode !== "fixed_period";
      $("agreement-single-wrap").hidden = mode !== "single_due";
      const periodOption = formNode.elements.rate_unit.querySelector('[value="period_effective"]');
      periodOption.disabled = mode === "single_due";
      if (periodOption.disabled && formNode.elements.rate_unit.value === "period_effective") formNode.elements.rate_unit.value = "annual_effective";
      try {
        const values = Object.fromEntries(new FormData(formNode));
        const contract = contractFrom(values);
        const rows = CreditEngine.generateSchedule(contract);
        $("agreement-preview").innerHTML = scheduleTable(rows);
        $("agreement-error").textContent = "";
        return { values, contract, rows };
      } catch (error) {
        $("agreement-preview").innerHTML = '<p class="field-help">Revisa los datos para generar el cronograma.</p>';
        $("agreement-error").textContent = error.message;
        return null;
      }
    };
    formNode.oninput = formNode.onchange = updatePreview;
    formNode.onsubmit = async event => {
      event.preventDefault();
      const result = updatePreview();
      if (!result) return;
      const button = formNode.querySelector('[type="submit"]');
      button.disabled = true;
      try {
        const now = new Date().toISOString();
        const record = {
          title: result.contract.name, terms: {
            ...result.contract,
            rate: result.contract.rate,
            title: result.contract.name
          },
          schedule: result.rows,
          status: existing?.status || "draft",
          createdAt: existing?.createdAt || now,
          updatedAt: now
        };
        if (existing?.id) await S.db.agreements.update(existing.id, record);
        else await S.db.agreements.create(record);
        closeForm(true);
        toast(existing ? "Simulación actualizada" : "Simulación guardada");
        render();
      } catch (error) {
        $("agreement-error").textContent = error.message || "No se pudo guardar la simulación.";
      } finally { if (button.isConnected) button.disabled = false; }
    };
    updatePreview();
  }

  function duplicate(id) {
    const item = (S.agreementSimulations||[]).find(x=>x.id===id);
    if (!item) throw Error("No encontramos esa simulación.");
    const copy = structuredClone(item);
    copy.id = null; copy.createdAt = null; copy.status = "draft"; copy.title = item.title + " · alternativa";
    copy.terms = { ...item.terms, title: copy.title };
    openForm(copy);
  }

  async function remove(id) {
    const item = (S.agreementSimulations||[]).find(x=>x.id===id);
    if (!item) throw Error("No encontramos esa simulación.");
    const ok = await showConfirm({
  title: "Eliminar simulación",
  message: `¿Eliminar definitivamente la simulación "${item.title}"?`,
  confirmText: "Eliminar",
  cancelText: "Cancelar",
  tone: "danger"
});
if (!ok) return;
    await S.db.agreements.delete(id);
    await load();
    toast("Simulación eliminada");
  }

  let agreementPdfLibrariesPromise;
  async function loadAgreementPdfLibraries() {
    if (window.jspdf?.jsPDF && window.jspdf.jsPDF.API.autoTable) return window.jspdf.jsPDF;
    if (agreementPdfLibrariesPromise) return agreementPdfLibrariesPromise;
    const loadScript = src => new Promise((resolve, reject) => {
      const existing = [...document.scripts].find(script => script.src === src);
      if (existing?.dataset.loaded === "true") return resolve();
      const script = existing || document.createElement("script");
      script.src = src;
      script.onload = () => { script.dataset.loaded = "true"; resolve(); };
      script.onerror = () => reject(Error("No se pudo cargar el generador PDF. Revisa tu conexión."));
      if (!existing) document.head.appendChild(script);
    });
    agreementPdfLibrariesPromise = (async () => {
      await loadScript("https://cdn.jsdelivr.net/npm/jspdf@4.2.1/dist/jspdf.umd.min.js");
      await loadScript("https://cdn.jsdelivr.net/npm/jspdf-autotable@5.0.9/dist/jspdf.plugin.autotable.min.js");
      if (!window.jspdf?.jsPDF?.API?.autoTable) throw Error("El generador de tablas PDF no está disponible.");
      return window.jspdf.jsPDF;
    })().catch(error => { agreementPdfLibrariesPromise = null; throw error; });
    return agreementPdfLibrariesPromise;
  }

  const pdfCop = value => Math.round(Number(value)||0);
  function pdfTotals(rows) {
    return (rows || []).reduce((a,r)=>({
      principal:a.principal+pdfCop(r.principalDue),
      interest:a.interest+pdfCop(r.interestDue),
      fees:a.fees+pdfCop(r.feesDue),
      total:a.total+pdfCop(r.totalDue)
    }),{principal:0,interest:0,fees:0,total:0});
  }

  function assertPdfScheduleIntegrity(rows) {
    const totals = pdfTotals(rows);
    (rows || []).forEach((row,index)=>{
      const expected = pdfCop(row.principalDue)+pdfCop(row.interestDue)+pdfCop(row.feesDue);
      if (expected !== pdfCop(row.totalDue)) {
        throw Error("El total de la cuota " + (row.installmentNo || index+1) + " no coincide con capital, interés y cargos.");
      }
    });
    const tableTotals = (rows || []).reduce((sum,row)=>({
      principal:sum.principal+pdfCop(row.principalDue),
      interest:sum.interest+pdfCop(row.interestDue),
      fees:sum.fees+pdfCop(row.feesDue),
      total:sum.total+pdfCop(row.totalDue)
    }),{principal:0,interest:0,fees:0,total:0});
    const matchesTable = ["principal","interest","fees","total"].every(key=>totals[key]===tableTotals[key]);
    const reconciles = totals.principal+totals.interest+totals.fees===totals.total;
    if (!matchesTable || !reconciles) throw Error("Los totales del resumen no coinciden con el cronograma.");
    return totals;
  }

  async function print(id) {
    const item = (S.agreementSimulations||[]).find(x=>x.id===id);
    if (!item) throw Error("No encontramos esa simulación.");
    const JsPDF = await loadAgreementPdfLibraries();
    const rows = item.schedule || [];
    const totals = assertPdfScheduleIntegrity(rows);
    const doc = new JsPDF({orientation:"portrait",unit:"mm",format:"letter"});
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const marginX = 15, marginY = 15, contentWidth = pageWidth-marginX*2;
    const blue = [30,58,138], ink = [30,41,59], muted = [100,116,139];
    const line = [219,226,239], paper = [248,250,255], paleBlue = [239,244,255];
    const money = value => "$ " + new Intl.NumberFormat("es-CO",{maximumFractionDigits:0}).format(Math.round(Number(value)||0));
    const issued = new Date().toLocaleString("es-CO",{day:"2-digit",month:"long",year:"numeric",hour:"2-digit",minute:"2-digit"});
    const terms = item.terms || {};
    const modeLabel = MODES[terms.interestMode] || "Modalidad de interés";
    const frequencyLabel = FREQ[terms.frequency] || "Periodicidad no especificada";
    const monthNames = ["ene","feb","mar","abr","may","jun","jul","ago","sep","oct","nov","dic"];
    const pdfDateLabel = value => {
      if (!value) return "—";
      const date = new Date(value + "T12:00:00");
      if (Number.isNaN(date.getTime())) return "—";
      return String(date.getDate()).padStart(2,"0") + "/" + String(date.getMonth()+1).padStart(2,"0") + "/" + date.getFullYear();
    };
    const properName = value => {
      const sourceName = value || terms.personName || terms.counterpartyName || terms.creditorName || terms.debtorName || item.title || "Sin nombre";
      const cleaned = String(sourceName).trim().replace(/^(?:acuerdo(?: de pago)?|negociaci[oó]n|propuesta)(?:\s+de pago)?\s+con\s+/i,"");
      const name = cleaned.toLocaleLowerCase("es-CO");
      return name ? name.charAt(0).toLocaleUpperCase("es-CO")+name.slice(1) : "Sin nombre";
    };
    const rate = Number(terms.rate || 0);
    let rateDescription = "Tasa no especificada";
    let rateDisplayParts = null;
    if (terms.interestMode === "fixed_period") {
      rateDescription = "Interés fijo por período: " + money(terms.fixedInterestAmount);
    } else if (terms.rate != null) {
      const rateText = new Intl.NumberFormat("es-CO",{maximumFractionDigits:4}).format(rate*100) + " %";
      if (terms.rateUnit === "monthly_effective") {
        const ea = (Math.pow(1+rate,12)-1)*100;
        const prefix = rateText + " efectivo mensual (";
        const suffix = new Intl.NumberFormat("es-CO",{maximumFractionDigits:1}).format(ea) + " % E.A.)";
        rateDescription = prefix + "aprox. " + suffix;
        rateDisplayParts = {prefix,suffix};
      } else if (terms.rateUnit === "annual_effective") {
        rateDescription = rateText + " efectivo anual";
      } else {
        rateDescription = rateText + " efectivo por período";
      }
    }
    const first = rows[0] || {};
    const last = rows[rows.length-1] || {};
    const termLabel = (terms.installmentCount || rows.length || 0) + " cuotas · " + frequencyLabel.toLocaleLowerCase("es-CO");
    const drawMainHeader = () => {
      doc.setFillColor(...blue); doc.roundedRect(marginX,marginY,contentWidth,15,1.5,1.5,"F");
      doc.setTextColor(255,255,255); doc.setFont("helvetica","bold"); doc.setFontSize(16);
      doc.text("NÚCLEO",marginX+13,marginY+6.5);
      doc.setFont("helvetica","normal"); doc.setFontSize(6.5); doc.setTextColor(220,231,255);
      doc.text("FINANZAS PERSONALES",marginX+13,marginY+11);
      doc.setFont("helvetica","bold"); doc.setFontSize(8);
      doc.text("PROPUESTA DE ACUERDO DE PAGO",pageWidth-marginX-3,marginY+6.5,{align:"right"});
      doc.setFont("helvetica","normal"); doc.setFontSize(6.5);
      doc.text("COP · SIMULACIÓN FINANCIERA",pageWidth-marginX-3,marginY+11,{align:"right"});
    };
    const drawContinuationHeader = () => {
      doc.setDrawColor(...line); doc.line(marginX,marginY+5,pageWidth-marginX,marginY+5);
      doc.setFont("helvetica","bold"); doc.setFontSize(7); doc.setTextColor(...blue);
      doc.text("NÚCLEO",marginX,marginY+3);
      doc.setFont("helvetica","normal"); doc.setFontSize(7); doc.setTextColor(...muted);
      doc.text("PROPUESTA DE ACUERDO DE PAGO · CONTINUACIÓN",pageWidth-marginX,marginY+3,{align:"right"});
    };
    drawMainHeader();
    try {
      const logo = new Image();
      logo.src = new URL("icons/apple-touch-icon.png",document.baseURI).href;
      await new Promise(resolve => { if(logo.complete) return resolve(); logo.onload=resolve; logo.onerror=resolve; });
      if(logo.complete && logo.naturalWidth) doc.addImage(logo,"PNG",marginX+1,marginY+3,8,8);
    } catch (_) {}

    let y = 35;
    doc.setTextColor(...ink); doc.setFont("helvetica","bold"); doc.setFontSize(12);
    doc.text("Propuesta de acuerdo de pago",marginX,y);
    doc.setFont("helvetica","normal"); doc.setFontSize(7); doc.setTextColor(...muted);
    doc.text("Emitido: " + issued,pageWidth-marginX,y,{align:"right"});
    y += 4;
    doc.setFillColor(...paper); doc.setDrawColor(...line);
    doc.roundedRect(marginX,y,contentWidth,8,1.5,1.5,"FD");
    doc.setFont("helvetica","bold"); doc.setFontSize(7); doc.setTextColor(...blue);
    doc.setFontSize(6.5);
    doc.text("Simulación orientativa. No registra, crea ni modifica obligaciones en NÚCLEO.",marginX+3,y+5.2,{maxWidth:contentWidth-6});
    y += 12;

    doc.setFillColor(...paper); doc.setDrawColor(...line);
    doc.roundedRect(marginX,y,contentWidth,12,1.5,1.5,"FD");
    doc.setFont("helvetica","bold"); doc.setFontSize(7); doc.setTextColor(...blue);
    doc.text("PARÁMETROS DE LA SIMULACIÓN",marginX+3,y+4.2);
    doc.setFont("helvetica","normal"); doc.setFontSize(7.5); doc.setTextColor(...ink);
    const rateText = rateDisplayParts
      ? rateDisplayParts.prefix + "aprox. " + rateDisplayParts.suffix
      : rateDescription;
    doc.text(modeLabel + " · " + rateText,marginX+3,y+9.5,{maxWidth:contentWidth-6});
    y += 16;

    doc.setFont("helvetica","bold"); doc.setFontSize(8); doc.setTextColor(...ink);
    doc.text("Preparada para: " + properName(item.title),marginX,y+3);
    y += 6;
    const detailGap = 3, detailCols = 4, detailRows = 1;
    const detailWidth = (contentWidth-detailGap*(detailCols-1))/detailCols, detailHeight = 12.5;
    const details = [
      {label:"FECHA DE INICIO",value:pdfDateLabel(terms.startDate)},
      {label:"PLAZO",value:termLabel},
      {label:"CUOTA INICIAL",value:money(first.totalDue),sub:first.dueDate?pdfDateLabel(first.dueDate):""},
      {label:"CUOTA FINAL",value:money(last.totalDue),sub:last.dueDate?pdfDateLabel(last.dueDate):""}
    ];
    details.forEach((detail,index)=>{
      const col=index%detailCols, row=Math.floor(index/detailCols);
      const x=marginX+col*(detailWidth+detailGap), top=y+row*(detailHeight+1.5);
      doc.setFillColor(...paper); doc.setDrawColor(...line);
      doc.roundedRect(x,top,detailWidth,detailHeight,1.2,1.2,"FD");
      doc.setFont("helvetica","bold"); doc.setFontSize(5.8); doc.setTextColor(...muted);
      doc.text(detail.label,x+2.5,top+3.6);
      doc.setFont("helvetica","bold"); doc.setFontSize(8); doc.setTextColor(...ink);
      doc.text(detail.value,x+2.5,top+8.1,{maxWidth:detailWidth-5});
      if(detail.sub) {
        doc.setFont("helvetica","normal"); doc.setFontSize(5.5); doc.setTextColor(...muted);
        doc.text(detail.sub,x+2.5,top+11,{maxWidth:detailWidth-5});
      }
    });
    y += detailRows*(detailHeight+1.5)+3;

    const cardGap = 3, cardWidth = (contentWidth-cardGap*3)/4, cardHeight = 16;
    const cards = [
      {label:"CAPITAL",value:money(totals.principal)},
      {label:"INTERESES",value:money(totals.interest)},
      {label:"CARGOS",value:money(totals.fees)},
      {label:"TOTAL A PAGAR",value:money(totals.total),primary:true}
    ];
    cards.forEach((card,index)=>{
      const x=marginX+index*(cardWidth+cardGap);
      doc.setFillColor(...(card.primary?blue:paleBlue)); doc.setDrawColor(...(card.primary?blue:line));
      doc.roundedRect(x,y,cardWidth,cardHeight,1.5,1.5,"FD");
      doc.setFont("helvetica","bold"); doc.setFontSize(6); doc.setTextColor(...(card.primary?[220,231,255]:muted));
      doc.text(card.label,x+3,y+5);
      doc.setFontSize(9); doc.setTextColor(...(card.primary?[255,255,255]:ink));
      doc.text(card.value,x+3,y+11.5,{maxWidth:cardWidth-6});
    });
    y += cardHeight+5;

    const hasFees = rows.some(row=>Math.abs(Number(row.feesDue||0))>0.0001);
    const headers = ["Cuota","Vencimiento","Saldo inicial","Capital","Interés",...(hasFees?["Cargos"]:[]),"Total a pagar"];
    const body = rows.map(row=>[
      String(row.installmentNo),pdfDateLabel(row.dueDate),money(row.openingBalance),
      money(row.principalDue),money(row.interestDue),...(hasFees?[money(row.feesDue)]:[]),money(row.totalDue)
    ]);
    if(!body.length) body.push(["—","—","—","—","—",...(hasFees?["—"]:[]),"Sin cuotas"]);
    const foot = hasFees
      ? [["","TOTALES","",money(totals.principal),money(totals.interest),money(totals.fees),money(totals.total)]]
      : [["","TOTALES","",money(totals.principal),money(totals.interest),money(totals.total)]];
    const usable = contentWidth;
    const quotaWidth = 12, dateWidth = 26;
    const moneyColumnCount = hasFees ? 5 : 4;
    const moneyWidth = (usable-quotaWidth-dateWidth)/moneyColumnCount;
    const widths = [quotaWidth,dateWidth,...Array(moneyColumnCount).fill(moneyWidth)];
    doc.setFont("helvetica","normal"); doc.setFontSize(6.5); doc.setTextColor(...muted);
    doc.text("CRONOGRAMA DE PAGOS · " + rows.length + " CUOTAS · VALORES EN COP",marginX,y);
    doc.autoTable({
      startY:y+2,
      tableWidth:usable,
      head:[headers],
      body,
      foot,
      showHead:"everyPage",
      showFoot:"lastPage",
      theme:"grid",
      rowPageBreak:"avoid",
      margin:{top:25,right:marginX,bottom:marginY,left:marginX},
      styles:{font:"helvetica",fontSize:7,cellPadding:1.25,minCellHeight:4.8,textColor:ink,lineColor:line,lineWidth:0.12,overflow:"ellipsize",valign:"middle"},
      headStyles:{fillColor:blue,textColor:[255,255,255],fontStyle:"bold",fontSize:6.8,cellPadding:1.6},
      footStyles:{fillColor:paleBlue,textColor:blue,fontStyle:"bold",fontSize:7,cellPadding:1.5},
      alternateRowStyles:{fillColor:[250,252,255]},
      columnStyles:Object.fromEntries(widths.map((width,index)=>[index,{cellWidth:width,halign:index<2?"center":"right"}])),
      didParseCell:data=>{ if(data.section==="head" && data.column.index>=2) data.cell.styles.halign="right";
        if(data.section==="foot" && data.column.index===1) data.cell.styles.halign="left";
        if(data.section==="foot" && data.column.index>=3) data.cell.styles.halign="right"; },
      willDrawPage:data=>{ if(data.pageNumber>1) drawContinuationHeader(); },
      didDrawPage:()=>{}
    });
    const totalPages = doc.internal.getNumberOfPages();
    for(let page=1;page<=totalPages;page++){
      doc.setPage(page);
      doc.setDrawColor(...line); doc.line(marginX,pageHeight-20,pageWidth-marginX,pageHeight-20);
      doc.setFont("helvetica","normal"); doc.setFontSize(6); doc.setTextColor(...muted);
      doc.text("NÚCLEO Finanzas · Simulador de acuerdos",marginX,pageHeight-16);
      doc.text("Página "+page+" de "+totalPages,pageWidth-marginX,pageHeight-16,{align:"right"});
    }
    const noteY = doc.lastAutoTable.finalY + 5;
    if(noteY < pageHeight-marginY-8){
      doc.setPage(totalPages); doc.setFont("helvetica","normal"); doc.setFontSize(6); doc.setTextColor(...muted);
      doc.text("Interés calculado por períodos mensuales completos sobre el saldo inicial de cada cuota.",marginX,noteY,{maxWidth:contentWidth});
    }
    const safeName = String(item.title||"acuerdo").normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-zA-Z0-9_-]+/g,"_").slice(0,48);
    doc.save("Nucleo_Propuesta_"+safeName+".pdf");
  }

  async function transfer(id) {
    const item = (S.agreementSimulations||[]).find(x=>x.id===id);
    if (!item) throw Error("No encontramos esa simulación.");
    const ok = await showConfirm({
  title: "Trasladar propuesta",
  message: "¿Trasladar esta propuesta a Créditos? Se abrirá el formulario con estos datos.",
  confirmText: "Trasladar",
  cancelText: "Cancelar",
  tone: "default"
});
if (!ok) return;
    const t = item.terms;
    CreditModule.openCreate({
      direction:t.direction, name:item.title, principal:t.principal, mode:t.interestMode,
      frequency:t.frequency, start_date:t.startDate, first_due_date:t.firstDueDate,
      installment_count:t.installmentCount, rate:Number(t.rate)*100, rate_unit:t.rateUnit,
      fixed_interest_amount:t.fixedInterestAmount, fee_per_installment:t.feePerInstallment,
      single_interest_mode:t.singleInterestMode
    });
  }

  function html() {
    const items = S.agreementSimulations || [];
    if (S.agreementLoading) return `<section class="panel-card"><p role="status">Cargando tus simulaciones…</p></section>`;
    return `<section class="panel-card agreement-page">
      <div class="panel-heading"><div><span class="eyebrow">NEGOCIACIÓN · SIN COMPROMISO</span><h2>Simulador de acuerdos</h2><p>Prepara propuestas, compara alternativas y conserva solo las negociaciones que te interesen.</p></div><button class="p" data-a="agreementNew">＋ Nueva simulación</button></div>
      <div class="agreement-safety"><strong>Espacio independiente</strong><span>Las simulaciones no suman ingresos, gastos, pagos, deudas ni afectan tus indicadores. Solo al trasladar y confirmar una propuesta en Créditos se crea un compromiso real.</span></div>
      ${items.length ? `<div class="agreement-list">${items.map(item=>`<article class="agreement-card"><div class="agreement-card-head"><div><span class="tag">${({draft:"Borrador",proposed:"Propuesta enviada",accepted:"Aceptada",rejected:"Descartada"})[item.status]||"Borrador"}</span><h3>${escapeHtml(item.title)}</h3><p>${escapeHtml(MODES[item.terms?.interestMode]||"Modalidad") } · ${escapeHtml(FREQ[item.terms?.frequency]||item.terms?.frequency||"")} · ${item.schedule?.length||0} cuotas · ${dateLabel(item.updatedAt?.slice(0,10))}</p></div><strong>${currency((item.schedule||[]).reduce((s,r)=>s+r.totalDue,0))}</strong></div>
      <div class="agreement-card-actions"><button class="s" data-a="agreementEdit" data-i="${item.id}">Editar</button><button class="s" data-a="agreementDuplicate" data-i="${item.id}">Duplicar</button><button class="s" data-a="agreementPdf" data-i="${item.id}">Guardar PDF</button><button class="s" data-a="agreementTransfer" data-i="${item.id}">Trasladar a Créditos</button><button class="s delete-action" data-a="agreementDelete" data-i="${item.id}">Eliminar</button><select aria-label="Estado de simulación" data-agreement-status="${item.id}"><option value="draft" ${item.status==="draft"?"selected":""}>Borrador</option><option value="proposed" ${item.status==="proposed"?"selected":""}>Propuesta enviada</option><option value="accepted" ${item.status==="accepted"?"selected":""}>Aceptada</option><option value="rejected" ${item.status==="rejected"?"selected":""}>Descartada</option></select></div>
      <details><summary>Ver cronograma completo (${item.schedule?.length||0} cuotas)</summary>${scheduleTable(item.schedule||[])}</details></article>`).join("")}</div>` : '<div class="empty-state"><h3>Aún no tienes simulaciones</h3><p>Crea una propuesta para calcular cuotas y guardar alternativas de negociación. No se registrará como deuda real.</p></div>'}
    </section>`;
  }

  async function setStatus(id,status) {
    if (!["draft","proposed","accepted","rejected"].includes(status)) throw Error("Estado no válido.");
    const item = (S.agreementSimulations||[]).find(x=>x.id===id);
    if (!item) throw Error("No encontramos esa simulación.");
    await S.db.agreements.update(id, {...item, status});
    await load();
  }

  return Object.freeze({load,html,openForm,duplicate,remove,print,transfer,setStatus,pdfTotals,assertPdfScheduleIntegrity});
})();
A.agreementNew = () => AgreementSimulator.openForm();
A.agreementEdit = id => {
  const item=(S.agreementSimulations||[]).find(x=>x.id===id);
  if(!item) throw Error("No encontramos esa simulación.");
  AgreementSimulator.openForm(item);
};
A.agreementDuplicate = id => AgreementSimulator.duplicate(id);
A.agreementDelete = id => AgreementSimulator.remove(id);
A.agreementPdf = id => AgreementSimulator.print(id);
A.agreementTransfer = id => AgreementSimulator.transfer(id);
document.addEventListener("change", event => {
  const select=event.target.closest("[data-agreement-status]");
  if(!select) return;
  AgreementSimulator.setStatus(select.dataset.agreementStatus,select.value).catch(error=>alert(error.message));
});
