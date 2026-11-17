A.reporte = () => {
  const key = S.viewM || mk(), month = Finance.month(S, key);
  const categories = month.expenses.reduce((map, e) => { map[e.cat] = (map[e.cat] || 0) + e.amount; return map; }, {});
  const payments = S.payments.filter(p => p.date.startsWith(key));
  const interest = payments.reduce((s, p) => s + Finance.parts(p).interest, 0);
  const capital = payments.reduce((s, p) => s + Finance.parts(p).capital, 0);
  const fees = payments.reduce((s, p) => s + Finance.parts(p).fees, 0);
  const row = (title, value) => `<div class="report-row"><span>${esc(title)}</span><strong>${cop(value)}</strong></div>`;
  const f = $('f');
  f.onclick = null; f.oninput = null; f.onsubmit = e => e.preventDefault();
  f.classList.remove("settings-panel", "help-panel", "category-panel");
  f.classList.add("report-panel");
  f.innerHTML = `<header class="report-head"><h2>Reporte de ${esc(mLabel(key))}</h2><button type="button" id="x" class="settings-close" aria-label="Cerrar reporte">×</button></header>${row('Ingresos de dinero', month.incoming)}${row('Gastos y pagos', month.outgoing)}${row('Resultado del mes', month.result)}<h3>Salidas por categoría</h3>${Object.entries(categories).sort((a, b) => b[1] - a[1]).map(([c, v]) => row(c, v)).join('') || '<p>Sin salidas registradas.</p>'}<h3>Detalle de pagos de deudas</h3>${row('Capital que redujo tus deudas', capital)}${row('Intereses pagados', interest)}${row('Otros cargos', fees)}<p class="field-help">Este desglose ya está incluido en Gastos y pagos. No se suma otra vez. Los pagos antiguos sin desglose conservan su clasificación original.</p>`;

  $('m').classList.add('o'); $('x').onclick = () => closeForm(true);
};
