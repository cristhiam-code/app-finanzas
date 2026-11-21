// ACCIONES: formularios y botones (agregar, editar, borrar, copia de seguridad)
const THEME_KEY = "nucleo-theme"; // "auto" | "light" | "dark"
const systemDark = matchMedia("(prefers-color-scheme: dark)");
function applyTheme() {
  const pref = localStorage.getItem(THEME_KEY) || "auto";
  document.documentElement.dataset.theme = pref === "auto" ? (systemDark.matches ? "dark" : "light") : pref;
}
applyTheme();
systemDark.addEventListener("change", () => {
  if ((localStorage.getItem(THEME_KEY) || "auto") === "auto") { applyTheme(); render(); }
});
let returnFocus;
let modalScrollY = 0;
let modalBodyLocked = false;
let closeTimer = null;
function openModal() {
  clearTimeout(closeTimer); closeTimer = null;
  const modal = $("m"), sheet = $("f");
  modal.classList.remove("closing"); sheet.classList.remove("closing"); sheet.style.transform = "";
  if (!modalBodyLocked) {
    modalScrollY = window.scrollY || window.pageYOffset || 0;
    document.body.style.position = "fixed";
    document.body.style.top = `-${modalScrollY}px`;
    document.body.style.left = "0"; document.body.style.right = "0";
    document.body.style.width = "100%"; document.body.style.overflow = "hidden";
    document.documentElement.classList.add("modal-open");
    modalBodyLocked = true;
  }
  modal.classList.add("o");
}
function closeModal(immediate = false) {
  const modal = $("m"), sheet = $("f");
  const done = () => {
    closeTimer = null;
    modal.classList.remove("o", "closing");
    sheet.classList.remove("closing", "dragging", "settings-panel", "help-panel", "category-panel", "report-panel");
    sheet.style.transform = "";
    if (!modalBodyLocked) return;
    document.body.style.position = ""; document.body.style.top = "";
    document.body.style.left = ""; document.body.style.right = "";
    document.body.style.width = ""; document.body.style.overflow = "";
    document.documentElement.classList.remove("modal-open");
    modalBodyLocked = false;
    window.scrollTo(0, modalScrollY);
  };
  clearTimeout(closeTimer);
  if (immediate || !modal.classList.contains("o") || matchMedia("(prefers-reduced-motion: reduce)").matches) return done();
  modal.classList.add("closing"); sheet.classList.add("closing");
  closeTimer = setTimeout(done, 200);
}
function closeForm(force = false) {
  const f = $("f");
  if (!force && f.dataset.dirty === "1" && !confirm("Hay cambios sin guardar. ¿Quieres descartarlos?")) return false;
  closeModal();
  f.dataset.dirty = "0";
  returnFocus?.focus({ preventScroll: true });
}
$("m").addEventListener("click", e => {
  if (e.target === $("m")) closeForm();
});
$("f").addEventListener("input", () => { $("f").dataset.dirty = "1"; });
$("f").addEventListener("change", () => { $("f").dataset.dirty = "1"; });
function form(title, fields, ok, successMessage = "Movimiento guardado") {
  const f = $("f");
  f.classList.remove("settings-panel", "help-panel", "category-panel", "report-panel");
  f.onclick = null;
  f.oninput = null;
  f.dataset.dirty = "0";
  returnFocus = document.activeElement;
  f.innerHTML = `<div class="form-header"><h2 id="form-title">${esc(title)}</h2><button type="button" id="form-close" class="form-close" aria-label="Cerrar formulario" title="Cerrar">×</button></div>` + fields.map(x =>
    `<label for="field-${x.k}">${esc(x.l)}</label>` + (x.opts
      ? `<select id="field-${x.k}" name="${x.k}">${x.opts.map(o => `<option value="${esc(o[0])}" ${o[0] == x.v ? "selected" : ""}>${esc(o[1])}</option>`).join("")}</select>`
      : `<input id="field-${x.k}" name="${x.k}" value="${esc(x.v ?? "")}" ${x.t ? `type="${x.t}"` : 'inputmode="numeric"'} ${x.t === "date" ? "required" : ""}>`) + (x.help ? `<small class="field-help">${esc(x.help)}</small>` : "")
  ).join("") + `<p id="form-preview" class="form-preview" hidden></p><p id="form-error" class="bad" role="alert"></p><div class="form-actions"><button type="button" id="x">Cancelar</button><button class="p" id="save">Guardar</button></div>`;
  returnFocus = document.activeElement;
  openModal();
  $("x").onclick = closeForm;
  $("form-close").onclick = closeForm;
  // No forzar focus al abrir: evita que iOS despliegue el teclado y desplace el bottom sheet.
  f.onsubmit = async e => {
    e.preventDefault();
    if ($("save").disabled) return;
    const values = Object.fromEntries(new FormData(f));
    $("save").disabled = true;
    $("save").textContent = "Guardando…";
    $("x").disabled = true;
    $("form-close").disabled = true;
    $("form-error").textContent = "";
    try {
      await ok(values);
      closeForm(true);
      toast(S.offlinePending ? "Guardado en este dispositivo · pendiente de sincronizar" : successMessage);
    } catch (error) {
      $("form-error").textContent = error.message || "No se pudo guardar. Intenta de nuevo.";
    } finally {
      if ($("save")) { $("save").disabled = false; $("save").textContent = "Guardar"; $("x").disabled = false; $("form-close").disabled = false; }
    }
  };
}
document.addEventListener("keydown", e => {
  if (!$("m").classList.contains("o")) return;
  if (e.key === "Escape" && !$("save")?.disabled) { e.preventDefault(); closeForm(); }
  if (e.key === "Tab") {
    const controls = [...$("f").querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), a[href]')].filter(el => !el.closest('[hidden]'));
    const first = controls[0], last = controls.at(-1);
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
  }
});
function checkOpen(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || "")) throw Error("Selecciona una fecha válida.");
  if ((S.closed || {})[date.slice(0, 7)]) throw Error("Ese mes está cerrado. Reábrelo antes de hacer cambios.");
}
const entryDate = () => (S.viewM && S.viewM !== mk() ? S.viewM + "-01" : today());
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
A.bk = async () => {
  const u = URL.createObjectURL(
      new Blob([await S.db.export()], { type: "application/json" }),
    ),
    a = document.createElement("a");
  a.href = u;
  a.download = "deudas-" + today() + ".json";
  a.click();
  // El navegador gestiona la descarga; liberar la URL evita dejar memoria ocupada.
  setTimeout(() => URL.revokeObjectURL(u), 60_000);
  ls("cd_bk", String(Date.now()));
  render();
};
A.rs = () => {
  const i = document.createElement("input");
  i.type = "file";
  i.accept = ".json,application/json";
  i.onchange = async () => {
    try {
      const file = i.files?.[0];
      if (!file) return;
      if (!navigator.onLine) {
        throw Error("Para restaurar una copia necesitas conexión a internet.");
      }
      if (!confirm(
        "Restaurar reemplaza TODOS tus datos actuales. Primero se comprobará la sincronización y se descargará una copia de seguridad. ¿Continuar?"
      )) return;

      // Consultar IndexedDB antes de cualquier petición de red. Si Supabase
      // no responde, la cola local debe seguir protegiendo la restauración.
      const pendingBeforeRefresh = await S.db.pendingCount();
      if (pendingBeforeRefresh > 0) {
        throw Error("Todavía hay movimientos pendientes de sincronizar. No se restauró nada. Conéctate y vuelve a intentarlo cuando la sincronización termine.");
      }

      try {
        await S.db.refresh();
      } catch (refreshError) {
        // Una caída de red no debe ocultar que hay operaciones locales pendientes.
        const pendingAfterFailure = await S.db.pendingCount();
        if (pendingAfterFailure > 0) {
          throw Error("Todavía hay movimientos pendientes de sincronizar. No se restauró nada. Conéctate y vuelve a intentarlo cuando la sincronización termine.");
        }
        throw refreshError;
      }

      const pendingAfterRefresh = await S.db.pendingCount();
      if (pendingAfterRefresh > 0) {
        throw Error("Todavía hay movimientos pendientes de sincronizar. No se restauró nada. Conéctate y vuelve a intentarlo cuando la sincronización termine.");
      }

      const backupText = await file.text();
      try { JSON.parse(backupText); }
      catch { throw Error("El archivo seleccionado no contiene JSON válido. No se modificó ningún dato."); }

      await A.bk();
      const pendingBeforeImport = await S.db.pendingCount();
      if (pendingBeforeImport > 0) {
        throw Error("Aún hay movimientos pendientes de sincronizar. No se restauró nada.");
      }

      if (!confirm(
        "Se inició la descarga del respaldo actual. Comprueba que el archivo se haya guardado en tu dispositivo. ¿Confirmas que deseas continuar y reemplazar tus datos con la copia seleccionada?"
      )) return;

      await S.db.import(backupText);
      alert("Copia restaurada. NÚCLEO actualizó los datos desde el servidor.");
    } catch (e) {
      alert(`No se pudo restaurar la copia: ${e.message}`);
    }
  };
  i.click();
};
function incomeForm(existing) {
  const recordId = existing?.id || crypto.randomUUID();
  if (existing) checkOpen(existing.date);
  form(existing ? "Editar ingreso" : "Registrar ingreso", [
    { k: "date", l: "Fecha", t: "date", v: existing?.date || entryDate() },
    { k: "s", l: "¿De dónde viene el dinero?", t: "text", v: existing?.source, help: "Por ejemplo: salario, venta o préstamo del banco." },
    { k: "kind", l: "Tipo de ingreso", opts: [["own", "Ingreso propio"], ["loan", "Préstamo recibido"]], v: existing?.kind || "own" },
    { k: "g", l: "Dinero recibido (COP)", v: existing?.gross },
    { k: "c", l: "Costo de generar este ingreso (COP, opcional)", v: existing?.cost || "", help: "Se cuenta una sola vez como gasto en la misma fecha. No lo registres de nuevo." },
  ], async v => {
    checkOpen(v.date);
    if (existing) checkOpen(existing.date);
    if (!v.s.trim() || !num(v.g)) throw Error("Escribe la fuente y un valor mayor que cero.");
    if (v.kind === "loan" && num(v.c)) throw Error("Registra los cargos del préstamo como un gasto separado.");
    const value = { date: v.date, source: v.s.trim(), gross: num(v.g), cost: num(v.c), kind: v.kind };
    if (existing) await S.db.doc("incomes/" + existing.id).set(value);
    else await S.db.doc("incomes/" + recordId).set(value);
  });
}
function expenseForm(existing = null, selectedDebt = false) {
  const recordId = existing?.id || crypto.randomUUID();
  if (existing) checkOpen(existing.date);
  const isPayment = !!selectedDebt;
  const ds = calc().filter(d => d.act || d.id === existing?.debtId);
  const currentDebt = typeof selectedDebt === "string" ? selectedDebt : existing?.debtId;
  const split = existing && isPayment ? Finance.parts(existing) : null;
  const fields = [
    { k: "mode", l: "¿Qué salida quieres registrar?", opts: [["normal", "Gasto cotidiano"], ["debt", "Pago de deuda"]], v: isPayment ? "debt" : "normal" },
    { k: "date", l: "Fecha", t: "date", v: existing?.date || entryDate() },
    { k: "a", l: "Total pagado (COP)", v: existing?.amount },
    { k: "cat", l: "Categoría", opts: (S.cats || CATS).map(c => [c, c]), v: existing?.cat || (S.cats || CATS)[0] },
    { k: "d", l: "¿Qué deuda pagaste?", opts: ds.length ? ds.map(d => [d.id, `${d.name} · saldo ${cop(d.bal)}`]) : [["", "Primero agrega una deuda en Deudas"]], v: currentDebt || ds[0]?.id },
    { k: "interest", l: "Del total: intereses (COP)", v: split?.interest || "", help: "Los intereses no reducen lo que debes." },
    { k: "fees", l: "Del total: otros cargos (COP)", v: split?.fees || "" },
    { k: "note", l: "Concepto o nota (opcional)", t: "text", v: existing?.note },
  ];
  form(existing ? "Editar gasto" : "Registrar gasto", fields, async v => {
    checkOpen(v.date);
    if (existing) checkOpen(existing.date);
    const amount = num(v.a);
    if (!amount) throw Error("Escribe un total mayor que cero.");
    if (v.mode === "debt") {
      const debt = calc().find(d => d.id === v.d);
      if (!debt) throw Error("Primero agrega una deuda en la sección Deudas.");
      const interest = num(v.interest), fees = num(v.fees), capital = amount - interest - fees;
      const payment = { debtId: debt.id, date: v.date, amount, type: "mixto", parts: { capital, interest, fees }, note: v.note.trim() };
      Finance.validatePayment(payment);
      const previous = S.payments.find(p => p.id === recordId && p.debtId === debt.id);
      const available = debt.bal + (previous ? Finance.parts(previous).capital : 0);
      if (capital > available) throw Error(`El capital supera el saldo de la deuda (${cop(available)}).`);
      if (existing) await S.db.doc("payments/" + existing.id).set(payment);
      else await S.db.doc("payments/" + recordId).set(payment);
    } else {
      if (!v.cat) throw Error("Agrega una categoría antes de registrar este gasto.");
      const expense = { date: v.date, cat: v.cat, amount, note: v.note.trim() };
      if (existing) await S.db.doc("expenses/" + existing.id).set(expense);
      else await S.db.doc("expenses/" + recordId).set(expense);
    }
  });
  if (existing) $("field-mode").disabled = true;
  // FormData omite controles deshabilitados; se conserva el tipo original al editar.
  if (existing) {
    const fixed = document.createElement("input"); fixed.type = "hidden"; fixed.name = "mode"; fixed.value = isPayment ? "debt" : "normal"; $("f").appendChild(fixed);
  }
  function preview() {
    const debtMode = $("field-mode").value === "debt";
    for (const key of ["d", "interest", "fees"]) {
      const input = $("field-" + key);
      input.hidden = !debtMode;
      input.disabled = !debtMode;
      $("f").querySelector(`label[for="field-${key}"]`).hidden = !debtMode;
      if (input.nextElementSibling?.classList.contains("field-help")) input.nextElementSibling.hidden = !debtMode;
    }
    $("field-cat").hidden = debtMode;
    $("field-cat").disabled = debtMode;
    $("f").querySelector('label[for="field-cat"]').hidden = debtMode;
    let total, capital;
    try { total = num($("field-a").value); capital = total - num($("field-interest").value) - num($("field-fees").value); }
    catch (error) { $("form-preview").hidden = false; $("form-preview").textContent = error.message; return; }
    $("form-preview").hidden = !debtMode;
    $("form-preview").textContent = debtMode
      ? `Registrarás un gasto de ${cop(total)}. Tu deuda bajará ${cop(Math.max(0, capital))}. Capital = total − intereses − cargos.${capital < 0 ? " Revisa: los intereses y cargos superan el total." : ""}`
      : "";
  }
  $("f").oninput = preview;
  $("field-mode").onchange = preview;
  preview();
}
A.quickAdd = () => {
  const existing = $("quick-actions");
  if (existing) { existing.remove(); return; }
  const menu = document.createElement("div");
  menu.id = "quick-actions";
  menu.className = "quick-action-menu";
  menu.setAttribute("role", "group");
  menu.setAttribute("aria-label", "Nuevo movimiento");
  menu.innerHTML = '<button type="button" class="quick-action income-choice" data-quick="addInc"><span aria-hidden="true">＋</span><span><strong>Ingreso</strong><small>Dinero recibido</small></span></button><button type="button" class="quick-action expense-choice" data-quick="addExp"><span aria-hidden="true">－</span><span><strong>Gasto</strong><small>Dinero pagado</small></span></button>';
  document.body.append(menu);
  menu.addEventListener("click", e => {
    const choice = e.target.closest("[data-quick]");
    if (!choice) return;
    const action = choice.dataset.quick;
    menu.remove();
    if (action === "addInc") A.addInc();
    if (action === "addExp") A.addExp();
  });
  returnFocus = document.activeElement;
};
document.addEventListener("click", e => {
  const menu = $("quick-actions");
  if (menu && !menu.contains(e.target) && !e.target.closest('[data-a="quickAdd"]')) menu.remove();
});
document.addEventListener("keydown", e => {
  if (e.key !== "Escape") return;
  const menu = $("quick-actions");
  if (menu) { menu.remove(); returnFocus?.focus(); }
});
A.addExp = () => expenseForm();
A.editExp = id => expenseForm(S.expenses.find(e => e.id === id));
A.delExp = async id => {
  const expense = S.expenses.find(e => e.id === id);
  checkOpen(expense.date);
  if (confirm("¿Eliminar este gasto?")) await S.db.doc("expenses/" + id).delete();
};
A.tab = tab => {
  S.tab = tab;
  render();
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
    <p>En <strong>+ Ingreso</strong>, indica la fecha, de dónde viene el dinero, si es ingreso propio o préstamo recibido y el valor. Si generar ese ingreso tuvo un costo, regístralo allí para que se contabilice una sola vez.</p>
    <h3>2. Registra tus gastos</h3>
    <p>En <strong>+ Gasto</strong>, elige gasto cotidiano o pago de deuda. Los gastos cotidianos llevan categoría. Si pagas una deuda, selecciona esa opción para separar capital, intereses y otros cargos.</p>
    <h3>3. Organiza tus deudas</h3>
    <p>En <strong>Deudas</strong>, agrega el capital que todavía debes al comenzar. No registres de nuevo pagos anteriores a ese saldo. Después registra cada abono desde <strong>Pagar</strong>; solo la parte de capital reduce el saldo pendiente.</p>
    <h3>4. Consulta tus resultados</h3>
    <p><strong>Resumen</strong> muestra ingresos, salidas y resultado del mes. <strong>Movimientos</strong> permite revisar y editar registros. <strong>Presupuesto</strong> permite definir límites por categoría.</p>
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
  return form(
    "Información personal",
    [{ k: "name", l: "Nombre para mostrar", t: "text", v: S.profileName || "", help: "Este nombre aparece en el perfil de NÚCLEO." }],
    async values => {
      const name = String(values.name || "").trim().replace(/\\s+/g, " ");
      if (name.length < 2) throw Error("Escribe un nombre de al menos 2 caracteres.");
      if (name.length > 80) throw Error("El nombre no puede superar 80 caracteres.");
      const { error } = await client.auth.updateUser({ data: { full_name: name } });
      if (error) throw error;
      S.profileName = name;
      render();
    },
    "Información personal actualizada"
  );
};
A.settings = () => {
  const f = $("f");
  f.classList.remove("help-panel", "category-panel", "report-panel");
  const groups = [
    { title: "ORGANIZACIÓN FINANCIERA", rows: [
      ["reporte", "▤", "Resumen de intereses y categorías", "Consulta el comportamiento de tus movimientos"],
      ["cats", "▦", "Categorías de gastos", "Organiza y personaliza tus categorías"],
      ["budget", "◫", "Presupuesto por categoría", "Establece límites para tus gastos"],
    ]},
    { title: "DATOS Y RESPALDO", rows: [
      ["bk", "↓", "Guardar copia de seguridad", "Descarga una copia de tus registros"],
      ["rs", "↑", "Restaurar copia", "Recupera datos desde un archivo de respaldo"],
      ["refresh", "↻", "Actualizar datos", "Sincroniza la información de tu cuenta"],
    ]},
    { title: "AYUDA Y CUENTA", rows: [
      ["profileEdit", "●", "Información personal", "Consulta y actualiza tu nombre"],
      ["help", "?", "Centro de ayuda", "Consulta cómo funciona cada módulo"],
      ...(S.isAdmin ? [["admin", "⌘", "Administración", "Herramientas de administración"]] : []),
      ["out", "↪", "Cerrar sesión", "Salir de tu cuenta en este dispositivo"],
    ]},
  ];
  f.classList.add("settings-panel");
  f.dataset.dirty = "0";
  f.onsubmit = e => e.preventDefault();
  f.oninput = null;
  f.innerHTML = `
    <header class="settings-head">
      <div><span class="settings-kicker">NÚCLEO FINANZAS</span><h2>Configuración</h2><p>Personaliza tu espacio y administra tu cuenta.</p></div>
      <button type="button" id="x" class="settings-close" aria-label="Cerrar configuración">×</button>
    </header>
    <div class="settings-account"><span class="settings-avatar" aria-hidden="true">◉</span><span><strong>${esc(S.profileName || "Tu cuenta")}</strong><small>${esc(S.email || "Sesión activa")}</small></span><span class="settings-account-status">Activa</span></div>
    <section class="settings-group"><h3>PERSONALIZACIÓN</h3><div class="theme-choices" role="group" aria-label="Apariencia">
      <button type="button" data-theme-choice="auto" aria-pressed="${(localStorage.getItem(THEME_KEY) || "auto") === "auto"}">Automático</button>
      <button type="button" data-theme-choice="light" aria-pressed="${localStorage.getItem(THEME_KEY) === "light"}">Claro</button>
      <button type="button" data-theme-choice="dark" aria-pressed="${localStorage.getItem(THEME_KEY) === "dark"}">Oscuro</button>
    </div></section>
    ${groups.map(group => `<section class="settings-group"><h3>${group.title}</h3><div class="settings-options">${group.rows.map(([a, icon, title, desc]) => `<button type="button" class="settings-option ${a === "out" ? "settings-logout" : ""}" data-set="${a}"><span class="settings-option-icon" aria-hidden="true">${icon}</span><span class="settings-option-copy"><strong>${title}</strong><small>${desc}</small></span><span class="settings-chevron" aria-hidden="true">›</span></button>`).join("")}</div></section>`).join("")}
    <footer class="settings-foot">Valores en pesos colombianos (COP) · ${nucleoVersionLabel()}</footer>`;
  openModal();
  $("x").onclick = () => closeForm(true);
  f.onclick = async (e) => {
    const themeButton = e.target.closest("[data-theme-choice]");
    if (themeButton) {
      localStorage.setItem(THEME_KEY, themeButton.dataset.themeChoice);
      applyTheme();
      render();
      A.settings();
      return;
    }
    const b = e.target.closest("[data-set]");
    if (!b) return;
    const action = b.dataset.set;
    const keepsModalOpen = ["reporte", "cats", "budget", "help", "admin", "profileEdit"].includes(action);
    if (!keepsModalOpen) closeModal();
    try {
      await A[action]();
    } catch (er) {
      alert(er.message || "No se pudo completar la acción");
    }
  };
};


(function enableSheetSwipe() {
  const modal = $("m"), sheet = $("f");
  let startY = 0, dy = 0, tracking = false;
  const HEAD = ".form-header, .settings-head, .help-head, .category-head, .report-head";
  sheet.addEventListener("touchstart", e => {
    if (!modal.classList.contains("o") || e.touches.length !== 1) return;
    const onHead = !!e.target.closest(HEAD);
    if (!onHead && sheet.scrollTop > 0) return;
    if (!onHead && e.target.closest("input, select, textarea, button")) return;
    startY = e.touches[0].clientY; dy = 0; tracking = true;
  }, { passive: true });
  sheet.addEventListener("touchmove", e => {
    if (!tracking) return;
    dy = e.touches[0].clientY - startY;
    if (dy <= 0) { sheet.style.transform = ""; return; }
    sheet.classList.add("dragging");
    sheet.style.transform = `translateY(${dy}px)`;
  }, { passive: true });
  const end = () => {
    if (!tracking) return;
    tracking = false;
    sheet.classList.remove("dragging");
    const close = dy > 110;
    sheet.style.transform = "";
    dy = 0;
    if (close) closeForm();
  };
  sheet.addEventListener("touchend", end);
  sheet.addEventListener("touchcancel", end);
})();
