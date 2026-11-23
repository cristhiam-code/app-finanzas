// FORMULARIOS DE MOVIMIENTO: ingreso, gasto cotidiano y pago de deuda.
const entryDate = () => (S.viewM && S.viewM !== mk() ? S.viewM + "-01" : today());

function incomeForm(existing) {
  const recordId = existing?.id || crypto.randomUUID();
  if (existing) checkOpen(existing.date);
  form(existing ? "Editar ingreso" : "Registrar ingreso", [
    { k: "date", l: "Fecha", t: "date", v: existing?.date || entryDate() },
    { k: "s", l: "¿De dónde viene el dinero?", t: "text", v: existing?.source, help: "Por ejemplo: salario, venta o préstamo del banco." },
    { k: "kind", l: "Tipo de ingreso", opts: [["own", "Ingreso propio"], ["loan", "Préstamo recibido"]], v: existing?.kind || "own" },
    { k: "g", l: "Dinero recibido (COP)", v: existing?.gross },
    { k: "c", l: "Costo de generar este ingreso (COP, opcional)", v: existing?.cost || "", help: "Se cuenta una sola vez como gasto en la misma fecha. No lo registres de nuevo." },
  ], async v => {
    checkOpen(v.date);
    if (existing) checkOpen(existing.date);
    if (!v.s.trim() || !num(v.g)) throw Error("Escribe la fuente y un valor mayor que cero.");
    if (v.kind === "loan" && num(v.c)) throw Error("Registra los cargos del préstamo como un gasto separado.");
    const value = { date: v.date, source: v.s.trim(), gross: num(v.g), cost: num(v.c), kind: v.kind };
    if (existing) await S.db.doc("incomes/" + existing.id).set(value);
    else await S.db.doc("incomes/" + recordId).set(value);
  });
}

function expenseForm(existing = null, selectedDebt = false) {
  const recordId = existing?.id || crypto.randomUUID();
  if (existing) checkOpen(existing.date);
  const isPayment = !!selectedDebt;
  const ds = calc().filter(d => d.act || d.id === existing?.debtId);
  const currentDebt = typeof selectedDebt === "string" ? selectedDebt : existing?.debtId;
  const split = existing && isPayment ? Finance.parts(existing) : null;
  const fields = [
    { k: "mode", l: "¿Qué salida quieres registrar?", opts: [["normal", "Gasto cotidiano"], ["debt", "Pago de deuda"]], v: isPayment ? "debt" : "normal" },
    { k: "date", l: "Fecha", t: "date", v: existing?.date || entryDate() },
    { k: "a", l: "Total pagado (COP)", v: existing?.amount },
    { k: "cat", l: "Categoría", opts: (S.cats || CATS).map(c => [c, c]), v: existing?.cat || (S.cats || CATS)[0] },
    { k: "d", l: "¿Qué deuda pagaste?", opts: ds.length ? ds.map(d => [d.id, `${d.name} · saldo ${cop(d.bal)}`]) : [["", "Primero agrega una deuda en Deudas"]], v: currentDebt || ds[0]?.id },
    { k: "interest", l: "Del total: intereses reales cobrados (COP)", v: split ? split.interest : (isPayment ? (ds.find(d => d.id === currentDebt)?.intDue || 0) : ""), help: "NÚCLEO propone el interés mensual estimado sobre el saldo pendiente. Confirma o ajusta el valor exacto que te cobró el acreedor. Los intereses no reducen el capital." },
    { k: "fees", l: "Del total: otros cargos (COP)", v: split?.fees || "" },
    { k: "note", l: "Concepto o nota (opcional)", t: "text", v: existing?.note },
  ];
  form(existing ? "Editar gasto" : "Registrar gasto", fields, async v => {
    checkOpen(v.date);
    if (existing) checkOpen(existing.date);
    const amount = num(v.a);
    if (!amount) throw Error("Escribe un total mayor que cero.");
    if (v.mode === "debt") {
      const debt = calc().find(d => d.id === v.d);
      if (!debt) throw Error("Primero agrega una deuda en la sección Deudas.");
      const interest = num(v.interest), fees = num(v.fees), capital = amount - interest - fees;
      const payment = { debtId: debt.id, date: v.date, amount, type: "mixto", parts: { capital, interest, fees }, note: v.note.trim() };
      Finance.validatePayment(payment);
      const previous = S.payments.find(p => p.id === recordId && p.debtId === debt.id);
      const available = debt.bal + (previous ? Finance.parts(previous).capital : 0);
      if (capital > available) throw Error(`El capital supera el saldo de la deuda (${cop(available)}).`);
      if (existing) await S.db.doc("payments/" + existing.id).set(payment);
      else await S.db.doc("payments/" + recordId).set(payment);
    } else {
      if (!v.cat) throw Error("Agrega una categoría antes de registrar este gasto.");
      const expense = { date: v.date, cat: v.cat, amount, note: v.note.trim() };
      if (existing) await S.db.doc("expenses/" + existing.id).set(expense);
      else await S.db.doc("expenses/" + recordId).set(expense);
    }
  });
  if (existing) $("field-mode").disabled = true;
  if (existing) {
    const fixed = document.createElement("input"); fixed.type = "hidden"; fixed.name = "mode"; fixed.value = isPayment ? "debt" : "normal"; $("f").appendChild(fixed);
  }
  function preview() {
    const debtMode = $("field-mode").value === "debt";
    for (const key of ["d", "interest", "fees"]) {
      const input = $("field-" + key);
      input.hidden = !debtMode;
      input.disabled = !debtMode;
      $("f").querySelector(`label[for="field-${key}"]`).hidden = !debtMode;
      if (input.nextElementSibling?.classList.contains("field-help")) input.nextElementSibling.hidden = !debtMode;
    }
    $("field-cat").hidden = debtMode;
    $("field-cat").disabled = debtMode;
    $("f").querySelector('label[for="field-cat"]').hidden = debtMode;
    let total, capital;
    try { total = num($("field-a").value); capital = total - num($("field-interest").value) - num($("field-fees").value); }
    catch (error) { $("form-preview").hidden = false; $("form-preview").textContent = error.message; return; }
    $("form-preview").hidden = !debtMode;
    $("form-preview").textContent = debtMode
      ? `Registrarás un gasto de ${cop(total)}. Tu deuda bajará ${cop(Math.max(0, capital))}. Capital = total − intereses − cargos.${capital < 0 ? " Revisa: los intereses y cargos superan el total." : ""}`
      : "";
  }
  $("f").oninput = preview;
  $("field-mode").onchange = preview;
  $("field-d").onchange = () => {
    const selected = calc().find(debt => debt.id === $("field-d").value);
    if (selected) $("field-interest").value = String(Math.round(selected.intDue || 0));
    preview();
  };
  preview();
}
