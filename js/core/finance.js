// Una sola definición de ingresos y salidas para toda la aplicación.
globalThis.Finance = (() => {
  const sum = (rows, key = 'amount') => rows.reduce((total, row) => total + Number(row[key] || 0), 0);
  const sumParts = (rows, key) => rows.reduce((total, row) => total + Number(row.parts?.[key] || 0), 0);
  // Los pagos históricos sin desglose no se convierten automáticamente en capital.
  // Solo se infiere capital para cuotas de deudas documentadas sin interés.
  function parts(payment, debt) {
    const amount = Number(payment.amount || 0);
    if (payment.parts) {
      const known = {
        capital: Number(payment.parts.capital || 0),
        interest: Number(payment.parts.interest || 0),
        fees: Number(payment.parts.fees || 0),
      };
      known.unclassified = Number(payment.parts.unclassified ??
        Math.max(0, amount - known.capital - known.interest - known.fees));
      return known;
    }
    if (payment.type === 'interes') return { capital: 0, interest: amount, fees: 0, unclassified: 0 };
    if (payment.type === 'capital') return { capital: amount, interest: 0, fees: 0, unclassified: 0 };
    if (payment.type === 'cuota' && debt &&
        Number(debt.monthlyInterest || 0) === 0 &&
        Number(debt.installmentAmount || 0) > 0) {
      return { capital: amount, interest: 0, fees: 0, unclassified: 0 };
    }
    return { capital: 0, interest: 0, fees: 0, unclassified: amount };
  }
  function movements(state) {
    const debtName = id => state.debts.find(d => d.id === id)?.name || 'Deuda archivada';
    const creditName = id => state.creditContracts?.find(credit => credit.id === id)?.name || 'Crédito archivado';
    return [
      ...state.expenses.map(e => ({ ...e, uid: `expense:${e.id}`, title: e.note || e.cat, direction: 'expense', source: 'expenses', action: 'editExp', deleteAction: 'delExp' })),
      ...state.payments.filter(p => !p.isVoided).map(p => ({ ...p, uid: `payment:${p.id}`, title: debtName(p.debtId), cat: 'Pagos de deudas', direction: 'expense', source: 'payments', action: 'editPay', deleteAction: 'delPay', parts: parts(p, state.debts.find(d => d.id === p.debtId)) })),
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
    const creditRows = rows.filter(row => row.source === 'creditTransactions');
    const legacyRows = rows.filter(row => row.source !== 'creditTransactions');
    const legacyPayments = legacyRows.filter(row => row.source === 'payments');
    const creditFinanceIncome = sumParts(creditRows.filter(row => row.direction === 'income'), 'interest');
    const creditFinanceFeesIncome = sumParts(creditRows.filter(row => row.direction === 'income'), 'fees');
    const creditFinanceExpense = sumParts(creditRows.filter(row => row.direction === 'expense'), 'interest');
    const creditFinanceFeesExpense = sumParts(creditRows.filter(row => row.direction === 'expense'), 'fees');
    const financeIncome = creditFinanceIncome + creditFinanceFeesIncome;
    const financeExpense = creditFinanceExpense + creditFinanceFeesExpense;
    const legacyDebtFinanceExpense = sumParts(legacyPayments, 'interest') + sumParts(legacyPayments, 'fees');
    const ordinaryExpenses = legacyRows.filter(row => row.direction === 'expense' && row.source !== 'payments');
    const incomes = legacyRows.filter(row => row.direction === 'income');
    const expenses = [
      ...ordinaryExpenses,
      ...legacyPayments.filter(row => Number(row.parts?.interest || 0) + Number(row.parts?.fees || 0) > 0)
        .map(row => ({
          ...row,
          uid: `payment-finance:${row.id}`,
          cat: 'Intereses y cargos de deudas',
          amount: Number(row.parts.interest || 0) + Number(row.parts.fees || 0),
        })),
      ...creditRows.filter(row => row.direction === 'expense' && Number(row.parts.interest || 0) + Number(row.parts.fees || 0) > 0)
        .map(row => ({ ...row, uid: `credit-expense:${row.id}`, cat: 'Intereses y cargos de créditos', amount: Number(row.parts.interest || 0) + Number(row.parts.fees || 0) })),
    ];
    const incoming = sum(rows.filter(row => row.direction === 'income'));
    const outgoing = sum(rows.filter(row => row.direction === 'expense'));
    const ownIncome = sum(incomes.filter(item => item.kind !== 'loan')) + financeIncome;
    const incomeCosts = sum(expenses.filter(item => item.source === 'incomeCost'));
    // Capital no es gasto: solo intereses y cargos de deudas reducen el resultado.
    // Los préstamos recibidos tampoco son ingreso propio: aumentan caja y pasivo.
    const creditPayments = sum(creditRows.filter(row => row.transactionType === 'payment' && row.direction === 'expense'));
    const legacyOrdinaryExpense = sum(ordinaryExpenses);
    // Señala una posible duplicidad para revisión humana; nunca elimina ni fusiona movimientos automáticamente.
    const manualInterestExpenses = ordinaryExpenses.filter(row => /inter[eé]s/i.test(String(row.cat || "")));
    const paymentInterestExpenses = legacyPayments.filter(row =>
      Number(row.parts?.interest || 0) + Number(row.parts?.fees || 0) > 0
    );
    const creditInterestExpenses = creditRows.filter(row => row.direction === 'expense' &&
      Number(row.parts?.interest || 0) + Number(row.parts?.fees || 0) > 0
    );
    const recordedFinanceExpenses = [...paymentInterestExpenses, ...creditInterestExpenses];
    const interestOverlap = {
      possible: manualInterestExpenses.length > 0 && recordedFinanceExpenses.length > 0,
      manualCount: manualInterestExpenses.length,
      manualTotal: sum(manualInterestExpenses),
      paymentCount: paymentInterestExpenses.length,
      paymentTotal: paymentInterestExpenses.reduce((total, row) =>
        total + Number(row.parts?.interest || 0) + Number(row.parts?.fees || 0), 0),
      creditCount: creditInterestExpenses.length,
      creditTotal: creditInterestExpenses.reduce((total, row) =>
        total + Number(row.parts?.interest || 0) + Number(row.parts?.fees || 0), 0),
    };
    return {
      rows, expenses, incomes, incoming, outgoing, interestOverlap,
      result: ownIncome - legacyOrdinaryExpense - legacyDebtFinanceExpense - financeExpense,
      cashFlow: incoming - outgoing,
      ownIncome,
      netIncome: ownIncome - incomeCosts,
      // Pagos de deuda por pagar: incluye capital, intereses y cargos efectivamente pagados.
      // Recuperaciones de préstamos por cobrar no son deuda pagada.
      debtPaid: sum(legacyPayments) + creditPayments,
    };
  }
  function validatePayment(p) {
    const split = parts(p);
    if (!Number.isSafeInteger(p.amount) || p.amount <= 0) throw Error('El valor debe ser un número positivo en pesos.');
    if (Object.values(split).some(v => !Number.isSafeInteger(v) || v < 0) || !['capital', 'interest', 'fees', 'unclassified'].every(k => Number.isSafeInteger(split[k])) || split.capital + split.interest + split.fees + split.unclassified !== p.amount)
      throw Error('Capital, intereses, cargos y valor sin desglose deben sumar exactamente el total pagado.');
  }
  return { sum, parts, movements, month, validatePayment };
})();
