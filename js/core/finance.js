// Una sola definición de ingresos, resultado económico y flujo de caja.
globalThis.Finance = (() => {
  const sum = (rows, key = 'amount') => rows.reduce((total, row) => total + Number(row[key] || 0), 0);
  const sumParts = (rows, key) => rows.reduce((total, row) => total + Number(row.parts?.[key] || 0), 0);
  const normalized = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const isStandaloneInterest = row => {
    const category = normalized(row.cat || row.category);
    return category === 'interes' || category === 'intereses' ||
      category.startsWith('interes ') || category.startsWith('intereses ');
  };

  function parts(payment) {
    const valid = value => value !== null && value !== '' && Number.isSafeInteger(Number(value)) && Number(value) >= 0;
    const amount = Number(payment.amount || 0);
    if (payment.parts && typeof payment.parts.allocationKnown === 'boolean') return payment.parts;
    const hasBalanceReduction = Object.prototype.hasOwnProperty.call(payment, 'balanceReduction') && valid(payment.balanceReduction) && Number(payment.balanceReduction) <= amount;
    const balanceReduction = hasBalanceReduction ? Number(payment.balanceReduction) : 0;
    if (payment.allocationMode === 'unknown') {
      return { capital: 0, interest: 0, fees: 0, balanceReduction, balanceReductionKnown: hasBalanceReduction, allocationKnown: false };
    }
    if (payment.allocationMode === 'consolidated_balance') {
      const split = payment.parts || {};
      const complete = hasBalanceReduction && valid(split.interest) && valid(split.fees) &&
        balanceReduction + Number(split.interest) + Number(split.fees) === amount;
      return complete
        ? { capital: 0, interest: Number(split.interest), fees: Number(split.fees), balanceReduction, balanceReductionKnown: true, allocationKnown: true }
        : { capital: 0, interest: 0, fees: 0, balanceReduction, balanceReductionKnown: hasBalanceReduction, allocationKnown: false };
    }
    if (payment.parts) {
      const split = payment.parts;
      const complete = ['capital', 'interest', 'fees'].every(key => Object.prototype.hasOwnProperty.call(split, key) && valid(split[key])) &&
        ['capital', 'interest', 'fees'].reduce((total, key) => total + Number(split[key]), 0) === amount;
      return complete
        ? { capital: Number(split.capital), interest: Number(split.interest), fees: Number(split.fees), balanceReduction: Number(split.capital), balanceReductionKnown: true, allocationKnown: true }
        : { capital: 0, interest: 0, fees: 0, balanceReduction, balanceReductionKnown: hasBalanceReduction, allocationKnown: false };
    }
    if (payment.type === 'interes') return { capital: 0, interest: amount, fees: 0, balanceReduction: 0, balanceReductionKnown: true, allocationKnown: true };
    if (payment.type === 'capital') return { capital: amount, interest: 0, fees: 0, balanceReduction: amount, balanceReductionKnown: true, allocationKnown: true };
    return { capital: 0, interest: 0, fees: 0, balanceReduction, balanceReductionKnown: hasBalanceReduction, allocationKnown: false };
  }

  function validateLegacyCreditLinks(debts, contracts) {
    const debtRecords = debts || {};
    const creditRows = contracts || [];
    const creditsById = new Map(creditRows.map(credit => [credit.id, credit]));
    const usedLegacyIds = new Set();

    for (const credit of creditRows) {
      const sourceId = credit.sourceLegacyDebtId || credit.source_legacy_debt_id || null;
      if (!sourceId) continue;
      if (usedLegacyIds.has(sourceId)) {
        throw Error('Una deuda tradicional no puede estar vinculada a más de un crédito.');
      }
      usedLegacyIds.add(sourceId);
      const debt = debtRecords[sourceId];
      if (credit.direction !== 'payable' || !debt || debt.linkedCreditId !== credit.id) {
        throw Error('El respaldo contiene un vínculo de deuda y crédito incompleto o contradictorio.');
      }
    }

    for (const [debtId, debt] of Object.entries(debtRecords)) {
      if (!debt?.linkedCreditId) continue;
      const credit = creditsById.get(debt.linkedCreditId);
      const sourceId = credit?.sourceLegacyDebtId || credit?.source_legacy_debt_id || null;
      if (!credit || credit.direction !== 'payable' || sourceId !== debtId) {
        throw Error('El respaldo contiene una deuda marcada como migrada sin un crédito correspondiente.');
      }
    }
    return true;
  }

  function paymentBalanceType(existing, debt) {
    if (!existing) return debt?.balanceType;
    if (existing.allocationMode === 'consolidated_balance') return 'consolidated_includes_interest';
    if (existing.allocationMode === 'principal_split') return 'principal_only';
    if (existing.allocationMode === 'unknown' || !parts(existing).allocationKnown) return 'unknown';
    // Los pagos legacy con desglose explícito se conservan como distribución de capital/interés.
    return 'principal_only';
  }

  function linkedLegacyDebtIds(state) {
    const contractsById = new Map((state.creditContracts || []).map(credit => [credit.id, credit]));
    const linked = new Set();
    for (const debt of state.debts || []) {
      const credit = contractsById.get(debt.linkedCreditId);
      // El vínculo solo es válido si ambos registros se referencian mutuamente.
      if (credit && credit.direction === 'payable' && credit.sourceLegacyDebtId === debt.id) linked.add(debt.id);
    }
    return linked;
  }

  function movements(state) {
    const debtName = id => state.debts.find(d => d.id === id)?.name || 'Deuda archivada';
    const creditName = id => state.creditContracts?.find(credit => credit.id === id)?.name || 'Crédito archivado';
    const linkedDebtIds = linkedLegacyDebtIds(state);
    return [
      ...state.expenses.map(e => ({ ...e, uid: `expense:${e.id}`, title: e.note || e.cat, direction: 'expense', source: 'expenses', action: 'editExp', deleteAction: 'delExp' })),
      ...state.payments.map(p => {
        const linked = linkedDebtIds.has(p.debtId);
        return { ...p, uid: `payment:${p.id}`, title: debtName(p.debtId), cat: 'Pagos de deudas', direction: 'expense', source: 'payments', action: 'editPay', deleteAction: 'delPay', parts: parts(p), nonEditable: linked, lockedLabel: linked ? 'Historial previo protegido' : undefined };
      }),
      ...state.incomes.map(i => ({ ...i, uid: `income:${i.id}`, title: i.source, cat: i.kind === 'loan' ? 'Préstamo recibido' : 'Ingreso', amount: Number(i.gross || 0), direction: 'income', source: 'incomes', action: 'editInc', deleteAction: 'delInc' })),
      ...state.incomes.filter(i => Number(i.cost) > 0).map(i => ({ ...i, uid: `cost:${i.id}`, title: `Costo · ${i.source}`, cat: 'Costos de ingresos', amount: Number(i.cost), direction: 'expense', source: 'incomeCost', action: 'editInc', deleteAction: null })),
      ...(state.creditTransactions || []).filter(transaction => !transaction.isVoided).map(transaction => ({
        ...transaction,
        uid: `credit:${transaction.id}`,
        title: creditName(transaction.creditId),
        cat: transaction.transactionType === 'disbursement' ? 'Desembolsos de créditos' : 'Pagos de créditos',
        amount: Number(transaction.amount || 0),
        direction: transaction.cashDirection === 'inflow' ? 'income' : 'expense',
        source: 'creditTransactions',
        parts: {
          capital: Number(transaction.principalAmount || 0),
          interest: Number(transaction.interestAmount || 0),
          fees: Number(transaction.feesAmount || 0),
        },
        nonEditable: true,
      })),
    ].sort((a, b) => b.date.localeCompare(a.date) || a.uid.localeCompare(b.uid));
  }

  function month(state, key, allMovements = movements(state)) {
    const rows = allMovements.filter(r => r.date.startsWith(key));
    const creditRows = rows.filter(r => r.source === 'creditTransactions');
    const legacyRows = rows.filter(r => r.source !== 'creditTransactions');
    const legacyExpenses = legacyRows.filter(r => r.direction === 'expense');
    const legacyIncomes = legacyRows.filter(r => r.direction === 'income');
    const payments = legacyExpenses.filter(r => r.source === 'payments');
    // Si el módulo de créditos no pudo leerse, sus movimientos no equivalen a cero.
    const creditModuleExpected = !!state.db || state.creditReady !== undefined || state.creditContracts !== undefined;
    const creditDataComplete = !creditModuleExpected ||
      (state.creditReady === true && !state.creditError && !state.creditIntegrityError);
    const creditInflows = creditRows.filter(r => r.direction === 'income');
    const creditOutflows = creditRows.filter(r => r.direction === 'expense');

    const creditInterestIncome = sumParts(creditInflows, 'interest');
    const creditFeesIncome = sumParts(creditInflows, 'fees');
    const creditInterestExpense = sumParts(creditOutflows, 'interest');
    const creditFeesExpense = sumParts(creditOutflows, 'fees');
    const creditPrincipalPaid = sumParts(creditRows.filter(row => row.transactionType === 'payment' && row.direction === 'expense'), 'capital');
    const creditPrincipalLent = sumParts(creditRows.filter(row => row.transactionType === 'disbursement' && row.direction === 'expense'), 'capital');
    const creditPrincipalRecovered = sumParts(creditRows.filter(row => row.transactionType === 'payment' && row.direction === 'income'), 'capital');
    const creditPrincipalDisbursed = sumParts(creditRows.filter(row => row.transactionType === 'disbursement' && row.direction === 'income'), 'capital');
    const creditPayments = sum(creditRows.filter(row => row.transactionType === 'payment' && row.direction === 'expense'));

    const unclassifiedPayments = payments.filter(payment => !parts(payment).allocationKnown);
    const unclassifiedPaymentAmount = unclassifiedPayments.reduce((total, payment) => {
      const split = parts(payment);
      return total + Math.max(0, Number(payment.amount || 0) - (split.balanceReductionKnown ? split.balanceReduction : 0));
    }, 0);
    const debtBalanceReduction = payments.reduce((total, payment) => total + parts(payment).balanceReduction, 0);
    const consolidatedBalanceReduction = payments.filter(payment => payment.allocationMode === 'consolidated_balance')
      .reduce((total, payment) => total + parts(payment).balanceReduction, 0);
    const unclassifiedBalanceReduction = unclassifiedPayments.filter(payment => parts(payment).balanceReductionKnown)
      .reduce((total, payment) => total + parts(payment).balanceReduction, 0);
    const debtPrincipalPaid = payments.reduce((total, payment) => total + parts(payment).capital, 0);
    const legacyInterestPaid = payments.reduce((total, payment) => total + parts(payment).interest, 0);
    const legacyFeesPaid = payments.reduce((total, payment) => total + parts(payment).fees, 0);
    const interestPaid = legacyInterestPaid + creditInterestExpense;
    const debtFeesPaid = legacyFeesPaid + creditFeesExpense;

    const ownIncome = sum(legacyIncomes.filter(i => i.kind !== 'loan')) + creditInterestIncome + creditFeesIncome;
    const financingInflows = sum(legacyIncomes.filter(i => i.kind === 'loan')) +
      creditPrincipalDisbursed;
    const incoming = sum(rows.filter(r => r.direction === 'income'));
    const standaloneInterestRows = legacyExpenses.filter(e => e.source !== 'payments' && isStandaloneInterest(e));
    const standaloneInterestPaid = sum(standaloneInterestRows);
    const ordinaryExpenseRows = legacyExpenses.filter(e => e.source !== 'payments' && !isStandaloneInterest(e));
    const ordinaryExpenses = sum(ordinaryExpenseRows);
    const cardPurchases = sum(ordinaryExpenseRows.filter(e => e.paymentMethod === 'credit_card'));
    const cashOrdinaryExpenses = ordinaryExpenses - cardPurchases;
    const totalInterestPaid = interestPaid + standaloneInterestPaid;
    const outgoing = cashOrdinaryExpenses + debtBalanceReduction + creditPrincipalPaid + creditPrincipalLent + totalInterestPaid + debtFeesPaid + unclassifiedPaymentAmount;
    const economicExpenses = ordinaryExpenses + totalInterestPaid + debtFeesPaid;
    const economicResult = ownIncome - economicExpenses;
    const incomeCosts = sum(legacyExpenses.filter(e => e.source === 'incomeCost'));

    const paymentExpenseRows = payments.map(payment => {
      const split = parts(payment);
      const amount = Number(split.interest || 0) + Number(split.fees || 0);
      return amount > 0 ? {
        ...payment,
        uid: `payment-cost:${payment.id}`,
        cat: 'Intereses y cargos de deudas',
        amount,
        source: 'paymentCosts',
      } : null;
    }).filter(Boolean);
    const expenses = [
      ...ordinaryExpenseRows,
      ...standaloneInterestRows,
      ...paymentExpenseRows,
      ...creditOutflows.filter(row => Number(row.parts.interest || 0) + Number(row.parts.fees || 0) > 0)
        .map(row => ({ ...row, uid: `credit-expense:${row.id}`, cat: 'Intereses y cargos de créditos', amount: Number(row.parts.interest || 0) + Number(row.parts.fees || 0) })),
    ];
    const incomes = [
      ...legacyIncomes,
      ...creditInflows.filter(row => Number(row.parts.interest || 0) + Number(row.parts.fees || 0) > 0)
        .map(row => ({ ...row, uid: `credit-income:${row.id}`, cat: 'Ingresos financieros', amount: Number(row.parts.interest || 0) + Number(row.parts.fees || 0), kind: 'finance' })),
    ];

    return {
      rows, expenses, incomes, incoming, outgoing, cardPurchases, cashOrdinaryExpenses,
      result: economicResult, ownIncome, financingInflows, ordinaryExpenses,
      debtPrincipalPaid: debtPrincipalPaid + creditPrincipalPaid,
      debtBalanceReduction: debtBalanceReduction + creditPrincipalPaid,
      consolidatedBalanceReduction,
      unclassifiedBalanceReduction,
      creditPrincipalLent, creditPrincipalRecovered, creditPrincipalDisbursed,
      interestPaid: totalInterestPaid, embeddedInterestPaid: interestPaid, standaloneInterestPaid,
      debtFeesPaid, economicExpenses, economicResult,
      // El plan usa salidas reales de caja; no vuelve a sumar compras con tarjeta ya incluidas en su pago.
      planningOutflow: outgoing,
      unclassifiedPaymentAmount, unclassifiedPaymentCount: unclassifiedPayments.length,
      creditDataComplete,
      completenessNotes: [
        ...(unclassifiedPayments.length ? [`Hay ${unclassifiedPayments.length} pago(s) de deuda sin desglose confirmado.`] : []),
        ...(state.creditIntegrityError ? [state.creditIntegrityError] : []),
        ...(!creditDataComplete && !state.creditIntegrityError ? ['No se pudieron verificar los movimientos del módulo de créditos.'] : []),
      ],
      economicResultComplete: unclassifiedPayments.length === 0 && creditDataComplete,
      cashFlowComplete: creditDataComplete,
      cashInflow: incoming, cashOutflow: outgoing, cashFlow: incoming - outgoing, cashFlowChange: incoming - outgoing,
      netIncome: ownIncome - incomeCosts,
      debtPaid: sum(payments) + creditPayments,
      creditInterestIncome, creditFeesIncome, creditInterestExpense, creditFeesExpense,
    };
  }

  function validatePayment(p) {
    const split = parts(p);
    if (!Number.isSafeInteger(p.amount) || p.amount <= 0) throw Error('El valor debe ser un número positivo en pesos.');
    if (p.allocationMode === 'unknown') {
      if (p.balanceReduction !== undefined && (!Number.isSafeInteger(p.balanceReduction) || p.balanceReduction < 0 || p.balanceReduction > p.amount))
        throw Error('La reducción conocida del saldo debe estar entre cero y el total pagado.');
      return;
    }
    if (!split.allocationKnown || !split.balanceReductionKnown || ['capital', 'interest', 'fees', 'balanceReduction'].some(key => !Number.isSafeInteger(split[key]) || split[key] < 0) ||
      (p.allocationMode === 'consolidated_balance'
        ? split.balanceReduction + split.interest + split.fees !== p.amount
        : split.capital + split.interest + split.fees !== p.amount))
      throw Error('La reducción del saldo, los intereses y los cargos deben sumar exactamente el total pagado.');
  }

  return { sum, parts, movements, month, validatePayment, paymentBalanceType, linkedLegacyDebtIds, validateLegacyCreditLinks };
})();