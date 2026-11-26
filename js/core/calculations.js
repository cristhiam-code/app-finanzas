// CÁLCULOS: saldo, interés y cuotas pendientes de cada deuda
function calc() {
  const mkey = mk();
  const ds = [...S.debts]
    .sort((a, b) => a.priority - b.priority)
    .map((d) => {
      const p = S.payments.filter((x) => x.debtId === d.id && !x.isVoided),
        cap = p.reduce((s, x) => s + Finance.parts(x, d).capital, 0),
        int = p.reduce((s, x) => s + Finance.parts(x, d).interest, 0);
      const bal = Math.max(0, d.initialAmount - cap),
        act = bal > 0;
      const intM = p.filter(x => x.date.startsWith(mkey)).reduce((s, x) => s + Finance.parts(x, d).interest, 0),
        cuM = p.filter(x => x.date.startsWith(mkey) && (x.type === "cuota" || x.parts)).reduce((s, x) => s + Finance.parts(x, d).capital, 0);
      const intDue = act ? Math.max(0, (d.monthlyInterest || 0) - intM) : 0,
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
        interestStatus: d.interestStatus === "confirmed" ? "confirmed" : "estimated",
        interestEvidence: String(d.interestEvidence || ""),
        interestLabel: d.interestStatus === "confirmed" ? "Interés confirmado según soporte registrado" : "Interés estimado · pendiente de verificación",
        cap,
        int,
        bal,
        act,
        intDue,
        cuDue,
        done,
        remainingInstallments,
        rate: d.monthlyInterest && bal > 0
          ? (d.monthlyInterest / bal) * 100
          : 0,
      };
    });
  return ds;
}
