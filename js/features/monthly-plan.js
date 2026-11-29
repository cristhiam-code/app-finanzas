// PLAN DEL MES: compromisos históricos y cuotas vigentes de créditos nuevos.
function planHTML(ds, prof, gastos, creditData = {}) {
  const monthKey = creditData.month || (typeof mk === "function" ? mk() : ""),
    asOfDate = creditData.asOfDate || (typeof today === "function" ? today() : ""),
    creditContracts = creditData.contracts || [],
    creditInstallments = creditData.installments || [],
    creditAllocations = creditData.allocations || [],
    activeTransactionIds = new Set((creditData.transactions || []).filter(transaction => transaction.isVoided !== true).map(transaction => transaction.id)),
    creditById = new Map(creditContracts.map(credit => [credit.id, credit])),
    creditDues = creditInstallments
      .filter(installment => installment.isCurrent && installment.dueDate?.startsWith(monthKey))
      .map(installment => {
        const contract = creditById.get(installment.creditId);
        if (!contract || contract.direction !== "payable" || contract.status !== "active") return null;
        const paid = creditAllocations.filter(allocation => allocation.installmentId === installment.id && activeTransactionIds.has(allocation.transactionId))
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
    libre = prof - gastos,
    deben = [
      ...ds.filter(d => d.act && d.intDue + d.cuDue > 0)
        .map(d => ({ n: d.name, m: d.intDue + d.cuDue, dia: d.dueDay || 99 })),
      ...creditDues,
    ].sort((a, b) => a.dia - b.dia),
    oblig = deben.reduce((s, x) => s + x.m, 0),
    fila = (t, v, c = "") => `<div class="transaction-row"><div class="transaction-info"><strong>${esc(t)}</strong></div><strong class="${c}">${v}</strong></div>`;
  let h = `<section class="panel-card"><div class="panel-heading"><div><h2>Plan del mes</h2><p>Dinero disponible después de movimientos registrados: ${cop(libre)}</p></div></div>`;
  if (creditData.ready === false) {
    h += `<p class="notice">No pudimos verificar las cuotas de créditos nuevos. Actualiza los datos antes de confiar en este plan.</p>`;
  }
  if (libre <= 0) return h + `<p class="mu">Este mes todavía no queda dinero libre. No pasa nada: registra tus ingresos y vuelve a mirar. Lo importante es no dejar vencer lo obligatorio.</p>${deben.length ? fila("Obligatorio pendiente", cop(oblig)) : ""}</section>`;
  h += `<p class="b">1. Paga esto primero</p>` + (deben.map(x => fila(x.n, cop(x.m))).join("") || '<p class="mu">Nada obligatorio pendiente.</p>');
  if (libre < oblig) return h + `<p class="bad">No alcanza para lo obligatorio: faltan ${cop(oblig - libre)}.</p></section>`;
  let rest = libre - oblig;
  const ab = [];
  ds.filter(d => d.act && d.monthlyInterest > 0).sort((a, b) => b.monthlyInterest / Math.max(1, b.bal) - a.monthlyInterest / Math.max(1, a.bal)).forEach(d => {
    const v = Math.min(rest, d.bal);
    if (v > 0) { ab.push({ n: d.name, v }); rest -= v; }
  });
  h += `<p class="b">2. Abona esto a capital</p>` + (ab.map(x => fila(x.n, cop(x.v), "ok")).join("") || '<p class="mu">No hay sobrante para abonar.</p>');
  return h + fila("Total sugerido", cop(oblig + ab.reduce((s, x) => s + x.v, 0))) + "</section>";
}
