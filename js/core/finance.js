// Una sola definición de ingresos y salidas para toda la aplicación.
globalThis.Finance = (() => {
  const sum = (rows, key = 'amount') => rows.reduce((total, row) => total + Number(row[key] || 0), 0);
  const sumParts = (rows, key) => rows.reduce((total, row) => total + Number(row.parts?.[key] || 0), 0);
  function parts(payment) {
    if (payment.parts) return payment.parts;
    return { capital: payment.type === 'interes' ? 0 : Number(payment.amount || 0), interest: payment.type === 'interes' ? Number(payment.amount || 0) : 0, fees: 0 };
  }
  function movements(state) {
    const debtName = id => state.debts.find(d => d.id === id)?.name || 'Deuda archivada';
    const creditName = id => state.creditContracts?.find(credit => credit.id === id)?.name || 'Crédito archivado';
    return [
      ...state.expenses.map(e => ({ ...e, uid: `expense:${e.id}`, title: e.note || e.cat, direction: 'expense', source: 'expenses', action: 'editExp', deleteAction: 'delExp' })),
      ...state.payments.map(p => ({ ...p, uid: `payment:${p.id}`, title: debtName(p.debtId), cat: 'Pagos de deudas', direction: 'expense', source: 'payments', action: 'editPay', deleteAction: 'delPay', parts: parts(p) })),
      ...state.incomes.map(i => ({ ...i, uid: `income:${i.id}`, title: i.source, cat: i.kind === 'loan' ? 'Préstamo recibido' : 'Ingreso', amount: Number(i.gross || 0), direction: 'income', source: 'incomes', action: 'editInc', deleteAction: 'delInc' })),
      ...(state.creditTransactions || []).filter(transaction => !transaction.isVoided).map(transaction => ({
        ...transaction,
        uid: `credit:${transaction.id}`,
        title: creditName(transaction.creditId),
        cat: transaction.transactionType === 'disbursement' ? 'Desembolsos de créditos' : 'Pagos de créditos',
        amount: Number(transaction.amount || 0),
        direction: transaction.cashDirection === 'inflow' ? 'income' : 'expense',
        source: 'creditTransactions',
        transactionType: transaction.transactionType,
        deleteAction: transaction.transactionType === 'payment' ? 'creditReversePayment' : transaction.transactionType === 'disbursement' ? 'creditDeleteContract' : null,
        canDeleteCreditContract: transaction.transactionType === 'disbursement' && !(state.creditTransactions || []).some(item => item.creditId === transaction.creditId && item.transactionType === 'payment'),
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
    const creditFinanceIncome = sumParts(creditRows.filter(row => row.direction === 'income'), 'interest');
    const creditFinanceFeesIncome = sumParts(creditRows.filter(row => row.direction === 'income'), 'fees');
    const creditFinanceExpense = sumParts(creditRows.filter(row => row.direction === 'expense'), 'interest');
    const creditFinanceFeesExpense = sumParts(creditRows.filter(row => row.direction === 'expense'), 'fees');
    const financeIncome = creditFinanceIncome + creditFinanceFeesIncome;
    const financeExpense = creditFinanceExpense + creditFinanceFeesExpense;
    const incomes = legacyRows.filter(r => r.direction === 'income');
    const expenses = [
      ...legacyRows.filter(r => r.direction === 'expense' && r.source !== 'payments'),
      ...legacyRows.filter(r => r.source === 'payments')
        .map(row => ({
          ...row,
          cat: 'Gastos financieros',
          amount: Number(row.parts.interest || 0) + Number(row.parts.fees || 0),
        }))
        .filter(row => row.amount > 0),
      ...creditRows.filter(row => row.direction === 'expense' && Number(row.parts.interest || 0) + Number(row.parts.fees || 0) > 0)
        .map(row => ({ ...row, uid: `credit-expense:${row.id}`, cat: 'Intereses y cargos de créditos', amount: Number(row.parts.interest || 0) + Number(row.parts.fees || 0) })),
    ];
    // El flujo de caja conserva el total real pagado, incluido el capital.
    const incoming = sum(rows.filter(r => r.direction === 'income'));
    const outgoing = sum(rows.filter(r => r.direction === 'expense'));
    // Los préstamos recibidos son financiación, no ingreso económico.
    const ownLegacyIncome = sum(incomes.filter(i => i.kind !== 'loan'));
    // Los ingresos propios ya se registran netos; no se vuelve a descontar su costo.
    // Los intereses recibidos se muestran como ingreso financiero separado, no como ingreso propio.
    const ownIncome = ownLegacyIncome;
    // En pagos de deudas solo intereses y cargos son gasto; el capital reduce el pasivo.
    const legacyExpenseTotal = sum(expenses.filter(e => e.source !== 'creditTransactions'));
    const legacyFinanceExpense = sum(expenses.filter(e => e.source === 'payments'));
    const ordinaryExpense = legacyExpenseTotal - legacyFinanceExpense;
    const interestAndFees = legacyFinanceExpense + financeExpense;
    // Solo cuenta como deuda pagada el dinero que salió de caja para pagar un crédito por pagar.
    // Los pagos recibidos de créditos por cobrar son recuperaciones, no deuda pagada.
    const creditPayments = sum(creditRows.filter(row => row.transactionType === 'payment' && row.direction === 'expense'));
    return {
      rows, expenses, incomes, incoming, outgoing,
      result: ownLegacyIncome - legacyExpenseTotal + financeIncome - financeExpense,
      cashFlow: incoming - outgoing,
      ownIncome,
      netIncome: ownIncome,
      debtPaid: sum(legacyRows.filter(e => e.source === 'payments')) + creditPayments,
      financeIncome, financeExpense, ordinaryExpense, interestAndFees,
    };
  }
  function validatePayment(p) {
    const split = parts(p);
    if (!Number.isSafeInteger(p.amount) || p.amount <= 0) throw Error('El valor debe ser un número positivo en pesos.');
    if (Object.values(split).some(v => !Number.isSafeInteger(v) || v < 0) || !['capital', 'interest', 'fees'].every(k => Number.isSafeInteger(split[k])) || split.capital + split.interest + split.fees !== p.amount)
      throw Error('Capital, intereses y cargos deben sumar exactamente el total pagado.');
  }
  return { sum, parts, movements, month, validatePayment };
})();