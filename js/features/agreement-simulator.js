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
  const defaultDate = () => new Date().toISOString().slice(0,10);
  const defaultNextMonth = () => { const d=new Date(); d.setDate(1); d.setMonth(d.getMonth()+1); return d.toISOString().slice(0,10); };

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
      principal: Math.round(Number(values.principal)), interestMode: mode,
      frequency: mode === "single_due" ? "once" : values.frequency,
      startDate: values.start_date, firstDueDate: values.first_due_date,
      installmentCount: mode === "single_due" ? 1 : Number(values.installment_count),
      rate: Number(values.rate||0)/100, rateUnit: values.rate_unit,
      fixedInterestAmount: Math.round(Number(values.fixed_interest_amount||0)),
      feePerInstallment: Math.round(Number(values.fee_per_installment||0)),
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
        <label>Capital o saldo a negociar (COP)</label><input name="principal" type="number" min="1" step="1" required value="${initial.principal || ""}">
        <label>Modalidad de interés</label><select name="mode">${Object.entries(MODES).map(([k,v])=>`<option value="${k}">${v}</option>`).join("")}</select>
        <div id="agreement-frequency-wrap"><label>Periodicidad</label><select name="frequency"><option value="monthly">Mensual</option><option value="biweekly">Cada 15 días</option><option value="weekly">Semanal</option></select></div>
        <label>Inicio del cálculo de intereses</label><input name="start_date" type="date" required value="${initial.startDate || defaultDate()}">
        <label>Primer vencimiento</label><input name="first_due_date" type="date" required value="${initial.firstDueDate || defaultNextMonth()}">
        <div id="agreement-count-wrap"><label>Número de cuotas</label><input name="installment_count" type="number" min="1" max="600" value="${initial.installmentCount || 12}"></div>
        <div id="agreement-rate-wrap"><label>Tasa efectiva (%)</label><input name="rate" type="number" min="0" max="999.999" step="0.000001" value="${initial.rate != null ? Number(initial.rate)*100 : 7}"></div>
        <div id="agreement-rate-unit-wrap"><label>Unidad de la tasa</label><select name="rate_unit"><option value="annual_effective">Efectiva anual</option><option value="monthly_effective">Efectiva mensual</option><option value="period_effective">Efectiva por período</option></select></div>
        <div id="agreement-fixed-wrap" hidden><label>Interés fijo por período (COP)</label><input name="fixed_interest_amount" type="number" min="0" step="1" value="${initial.fixedInterestAmount || 0}"></div>
        <div id="agreement-single-wrap" hidden><label>Interés del pago único</label><select name="single_interest_mode"><option value="simple">Simple</option><option value="compound">Compuesto</option></select></div>
        <label>Cargos por cuota (COP)</label><input name="fee_per_installment" type="number" min="0" step="1" value="${initial.feePerInstallment || 0}">
        <section class="credit-preview"><h3>Cronograma completo</h3><div id="agreement-preview"><p>Completa las condiciones para calcular.</p></div></section>
        <p id="agreement-error" class="bad" role="alert"></p>
      </div>
      <div class="form-actions"><button type="button" data-agreement-close>Cancelar</button><button type="submit" class="p">Guardar simulación</button></div>`;
    openModal();
    formNode.querySelectorAll("[data-agreement-close]").forEach(b=>b.onclick=closeForm);
    const set = (name,value) => { if(value != null && formNode.elements[name]) formNode.elements[name].value=value; };
    for (const name of ["direction","frequency","rate_unit","single_interest_mode"]) set(name, initial[name]);
    set("mode", initial.interestMode || initial.mode);
    set("rate", initial.rate != null ? Number(initial.rate)*100 : 7);
    set("rate_unit", initial.rateUnit || "monthly_effective");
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
    if (!confirm(`¿Eliminar definitivamente la simulación “${item.title}”? No se eliminará ni modificará ningún crédito real.`)) return;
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
      await loadScript("https://cdn.jsdelivr.net/npm/jspdf@2.5.2/dist/jspdf.umd.min.js");
      await loadScript("https://cdn.jsdelivr.net/npm/jspdf-autotable@3.8.4/dist/jspdf.plugin.autotable.min.js");
      if (!window.jspdf?.jsPDF?.API?.autoTable) throw Error("El generador de tablas PDF no está disponible.");
      return window.jspdf.jsPDF;
    })().catch(error => { agreementPdfLibrariesPromise = null; throw error; });
    return agreementPdfLibrariesPromise;
  }

  async function print(id) {
    const item = (S.agreementSimulations||[]).find(x=>x.id===id);
    if (!item) throw Error("No encontramos esa simulación.");
    const JsPDF = await loadAgreementPdfLibraries();
    const rows = item.schedule || [];
    const totals = rows.reduce((a,r)=>({
      p:a.p+Number(r.principalDue||0), i:a.i+Number(r.interestDue||0),
      f:a.f+Number(r.feesDue||0), t:a.t+Number(r.totalDue||0)
    }),{p:0,i:0,f:0,t:0});
    const doc = new JsPDF({orientation:"landscape",unit:"mm",format:"a4"});
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const blue = [30,58,138], ink = [30,41,59], muted = [100,116,139];
    const line = [219,226,239], paper = [248,250,255];
    const money = value => "$ " + new Intl.NumberFormat("es-CO",{maximumFractionDigits:0}).format(Math.round(Number(value)||0));
    const issued = new Date().toLocaleString("es-CO",{day:"2-digit",month:"long",year:"numeric",hour:"2-digit",minute:"2-digit"});
    const terms = item.terms || {};
    const modeLabel = MODES[terms.interestMode] || "Modalidad de interés";
    const frequencyLabel = FREQ[terms.frequency] || "Periodicidad no especificada";
    const rateUnitLabels = {monthly_effective:"efectiva mensual",annual_effective:"efectiva anual",period_effective:"efectiva por período"};
    const rateDescription = terms.interestMode === "fixed_period"
      ? "Interés fijo por período: " + money(terms.fixedInterestAmount)
      : (terms.rate != null ? "Tasa " + new Intl.NumberFormat("es-CO",{maximumFractionDigits:4}).format(Number(terms.rate)*100) + "% " + (rateUnitLabels[terms.rateUnit] || "por período") : "Tasa no especificada");
    const drawHeader = () => {
      doc.setFillColor(...blue); doc.rect(0,0,pageWidth,34,"F");
      doc.setTextColor(255,255,255); doc.setFont("helvetica","bold"); doc.setFontSize(19);
      doc.text("NÚCLEO",28,15);
      doc.setFont("helvetica","normal"); doc.setFontSize(7); doc.setTextColor(220,231,255);
      doc.text("FINANZAS PERSONALES",28,21);
      doc.setFont("helvetica","bold"); doc.setFontSize(8);
      doc.text("PROPUESTA DE ACUERDO DE PAGO",pageWidth-15,15,{align:"right"});
      doc.setFont("helvetica","normal"); doc.setFontSize(7);
      doc.text("DOCUMENTO ORIENTATIVO · COP",pageWidth-15,21,{align:"right"});
    };
    drawHeader();
    try {
      const logo = new Image();
      logo.src = new URL("icons/apple-touch-icon.png",document.baseURI).href;
      await new Promise(resolve => { if(logo.complete) return resolve(); logo.onload=resolve; logo.onerror=resolve; });
      if(logo.complete && logo.naturalWidth) doc.addImage(logo,"PNG",15,5,10,10);
    } catch (_) {}
    let y = 43;
    doc.setTextColor(...ink); doc.setFont("helvetica","bold"); doc.setFontSize(15);
    doc.text(String(item.title || "Propuesta de acuerdo").slice(0,90),15,y);
    y += 7;
    doc.setFont("helvetica","normal"); doc.setFontSize(8); doc.setTextColor(...muted);
    doc.text("Propuesta orientativa · No constituye un compromiso registrado en NÚCLEO.",15,y);
    doc.text("Generado: " + issued,pageWidth-15,y,{align:"right"});
    y += 8;
    doc.setFillColor(...paper); doc.setDrawColor(...line);
    doc.roundedRect(15,y,pageWidth-30,19,2,2,"FD");
    doc.setFont("helvetica","bold"); doc.setFontSize(8); doc.setTextColor(...blue);
    doc.text(modeLabel,19,y+6);
    doc.setFont("helvetica","normal"); doc.setFontSize(8); doc.setTextColor(...ink);
    doc.text(frequencyLabel + "  ·  " + rateDescription,19,y+12);
    y += 25;
    const cardGap = 4, cardWidth = (pageWidth-30-cardGap*3)/4, cardHeight = 22;
    const cards = [
      {label:"CAPITAL",value:money(totals.p)},
      {label:"INTERESES",value:money(totals.i)},
      {label:"OTROS CARGOS",value:money(totals.f)},
      {label:"TOTAL DE LA PROPUESTA",value:money(totals.t),primary:true}
    ];
    cards.forEach((card,index)=>{
      const x=15+index*(cardWidth+cardGap);
      doc.setFillColor(...(card.primary?blue:paper)); doc.setDrawColor(...(card.primary?blue:line));
      doc.roundedRect(x,y,cardWidth,cardHeight,2,2,"FD");
      doc.setFont("helvetica","bold"); doc.setFontSize(7);
      doc.setTextColor(...(card.primary?[220,231,255]:muted)); doc.text(card.label,x+4,y+7);
      doc.setFontSize(11); doc.setTextColor(...(card.primary?[255,255,255]:ink));
      doc.text(card.value,x+4,y+16,{maxWidth:cardWidth-8});
    });
    y += cardHeight+8;
    doc.setFont("helvetica","normal"); doc.setFontSize(7); doc.setTextColor(...muted);
    doc.text("Cronograma de pagos · " + rows.length + " cuota(s) · Valores expresados en pesos colombianos (COP)",15,y);
    doc.autoTable({
      startY:y+3,
      head:[["Cuota","Vencimiento","Saldo inicial","Capital","Interés","Cargos","Total a pagar"]],
      body:rows.length?rows.map(r=>[
        String(r.installmentNo),dateLabel(r.dueDate),money(r.openingBalance),
        money(r.principalDue),money(r.interestDue),money(r.feesDue),money(r.totalDue)
      ]):[["—","—","—","—","—","—","Sin cuotas calculadas"]],
      theme:"grid",rowPageBreak:"avoid",
      margin:{top:42,right:15,bottom:18,left:15},
      styles:{font:"helvetica",fontSize:8,cellPadding:3,textColor:ink,lineColor:line,lineWidth:0.15,overflow:"linebreak",valign:"middle"},
      headStyles:{fillColor:blue,textColor:[255,255,255],fontStyle:"bold"},
      alternateRowStyles:{fillColor:[239,244,255]},
      columnStyles:{
        0:{cellWidth:18,halign:"center"},1:{cellWidth:34,halign:"center"},
        2:{cellWidth:43,halign:"right"},3:{cellWidth:34,halign:"right"},
        4:{cellWidth:32,halign:"right"},5:{cellWidth:27,halign:"right"},
        6:{cellWidth:38,halign:"right",fontStyle:"bold"}
      },
      willDrawPage:data=>{
        if(data.pageNumber>1) drawHeader();
      },
      didDrawPage:data=>{
        doc.setDrawColor(...line); doc.line(15,pageHeight-13,pageWidth-15,pageHeight-13);
        doc.setFont("helvetica","normal"); doc.setFontSize(7); doc.setTextColor(...muted);
        doc.text("NÚCLEO Finanzas · Propuesta no vinculante · " + issued,15,pageHeight-7);
        doc.text("Página "+data.pageNumber,pageWidth-15,pageHeight-7,{align:"right"});
      }
    });
    const finalY = doc.lastAutoTable?.finalY || y+12;
    if(finalY < pageHeight-28) {
      doc.setFont("helvetica","normal"); doc.setFontSize(7); doc.setTextColor(...muted);
      doc.text("Este documento es una simulación para apoyar una negociación. No registra, crea ni modifica obligaciones en NÚCLEO.",15,finalY+9,{maxWidth:pageWidth-30});
    }
    const safeName = String(item.title||"acuerdo").normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-zA-Z0-9_-]+/g,"_").slice(0,48);
    doc.save("Nucleo_Propuesta_"+safeName+".pdf");
  }

  function transfer(id) {
    const item = (S.agreementSimulations||[]).find(x=>x.id===id);
    if (!item) throw Error("No encontramos esa simulación.");
    if (!confirm("¿Trasladar esta propuesta a Créditos? Se abrirá el formulario con las condiciones. Todavía no se guardará ningún crédito ni movimiento; tendrás que revisar y confirmar allí.")) return;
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

  return Object.freeze({load,html,openForm,duplicate,remove,print,transfer,setStatus});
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
