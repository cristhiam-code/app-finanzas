// PANELERÍA INFORMÁTIVA: categorías y centro de ayuda.
A.cats = () => {
  const list = [...(S.cats || CATS)];
  const f = $("f");
  f.classList.remove("settings-panel", "help-panel", "report-panel");
  f.classList.add("category-panel");
  f.onclick = null;
  f.oninput = null;
  f.onsubmit = e => e.preventDefault();
  const draw = () => {
    f.innerHTML =
      `<header class="category-head"><div><span class="settings-kicker">ORGANIZACIÓN FINANCIERA</span><h2>Mis categorías</h2><p class="mu">Borrar una categoría no elimina los gastos ya registrados.</p></div><button type="button" id="x" class="settings-close" aria-label="Cerrar categorías">×</button></header>
 <div class="category-items">${list.map((c, i) => `<div class="c row" style="margin-bottom:6px"><span class="b">${esc(c)}</span><button type="button" class="s" data-del="${i}" aria-label="Eliminar categoría ${esc(c)}">Eliminar</button></div>`).join("") || '<p class="mu">Aún no tienes categorías personalizadas.</p>'}</div>
 <label for="nc">Nueva categoría</label><input id="nc" type="text" placeholder="Ej: Mascotas">
 <div class="category-actions"><button type="button" class="p" id="addc">Agregar categoría</button><button type="button" id="save-cats">Guardar cambios</button></div>`;
    openModal();
    $("x").onclick = closeForm;
    f.querySelectorAll("[data-del]").forEach(
      (b) => (b.onclick = () => { list.splice(+b.dataset.del, 1); draw(); }),
    );
    $("addc").onclick = () => {
      const t = $("nc").value.trim();
      if (!t) return;
      if (list.includes(t)) return alert("Esa categoría ya existe");
      list.push(t);
      draw();
    };
    $("save-cats").onclick = async () => {
      const sv = $("save-cats");
      sv.disabled = true;
      try { await S.db.doc("settings/cats").set({ list }); closeForm(true); }
      catch (error) { toast(error.message, "err"); }
      finally { sv.disabled = false; }
    };
  };
  draw();
};

A.help = () => {
  const f = $("f");
  f.classList.remove("settings-panel", "category-panel", "report-panel");
  f.classList.add("help-panel");
  f.onsubmit = e => e.preventDefault();
  f.onclick = null;
  f.oninput = null;
  f.innerHTML = `
    <header class="help-head"><div><span class="settings-kicker">NÚCLEO FINANZAS</span><h2>Centro de ayuda</h2><p>Guías de movimientos, deudas y créditos.</p></div><button type="button" id="x" class="settings-close" aria-label="Cerrar centro de ayuda">×</button></header>
    <div class="help-content">
    <h3>1. Deudas anteriores y créditos nuevos</h3>
    <p><strong>Deudas</strong> conserva el registro histórico existente. No vuelvas a sumar pagos anteriores al capital pendiente inicial. <strong>Créditos</strong> es el módulo nuevo para crear obligaciones por pagar o préstamos por cobrar con cronograma, cuotas y movimientos protegidos. No migra ni cambia los registros históricos.</p>
    <h3>2. Crear un crédito</h3>
    <p>Indica si recibes dinero y lo pagarás (<strong>por pagar</strong>) o si entregas dinero y esperas recuperarlo (<strong>por cobrar</strong>). Registra contraparte, capital, fechas y plazo conocidos. El desembolso se registra una sola vez: como entrada si recibes el crédito y salida si prestas el dinero. Revisa la simulación antes de guardar.</p>
    <h3>3. Modalidades de interés</h3>
    <p><strong>Interés sobre saldo:</strong> cada período aplica la tasa efectiva al capital pendiente; al bajar el capital, normalmente baja el interés. Ejemplo: con $1.200.000 y tasa efectiva mensual del 1%, el primer interés es $12.000. Si se amortizan $200.000, el siguiente saldo es $1.000.000 y su interés es $10.000.</p>
    <p><strong>Interés fijo por período:</strong> se cobra el mismo monto de interés en cada cuota y el capital se reparte en partes iguales, con ajuste de pesos en la última. Ejemplo: $1.200.000 en 6 cuotas y $12.000 de interés fijo por período generan $200.000 de capital más $12.000 de interés por cuota, antes de cargos.</p>
    <p><strong>Cuota fija:</strong> cada cuota mantiene un total similar de capital más intereses; al comienzo predomina el interés y después el capital. El motor calcula la cuota con las fechas y tasas efectivas y ajusta la última por redondeo.</p>
    <p><strong>Pago único al vencimiento:</strong> capital e interés se pagan en una fecha. Interés simple: capital × tasa efectiva anual × días / 365. Compuesto: capital × ((1 + tasa efectiva anual)^(días / 365) − 1). Ejemplo: $1.200.000 al 12% efectivo anual durante 365 días genera $144.000 de interés; total $1.344.000, sin cargos.</p>
    <h3>4. Tasas, fechas y periodicidad</h3>
    <p>La tasa se ingresa como porcentaje y se puede expresar efectiva anual, mensual o por período. Para una tasa efectiva anual, el motor deriva la tasa del intervalo real entre fechas: (1 + tasa anual)^(días / 365) − 1. Las cuotas pueden ser mensuales, cada 15 días, semanales o de pago único. La cuota mensual conserva el día de anclaje y usa el último día del mes cuando ese día no existe. Valores y redondeos se expresan en pesos enteros COP.</p>
    <h3>5. Pagos completos, parciales y anticipados</h3>
    <p>Al registrar un movimiento, indica el total realmente pagado o recibido. La asignación automática prioriza la cuota vencida más antigua y aplica cargos, intereses y capital pendientes en ese orden. En asignación manual puedes escoger los componentes y cuotas. Un pago parcial deja la cuota en estado parcial; el resto permanece pendiente o vencido. Para aplicar dinero a una cuota futura, activa <strong>Pago anticipado</strong>.</p>
    <h3>6. Abonos extraordinarios a capital</h3>
    <p>El abono extra reduce capital y no se trata como gasto o ingreso. Puedes mantener el plazo y recalcular cuotas menores, o conservar aproximadamente la cuota y reducir el plazo. Las cuotas con asignaciones previas quedan conservadas para mantener trazabilidad; el nuevo cronograma sustituye solo cuotas futuras sin pagos asignados. En un pago único se mantiene el vencimiento y se recalcula el interés futuro.</p>
    <h3>7. Vencimientos, mora y saldo</h3>
    <p>Una cuota sin pagar queda pendiente hasta su fecha y se marca vencida al día siguiente. Un abono parcial cambia su estado a parcial; cuando todos sus componentes se cubren, aparece pagada. NÚCLEO muestra días de atraso, pero <strong>no inventa ni cobra intereses de mora</strong>: registra únicamente los cargos que indiquen las condiciones del crédito.</p>
    <h3>8. Indicadores financieros</h3>
    <p><strong>Resultado del mes</strong> incluye ingresos propios y gastos reconocidos; excluye el capital recibido o abonado en cualquier crédito o deuda. <strong>Ingresos propios</strong> incluye intereses recibidos, no capital prestado ni capital recuperado. <strong>Salidas de dinero</strong> muestra todos los pagos reales, incluidos abonos de capital. <strong>Flujo de caja</strong> resta salidas reales a entradas reales. En pagos históricos de deudas, el desglose guardado determina cuánto fue capital, interés y cargos; solo intereses y cargos afectan el resultado.</p>
    <h3>9. Ingresos, gastos, presupuestos y respaldo</h3>
    <p>En <strong>+ Ingreso</strong> indica fuente, fecha y valor. En <strong>+ Gasto</strong> registra salidas cotidianas. El presupuesto clasifica gastos cotidianos, costos asociados e intereses/cargos financieros; los abonos a capital no consumen presupuesto de gastos. En Ajustes puedes descargar un respaldo JSON que incluye créditos cuando la base de datos tenga habilitado el nuevo esquema; restaura solo un archivo confiable y conserva una copia antes de hacerlo.</p>
    <h3>10. Preguntas frecuentes</h3>
    <p><strong>¿Un préstamo recibido es ingreso propio?</strong> No. Su desembolso aumenta el flujo de caja, pero no el resultado del crédito; devolver capital tampoco es gasto. <strong>¿El interés sí cuenta?</strong> Sí: interés recibido es ingreso financiero e interés pagado es gasto financiero. <strong>¿Puedo borrar pagos del crédito?</strong> No; se mantienen en el historial y no se editan desde Movimientos. <strong>¿Se calcula mora automáticamente?</strong> No, solo se indica el atraso. <strong>¿Se necesitan migraciones?</strong> Sí, el esquema aditivo debe estar aplicado en el entorno autorizado; sin él, Créditos avisa que no está disponible.</p>
    <h3>11. Otros módulos</h3>
    <p>En <strong>Movimientos</strong> revisa entradas y salidas reales; <strong>Presupuesto</strong> establece límites por categoría. Puedes consultar meses anteriores y cerrar un mes para proteger movimientos tradicionales. Los valores se muestran en COP. El resultado y el flujo de caja no son el saldo de una cuenta bancaria ni sustituyen extractos.</p>
    </div>`;
  openModal();
  $("x").onclick = closeForm;
};
