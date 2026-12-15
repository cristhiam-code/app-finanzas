// ACCIONES: formularios y botones (agregar, editar, borrar, copia de seguridad)
function checkOpen(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || "")) throw Error("Selecciona una fecha válida.");
  if ((S.closed || {})[date.slice(0, 7)]) throw Error("Ese mes está cerrado. Reábrelo antes de hacer cambios.");
}
function nextMonthKey() {
  const [year, month] = mk().split("-").map(Number);
  return month === 12 ? (year + 1) + "-01" : year + "-" + String(month + 1).padStart(2, "0");
}
function validISODate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || "")) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}
const A = {
  toggleRecentMovements: () => { S.recentMovementsExpanded = !S.recentMovementsExpanded; render(); },
  addDebt: () => {
    const recordId = crypto.randomUUID();
    return form(
      "Agregar deuda",
      [
        { k: "name", l: "¿A quién le debes?", t: "text" },
        { k: "ia", l: "Capital pendiente al comenzar (COP)", money: true, help: "No genera un gasto. Las salidas se registran cuando pagas." },
        { k: "mi", l: "Interés mensual (COP)", money: true },
        { k: "fp", l: "Fecha del primer vencimiento", t: "date", help: "Se usa como primer vencimiento y, si registras intereses, como inicio de su cálculo. Ejemplo: 10/12/2026." },
        { k: "ca", l: "Capital a pagar cada mes (COP, opcional)", money: true, help: "Sin intereses. Los intereses mensuales se indican por separado." },
        { k: "tc", l: "N.º de cuotas (opcional)" },
      ],
      async (v) => {
        if (!v.name.trim() || !num(v.ia))
          throw Error("Nombre y deuda inicial son obligatorios");
        const installmentAmount = num(v.ca);
        const totalInstallments = num(v.tc);
        const firstDueDate = v.fp || null;
        const dueDay = firstDueDate ? Number(firstDueDate.slice(8, 10)) : null;
        if (num(v.mi) > 0 && !validISODate(firstDueDate))
          throw Error("Indica una fecha válida para el primer vencimiento y el inicio de intereses.");
        if (firstDueDate && !validISODate(firstDueDate))
          throw Error("La fecha del primer vencimiento no es válida.");
        if (totalInstallments && !installmentAmount)
          throw Error("Indica el capital mensual si vas a registrar el número de cuotas.");
        const mx = S.debts.reduce((m, d) => Math.max(m, d.priority || 0), 0);
        await S.db
          .doc("debts/" + recordId)
          .set({
            name: v.name.trim(),
            initialAmount: num(v.ia),
            monthlyInterest: num(v.mi),
            firstPaymentDate: v.fp || null,
            installmentAmount: installmentAmount || null,
            totalInstallments: totalInstallments || null,
            firstDueDate: firstDueDate || null,
            dueDay: firstDueDate ? null : dueDay || null,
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
      ...(!hasPayments ? [{ k: "ia", l: "Capital inicial registrado (COP)", money: true, v: d.initialAmount }] : []),
      { k: "mi", l: "Interés mensual (COP)", money: true, v: d.monthlyInterest || "" },
      { k: "fp", l: "Fecha del primer vencimiento", t: "date", v: d.firstDueDate || d.firstPaymentDate || "", help: "Se usa como primer vencimiento y, si registras intereses, como inicio de su cálculo." },
      { k: "ca", l: "Capital a pagar cada mes (sin intereses)", money: true, v: d.installmentAmount || "" },
      { k: "tc", l: "N.º de cuotas (opcional)", v: d.totalInstallments || "" },
    ];
    form("Editar deuda", fields, async (v) => {
      const name = v.name.trim();
      const initialAmount = hasPayments ? d.initialAmount : num(v.ia);
      const monthlyInterest = num(v.mi);
      const installmentAmount = num(v.ca);
      const totalInstallments = num(v.tc);
      const firstDueDate = v.fp || null;
      // El día de vencimiento se obtiene de la fecha inicial; no se pide dos veces.
      const dueDay = firstDueDate ? Number(firstDueDate.slice(8, 10)) : (d.dueDay || null);
      if (monthlyInterest > 0 && !validISODate(firstDueDate))
        throw Error("Indica una fecha válida para el primer vencimiento y el inicio de intereses.");
      if (firstDueDate && !validISODate(firstDueDate))
        throw Error("La fecha del primer vencimiento no es válida.");
      if (!name || !initialAmount) throw Error("El nombre y el capital inicial deben ser válidos.");
      if (totalInstallments && !installmentAmount)
        throw Error("Indica el capital mensual si vas a registrar el número de cuotas.");
      const update = {
        name, monthlyInterest,
        firstPaymentDate: v.fp || null,
        installmentAmount: installmentAmount || null,
        totalInstallments: totalInstallments || null,
        firstDueDate,
        dueDay: firstDueDate ? null : dueDay || null,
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
              (saved.firstPaymentDate ?? null) === update.firstPaymentDate &&
              (saved.installmentAmount ?? null) === update.installmentAmount &&
              (saved.totalInstallments ?? null) === update.totalInstallments &&
              (saved.firstDueDate ?? null) === update.firstDueDate &&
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
    const ok = await showConfirm({
  title: "Eliminar deuda",
  message: "¿Eliminar esta deuda sin pagos?",
  confirmText: "Eliminar",
  cancelText: "Cancelar",
  tone: "danger"
});
if (!ok) return;
await S.db.doc("debts/" + id).delete();
  },
  up: (i) => mv(i, -1),
  dn: (i) => mv(i, 1),
  addPay: id => expenseForm(null, id || true),
  editPay: id => expenseForm(S.payments.find(p => p.id === id), true),
  delPay: async id => {
    const payment = S.payments.find(p => p.id === id);
    checkOpen(payment.date);
    const ok = await showConfirm({
  title: "Eliminar pago",
  message: "¿Eliminar este gasto y devolver su capital al saldo de la deuda?",
  confirmText: "Eliminar",
  cancelText: "Cancelar",
  tone: "danger"
});
if (!ok) return;
await S.db.doc("payments/" + id).delete();
  },
  addInc: () => incomeForm(),
  editInc: id => incomeForm(S.incomes.find(i => i.id === id)),
  delInc: async id => {
    const income = S.incomes.find(i => i.id === id);
    checkOpen(income.date);
    const ok = await showConfirm({
  title: "Eliminar ingreso",
  message: "¿Eliminar este ingreso y su costo asociado, si lo tiene?",
  confirmText: "Eliminar",
  cancelText: "Cancelar",
  tone: "danger"
});
if (!ok) return;
await S.db.doc("incomes/" + id).delete();
  },
  goal: () =>
    form(
      "Meta mensual",
      [{ k: "g", l: "Meta (COP)", money: true, v: S.goal }],
      async (v) => {
        if (!num(v.g)) throw Error("Meta inválida");
        await S.db.doc("settings/goal").set({ value: num(v.g) });
      },
    ),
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
A.creditReversePayment = async id => {
  const payment = S.creditTransactions?.find(row => row.id === id);
  if (!payment || payment.transactionType !== "payment") throw Error("No encontramos ese pago de crédito.");
  if (payment.isVoided) throw Error("Este pago ya fue anulado.");
  checkOpen(payment.date);
  return form("Anular pago del crédito", [{
    k: "reason", l: "Motivo de la anulación", t: "text",
    help: "Pago de " + (S.creditContracts.find(row => row.id === payment.creditId)?.name || "crédito") + " del " + shortDate(payment.date) + " por " + cop(payment.amount) + ". Si existen pagos posteriores, primero debes anularlos en orden cronológico inverso. Esta acción restaura las asignaciones, el capital y el cronograma."
  }], async values => {
    const reason = String(values.reason || "").trim();
    if (reason.length < 5) throw Error("Escribe un motivo de al menos 5 caracteres.");
    await S.db.credits.reversePayment({ transactionId: id, reason, idempotencyKey: crypto.randomUUID() });
    await CreditModule.load();
    render();
  }, "Pago anulado; saldo y cronograma actualizados", "Confirmar anulación");
};
function openCreditDeleteForm(creditId, transactionDate = null) {
  const credit = S.creditContracts?.find(row => row.id === creditId);
  if (!credit) throw Error("No encontramos ese crédito.");
  if (S.creditTransactions.some(row => row.creditId === creditId && row.transactionType === "payment"))
    throw Error("Este crédito ya tiene pagos registrados; no se puede eliminar el contrato completo.");
  checkOpen(transactionDate || credit.startDate);
  return form("Eliminar crédito sin pagos", [{
    k: "reason", l: "Motivo de la eliminación", t: "text",
    help: "Se eliminarán el contrato, su cronograma y " + (credit.originatedCash ? "el desembolso inicial" : "el saldo de apertura") + "; quedará un registro de auditoría. Crédito: " + credit.name + "."
  }], async values => {
    const reason = String(values.reason || "").trim();
    if (reason.length < 5) throw Error("Escribe un motivo de al menos 5 caracteres.");
    await S.db.credits.deleteContract({ creditId, reason, idempotencyKey: crypto.randomUUID() });
    await CreditModule.load();
    render();
  }, "Crédito eliminado y operación archivada en auditoría", "Confirmar eliminación");
}
A.creditDeleteDraft = id => openCreditDeleteForm(id);
A.creditEdit = id => CreditModule.openEdit(id);
A.creditDeleteContract = transactionId => {
  const transaction = S.creditTransactions?.find(row => row.id === transactionId);
  if (!transaction || transaction.transactionType !== "disbursement") throw Error("No encontramos el desembolso inicial de ese crédito.");
  return openCreditDeleteForm(transaction.creditId, transaction.date);
};
A.addExp = () => expenseForm();
A.editExp = id => expenseForm(S.expenses.find(e => e.id === id));
A.delExp = async id => {
  const expense = S.expenses.find(e => e.id === id);
  checkOpen(expense.date);
  const ok = await showConfirm({
  title: "Eliminar gasto",
  message: "¿Eliminar este gasto?",
  confirmText: "Eliminar",
  cancelText: "Cancelar",
  tone: "danger"
});
if (!ok) return;
await S.db.doc("expenses/" + id).delete();
};
A.tab = async tab => {
  S.tab = tab;
  render();
  if (tab === "agreement-simulator" && globalThis.AgreementSimulator) await AgreementSimulator.load();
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
  if (n > nextMonthKey()) return;
  S.viewM = n;
  render();
};
A.close = async () => {
  const k = S.viewM || mk();
  if (k >= mk())
    return alert("Solo se cierran meses pasados. Cuando termine el mes actual, podrás cerrarlo.");
  if ((S.closed || {})[k]) return;
  const ok = await showConfirm({
  title: "Cerrar mes",
  message: `¿Cerrar ${mLabel(k)}?\n\nQuedará bloqueado: no podrás agregar, editar ni borrar ingresos, gastos o pagos de ese mes.`,
  confirmText: "Cerrar mes",
  cancelText: "Cancelar",
  tone: "warning"
});
if (!ok) return;
  const ex = Finance.month(S, k).rows;
  await S.db.doc("settings/closed").update({
    [k]: { at: today(), gastos: Finance.month(S, k).outgoing, n: ex.length },
  });
  alert("Mes cerrado ✅");
};
A.open = async () => {
  const k = S.viewM || mk();
  const ok = await showConfirm({
  title: "Reabrir mes",
  message: `¿Reabrir ${mLabel(k)}? Podrás modificar los movimientos de ese mes otra vez.`,
  confirmText: "Reabrir",
  cancelText: "Cancelar",
  tone: "warning"
});
if (!ok) return;
  const c = { ...(S.closed || {}) };
  delete c[k];
  await S.db.doc("settings/closed").set(c);
};
A.budget = () =>
  form(
    "Presupuesto mensual",
    [...new Set([...(S.cats || CATS), "Pagos de deudas", "Costos de ingresos"])].map((c, index) => ({ k: "cat" + index, l: c, money: true, v: (S.budget || {})[c] || "" })),
    async (v) => {
      const o = {};
      [...new Set([...(S.cats || CATS), "Pagos de deudas", "Costos de ingresos"])].forEach((c, index) => (o[c] = num(v["cat" + index])));
      await S.db.doc("settings/budget").set(o);
    },
  );
A.sim = () => {
  const currentBudget = Object.prototype.hasOwnProperty.call(S.budget || {}, "Pagos de deudas")
    ? S.budget["Pagos de deudas"]
    : S.simB || "";
  return form(
    "Presupuesto para pagos de deudas",
    [{
      k: "b",
      l: "¿Cuánto puedes destinar cada mes al pago de todas tus deudas?",
      money: true,
      v: currentBudget,
      help: "Este valor se guarda en tu presupuesto mensual, en la categoría Pagos de deudas, y alimenta el simulador."
    }],
    async (v) => {
      const amount = num(v.b);
      const nextBudget = { ...(S.budget || {}), "Pagos de deudas": amount };
      await S.db.doc("settings/budget").set(nextBudget);
      S.budget = nextBudget;
      S.simB = amount;
      render();
    },
  );
};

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
  if (!S.db?.signOutSafely) {
    throw Error("No pudimos comprobar el almacenamiento offline. No se cerró la sesión y tus datos locales se conservaron.");
  }
  const client = await supaClient();
  await S.db.signOutSafely(async () => {
    const { error } = await client.auth.signOut();
    if (error) throw error;
    ProfileAvatar.reset();
  });
};
function normalizeProfileText(value) {
  return String(value || "").trim().replace(/\s+/g, " ");
}
function profileValuesFromMetadata(metadata, profileName) {
  const fullName = normalizeProfileText(metadata.full_name || metadata.name || "");
  const nameParts = fullName ? fullName.split(" ") : [];
  const firstName = normalizeProfileText(metadata.first_name || nameParts.shift() || "");
  const lastName = normalizeProfileText(metadata.last_name || nameParts.join(" "));
  return {
    firstName,
    lastName,
    phone: normalizeProfileText(metadata.phone || metadata.phone_number || ""),
    displayName: normalizeProfileText(metadata.display_name || profileName || fullName || `${firstName} ${lastName}`),
  };
}
function validatedProfileValues(values) {
  const firstName = normalizeProfileText(values.firstName);
  const lastName = normalizeProfileText(values.lastName);
  const phone = normalizeProfileText(values.phone);
  const displayName = normalizeProfileText(values.displayName);
  const phoneDigits = (phone.match(/\d/g) || []).length;
  if (!firstName || firstName.length > 80) throw Error("El nombre es obligatorio y no puede superar 80 caracteres.");
  if (!lastName || lastName.length > 80) throw Error("El apellido es obligatorio y no puede superar 80 caracteres.");
  if (displayName.length < 2 || displayName.length > 80)
    throw Error("El nombre para mostrar debe tener entre 2 y 80 caracteres.");
  if (phone && (!/^\+?[\d\s().-]+$/.test(phone) || phoneDigits < 7 || phoneDigits > 15))
    throw Error("El teléfono debe tener entre 7 y 15 dígitos.");
  return { firstName, lastName, phone, displayName };
}
async function saveProfileDetails(client, metadata, values) {
  const profile = validatedProfileValues(values);
  const fullName = `${profile.firstName} ${profile.lastName}`;
  const { error } = await client.auth.updateUser({
    data: {
      ...metadata,
      first_name: profile.firstName,
      last_name: profile.lastName,
      phone: profile.phone,
      full_name: fullName,
      display_name: profile.displayName,
    },
  });
  if (error) throw error;
  return { ...profile, fullName };
}
// Panel de ajustes: opciones agrupadas, visuales y adaptables.
A.profileEdit = async () => {
  const client = await supaClient();
  const { data, error } = await client.auth.getUser();
  if (error) throw error;
  const user = data.user;
  if (!user) throw Error("Tu sesión ya no está activa. Inicia sesión nuevamente.");
  const metadata = user.user_metadata || {};
  const profile = profileValuesFromMetadata(metadata, S.profileName);
  const initials = `${profile.firstName[0] || ""}${profile.lastName[0] || ""}`.toUpperCase() || "NU";
  const avatarUrl = await ProfileAvatar.ensureLoaded(client);
  const f = $("f");
  f.classList.remove("settings-panel", "help-panel", "category-panel", "report-panel", "restore-preview-panel", "restore-history-panel");
  f.classList.add("profile-panel");
  f.dataset.dirty = "0";
  f.onclick = null;
  f.oninput = null;
  f.onsubmit = e => e.preventDefault();
  returnFocus = document.activeElement;
  const email = user.email || S.email || "";
  const avatarMarkup = (className) => avatarUrl
    ? `<img id="profile-avatar-image" src="${esc(avatarUrl)}" alt="Foto de perfil">`
    : `<span class="${className}" aria-hidden="true">${esc(initials)}</span>`;
  const icon = {
    camera: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.2l1.1-1.6A1.5 1.5 0 0 1 10 3.8h4a1.5 1.5 0 0 1 1.2.6L16.3 6h1.2A2.5 2.5 0 0 1 20 8.5v8A2.5 2.5 0 0 1 17.5 19h-11A2.5 2.5 0 0 1 4 16.5z"/><circle cx="12" cy="12.5" r="3.4"/></svg>',
    lock: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="10.5" width="14" height="9.5" rx="2.5"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/></svg>',
    user: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8.5" r="3.6"/><path d="M5 19.5c.8-3.3 3.6-5 7-5s6.2 1.7 7 5"/></svg>',
    eye: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/></svg>'
  };
  f.innerHTML = `
    <header class="profile-head">
      <div><h2 id="profile-title">Información personal</h2><p>Así aparece tu cuenta en NÚCLEO.</p></div>
      <button type="button" id="profile-close" class="profile-close" aria-label="Cerrar">×</button>
    </header>
    <section class="pf-hero" aria-label="Perfil de cuenta">
      <div class="pf-avatar-wrap"><div class="profile-avatar-frame pf-avatar">${avatarMarkup("profile-avatar", "profile-avatar-image")}</div>
        <button type="button" id="profile-avatar-camera" class="pf-camera" aria-label="Cambiar foto">${icon.camera}</button>
      </div>
      <h3 class="pf-name" id="profile-hero-name">${esc(profile.displayName || `${profile.firstName} ${profile.lastName}`)}</h3>
      <p class="pf-mail">${esc(email)}</p>
      <span class="pf-status"><i></i>Cuenta activa</span>
      <input id="profile-avatar-file" type="file" accept="image/jpeg,image/png,image/webp" hidden>
      <div class="pf-actions">
        <button type="button" id="profile-avatar-upload" class="pf-pill">${avatarUrl ? "Cambiar foto" : "Agregar foto"}</button>
        <button type="button" id="profile-avatar-remove" class="pf-link" ${avatarUrl ? "" : "hidden"}>Quitar</button>
      </div>
      <p class="pf-note">${icon.lock}<span>Solo tú ves tu foto</span></p>
      <p id="profile-avatar-status" role="status" aria-live="polite"></p>
    </section>
    <section class="profile-section pf-card" aria-labelledby="profile-personal-heading">
      <h3 id="profile-personal-heading">${icon.user}Datos personales</h3>
      <div class="profile-fields-grid pf-grid">
        <div class="profile-field"><label for="profile-first-name">Nombre</label><input id="profile-first-name" name="firstName" type="text" autocomplete="given-name" maxlength="80" value="${esc(profile.firstName)}" required></div>
        <div class="profile-field"><label for="profile-last-name">Apellido</label><input id="profile-last-name" name="lastName" type="text" autocomplete="family-name" maxlength="80" value="${esc(profile.lastName)}" required></div>
      </div>
      <div class="profile-field"><label for="profile-phone">Teléfono</label><input id="profile-phone" name="phone" type="tel" autocomplete="tel" inputmode="tel" maxlength="24" placeholder="300 123 4567" value="${esc(profile.phone)}"></div>
      <div class="profile-field">
        <label for="profile-email">Correo</label>
        <div class="pf-lock"><input id="profile-email" type="email" value="${esc(email)}" autocomplete="username" readonly aria-describedby="profile-email-help">${icon.lock}</div>
        <small id="profile-email-help" class="profile-field-help pf-help">Es tu acceso a NÚCLEO y no se cambia desde aquí.</small>
      </div>
    </section>
    <section class="profile-section profile-display-section pf-card" aria-labelledby="profile-display-heading">
      <h3 id="profile-display-heading">${icon.eye}Cómo te mostramos</h3>
      <div class="profile-field"><label for="profile-display-name">Nombre para mostrar</label><input id="profile-display-name" name="displayName" type="text" autocomplete="nickname" maxlength="80" value="${esc(profile.displayName)}" required></div>
      <div class="pf-chip"><span class="pf-mini" id="profile-preview-avatar">${avatarMarkup("profile-avatar", "profile-avatar-preview-image")}</span><span><b id="profile-preview-name">${esc(profile.displayName || `${profile.firstName} ${profile.lastName}`)}</b><small>Así aparecerá en tu perfil de NÚCLEO</small></span></div>
    </section>
    <p id="profile-error" class="bad" role="alert"></p>
    <div class="profile-actions"><button type="button" id="profile-cancel">Cancelar</button><button type="submit" class="p" id="save">Guardar cambios</button></div>`;
  openModal();
  $("profile-close").onclick = closeForm;
  const avatarFile = $("profile-avatar-file");
  const avatarStatus = $("profile-avatar-status");
  const uploadButton = $("profile-avatar-upload");
  const cameraButton = $("profile-avatar-camera");
  const removeButton = $("profile-avatar-remove");
  const drawAvatar = (url) => {
    const markup = url
      ? '<img id="profile-avatar-image" alt="Foto de perfil">'
      : `<span class="profile-avatar" aria-hidden="true">${esc(initials)}</span>`;
    f.querySelector(".profile-avatar-frame").innerHTML = markup;
    f.querySelector("#profile-preview-avatar").innerHTML = markup.replace(
      'id="profile-avatar-image"', 'id="profile-avatar-preview-image"'
    );
    const heroImage = f.querySelector(".profile-avatar-frame img");
    const previewImage = f.querySelector("#profile-preview-avatar img");
    if (heroImage) heroImage.src = url;
    if (previewImage) previewImage.src = url;
  };
  const openAvatarPicker = () => { if (!uploadButton.disabled) avatarFile.click(); };
  uploadButton.onclick = openAvatarPicker;
  cameraButton.onclick = openAvatarPicker;
  avatarFile.onchange = async () => {
    const file = avatarFile.files?.[0];
    if (!file) return;
    uploadButton.disabled = true;
    cameraButton.disabled = true;
    removeButton.disabled = true;
    avatarStatus.textContent = "Procesando y subiendo foto…";
    try {
      const url = await ProfileAvatar.upload(client, file);
      drawAvatar(url);
      removeButton.hidden = !url;
      uploadButton.textContent = url ? "Cambiar foto" : "Agregar foto";
      avatarStatus.textContent = "Foto actualizada.";
    } catch (err) {
      avatarStatus.textContent = err.message || "No se pudo subir la foto.";
    } finally {
      uploadButton.disabled = false;
      cameraButton.disabled = false;
      removeButton.disabled = false;
      avatarFile.value = "";
    }
  };
  removeButton.onclick = async () => {
    const ok = await showConfirm({
  title: "Eliminar foto de perfil",
  message: "¿Eliminar tu foto de perfil?",
  confirmText: "Eliminar",
  cancelText: "Cancelar",
  tone: "danger"
});
if (!ok) return;
    uploadButton.disabled = true;
    cameraButton.disabled = true;
    removeButton.disabled = true;
    avatarStatus.textContent = "Eliminando foto…";
    try {
      await ProfileAvatar.remove(client);
      drawAvatar(null);
      removeButton.hidden = true;
      uploadButton.textContent = "Agregar foto";
      avatarStatus.textContent = "Foto eliminada.";
    } catch (err) {
      avatarStatus.textContent = err.message || "No se pudo eliminar la foto.";
    } finally {
      uploadButton.disabled = false;
      cameraButton.disabled = false;
      removeButton.disabled = false;
    }
  };
  const updateProfilePreview = () => {
    const first = normalizeProfileText($("profile-first-name").value);
    const last = normalizeProfileText($("profile-last-name").value);
    const display = normalizeProfileText($("profile-display-name").value);
    const fallback = `${first} ${last}`.trim() || "Tu nombre";
    $("profile-hero-name").textContent = display || fallback;
    $("profile-preview-name").textContent = display || fallback;
  };
  ["profile-first-name", "profile-last-name", "profile-display-name"].forEach(id => {
    $(id).oninput = updateProfilePreview;
  });
  $("profile-cancel").onclick = closeForm;
  f.onsubmit = async e => {
    e.preventDefault();
    if ($("save").disabled) return;
    const values = Object.fromEntries(new FormData(f));
    $("save").disabled = true;
    $("save").textContent = "Guardando…";
    $("profile-cancel").disabled = true;
    $("profile-close").disabled = true;
    $("profile-error").textContent = "";
    try {
      const saved = await saveProfileDetails(client, metadata, values);
      S.profileName = saved.displayName;
      render();
      closeForm(true);
      toast("Información personal actualizada");
    } catch (saveError) {
      $("profile-error").textContent = saveError.message || "No se pudo guardar. Intenta de nuevo.";
    } finally {
      if ($("save")) {
        $("save").disabled = false;
        $("save").textContent = "Guardar cambios";
        $("profile-cancel").disabled = false;
        $("profile-close").disabled = false;
      }
    }
  };
};
