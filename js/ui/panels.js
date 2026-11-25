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
  const sections = [
    ["Primeros pasos", "primera cuenta registro navegar resumen movimientos ingreso gasto"],
    ["Mi cuenta y perfil", "perfil nombre apellido correo teléfono contraseña cerrar sesión"],
    ["Ingresos y gastos", "ingreso gasto movimiento fecha categoría costo"],
    ["Deudas anteriores", "deuda antigua capital pendiente pago interés cuota"],
    ["Créditos nuevos", "crédito por pagar por cobrar desembolso cuota cronograma"],
    ["Intereses y pagos", "interés fijo saldo cuota pago parcial anticipado abono extraordinario mora"],
    ["Presupuestos", "presupuesto mensual límite categoría gasto excedido"],
    ["Reportes e indicadores", "resultado flujo caja ingreso propio salida extracto PDF"],
    ["Copias de seguridad", "backup respaldo JSON restaurar sincronización offline"],
    ["Privacidad y eliminación", "privacidad consentimiento eliminar cuenta datos perfil offline"],
    ["Marco normativo", "Ley 1581 Decreto 1074 SIC protección datos"],
    ["Preguntas frecuentes", "pregunta frecuencia préstamo ingreso capital interés reversión"],
  ];
  const content = {
    "Primeros pasos": "<p>Registra ingresos y gastos desde los botones principales. Usa Movimientos para revisarlos y el Mes para consultar periodos anteriores.</p>",
    "Mi cuenta y perfil": "<p>Ajustes permite actualizar nombre, apellidos, teléfono y correo. El cambio de contraseña exige la contraseña actual. El correo requiere confirmación de Supabase.</p>",
    "Ingresos y gastos": "<p>Un ingreso propio aumenta resultado y caja. Un préstamo recibido aumenta caja y deuda, pero no ingreso propio. Un gasto cotidiano reduce resultado y caja.</p>",
    "Deudas anteriores": "<p>La deuda inicial representa el capital pendiente al comenzar. Registrar pagos reduce el capital cuando el movimiento contiene capital aplicado.</p>",
    "Créditos nuevos": "<p>Crea créditos por pagar o por cobrar con nombre, capital, modalidad, fechas y periodicidad. Revisa la vista previa antes de guardar.</p>",
    "Intereses y pagos": "<p>Los pagos pueden ser parciales o anticipados. Los abonos extraordinarios reducen capital y recalculan las cuotas futuras. NÚCLEO no calcula mora automática.</p>",
    "Presupuestos": "<p>Define límites por categoría desde Ajustes. Los límites se comparan con los gastos y conceptos financieros clasificados del mes.</p>",
    "Reportes e indicadores": "<p>Resultado financiero y flujo de caja se muestran por separado. El capital recibido, entregado o recuperado no se considera ingreso o gasto propio.</p>",
    "Copias de seguridad": "<p>Las copias JSON incluyen datos autorizados disponibles. Restaurar reemplaza el respaldo actual y no puede usarse mientras existan movimientos offline pendientes.</p>",
    "Privacidad y eliminación": "<p>Consulta los documentos desde Ajustes y elimina la cuenta mediante el flujo con contraseña y frase de confirmación. Los respaldos ya descargados no se eliminan automáticamente.</p>",
    "Marco normativo": "<p>Esta sección reúne referencias oficiales y marcadores pendientes. No reemplaza asesoría jurídica ni confirma cumplimiento normativo.</p>",
    "Preguntas frecuentes": "<p><strong>¿Puedo borrar un pago de crédito?</strong> Esta fase no incorpora reversión. <strong>¿Un préstamo recibido es ingreso?</strong> No. <strong>¿El capital recuperado es ingreso?</strong> Tampoco.</p>",
  };
  f.innerHTML = `
    <header class="help-head"><div><span class="settings-kicker">NÚCLEO FINANZAS · ACTUALIZADO 25 NOV 2026</span><h2>Centro de ayuda</h2><p>Encuentra respuestas sobre tu cuenta y tus finanzas.</p></div><button type="button" id="help-close" class="settings-close" aria-label="Cerrar centro de ayuda">×</button></header>
    <div class="help-content">
      <label for="help-search">Buscar ayuda</label><input id="help-search" type="search" placeholder="Ej. cambiar contraseña">
      <nav id="help-index" class="help-index" aria-label="Categorías de ayuda">${sections.map(([title]) => `<button type="button" data-help-category="${esc(title)}">${esc(title)}</button>`).join("")}</nav>
      <div id="help-results"></div>
      <p class="field-help"><a href="./terms.html" target="_blank" rel="noopener">Términos</a> · <a href="./privacy.html" target="_blank" rel="noopener">Privacidad</a> · <a href="./regulatory.html" target="_blank" rel="noopener">Marco normativo</a></p>
    </div>`;
  openModal();
  $("help-close").onclick = closeForm;
  const renderHelp = query => {
    const needle = String(query || "").trim().toLowerCase();
    $("help-results").innerHTML = sections
      .filter(([title, keywords]) => !needle || (title + " " + keywords + " " + content[title]).toLowerCase().includes(needle))
      .map(([title]) => `<section class="help-result" data-help-section="${esc(title)}"><h3>${esc(title)}</h3>${content[title]}</section>`).join("") || "<p>No encontramos esa pregunta. Prueba con otra palabra.</p>";
  };
  $("help-search").oninput = event => renderHelp(event.target.value);
  f.querySelectorAll("[data-help-category]").forEach(button => {
    button.onclick = () => {
      const title = button.dataset.helpCategory;
      $("help-search").value = "";
      renderHelp("");
      f.querySelector(`[data-help-section="${CSS.escape(title)}"]`)?.scrollIntoView({ block: "start" });
    };
  });
  renderHelp("");
};
