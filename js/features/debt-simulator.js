// SIMULADOR: estima el tiempo de pago con el interés mensual calculado sobre el saldo pendiente.
function simulate(ds, B) {
  if (!Number.isSafeInteger(B) || B <= 0) return { fail: 0 };
  if (ds.some(debt => debt.act && debt.interestEstimateKnown === false)) return { uncertain: true };
  let debts = ds.filter(x => x.act && x.bal > 0).map(x => ({
    n: x.name, b: x.bal,
    interestMode: x.interestMode === "percentage" ? "percentage" : "fixed",
    interestRate: Math.max(0, Number(x.interestRate) || 0),
    interestPeriod: x.interestPeriod === "annual" ? "annual" : "monthly",
    fixedInterest: Math.max(0, Number(x.monthlyInterest) || 0),
    installment: Math.max(0, Number(x.installmentAmount) || 0),
    priority: Number(x.priority) || 0
  }));
  if (!debts.length) return { m: 0, ti: 0, order: [], left: 0 };
  const monthlyInterest = debt => debt.interestMode === "percentage"
    ? debt.b * debt.interestRate / 100 / (debt.interestPeriod === "annual" ? 12 : 1)
    : debt.fixedInterest;
  const minimum = debts.reduce((total, debt) => total + monthlyInterest(debt) + Math.min(debt.installment, debt.b), 0);
  if (B < minimum) return { fail: minimum };
  let months = 0, totalInterest = 0;
  const order = [];
  while (debts.length && months < 240) {
    months++;
    let remaining = B;
    for (const debt of debts) {
      const interest = monthlyInterest(debt);
      const principal = Math.min(debt.installment, debt.b);
      totalInterest += interest;
      remaining -= interest + principal;
      debt.b -= principal;
    }
    debts.sort((a, b) =>
      monthlyInterest(b) / Math.max(1, b.b) -
      monthlyInterest(a) / Math.max(1, a.b) ||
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
  const B = S.simB || 0;
  let h = '<div class="row"><h2>¿Cuándo terminarías de pagar?</h2><button class="s" data-a="sim">Simular</button></div>';
  if (!B) return h + '<p class="mu">Ingresa cuánto puedes destinar cada mes al pago de todas tus deudas.</p>';
  const creditModuleExpected = !!S.db || S.creditReady !== undefined || S.creditContracts !== undefined;
  if (creditModuleExpected && (S.creditReady !== true || S.creditError || S.creditIntegrityError))
    return h + '<p class="notice">No podemos simular una fecha fiable: el módulo de créditos todavía no está cargado o tiene datos por conciliar.</p>';
  if ((S.creditContracts || []).some(credit => credit.direction === "payable" && credit.status === "active"))
    return h + '<p class="notice">Este simulador todavía no incorpora los créditos relacionales. Para evitar una fecha engañosa, no calcula la salida total mientras tengas créditos por pagar en ese módulo.</p>';
  if (ds.some(debt => debt.act && debt.interestEstimateKnown === false))
    return h + '<p class="notice">No podemos estimar una fecha de salida fiable: hay pagos antiguos sin desglose confirmado. Primero concilia esos pagos para no inventar capital ni intereses.</p>';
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
  return h + '<p class="mu">Estimación orientativa: usa el interés mensual estimado sobre el capital pendiente (o el valor fijo de las deudas antiguas) y supone que pagas primero los intereses y el capital pactado; el excedente se abona a la deuda con mayor interés relativo al saldo. No reemplaza las condiciones de tu acreedor.</p></div>';
}
