// ACCIONES: formularios y botones (agregar, editar, borrar, copia de seguridad)
function checkOpen(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || "")) throw Error("Selecciona una fecha válida.");
  if ((S.closed || {})[date.slice(0, 7)]) throw Error("Ese mes está cerrado. Reábrelo antes de hacer cambios.");
}
const A = {
  addDebt: () => {
    const recordId = crypto.randomUUID();
    return form(
      "Agregar deuda",
      [
        { k: "name", l: "¿A quién le debes?", t: "text" },
        { k: "ia", l: "Capital pendiente al comenzar (COP)", help: "No genera un gasto. Las salidas se registran cuando pagas." },
        { k: "mi", l: "Interés mensual (COP)" },
        { k: "ca", l: "Capital a pagar cada mes (COP, opcional)", help: "Sin intereses. Los intereses mensuales se indican por separado." },
        { k: "tc", l: "N.º de cuotas (opcional)" },
        { k: "dd", l: "Día del mes en que se paga, 1 a 31 (opcional)" },
      ],
      async (v) => {
        if (!v.name.trim() || !num(v.ia))
          throw Error("Nombre y deuda inicial son obligatorios");
        const installmentAmount = num(v.ca);
        const totalInstallments = num(v.tc);
        const dueDay = num(v.dd);
        if (totalInstallments && !installmentAmount)
          throw Error("Indica el capital mensual si vas a registrar el número de cuotas.");
        if (v.dd !== "" && (dueDay < 1 || dueDay > 31))
          throw Error("El día de pago debe estar entre 1 y 31.");
        const mx = S.debts.reduce((m, d) => Math.max(m, d.priority || 0), 0);
        await S.db
          .doc("debts/" + recordId)
          .set({
            name: v.name.trim(),
            initialAmount: num(v.ia),
            monthlyInterest: num(v.mi),
            installmentAmount: installmentAmount || null,
            totalInstallments: totalInstallments || null,
            dueDay: dueDay || null,
            priority: mx + 1,
          });
      },
    );
  },
  editDebt: (i) => {
    const d = S.debts.find((x) => x.id === i);
    if (!d) throw Error("No encontramos esa deuda.");
    const hasPayments = S.payments.some(payment => payment.debtId === i);
    const fields = [
      { k: "name", l: "¿A quién le debes?", t: "text", v: d.name,
        help: hasPayments ? "El capital inicial está protegido porque esta deuda ya tiene pagos registrados." : "" },
      ...(!hasPayments ? [{ k: "ia", l: "Capital inicial registrado (COP)", v: d.initialAmount }] : []),
      { k: "mi", l: "Interés mensual (COP)", v: d.monthlyInterest || "" },
      { k: "ca", l: "Capital a pagar cada mes (sin intereses)", v: d.installmentAmount || "" },
      { k: "tc", l: "N.º de cuotas (opcional)", v: d.totalInstallments || "" },
      { k: "dd", l: "Día del mes en que se paga (1 a 31)", v: d.dueDay || "" },
    ];
    form("Editar deuda", fields, async (v) => {
      const name = v.name.trim();
      const initialAmount = hasPayments ? d.initialAmount : num(v.ia);
      const monthlyInterest = num(v.mi);
      const installmentAmount = num(v.ca);
      const totalInstallments = num(v.tc);
      const dueDay = num(v.dd);
      if (!name || !initialAmount) throw Error("El nombre y el capital inicial deben ser válidos.");
      if (totalInstallments && !installmentAmount)
        throw Error("Indica el capital mensual si vas a registrar el número de cuotas.");
      if (v.dd !== "" && (dueDay < 1 || dueDay > 31))
        throw Error("El día de pago debe estar entre 1 y 31.");
      const update = {
        name, monthlyInterest,
        installmentAmount: installmentAmount || null,
        totalInstallments: totalInstallments || null,
        dueDay: dueDay || null,
      };
      if (!hasPayments) update.initialAmount = initialAmount;
      try {
        await S.db.doc("debts/" + i).update(update);
      } catch (error) {
        // Una respuesta de red fallida no confirma que Supabase haya rechazado la escritura.
        // Actualiza el snapshot y verifica el registro antes de informar un fallo.
        const networkFailure = error instanceof TypeError ||
          /failed to fetch|fetch failed|network request|networkerror|load failed|offline/i.test(error?.message || "");
        if (networkFailure) {
          try {
            await S.db.refresh();
            const saved = S.debts.find(debt => debt.id === i);
            const confirmed = saved &&
              saved.name === update.name &&
              saved.monthlyInterest === update.monthlyInterest &&
              (saved.installmentAmount ?? null) === update.installmentAmount &&
              (saved.totalInstallments ?? null) === update.totalInstallments &&
              (saved.dueDay ?? null) === update.dueDay &&
              (hasPayments || saved.initialAmount === update.initialAmount);
            if (confirmed) return;
          } catch (verificationError) {
            console.warn("No se pudo verificar la edición de la deuda:", verificationError);
          }
          throw Error("Se interrumpió la conexión y no pudimos confirmar el guardado. Revisa la deuda antes de volver a intentarlo.");
        }
        throw error;
      }
    });
  },
  delDebt: async id => {
    if (S.payments.some(p => p.debtId === id)) throw Error("Esta deuda tiene pagos. Consérvala para mantener tu historial.");
    if (confirm("¿Eliminar esta deuda sin pagos?")) await S.db.doc("debts/" + id).delete();
  },
  up: (i) => mv(i, -1),
  dn: (i) => mv(i, 1),
  addPay: id => expenseForm(null, id || true),
  editPay: id => expenseForm(S.payments.find(p => p.id === id), true),
  delPay: async id => {
    const payment = S.payments.find(p => p.id === id);
    checkOpen(payment.date);
    if (confirm("¿Eliminar este gasto y devolver su capital al saldo de la deuda?")) await S.db.doc("payments/" + id).delete();
  },
  addInc: () => incomeForm(),
  editInc: id => incomeForm(S.incomes.find(i => i.id === id)),
  delInc: async id => {
    const income = S.incomes.find(i => i.id === id);
    checkOpen(income.date);
    if (confirm("¿Eliminar este ingreso y su costo asociado, si lo tiene?")) await S.db.doc("incomes/" + id).delete();
  },
  goal: () =>
    form(
      "Meta mensual",
      [{ k: "g", l: "Meta (COP)", v: S.goal }],
      async (v) => {
        if (!num(v.g)) throw Error("Meta inválida");
        await S.db.doc("settings/goal").set({ value: num(v.g) });
      },
    ),
  out: async () => {
    const client = await supaClient();
    const { error } = await client.auth.signOut();
    if (error) throw error;
    location.reload();
  },
};
async function mv(i, dir) {
  const o = [...S.debts].sort((a, b) => a.priority - b.priority),
    x = o.findIndex((d) => d.id === i),
    y = x + dir;
  if (y < 0 || y >= o.length) return;
  const a = o[x],
    b = o[y],
    pa = a.priority,
    pb = b.priority === a.priority ? a.priority + dir : b.priority;
  await S.db.doc("debts/" + a.id).update({ priority: pb });
  await S.db.doc("debts/" + b.id).update({ priority: pa });
}
A.addExp = () => expenseForm();
A.editExp = id => expenseForm(S.expenses.find(e => e.id === id));
A.delExp = async id => {
  const expense = S.expenses.find(e => e.id === id);
  checkOpen(expense.date);
  if (confirm("¿Eliminar este gasto?")) await S.db.doc("expenses/" + id).delete();
};
A.tab = async tab => {
  S.tab = tab;
  render();
  if (tab === "credits" && globalThis.CreditModule) {
    await CreditModule.load({ quiet: true });
    render();
  }
  if (tab === "admin" && S.isAdmin) {
    // Primero muestra los datos en memoria y después actualiza el directorio.
    renderAdminUsers();
    loadAdminUsers().catch(error => {
      const node = $("admin-feedback");
      if (node) node.textContent = error.message || "No se pudo cargar el panel.";
    });
  }
};
A.mprev = () => {
  const [y, m] = (S.viewM || mk()).split("-").map(Number);
  S.viewM = m === 1 ? y - 1 + "-12" : y + "-" + String(m - 1).padStart(2, "0");
  render();
};
A.mnext = () => {
  const [y, m] = (S.viewM || mk()).split("-").map(Number);
  const n = m === 12 ? y + 1 + "-01" : y + "-" + String(m + 1).padStart(2, "0");
  if (n > mk()) return;
  S.viewM = n;
  render();
};
A.close = async () => {
  const k = S.viewM || mk();
  if (k >= mk())
    return alert("Solo se cierran meses pasados. Cuando termine el mes actual, podrás cerrarlo.");
  if ((S.closed || {})[k]) return;
  if (
    !confirm(
      `¿Cerrar ${mLabel(k)}?\n\nQuedará bloqueado: no podrás agregar, editar ni borrar ingresos, gastos o pagos de ese mes. Los movimientos se conservan.`,
    )
  )
    return;
  const ex = Finance.month(S, k).rows;
  await S.db.doc("settings/closed").update({
    [k]: { at: today(), gastos: Finance.month(S, k).outgoing, n: ex.length },
  });
  alert("Mes cerrado ✅");
};
A.open = async () => {
  const k = S.viewM || mk();
  if (!confirm(`¿Reabrir ${mLabel(k)}? Podrás modificar los movimientos de ese mes otra vez.`))
    return;
  const c = { ...(S.closed || {}) };
  delete c[k];
  await S.db.doc("settings/closed").set(c);
};
A.budget = () =>
  form(
    "Presupuesto mensual",
    [...new Set([...(S.cats || CATS), "Pagos de deudas", "Costos de ingresos"])].map((c, index) => ({ k: "cat" + index, l: c, v: (S.budget || {})[c] || "" })),
    async (v) => {
      const o = {};
      [...new Set([...(S.cats || CATS), "Pagos de deudas", "Costos de ingresos"])].forEach((c, index) => (o[c] = num(v["cat" + index])));
      await S.db.doc("settings/budget").set(o);
    },
  );
A.sim = () =>
  form(
    "Simulador",
    [
      {
        k: "b",
        l: "¿Cuánto puedes pagar al mes en total a tus deudas?",
        v: S.simB || "",
      },
    ],
    async (v) => {
      S.simB = num(v.b);
      render();
    },
  );

A.admin = () => {
  if (!S.isAdmin) return;
  closeModal();
  A.tab("admin");
};
A.refresh = async () => {
  await S.db.refresh();
  render();
  alert("Datos actualizados");
};
A.out = async () => {
  const client = await supaClient();
  const { error } = await client.auth.signOut();
  if (error) throw error;
};
// Panel de ajustes: opciones agrupadas, visuales y adaptables.
A.profileEdit = async () => {
  const client = await supaClient();
  const { data: sessionData, error: sessionError } = await client.auth.getSession();
  if (sessionError) throw sessionError;
  const user = sessionData.session?.user;
  if (!user) throw Error("Tu sesión ya no está activa.");

  let profile = {};
  const { data: profileRows, error: profileError } = await client
    .from("user_profiles")
    .select("first_name,last_name,phone,email")
    .eq("id", user.id)
    .maybeSingle();
  if (profileError && !["PGRST205", "42P01"].includes(profileError.code)) throw profileError;
  profile = profileRows || {};
  const metadataName = String(user.user_metadata?.full_name || "").trim();
  const nameParts = metadataName.split(/\s+/);
  const firstName = profile.first_name || nameParts[0] || "";
  const lastName = profile.last_name || nameParts.slice(1).join(" ") || "";

  const f = $("f");
  f.className = "settings-panel";
  f.dataset.dirty = "1";
  f.onsubmit = async event => {
    event.preventDefault();
  };
  f.innerHTML = `
    <header class="settings-head"><div><span class="settings-kicker">MI CUENTA</span><h2>Información personal</h2><p>Actualiza los datos necesarios para usar tu cuenta.</p></div><button type="button" id="profile-close" class="settings-close" aria-label="Cerrar perfil">×</button></header>
    <div class="settings-group">
      <label for="profile-first">Nombre</label><input id="profile-first" name="first_name" type="text" maxlength="80" autocomplete="given-name" value="${esc(firstName)}">
      <label for="profile-last">Apellido</label><input id="profile-last" name="last_name" type="text" maxlength="80" autocomplete="family-name" value="${esc(lastName)}">
      <label for="profile-phone">Teléfono opcional</label><input id="profile-phone" name="phone" type="tel" maxlength="30" autocomplete="tel" value="${esc(profile.phone || "")}" placeholder="Ej. 300 000 0000">
      <label for="profile-email">Correo electrónico</label><input id="profile-email" name="email" type="email" maxlength="254" autocomplete="email" value="${esc(user.email || "")}">
      <p class="field-help">Al cambiar el correo, Supabase enviará una confirmación al nuevo correo.</p>
      <details class="credit-advanced"><summary>Cambiar contraseña</summary>
        <label for="profile-current-password">Contraseña actual</label><input id="profile-current-password" name="current_password" type="password" autocomplete="current-password">
        <label for="profile-new-password">Nueva contraseña</label><input id="profile-new-password" name="new_password" type="password" minlength="10" autocomplete="new-password">
      </details>
      <p id="profile-message" class="auth-message" role="alert" aria-live="polite"></p>
    </div>
    <div class="form-actions"><button type="button" id="profile-cancel">Cancelar</button><button type="button" class="p" id="profile-save">Guardar cambios</button></div>`;
  openModal();
  $("profile-close").onclick = closeForm;
  $("profile-cancel").onclick = closeForm;
  const message = $("profile-message");
  $("profile-save").onclick = async () => {
    const button = $("profile-save");
    if (button.disabled) return;
    const firstName = $("profile-first").value.trim().replace(/\s+/g, " ");
    const lastName = $("profile-last").value.trim().replace(/\s+/g, " ");
    const phone = $("profile-phone").value.trim().replace(/\s+/g, " ");
    const email = $("profile-email").value.trim().toLowerCase();
    const currentPassword = $("profile-current-password").value;
    const newPassword = $("profile-new-password").value;
    message.textContent = "";
    if (firstName.length < 2) { message.textContent = "Escribe un nombre válido."; return; }
    if (lastName.length > 80) { message.textContent = "El apellido es demasiado largo."; return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { message.textContent = "Escribe un correo válido."; return; }
    if (phone && !/^[0-9+\s()-]{7,30}$/.test(phone)) { message.textContent = "Escribe un teléfono válido."; return; }
    if (newPassword && (!currentPassword || newPassword.length < 10)) {
      message.textContent = "Para cambiar la contraseña, indica la contraseña actual y una nueva de al menos 10 caracteres.";
      return;
    }
    button.disabled = true;
    button.textContent = "Guardando…";
    try {
      if (email !== (user.email || "").toLowerCase() || newPassword) {
        const { error: reauthError } = await client.auth.signInWithPassword({
          email: user.email,
          password: currentPassword,
        });
        if (reauthError) throw Error("La contraseña actual no es válida.");
      }
      const displayName = [firstName, lastName].filter(Boolean).join(" ");
      // El correo de user_profiles representa únicamente el correo confirmado en Auth.
      // Un correo nuevo queda pendiente hasta que Supabase confirme el cambio.
      const profilePayload = {
        id: user.id,
        first_name: firstName,
        last_name: lastName,
        phone,
        email: user.email || "",
        updated_at: new Date().toISOString(),
      };
      const { data: previousProfile, error: previousProfileError } = await client
        .from("user_profiles")
        .select("id,first_name,last_name,phone,email,updated_at")
        .eq("id", user.id)
        .maybeSingle();
      if (previousProfileError) throw previousProfileError;

      const { error: profileSaveError } = await client.from("user_profiles").upsert(profilePayload, {
        onConflict: "id",
      });
      if (profileSaveError) throw profileSaveError;

      const { error: metadataError } = await client.auth.updateUser({
        data: { full_name: displayName },
      });
      if (metadataError) {
        // Compensa la escritura del perfil si Auth rechaza el cambio de nombre.
        const rollback = previousProfile
          ? await client.from("user_profiles").upsert(previousProfile, { onConflict: "id" })
          : await client.from("user_profiles").delete().eq("id", user.id);
        if (rollback.error) {
          throw Error("El perfil se guardó, pero Auth rechazó el nombre y no se pudo revertir el perfil. No repitas el cambio; contacta soporte.");
        }
        throw metadataError;
      }

      let emailPending = false;
      if (email !== (user.email || "").toLowerCase()) {
        const { error: emailError } = await client.auth.updateUser({ email });
        if (emailError) {
          throw Error("El nombre y los datos del perfil se guardaron, pero no se pudo iniciar el cambio de correo: " + (emailError.message || "error de Auth"));
        }
        emailPending = true;
      }
      if (newPassword) {
        const { error: passwordError } = await client.auth.updateUser({ password: newPassword });
        if (passwordError) {
          throw Error("El perfil se guardó, pero no se pudo cambiar la contraseña: " + (passwordError.message || "error de Auth"));
        }
      }
      S.profileName = displayName;
      closeForm(true);
      toast(email !== (user.email || "").toLowerCase()
        ? "Perfil guardado. Confirma el nuevo correo desde el enlace enviado."
        : "Información personal actualizada");
      render();
    } catch (error) {
      message.textContent = error.message || "No se pudieron guardar los cambios.";
    } finally {
      button.disabled = false;
      button.textContent = "Guardar cambios";
    }
  };
};

A.privacyCenter = () => {
  const f = $("f");
  f.className = "help-panel";
  f.onsubmit = event => event.preventDefault();
  f.onclick = null;
  f.oninput = null;
  f.innerHTML = `
    <header class="help-head"><div><span class="settings-kicker">DATOS PERSONALES</span><h2>Privacidad y protección de datos</h2><p>Documentos consultables y marco normativo.</p></div><button type="button" id="privacy-close" class="settings-close" aria-label="Cerrar privacidad">×</button></header>
    <div class="help-content">
      <h3>Documentos vigentes</h3>
      <p><a href="./terms.html" target="_blank" rel="noopener">Términos y condiciones de uso</a> · versión 2026-11-25</p>
      <p><a href="./privacy.html" target="_blank" rel="noopener">Política de tratamiento y autorización de datos</a> · versión 2026-11-25</p>
      <p><a href="./data-rights.html" target="_blank" rel="noopener">Consultas, reclamos y derechos</a></p>
      <p><a href="./regulatory.html" target="_blank" rel="noopener">Marco normativo y protección de datos</a></p>
      <h3>Versiones aceptadas</h3>
      <p>El servidor registra por separado las versiones de términos y tratamiento que aceptaste en el registro.</p>
      <h3>Información pendiente</h3>
      <p>Los documentos contienen marcadores pendientes hasta que el propietario proporcione razón social, NIT, domicilio, canales oficiales y plazos aplicables. No se presentan como aprobados ni como asesoría jurídica personalizada.</p>
    </div>`;
  openModal();
  $("privacy-close").onclick = closeForm;
};

A.accountDelete = async () => {
  const client = await supaClient();
  const { data: sessionData, error: sessionError } = await client.auth.getSession();
  if (sessionError) throw sessionError;
  const user = sessionData.session?.user;
  if (!user) throw Error("Tu sesión ya no está activa.");

  const f = $("f");
  f.className = "settings-panel";
  f.dataset.dirty = "1";
  f.onsubmit = event => event.preventDefault();
  f.onclick = null;
  f.oninput = null;
  f.innerHTML = `
    <header class="settings-head"><div><span class="settings-kicker">ELIMINACIÓN PERMANENTE</span><h2>Eliminar mi cuenta</h2><p>Esta acción no se puede deshacer.</p></div><button type="button" id="delete-close" class="settings-close" aria-label="Cerrar eliminación">×</button></header>
    <div class="settings-group">
      <p><strong>Al continuar:</strong></p>
      <ul>
        <li>Tu cuenta dejará de estar disponible.</li>
        <li>Se eliminarán tus datos financieros, créditos, perfil y consentimientos asociados.</li>
        <li>Los respaldos JSON que descargaste tú mismo no pueden borrarse automáticamente.</li>
        <li>Una copia offline puede permanecer en otro dispositivo desconectado hasta que inicies sesión allí y sincronices o borres sus datos.</li>
        <li>La aplicación no garantiza conservar ni divulgar información por obligación legal hasta que exista una política aprobada y documentada.</li>
      </ul>
      <label for="delete-password">Contraseña actual</label><input id="delete-password" type="password" autocomplete="current-password">
      <label for="delete-confirmation">Escribe <strong>ELIMINAR MI CUENTA</strong></label><input id="delete-confirmation" type="text" autocomplete="off">
      <p id="delete-message" class="bad" role="alert" aria-live="polite"></p>
    </div>
    <div class="form-actions"><button type="button" id="delete-cancel">Cancelar</button><button type="button" class="p" id="delete-confirm">Eliminar definitivamente</button></div>`;
  openModal();
  $("delete-close").onclick = closeForm;
  $("delete-cancel").onclick = closeForm;
  $("delete-confirm").onclick = async () => {
    const button = $("delete-confirm");
    if (button.disabled) return;
    const password = $("delete-password").value;
    const phrase = $("delete-confirmation").value.trim();
    const message = $("delete-message");
    message.textContent = "";
    if (!password) { message.textContent = "Ingresa tu contraseña actual."; return; }
    if (phrase !== "ELIMINAR MI CUENTA") { message.textContent = "Escribe exactamente la frase de confirmación."; return; }
    if (!confirm("Confirmación final: ¿eliminar permanentemente tu cuenta y todos los datos asociados?")) return;

    button.disabled = true;
    button.textContent = "Eliminando…";
    try {
      const { error: reauthError } = await client.auth.signInWithPassword({
        email: user.email,
        password,
      });
      if (reauthError) throw Error("La contraseña actual no es válida.");
      await S.db.deleteAccount(phrase);

      // Desde este punto el servidor ya confirmó la eliminación. Un fallo de
      // IndexedDB no debe presentarse como si la cuenta siguiera existiendo.
      let localCleanupSucceeded = true;
      if (globalThis.NucleoOffline) {
        try { await NucleoOffline.clearUserData(user.id); }
        catch (cleanupError) {
          localCleanupSucceeded = false;
          console.error("La cuenta fue eliminada, pero quedó pendiente la limpieza local:", cleanupError);
        }
      }
      try { localStorage.removeItem("nucleo_last_login_email"); } catch {}
      try { await client.auth.signOut(); }
      catch (signOutError) {
        console.warn("La cuenta fue eliminada; no se pudo limpiar la sesión local:", signOutError);
      }
      closeForm(true);
      alert(localCleanupSucceeded
        ? "Tu cuenta fue eliminada. Se limpió la copia local de este dispositivo."
        : "El servidor confirmó la eliminación de tu cuenta, pero no se pudo limpiar la copia local de este dispositivo. Cierra la aplicación y elimina sus datos locales antes de volver a usar el dispositivo.");
      location.reload();
    } catch (error) {
      message.textContent = error.message || "No se pudo eliminar la cuenta.";
    } finally {
      button.disabled = false;
      button.textContent = "Eliminar definitivamente";
    }
  };
};
