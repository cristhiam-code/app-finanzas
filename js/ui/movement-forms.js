// FORMULARIOS DE MOVIMIENTO: ingresos, gastos, compras con tarjeta y pagos de deuda.
const entryDate = () => (S.viewM && S.viewM !== mk() ? S.viewM + "-01" : today());

function incomeForm(existing) {
  const recordId = existing?.id || crypto.randomUUID();
  if (existing) checkOpen(existing.date);
  form(existing ? "Editar ingreso" : "Registrar ingreso", [
    { k: "date", l: "Fecha", t: "date", v: existing?.date || entryDate() },
    { k: "s", l: "¿De dónde viene el dinero?", t: "text", v: existing?.source, help: "Por ejemplo: salario, venta o préstamo del banco." },
    { k: "kind", l: "Tipo de ingreso", opts: [["own", "Ingreso propio"], ["loan", "Préstamo recibido"]], v: existing?.kind || "own" },
    { k: "g", l: "Dinero recibido (COP)", v: existing?.gross },
    { k: "c", l: "Costo de generar este ingreso (COP, opcional)", v: existing?.cost || "", help: "Si registras la venta por su utilidad neta, deja el costo en cero para no descontarlo dos veces." },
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
  const ds = calc().filter(d => d.act || d.kind === "credit_card" || d.id === existing?.debtId);
  const currentDebt = typeof selectedDebt === "string" ? selectedDebt : existing?.debtId;
  const split = existing && isPayment ? Finance.parts(existing) : null;
  const splitUnverified = !!split && !split.allocationKnown;
  const initialMode = existing?.paymentMethod === "credit_card" ? "card" : isPayment ? "debt" : "normal";
  const fields = [
    { k: "mode", l: "¿Qué salida quieres registrar?", opts: [["normal", "Gasto pagado con dinero propio"], ["card", "Compra con tarjeta de crédito"], ["debt", "Pago de deuda o tarjeta"]], v: initialMode },
    { k: "date", l: "Fecha", t: "date", v: existing?.date || entryDate() },
    { k: "a", l: "Valor de la operación (COP)", v: existing?.amount },
    { k: "cat", l: "Categoría", opts: (S.cats || CATS).map(c => [c, c]), v: existing?.cat || (S.cats || CATS)[0] },
    { k: "d", l: "Tarjeta o deuda", opts: ds.length ? ds.map(d => [d.id, `${d.name} · saldo ${cop(d.bal)}`]) : [["", "Primero agrega una deuda"]], v: currentDebt || ds[0]?.id },
    { k: "capital", l: "Del total: capital realmente abonado (COP)", v: split?.allocationKnown ? split.capital : "", help: "Úsalo cuando el saldo registrado represente únicamente capital." },
    { k: "balanceReduction", l: "Del total: reducción real del saldo consolidado (COP)", v: split?.balanceReductionKnown ? split.balanceReduction : "", help: "Es cuánto bajó el total que debías. No significa necesariamente que todo fuera capital contable." },
    { k: "interest", l: "Del total: intereses reales cobrados (COP)", v: split?.allocationKnown ? split.interest : "", help: splitUnverified ? "Este pago antiguo no tiene distribución confirmada. No uses estimaciones." : "Escribe el interés que realmente te cobraron. Si fue cero, escribe 0." },
    { k: "fees", l: "Del total: otros cargos (COP)", v: split?.allocationKnown ? split.fees : "" },
    { k: "note", l: "Concepto o nota (opcional)", t: "text", v: existing?.note },
  ];
  form(existing ? "Editar movimiento" : "Registrar movimiento", fields, async v => {
    checkOpen(v.date);
    if (existing) checkOpen(existing.date);
    const amount = num(v.a);
    if (!amount) throw Error("Escribe un valor mayor que cero.");
    if (v.mode === "debt") {
      const debt = calc().find(d => d.id === v.d);
      if (!debt) throw Error("Selecciona una deuda válida.");
      if (existing && existing.debtId !== debt.id) {
        throw Error("Para conservar el historial, no puedes cambiar la deuda asociada a un pago existente. Edita únicamente su fecha, valor o distribución.");
      }
      const unresolvedOtherPayments = S.payments.some(payment =>
        payment.debtId === debt.id && payment.id !== existing?.id && !Finance.parts(payment).allocationKnown
      );
      if (unresolvedOtherPayments && (!existing || Finance.parts(existing).allocationKnown)) {
        throw Error("Primero clasifica los pagos históricos sin desglose de esta deuda. No modifiques otros pagos mientras el saldo sea incierto.");
      }
      if (!existing && debt.balanceProvisional) {
        throw Error("No registres otro pago hasta conciliar el saldo provisional y confirmar cuánto redujeron la deuda los pagos anteriores.");
      }
      const paymentBalanceType = Finance.paymentBalanceType(existing, debt);
      let payment;
      if (paymentBalanceType === "principal_only") {
        if (String(v.interest ?? "").trim() === "" || String(v.capital ?? "").trim() === "")
          throw Error("Confirma el capital y los intereses reales. Si no hubo intereses, escribe 0.");
        const capital = num(v.capital), interest = num(v.interest), fees = num(v.fees);
        if (capital + interest + fees !== amount) throw Error("Capital, intereses y otros cargos deben sumar exactamente el total pagado.");
        payment = { debtId: debt.id, date: v.date, amount, type: "mixto", allocationMode: "principal_split", parts: { capital, interest, fees }, note: v.note.trim() };
      } else if (paymentBalanceType === "consolidated_includes_interest") {
        if (String(v.balanceReduction ?? "").trim() === "" || String(v.interest ?? "").trim() === "")
          throw Error("Confirma cuánto redujo el saldo consolidado y cuánto fue interés real. Si no hubo interés nuevo, escribe 0.");
        const balanceReduction = num(v.balanceReduction), interest = num(v.interest), fees = num(v.fees);
        if (balanceReduction + interest + fees !== amount) throw Error("Reducción del saldo, intereses y cargos deben sumar exactamente el total pagado.");
        payment = { debtId: debt.id, date: v.date, amount, type: "mixto", allocationMode: "consolidated_balance", balanceReduction, parts: { capital: 0, interest, fees }, note: v.note.trim() };
      } else {
        const rawReduction = String(v.balanceReduction ?? "").trim();
        const balanceReduction = rawReduction === "" ? undefined : num(rawReduction);
        if (balanceReduction !== undefined && (!Number.isSafeInteger(balanceReduction) || balanceReduction < 0 || balanceReduction > amount))
          throw Error("La reducción del saldo debe estar entre cero y el total pagado.");
        payment = { debtId: debt.id, date: v.date, amount, type: "cuota", allocationMode: "unknown", ...(balanceReduction === undefined ? {} : { balanceReduction }), note: v.note.trim() };
      }
      Finance.validatePayment(payment);
      const previous = S.payments.find(p => p.id === recordId && p.debtId === debt.id);
      const available = debt.bal + (previous ? Finance.parts(previous).balanceReduction : 0);
      const reduction = paymentBalanceType === "principal_only" ? num(v.capital) : num(v.balanceReduction);
      if (reduction > available) throw Error(`La reducción supera el saldo pendiente (${cop(available)}).`);
      if (existing) await S.db.doc("payments/" + existing.id).set(payment);
      else await S.db.doc("payments/" + recordId).set(payment);
    } else if (v.mode === "card") {
      const debt = S.debts.find(d => d.id === v.d && d.kind === "credit_card");
      if (!debt) throw Error("Selecciona una obligación creada como tarjeta de crédito.");
      if (!v.cat) throw Error("Selecciona una categoría para la compra.");
      const expense = { date: v.date, cat: v.cat, amount, note: v.note.trim(), paymentMethod: "credit_card", debtId: debt.id };
      if (existing) await S.db.doc("expenses/" + existing.id).set(expense);
      else await S.db.doc("expenses/" + recordId).set(expense);
    } else {
      if (!v.cat) throw Error("Agrega una categoría antes de registrar este gasto.");
      const expense = { date: v.date, cat: v.cat, amount, note: v.note.trim(), paymentMethod: "cash" };
      if (existing) await S.db.doc("expenses/" + existing.id).set(expense);
      else await S.db.doc("expenses/" + recordId).set(expense);
    }
  });
  if (existing) $("field-mode").disabled = true;
  if (existing) {
    const fixed = document.createElement("input"); fixed.type = "hidden"; fixed.name = "mode"; fixed.value = initialMode; $("f").appendChild(fixed);
  }
  function preview() {
    const mode = $("field-mode").value;
    const debtMode = mode === "debt" || mode === "card";
    const cardMode = mode === "card";
    const debtSelect = $("field-d");
    const options = [...debtSelect.options];
    for (const option of options) {
      const debt = S.debts.find(d => d.id === option.value);
      option.hidden = cardMode ? debt?.kind !== "credit_card" : false;
      option.disabled = cardMode ? debt?.kind !== "credit_card" : false;
    }
    const selectedDebt = S.debts.find(debt => debt.id === debtSelect.value);
    const profile = existing?.allocationMode === "consolidated_balance"
      ? "consolidated_includes_interest"
      : existing?.allocationMode === "principal_split" ? "principal_only" : (selectedDebt?.balanceType || "unknown");
    for (const key of ["d", "capital", "balanceReduction", "interest", "fees"]) {
      const input = $("field-" + key);
      const visible = key === "d" ? debtMode :
        key === "capital" ? mode === "debt" && profile === "principal_only" :
        key === "balanceReduction" ? mode === "debt" && profile !== "principal_only" :
        mode === "debt" && profile !== "unknown";
      input.hidden = !visible; input.disabled = !visible;
      $("f").querySelector(`label[for="field-${key}"]`).hidden = !visible;
      if (input.nextElementSibling?.classList.contains("field-help")) input.nextElementSibling.hidden = !visible;
    }
    $("field-cat").hidden = mode === "debt";
    $("field-cat").disabled = mode === "debt";
    $("f").querySelector('label[for="field-cat"]').hidden = mode === "debt";
    const total = num($("field-a").value);
    const capital = num($("field-capital").value);
    const balanceReduction = num($("field-balanceReduction").value);
    const interest = num($("field-interest").value), fees = num($("field-fees").value);
    const previousParts = existing && selectedDebt && existing.debtId === selectedDebt.id ? Finance.parts(existing) : null;
    const previousCapitalReduction = previousParts?.balanceReductionKnown ? previousParts.balanceReduction : 0;
    const balanceBeforeThisPayment = selectedDebt ? selectedDebt.bal + previousCapitalReduction : 0;
    const principalPreview = mode === "debt" && profile === "principal_only" && selectedDebt
      ? `\nSaldo de capital antes de este cambio: ${cop(balanceBeforeThisPayment)} · Abono a capital: ${cop(capital)} · Saldo proyectado después de guardar: ${cop(Math.max(0, balanceBeforeThisPayment - capital))} · Intereses cobrados: ${cop(interest)} · Otros cargos: ${cop(fees)}`
      : "";";
    $("form-preview").hidden = !debtMode;
    $("form-preview").textContent = mode === "card"
      ? "La compra se registra como gasto y aumenta el saldo de la tarjeta. No reduce tu efectivo hasta que registres el pago de la tarjeta."
      : mode === "debt" && profile === "principal_only"
        ? `Distribución: capital ${cop(capital)}, intereses ${cop(interest)} y cargos ${cop(fees)}. Total informado: ${cop(capital + interest + fees)} de ${cop(total)}.${principalPreview}`
        : mode === "debt" && profile === "consolidated_includes_interest"
          ? `Reducción del saldo ${cop(balanceReduction)}, intereses ${cop(interest)} y cargos ${cop(fees)}. Total informado: ${cop(balanceReduction + interest + fees)} de ${cop(total)}. La reducción no se presenta como capital contable.`
          : mode === "debt"
            ? "La composición de esta deuda no está confirmada. El pago se guardará sin atribuirlo a capital ni a intereses; puedes indicar cuánto bajó el saldo total si conoces ese dato."
            : "";
    if (mode === "card" && debtSelect.value) {
      const selected = S.debts.find(d => d.id === debtSelect.value);
      if (selected?.kind !== "credit_card") $("form-preview").textContent = "Selecciona una tarjeta de crédito registrada en Deudas.";
    }
  }
  $("f").oninput = preview;
  $("field-mode").onchange = preview;
  $("field-d").onchange = preview;
  preview();
}
