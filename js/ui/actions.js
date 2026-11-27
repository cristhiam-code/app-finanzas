// ACCIONES: formularios y botones (agregar, editar, borrar, copia de seguridad)
function checkOpen(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || "")) throw Error("Selecciona una fecha válida.");
  if ((S.closed || {})[date.slice(0, 7)]) throw Error("Ese mes está cerrado. Reábrelo antes de hacer cambios.");
}

function assertLegacyDebtNotMigrated(debtId) {
  if (debtId && Finance.linkedLegacyDebtIds(S).has(debtId)) {
    throw Error("Esta deuda fue trasladada al módulo de créditos. Su historial anterior está protegido; registra los pagos nuevos en el crédito actual.");
  }
}
const rateValue = value => {
  const rate = Number(String(value ?? "").trim().replace(",", "."));
  if (!Number.isFinite(rate) || rate < 0) throw Error("Escribe una tasa válida, por ejemplo 2,5 o 24.");
  return rate;
};

function enhanceDebtForm() {
  const f = $("f");
  if (!f || !$("field-name")) return;
  f.classList.add("guided-debt-form");
  const groups = [
    { id:"debt-basic", title:"Datos de la deuda", intro:"Registra a quién le debes y cuánto debes hoy.", keys:["name","kind","repaymentStyle","ia","balanceType","frequency","firstDueDate"] },
    { id:"debt-interest", title:"Condiciones de intereses", intro:"Completa esta parte solo si te siguen cobrando intereses.", keys:["interestBase","interestMode","rate","period","mi"] },
    { id:"debt-schedule", title:"Detalles de cuotas (opcional)", intro:"Si tienes un acuerdo de cuotas, completa estos datos.", keys:["ca","tc","dd","secondDueDay","dueDates"] }
  ];
  const nodes={};
  for(const group of groups) for(const key of group.keys){
    const label=f.querySelector('label[for="field-'+key+'"]'), control=$("field-"+key);
    if(!label||!control)continue;
    const wrap=document.createElement("div"); wrap.className="guided-debt-field";
    label.parentNode.insertBefore(wrap,label); wrap.append(label,control);
    if(control.nextElementSibling?.classList.contains("field-help"))wrap.append(control.nextElementSibling);
    nodes[key]=wrap;
  }
  const statusLabel=f.querySelector('label[for="field-interestStatus"]');
  const statusControl=$("field-interestStatus");
  if(statusLabel)statusLabel.hidden=true;
  if(statusControl)statusControl.hidden=true;
  const intro=document.createElement("p"); intro.className="guided-debt-intro";
  intro.textContent="No necesitas conocer todos los datos. Responde lo que sabes; NÚCLEO no supondrá tasas ni condiciones.";
  f.querySelector(".form-header")?.after(intro);
  for(const group of groups){
    const section=document.createElement(group.id==="debt-schedule"?"details":"section");
    section.className="guided-debt-section"; section.id=group.id;
    const heading=document.createElement(group.id==="debt-schedule"?"summary":"div");
    heading.className="guided-debt-heading";
    const strong=document.createElement("strong"); strong.textContent=group.title;
    const span=document.createElement("span"); span.textContent=group.intro;
    heading.append(strong,span); section.append(heading);
    const body=document.createElement("div"); body.className="guided-debt-fields";
    for(const key of group.keys)if(nodes[key])body.append(nodes[key]);
    section.append(body);
    f.insertBefore(section,f.querySelector(".form-actions"));
  }
  const visible=(key,on)=>{if(nodes[key])nodes[key].hidden=!on;};
  const refresh=()=>{
    const repayment=$("field-repaymentStyle")?.value||"unknown";
    const status=repayment==="no_interest"?"none":repayment==="frozen"?"frozen":["interest_only","variable_split","fixed_installment"].includes(repayment)?"accruing":"unknown";
    if($("field-interestStatus"))$("field-interestStatus").value=status;
    const mode=$("field-interestMode")?.value||"percentage";
    const frequency=$("field-frequency")?.value||"monthly";
    const active=status==="accruing";
    const interestSection=$("debt-interest");
    if(interestSection)interestSection.hidden=!active;
    visible("interestBase",active); visible("interestMode",active);
    visible("rate",active&&mode==="percentage"); visible("period",active&&mode==="percentage");
    visible("mi",active&&mode==="fixed");
    visible("secondDueDay",frequency==="semi_monthly");
    visible("dueDates",frequency==="custom");
    visible("dd",frequency==="monthly"||frequency==="semi_monthly");
    const tip=f.querySelector(".guided-debt-intro");
    if(tip)tip.textContent=status==="unknown"?"Si no conoces las condiciones, déjalas por confirmar. NÚCLEO no estimará intereses.":status==="none"||status==="frozen"?"No necesitas completar tasas: esta deuda no genera nuevos intereses.":"Completa solo las condiciones que realmente te cobran.";
  };
  ["repaymentStyle","interestMode","frequency"].forEach(k=>$( "field-"+k)?.addEventListener("change",refresh));
  refresh();
}
const A = {
  addDebt: () => {
    const recordId = crypto.randomUUID();
    const result = form(
      "Agregar deuda",
      [
        { k: "name", l: "¿A quién le debes?", t: "text" },
        { k: "kind", l: "¿Qué tipo de deuda es?", opts: [["loan", "Préstamo u otra deuda"], ["credit_card", "Tarjeta de crédito"]], v: "loan", help: "Selecciona tarjeta para registrar compras a crédito y pagos sin duplicar gastos." },
        { k: "repaymentStyle", l: "¿Cómo funciona el pago de esta deuda?", opts: [["interest_only","Pago solo intereses"],["variable_split","Pago capital e intereses"],["fixed_installment","Pago una cuota fija"],["no_interest","No genera intereses"],["frozen","Los intereses quedaron congelados"],["unknown","No conozco las condiciones"]], v: "unknown", help: "Esto orienta a NÚCLEO. El desglose real se confirma en cada pago." },
        { k: "ia", l: "¿Cuánto debes actualmente? (COP)", help: "Es el total pendiente en la fecha de inicio. Si ya incluye intereses acumulados, indícalo en el tipo de saldo." },
        { k: "balanceType", l: "¿Ese saldo incluye intereses anteriores?", opts: [["principal_only", "Solo debo capital; no incluye intereses"], ["consolidated_includes_interest", "El total ya incluye intereses anteriores"], ["unknown", "No estoy seguro"]], v: "unknown", help: "No cambia el valor registrado; le indica a NÚCLEO qué puede calcular con seguridad." },
        { k: "interestStatus", l: "¿Te siguen cobrando intereses?", opts: [["accruing", "Sí, siguen aumentando"], ["frozen", "No: los intereses quedaron congelados"], ["none", "No genera intereses"], ["unknown", "No lo sé / debo confirmarlo"]], v: "unknown" },
        { k: "interestBase", l: "¿Cómo calculan esos intereses?", opts: [["current_principal", "Sobre el capital que aún debo"], ["original_principal", "Sobre el valor original del préstamo"], ["consolidated_balance", "Sobre el total actual que debo"], ["fixed_amount", "Me cobran un valor fijo en pesos"], ["unknown", "No lo sé"]], v: "unknown", help: "No elijas una base por suposición. Confirma las condiciones con el acreedor." },
        { k: "interestMode", l: "¿Te cobran un porcentaje o un valor fijo?", opts: [["percentage", "Porcentaje"], ["fixed", "Valor fijo en pesos"]], v: "percentage" },
        { k: "rate", l: "¿Qué porcentaje te cobran?", help: "Se calcula sobre el capital pendiente. Si eliges tasa anual, se divide entre 12 para estimar el mes." },
        { k: "period", l: "¿Cada cuánto se aplica ese porcentaje?", opts: [["monthly", "Mensual"], ["annual", "Anual"]], v: "monthly" },
        { k: "mi", l: "¿Cuánto te cobran de interés fijo al mes? (COP)", help: "Se conserva para deudas con interés fijo expresado en pesos." },
        { k: "ca", l: "¿Cuánto capital pagas en cada cuota? (opcional)", help: "Valor de capital de cada vencimiento según la frecuencia seleccionada. Los intereses se registran por separado." },
        { k: "tc", l: "¿Cuántas cuotas acordaron? (opcional)" },
        { k: "frequency", l: "¿Cada cuánto pagas?", opts: [["monthly","Mensual"],["once","Pago único"],["biweekly","Cada 15 días"],["semi_monthly","Dos veces al mes"],["weekly","Semanal"],["custom","Fechas personalizadas"]], v: "monthly" },
        { k: "firstDueDate", l: "¿Cuándo es el próximo pago?", t: "date", v: today(), help: "Evita calcular mora usando un día anterior a la fecha real del primer pago." },
        { k: "secondDueDay", l: "Segundo día de pago (solo dos veces al mes)", help: "Ejemplo: 5 y 20. Ajustamos el día al último día de los meses cortos." },
        { k: "dueDates", l: "Fechas personalizadas (AAAA-MM-DD, separadas por coma)", t: "text", help: "Ejemplo: 2026-12-05, 2027-01-10, 2027-02-15." },
        { k: "dd", l: "Día del mes en que se paga, 1 a 31 (opcional)" },
      ],
      async (v) => {
        if (!v.name.trim() || (v.kind === "credit_card" ? num(v.ia) < 0 : !num(v.ia)))
          throw Error("Escribe el nombre y un saldo inicial válido. Una tarjeta nueva puede comenzar en cero.");
        const balanceType = ["principal_only", "consolidated_includes_interest", "unknown"].includes(v.balanceType) ? v.balanceType : "unknown";
        const interestStatus = ["accruing", "frozen", "none", "unknown"].includes(v.interestStatus) ? v.interestStatus : "unknown";
        const interestBase = ["current_principal", "original_principal", "consolidated_balance", "fixed_amount", "unknown"].includes(v.interestBase) ? v.interestBase : "unknown";
        const interestMode = v.interestMode === "fixed" ? "fixed" : "percentage";
        if (interestStatus === "accruing" && balanceType === "consolidated_includes_interest" && interestBase === "current_principal")
          throw Error("El saldo consolidado incluye intereses; no lo podemos tratar como capital pendiente.");
        if (interestStatus === "accruing" && interestMode === "fixed" && interestBase !== "fixed_amount")
          throw Error("Un interés fijo en pesos debe usar la base 'Valor fijo en pesos'.");
        if (interestStatus === "accruing" && interestMode === "percentage" && interestBase === "fixed_amount")
          throw Error("Un interés porcentual necesita una base de saldo, no un valor fijo.");
        const interestRate = interestMode === "percentage" ? rateValue(v.rate) : 0;
        const installmentAmount = num(v.ca);
        const totalInstallments = num(v.tc);
        const dueDay = num(v.dd);
        if (totalInstallments && !installmentAmount)
          throw Error("Indica el capital de cada cuota si vas a registrar el número de cuotas.");
        if (v.dd !== "" && (dueDay < 1 || dueDay > 31))
          throw Error("El día de pago debe estar entre 1 y 31.");
        if (!DebtSchedule.parse(v.firstDueDate)) throw Error("Selecciona la fecha exacta del primer vencimiento.");
        const secondDueDay = num(v.secondDueDay);
        if (v.frequency === "semi_monthly" && (dueDay < 1 || dueDay > 31 || secondDueDay < 1 || secondDueDay > 31 || dueDay === secondDueDay))
          throw Error("Para dos pagos al mes, indica dos días diferentes entre 1 y 31.");
        const dueDates = v.frequency === "custom" ? String(v.dueDates || "").split(",").map(x=>x.trim()).filter(Boolean) : [];
        if (v.frequency === "custom" && (!dueDates.length || dueDates.some(x=>!DebtSchedule.parse(x))))
          throw Error("Escribe fechas personalizadas válidas con formato AAAA-MM-DD.");
        const mx = S.debts.reduce((m, d) => Math.max(m, d.priority || 0), 0);
        await S.db
          .doc("debts/" + recordId)
          .set({
            name: v.name.trim(),
            kind: v.kind === "credit_card" ? "credit_card" : "loan",
            repaymentStyle: ["interest_only","variable_split","fixed_installment","no_interest","frozen","unknown"].includes(v.repaymentStyle) ? v.repaymentStyle : "unknown",
            initialAmount: num(v.ia),
            balanceType,
            interestStatus,
            interestBase,
            debtProfileVersion: 1,
            interestMode,
            interestRate,
            interestPeriod: v.period === "annual" ? "annual" : "monthly",
            monthlyInterest: v.interestMode === "fixed" ? num(v.mi) : 0,
            installmentAmount: installmentAmount || null,
            totalInstallments: totalInstallments || null,
            dueDay: dueDay || null,
            paymentFrequency: v.frequency || "monthly",
            firstDueDate: v.firstDueDate,
            secondDueDay: secondDueDay || null,
            dueDates,
            priority: mx + 1,
          });
      },
    );
    enhanceDebtForm();
    return result;
  },
  editDebt: (i) => {
    assertLegacyDebtNotMigrated(i);
    const d = S.debts.find((x) => x.id === i);
    if (!d) throw Error("No encontramos esa deuda.");
    const hasPayments = S.payments.some(payment => payment.debtId === i) || S.expenses.some(expense => expense.debtId === i && expense.paymentMethod === "credit_card");
    const fields = [
      { k: "name", l: "¿A quién le debes?", t: "text", v: d.name,
        help: hasPayments ? "El capital inicial está protegido porque esta deuda ya tiene pagos registrados." : "" },
      { k: "kind", l: "¿Qué tipo de deuda es?", opts: [["loan", "Préstamo u otra deuda"], ["credit_card", "Tarjeta de crédito"]], v: d.kind || "loan", help: "No cambies el tipo si ya registraste compras o pagos asociados." },
      { k: "repaymentStyle", l: "¿Cómo funciona el pago de esta deuda?", opts: [["interest_only","Pago solo intereses"],["variable_split","Pago capital e intereses"],["fixed_installment","Pago una cuota fija"],["no_interest","No genera intereses"],["frozen","Los intereses quedaron congelados"],["unknown","No conozco las condiciones"]], v: d.repaymentStyle || (d.interestStatus === "none" ? "no_interest" : d.interestStatus === "frozen" ? "frozen" : d.interestStatus === "accruing" ? "variable_split" : "unknown"), help: "Esto orienta a NÚCLEO. El desglose real se confirma en cada pago." },
      ...(!hasPayments ? [{ k: "ia", l: "¿Cuánto debías al comenzar? (COP)", v: d.initialAmount }] : []),
      { k: "balanceType", l: "¿Ese saldo incluye intereses anteriores?", opts: [["principal_only", "Solo debo capital; no incluye intereses"], ["consolidated_includes_interest", "El total ya incluye intereses anteriores"], ["unknown", "No estoy seguro"]], v: d.balanceType || "unknown", help: "Las deudas anteriores aparecen como 'desconocido' hasta que confirmes su composición." },
      { k: "interestStatus", l: "¿Te siguen cobrando intereses?", opts: [["accruing", "Sí, siguen aumentando"], ["frozen", "No: los intereses quedaron congelados"], ["none", "No genera intereses"], ["unknown", "No lo sé / debo confirmarlo"]], v: d.interestStatus || "unknown" },
      { k: "interestBase", l: "¿Cómo calculan esos intereses?", opts: [["current_principal", "Sobre el capital que aún debo"], ["original_principal", "Sobre el valor original del préstamo"], ["consolidated_balance", "Sobre el total actual que debo"], ["fixed_amount", "Me cobran un valor fijo en pesos"], ["unknown", "No lo sé"]], v: d.interestBase || "unknown" },
      { k: "interestMode", l: "¿Te cobran un porcentaje o un valor fijo?", opts: [["fixed", "Valor fijo en pesos"], ["percentage", "Porcentaje"]], v: d.interestMode || "fixed" },
      { k: "rate", l: "¿Qué porcentaje te cobran?", v: d.interestRate || "", help: "Se aplica al capital pendiente. La tasa anual se divide entre 12 para estimar el mes." },
      { k: "period", l: "¿Cada cuánto se aplica ese porcentaje?", opts: [["monthly", "Mensual"], ["annual", "Anual"]], v: d.interestPeriod || "monthly" },
      { k: "mi", l: "¿Cuánto te cobran de interés fijo al mes? (COP)", v: d.monthlyInterest || "" },
      { k: "ca", l: "Capital por cada cuota (sin intereses)", v: d.installmentAmount || "" },
      { k: "tc", l: "¿Cuántas cuotas acordaron? (opcional)", v: d.totalInstallments || "" },
      { k: "dd", l: "Día del mes en que se paga (1 a 31)", v: d.dueDay || "" },
      { k: "frequency", l: "¿Cada cuánto pagas?", opts: [["monthly","Mensual"],["once","Pago único"],["biweekly","Cada 15 días"],["semi_monthly","Dos veces al mes"],["weekly","Semanal"],["custom","Fechas personalizadas"]], v: d.paymentFrequency || "monthly" },
      { k: "firstDueDate", l: "¿Cuándo es el próximo pago?", t: "date", v: d.firstDueDate || today(), help: "Al editar una deuda antigua, confirma aquí su próximo primer vencimiento real." },
      { k: "secondDueDay", l: "Segundo día de pago (solo dos veces al mes)", v: d.secondDueDay || "", help: "Ejemplo: 5 y 20." },
      { k: "dueDates", l: "Fechas personalizadas (AAAA-MM-DD, separadas por coma)", t: "text", v: (d.dueDates || []).join(", "), help: "Ejemplo: 2026-12-05, 2027-01-10." },
    ];
    form("Editar deuda", fields, async (v) => {
      const name = v.name.trim();
      if ((d.kind || "loan") !== (v.kind === "credit_card" ? "credit_card" : "loan") && hasPayments) throw Error("No cambies el tipo de una obligación que ya tiene compras o pagos registrados.");
      const initialAmount = hasPayments ? d.initialAmount : num(v.ia);
      const balanceType = ["principal_only", "consolidated_includes_interest", "unknown"].includes(v.balanceType) ? v.balanceType : "unknown";
      const interestStatus = ["accruing", "frozen", "none", "unknown"].includes(v.interestStatus) ? v.interestStatus : "unknown";
      const interestBase = ["current_principal", "original_principal", "consolidated_balance", "fixed_amount", "unknown"].includes(v.interestBase) ? v.interestBase : "unknown";
      const interestMode = v.interestMode === "percentage" ? "percentage" : "fixed";
      if (interestStatus === "accruing" && balanceType === "consolidated_includes_interest" && interestBase === "current_principal")
        throw Error("El saldo consolidado incluye intereses; no lo podemos tratar como capital pendiente.");
      if (interestStatus === "accruing" && interestMode === "fixed" && interestBase !== "fixed_amount")
        throw Error("Un interés fijo en pesos debe usar la base 'Valor fijo en pesos'.");
      if (interestStatus === "accruing" && interestMode === "percentage" && interestBase === "fixed_amount")
        throw Error("Un interés porcentual necesita una base de saldo, no un valor fijo.");
      const interestRate = interestMode === "percentage" ? rateValue(v.rate) : 0;
      const monthlyInterest = num(v.mi);
      const installmentAmount = num(v.ca);
      const totalInstallments = num(v.tc);
      const dueDay = num(v.dd);
      if (!name || (v.kind === "credit_card" ? initialAmount < 0 : !initialAmount)) throw Error("El nombre y el saldo inicial deben ser válidos. Una tarjeta puede comenzar en cero.");
      if (interestMode === "percentage" && interestRate < 0) throw Error("La tasa de interés no puede ser negativa.");
      if (totalInstallments && !installmentAmount)
        throw Error("Indica el capital mensual si vas a registrar el número de cuotas.");
      if (v.dd !== "" && (dueDay < 1 || dueDay > 31))
        throw Error("El día de pago debe estar entre 1 y 31.");
      if (!DebtSchedule.parse(v.firstDueDate)) throw Error("Selecciona la fecha exacta del primer vencimiento.");
      const secondDueDay = num(v.secondDueDay);
      if (v.frequency === "semi_monthly" && (dueDay < 1 || dueDay > 31 || secondDueDay < 1 || secondDueDay > 31 || dueDay === secondDueDay))
        throw Error("Para dos pagos al mes, indica dos días diferentes entre 1 y 31.");
      const dueDates = v.frequency === "custom" ? String(v.dueDates || "").split(",").map(x=>x.trim()).filter(Boolean) : [];
      if (v.frequency === "custom" && (!dueDates.length || dueDates.some(x=>!DebtSchedule.parse(x))))
        throw Error("Escribe fechas personalizadas válidas con formato AAAA-MM-DD.");
      const update = {
        name,
        kind: v.kind === "credit_card" ? "credit_card" : "loan",
        repaymentStyle: ["interest_only","variable_split","fixed_installment","no_interest","frozen","unknown"].includes(v.repaymentStyle) ? v.repaymentStyle : "unknown",
        balanceType,
        interestStatus,
        interestBase,
        debtProfileVersion: 1,
        interestMode,
        interestRate: interestMode === "percentage" ? interestRate : 0,
        interestPeriod: v.period === "annual" ? "annual" : "monthly",
        monthlyInterest: interestMode === "fixed" ? monthlyInterest : 0,
        installmentAmount: installmentAmount || null,
        totalInstallments: totalInstallments || null,
        dueDay: dueDay || null,
        paymentFrequency: v.frequency || "monthly",
        firstDueDate: v.firstDueDate,
        secondDueDay: secondDueDay || null,
        dueDates,
      };
      if (!hasPayments) update.initialAmount = initialAmount;
      try {
        await S.db.doc("debts/" + i).update(update);
      } catch (error) {
        // Una respuesta de red fallida no confirma que Supabase haya rechazado la escritura.
        // Actualiza el snapshot y verifica el registro antes de informar un fallo.
        const networkFailure = error instanceof TypeError ||
          /failed to fetch|fetch failed|network request|networkerror|load failed|offline/i.test(error?.message || "");
        if (networkFailure) {
          try {
            await S.db.refresh();
            const saved = S.debts.find(debt => debt.id === i);
            const confirmed = saved &&
              saved.name === update.name &&
              (saved.interestMode || "fixed") === update.interestMode &&
              saved.balanceType === update.balanceType &&
              saved.interestStatus === update.interestStatus &&
              saved.interestBase === update.interestBase &&
              Number(saved.interestRate || 0) === update.interestRate &&
              (saved.interestPeriod || "monthly") === update.interestPeriod &&
              saved.monthlyInterest === update.monthlyInterest &&
              (saved.installmentAmount ?? null) === update.installmentAmount &&
              (saved.totalInstallments ?? null) === update.totalInstallments &&
              (saved.dueDay ?? null) === update.dueDay &&
              (hasPayments || saved.initialAmount === update.initialAmount);
            if (confirmed) return;
          } catch (verificationError) {
            console.warn("No se pudo verificar la edición de la deuda:", verificationError);
          }
          throw Error("Se interrumpió la conexión y no pudimos confirmar el guardado. Revisa la deuda antes de volver a intentarlo.");
        }
        throw error;
      }
    });
    enhanceDebtForm();
  },
  delDebt: async id => {
    assertLegacyDebtNotMigrated(id);
    if (S.payments.some(p => p.debtId === id)) throw Error("Esta deuda tiene pagos. Consérvala para mantener tu historial.");
    if (confirm("¿Eliminar esta deuda sin pagos?")) await S.db.doc("debts/" + id).delete();
  },
  up: (i) => mv(i, -1),
  dn: (i) => mv(i, 1),
  addPay: id => {
    if (typeof id === "string") assertLegacyDebtNotMigrated(id);
    return expenseForm(null, id || true);
  },
  editPay: id => {
    const payment = S.payments.find(p => p.id === id);
    if (!payment) throw Error("No encontramos ese pago.");
    assertLegacyDebtNotMigrated(payment.debtId);
    return expenseForm(payment, true);
  },
  delPay: async id => {
    const payment = S.payments.find(p => p.id === id);
    if (!payment) throw Error("No encontramos ese pago.");
    assertLegacyDebtNotMigrated(payment.debtId);
    checkOpen(payment.date);
    if (confirm("¿Eliminar este pago? Se recalcularán el saldo de la deuda, la caja y los resultados del período. El movimiento dejará de aparecer en el historial.")) await S.db.doc("payments/" + id).delete();
  },
  addInc: () => incomeForm(),
  editInc: id => incomeForm(S.incomes.find(i => i.id === id)),
  delInc: async id => {
    const income = S.incomes.find(i => i.id === id);
    checkOpen(income.date);
    if (confirm("¿Eliminar este ingreso y su costo asociado, si lo tiene?")) await S.db.doc("incomes/" + id).delete();
  },
  goal: () =>
    form(
      "Meta mensual",
      [{ k: "g", l: "Meta (COP)", v: S.goal }],
      async (v) => {
        if (!num(v.g)) throw Error("Meta inválida");
        await S.db.doc("settings/goal").set({ value: num(v.g) });
      },
    ),
  out: async () => {
    const client = await supaClient();
    const { error } = await client.auth.signOut();
    if (error) throw error;
    location.reload();
  },
};
async function mv(i, dir) {
  const o = [...S.debts].sort((a, b) => a.priority - b.priority),
    x = o.findIndex((d) => d.id === i),
    y = x + dir;
  if (y < 0 || y >= o.length) return;
  const a = o[x],
    b = o[y],
    pa = a.priority,
    pb = b.priority === a.priority ? a.priority + dir : b.priority;
  await S.db.doc("debts/" + a.id).update({ priority: pb });
  await S.db.doc("debts/" + b.id).update({ priority: pa });
}
A.addExp = () => expenseForm();
A.editExp = id => expenseForm(S.expenses.find(e => e.id === id));
A.delExp = async id => {
  const expense = S.expenses.find(e => e.id === id);
  checkOpen(expense.date);
  if (confirm("¿Eliminar este gasto?")) await S.db.doc("expenses/" + id).delete();
};
A.tab = async tab => {
  S.tab = tab;
  render();
  if (tab === "credits" && globalThis.CreditModule) {
    await CreditModule.load({ quiet: true });
    render();
  }
  if (tab === "admin" && S.isAdmin) {
    // Primero muestra los datos en memoria y después actualiza el directorio.
    renderAdminUsers();
    loadAdminUsers().catch(error => {
      const node = $("admin-feedback");
      if (node) node.textContent = error.message || "No se pudo cargar el panel.";
    });
  }
};
A.mprev = () => {
  const [y, m] = (S.viewM || mk()).split("-").map(Number);
  S.viewM = m === 1 ? y - 1 + "-12" : y + "-" + String(m - 1).padStart(2, "0");
  render();
};
A.mnext = () => {
  const [y, m] = (S.viewM || mk()).split("-").map(Number);
  const n = m === 12 ? y + 1 + "-01" : y + "-" + String(m + 1).padStart(2, "0");
  if (n > mk()) return;
  S.viewM = n;
  render();
};
A.close = async () => {
  const k = S.viewM || mk();
  if (k >= mk())
    return alert("Solo se cierran meses pasados. Cuando termine el mes actual, podrás cerrarlo.");
  if ((S.closed || {})[k]) return;
  const month = Finance.month(S, k);
  const provisionalDebt = typeof calc === "function" && calc().some(debt => debt.balanceProvisional);
  if (!month.economicResultComplete || !month.cashFlowComplete || provisionalDebt) {
    const reasons = (month.completenessNotes || []).join(" ");
    const debtReason = provisionalDebt ? " Hay saldos de deuda provisionales o pagos que superan el saldo registrado." : "";
    return alert("No se puede cerrar este mes porque la información financiera está incompleta. " +
      (reasons || "Verifica los pagos y el módulo de créditos antes de cerrar el período.") + debtReason);
  }
  if (
    !confirm(
      `¿Cerrar ${mLabel(k)}?\n\nQuedará bloqueado: no podrás agregar, editar ni borrar ingresos, gastos o pagos de ese mes. Los movimientos se conservan.`,
    )
  )
    return;
  await S.db.doc("settings/closed").update({
    [k]: { at: today(), gastos: month.outgoing, n: month.rows.length },
  });
};
A.open = async () => {
  const k = S.viewM || mk();
  if (!confirm(`¿Reabrir ${mLabel(k)}? Podrás modificar los movimientos de ese mes otra vez.`))
    return;
  const c = { ...(S.closed || {}) };
  delete c[k];
  await S.db.doc("settings/closed").set(c);
};
A.budget = () => {
  const categories = [...new Set([
    ...(S.cats || CATS),
    "Pagos de deudas",
    "Costos de ingresos",
    "Intereses y cargos de deudas",
    "Intereses y cargos de créditos",
    ...Object.keys(S.budget || {}),
  ])];
  return form(
    "Presupuesto mensual",
    categories.map((c, index) => ({ k: "cat" + index, l: c === "Pagos de deudas" ? "Abonos a capital (no gasto económico)" : c, v: (S.budget || {})[c] || "" })),
    async (v) => {
      const o = {};
      categories.forEach((c, index) => (o[c] = num(v["cat" + index])));
      await S.db.doc("settings/budget").set(o);
    },
  );
};
A.sim = () =>
  form(
    "Simulador",
    [
      {
        k: "b",
        l: "¿Cuánto puedes pagar al mes en total a tus deudas?",
        v: S.simB || "",
      },
    ],
    async (v) => {
      S.simB = num(v.b);
      render();
    },
  );

A.admin = () => {
  if (!S.isAdmin) return;
  closeModal();
  A.tab("admin");
};
A.refresh = async () => {
  await S.db.refresh();
  const creditsLoaded = globalThis.CreditModule ? await CreditModule.load({ quiet: true }) : true;
  render();
  alert(creditsLoaded
    ? "Datos actualizados."
    : "Los datos principales se actualizaron, pero los créditos no pudieron verificarse. Revisa el aviso del módulo.");
};
A.out = async () => {
  const client = await supaClient();
  const { error } = await client.auth.signOut();
  if (error) throw error;
};
// Panel de ajustes: opciones agrupadas, visuales y adaptables.
A.profileEdit = async () => {
  const client = await supaClient();
  return form(
    "Información personal",
    [{ k: "name", l: "Nombre para mostrar", t: "text", v: S.profileName || "", help: "Este nombre aparece en el perfil de NÚCLEO." }],
    async values => {
      const name = String(values.name || "").trim().replace(/\\s+/g, " ");
      if (name.length < 2) throw Error("Escribe un nombre de al menos 2 caracteres.");
      if (name.length > 80) throw Error("El nombre no puede superar 80 caracteres.");
      const { error } = await client.auth.updateUser({ data: { full_name: name } });
      if (error) throw error;
      S.profileName = name;
      render();
    },
    "Información personal actualizada"
  );
};
