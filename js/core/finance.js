// Una sola definición de ingresos y salidas para toda la aplicación.
globalThis.Finance = (() => {
  const sum = (rows, key = 'amount') => rows.reduce((total, row) => total + Number(row[key] || 0), 0);
  function parts(payment) {
    if (payment.parts) return payment.parts;
    return { capital: payment.type === 'interes' ? 0 : Number(payment.amount || 0), interest: payment.type === 'interes' ? Number(payment.amount || 0) : 0, fees: 0 };
  }
  function movements(state) {
    const debtName = id => state.debts.find(d => d.id === id)?.name || 'Deuda archivada';
    return [
      ...state.expenses.map(e => ({ ...e, uid: `expense:${e.id}`, title: e.note || e.cat, direction: 'expense', source: 'expenses', action: 'editExp', deleteAction: 'delExp' })),
      ...state.payments.map(p => ({ ...p, uid: `payment:${p.id}`, title: debtName(p.debtId), cat: 'Pagos de deudas', direction: 'expense', source: 'payments', action: 'editPay', deleteAction: 'delPay', parts: parts(p) })),
      ...state.incomes.map(i => ({ ...i, uid: `income:${i.id}`, title: i.source, cat: i.kind === 'loan' ? 'Préstamo recibido' : 'Ingreso', amount: Number(i.gross || 0), direction: 'income', source: 'incomes', action: 'editInc', deleteAction: 'delInc' })),
      ...state.incomes.filter(i => Number(i.cost) > 0).map(i => ({ ...i, uid: `cost:${i.id}`, title: `Costo · ${i.source}`, cat: 'Costos de ingresos', amount: Number(i.cost), direction: 'expense', source: 'incomeCost', action: 'editInc', deleteAction: null })),
    ].sort((a, b) => b.date.localeCompare(a.date) || a.uid.localeCompare(b.uid));
  }
  function month(state, key, allMovements = movements(state)) {
    const rows = allMovements.filter(r => r.date.startsWith(key));
    const expenses = rows.filter(r => r.direction === 'expense');
    const incomes = rows.filter(r => r.direction === 'income');
    const incoming = sum(incomes), outgoing = sum(expenses);
    return { rows, expenses, incomes, incoming, outgoing, result: incoming - outgoing,
      ownIncome: sum(incomes.filter(i => i.kind !== 'loan')),
      netIncome: sum(incomes.filter(i => i.kind !== 'loan')) - sum(expenses.filter(e => e.source === 'incomeCost')),
      debtPaid: sum(expenses.filter(e => e.source === 'payments')) };
  }
  function validatePayment(p) {
    const split = parts(p);
    if (!Number.isSafeInteger(p.amount) || p.amount <= 0) throw Error('El valor debe ser un número positivo en pesos.');
    if (Object.values(split).some(v => !Number.isSafeInteger(v) || v < 0) || !['capital', 'interest', 'fees'].every(k => Number.isSafeInteger(split[k])) || split.capital + split.interest + split.fees !== p.amount)
      throw Error('Capital, intereses y cargos deben sumar exactamente el total pagado.');
  }
  return { sum, parts, movements, month, validatePayment };
})();
