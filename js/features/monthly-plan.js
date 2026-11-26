// PLAN DEL MES: prioriza compromisos y conserva liquidez antes de sugerir abonos extra.
function planHTML(ds, prof, gastos, creditData = {}) {
  const monthKey = creditData.month || (typeof mk === "function" ? mk() : ""),
    creditContracts = creditData.contracts || [],
    creditInstallments = creditData.installments || [],
    creditAllocations = creditData.allocations || [],
    creditById = new Map(creditContracts.map(credit => [credit.id, credit])),
    creditDues = creditInstallments
      .filter(installment => installment.isCurrent && installment.dueDate?.startsWith(monthKey))
      .map(installment => {
        const contract = creditById.get(installment.creditId);
        if (!contract || contract.direction !== "payable" || contract.status !== "active") return null;
        const paid = creditAllocations.filter(allocation => allocation.installmentId === installment.id)
          .reduce((total, allocation) => ({
            principal: total.principal + Number(allocation.principal || 0),
            interest: total.interest + Number(allocation.interest || 0),
            fees: total.fees + Number(allocation.fees || 0),
          }), { principal: 0, interest: 0, fees: 0 });
        const remaining = Math.max(0, Number(installment.principalDue) - paid.principal) +
          Math.max(0, Number(installment.interestDue) - paid.interest) +
          Math.max(0, Number(installment.feesDue) - paid.fees);
        return remaining > 0 ? {
          n: contract.name || "Crédito por pagar",
          m: remaining,
          dia: Number(installment.dueDate.slice(8, 10)),
          date: installment.dueDate,
        } : null;
      }).filter(Boolean),
    libre = Number(prof || 0) - Number(gastos || 0),
    deben = [
      ...ds.filter(d => d.act && d.intDue + d.cuDue > 0)
        .map(d => ({ n: d.name, m: d.intDue + d.cuDue, dia: d.dueDay || 99, estimated: true })),
      ...creditDues,
    ].sort((a, b) => a.dia - b.dia),
    oblig = deben.reduce((s, x) => s + x.m, 0),
    fila = (t, v, c = "") => `<div class="transaction-row"><div class="transaction-info"><strong>${esc(t)}</strong></div><strong class="${c}">${v}</strong></div>`;
  let h = `<section class="panel-card"><div class="panel-heading"><div><h2>Plan del mes</h2><p>Margen estimado con ingresos propios: ${cop(libre)}</p><small class="mu">No cuenta préstamos recibidos como ingreso. Verifica tu efectivo real y conserva dinero para imprevistos.</small></div></div>`;
  if (creditData.ready === false) {
    return h + `<p class="notice">No podemos preparar un plan fiable: no se pudieron verificar las cuotas de los créditos nuevos. Actualiza los datos antes de comprometer dinero o recomendar abonos extraordinarios.</p></section>`;
  }
  if (ds.some(debt => debt.balanceProvisional || (debt.act && (
    debt.interestStatus === "unknown" ||
    debt.installmentDueKnown === false ||
    (debt.interestStatus === "accruing" && debt.interestEstimateKnown === false)
  ))))
    return h + `<p class="notice">No podemos preparar un plan fiable todavía: hay deudas con condiciones de interés, composición de cuotas o pagos sin confirmar. Confirma cómo se compone cada saldo y cuál es el valor contractual de sus vencimientos antes de recomendar abonos extraordinarios.</p></section>`;
  if (creditContracts.some(credit => credit.direction === "payable" && credit.status === "active")) {
    return h + `<p class="b">Compromisos del mes</p>` +
      (deben.map(item => fila(item.n, cop(item.m))).join("") || '<p class="mu">No hay cuotas pendientes identificadas para este mes.</p>') +
      `<p class="notice">Las cuotas de créditos relacionales ya están incluidas en los compromisos, pero este plan todavía no compara sus tasas con las deudas tradicionales para distribuir abonos extraordinarios. No recomendamos pagos adicionales hasta completar esa comparación.</p></section>`;
  }
  if (libre <= 0) return h + `<p class="mu">Con los movimientos registrados no queda margen estimado para nuevas obligaciones. No comprometas dinero que no tienes disponible; revisa tus gastos y vencimientos.</p>${deben.length ? fila("Compromisos pendientes", cop(oblig)) : ""}</section>`;
  h += `<p class="b">1. Prioriza los compromisos del mes</p>` +
    (deben.map(x => fila(x.n + (x.estimated ? " · estimado" : ""), cop(x.m))).join("") || '<p class="mu">No hay cuotas pendientes identificadas para este mes.</p>');
  if (libre < oblig) return h + `<p class="bad">El margen estimado no alcanza para los compromisos pendientes: faltan ${cop(oblig - libre)}. No sugieras abonos extraordinarios hasta cubrir lo obligatorio.</p></section>`;
  const afterOblig = libre - oblig;
  const reserve = Math.round(afterOblig * 0.10);
  let rest = Math.max(0, afterOblig - reserve);
  const ab = [];
  ds.filter(d => d.act && d.interestStatus === "accruing" && d.interestEstimateKnown !== false && Number(d.estimatedMonthlyInterest || 0) > 0)
    .sort((a, b) => (b.estimatedMonthlyInterest || b.monthlyInterest) / Math.max(1, b.bal) -
      (a.estimatedMonthlyInterest || a.monthlyInterest) / Math.max(1, a.bal))
    .forEach(d => {
      const v = Math.min(rest, d.bal);
      if (v > 0) { ab.push({ n: d.name, v }); rest -= v; }
    });
  h += `<p class="b">2. Conserva una reserva de liquidez</p>` +
    fila("Reserva sugerida (10% del excedente)", cop(reserve)) +
    `<p class="b">3. Abona a capital solo el excedente disponible</p>` +
    (ab.map(x => fila(x.n, cop(x.v), "ok")).join("") || '<p class="mu">No hay excedente prudente para abonos extraordinarios.</p>');
  const extra = ab.reduce((s, x) => s + x.v, 0);
  return h + fila("Compromisos + abonos sugeridos", cop(oblig + extra)) +
    `<p class="field-help">La reserva no se destina a pagar deuda: permanece disponible para alimentación, transporte, salud e imprevistos. Las obligaciones de deudas tradicionales pueden ser estimaciones; confirma sus fechas y valores con el acreedor.</p></section>`;
}