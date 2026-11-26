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
  const existingDebt = existing && isPayment ? S.debts.find(debt => debt.id === existing.debtId) : null;
  const split = existing && isPayment ? Finance.parts(existing, existingDebt) : null;
  const hasKnownSplit = !!(split && split.unclassified === 0 &&
    (split.capital > 0 || split.interest > 0 || split.fees > 0));
  const fields = [
    { k: "mode", l: "¿Qué salida quieres registrar?", opts: [["normal", "Gasto cotidiano"], ["debt", "Pago de deuda"]], v: isPayment ? "debt" : "normal" },
    { k: "date", l: "Fecha", t: "date", v: existing?.date || entryDate() },
    { k: "a", l: "Total pagado (COP)", v: existing?.amount },
    { k: "cat", l: "Categoría", opts: (S.cats || CATS).map(c => [c, c]), v: existing?.cat || (S.cats || CATS)[0], help: "Si registras un pago de deuda con intereses desglosados, no vuelvas a registrar esos mismos intereses como gasto separado." },
    { k: "d", l: "¿Qué deuda pagaste?", opts: ds.length ? ds.map(d => [d.id, `${d.name} · saldo ${cop(d.bal)}`]) : [["", "Primero agrega una deuda en Deudas"]], v: currentDebt || ds[0]?.id },
    { k: "allocation", l: "¿Conoces cómo se distribuyó el pago?", opts: [["unknown", "No conozco el desglose"], ["known", "Sí, conozco capital e intereses"]], v: !existing || !hasKnownSplit ? "unknown" : "known", help: "Si no conoces la distribución, NÚCLEO conserva el total sin inventar capital ni intereses." },
    { k: "interest", l: "Del total: intereses (COP)", v: split?.interest || "", help: "Los intereses no reducen lo que debes." },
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
      const unknown = v.allocation !== "known";
      const interest = unknown ? 0 : num(v.interest), fees = unknown ? 0 : num(v.fees), capital = unknown ? 0 : amount - interest - fees;
      const payment = unknown
        ? { debtId: debt.id, date: v.date, amount, type: "sin_desglose", parts: { capital: 0, interest: 0, fees: 0, unclassified: amount }, note: v.note.trim() }
        : { debtId: debt.id, date: v.date, amount, type: "mixto", parts: { capital, interest, fees, unclassified: 0 }, note: v.note.trim() };
      Finance.validatePayment(payment);
      const previous = S.payments.find(p => p.id === recordId && p.debtId === debt.id);
      const available = debt.bal + (previous ? Finance.parts(previous, debt).capital : 0);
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
  // Un pago existente no puede trasladarse a otra deuda: eso dejaría el saldo anterior incorrecto.
  if (existing && isPayment) {
    $("field-d").disabled = true;
    const fixedDebt = document.createElement("input"); fixedDebt.type = "hidden"; fixedDebt.name = "d"; fixedDebt.value = existing.debtId; $("f").appendChild(fixedDebt);
  }
  function preview() {
    const debtMode = $("field-mode").value === "debt";
    const detailed = debtMode && $("field-allocation").value === "known";
    for (const key of ["d", "allocation", "interest", "fees"]) {
      const input = $("field-" + key);
      const visible = key === "d" || key === "allocation" ? debtMode : detailed;
      input.hidden = !visible;
      input.disabled = !visible;
      $("f").querySelector(`label[for="field-${key}"]`).hidden = !visible;
      if (input.nextElementSibling?.classList.contains("field-help")) input.nextElementSibling.hidden = !visible;
    }
    $("field-cat").hidden = debtMode;
    $("field-cat").disabled = debtMode;
    $("f").querySelector('label[for="field-cat"]').hidden = debtMode;
    let total, capital;
    try { total = num($("field-a").value); capital = total - num($("field-interest").value) - num($("field-fees").value); }
    catch (error) { $("form-preview").hidden = false; $("form-preview").textContent = error.message; return; }
    $("form-preview").hidden = !debtMode;
    $("form-preview").textContent = !debtMode ? "" : !detailed
      ? `Registrarás una salida de caja de ${cop(total)}. El pago quedará sin desglose y no reducirá el capital ni se contabilizará como interés hasta contar con información verificable.`
      : `Registrarás una salida de caja de ${cop(total)}. Tu deuda bajará ${cop(Math.max(0, capital))}. Capital = total − intereses − cargos.${capital < 0 ? " Revisa: los intereses y cargos superan el total." : ""}`;
  }
  $("f").oninput = preview;
  $("field-mode").onchange = preview;
  $("field-allocation").onchange = preview;
  preview();
}
