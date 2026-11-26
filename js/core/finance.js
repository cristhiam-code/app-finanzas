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
    const keys = ['capital', 'interest', 'fees'];
    if (payment.parts) {
      const split = payment.parts;
      const complete = keys.every(key => Object.prototype.hasOwnProperty.call(split, key) &&
        split[key] !== null && split[key] !== '' &&
        Number.isSafeInteger(Number(split[key])) && Number(split[key]) >= 0) &&
        keys.reduce((total, key) => total + Number(split[key]), 0) === Number(payment.amount);
      return complete
        ? { capital: Number(split.capital), interest: Number(split.interest), fees: Number(split.fees), allocationKnown: true }
        : { capital: 0, interest: 0, fees: 0, allocationKnown: false };
    }
    if (payment.type === 'interes') {
      return { capital: 0, interest: Number(payment.amount || 0), fees: 0, allocationKnown: true };
    }
    if (payment.type === 'capital') {
      return { capital: Number(payment.amount || 0), interest: 0, fees: 0, allocationKnown: true };
    }
    return { capital: 0, interest: 0, fees: 0, allocationKnown: false };
  }

  function movements(state) {
    const debtName = id => state.debts.find(d => d.id === id)?.name || 'Deuda archivada';
    const creditName = id => state.creditContracts?.find(credit => credit.id === id)?.name || 'Crédito archivado';
    return [
      ...state.expenses.map(e => ({ ...e, uid: `expense:${e.id}`, title: e.note || e.cat, direction: 'expense', source: 'expenses', action: 'editExp', deleteAction: 'delExp' })),
      ...state.payments.map(p => ({ ...p, uid: `payment:${p.id}`, title: debtName(p.debtId), cat: 'Pagos de deudas', direction: 'expense', source: 'payments', action: 'editPay', deleteAction: 'delPay', parts: parts(p) })),
      ...state.incomes.map(i => ({ ...i, uid: `income:${i.id}`, title: i.source, cat: i.kind === 'loan' ? 'Préstamo recibido' : 'Ingreso', amount: Number(i.gross || 0), direction: 'income', source: 'incomes', action: 'editInc', deleteAction: 'delInc' })),
      ...state.incomes.filter(i => Number(i.cost) > 0).map(i => ({ ...i, uid: `cost:${i.id}`, title: `Costo · ${i.source}`, cat: 'Costos de ingresos', amount: Number(i.cost), direction: 'expense', source: 'incomeCost', action: 'editInc', deleteAction: null })),
      ...(state.creditTransactions || []).map(transaction => ({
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
    const unclassifiedPaymentAmount = sum(unclassifiedPayments);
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
    const outgoing = cashOrdinaryExpenses + debtPrincipalPaid + creditPrincipalPaid + creditPrincipalLent + totalInterestPaid + debtFeesPaid + unclassifiedPaymentAmount;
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
      creditPrincipalLent, creditPrincipalRecovered, creditPrincipalDisbursed,
      interestPaid: totalInterestPaid, embeddedInterestPaid: interestPaid, standaloneInterestPaid,
      debtFeesPaid, economicExpenses, economicResult,
      unclassifiedPaymentAmount, unclassifiedPaymentCount: unclassifiedPayments.length,
      economicResultComplete: unclassifiedPaymentAmount === 0,
      cashInflow: incoming, cashOutflow: outgoing, cashFlow: incoming - outgoing, cashFlowChange: incoming - outgoing,
      netIncome: ownIncome - incomeCosts,
      debtPaid: sum(payments) + creditPayments,
      creditInterestIncome, creditFeesIncome, creditInterestExpense, creditFeesExpense,
    };
  }

  function validatePayment(p) {
    const split = parts(p);
    if (!Number.isSafeInteger(p.amount) || p.amount <= 0) throw Error('El valor debe ser un número positivo en pesos.');
    if (!split.allocationKnown || ['capital', 'interest', 'fees'].some(key => !Number.isSafeInteger(split[key]) || split[key] < 0) || split.capital + split.interest + split.fees !== p.amount)
      throw Error('Capital, intereses y cargos deben sumar exactamente el total pagado.');
  }

  return { sum, parts, movements, month, validatePayment };
})();