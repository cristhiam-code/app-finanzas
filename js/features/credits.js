// Créditos: interfaz y reglas de aplicación; las escrituras siempre son RPC transaccionales.
globalThis.CreditModule = (() => {
  const MODES = {
    balance: {
      label: "Interés sobre saldo",
      description: "El interés de cada período se calcula sobre el capital que queda después de los abonos anteriores.",
    },
    fixed_period: {
      label: "Interés fijo por período",
      description: "Se cobra el mismo interés en cada período; el capital se amortiza en cuotas iguales, con ajuste final por pesos.",
    },
    fixed_installment: {
      label: "Cuota fija (capital + intereses)",
      description: "El pago periódico se mantiene estable; al comienzo incluye más interés y al final más capital.",
    },
    single_due: {
      label: "Pago único al vencimiento",
      description: "Capital e intereses se pagan juntos en una sola fecha. El interés puede ser simple o compuesto.",
    },
  };
  const FREQUENCIES = {
    monthly: "Mensual",
    biweekly: "Cada 15 días",
    weekly: "Semanal",
    once: "Pago único",
  };
  const STATUS = {
    pending: "Pendiente",
    partial: "Parcial",
    paid: "Pagada",
    overdue: "Vencida",
  };

  function normalizeData(data) {
    const contracts = data.contracts.map(row => ({
      id: row.id,
      direction: row.direction,
      sourceLegacyDebtId: row.source_legacy_debt_id || null,
      name: row.name,
      principal: Number(row.principal),
      interestMode: row.interest_mode,
      frequency: row.frequency,
      startDate: row.start_date,
      firstDueDate: row.first_due_date,
      installmentCount: Number(row.installment_count),
      rate: Number(row.rate),
      rateUnit: row.rate_unit,
      fixedInterestAmount: Number(row.fixed_interest_amount),
      feePerInstallment: Number(row.fee_per_installment),
      singleInterestMode: row.single_interest_mode,
      interestStatus: row.interest_status === "confirmed" ? "confirmed" : "estimated",
      interestEvidence: String(row.interest_evidence || ""),
      originatedCash: row.originated_cash,
      status: row.status,
      scheduleVersion: Number(row.schedule_version),
    }));
    const installments = data.installments.map(row => ({
      id: row.id,
      creditId: row.credit_id,
      installmentNo: Number(row.installment_no),
      dueDate: row.due_date,
      openingBalance: Number(row.opening_balance),
      principalDue: Number(row.principal_due),
      interestDue: Number(row.interest_due),
      feesDue: Number(row.fees_due),
      totalDue: Number(row.total_due),
      scheduleVersion: Number(row.schedule_version),
      isCurrent: row.is_current,
    }));
    const transactions = data.transactions.map(row => ({
      id: row.id,
      creditId: row.credit_id,
      transactionType: row.transaction_type,
      date: row.transaction_date,
      createdAt: row.created_at || "",
      amount: Number(row.amount),
      principalAmount: Number(row.principal_amount),
      interestAmount: Number(row.interest_amount),
      feesAmount: Number(row.fees_amount),
      cashDirection: row.cash_direction,
      allocationMode: row.allocation_mode,
      isAdvance: row.is_advance,
      isVoided: !!row.is_voided,
      voidReason: row.void_reason || "",
    }));
    const allocations = data.allocations.map(row => ({
      id: row.id,
      creditId: row.credit_id,
      transactionId: row.transaction_id,
      installmentId: row.installment_id,
      allocationType: row.allocation_type,
      principal: Number(row.principal_amount),
      interest: Number(row.interest_amount),
      fees: Number(row.fees_amount),
    }));
    S.creditContracts = contracts;
    S.creditInstallments = installments;
    S.creditTransactions = transactions;
    S.creditAllocations = allocations;
    S.creditReady = true;
    S.creditError = "";
    return { contracts, installments, transactions, allocations };
  }

  function networkFailure(error) {
    return error instanceof TypeError || /failed to fetch|fetch failed|network request|networkerror|offline|load failed/i.test(error?.message || "");
  }

  async function load({ quiet = false } = {}) {
    if (!S.db) throw Error("No hay una sesión activa para cargar créditos.");
    if (!navigator.onLine) {
      S.creditReady = true;
      S.creditError = "Los créditos requieren conexión. Tus datos offline de ingresos y gastos siguen disponibles.";
      return false;
    }
    try {
      normalizeData(await S.db.credits.refresh());
      if (typeof scheduleRender === "function") scheduleRender();
      return true;
    } catch (error) {
      if (["PGRST205", "PGRST202", "42P01"].includes(error.code)) {
        S.creditReady = true;
        S.creditError = "El esquema de créditos todavía no está habilitado en esta base de datos. Se requiere aplicar la migración antes de usar este módulo.";
        console.warn("El módulo de créditos requiere su esquema de base de datos:", error.message);
        if (typeof scheduleRender === "function") scheduleRender();
        return false;
      }
      if (networkFailure(error)) {
        S.creditReady = true;
        S.creditError = "No se pudieron actualizar los créditos. Conéctate y vuelve a intentar; no se guardan créditos sin conexión.";
        console.warn("No se pudieron cargar los créditos:", error);
        if (typeof scheduleRender === "function") scheduleRender();
        return false;
      }
      S.creditReady = true;
      S.creditError = error.message || "No se pudieron cargar los créditos.";
      console.error("Error al cargar los créditos:", error);
      if (!quiet) throw error;
      if (typeof scheduleRender === "function") scheduleRender();
      return false;
    }
  }

  function asNumber(value, label) {
    const number = Number(String(value || "").trim().replace(",", "."));
    if (!Number.isFinite(number) || number < 0) throw Error(`${label} debe ser un número válido.`);
    return number;
  }

  function enteredExtra(formNode) {
    try { return num(formNode.querySelector('[name="extra_principal"]')?.value); }
    catch { return 0; }
  }

  function buildContract(values, id) {
    const interestMode = values.mode;
    const frequency = interestMode === "single_due" ? "once" : values.frequency;
    const rate = asNumber(values.rate, "La tasa") / 100;
    return {
      id,
      direction: values.direction,
      name: String(values.name || "").trim(),
      principal: num(values.principal),
      interestMode,
      frequency,
      startDate: values.start_date,
      firstDueDate: values.first_due_date,
      installmentCount: interestMode === "single_due" ? 1 : Number(values.installment_count),
      rate,
      rateUnit: values.rate_unit,
      fixedInterestAmount: num(values.fixed_interest_amount),
      feePerInstallment: num(values.fee_per_installment),
      singleInterestMode: values.single_interest_mode || "simple",
    };
  }

  function schedulePayload(rows) {
    return rows.map(row => ({
      installment_no: row.installmentNo,
      due_date: row.dueDate,
      opening_balance: row.openingBalance,
      principal_due: row.principalDue,
      interest_due: row.interestDue,
      fees_due: row.feesDue,
      total_due: row.totalDue,
    }));
  }

  function idempotencyFor(state, payload) {
    const fingerprint = JSON.stringify(payload);
    if (state.fingerprint !== fingerprint) {
      state.fingerprint = fingerprint;
      state.key = crypto.randomUUID();
    }
    return state.key;
  }

  function previewTable(rows) {
    const shown = rows.length > 7 ? [...rows.slice(0, 6), rows.at(-1)] : rows;
    const body = shown.map(row => `<tr><td>${row.installmentNo}</td><td>${esc(shortDate(row.dueDate))}</td><td>${cop(row.principalDue)}</td><td>${cop(row.interestDue)}</td><td>${cop(row.feesDue)}</td><td>${cop(row.totalDue)}</td></tr>`).join("");
    const total = rows.reduce((sum, row) => sum + row.totalDue, 0);
    return `<div class="credit-preview-summary"><strong>${rows.length} ${rows.length === 1 ? "cuota" : "cuotas"}</strong><span>Capital ${cop(rows.reduce((sum, row) => sum + row.principalDue, 0))}</span><span>Intereses ${cop(rows.reduce((sum, row) => sum + row.interestDue, 0))}</span><span>Total ${cop(total)}</span></div>${rows.length > 7 ? `<p class="field-help">Se muestran las primeras 6 y la última cuota. El cronograma completo se guardará.</p>` : ""}<div class="credit-table-wrap" role="region" aria-label="Vista previa del cronograma; desplaza horizontalmente para ver todas las columnas" tabindex="0"><table class="credit-table"><thead><tr><th>#</th><th>Vence</th><th>Capital</th><th>Interés</th><th>Cargos</th><th>Cuota</th></tr></thead><tbody>${body}</tbody></table></div>`;
  }

  function setFormStatus(message, bad = false) {
    const node = $("credit-form-message");
    if (!node) return;
    node.textContent = message;
    node.classList.toggle("bad", bad);
  }

  function openCreate() {
    const idempotency = {};
    const creditId = crypto.randomUUID();
    const formNode = $("f");
    formNode.classList.remove("settings-panel", "help-panel", "category-panel", "report-panel");
    formNode.classList.add("credit-form");
    formNode.dataset.dirty = "0";
    formNode.onclick = null;
    formNode.oninput = null;
    formNode.onsubmit = null;
    returnFocus = document.activeElement;
    formNode.innerHTML = `
      <div class="form-header"><div><span class="settings-kicker">NUEVO COMPROMISO</span><h2>Crear crédito</h2></div><button type="button" class="form-close" data-credit-close aria-label="Cerrar formulario">×</button></div>
      <div class="credit-form-scroll">
        <label for="credit-direction">Tipo de crédito</label>
        <select id="credit-direction" name="direction"><option value="payable">Por pagar · recibo dinero y lo devolveré</option><option value="receivable">Por cobrar · presto dinero y me lo devolverán</option></select>
        <label for="credit-name">Nombre o contraparte</label><input id="credit-name" name="name" type="text" maxlength="120" required placeholder="Ej. Crédito vehículo">
        <label for="credit-principal">Capital (COP)</label><input id="credit-principal" name="principal" inputmode="numeric" required placeholder="Ej. 5.000.000">
        <label for="credit-mode">Modalidad de interés</label>
        <select id="credit-mode" name="mode">${Object.entries(MODES).map(([key, mode]) => `<option value="${key}">${mode.label}</option>`).join("")}</select>
        <p id="credit-mode-help" class="field-help">${MODES.balance.description}</p>
        <div id="credit-frequency-wrap"><label for="credit-frequency">Periodicidad</label><select id="credit-frequency" name="frequency"><option value="monthly">Mensual</option><option value="biweekly">Cada 15 días</option><option value="weekly">Semanal</option></select></div>
        <label for="credit-start">Fecha de entrega del dinero</label><input id="credit-start" name="start_date" type="date" value="${today()}" required>
        <label for="credit-first-due">Primer vencimiento</label><input id="credit-first-due" name="first_due_date" type="date" required>
        <div id="credit-count-wrap"><label for="credit-count">Número de cuotas</label><input id="credit-count" name="installment_count" type="number" min="1" max="600" value="12" required></div>
        <label for="credit-interest-status">Estado del interés</label>
        <select id="credit-interest-status" name="interest_status"><option value="estimated">Estimado · calculado por NÚCLEO</option><option value="confirmed">Confirmado · tengo soporte contractual</option></select>
        <label for="credit-interest-evidence">Soporte del interés (obligatorio si confirmas)</label><input id="credit-interest-evidence" name="interest_evidence" type="text" maxlength="500" placeholder="Ej. contrato firmado, pagaré o cláusula 4">
        <p class="field-help">El cronograma es una proyección de cálculo. Solo marca confirmado si verificaste el soporte y registra su referencia; NÚCLEO no valida documentos.</p>
        <details class="credit-advanced"><summary>Opciones de interés y cargos</summary>
          <div id="credit-rate-wrap"><label for="credit-rate">Tasa efectiva (%)</label><input id="credit-rate" name="rate" inputmode="decimal" value="0" required><p class="field-help">Ingresa, por ejemplo, 18 para 18%. El cálculo convierte la tasa según el período real entre fechas.</p></div>
          <div id="credit-rate-unit-wrap"><label for="credit-rate-unit">La tasa ingresada es</label><select id="credit-rate-unit" name="rate_unit"><option value="annual_effective">Efectiva anual</option><option value="monthly_effective">Efectiva mensual</option><option value="period_effective">Efectiva por período</option></select></div>
          <div id="credit-fixed-interest-wrap" hidden><label for="credit-fixed-interest">Interés fijo en cada período (COP)</label><input id="credit-fixed-interest" name="fixed_interest_amount" inputmode="numeric" value="0"></div>
          <div id="credit-single-mode-wrap" hidden><label for="credit-single-mode">Cálculo para el pago único</label><select id="credit-single-mode" name="single_interest_mode"><option value="simple">Interés simple</option><option value="compound">Interés compuesto</option></select></div>
          <label for="credit-fees">Cargos por cuota (COP, opcional)</label><input id="credit-fees" name="fee_per_installment" inputmode="numeric" value="0">
        </details>
        <section class="credit-preview" aria-live="polite"><h3>Vista previa</h3><div id="credit-preview-content"><p>Completa las condiciones para calcular las cuotas.</p></div></section>
        <p id="credit-form-message" class="bad" role="alert"></p>
      </div>
      <div class="form-actions"><button type="button" data-credit-close>Cancelar</button><button type="submit" class="p" id="credit-save">Crear crédito</button></div>`;
    openModal();
    formNode.querySelectorAll("[data-credit-close]").forEach(button => button.onclick = closeForm);
    const preview = () => {
      const mode = $("credit-mode").value;
      $("credit-mode-help").textContent = MODES[mode].description;
      $("credit-frequency-wrap").hidden = mode === "single_due";
      $("credit-count-wrap").hidden = mode === "single_due";
      $("credit-rate-wrap").hidden = mode === "fixed_period";
      $("credit-rate-unit-wrap").hidden = mode === "fixed_period";
      $("credit-fixed-interest-wrap").hidden = mode !== "fixed_period";
      $("credit-single-mode-wrap").hidden = mode !== "single_due";
      const periodRateOption = $("credit-rate-unit").querySelector('[value="period_effective"]');
      periodRateOption.disabled = mode === "single_due";
      if (periodRateOption.disabled && $("credit-rate-unit").value === "period_effective") {
        $("credit-rate-unit").value = "annual_effective";
      }
      try {
        const values = Object.fromEntries(new FormData(formNode));
        const contract = buildContract(values, creditId);
        if (!contract.name) throw Error("Indica el nombre del crédito.");
        const rows = CreditEngine.generateSchedule(contract);
        $("credit-preview-content").innerHTML = previewTable(rows);
        setFormStatus("");
      } catch (error) {
        $("credit-preview-content").innerHTML = `<p>${esc(error.message)}</p>`;
      }
    };
    formNode.oninput = preview;
    formNode.onchange = preview;
    formNode.onsubmit = async event => {
      event.preventDefault();
      const save = $("credit-save");
      if (save.disabled) return;
      save.disabled = true;
      save.textContent = "Guardando…";
      setFormStatus("");
      try {
        const values = Object.fromEntries(new FormData(formNode));
        const contract = buildContract(values, creditId);
        if (!contract.name) throw Error("Escribe un nombre para el crédito.");
        if (typeof checkOpen === "function") checkOpen(contract.startDate);
        const rows = CreditEngine.generateSchedule(contract);
        const interestStatus = values.interest_status === "confirmed" ? "confirmed" : "estimated";
        const interestEvidence = String(values.interest_evidence || "").trim();
        if (interestStatus === "confirmed" && !interestEvidence) throw Error("Registra la referencia del soporte antes de confirmar el interés.");
        const payload = {
          credit: {
            id: contract.id,
            direction: contract.direction,
            name: contract.name,
            principal: contract.principal,
            interest_mode: contract.interestMode,
            frequency: contract.frequency,
            start_date: contract.startDate,
            first_due_date: contract.firstDueDate,
            installment_count: contract.installmentCount,
            rate: contract.rate,
            rate_unit: contract.rateUnit,
            fixed_interest_amount: contract.fixedInterestAmount,
            fee_per_installment: contract.feePerInstallment,
            single_interest_mode: contract.singleInterestMode,
            interest_status: interestStatus,
            interest_evidence: interestEvidence,
          },
          schedule: schedulePayload(rows),
          recordDisbursement: true,
        };
        payload.idempotencyKey = idempotencyFor(idempotency, payload);
        await S.db.credits.create(payload);
        await load();
        closeForm(true);
        toast("Crédito creado y cronograma guardado");
        render();
      } catch (error) {
        setFormStatus(error.message || "No se pudo guardar el crédito.", true);
      } finally {
        if ($("credit-save")) { $("credit-save").disabled = false; $("credit-save").textContent = "Crear crédito"; }
      }
    };
    preview();
  }

  function contractSchedule(creditId) {
    return S.creditInstallments
      .filter(row => row.creditId === creditId && row.isCurrent)
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.installmentNo - b.installmentNo);
  }

  function contractAllocations(creditId) {
    const installments = S.creditInstallments.filter(row => row.creditId === creditId);
    const numberById = new Map(installments.map(row => [row.id, row.installmentNo]));
    return S.creditAllocations
      .filter(row => row.creditId === creditId && row.installmentId && numberById.has(row.installmentId))
      .map(row => ({
        installmentNo: numberById.get(row.installmentId),
        principal: row.principal,
        interest: row.interest,
        fees: row.fees,
      }));
  }

  function paymentPreview(formNode) {
    const creditId = formNode.dataset.creditId;
    const schedule = contractSchedule(creditId);
    const existing = contractAllocations(creditId);
    const values = Object.fromEntries(new FormData(formNode));
    const amount = num(values.amount);
    const extra = num(values.extra_principal);
    if (!amount) throw Error("Ingresa el valor que realmente pagaste o recibiste.");
    if (extra > amount) throw Error("El abono extraordinario no puede superar el total.");
    const scheduledAmount = amount - extra;
    let payment = { allocations: [], unallocated: 0 };
    if (scheduledAmount > 0) {
      const manual = values.allocation_mode === "manual";
      const entries = manual
        ? schedule.map(row => ({
          installmentNo: row.installmentNo,
          principal: num(formNode.querySelector(`[name="alloc_${row.installmentNo}_principal"]`)?.value),
          interest: num(formNode.querySelector(`[name="alloc_${row.installmentNo}_interest"]`)?.value),
          fees: num(formNode.querySelector(`[name="alloc_${row.installmentNo}_fees"]`)?.value),
        }))
        : undefined;
      payment = CreditEngine.allocatePayment(schedule, existing, scheduledAmount, values.date, {
        method: manual ? "manual" : "automatic",
        includeFuture: values.advance === "on",
        allocations: entries,
      });
      if (payment.unallocated !== 0) throw Error(`Quedan ${cop(payment.unallocated)} sin asignar a cuotas elegibles.`);
    }
    const combined = [...existing, ...payment.allocations];
    let recastRows = null, newRows = [];
    if (extra > 0) {
      recastRows = CreditEngine.recastSchedule(
        S.creditContracts.find(credit => credit.id === creditId),
        schedule,
        combined,
        extra,
        { reductionMode: values.reduction_mode, asOfDate: values.date },
      );
      const frozenNumbers = new Set(schedule
        .filter(row => row.dueDate <= values.date || combined.some(item => Number(item.installmentNo) === row.installmentNo))
        .map(row => row.installmentNo));
      newRows = recastRows.filter(row => !frozenNumbers.has(row.installmentNo));
    }
    return { values, schedule, payment, extra, recastRows, newRows };
  }

  function manualTable(schedule, allocations, asOfDate, includeFuture, savedValues = new Map()) {
    const rows = schedule.filter(row => includeFuture || row.dueDate <= asOfDate);
    if (!rows.length) return '<p class="field-help">No hay cuotas vencidas o vigentes para asignar. Activa pago anticipado para incluir cuotas futuras.</p>';
    return `<div class="credit-table-wrap"><table class="credit-table credit-manual-table"><thead><tr><th>Cuota y vencimiento</th><th>Capital pendiente</th><th>Interés pendiente</th><th>Cargos pendientes</th></tr></thead><tbody>${rows.map(row => {
      const state = CreditEngine.installmentState(row, allocations, asOfDate || today());
      const input = (component, max) => {
        const name = `alloc_${row.installmentNo}_${component}`;
        return `<input aria-label="${component} cuota ${row.installmentNo}" name="${name}" inputmode="numeric" value="${esc(savedValues.get(name) ?? "0")}" max="${max}">`;
      };
      return `<tr><th>${row.installmentNo} · ${esc(shortDate(row.dueDate))}<small>${STATUS[state.status]}</small></th><td>${input("principal", state.remaining.principal)}</td><td>${input("interest", state.remaining.interest)}</td><td>${input("fees", state.remaining.fees)}</td></tr>`;
    }).join("")}</tbody></table></div>`;
  }

  async function openPayment(creditId) {
    if (!S.creditReady || S.creditError) await load();
    if (S.creditError) throw Error(S.creditError);
    const credit = S.creditContracts.find(row => row.id === creditId);
    if (!credit) throw Error("No encontramos ese crédito.");
    if (credit.status !== "active") throw Error("Este crédito ya está liquidado.");
    const schedule = contractSchedule(creditId);
    const allocations = contractAllocations(creditId);
    if (!schedule.length) throw Error("Este crédito no tiene cuotas activas en su cronograma.");
    const formNode = $("f");
    const paymentIdempotency = {};
    formNode.classList.remove("settings-panel", "help-panel", "category-panel", "report-panel");
    formNode.classList.add("credit-form");
    formNode.dataset.creditId = creditId;
    formNode.dataset.dirty = "0";
    formNode.onclick = null;
    formNode.oninput = null;
    formNode.onsubmit = null;
    returnFocus = document.activeElement;
    formNode.innerHTML = `
      <div class="form-header"><div><span class="settings-kicker">${credit.direction === "payable" ? "CRÉDITO POR PAGAR" : "CRÉDITO POR COBRAR"}</span><h2>Registrar pago</h2></div><button type="button" class="form-close" data-credit-close aria-label="Cerrar formulario">×</button></div>
      <div class="credit-form-scroll">
        <p class="credit-counterparty">${esc(credit.name)} · saldo de capital ${cop(currentBalance(credit))}</p>
        <label for="credit-payment-date">Fecha del movimiento</label><input id="credit-payment-date" name="date" type="date" value="${today()}" max="${today()}" required>
        <label for="credit-payment-amount">Total ${credit.direction === "payable" ? "pagado" : "recibido"} (COP)</label><input id="credit-payment-amount" name="amount" inputmode="numeric" required placeholder="Ej. 250.000">
        <label for="credit-allocation-mode">Aplicación a cuotas</label><select id="credit-allocation-mode" name="allocation_mode"><option value="automatic">Automática · cuotas vencidas más antiguas primero</option><option value="manual">Manual · elegir capital, intereses y cargos</option></select>
        <label class="credit-check-row"><input id="credit-advance" type="checkbox" name="advance"><span>Pago anticipado · permitir aplicar a cuotas futuras</span></label>
        <details class="credit-advanced" id="credit-manual-wrap"><summary>Distribuir manualmente por cuota</summary><div id="credit-manual-content">${manualTable(schedule, allocations, today(), false)}</div></details>
        <details class="credit-advanced"><summary>Abono extraordinario a capital</summary>
          <label for="credit-extra-principal">Abono extra (COP, opcional)</label><input id="credit-extra-principal" name="extra_principal" inputmode="numeric" value="0">
          <div id="credit-reduction-wrap" hidden><label for="credit-reduction-mode">¿Cómo recalcular las cuotas?</label><select id="credit-reduction-mode" name="reduction_mode"><option value="installment">Reducir el valor de las cuotas y conservar el plazo</option><option value="term">Conservar el valor aproximado de la cuota y reducir el plazo</option></select></div>
          <p class="field-help">El abono se aplica al capital. El cronograma futuro se recalcula; las cuotas con pagos ya asignados conservan su trazabilidad.</p>
        </details>
        <section class="credit-preview" aria-live="polite"><h3>Aplicación del pago</h3><div id="credit-payment-preview"><p>Ingresa el valor para revisar su aplicación.</p></div></section>
        <p id="credit-form-message" class="bad" role="alert"></p>
      </div>
      <div class="form-actions"><button type="button" data-credit-close>Cancelar</button><button type="submit" class="p" id="credit-save">Guardar pago</button></div>`;
    openModal();
    formNode.querySelectorAll("[data-credit-close]").forEach(button => button.onclick = closeForm);
    const manualInputValues = new Map();
    const updateManual = () => {
      for (const input of formNode.querySelectorAll('[name^="alloc_"]')) manualInputValues.set(input.name, input.value);
      $("credit-manual-wrap").hidden = $("credit-allocation-mode").value !== "manual";
      $("credit-reduction-wrap").hidden = enteredExtra(formNode) <= 0;
      $("credit-manual-content").innerHTML = manualTable(
        schedule,
        allocations,
        $("credit-payment-date").value || today(),
        $("credit-advance").checked,
        manualInputValues,
      );
    };
    const updatePreview = () => {
      $("credit-manual-wrap").hidden = $("credit-allocation-mode").value !== "manual";
      $("credit-reduction-wrap").hidden = enteredExtra(formNode) <= 0;
      try {
        const preview = paymentPreview(formNode);
        const parts = preview.payment.allocations.reduce((sum, row) => ({
          principal: sum.principal + row.principal,
          interest: sum.interest + row.interest,
          fees: sum.fees + row.fees,
        }), { principal: preview.extra, interest: 0, fees: 0 });
        const revised = preview.newRows.length
          ? `<p>Nuevo cronograma: ${preview.newRows.length} cuota(s), capital futuro ${cop(preview.newRows.reduce((sum, row) => sum + row.principalDue, 0))}.</p>`
          : "";
        $("credit-payment-preview").innerHTML = `<div class="credit-preview-summary"><span>Capital ${cop(parts.principal)}</span><span>Intereses ${cop(parts.interest)}</span><span>Cargos ${cop(parts.fees)}</span><strong>Total ${cop(parts.principal + parts.interest + parts.fees)}</strong></div>${revised}`;
        setFormStatus("");
      } catch (error) {
        $("credit-payment-preview").innerHTML = `<p>${esc(error.message)}</p>`;
      }
    };
    formNode.oninput = event => {
      if (event.target.name?.startsWith("alloc_")) manualInputValues.set(event.target.name, event.target.value);
      updatePreview();
    };
    formNode.onchange = event => {
      if (["credit-payment-date", "credit-advance"].includes(event.target.id)) updateManual();
      updatePreview();
    };
    formNode.onsubmit = async event => {
      event.preventDefault();
      const save = $("credit-save");
      if (save.disabled) return;
      save.disabled = true;
      save.textContent = "Guardando…";
      setFormStatus("");
      try {
        const result = paymentPreview(formNode);
        if (result.values.date > today()) throw Error("La fecha del movimiento no puede estar en el futuro.");
        if (typeof checkOpen === "function") checkOpen(result.values.date);
        const byNumber = new Map(schedule.map(row => [row.installmentNo, row.id]));
        const manualAllocations = result.values.allocation_mode === "manual"
          ? result.payment.allocations.map(row => ({
            installment_id: byNumber.get(row.installmentNo),
            principal_amount: row.principal,
            interest_amount: row.interest,
            fees_amount: row.fees,
          }))
          : [];
        const payload = {
          creditId,
          paymentDate: result.values.date,
          amount: num(result.values.amount),
          allocationMode: result.values.allocation_mode,
          manualAllocations,
          isAdvance: result.values.advance === "on",
          extraPrincipal: result.extra,
          reductionMode: result.extra ? result.values.reduction_mode : null,
          revisedInstallments: schedulePayload(result.newRows),
        };
        payload.idempotencyKey = idempotencyFor(paymentIdempotency, payload);
        await S.db.credits.recordPayment(payload);
        await load();
        closeForm(true);
        toast("Pago del crédito guardado");
        render();
      } catch (error) {
        setFormStatus(error.message || "No se pudo guardar el pago.", true);
      } finally {
        if ($("credit-save")) { $("credit-save").disabled = false; $("credit-save").textContent = "Guardar pago"; }
      }
    };
    updateManual();
    updatePreview();
  }

  async function openEditPayment(transactionId) {
    if (!S.creditReady || S.creditError) await load();
    const tx = S.creditTransactions.find(row => row.id === transactionId);
    if (!tx || tx.transactionType !== "payment" || tx.isVoided) throw Error("Este pago no está disponible para edición.");
    const credit = S.creditContracts.find(row => row.id === tx.creditId);
    if (!credit) throw Error("No encontramos el crédito asociado.");
    if (S.creditTransactions.some(row => row.creditId === tx.creditId && row.transactionType === "payment" && !row.isVoided &&
      (row.createdAt && tx.createdAt
        ? row.createdAt > tx.createdAt || (row.createdAt === tx.createdAt && row.id > tx.id)
        : row.date > tx.date || (row.date === tx.date && row.id !== tx.id)))) {
      throw Error("Para editar este pago primero debes corregir los pagos posteriores.");
    }
    const ownAllocations = S.creditAllocations.filter(row => row.transactionId === tx.id);
    if (ownAllocations.some(row => row.allocationType === "extra_principal")) {
      throw Error("Este pago contiene un abono extraordinario y requiere una corrección especializada.");
    }
    const schedule = contractSchedule(tx.creditId);
    if (!schedule.length) throw Error("No hay cronograma vigente para reconstruir la distribución.");
    const allocationByInstallment = new Map(ownAllocations.map(row => [row.installmentId, row]));
    const formNode = $("f");
    formNode.classList.remove("settings-panel", "help-panel", "category-panel", "report-panel");
    formNode.classList.add("credit-form");
    formNode.dataset.creditId = tx.creditId;
    formNode.dataset.dirty = "0";
    formNode.onclick = null;
    formNode.oninput = null;
    formNode.onsubmit = null;
    returnFocus = document.activeElement;
    formNode.innerHTML = `
      <div class="form-header"><div><span class="settings-kicker">HISTORIAL DE CRÉDITO</span><h2>Editar pago</h2></div><button type="button" class="form-close" data-credit-close aria-label="Cerrar formulario">×</button></div>
      <div class="credit-form-scroll">
        <p class="credit-counterparty">${esc(credit.name)} · el cambio conservará la trazabilidad del pago anterior.</p>
        <label for="credit-edit-date">Fecha del movimiento</label><input id="credit-edit-date" name="date" type="date" value="${esc(tx.date)}" max="${today()}" required>
        <label for="credit-edit-amount">Total ${credit.direction === "payable" ? "pagado" : "recibido"} (COP)</label><input id="credit-edit-amount" name="amount" inputmode="numeric" value="${tx.amount}" required>
        <label class="credit-check-row"><input id="credit-edit-advance" type="checkbox" ${tx.isAdvance ? "checked" : ""}><span>Pago anticipado · permitir aplicar a cuotas futuras</span></label>
        <details class="credit-advanced" open><summary>Distribuir el pago corregido por cuota</summary>
          <div class="credit-table-wrap"><table class="credit-table credit-manual-table"><thead><tr><th>Cuota y vencimiento</th><th>Capital</th><th>Intereses</th><th>Cargos</th></tr></thead><tbody>
          ${schedule.map(row => {
            const saved = allocationByInstallment.get(row.id);
            const input = (part, value) => `<input name="edit_${row.installmentNo}_${part}" aria-label="${part} cuota ${row.installmentNo}" inputmode="numeric" value="${saved ? saved[part] : 0}">`;
            return `<tr><th>${row.installmentNo} · ${esc(shortDate(row.dueDate))}</th><td>${input("principal", saved?.principal || 0)}</td><td>${input("interest", saved?.interest || 0)}</td><td>${input("fees", saved?.fees || 0)}</td></tr>`;
          }).join("")}
          </tbody></table></div>
        </details>
        <section class="credit-preview"><h3>Nuevo total</h3><div id="credit-edit-total" class="credit-preview-summary"><strong>${cop(tx.amount)}</strong></div></section>
        <p id="credit-form-message" class="bad" role="alert"></p>
      </div>
      <div class="form-actions"><button type="button" data-credit-close>Cancelar</button><button type="submit" class="p" id="credit-save">Guardar cambios</button></div>`;
    openModal();
    formNode.querySelectorAll("[data-credit-close]").forEach(button => button.onclick = closeForm);
    const updateTotal = () => {
      const values = [...formNode.querySelectorAll('[name^="edit_"]')].map(input => Math.max(0, num(input.value)));
      const total = values.reduce((sum, value) => sum + value, 0);
      $("credit-edit-total").innerHTML = `Capital + intereses + cargos <strong>${cop(total)}</strong>`;
    };
    formNode.oninput = updateTotal;
    let lastSubmissionFingerprint = "";
    let lastIdempotencyKey = "";
    formNode.onsubmit = async event => {
      event.preventDefault();
      const save = $("credit-save");
      if (save.disabled) return;
      save.disabled = true;
      save.textContent = "Guardando…";
      setFormStatus("");
      try {
        const paymentDate = $("credit-edit-date").value;
        const amount = num($("credit-edit-amount").value);
        if (!paymentDate || paymentDate > today() || amount <= 0) throw Error("Revisa la fecha y el importe del pago.");
        if (typeof checkOpen === "function") checkOpen(paymentDate);
        const manualAllocations = schedule.map(row => ({
          installment_id: row.id,
          principal_amount: num(formNode.querySelector(`[name="edit_${row.installmentNo}_principal"]`).value),
          interest_amount: num(formNode.querySelector(`[name="edit_${row.installmentNo}_interest"]`).value),
          fees_amount: num(formNode.querySelector(`[name="edit_${row.installmentNo}_fees"]`).value),
        })).filter(row => row.principal_amount + row.interest_amount + row.fees_amount > 0);
        const allocated = manualAllocations.reduce((sum, row) => sum + row.principal_amount + row.interest_amount + row.fees_amount, 0);
        if (allocated !== amount) throw Error(`La distribución debe sumar exactamente ${cop(amount)}.`);
        const isAdvance = $("credit-edit-advance").checked;
        const requestFingerprint = JSON.stringify({ paymentDate, amount, manualAllocations, isAdvance });
        if (requestFingerprint !== lastSubmissionFingerprint) {
          lastSubmissionFingerprint = requestFingerprint;
          lastIdempotencyKey = crypto.randomUUID();
        }
        await S.db.credits.replacePayment({
          transactionId: tx.id,
          paymentDate,
          amount,
          manualAllocations,
          isAdvance,
          reason: "Edición del pago desde el historial de créditos",
          idempotencyKey: lastIdempotencyKey,
        });
        await load();
        closeForm(true);
        toast("Pago actualizado; el movimiento anterior quedó en la trazabilidad");
        render();
      } catch (error) {
        setFormStatus(error.message || "No se pudo editar el pago.", true);
      } finally {
        if ($("credit-save")) { $("credit-save").disabled = false; $("credit-save").textContent = "Guardar cambios"; }
      }
    };
    updateTotal();
  }

  function currentBalance(credit) {
    const paidPrincipal = S.creditTransactions
      .filter(row => row.creditId === credit.id && row.transactionType === "payment" && !row.isVoided)
      .reduce((sum, row) => sum + row.principalAmount, 0);
    return Math.max(0, credit.principal - paidPrincipal);
  }

  function creditCard(credit) {
    const schedule = contractSchedule(credit.id);
    const allocations = contractAllocations(credit.id);
    const balance = currentBalance(credit);
    const todayDate = today();
    const states = schedule.map(row => ({ row, state: CreditEngine.installmentState(row, allocations, todayDate) }));
    const next = states.find(item => item.state.remainingAmount > 0);
    const overdue = states.filter(item => item.state.status === "overdue").length;
    const oldSchedule = S.creditInstallments.filter(row => row.creditId === credit.id && !row.isCurrent).length;
    const displayed = states.length > 12 ? [...states.slice(0, 11), states.at(-1)] : states;
    const payments = S.creditTransactions.filter(row => row.creditId === credit.id && row.transactionType === "payment").sort((a, b) => b.date.localeCompare(a.date));
    const totals = payments.filter(row => !row.isVoided);
    return `<article class="panel-card credit-card">
      <div class="credit-card-head"><div><span class="credit-direction ${credit.direction}">${credit.direction === "payable" ? "Por pagar" : "Por cobrar"}</span><h3>${esc(credit.name)}</h3><p>${esc(MODES[credit.interestMode].label)} · ${esc(FREQUENCIES[credit.frequency])} · ${credit.installmentCount} ${credit.installmentCount === 1 ? "cuota" : "cuotas"}</p><p class="field-help">${credit.interestStatus === "confirmed" ? "Interés confirmado · soporte: " + esc(credit.interestEvidence) : "Interés estimado del cronograma · pendiente de verificación documental"}</p></div><div class="credit-balance"><small>Capital pendiente</small><strong>${cop(balance)}</strong></div></div>
      <div class="credit-facts"><span>Capital inicial <strong>${cop(credit.principal)}</strong></span><span>${next ? `Próximo vencimiento <strong>${esc(shortDate(next.row.dueDate))} · ${cop(next.state.remainingAmount)}</strong>` : `<strong>Sin saldo de cuotas pendientes</strong>`}</span><span>Pagos registrados <strong>${totals.length}</strong></span>${overdue ? `<span class="credit-overdue">${overdue} cuota(s) vencida(s); no se agregan intereses de mora automáticamente</span>` : ""}</div>
      <div class="credit-card-actions">${credit.status === "active" ? `<button class="p s" data-a="creditPayment" data-i="${esc(credit.id)}">Registrar pago</button>` : '<span class="tag g">Liquidado</span>'}<button class="s" type="button" data-credit-schedule="${esc(credit.id)}">Ver cuotas</button></div>
      <details class="credit-schedule" id="credit-schedule-${esc(credit.id)}"><summary>Cronograma y estado de cuotas</summary>
        ${oldSchedule ? `<p class="field-help">${oldSchedule} cuota(s) anterior(es) se conservan para el historial de recálculos.</p>` : ""}
        <div class="credit-table-wrap"><table class="credit-table"><thead><tr><th>Cuota</th><th>Vence</th><th>Estado</th><th>Capital pendiente</th><th>Interés pendiente</th><th>Total pendiente</th></tr></thead><tbody>${displayed.map(({ row, state }) => `<tr><th>${row.installmentNo}</th><td>${esc(shortDate(row.dueDate))}</td><td><span class="credit-status ${state.status}">${STATUS[state.status]}${state.status === "overdue" ? ` · ${Math.max(1, CreditEngine.daysBetween(row.dueDate, todayDate))} d` : ""}</span></td><td>${cop(state.remaining.principal)}</td><td>${cop(state.remaining.interest + state.remaining.fees)}</td><td>${cop(state.remainingAmount)}</td></tr>`).join("")}</tbody></table></div>
        ${states.length > 12 ? `<p class="field-help">Se muestran las primeras 11 y la última de ${states.length} cuotas activas.</p>` : ""}
      </details>
      <details class="credit-schedule credit-payment-history"><summary>Historial de pagos (${payments.length})</summary>
        ${payments.length ? payments.map(payment => `<div class="credit-payment-row"><div><strong>${esc(shortDate(payment.date))} · ${cop(payment.amount)}</strong><small>Capital ${cop(payment.principalAmount)} · Intereses ${cop(payment.interestAmount)} · Cargos ${cop(payment.feesAmount)}${payment.isVoided ? " · ANULADO" : ""}</small></div>${payment.isVoided ? "" : `<button class="s" type="button" data-a="creditEditPayment" data-i="${esc(payment.id)}">Editar</button>`}</div>`).join("") : "<p class=field-help>Aún no hay pagos registrados.</p>"}
      </details>
    </article>`;
  }

  function html() {
    if (!S.creditReady && !S.creditError) return `<section class="panel-card"><p role="status">Cargando créditos…</p></section>`;
    if (S.creditError) return `<section class="panel-card credit-unavailable"><h2>Créditos no disponibles</h2><p role="alert">${esc(S.creditError)}</p><button class="s" data-a="creditRefresh">Reintentar</button></section>`;
    const active = S.creditContracts.filter(row => row.status === "active");
    const settled = S.creditContracts.filter(row => row.status === "settled");
    return `<section class="panel-card"><div class="panel-heading"><div><span class="eyebrow">CRÉDITOS</span><h2>Por pagar y por cobrar</h2><p>Capital separado de intereses. Cada operación registra un único movimiento real de caja.</p></div><div class="credit-heading-actions"><button class="s" data-a="creditRefresh">Actualizar</button><button class="p" data-a="creditCreate">+ Crear crédito</button></div></div>
      <div class="credit-legend"><span>Interés recibido: ingreso financiero.</span><span>Interés pagado: gasto financiero.</span><span>Capital: solo cambia el saldo y el flujo de caja.</span></div>
      ${active.length ? active.map(creditCard).join("") : `<div class="empty-state"><h3>Aún no tienes créditos activos</h3><p>Crea un crédito por pagar o registra un préstamo que hayas entregado.</p></div>`}
      ${settled.length ? `<details class="panel-card credit-closed"><summary>Créditos liquidados (${settled.length})</summary>${settled.map(creditCard).join("")}</details>` : ""}
    </section>`;
  }


  function reminders() {
    if (!S.creditReady || S.creditError) return [];
    const asOfDate = today();
    const contracts = S.creditContracts.filter(contract => contract.status === "active");
    const rows = [];
    for (const contract of contracts) {
      const schedule = contractSchedule(contract.id);
      const allocations = contractAllocations(contract.id);
      for (const installment of schedule) {
        const state = CreditEngine.installmentState(installment, allocations, asOfDate);
        if (!state.remainingAmount) continue;
        const diff = CreditEngine.daysBetween(asOfDate, installment.dueDate);
        if (diff > 7) continue;
        rows.push({
          id: contract.id,
          kind: "credit",
          direction: contract.direction,
          name: contract.name,
          amount: state.remainingAmount,
          diff,
          interestLabel: contract.interestStatus === "confirmed"
            ? "Interés confirmado · soporte registrado"
            : "Interés estimado · pendiente de verificación",
          installmentNo: installment.installmentNo,
        });
      }
    }
    return rows.sort((a, b) => a.diff - b.diff || a.name.localeCompare(b.name));
  }

  return Object.freeze({ load, normalizeData, openCreate, openPayment, openEditPayment, reminders, html });
})();

A.creditCreate = () => CreditModule.openCreate();
A.creditPayment = id => CreditModule.openPayment(id);
A.creditRefresh = async () => {
  await CreditModule.load();
  render();
};

A.creditEditPayment = id => CreditModule.openEditPayment(id);
