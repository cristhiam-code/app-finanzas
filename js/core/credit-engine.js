// Cálculos deterministas de créditos; no lee ni modifica el estado de la aplicación.
globalThis.CreditEngine = (() => {
  const MODES = Object.freeze(["balance", "fixed_period", "fixed_installment", "single_due"]);
  const FREQUENCIES = Object.freeze(["monthly", "biweekly", "weekly", "once"]);
  const DAY_MS = 86400000;

  function dateParts(value) {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
    const [year, month, day] = value.split("-").map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
    return { year, month: month - 1, day };
  }

  function parseDate(value) {
    const parts = dateParts(value);
    return parts ? new Date(Date.UTC(parts.year, parts.month, parts.day)) : null;
  }

  function formatDate(date) {
    return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
  }

  function addDays(value, days) {
    const date = parseDate(value);
    if (!date || !Number.isSafeInteger(days)) throw Error("Fecha o intervalo inválido.");
    date.setUTCDate(date.getUTCDate() + days);
    return formatDate(date);
  }

  function daysBetween(from, to) {
    const first = parseDate(from), last = parseDate(to);
    if (!first || !last) throw Error("Fecha inválida.");
    return Math.round((last - first) / DAY_MS);
  }

  function monthDate(year, monthIndex, day) {
    const lastDay = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
    return formatDate(new Date(Date.UTC(year, monthIndex, Math.min(day, lastDay))));
  }

  function calendarMonthFraction(from, to) {
    const start = dateParts(from), end = dateParts(to);
    if (!start || !end || to < from) throw Error("El período mensual no es válido.");
    let wholeMonths = (end.year - start.year) * 12 + end.month - start.month;
    let anniversary = monthDate(start.year, start.month + wholeMonths, start.day);
    if (anniversary > to) wholeMonths -= 1;
    const lastAnniversary = monthDate(start.year, start.month + wholeMonths, start.day);
    if (lastAnniversary === to) return wholeMonths;
    const nextAnniversary = monthDate(start.year, start.month + wholeMonths + 1, start.day);
    return wholeMonths + daysBetween(lastAnniversary, to) / daysBetween(lastAnniversary, nextAnniversary);
  }

  function dueDateAt(contract, index, anchorDay) {
    if (contract.frequency === "once") return contract.firstDueDate;
    if (contract.frequency === "weekly") return addDays(contract.firstDueDate, 7 * index);
    if (contract.frequency === "biweekly") return addDays(contract.firstDueDate, 15 * index);
    const first = parseDate(contract.firstDueDate);
    return monthDate(first.getUTCFullYear(), first.getUTCMonth() + index, anchorDay);
  }

  function nominalPeriodDays(frequency) {
    if (frequency === "weekly") return 7;
    if (frequency === "biweekly") return 15;
    if (frequency === "monthly") return 365 / 12;
    return null;
  }

  function annualEffectiveRate(contract) {
    const rate = Number(contract.rate);
    if (!Number.isFinite(rate) || rate < 0 || rate >= 10) throw Error("La tasa debe ser válida y menor que 1.000%.");
    if (contract.rateUnit === "annual_effective") return rate;
    if (contract.rateUnit === "monthly_effective") return Math.pow(1 + rate, 12) - 1;
    if (contract.rateUnit === "period_effective") {
      const days = nominalPeriodDays(contract.frequency);
      if (!days) throw Error("El pago único requiere una tasa anual o mensual.");
      return Math.pow(1 + rate, 365 / days) - 1;
    }
    throw Error("Selecciona la unidad efectiva de la tasa.");
  }

  function periodRate(contract, days, annualRate = annualEffectiveRate(contract)) {
    if (days < 0) throw Error("La fecha de vencimiento no puede preceder el inicio del período.");

    // Una tasa efectiva mensual pactada se aplica completa a cada cuota mensual,
    // aunque el mes calendario tenga 28, 29, 30 o 31 días.
    // Una tasa efectiva por período se aplica completa en cada vencimiento.
    // La tasa efectiva anual sí se prorratea según los días reales transcurridos.
    const rate = Number(contract.rate);
    if (contract.rateUnit === "period_effective") return rate;
    if (contract.rateUnit === "monthly_effective" && contract.frequency === "monthly") return rate;

    return Math.pow(1 + annualRate, days / 365) - 1;
  }

  function validateContract(contract) {
    if (!contract || !["payable", "receivable"].includes(contract.direction)) throw Error("Selecciona si el crédito es por pagar o por cobrar.");
    if (!Number.isSafeInteger(contract.principal) || contract.principal <= 0) throw Error("El capital debe ser un monto entero positivo en COP.");
    if (!MODES.includes(contract.interestMode)) throw Error("Selecciona una modalidad de crédito válida.");
    if (!FREQUENCIES.includes(contract.frequency)) throw Error("Selecciona una periodicidad válida.");
    if (!parseDate(contract.startDate) || !parseDate(contract.firstDueDate)) throw Error("Indica fechas válidas para el inicio y primer vencimiento.");
    if (contract.firstDueDate < contract.startDate) throw Error("El primer vencimiento no puede preceder el inicio del crédito.");
    const count = contract.interestMode === "single_due" ? 1 : Number(contract.installmentCount);
    if (!Number.isSafeInteger(count) || count < 1 || count > 600) throw Error("El plazo debe tener entre 1 y 600 cuotas.");
    if (contract.interestMode === "single_due" && contract.frequency !== "once") throw Error("El pago único debe tener periodicidad de pago único.");
    if (contract.interestMode !== "single_due" && contract.frequency === "once") throw Error("Selecciona una frecuencia recurrente para este crédito.");
    for (const [label, value] of [["cargos por cuota", contract.feePerInstallment || 0], ["interés fijo", contract.fixedInterestAmount || 0]]) {
      if (!Number.isSafeInteger(Number(value)) || Number(value) < 0) throw Error(`El valor de ${label} debe ser un entero no negativo en COP.`);
    }
    if (contract.interestMode === "fixed_period") {
      if (!Number.isSafeInteger(Number(contract.fixedInterestAmount)) || Number(contract.fixedInterestAmount) < 0) throw Error("Indica un interés fijo por período válido en COP.");
    } else {
      annualEffectiveRate(contract);
    }
    if (contract.interestMode === "single_due" && !["simple", "compound"].includes(contract.singleInterestMode || "simple")) {
      throw Error("Selecciona interés simple o compuesto para el pago único.");
    }
    return count;
  }

  function dateList(contract, count) {
    const first = parseDate(contract.firstDueDate);
    const anchorDay = first.getUTCDate();
    const dates = Array.from({ length: count }, (_, index) => dueDateAt(contract, index, anchorDay));
    for (let index = 1; index < dates.length; index++) {
      if (dates[index] <= dates[index - 1]) throw Error("Las fechas de vencimiento deben ser crecientes.");
    }
    return dates;
  }

  function fixedPrincipalSchedule(contract, dates, principal, startDate, mode) {
    const count = dates.length;
    let balance = principal, previousDate = startDate;
    const basePrincipal = Math.floor(principal / count);
    return dates.map((dueDate, index) => {
      const openingBalance = balance;
      const principalDue = index === count - 1 ? balance : Math.min(balance, basePrincipal);
      const days = daysBetween(previousDate, dueDate);
      const interestDue = mode === "fixed_period"
        ? Number(contract.fixedInterestAmount)
        : Math.round(openingBalance * periodRate(contract, days));
      const feesDue = Number(contract.feePerInstallment || 0);
      balance -= principalDue;
      previousDate = dueDate;
      return { installmentNo: index + 1, dueDate, openingBalance, principalDue, interestDue, feesDue, totalDue: principalDue + interestDue + feesDue };
    });
  }

  function fixedInstallmentSchedule(contract, dates, principal, startDate) {
    const annualRate = annualEffectiveRate(contract);
    const periodRates = [];
    let previousDate = startDate;
    for (const dueDate of dates) {
      periodRates.push(periodRate(contract, daysBetween(previousDate, dueDate), annualRate));
      previousDate = dueDate;
    }
    let growth = 1, discountSum = 0;
    for (const rate of periodRates) {
      growth *= 1 + rate;
      discountSum += 1 / growth;
    }
    if (!Number.isFinite(discountSum) || discountSum <= 0) throw Error("No se pudo calcular la cuota con las condiciones indicadas.");
    const installment = Math.round(principal / discountSum);
    let balance = principal;
    const rows = dates.map((dueDate, index) => {
      const openingBalance = balance;
      const interestDue = Math.round(openingBalance * periodRates[index]);
      if (installment <= interestDue && balance > 0) throw Error("La cuota no cubre los intereses del período.");
      const principalDue = index === dates.length - 1 ? balance : Math.min(balance, installment - interestDue);
      const feesDue = Number(contract.feePerInstallment || 0);
      balance -= principalDue;
      return { installmentNo: index + 1, dueDate, openingBalance, principalDue, interestDue, feesDue, totalDue: principalDue + interestDue + feesDue };
    });
    return rows;
  }

  function singleDueSchedule(contract) {
    const days = daysBetween(contract.startDate, contract.firstDueDate);
    const annualRate = annualEffectiveRate(contract);
    let interestFactor;
    if (contract.rateUnit === "monthly_effective") {
      const monthlyPeriods = calendarMonthFraction(contract.startDate, contract.firstDueDate);
      interestFactor = contract.singleInterestMode === "compound"
        ? Math.pow(1 + Number(contract.rate), monthlyPeriods) - 1
        : Number(contract.rate) * monthlyPeriods;
    } else {
      interestFactor = contract.singleInterestMode === "compound"
        ? periodRate(contract, days, annualRate)
        : annualRate * days / 365;
    }
    const interestDue = Math.round(contract.principal * interestFactor);
    const feesDue = Number(contract.feePerInstallment || 0);
    return [{
      installmentNo: 1,
      dueDate: contract.firstDueDate,
      openingBalance: contract.principal,
      principalDue: contract.principal,
      interestDue,
      feesDue,
      totalDue: contract.principal + interestDue + feesDue,
    }];
  }

  function generateSchedule(contract) {
    const count = validateContract(contract);
    if (contract.interestMode === "single_due") return singleDueSchedule(contract);
    const dates = dateList(contract, count);
    if (contract.interestMode === "fixed_installment") {
      return fixedInstallmentSchedule(contract, dates, contract.principal, contract.startDate);
    }
    return fixedPrincipalSchedule(contract, dates, contract.principal, contract.startDate, contract.interestMode);
  }

  function allocationTotals(allocations, installmentNo) {
    return allocations.reduce((totals, allocation) => {
      if (Number(allocation.installmentNo) !== Number(installmentNo)) return totals;
      totals.principal += Number(allocation.principal || 0);
      totals.interest += Number(allocation.interest || 0);
      totals.fees += Number(allocation.fees || 0);
      return totals;
    }, { principal: 0, interest: 0, fees: 0 });
  }

  function installmentState(installment, allocations, asOfDate) {
    if (!parseDate(asOfDate)) throw Error("La fecha de consulta no es válida.");
    const paid = allocationTotals(allocations, installment.installmentNo);
    const remaining = {
      principal: Math.max(0, installment.principalDue - paid.principal),
      interest: Math.max(0, installment.interestDue - paid.interest),
      fees: Math.max(0, installment.feesDue - paid.fees),
    };
    const remainingAmount = remaining.principal + remaining.interest + remaining.fees;
    const paidAmount = paid.principal + paid.interest + paid.fees;
    const status = remainingAmount === 0 ? "paid"
      : installment.dueDate < asOfDate ? "overdue"
        : paidAmount > 0 ? "partial" : "pending";
    return { status, paidAmount, remainingAmount, remaining };
  }

  function allocatePayment(schedule, existingAllocations, amount, paymentDate, options = {}) {
    if (!Number.isSafeInteger(amount) || amount <= 0) throw Error("El pago debe ser un monto entero positivo en COP.");
    if (!parseDate(paymentDate)) throw Error("La fecha del pago no es válida.");
    const method = options.method || "automatic";
    if (!["automatic", "manual"].includes(method)) throw Error("Selecciona una forma de asignación válida.");
    const remaining = amount;
    let left = remaining;
    const allocations = [];
    const pending = schedule
      .filter(row => options.includeFuture || row.dueDate <= paymentDate)
      .slice()
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.installmentNo - b.installmentNo);

    if (method === "manual") {
      if (!Array.isArray(options.allocations) || !options.allocations.length) throw Error("Selecciona al menos una cuota y sus componentes.");
      for (const entry of options.allocations) {
        const row = schedule.find(item => Number(item.installmentNo) === Number(entry.installmentNo));
        if (!row) throw Error("La asignación referencia una cuota inexistente.");
        if (!options.includeFuture && row.dueDate > paymentDate) throw Error("Para aplicar a una cuota futura, marca el pago como anticipado.");
        const current = allocationTotals(existingAllocations, row.installmentNo);
        const alreadyAdded = allocationTotals(allocations, row.installmentNo);
        const parts = {};
        for (const key of ["principal", "interest", "fees"]) {
          parts[key] = Number(entry[key] || 0);
          if (!Number.isSafeInteger(parts[key]) || parts[key] < 0 ||
              parts[key] + current[key] + alreadyAdded[key] > row[`${key}Due`]) {
            throw Error("La asignación supera el saldo pendiente de una cuota.");
          }
        }
        const value = parts.principal + parts.interest + parts.fees;
        if (!value) continue;
        allocations.push({ installmentNo: row.installmentNo, ...parts });
        left -= value;
      }
      if (left < 0) throw Error("Las asignaciones superan el monto recibido.");
    } else {
      for (const row of pending) {
        if (left <= 0) break;
        const current = allocationTotals(existingAllocations, row.installmentNo);
        const added = allocationTotals(allocations, row.installmentNo);
        const parts = { installmentNo: row.installmentNo, principal: 0, interest: 0, fees: 0 };
        for (const key of ["fees", "interest", "principal"]) {
          const due = Math.max(0, row[`${key}Due`] - current[key] - added[key]);
          parts[key] = Math.min(due, left);
          left -= parts[key];
        }
        if (parts.principal + parts.interest + parts.fees > 0) allocations.push(parts);
      }
    }
    return { allocations, applied: amount - left, unallocated: left };
  }

  function remainingPrincipal(schedule, allocations) {
    const scheduled = schedule.reduce((sum, row) => sum + row.principalDue, 0);
    const allocated = allocations.reduce((sum, allocation) => sum + Number(allocation.principal || 0), 0);
    return Math.max(0, scheduled - allocated);
  }

  function recastSchedule(contract, schedule, allocations, extraPrincipal, options = {}) {
    if (!Number.isSafeInteger(extraPrincipal) || extraPrincipal <= 0) throw Error("El abono extraordinario debe ser un monto positivo en COP.");
    const mode = options.reductionMode;
    const asOfDate = options.asOfDate;
    if (!parseDate(asOfDate) || !["term", "installment"].includes(mode)) throw Error("Indica la fecha y la forma de reducir el crédito.");
    if (contract.interestMode === "single_due" && mode === "term") throw Error("En un pago único, el plazo solo cambia al acordar una nueva fecha de vencimiento.");
    if (asOfDate < contract.startDate) throw Error("La fecha del abono no puede preceder la entrega del crédito.");
    const balanceBeforeExtra = remainingPrincipal(schedule, allocations);
    if (extraPrincipal > balanceBeforeExtra) throw Error("El abono supera el capital pendiente.");
    if (extraPrincipal === balanceBeforeExtra) return [];

    const allocatedRows = new Set(allocations.filter(item => Number.isSafeInteger(Number(item.installmentNo))).map(item => Number(item.installmentNo)));
    const frozen = schedule.filter(row => allocatedRows.has(row.installmentNo) || row.dueDate <= asOfDate);
    const future = schedule.filter(row => !frozen.includes(row));
    if (contract.interestMode === "single_due" && frozen.length) {
      throw Error("Liquida o completa el pago parcial del vencimiento único antes de recalcular el capital.");
    }
    if (!future.length) throw Error("No quedan cuotas futuras para recalcular. Registra el saldo como liquidación.");
    const frozenRemainingPrincipal = frozen.reduce((sum, row) => {
      const allocated = allocationTotals(allocations, row.installmentNo).principal;
      return sum + Math.max(0, row.principalDue - allocated);
    }, 0);
    const newBalance = balanceBeforeExtra - extraPrincipal;
    const futurePrincipal = newBalance - frozenRemainingPrincipal;
    if (futurePrincipal <= 0) throw Error("El abono cubre el capital de las cuotas pendientes; liquida el crédito en lugar de generar cuotas en cero.");

    if (contract.interestMode === "single_due") {
      const dueDate = future[0].dueDate;
      const elapsedDays = daysBetween(contract.startDate, asOfDate);
      const remainingDays = daysBetween(asOfDate, dueDate);
      const annualRate = annualEffectiveRate(contract);
      const accruedInterest = contract.singleInterestMode === "compound"
        ? Math.round(contract.principal * periodRate(contract, elapsedDays, annualRate))
        : Math.round(contract.principal * annualRate * elapsedDays / 365);
      const futureInterest = contract.singleInterestMode === "compound"
        ? Math.round(futurePrincipal * periodRate(contract, remainingDays, annualRate))
        : Math.round(futurePrincipal * annualRate * remainingDays / 365);
      const principalDue = futurePrincipal;
      const interestDue = accruedInterest + futureInterest;
      const feesDue = Number(contract.feePerInstallment || 0);
      return [{
        installmentNo: future[0].installmentNo,
        dueDate,
        openingBalance: futurePrincipal,
        principalDue,
        interestDue,
        feesDue,
        totalDue: principalDue + interestDue + feesDue,
      }];
    }

    let futureCount = future.length;
    if (mode === "term" && contract.interestMode !== "fixed_installment") {
      const oldPrincipalPerPeriod = future.reduce((sum, row) => sum + row.principalDue, 0) / future.length;
      futureCount = Math.max(1, Math.min(future.length, Math.ceil(futurePrincipal / Math.max(1, oldPrincipalPerPeriod))));
    }
    const dates = future.slice(0, futureCount).map(row => row.dueDate);
    if (mode === "term" && contract.interestMode === "fixed_installment") {
      const basePayment = future[0].principalDue + future[0].interestDue;
      let balance = futurePrincipal;
      const rows = [];
      let previousDate = asOfDate;
      for (let index = 0; index < 600 && balance > 0; index++) {
        const dueDate = future[index]?.dueDate || dueDateAt(contract, schedule.length + index, dateParts(contract.firstDueDate).day);
        const rate = periodRate(contract, daysBetween(previousDate, dueDate));
        const interestDue = Math.round(balance * rate);
        if (basePayment <= interestDue) throw Error("La cuota pactada no cubre los intereses del saldo recalculado.");
        const principalDue = Math.min(balance, basePayment - interestDue);
        const feesDue = Number(contract.feePerInstallment || 0);
        rows.push({ installmentNo: (frozen.at(-1)?.installmentNo || 0) + index + 1, dueDate, openingBalance: balance, principalDue, interestDue, feesDue, totalDue: principalDue + interestDue + feesDue });
        balance -= principalDue;
        previousDate = dueDate;
      }
      if (balance > 0) throw Error("El crédito excede el máximo de 600 cuotas recalculadas.");
      return [...frozen, ...rows];
    }

    const previousDate = frozen.length ? frozen.at(-1).dueDate : asOfDate;
    const fixedContract = { ...contract, firstDueDate: dates[0] };
    if (mode === "term" && futureCount < future.length) {
      fixedContract.frequency = contract.frequency;
      const anchor = dateParts(dates[0]).day;
      const startIndex = schedule.findIndex(row => row.installmentNo === future[0].installmentNo);
      for (let index = dates.length; index < futureCount; index++) {
        dates.push(dueDateAt({ ...contract, firstDueDate: contract.firstDueDate }, startIndex + index, dateParts(contract.firstDueDate).day));
      }
      if (contract.interestMode === "fixed_installment") fixedContract.installmentCount = dates.length;
      void anchor;
    }
    const rows = contract.interestMode === "fixed_installment"
      ? fixedInstallmentSchedule(fixedContract, dates, futurePrincipal, previousDate)
      : fixedPrincipalSchedule(fixedContract, dates, futurePrincipal, previousDate, contract.interestMode);
    const offset = frozen.length ? frozen.at(-1).installmentNo : 0;
    return [...frozen, ...rows.map((row, index) => ({ ...row, installmentNo: offset + index + 1 }))];
  }

  return Object.freeze({
    MODES,
    FREQUENCIES,
    parseDate,
    formatDate,
    addDays,
    daysBetween,
    annualEffectiveRate,
    generateSchedule,
    installmentState,
    allocatePayment,
    remainingPrincipal,
    recastSchedule,
  });
})();
