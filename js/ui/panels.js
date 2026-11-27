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
 <div class="panel-scroll category-scroll"><div class="category-items">${list.map((c, i) => `<div class="c row" style="margin-bottom:6px"><span class="b">${esc(c)}</span><button type="button" class="s" data-del="${i}" aria-label="Eliminar categoría ${esc(c)}">Eliminar</button></div>`).join("") || '<p class="mu">Aún no tienes categorías personalizadas.</p>'}</div>
 <label for="nc">Nueva categoría</label><input id="nc" type="text" placeholder="Ej: Mascotas">
 <div class="category-actions"><button type="button" class="p" id="addc">Agregar categoría</button><button type="button" id="save-cats">Guardar cambios</button></div></div>`;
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


// PERFIL PERSONAL: solo datos útiles para identificar y contactar al titular.
// Se guarda en user_metadata de la cuenta autenticada; nunca en app_data financiero.
A.profileEdit = async () => {
  const f = $("f");
  f.classList.remove("settings-panel", "help-panel", "category-panel", "report-panel");
  f.classList.add("profile-panel");
  f.dataset.dirty = "0";
  returnFocus = document.activeElement;
  f.onsubmit = e => e.preventDefault();
  f.onclick = null;
  f.oninput = null;

  const client = await supaClient();
  const { data, error } = await client.auth.getUser();
  if (error || !data?.user) throw Error("No pudimos verificar tu sesión. Vuelve a iniciar sesión.");
  const user = data.user;
  const meta = user.user_metadata || {};
  const fullName = String(meta.full_name || meta.name || "").trim();
  const firstName = String(meta.first_name || (fullName.split(/\s+/)[0] || ""));
  const lastName = String(meta.last_name || fullName.split(/\s+/).slice(1).join(" "));
  const phone = String(meta.phone || "");
  const birthDate = String(meta.birth_date || "");
  const gender = String(meta.gender || "");

  f.innerHTML = `
    <header class="profile-head">
      <div><span class="settings-kicker">TU CUENTA NÚCLEO</span><h2>Información personal</h2>
      <p>Administra los datos básicos de tu perfil. Tú decides qué información opcional compartir.</p></div>
      <button type="button" id="x" class="settings-close" aria-label="Cerrar información personal">×</button>
    </header>
    <div class="profile-intro"><span class="profile-avatar" aria-hidden="true">${esc((firstName[0] || "N").toUpperCase())}</span>
      <div><strong>Tu perfil personal</strong><small>La información se guarda en tu cuenta, separada de tus movimientos financieros.</small></div></div>
    <section class="profile-section"><div class="profile-section-title"><span>01</span><div><h3>Datos de identificación</h3><p>Cómo quieres que NÚCLEO se dirija a ti.</p></div></div>
      <div class="profile-grid">
        <label>Nombre(s)<input id="profile-first" type="text" maxlength="60" autocomplete="given-name" value="${esc(firstName)}" required placeholder="Tus nombres"></label>
        <label>Apellido(s)<input id="profile-last" type="text" maxlength="60" autocomplete="family-name" value="${esc(lastName)}" placeholder="Tus apellidos"></label>
      </div>
    </section>
    <section class="profile-section"><div class="profile-section-title"><span>02</span><div><h3>Datos de contacto</h3><p>Para identificar tu cuenta y facilitar comunicaciones relacionadas con el servicio.</p></div></div>
      <label>Correo electrónico de la cuenta<input type="email" value="${esc(user.email || "")}" readonly aria-describedby="profile-email-help"></label>
      <small id="profile-email-help" class="profile-help">El correo de acceso se administra desde la configuración de autenticación; aquí no se modifica.</small>
      <label>Número de celular <em>Opcional</em><input id="profile-phone" type="tel" inputmode="tel" autocomplete="tel" maxlength="24" value="${esc(phone)}" placeholder="+57 300 000 0000"></label>
    </section>
    <section class="profile-section"><div class="profile-section-title"><span>03</span><div><h3>Información adicional</h3><p>Estos datos son opcionales y puedes dejarlos en blanco.</p></div></div>
      <div class="profile-grid">
        <label>Fecha de nacimiento <em>Opcional</em><input id="profile-birth" type="date" autocomplete="bday" max="${new Date().toISOString().slice(0,10)}" value="${esc(birthDate)}"></label>
        <label>Género <em>Opcional</em><select id="profile-gender"><option value="">Prefiero no indicarlo</option><option value="female" ${gender==="female"?"selected":""}>Mujer</option><option value="male" ${gender==="male"?"selected":""}>Hombre</option><option value="non_binary" ${gender==="non_binary"?"selected":""}>No binario</option><option value="self_described" ${gender==="self_described"?"selected":""}>Otra identidad</option></select></label>
      </div>
    </section>
    <div class="profile-privacy"><strong>Privacidad y control</strong><p>No solicitamos número de identificación ni datos financieros en este formulario. Los campos opcionales no son necesarios para utilizar NÚCLEO. Puedes actualizar o dejar vacíos estos datos cuando quieras.</p></div>
    <p id="profile-feedback" class="profile-feedback" role="status" aria-live="polite"></p>
    <div class="profile-actions"><button type="button" id="profile-cancel">Cancelar</button><button type="button" class="p" id="profile-save">Guardar información</button></div>`;
  openModal();
  $("x").onclick = closeForm;
  $("profile-cancel").onclick = closeForm;
  $("profile-save").onclick = async () => {
    const button = $("profile-save"), feedback = $("profile-feedback");
    const first = $("profile-first").value.trim(), last = $("profile-last").value.trim();
    const phoneValue = $("profile-phone").value.trim();
    const birth = $("profile-birth").value;
    const genderValue = $("profile-gender").value;
    if (first.length < 2) { feedback.textContent = "Escribe al menos 2 caracteres en el nombre."; feedback.className = "profile-feedback is-error"; $("profile-first").focus(); return; }
    if (phoneValue && !/^\+?[0-9\s().-]{7,24}$/.test(phoneValue)) { feedback.textContent = "Revisa el número de celular. Usa solo números y símbolos telefónicos."; feedback.className = "profile-feedback is-error"; $("profile-phone").focus(); return; }
    if (birth && (Number.isNaN(Date.parse(birth)) || birth > new Date().toISOString().slice(0,10))) { feedback.textContent = "La fecha de nacimiento no puede ser futura."; feedback.className = "profile-feedback is-error"; $("profile-birth").focus(); return; }
    button.disabled = true; button.textContent = "Guardando…"; feedback.textContent = "";
    try {
      const { error: saveError } = await client.auth.updateUser({ data: {
        ...meta, first_name: first, last_name: last, full_name: [first,last].filter(Boolean).join(" "),
        phone: phoneValue, birth_date: birth, gender: genderValue
      }});
      if (saveError) throw saveError;
      S.profileName = [first,last].filter(Boolean).join(" ");
      feedback.textContent = "Tu información personal se guardó correctamente.";
      feedback.className = "profile-feedback is-success";
      button.textContent = "Guardado";
      setTimeout(() => { closeForm(true); render(); }, 850);
    } catch (saveError) {
      feedback.textContent = saveError.message || "No se pudo guardar la información. Inténtalo de nuevo.";
      feedback.className = "profile-feedback is-error";
      button.disabled = false; button.textContent = "Guardar información";
    }
  };
};
