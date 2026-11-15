// SIMULADOR: en qué fecha quedas libre según lo que pagues al mes
function simulate(ds, B) {
  let d = ds
    .filter((x) => x.act)
    .map((x) => ({
      n: x.name,
      b: x.bal,
      r: x.monthlyInterest ? x.monthlyInterest / x.initialAmount : 0,
      c: x.installmentAmount || 0,
      pr: x.priority,
    }));
  const need = d.reduce(
    (s, x) => s + x.b * x.r + (x.c ? Math.min(x.c, x.b) : 0),
    0,
  );
  if (B < need - 1) return { fail: need };
  let m = 0,
    ti = 0,
    order = [];
  while (d.length && m < 240) {
    m++;
    let rem = B;
    for (const x of d) {
      const i = x.b * x.r;
      ti += i;
      rem -= i;
      if (x.c) {
        const p = Math.min(x.c, x.b);
        x.b -= p;
        rem -= p;
      }
    }
    d.sort((a, b) => b.r - a.r || a.pr - b.pr);
    for (const x of d) {
      if (rem <= 0) break;
      const p = Math.min(rem, x.b);
      x.b -= p;
      rem -= p;
    }
    d = d.filter((x) => {
      if (x.b < 1) {
        order.push(x.n + " (mes " + m + ")");
        return false;
      }
      return true;
    });
  }
  return { m, ti, order, left: d.length };
}
function simHTML(ds) {
  const B = S.simB || 0;
  let h =
    '<div class="row"><h2>¿Cuándo terminaría de pagar?</h2><button class="s" data-a="sim">Simular</button></div>';
  if (!B)
    return (
      h +
      '<p class="mu">Toca Simular e ingresa cuánto puedes pagar al mes en total a tus deudas.</p>'
    );
  h += '<div class="c">';
  [B, B + 200000, B + 500000].forEach((b) => {
    const r = simulate(ds, b),
      f = new Date();
    if (r.fail)
      h += `<p><b>${cop(b)}/mes:</b> <span class="bad">no alcanza; necesitas al menos ${cop(r.fail)}</span></p>`;
    else if (r.left) h += `<p><b>${cop(b)}/mes:</b> más de 20 años</p>`;
    else {
      f.setMonth(f.getMonth() + r.m);
      h += `<p><b>${cop(b)}/mes:</b> libre en ${r.m} meses (${f.toLocaleDateString("es-CO", { month: "long", year: "numeric" })}) · intereses ${cop(r.ti)}</p>`;
    }
  });
  const r0 = simulate(ds, B);
  if (r0.order)
    h += `<p class="mu">Orden en que se terminan: ${esc(r0.order.join(", "))}</p>`;
  return (
    h +
    '<p class="mu">Estimación: supone que pagas primero la deuda de mayor interés y que el interés baja con el saldo. Tus deudas registradas usan un interés mensual fijo; el resultado puede diferir del acuerdo real.</p></div>'
  );
}
