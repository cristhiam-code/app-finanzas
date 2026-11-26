// CÁLCULOS: saldo, interés y cuotas pendientes de cada deuda
function interestModeIsPercentage(debt) {
  return debt.interestMode === "percentage";
}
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
      const balanceType = ["principal_only", "consolidated_includes_interest", "unknown"].includes(d.balanceType) ? d.balanceType : "unknown";
      const interestStatus = ["accruing", "frozen", "none", "unknown"].includes(d.interestStatus) ? d.interestStatus : "unknown";
      const interestBase = ["current_principal", "original_principal", "consolidated_balance", "fixed_amount", "unknown"].includes(d.interestBase) ? d.interestBase : "unknown";
      const profileKnown = d.debtProfileVersion === 1 && interestStatus !== "unknown";
      const baseCompatible = interestBase === "fixed_amount" ||
        (balanceType === "principal_only" && ["current_principal", "original_principal"].includes(interestBase)) ||
        (balanceType === "consolidated_includes_interest" && interestBase === "consolidated_balance");
      const interestEstimateKnown = unclassifiedPaymentAmount === 0 && profileKnown &&
        (interestStatus !== "accruing" || (interestBase !== "unknown" && baseCompatible &&
          (balanceType !== "unknown" || interestBase === "fixed_amount")));
      const interestBaseAmount = interestBase === "current_principal" || interestBase === "consolidated_balance"
        ? bal
        : interestBase === "original_principal" ? Number(d.initialAmount || 0) : 0;
      const estimatedMonthlyInterest = !interestEstimateKnown || interestStatus !== "accruing" ? 0 :
        interestBase === "fixed_amount" ? Math.max(0, Number(d.monthlyInterest) || 0) :
        interestModeIsPercentage(d) ? interestBaseAmount * Math.max(0, Number(d.interestRate) || 0) / 100 / (d.interestPeriod === "annual" ? 12 : 1) : 0;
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
        balanceType,
        interestStatus,
        interestBase,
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
