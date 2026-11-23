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
    <header class="help-head"><div><span class="settings-kicker">NÚCLEO FINANZAS</span><h2>Centro de ayuda</h2><p>Guía rápida para empezar a usar NÚCLEO.</p></div><button type="button" id="x" class="settings-close" aria-label="Cerrar centro de ayuda">×</button></header>
    <div class="help-content">
    <h3>1. Registra tus ingresos</h3>
    <p>En <strong>+ Ingreso</strong>, indica la fecha, la fuente y el valor. Registra como ingreso propio el dinero que ganaste. Si recibes un préstamo, selecciónalo como <strong>Préstamo recibido</strong>: aumenta el dinero disponible, pero no es una ganancia.</p>
    <h3>2. Registra tus gastos</h3>
    <p>En <strong>+ Gasto</strong>, elige gasto cotidiano o pago de deuda. Los gastos cotidianos llevan categoría. Si pagas una deuda, selecciona esa opción para separar capital, intereses y otros cargos.</p>
    <h3>3. Organiza tus deudas</h3>
    <p>En <strong>Deudas</strong>, agrega el capital que todavía debes al comenzar. No registres de nuevo pagos anteriores a ese saldo. Después registra cada abono desde <strong>Pagar</strong>; solo la parte de capital reduce el saldo pendiente.</p>
    <h3>4. Consulta tus resultados</h3>
    <p><strong>Resumen</strong> diferencia el resultado económico del flujo de caja. El resultado económico resta los gastos, intereses y cargos, pero no resta el capital abonado a una deuda. El flujo de caja sí incluye el dinero recibido en préstamos y los pagos de capital.</p><p>Si registras una venta por su ganancia neta, no vuelvas a registrar el costo de la mercancía: evitarás descontarlo dos veces. <strong>Movimientos</strong> permite revisar y editar registros. <strong>Presupuesto</strong> permite definir límites por categoría.</p>
    <h3>5. Cambia el mes</h3>
    <p>Usa las flechas junto al mes para consultar periodos anteriores. Puedes cerrar un mes pasado para proteger sus movimientos y reabrirlo si necesitas corregir algo.</p>
    <h3>6. Protege tus datos</h3>
    <p>Tu cuenta es personal. La sesión puede permanecer abierta en este navegador. Si utilizas un dispositivo compartido, cierra sesión al terminar. En <strong>Ajustes</strong> puedes descargar una copia de seguridad; guárdala en un lugar seguro.</p>
    <h3>7. Ten presente</h3>
    <p>Los valores se expresan en pesos colombianos (COP). El resultado de NÚCLEO se calcula con los movimientos que registras: no es el saldo de tu cuenta bancaria ni sustituye tus extractos.</p>
    </div>`;
  openModal();
  $("x").onclick = closeForm;
};
