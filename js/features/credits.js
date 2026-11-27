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
      originatedCash: row.originated_cash,
      sourceLegacyDebtId: row.source_legacy_debt_id || null,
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
      amount: Number(row.amount),
      principalAmount: Number(row.principal_amount),
      interestAmount: Number(row.interest_amount),
      feesAmount: Number(row.fees_amount),
      cashDirection: row.cash_direction,
      allocationMode: row.allocation_mode,
      isAdvance: row.is_advance,
      isVoided: row.is_voided === true,
      voidedAt: row.voided_at || null,
      voidReason: row.void_reason || null,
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
    const reconciliation = summary(typeof mk === "function" ? mk() : today().slice(0, 7));
    S.creditReconciliationIssues = reconciliation.reconciliationIssues;
    S.creditIntegrityError = reconciliation.reconciliationIssues.join(" ");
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
    const renderRows = items => items.map(row => `<tr><td>${row.installmentNo}</td><td>${esc(shortDate(row.dueDate))}</td><td>${cop(row.principalDue)}</td><td>${cop(row.interestDue)}</td><td>${cop(row.feesDue)}</td><td>${cop(row.totalDue)}</td></tr>`).join("");
    const table = items => `<div class="credit-table-wrap"><table class="credit-table"><thead><tr><th>#</th><th>Vence</th><th>Capital</th><th>Interés</th><th>Cargos</th><th>Cuota</th></tr></thead><tbody>${renderRows(items)}</tbody></table></div>`;
    const total = rows.reduce((sum, row) => sum + row.totalDue, 0);
    const summary = `<div class="credit-preview-summary"><strong>${rows.length} ${rows.length === 1 ? "cuota" : "cuotas"}</strong><span>Capital ${cop(rows.reduce((sum, row) => sum + row.principalDue, 0))}</span><span>Intereses ${cop(rows.reduce((sum, row) => sum + row.interestDue, 0))}</span><span>Total ${cop(total)}</span></div>`;
    if (rows.length <= 7) return summary + table(rows);
    return summary + `<p class="field-help">Vista resumida: primeras 6 cuotas y la última. Puedes consultar el calendario completo antes de crear el crédito.</p>` + table(shown) + `<details class="credit-full-schedule"><summary>Ver las ${rows.length} cuotas completas</summary>${table(rows)}</details>`;
  }

  function setFormStatus(message, bad = false) {
    const node = $("credit-form-message");
    if (!node) return;
    node.textContent = message;
    node.classList.toggle("bad", bad);
  }

  function legacyMigrationEligibility(debt, computed) {
    if (!debt || !computed) return { eligible: false, reason: "No encontramos el saldo calculado de esta deuda." };
    if (debt.kind && debt.kind !== "loan") return { eligible: false, reason: "Solo se trasladan préstamos tradicionales, no tarjetas ni otras obligaciones." };
    if (debt.balanceType !== "principal_only") return { eligible: false, reason: "Solo se pueden trasladar deudas cuyo saldo pendiente esté confirmado como capital. Los saldos consolidados o desconocidos requieren un modelo distinto." };
    if (computed.balanceProvisional || Number(computed.unclassifiedPaymentCount || 0) > 0) return { eligible: false, reason: "Hay pagos históricos sin desglose o un saldo provisional. Primero debe conciliarse el historial." };
    if (debt.interestStatus !== "none" || Number(debt.monthlyInterest || 0) > 0 || Number(debt.interestRate || 0) > 0)
      return { eligible: false, reason: "Este traslado solo admite préstamos sin intereses ni cargos periódicos. Las deudas con intereses requieren otro modelo de cronograma." };
    if (!computed.act || Number(computed.bal) <= 0) return { eligible: false, reason: "La deuda no tiene un saldo pendiente para trasladar." };
    return { eligible: true, balance: Number(computed.bal) };
  }

  function openCreate(legacyDebtId = null) {
    const idempotency = {};
    const creditId = crypto.randomUUID();
    const migrationDebt = legacyDebtId ? (S.debts || []).find(row => row.id === legacyDebtId) : null;
    const migrationCalc = migrationDebt && typeof calc === "function" ? calc().find(row => row.id === legacyDebtId) : null;
    const migrationCheck = legacyDebtId ? legacyMigrationEligibility(migrationDebt, migrationCalc) : { eligible: true };
    if (legacyDebtId && !migrationCheck.eligible) throw Error(migrationCheck.reason);
    const formNode = $("f");
    formNode.classList.remove("settings-panel", "help-panel", "category-panel", "report-panel");
    formNode.classList.add("credit-form");
    formNode.dataset.dirty = "0";
    formNode.onclick = null;
    formNode.oninput = null;
    formNode.onsubmit = null;
    returnFocus = document.activeElement;
    formNode.innerHTML = `
      <div class="form-header"><div><span class="settings-kicker">${migrationDebt ? 'TRASLADO CONTROLADO' : 'NUEVO COMPROMISO'}</span><h2>${migrationDebt ? 'Trasladar deuda existente' : 'Crear crédito'}</h2></div><button type="button" class="form-close" data-credit-close aria-label="Cerrar formulario">×</button></div>
      <div class="credit-form-scroll">
        <label for="credit-direction">Tipo de crédito</label>
        ${migrationDebt ? '<input type="hidden" name="direction" value="payable"><p class="field-help">Traslado de una deuda existente · no se registra un nuevo desembolso.</p>' : '<select id="credit-direction" name="direction"><option value="payable">Por pagar · recibo dinero y lo devolveré</option><option value="receivable">Por cobrar · presto dinero y me lo devolverán</option></select><p class="field-help">Este formulario registra una operación nueva y crea su movimiento de desembolso en caja. No lo uses para volver a registrar una deuda que ya aparece en “Deudas”: ese traslado requiere un proceso separado para conservar el historial y evitar duplicados.</p>'}
        <label for="credit-name">Nombre o contraparte</label><input id="credit-name" name="name" type="text" maxlength="120" required value="${migrationDebt ? esc(migrationDebt.name || '') : ''}" placeholder="Ej. Crédito vehículo">
        <label for="credit-principal">${migrationDebt ? 'Saldo de capital pendiente confirmado (COP)' : 'Capital (COP)'}</label><input id="credit-principal" name="principal" inputmode="numeric" required ${migrationDebt ? `readonly value="${migrationCheck.balance}"` : 'placeholder="Ej. 5.000.000"'}>
        <label for="credit-mode">Modalidad de interés</label>
        <select id="credit-mode" name="mode">${Object.entries(MODES).map(([key, mode]) => `<option value="${key}">${mode.label}</option>`).join("")}</select>
        <p id="credit-mode-help" class="field-help">${MODES.balance.description}</p>
        <div id="credit-frequency-wrap"><label for="credit-frequency">Periodicidad</label><select id="credit-frequency" name="frequency"><option value="monthly">Mensual</option><option value="biweekly">Cada 15 días</option><option value="weekly">Semanal</option></select></div>
        <label for="credit-start">${migrationDebt ? 'Fecha de traslado' : 'Fecha de entrega del dinero'}</label><input id="credit-start" name="start_date" type="date" value="${today()}" required>
        <label for="credit-first-due">Primer vencimiento</label><input id="credit-first-due" name="first_due_date" type="date" required>
        <div id="credit-count-wrap"><label for="credit-count">Número de cuotas</label><input id="credit-count" name="installment_count" type="number" min="1" max="600" value="12" required></div>
        <details class="credit-advanced"><summary>Opciones de interés y cargos</summary>
          <div id="credit-rate-wrap"><label for="credit-rate">Tasa efectiva (%)</label><input id="credit-rate" name="rate" inputmode="decimal" value="0" required><p class="field-help">Ingresa, por ejemplo, 18 para 18%. El cálculo convierte la tasa según el período real entre fechas.</p></div>
          <div id="credit-rate-unit-wrap"><label for="credit-rate-unit">La tasa ingresada es</label><select id="credit-rate-unit" name="rate_unit"><option value="annual_effective">Efectiva anual</option><option value="monthly_effective">Efectiva mensual</option><option value="period_effective">Efectiva por período</option></select></div>
          <div id="credit-fixed-interest-wrap" hidden><label for="credit-fixed-interest">Interés fijo en cada período (COP)</label><input id="credit-fixed-interest" name="fixed_interest_amount" inputmode="numeric" value="0"></div>
          <div id="credit-single-mode-wrap" hidden><label for="credit-single-mode">Cálculo para el pago único</label><select id="credit-single-mode" name="single_interest_mode"><option value="simple">Interés simple</option><option value="compound">Interés compuesto</option></select></div>
          <label for="credit-fees">Cargos por cuota (COP, opcional)</label><input id="credit-fees" name="fee_per_installment" inputmode="numeric" value="0">
        </details>
        ${migrationDebt ? '<label class="credit-migration-confirm"><input type="checkbox" name="confirm_balance" required> Confirmo que el saldo pendiente corresponde a capital real, que las condiciones de intereses están verificadas y que este nuevo cronograma refleja lo acordado con el acreedor.</label><p class="notice">El historial anterior se conserva sin modificaciones. Los pagos nuevos se registrarán únicamente en el crédito trasladado. No se generará ingreso ni desembolso en caja.</p>' : ''}
        <section class="credit-preview" aria-live="polite"><h3>Vista previa</h3><div id="credit-preview-content"><p>Completa las condiciones para calcular las cuotas.</p></div></section>
        <p id="credit-form-message" class="bad" role="alert"></p>
      </div>
      <div class="form-actions"><button type="button" data-credit-close>Cancelar</button><button type="submit" class="p" id="credit-save">${migrationDebt ? 'Trasladar deuda' : 'Crear crédito'}</button></div>`;
    openModal();
    formNode.querySelectorAll("[data-credit-close]").forEach(button => button.onclick = closeForm);
    const preview = () => {
      const mode = $("credit-mode").value;
      $("credit-mode-help").textContent = MODES[mode].description;
      if (migrationDebt && migrationDebt.interestStatus === "none") {
        $("credit-rate").value = "0";
        $("credit-rate").disabled = true;
      }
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
          },
          schedule: schedulePayload(rows),
          recordDisbursement: !migrationDebt,
        };
        if (migrationDebt) {
          if (!values.confirm_balance) throw Error("Debes confirmar el saldo y las condiciones antes de trasladar la deuda.");
          payload.credit.source_legacy_debt_id = migrationDebt.id;
        }
        payload.idempotencyKey = idempotencyFor(idempotency, payload);
        if (migrationDebt) {
          await S.db.credits.migrateLegacyDebt({ legacyDebtId: migrationDebt.id, ...payload });
          await S.db.refresh();
          await load();
        } else {
          await S.db.credits.create(payload);
          await load();
        }
        closeForm(true);
        toast(migrationDebt ? "Deuda trasladada; el historial anterior se conservó." : "Crédito creado y cronograma guardado");
        render();
      } catch (error) {
        setFormStatus(error.message || "No se pudo guardar el crédito.", true);
      } finally {
        if ($("credit-save")) { $("credit-save").disabled = false; $("credit-save").textContent = migrationDebt ? "Trasladar deuda" : "Crear crédito"; }
      }
    };
    preview();
  }

  function openMigration() {
    const calculated = typeof calc === "function" ? calc() : [];
    const candidates = (S.debts || []).map(debt => ({
      debt, check: legacyMigrationEligibility(debt, calculated.find(row => row.id === debt.id))
    })).filter(item => item.check.eligible);
    const formNode = $("f");
    formNode.classList.remove("settings-panel", "help-panel", "category-panel", "report-panel");
    formNode.classList.add("credit-form");
    formNode.dataset.dirty = "0";
    formNode.onclick = null; formNode.oninput = null; formNode.onsubmit = null;
    returnFocus = document.activeElement;
    formNode.innerHTML = `
      <div class="form-header"><div><span class="settings-kicker">INTEGRIDAD FINANCIERA</span><h2>Trasladar deuda existente</h2></div><button type="button" class="form-close" data-migration-close aria-label="Cerrar formulario">×</button></div>
      <div class="credit-form-scroll">
        <p>Este proceso conserva los pagos históricos, evita duplicar la obligación y no registra un ingreso nuevo en caja. Solo se habilitan deudas con saldo de capital conciliado y condiciones compatibles.</p>
        ${candidates.length ? `<label for="legacy-debt-select">Deuda que deseas trasladar</label><select id="legacy-debt-select">${candidates.map(({debt,check}) => `<option value="${esc(debt.id)}">${esc(debt.name || 'Deuda sin nombre')} · ${cop(check.balance)}</option>`).join('')}</select>` : '<p class="notice">No hay deudas que cumplan las condiciones para un traslado seguro. Primero concilia los pagos históricos y confirma que el saldo sea solo capital, no consolidado ni desconocido.</p>'}
        <p class="field-help">Las tarjetas rotativas, los saldos consolidados, los pagos sin desglose y las condiciones de interés desconocidas permanecen en el módulo tradicional hasta contar con un modelo compatible.</p>
        <p id="migration-message" role="alert"></p>
      </div>
      <div class="form-actions"><button type="button" data-migration-close>Cancelar</button>${candidates.length ? '<button type="button" class="p" id="migration-continue">Continuar</button>' : ''}</div>`;
    openModal();
    formNode.querySelectorAll("[data-migration-close]").forEach(button => button.onclick = closeForm);
    const next = $("migration-continue");
    if (next) next.onclick = () => {
      const id = $("legacy-debt-select").value;
      closeForm(true);
      openCreate(id);
    };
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
        <p class="field-help">El pago queda como movimiento protegido y no se puede editar ni eliminar desde aquí. Verifica fecha, monto y distribución antes de guardarlo.</p>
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

  function openReversePayment(transactionId) {
    const transaction = S.creditTransactions.find(row => row.id === transactionId);
    if (!transaction || transaction.transactionType !== "payment") throw Error("No encontramos ese pago.");
    if (transaction.isVoided) throw Error("Este pago ya fue anulado.");
    if (typeof checkOpen === "function") checkOpen(transaction.date);
    const credit = S.creditContracts.find(row => row.id === transaction.creditId);
    if (!credit) throw Error("No encontramos el crédito asociado al pago.");
    const formNode = $("f");
    formNode.classList.remove("settings-panel", "help-panel", "category-panel", "report-panel");
    formNode.classList.add("credit-form");
    formNode.dataset.dirty = "0";
    formNode.onclick = null; formNode.oninput = null; formNode.onsubmit = null;
    returnFocus = document.activeElement;
    formNode.innerHTML = `
      <div class="form-header"><div><span class="settings-kicker">CONTROL DE MOVIMIENTOS</span><h2>Anular pago registrado</h2></div><button type="button" class="form-close" data-reverse-close aria-label="Cerrar formulario">×</button></div>
      <div class="credit-form-scroll">
        <p>Vas a revertir un pago de <strong>${cop(transaction.amount)}</strong> del crédito <strong>${esc(credit.name)}</strong>, registrado el ${esc(shortDate(transaction.date))}.</p>
        <p class="notice">La anulación no borra el registro original: conserva el motivo, revierte sus asignaciones y recalcula el saldo y el flujo de caja. Esta acción no se puede deshacer desde el formulario.</p>
        <label for="credit-reverse-reason">Motivo de la anulación</label><textarea id="credit-reverse-reason" name="reason" rows="3" maxlength="500" required placeholder="Explica por qué debe revertirse este pago"></textarea>
        <p id="credit-form-message" class="bad" role="alert"></p>
      </div>
      <div class="form-actions"><button type="button" data-reverse-close>Cancelar</button><button type="submit" class="p" id="credit-save">Confirmar anulación</button></div>`;
    openModal();
    formNode.querySelectorAll("[data-reverse-close]").forEach(button => button.onclick = closeForm);
    formNode.onsubmit = async event => {
      event.preventDefault();
      const save = $("credit-save");
      if (save.disabled) return;
      save.disabled = true;
      save.textContent = "Anulando…";
      setFormStatus("");
      try {
        if (typeof checkOpen === "function") checkOpen(transaction.date);
        const reason = String(new FormData(formNode).get("reason") || "").trim();
        if (reason.length < 5) throw Error("Explica el motivo con al menos 5 caracteres.");
        await S.db.credits.reversePayment({
          transactionId,
          reason,
          idempotencyKey: crypto.randomUUID(),
        });
        await load();
        closeForm(true);
        toast("Pago anulado; el historial se conservó.");
        render();
      } catch (error) {
        setFormStatus(error.message || "No se pudo anular el pago.", true);
      } finally {
        if ($("credit-save")) { $("credit-save").disabled = false; $("credit-save").textContent = "Confirmar anulación"; }
      }
    };
  }

  function currentBalance(credit) {
    const paidPrincipal = S.creditTransactions
      .filter(row => row.creditId === credit.id && row.transactionType === "payment" && !row.isVoided)
      .reduce((sum, row) => sum + row.principalAmount, 0);
    return Math.max(0, credit.principal - paidPrincipal);
  }

  function legacyMigrationEligibility(debt, balance) {
    const reject = reason => ({ eligible: false, reason });
    if (!debt || !balance) return reject("No se pudo verificar la deuda tradicional.");
    if (debt.linkedCreditId) return reject("Esta deuda ya está vinculada a un crédito.");
    if (debt.kind !== "loan") return reject("Solo se pueden trasladar préstamos tradicionales, no tarjetas de crédito.");
    if (debt.balanceType !== "principal_only") return reject("El saldo debe representar únicamente capital.");
    if (debt.interestStatus !== "none" || Number(debt.interestRate || 0) > 0 || Number(debt.monthlyInterest || 0) > 0) {
      return reject("La deuda debe tener intereses confirmados como inexistentes para trasladarla sin alterar su composición.");
    }
    if (balance.act !== true || !Number.isSafeInteger(Number(balance.bal)) || Number(balance.bal) <= 0) {
      return reject("La deuda debe estar activa y tener un saldo positivo confirmado.");
    }
    if (balance.balanceProvisional || Number(balance.unclassifiedPaymentCount || 0) > 0) {
      return reject("El saldo no está conciliado: hay pagos sin desglose o una composición pendiente de confirmar.");
    }
    return { eligible: true, reason: "Deuda tradicional conciliada y apta para traslado." };
  }

  function summary(monthKey) {
    const contracts = S.creditContracts || [];
    const active = contracts.filter(credit => credit.status === "active");
    const payable = contracts.filter(credit => credit.direction === "payable");
    const receivable = contracts.filter(credit => credit.direction === "receivable");
    const payableBalance = payable.reduce((sum, credit) => sum + currentBalance(credit), 0);
    const receivableBalance = receivable.reduce((sum, credit) => sum + currentBalance(credit), 0);
    const reconciliationIssues = [];
    if (globalThis.Finance?.validateLegacyCreditLinks) {
      const legacyRecords = Object.fromEntries((S.debts || []).map(debt => [debt.id, debt]));
      try {
        Finance.validateLegacyCreditLinks(legacyRecords, contracts);
      } catch (error) {
        reconciliationIssues.push(error.message || "Los vínculos entre deudas y créditos no concilian.");
      }
    }
    for (const credit of contracts) {
      const schedule = (S.creditInstallments || []).filter(row =>
        row.creditId === credit.id && row.isCurrent
      );
      const scheduleIds = new Set(schedule.map(row => row.id));
      const paidPrincipal = (S.creditAllocations || [])
        .filter(allocation => scheduleIds.has(allocation.installmentId))
        .reduce((sum, allocation) => sum + Number(allocation.principal || 0), 0);
      const scheduledPrincipal = schedule.reduce((sum, row) => sum + Number(row.principalDue || 0), 0);
      const scheduleBalance = Math.max(0, scheduledPrincipal - paidPrincipal);
      const transactionPrincipalPaid = (S.creditTransactions || [])
        .filter(row => row.creditId === credit.id && row.transactionType === "payment" && !row.isVoided)
        .reduce((sum, row) => sum + Number(row.principalAmount || 0), 0);
      const rawLedgerBalance = Number(credit.principal || 0) - transactionPrincipalPaid;
      const ledgerBalance = Math.max(0, rawLedgerBalance);
      if (rawLedgerBalance < 0) {
        reconciliationIssues.push(
          `Los pagos de capital de “${credit.name || 'crédito'}” superan el capital original registrado.`
        );
      } else if (scheduleBalance !== ledgerBalance ||
        (credit.status === "settled" && ledgerBalance !== 0) ||
        (credit.status === "active" && ledgerBalance === 0)) {
        reconciliationIssues.push(
          `El saldo de capital de “${credit.name || 'crédito'}” no coincide con su cronograma actual.`
        );
      }
    }
    const payableDueThisMonth = (S.creditInstallments || [])
      .filter(row => row.isCurrent && row.dueDate?.startsWith(monthKey))
      .reduce((sum, row) => {
        const contract = contracts.find(credit => credit.id === row.creditId);
        if (!contract || contract.direction !== "payable" || contract.status !== "active") return sum;
        const paid = (S.creditAllocations || []).filter(allocation => allocation.installmentId === row.id)
          .reduce((total, allocation) => ({
            principal: total.principal + Number(allocation.principal || 0),
            interest: total.interest + Number(allocation.interest || 0),
            fees: total.fees + Number(allocation.fees || 0),
          }), { principal: 0, interest: 0, fees: 0 });
        return sum +
          Math.max(0, Number(row.principalDue || 0) - paid.principal) +
          Math.max(0, Number(row.interestDue || 0) - paid.interest) +
          Math.max(0, Number(row.feesDue || 0) - paid.fees);
      }, 0);
    return {
      payableBalance,
      receivableBalance,
      payableDueThisMonth,
      activePayableCount: active.filter(credit => credit.direction === "payable").length,
      activeReceivableCount: active.filter(credit => credit.direction === "receivable").length,
      reconciliationIssues,
      reconciled: reconciliationIssues.length === 0,
      verified: S.creditReady === true && !S.creditError && reconciliationIssues.length === 0,
    };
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
    const totals = S.creditTransactions.filter(row => row.creditId === credit.id && row.transactionType === "payment" && !row.isVoided);
    const voidedTotals = S.creditTransactions.filter(row => row.creditId === credit.id && row.transactionType === "payment" && row.isVoided);
    const paymentHistory = S.creditTransactions.filter(row => row.creditId === credit.id && row.transactionType === "payment")
      .sort((a, b) => b.date.localeCompare(a.date));
    const paymentHistoryHTML = paymentHistory.length ? `<details class="credit-schedule credit-payment-history"><summary>Historial de pagos (${paymentHistory.length})</summary><div class="credit-payment-history-list">${paymentHistory.map(payment => `
      <div class="credit-payment-history-row"><div class="credit-payment-history-content"><strong class="credit-payment-history-date">${esc(shortDate(payment.date))} · ${cop(payment.amount)}</strong><small class="credit-payment-history-breakdown">Capital ${cop(payment.principalAmount)} · intereses ${cop(payment.interestAmount)} · cargos ${cop(payment.feesAmount)}</small>${payment.isVoided ? `<small class="credit-payment-history-reason">Anulado: ${esc(payment.voidReason || "Sin motivo registrado")}</small>` : ""}</div>${payment.isVoided ? '<span class="tag">Anulado</span>' : `<button class="s" data-a="creditReverse" data-i="${esc(payment.id)}">Anular pago</button>`}</div>`).join("")}</div></details>` : "";
    return `<article class="panel-card credit-card">
      <div class="credit-card-head"><div><span class="credit-direction ${credit.direction}">${credit.direction === "payable" ? "Por pagar" : "Por cobrar"}</span><h3>${esc(credit.name)}</h3><p>${esc(MODES[credit.interestMode].label)} · ${esc(FREQUENCIES[credit.frequency])} · ${credit.installmentCount} ${credit.installmentCount === 1 ? "cuota" : "cuotas"}</p></div><div class="credit-balance"><small>Capital pendiente</small><strong>${cop(balance)}</strong></div></div>
      <div class="credit-facts"><span>Capital inicial <strong>${cop(credit.principal)}</strong></span><span>${next ? `Próximo vencimiento <strong>${esc(shortDate(next.row.dueDate))} · ${cop(next.state.remainingAmount)}</strong>` : `<strong>Sin saldo de cuotas pendientes</strong>`}</span><span>Pagos registrados <strong>${totals.length}</strong></span>${voidedTotals.length ? `<span>Pagos anulados <strong>${voidedTotals.length}</strong></span>` : ""}${overdue ? `<span class="credit-overdue">${overdue} cuota(s) vencida(s); no se agregan intereses de mora automáticamente</span>` : ""}</div>
      ${paymentHistoryHTML}
      <div class="credit-card-actions">${credit.status === "active" ? `<button class="p s" data-a="creditPayment" data-i="${esc(credit.id)}">Registrar pago</button>` : '<span class="tag g">Liquidado</span>'}<button class="s" type="button" data-credit-schedule="${esc(credit.id)}">Ver cuotas</button></div>
      <details class="credit-schedule" id="credit-schedule-${esc(credit.id)}"><summary>Cronograma y estado de cuotas</summary>
        ${oldSchedule ? `<p class="field-help">${oldSchedule} cuota(s) anterior(es) se conservan para el historial de recálculos.</p>` : ""}
        <div class="credit-table-wrap"><table class="credit-table"><thead><tr><th>Cuota</th><th>Vence</th><th>Estado</th><th>Capital pendiente</th><th>Interés pendiente</th><th>Total pendiente</th></tr></thead><tbody>${displayed.map(({ row, state }) => `<tr><th>${row.installmentNo}</th><td>${esc(shortDate(row.dueDate))}</td><td><span class="credit-status ${state.status}">${STATUS[state.status]}${state.status === "overdue" ? ` · ${Math.max(1, CreditEngine.daysBetween(row.dueDate, todayDate))} d` : ""}</span></td><td>${cop(state.remaining.principal)}</td><td>${cop(state.remaining.interest + state.remaining.fees)}</td><td>${cop(state.remainingAmount)}</td></tr>`).join("")}</tbody></table></div>
        ${states.length > 12 ? `<p class="field-help">Se muestran las primeras 11 y la última de ${states.length} cuotas activas.</p>` : ""}
      </details>
    </article>`;
  }

  function html() {
    if (!S.creditReady && !S.creditError) return `<section class="panel-card"><p role="status">Cargando créditos…</p></section>`;
    if (S.creditError) return `<section class="panel-card credit-unavailable"><h2>Créditos no disponibles</h2><p role="alert">${esc(S.creditError)}</p><button class="s" data-a="creditRefresh">Reintentar</button></section>`;
    const active = S.creditContracts.filter(row => row.status === "active");
    const settled = S.creditContracts.filter(row => row.status === "settled");
    const reconciliation = summary(today().slice(0, 7));
    const integrityWarning = reconciliation.reconciliationIssues.length
      ? `<p class="notice bad" role="alert">${reconciliation.reconciliationIssues.map(esc).join(" ")}</p>`
      : "";
    return `<section class="panel-card"><div class="panel-heading"><div><span class="eyebrow">CRÉDITOS</span><h2>Por pagar y por cobrar</h2><p>Capital separado de intereses. Cada operación registra un único movimiento real de caja.</p></div><div class="credit-heading-actions"><button class="s" data-a="creditRefresh">Actualizar</button><button class="s" data-a="creditMigrate">Trasladar deuda existente</button><button class="p" data-a="creditCreate">+ Crear crédito</button></div></div>
      ${integrityWarning}
      <div class="credit-legend"><span>Interés recibido: ingreso financiero.</span><span>Interés pagado: gasto financiero.</span><span>Capital: solo cambia el saldo y el flujo de caja.</span></div>
      ${active.length ? active.map(creditCard).join("") : `<div class="empty-state"><h3>Aún no tienes créditos activos</h3><p>Crea un crédito por pagar o registra un préstamo que hayas entregado.</p></div>`}
      ${settled.length ? `<details class="panel-card credit-closed"><summary>Créditos liquidados (${settled.length})</summary>${settled.map(creditCard).join("")}</details>` : ""}
    </section>`;
  }

  return Object.freeze({ load, normalizeData, openCreate, openMigration, openPayment, openReversePayment, legacyMigrationEligibility, summary, html });
})();

A.creditCreate = () => CreditModule.openCreate();
A.creditMigrate = () => CreditModule.openMigration();
A.creditPayment = id => CreditModule.openPayment(id);
A.creditReverse = id => CreditModule.openReversePayment(id);
A.creditRefresh = async () => {
  await CreditModule.load();
  render();
};