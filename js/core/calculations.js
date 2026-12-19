// CÁLCULOS: saldo, interés y cuotas pendientes de cada deuda
function monthlyDebtDueDate(debt, monthKey) {
  if (!/^\d{4}-\d{2}$/.test(monthKey || "")) return null;
  const [year, month] = monthKey.split("-").map(Number);
  if (month < 1 || month > 12) return null;
  let anchorDay;
  if (debt.firstDueDate) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(debt.firstDueDate)) return null;
    const [firstYear, firstMonth, firstDay] = debt.firstDueDate.split("-").map(Number);
    const firstDate = new Date(Date.UTC(firstYear, firstMonth - 1, firstDay));
    if (firstDate.getUTCFullYear() !== firstYear || firstDate.getUTCMonth() !== firstMonth - 1 || firstDate.getUTCDate() !== firstDay) return null;
    if (monthKey < debt.firstDueDate.slice(0, 7)) return null;
    anchorDay = firstDay;
  } else {
    anchorDay = Number(debt.dueDay);
    if (!Number.isInteger(anchorDay) || anchorDay < 1 || anchorDay > 31) return null;
  }
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return monthKey + "-" + String(Math.min(anchorDay, lastDay)).padStart(2, "0");
}

function calc() {
  const mkey = mk();
  const ds = [...S.debts]
    .sort((a, b) => a.priority - b.priority)
    .map((d) => {
      const p = S.payments.filter((x) => x.debtId === d.id),
        fixedPayments = p.filter(x => x.paymentKind !== "extra_principal"),
        cap = p.reduce((s, x) => s + Finance.parts(x).capital, 0),
        fixedCap = fixedPayments.reduce((s, x) => s + Finance.parts(x).capital, 0),
        int = p.reduce((s, x) => s + Finance.parts(x).interest, 0);
      const bal = Math.max(0, d.initialAmount - cap),
        act = bal > 0;
      const intM = p.filter(x => x.date.startsWith(mkey)).reduce((s, x) => s + Finance.parts(x).interest, 0),
        cuM = fixedPayments.filter(x => x.date.startsWith(mkey) && (x.type === "cuota" || x.parts)).reduce((s, x) => s + Finance.parts(x).capital, 0);
      const dueDate = monthlyDebtDueDate(d, mkey);
      const beforeFirstDue = !!(d.firstDueDate && /^\d{4}-\d{2}-\d{2}$/.test(d.firstDueDate) && mkey < d.firstDueDate.slice(0, 7));
      // Una deuda con fecha de primer pago no genera intereses exigibles en meses anteriores.
      // Los registros antiguos sin fecha conservan su comportamiento para no alterar saldos existentes.
      const interestStarted = !d.firstPaymentDate || mkey >= d.firstPaymentDate.slice(0, 7);
      // Con fecha de inicio, el interés no pagado de meses anteriores se acumula.
      // Se cuenta lo pagado desde el mes de inicio; un pago adelantado descuenta meses siguientes.
      const startKey = d.firstDueDate ? d.firstDueDate.slice(0, 7) : d.firstPaymentDate ? d.firstPaymentDate.slice(0, 7) : null;
      let intDue = 0;
      if (act && !beforeFirstDue && interestStarted) {
        if (startKey && /^\d{4}-\d{2}$/.test(startKey) && mkey >= startKey) {
          const months = (Number(mkey.slice(0, 4)) - Number(startKey.slice(0, 4))) * 12 + Number(mkey.slice(5)) - Number(startKey.slice(5)) + 1;
          const paidSince = p
            .filter(x => x.date.slice(0, 7) >= startKey && x.date.slice(0, 7) <= mkey)
            .reduce((s, x) => s + Finance.parts(x).interest, 0);
          intDue = Math.max(0, months * (d.monthlyInterest || 0) - paidSince);
        } else {
          intDue = Math.max(0, (d.monthlyInterest || 0) - intM);
        }
      }
      // Parte que excede el interés de un solo mes: lo que viene de meses anteriores.
      const intBehind = Math.max(0, intDue - (d.monthlyInterest || 0));
      const cuDue =
        act && !beforeFirstDue && d.installmentAmount
          ? Math.max(0, Math.min(d.installmentAmount, bal) - cuM)
          : 0;
      const done = d.totalInstallments
        ? (bal === 0
            ? d.totalInstallments
            : Math.min(d.totalInstallments, Math.floor(fixedCap / (d.installmentAmount || Infinity))))
        : 0;
      const remainingInstallments = d.totalInstallments
        ? Math.max(0, d.totalInstallments - done)
        : null;
      return {
        ...d,
        cap,
        int,
        bal,
        act,
        intDue,
        intBehind,
        cuDue,
        dueDate,
        done,
        remainingInstallments,
        rate: d.monthlyInterest && bal > 0
          ? (d.monthlyInterest / bal) * 100
          : 0,
      };
    });
  return ds;
} 