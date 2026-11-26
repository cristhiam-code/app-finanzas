// CÁLCULOS: saldo, interés y cuotas pendientes de cada deuda
function calc() {
  const mkey = mk();
  const ds = [...S.debts]
    .sort((a, b) => a.priority - b.priority)
    .map((d) => {
      const p = S.payments.filter((x) => x.debtId === d.id),
        cap = p.reduce((s, x) => s + Finance.parts(x).capital, 0),
        int = p.reduce((s, x) => s + Finance.parts(x).interest, 0),
        unclassifiedPaymentAmount = p.filter(x => !Finance.parts(x).allocationKnown)
          .reduce((total, x) => total + Number(x.amount || 0), 0);
      const cardCharges = d.kind === "credit_card"
        ? S.expenses.filter(x => x.paymentMethod === "credit_card" && x.debtId === d.id).reduce((s, x) => s + Number(x.amount || 0), 0)
        : 0;
      const bal = Math.max(0, d.initialAmount + cardCharges - cap),
        act = bal > 0;
      const intM = p.filter(x => x.date.startsWith(mkey)).reduce((s, x) => s + Finance.parts(x).interest, 0),
        cuM = p.filter(x => x.date.startsWith(mkey) && (x.type === "cuota" || x.parts)).reduce((s, x) => s + Finance.parts(x).capital, 0);
      const interestEstimateKnown = unclassifiedPaymentAmount === 0;
      const estimatedMonthlyInterest = !interestEstimateKnown ? 0 : d.interestMode === "percentage"
        ? bal * Math.max(0, Number(d.interestRate) || 0) / 100 / (d.interestPeriod === "annual" ? 12 : 1)
        : Math.max(0, Number(d.monthlyInterest) || 0);
      const intDue = act && interestEstimateKnown ? Math.max(0, estimatedMonthlyInterest - intM) : 0,
        cuDue =
          act && d.installmentAmount
            ? Math.max(0, Math.min(d.installmentAmount, bal) - cuM)
            : 0;
      const done = d.totalInstallments
        ? (bal === 0
            ? d.totalInstallments
            : Math.min(d.totalInstallments, Math.floor(cap / (d.installmentAmount || Infinity))))
        : 0;
      const remainingInstallments = d.totalInstallments
        ? Math.max(0, d.totalInstallments - done)
        : null;
      return {
        ...d,
        cap,
        int,
        unclassifiedPaymentAmount,
        balanceProvisional: unclassifiedPaymentAmount > 0,
        interestEstimateKnown,
        bal,
        act,
        intDue,
        cuDue,
        done,
        remainingInstallments,
        estimatedMonthlyInterest,
        rate: d.interestMode === "percentage"
          ? Math.max(0, Number(d.interestRate) || 0)
          : d.monthlyInterest && bal > 0 ? (d.monthlyInterest / bal) * 100 : 0,
      };
    });
  return ds;
}
