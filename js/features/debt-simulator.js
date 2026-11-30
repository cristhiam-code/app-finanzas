// SIMULADOR: estima el tiempo de pago usando el interés mensual fijo registrado.
function simulate(ds, B) {
  if (!Number.isSafeInteger(B) || B <= 0) return { fail: 0 };
  let debts = ds.filter(x => x.act && x.bal > 0).map(x => ({
    n: x.name, b: x.bal,
    interest: Math.max(0, Number(x.monthlyInterest) || 0),
    installment: Math.max(0, Number(x.installmentAmount) || 0),
    priority: Number(x.priority) || 0
  }));
  if (!debts.length) return { m: 0, ti: 0, order: [], left: 0 };
  const minimum = debts.reduce((total, debt) => total + debt.interest + Math.min(debt.installment, debt.b), 0);
  if (B < minimum) return { fail: minimum };
  let months = 0, totalInterest = 0;
  const order = [];
  while (debts.length && months < 240) {
    months++;
    let remaining = B;
    for (const debt of debts) {
      const interest = debt.interest;
      const principal = Math.min(debt.installment, debt.b);
      totalInterest += interest;
      remaining -= interest + principal;
      debt.b -= principal;
    }
    debts.sort((a, b) =>
      b.interest / Math.max(1, b.b + Math.min(b.installment, b.b)) -
      a.interest / Math.max(1, a.b + Math.min(a.installment, a.b)) ||
      a.priority - b.priority
    );
    for (const debt of debts) {
      if (remaining <= 0) break;
      const principal = Math.min(remaining, debt.b);
      debt.b -= principal;
      remaining -= principal;
    }
    debts = debts.filter(debt => {
      if (debt.b <= 0) { order.push(`${debt.n} (mes ${months})`); return false; }
      return true;
    });
  }
  return { m: months, ti: totalInterest, order, left: debts.length };
}
function simHTML(ds) {
  const hasDebtBudget = Object.prototype.hasOwnProperty.call(S.budget || {}, "Pagos de deudas");
  const B = hasDebtBudget ? Number(S.budget["Pagos de deudas"]) || 0 : Number(S.simB) || 0;
  const month = Finance.month(S, mk());
  const availableBeforeDebt = Math.max(0, month.ownIncome - (month.outgoing - month.debtPaid));
  let h = '<div class="row"><h2>¿Cuándo terminarías de pagar?</h2><button class="s" data-a="sim">Definir presupuesto</button></div>';
  h += `<p class="mu">Presupuesto mensual asignado a pagos de deudas: <strong>${cop(B)}</strong>.</p>`;
  h += `<p class="mu">Dinero propio disponible este mes antes de pagar deudas: <strong>${cop(availableBeforeDebt)}</strong>.</p>`;
  if (B > availableBeforeDebt) h += `<p class="bad">El presupuesto de deudas supera en ${cop(B - availableBeforeDebt)} el dinero propio disponible este mes. Revisa tus límites y gastos antes de asumir ese compromiso.</p>`;
  if (!B) return h + '<p class="mu">Define el límite mensual de “Pagos de deudas” en tu presupuesto para ejecutar la simulación.</p>';
  h += '<div class="c">';
  [B, B + 200000, B + 500000].forEach(budget => {
    const result = simulate(ds, budget);
    if (result.fail) h += `<p><b>${cop(budget)}/mes:</b> <span class="bad">no alcanza; necesitas al menos ${cop(result.fail)} para cubrir intereses y capital pactado.</span></p>`;
    else if (result.left) h += `<p><b>${cop(budget)}/mes:</b> más de 20 años.</p>`;
    else {
      const finish = new Date(); finish.setDate(1); finish.setMonth(finish.getMonth() + result.m);
      h += `<p><b>${cop(budget)}/mes:</b> terminarías en ${result.m} meses (aprox. ${finish.toLocaleDateString("es-CO", { month: "long", year: "numeric" })}) · intereses estimados ${cop(result.ti)}.</p>`;
    }
  });
  const base = simulate(ds, B);
  if (base.order?.length) h += `<p class="mu">Orden estimado de pago: ${esc(base.order.join(", "))}</p>`;
  return h + '<p class="mu">Estimación orientativa: usa el interés mensual fijo registrado para cada deuda y supone que pagas primero los intereses y el capital pactado; el excedente se abona a la deuda con mayor interés relativo al saldo. No calcula intereses de mora por atraso ni cambios de tasa. No reemplaza las condiciones de tu acreedor.</p></div>';
}
