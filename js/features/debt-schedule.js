// CALENDARIO DE DEUDAS: fechas civiles locales, sin alterar cálculos financieros.
(function () {
  const isoDate = value => /^\d{4}-\d{2}-\d{2}$/.test(String(value || ""));
  const parse = value => {
    if (!isoDate(value)) return null;
    const [y,m,d] = value.split("-").map(Number);
    const date = new Date(y, m - 1, d);
    return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d ? date : null;
  };
  const format = date => [date.getFullYear(), String(date.getMonth()+1).padStart(2,"0"), String(date.getDate()).padStart(2,"0")].join("-");
  const addDays = (date, days) => { const next = new Date(date); next.setDate(next.getDate()+days); return next; };
  const monthDate = (year, month, day) => new Date(year, month, Math.min(day, new Date(year, month+1, 0).getDate()));
  function next(debt, today = new Date()) {
    const start = parse(debt.firstDueDate);
    if (!start) return null;
    const base = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    const type = debt.paymentFrequency || "monthly";
    if (type === "once") return start;
    if (type === "custom") {
      const dates = (debt.dueDates || []).map(parse).filter(Boolean).sort((a,b)=>a-b);
      return dates.find(date => date >= base) || (dates.length ? dates[dates.length-1] : null);
    }
    if (type === "weekly" || type === "biweekly") {
      const step = type === "weekly" ? 7 : 15;
      const elapsed = Math.max(0, Math.floor((base - start) / 86400000));
      return addDays(start, Math.ceil(elapsed / step) * step);
    }
    if (type === "semi_monthly") {
      const days = [Number(debt.dueDay), Number(debt.secondDueDay)].filter(x=>x>=1 && x<=31).sort((a,b)=>a-b);
      if (days.length !== 2) return start;
      for (let offset=0; offset<240; offset++) {
        const month = new Date(base.getFullYear(), base.getMonth()+offset, 1);
        for (const day of days) {
          const candidate = monthDate(month.getFullYear(), month.getMonth(), day);
          if (candidate >= base && candidate >= start) return candidate;
        }
      }
      return null;
    }
    // Mensual: conserva el día de la fecha inicial y ajusta meses cortos.
    for (let offset=0; offset<240; offset++) {
      const month = new Date(base.getFullYear(), base.getMonth()+offset, 1);
      const candidate = monthDate(month.getFullYear(), month.getMonth(), start.getDate());
      if (candidate >= base && candidate >= start) return candidate;
    }
    return null;
  }
  window.DebtSchedule = { next, parse, format, addDays };
})();
