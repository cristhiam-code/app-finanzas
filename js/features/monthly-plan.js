// PLAN DEL MES: qué pagar primero y dónde abonar con el dinero libre (solo lee los datos)
function planHTML(ds, prof, gastos) {
  const libre = prof - gastos, // todos los pagos ya forman parte de las salidas
    deben = ds
      .filter((d) => d.act && d.intDue + d.cuDue > 0)
      .map((d) => ({ n: d.name, m: d.intDue + d.cuDue, dia: d.dueDay || 99 }))
      .sort((a, b) => a.dia - b.dia),
    oblig = deben.reduce((s, x) => s + x.m, 0),
    fila = (t, v, c = "") => `<div class="transaction-row"><div class="transaction-info"><strong>${t}</strong></div><strong class="${c}">${v}</strong></div>`;
  let h = `<section class="panel-card"><div class="panel-heading"><div><h2>Plan del mes</h2><p>Margen estimado de ingresos propios: ${cop(libre)}</p><small class="mu">No incluye préstamos recibidos ni saldo inicial. Confirma tu efectivo disponible antes de comprometer pagos.</small></div></div>`;
  if (libre <= 0) return h + `<p class="mu">Con los movimientos registrados, no queda margen estimado de ingresos propios para nuevas obligaciones. El cálculo no incluye préstamos recibidos ni saldo inicial de efectivo; verifica tu dinero disponible real antes de comprometer pagos.</p>${deben.length ? fila("Obligatorio pendiente", cop(oblig)) : ""}</section>`;
  h += `<p class="b">1. Paga esto primero</p>` + (deben.map((x) => fila(esc(x.n), cop(x.m))).join("") || '<p class="mu">Nada obligatorio pendiente.</p>');
  if (libre < oblig) return h + `<p class="bad">No alcanza para lo obligatorio: faltan ${cop(oblig - libre)}.</p></section>`;
  let rest = libre - oblig;
  const ab = [];
  ds.filter((d) => d.act && (d.estimatedMonthlyInterest || d.monthlyInterest) > 0).sort((a, b) => (b.estimatedMonthlyInterest || b.monthlyInterest) / Math.max(1, b.bal) - (a.estimatedMonthlyInterest || a.monthlyInterest) / Math.max(1, a.bal)).forEach((d) => {
    const v = Math.min(rest, d.bal);
    if (v > 0) { ab.push({ n: d.name, v }); rest -= v; }
  });
  h += `<p class="b">2. Abona esto a capital</p>` + (ab.map((x) => fila(esc(x.n), cop(x.v), "ok")).join("") || '<p class="mu">No hay sobrante para abonar.</p>');
  return h + fila("Total sugerido", cop(oblig + ab.reduce((s, x) => s + x.v, 0))) + "</section>";
}
