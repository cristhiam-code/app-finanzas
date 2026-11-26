// CÁLCULOS: saldo, interés y cuotas pendientes de cada deuda
function interestModeIsPercentage(debt) {
  return debt.interestMode === "percentage";
}
function calc() {
  const mkey = mk();
  const linkedLegacyDebtIds = Finance.linkedLegacyDebtIds(S);
  const ds = [...S.debts]
    .filter(debt => !linkedLegacyDebtIds.has(debt.id))
    .sort((a, b) => a.priority - b.priority)
    .map((d) => {
      const p = S.payments.filter((x) => x.debtId === d.id),
        cap = p.reduce((s, x) => s + Finance.parts(x).capital, 0),
        balanceReduction = p.reduce((s, x) => s + Finance.parts(x).balanceReduction, 0),
        int = p.reduce((s, x) => s + Finance.parts(x).interest, 0),
        unclassifiedPayments = p.filter(x => !Finance.parts(x).allocationKnown),
        unclassifiedPaymentAmount = unclassifiedPayments.reduce((total, x) => {
          const split = Finance.parts(x);
          return total + Math.max(0, Number(x.amount || 0) - (split.balanceReductionKnown ? split.balanceReduction : 0));
        }, 0),
        unclassifiedPaymentCount = unclassifiedPayments.length,
        balanceReductionUnknown = p.some(x => !Finance.parts(x).balanceReductionKnown);
      const cardCharges = d.kind === "credit_card"
        ? S.expenses.filter(x => x.paymentMethod === "credit_card" && x.debtId === d.id).reduce((s, x) => s + Number(x.amount || 0), 0)
        : 0;
      const balanceLimit = Number(d.initialAmount || 0) + cardCharges;
      const balanceOverpaid = balanceReduction > balanceLimit;
      const bal = Math.max(0, balanceLimit - balanceReduction),
        act = bal > 0 || balanceOverpaid;
      const balanceType = ["principal_only", "consolidated_includes_interest", "unknown"].includes(d.balanceType) ? d.balanceType : "unknown";
      const monthPayments = p.filter(x => String(x.date || "").startsWith(mkey));
      const intM = monthPayments.reduce((s, x) => s + Finance.parts(x).interest, 0);
      const cuM = monthPayments.reduce((s, x) => s + Finance.parts(x).capital, 0);
      const scheduledInstallmentsThisMonth = typeof window !== "undefined" && window.DebtSchedule && d.firstDueDate
        ? window.DebtSchedule.inMonth(d, mkey).length
        : (d.installmentAmount ? 1 : 0);
      // Un saldo consolidado incluye capital e intereses: installmentAmount no puede tratarse como capital.
      const consolidatedInstallmentUnclassified = balanceType === "consolidated_includes_interest" && Number(d.installmentAmount || 0) > 0;
      const installmentDueKnown = unclassifiedPaymentCount === 0 && !consolidatedInstallmentUnclassified;
      const monthBalanceReduction = monthPayments.reduce((sum, payment) => sum + Finance.parts(payment).balanceReduction, 0);
      const monthCardCharges = d.kind === "credit_card"
        ? S.expenses.filter(x => x.paymentMethod === "credit_card" && x.debtId === d.id && String(x.date || "").startsWith(mkey))
            .reduce((sum, x) => sum + Number(x.amount || 0), 0)
        : 0;
      const openingBalanceThisMonth = Math.max(0, bal + monthBalanceReduction - monthCardCharges);
      const scheduledCapitalThisMonth = consolidatedInstallmentUnclassified ? 0 : Math.min(
        Math.max(0, Number(d.installmentAmount || 0) * scheduledInstallmentsThisMonth),
        openingBalanceThisMonth
      );
      const interestStatus = ["accruing", "frozen", "none", "unknown"].includes(d.interestStatus) ? d.interestStatus : "unknown";
      const interestBase = ["current_principal", "original_principal", "consolidated_balance", "fixed_amount", "unknown"].includes(d.interestBase) ? d.interestBase : "unknown";
      const profileKnown = d.debtProfileVersion === 1 && interestStatus !== "unknown";
      const baseCompatible = interestBase === "fixed_amount" ||
        (balanceType === "principal_only" && ["current_principal", "original_principal"].includes(interestBase)) ||
        (balanceType === "consolidated_includes_interest" && interestBase === "consolidated_balance");
      const interestEstimateKnown = unclassifiedPaymentCount === 0 && profileKnown &&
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
          act && installmentDueKnown && d.installmentAmount
            ? Math.max(0, scheduledCapitalThisMonth - cuM)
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
        unclassifiedPaymentCount,
        balanceReduction,
        balanceProvisional: balanceReductionUnknown || balanceOverpaid,
        balanceOverpaid,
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
        scheduledInstallmentsThisMonth,
        scheduledCapitalThisMonth,
        cuPerInstallment: act && installmentDueKnown && d.installmentAmount ? Math.min(Number(d.installmentAmount), bal) : 0,
        installmentDueKnown,
        estimatedMonthlyInterest,
        rate: d.interestMode === "percentage"
          ? Math.max(0, Number(d.interestRate) || 0)
          : d.monthlyInterest && bal > 0 ? (d.monthlyInterest / bal) * 100 : 0,
      };
    });
  return ds;
}
