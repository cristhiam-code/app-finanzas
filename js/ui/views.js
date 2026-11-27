// Iconografía local Lucide-style: SVG inline, sin dependencias externas.
function nucleoIcon(name) {
  const paths = {
    home:'<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
    movements:'<path d="M7 7h14m0 0-4-4m4 4-4 4M17 17H3m0 0 4 4m-4-4 4-4"/>',
    debt:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M7 15h3"/>',
    budget:'<path d="M4 19V5m0 14h17M8 15l3-4 3 2 5-7"/>',
    admin:'<circle cx="9" cy="8" r="3"/><path d="M3 20v-1a6 6 0 0 1 12 0v1m2-10a3 3 0 1 0 0-6m1 10a5 5 0 0 1 3 5"/>',
    more:'<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
    add:'<path d="M12 5v14M5 12h14"/>',
    income:'<path d="M7 17 17 7M7 7h10v10"/>',
    expense:'<path d="M7 7 17 17M7 17h10V7"/>',
    settings:'<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-1.8 3.1-.2-.1a1.8 1.8 0 0 0-1.9 0l-.2.1h-3.5l-.1-.2a1.8 1.8 0 0 0-1.6-1.1 1.8 1.8 0 0 0-1.6 1.1l-.1.2H5.3l-.1-.2a1.8 1.8 0 0 0-1.6-1.1l-.2.1-1.8-3.1.1-.1A1.8 1.8 0 0 0 2 14v-4a1.8 1.8 0 0 0-.3-1.9l-.1-.1 1.8-3.1.2.1a1.8 1.8 0 0 0 1.9 0l.2-.1H9l.1.2a1.8 1.8 0 0 0 1.6 1.1 1.8 1.8 0 0 0 1.6-1.1l.1-.2h3.5l.1.2a1.8 1.8 0 0 0 1.6 1.1l.2-.1 1.8 3.1-.1.1a1.8 1.8 0 0 0-.3 1.9z"/>',
    chart:'<path d="M3 3v18h18M7 14l4-4 4 3 6-7"/>',
    wallet:'<rect x="3" y="6" width="18" height="15" rx="2"/><path d="M3 10h18m-5 5h2M6 6V4a1 1 0 0 1 1-1h11"/>',
    shield:'<path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z"/><path d="m9 12 2 2 4-4"/>',
    chevron:'<path d="m9 18 6-6-6-6"/>',
    close:'<path d="m18 6-12 12M6 6l12 12"/>'
  };
  return '<svg class="lucide-icon" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + (paths[name] || paths.chart) + '</svg>';
}

// La visibilidad solo afecta los importes de la tarjeta de deudas del resumen.
let debtCardValuesVisible = true;

// Todas las vistas consumen el mismo flujo de ingresos y salidas.
function render() {
  if ($('app').hidden) return;
  if (S.ready && !S.cloud) {
    $('app').innerHTML = `<section class="panel-card"><span class="eyebrow">FINANZAS</span><h1>No pudimos cargar tus datos</h1><p role="alert">Revisa tu conexión e intenta de nuevo. No registres movimientos hasta recuperar el acceso.</p><button class="p" onclick="location.reload()">Reintentar</button> <button data-a="out">Volver a iniciar sesión</button></section>`;
    return;
  }
  const key = S.viewM || mk(), debts = calc();
  // El indicador se refiere siempre al mes actual, incluso si se consulta un período histórico.
  const creditSummary = globalThis.CreditModule
    ? CreditModule.summary(mk())
    : { payableBalance: 0, payableDueThisMonth: 0, receivableBalance: 0, verified: false, reconciliationIssues: [] };
  S.creditIntegrityError = (creditSummary.reconciliationIssues || []).join(" ");
  const movements = Finance.movements(S), month = Finance.month(S, key, movements);
  const legacyBalance = debts.reduce((sum, d) => sum + d.bal, 0);
  const legacyPending = debts.reduce((sum, d) => sum + d.intDue + d.cuDue, 0);
  // El indicador global incluye obligaciones tradicionales y créditos relacionales por pagar.
  const balance = legacyBalance + creditSummary.payableBalance;
  const pending = legacyPending + creditSummary.payableDueThisMonth;
  const pendingComplete = creditSummary.verified && !debts.some(d => d.balanceProvisional || (d.act &&
    (d.installmentDueKnown === false || d.interestStatus === "unknown" ||
      (d.interestStatus === "accruing" && d.interestEstimateKnown === false))));
  const closed = S.closed?.[key], tab = S.tab || 'summary';
  const tabs = [['summary', 'Resumen'], ['movements', 'Movimientos'], ['debts', 'Deudas'], ['credits', 'Créditos'], ['budget', 'Presupuesto'], ...(S.isAdmin ? [['admin', 'Administración']] : [])];
  $('app').innerHTML = `<div class="dashboard">
    <header class="dashboard-header">
      <div class="dashboard-brand">
        <h1 class="brand-wordmark">NÚCLEO</h1>
      </div>
      <div class="mobile-period">
        <div class="month-picker"><button data-a="mprev" aria-label="Mes anterior">‹</button><strong>${esc(mLabel(key))}</strong><button data-a="mnext" aria-label="Mes siguiente" ${key === mk() ? 'disabled' : ''}>›</button></div>
        <div class="period-status">${closed ? '<span>Mes cerrado</span><button class="s" data-a="open">Reabrir</button>' : key !== mk() ? '<button class="s" data-a="close">Cerrar mes</button>' : '<span class="live-status">Mes en curso</span>'}</div>
      </div>
      <div class="header-actions">
        <button class="quick-action quick-income" data-a="addInc"><span aria-hidden="true">＋</span> Ingreso</button>
        <button class="quick-action quick-expense" data-a="addExp"><span aria-hidden="true">－</span> Gasto</button>
      </div>
    </header>
    <nav class="section-nav" aria-label="Secciones">
      <div class="desktop-sidebar-brand"><img src="icons/apple-touch-icon.png" alt="" width="42" height="42"><span>NÚCLEO</span><small>FINANZAS PERSONALES</small></div>
      <span class="desktop-sidebar-label">MENÚ PRINCIPAL</span>
      ${tabs.map(([id, label]) => `<button data-a="tab" data-i="${id}" ${tab === id ? 'aria-current="page" class="active"' : ''}><span class="sidebar-nav-icon" aria-hidden="true">${nucleoIcon(({summary:'home',movements:'movements',debts:'debt',credits:'wallet',budget:'budget',admin:'admin'})[id] || 'chart')}</span><span>${label}</span></button>`).join('')}
      <div class="desktop-sidebar-spacer"></div>
      <div class="desktop-profile"><span class="desktop-profile-label">PERFIL</span><strong>${esc(S.profileName || (S.email ? S.email.split('@')[0] : 'Mi cuenta'))}</strong><small>${esc(S.email || 'Cuenta personal')}</small><button data-a="settings">Ajustes de cuenta</button><button data-a="out">Cerrar sesión</button></div>
    </nav>
    <nav class="mobile-bottom-nav" aria-label="Navegación principal">
      <button data-a="tab" data-i="summary" ${tab === 'summary' ? 'aria-current="page" class="active"' : ''}><span class="nav-icon nav-home" aria-hidden="true">${nucleoIcon("home")}</span><small>Resumen</small></button>
      <button data-a="tab" data-i="movements" ${tab === 'movements' ? 'aria-current="page" class="active"' : ''}><span class="nav-icon nav-list" aria-hidden="true">${nucleoIcon("movements")}</span><small>Movimientos</small></button>
      <button class="mobile-add" data-a="quickAdd" aria-label="Registrar ingreso o gasto"><span aria-hidden="true">${nucleoIcon("add")}</span><small>Agregar</small></button>
      <button data-a="tab" data-i="debts" ${tab === 'debts' ? 'aria-current="page" class="active"' : ''}><span class="nav-icon nav-debts" aria-hidden="true">${nucleoIcon("debt")}</span><small>Deudas</small></button>
      <button data-a="more" aria-expanded="false" aria-controls="mobile-more-menu" ${['credits','budget','admin'].includes(tab) ? 'class="active"' : ''}><span class="nav-icon nav-more" aria-hidden="true">${nucleoIcon("more")}</span><small>Más</small></button>
    </nav>
    <div class="period-toolbar desktop-period"><div class="month-picker"><button data-a="mprev" aria-label="Mes anterior">‹</button><strong>${esc(mLabel(key))}</strong><button data-a="mnext" aria-label="Mes siguiente" ${key === mk() ? 'disabled' : ''}>›</button></div><div class="period-status">${closed ? `<span>Mes cerrado</span><button class="s" data-a="open">Reabrir mes</button>` : key !== mk() ? '<button class="s" data-a="close">Cerrar mes</button>' : '<span class="live-status">Mes en curso</span>'}</div></div>
    ${S.warn ? `<p class="notice">${esc(S.warn)} <button class="s" data-a="refresh">Actualizar</button></p>` : ''}
    ${S.err ? `<p class="notice bad" role="alert">${esc(S.err)} <button class="s" onclick="location.reload()">Reintentar</button></p>` : ''}
    ${closed ? '<p class="notice">Los movimientos de este mes están protegidos. Reabre el mes para hacer cambios.</p>' : ''}
    ${tab === 'summary' ? `<section class="cash-overview summary-premium" aria-label="Resumen del mes">
      <article class="result-card ${month.economicResult < 0 ? 'result-negative' : 'result-positive'}">
        <div class="result-topline"><span class="eyebrow">${month.economicResultComplete ? 'RESULTADO DEL MES' : 'RESULTADO PARCIAL'}</span><span class="result-state">${month.economicResultComplete ? (month.economicResult < 0 ? 'Balance negativo' : 'Balance positivo') : 'Datos incompletos'}</span></div>
        <strong class="result-value">${cop(month.economicResult)}</strong>
        <p>${month.economicResultComplete
          ? (month.economicResult < 0 ? 'Este mes gastaste más de lo que generaste.' : 'Este mes generaste más de lo que gastaste.')
          : (month.completenessNotes || []).join(' ') || 'No se pudieron verificar todos los movimientos del período.'}</p>
      </article>
      <div class="flow-cards">
        <article class="flow-card flow-income"><span class="flow-marker income">${nucleoIcon("income")}</span><div><span>Ingresos propios</span><strong>${cop(month.ownIncome)}</strong><small>Dinero que ganaste · ${month.incomes.filter(i => i.kind !== 'loan').length} registros</small>${month.financingInflows ? `<small>Préstamos recibidos: ${cop(month.financingInflows)}</small>` : ''}</div></article>
        <article class="flow-card flow-expense"><span class="flow-marker expense">${nucleoIcon("expense")}</span><div><span>Salidas de dinero</span><strong>${cop(month.cashOutflow)}</strong><small>Dinero que salió · incluye ${cop(month.debtPrincipalPaid)} de capital${month.unclassifiedPaymentAmount ? ` · ${cop(month.unclassifiedPaymentAmount)} por clasificar` : ''}</small>${month.cashFlowComplete === false ? '<small class="notice">Flujo parcial: faltan movimientos del módulo de créditos.</small>' : ''}</div></article>
        <article class="flow-card flow-interest"><span class="flow-marker expense">${nucleoIcon("chart")}</span><div><span>Intereses pagados</span><strong>${cop(month.totalInterestPaid)}</strong><small>Intereses efectivamente pagados este mes</small>${month.unclassifiedPaymentCount ? '<small class="notice">Hay pagos sin desglose; el total puede estar incompleto.</small>' : ''}</div></article>
      </div>
    </section>
    ${!month.rows.length ? `<section class="welcome-card"><div><h2>Empieza con un movimiento</h2><p>Registra lo que recibes y lo que pagas. Si pagas una deuda, elige esa opción dentro de Gasto.</p></div><button class="p" data-a="addInc">Registrar ingreso</button><button data-a="addExp">Registrar gasto</button></section>` : ''}
    <section class="panel-note summary-cashflow" aria-label="Flujo de caja del mes"><div><span class="cashflow-label">${month.cashFlowComplete === false ? 'FLUJO DE CAJA PARCIAL' : 'FLUJO DE CAJA'}</span><strong>${cop(month.cashFlowChange)}</strong></div><span>${month.cashFlowComplete === false ? 'No se pudieron verificar todos los movimientos del módulo de créditos; este valor puede estar incompleto.' : 'Dinero que entró menos dinero que salió. No incluye tu saldo inicial.'}</span></section><section class="commitment-strip" aria-label="Resumen de deudas"><div><span>Deuda total actual</span><strong>${debtCardValuesVisible ? cop(balance) : "••••••••"}</strong></div><div><span>Pagos pendientes del mes actual</span><strong>${debtCardValuesVisible ? cop(pending) : "••••••"}</strong>${pendingComplete ? "" : '<small class="notice">Algunas fechas o cuotas aún no están confirmadas. Este total puede estar incompleto.</small>'}</div><button class="debt-visibility-toggle" type="button" data-a="toggleDebtCardValues" aria-label="${debtCardValuesVisible ? "Ocultar" : "Mostrar"} importes de deudas" title="${debtCardValuesVisible ? "Ocultar importes" : "Mostrar importes"}"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">${debtCardValuesVisible ? '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>' : '<path d="m3 3 18 18M10.6 10.6a2 2 0 0 0 2.8 2.8"/><path d="M9.9 5.2A10.8 10.8 0 0 1 12 5c6.4 0 10 7 10 7a16 16 0 0 1-3.1 3.8M6.2 6.2C3.5 8 2 12 2 12s3.6 7 10 7c1.2 0 2.3-.2 3.3-.6"/>'}</svg></button></section>
    ${dueHTML(debts)}
    <section class="panel-card"><div class="panel-heading"><div><h2>Últimos movimientos</h2><p>${month.rows.length} movimientos</p></div><button class="s" data-a="tab" data-i="movements">Ver todos</button></div>${transactionsHTML(month.rows.slice(0, 6), { compact: true })}</section>
    <section class="dashboard-grid dashboard-charts">${expenseTrendHTML(movements)}${expenseCategoriesHTML(month.expenses, Finance.sum(month.expenses), month.economicResultComplete, month.completenessNotes || [])}</section>
    <details class="panel-card"><summary>Meta de ingresos y plan del mes</summary>${goalHTML(month)}${key === mk() ? planHTML(debts, month.ownIncome, month.planningOutflow, { month: key, asOfDate: today(), ready: creditSummary.verified, contracts: S.creditContracts || [], installments: S.creditInstallments || [], allocations: S.creditAllocations || [] }) : '<p>El plan de pagos está disponible para el mes actual.</p>'}</details>` : ''}
    ${tab === 'movements' ? `<section class="panel-card"><div class="panel-heading"><div><span class="eyebrow">ENTRADAS Y SALIDAS</span><h2>Todos tus movimientos</h2><p>${month.rows.length} movimientos · ${esc(mLabel(key))}</p></div><div class="movement-heading-actions"><button class="s" data-a="reporte">Ver reporte</button><button class="s" data-a="exportPdf">Descargar extracto PDF</button></div></div>${transactionsHTML(month.rows)}</section>` : ''}
    ${tab === 'debts' ? debtsHTML(debts, balance, pending, legacyBalance, creditSummary) : ''}
    ${tab === 'credits' ? CreditModule.html() : ''}
    ${tab === 'budget' ? moneyHTML() : ''}
    ${tab === 'admin' && S.isAdmin ? adminPanelHTML() : ''}
    ${nucleoReleaseBanner()}<footer class="app-footer">Resultado económico = ingresos propios − gastos, intereses y cargos <span>Valores en pesos colombianos (COP)</span><span class="app-version">${nucleoVersionLabel()}</span></footer>
  </div>`;
}

function transactionsHTML(rows, options = {}) {
  if (!rows.length) return '<div class="empty-state"><h3>Aún no hay movimientos este mes</h3><p>Agrega un ingreso o gasto con los botones de arriba.</p></div>';
  const compact = options.compact === true;
  return `<div class="transaction-list">${rows.map(r => {
    const split = r.parts
      ? (r.parts.allocationKnown === false
        ? `Desglose pendiente de confirmar${r.parts.balanceReductionKnown ? ` · saldo reducido ${cop(r.parts.balanceReduction)}` : ''}`
        : r.allocationMode === "consolidated_balance"
          ? `Saldo reducido ${cop(r.parts.balanceReduction)} · intereses ${cop(r.parts.interest)}${r.parts.fees ? ` · cargos ${cop(r.parts.fees)}` : ''}`
          : `Capital ${cop(r.parts.capital)} · intereses ${cop(r.parts.interest)}${r.parts.fees ? ` · cargos ${cop(r.parts.fees)}` : ''}`)
      : '';
    const note = r.source === 'payments' && r.note ? esc(r.note) : '';
    const locked = !!S.closed?.[r.date.slice(0, 7)];
    const actions = r.nonEditable
      ? `<span class="tag">${esc(r.lockedLabel || 'Crédito protegido')}</span>`
      : locked
        ? '<span class="tag">Mes cerrado</span>'
        : `<div class="movement-actions"><button class="icon-action" data-a="${r.action}" data-i="${esc(r.id)}" aria-label="Editar ${esc(r.title)}" title="Editar"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4Z"/></svg></button>${r.deleteAction ? `<button class="icon-action delete-action" data-a="${r.deleteAction}" data-i="${esc(r.id)}" aria-label="Eliminar ${esc(r.title)}" title="Eliminar"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2m3 0-1 14H6L5 6m4 4v6m6-6v6"/></svg></button>` : ''}</div>`;
    const icon = `<span class="transaction-icon ${r.direction === 'income' ? 'income' : 'expense'}" aria-hidden="true">${nucleoIcon(r.direction === "income" ? "income" : "expense")}</span>`;
    const title = `<strong>${esc(r.title)}</strong><small>${esc(r.cat)} · ${esc(shortDate(r.date))}</small>`;
    const amount = `<strong class="transaction-amount ${r.direction === 'income' ? 'ok' : ''}">${r.direction === 'income' ? '+' : '−'}${cop(r.amount)}</strong>`;
    if (compact) {
      const hasDetails = !!(split || note || actions);
      return `<details class="transaction-disclosure"><summary class="transaction-disclosure-summary" aria-label="Ver detalles de ${esc(r.title)}">${icon}<span class="transaction-info">${title}</span>${amount}<span class="transaction-disclosure-chevron" aria-hidden="true">${nucleoIcon("chevron")}</span></summary><div class="transaction-disclosure-content">${split ? `<p class="transaction-detail">${split}</p>` : ''}${note ? `<p class="transaction-detail">${note}</p>` : ''}${hasDetails ? actions : ''}</div></details>`;
    }
    return `<div class="transaction-row">${icon}<div class="transaction-info">${title}${split ? `<small class="transaction-detail">${split}</small>` : ''}${note ? `<small class="transaction-detail">${note}</small>` : ''}</div>${amount}${actions}</div>`;
  }).join('')}</div>`;
}
function debtsHTML(debts, balance, pending, legacyBalance = balance, creditSummary = {}) {
  const unclassifiedTotal = debts.reduce((total, debt) => total + Number(debt.unclassifiedPaymentAmount || 0), 0);
  const unclassifiedCount = debts.reduce((total, debt) => total + Number(debt.unclassifiedPaymentCount || 0), 0);
  return `<section class="panel-card"><div class="panel-heading"><div><span class="eyebrow">COMPROMISOS</span><h2>Mis deudas</h2><p>Saldos actuales al día de hoy · independientes del mes consultado</p><small class="field-help">${creditSummary.verified ? `Total combinado: deudas tradicionales ${cop(legacyBalance)} + créditos por pagar ${cop(creditSummary.payableBalance || 0)}. Los préstamos por cobrar no se suman como deuda.` : `Total provisional: no se pudo verificar el módulo de créditos. El valor mostrado puede excluir obligaciones por pagar.`}</small></div><div class="debt-heading-actions"><button class="s" data-a="exportDebtPdf">Descargar informe PDF</button><button class="p" data-a="addDebt">+ Agregar deuda</button></div></div><p class="explanation">Agrega el saldo total que debes al iniciar el registro. Indica si ese saldo incluye intereses y si la deuda continúa generándolos. No registres pagos anteriores a ese saldo.</p>${unclassifiedCount ? `<p class="notice">Hay ${unclassifiedCount} pago(s) antiguo(s) sin distribución confirmada. ${unclassifiedTotal ? `Quedan ${cop(unclassifiedTotal)} por clasificar y no se atribuyen a capital ni a intereses.` : 'La reducción del saldo puede estar registrada, pero no se inventa su distribución entre capital, intereses y cargos.'}</p>` : ''}<div class="debt-totals"><div><small>Saldo actual</small><strong>${cop(balance)}</strong></div><div><small>Pendiente del mes actual</small><strong>${cop(pending)}</strong></div></div><div class="debt-list">${debts.length ? debts.map(d => `<div class="debt-row"><div class="debt-main"><span class="debt-number" aria-hidden="true">${d.act ? '↘' : '✓'}</span><div class="debt-name"><strong>${esc(d.name)}</strong><small>${d.balanceType === 'principal_only' ? 'El saldo corresponde al capital pendiente' : d.balanceType === 'consolidated_includes_interest' ? 'El saldo ya incluye intereses anteriores' : 'Aún falta confirmar cómo está compuesto el saldo'}</small><small>${d.act ? (d.interestStatus === 'frozen' ? 'Intereses congelados: no se proyectan nuevos cargos' : d.interestStatus === 'none' ? 'Esta deuda no genera intereses' : d.interestEstimateKnown === false ? 'Aún no podemos calcular los intereses: faltan datos por confirmar' : `Interés ${d.interestMode === 'percentage' ? `${Number(d.interestRate || 0)}% ${d.interestPeriod === 'annual' ? 'anual' : 'mensual'} · estimado ${cop(d.estimatedMonthlyInterest || 0)}/mes` : `${cop(d.monthlyInterest || 0)}/mes (fijo)`}${d.dueDay ? ` · día de pago: ${d.dueDay}` : ''}`) : 'Deuda pagada'}</small>${d.totalInstallments ? `<small class="debt-installments">Cuotas: ${d.done} de ${d.totalInstallments} pagadas · faltan ${d.remainingInstallments}</small>` : ''}${d.unclassifiedPaymentCount ? `<small class="notice">${d.unclassifiedPaymentCount} pago(s) sin desglose · ${cop(d.unclassifiedPaymentAmount)} por clasificar</small>` : ''}${d.balanceProvisional ? `<small class="notice">${d.balanceOverpaid ? "Los pagos registrados superan el saldo inicial. Verifica duplicados o importes antes de continuar." : "Saldo por confirmar: falta saber cuánto bajó la deuda con los pagos registrados."}</small>` : ''}</div></div><div class="debt-balance"><strong>${cop(d.bal)}</strong><small>Saldo pendiente</small></div><div class="debt-actions">${d.act ? `<button class="p s" data-a="addPay" data-i="${esc(d.id)}">Pagar</button>` : d.balanceOverpaid ? '<span class="tag">Revisar saldo</span>' : '<span class="tag g">Pagada</span>'}<button class="s" data-a="editDebt" data-i="${esc(d.id)}">Editar</button><button class="s" data-a="delDebt" data-i="${esc(d.id)}">Eliminar</button></div></div>`).join('') : '<div class="empty-state"><h3>Agrega tu primera deuda</h3><p>Después puedes registrar cada pago como un gasto y ver cómo baja el capital pendiente.</p></div>'}</div></section>${dueHTML(debts)}<details class="panel-card"><summary>Explorar cuándo terminaría de pagar</summary>${simHTML(debts)}</details>`;
}
function expenseTrendHTML(movements) {
  const key = S.viewM || mk(), [year, month] = key.split('-').map(Number);
  const months = Array.from({ length: 6 }, (_, i) => { const d = new Date(year, month - 6 + i, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; });
  const monthly = months.map(k => Finance.month(S, k, movements));
  const values = monthly.map(item => item.outgoing), complete = monthly.every(item => item.cashFlowComplete);
  const max = Math.max(...values, 1);
  return `<article class="panel-card chart-card"><div class="panel-heading"><div><h2>Cómo cambian tus salidas${complete ? "" : " · PARCIAL"}</h2><p>Últimos 6 meses${complete ? "" : " · faltan movimientos del módulo de créditos"}</p></div></div><div class="bar-chart" role="img" aria-label="${esc(months.map((k, i) => `${mLabel(k)}: ${cop(values[i])}`).join('; '))}">${values.map((value, i) => `<div class="bar-column"><span class="bar-value" title="${cop(value)}">${compactCop(value)}</span><div class="bar-track"><i style="height:${(value === 0 ? 0 : Math.max(1, value / max * 100))}%"></i></div><small>${esc(MESES[Number(months[i].slice(5)) - 1].slice(0, 3))}</small></div>`).join('')}</div></article>`;
}
function expenseCategoriesHTML(expenses, total, complete = true, notes = []) {
  const palette = ['#1746A2', '#2875D0', '#48A6E8', '#153B70', '#659BCB', '#80BFE8', '#526E99', '#A4BCD5', '#365782', '#C1D2E5'];
  const groups = Object.entries(expenses.reduce((map, e) => { map[e.cat] = (map[e.cat] || 0) + e.amount; return map; }, {})).map(([name, amount]) => ({ name, amount })).sort((a, b) => b.amount - a.amount);
  let from = 0;
  const slices = groups.map((g, i) => { const start = from; from += total ? g.amount / total * 100 : 0; return `${palette[i < 3 ? i : 3 + ((i - 3) % (palette.length - 3))]} ${start}% ${from}%`; });
  return `<article class="panel-card chart-card"><div class="panel-heading"><div><h2>Gastos por categoría${complete ? "" : " · PARCIAL"}</h2><p>Gastos cotidianos e intereses/cargos; el capital no se clasifica como gasto${complete ? "" : ". Hay movimientos financieros por confirmar."}</p>${complete ? "" : `<small class="notice">${notes.map(esc).join(" ")}</small>`}</div></div><div class="category-chart">${total ? `<div class="donut-chart" role="img" aria-label="Total de gastos ${cop(total)}; desglose en la lista adjunta" style="background:conic-gradient(${slices.join(',')})"><div><strong title="${cop(total)}">${cop(total)}</strong><small>Total de gastos</small></div></div><div class="category-legend">${groups.map((g, i) => `<div class="legend-row"><span class="legend-dot" style="--dot-color:${palette[i < 3 ? i : 3 + ((i - 3) % (palette.length - 3))]}"></span><span>${esc(g.name)}</span><strong>${cop(g.amount)}</strong></div>`).join('')}</div>` : '<p class="empty-state">Tu distribución aparece cuando registres un gasto o pago.</p>'}</div></article>`;
}
function moneyHTML() {
  const month = Finance.month(S, S.viewM || mk());
  const categories = [...new Set([...(S.cats || CATS), 'Pagos de deudas', 'Costos de ingresos', ...month.expenses.map(e => e.cat), ...Object.keys(S.budget || {})])];
  const rows = categories.map(c => {
    const isCapitalBudget = c === 'Pagos de deudas';
    const spent = isCapitalBudget ? month.debtPrincipalPaid : Finance.sum(month.expenses.filter(e => e.cat === c));
    const label = isCapitalBudget ? 'Abonos a capital (no gasto económico)' : c;
    const limit = S.budget?.[c] || 0;
    return { active: !!limit || spent > 0, html: `<article class="budget-row"><div class="row"><strong>${esc(label)}</strong><span>${cop(spent)}${limit ? ` <small>de ${cop(limit)}</small>` : ''}</span></div>${limit ? `<div class="bar"><i style="width:${Math.min(100, spent / limit * 100)}%;${spent > limit ? 'background:var(--rd)' : ''}"></i></div><small class="${spent > limit ? 'bad' : 'mu'}">${spent > limit ? `Excedido en ${cop(spent - limit)}` : `Quedan ${cop(limit - spent)}`}</small>` : ''}</article>` };
  });
  const activeRows = rows.filter(row => row.active).map(row => row.html).join('');
  const inactiveRows = rows.filter(row => !row.active).map(row => row.html).join('');
  const inactiveCount = rows.length - rows.filter(row => row.active).length;
  return `<section class="panel-card"><div class="panel-heading"><div><span class="eyebrow">PRESUPUESTO</span><h2>Presupuesto mensual</h2><p>Los limites se repiten cada mes.</p></div><button class="p" data-a="budget">Definir límites</button></div>${(!month.economicResultComplete || month.cashFlowComplete === false) ? `<p class="notice">Presupuesto parcial: ${(month.completenessNotes || []).map(esc).join(" ") || "Hay movimientos financieros por confirmar."}</p>` : ''}<div class="budget-list">${activeRows}</div>${inactiveCount ? `<details class="budget-more"><summary>Sin limite ni gastos (${inactiveCount})</summary><div class="budget-list">${inactiveRows}</div></details>` : ''}<div class="panel-note">Salidas totales de caja: <strong>${cop(month.outgoing)}</strong></div><div class="panel-note">Abonos a capital (no son gasto económico): <strong>${cop(month.debtPrincipalPaid)}</strong></div>${month.consolidatedBalanceReduction ? `<div class="panel-note">Reducción de saldo consolidado (no equivale necesariamente a capital contable): <strong>${cop(month.consolidatedBalanceReduction)}</strong></div>` : ''}${month.unclassifiedBalanceReduction ? `<div class="panel-note">Reducción conocida en pagos sin desglose completo: <strong>${cop(month.unclassifiedBalanceReduction)}</strong></div>` : ''}${month.creditPrincipalLent ? `<div class="panel-note">Préstamos entregados a terceros (activo, no gasto): <strong>${cop(month.creditPrincipalLent)}</strong></div>` : ''}${month.creditPrincipalRecovered ? `<div class="panel-note">Capital recuperado de préstamos (no ingreso): <strong>${cop(month.creditPrincipalRecovered)}</strong></div>` : ''}<button class="s" data-a="cats">Administrar categorías cotidianas</button></section>`;
}
function goalHTML(month) {
  const percent = S.goal ? Math.max(0, Math.min(100, month.netIncome / S.goal * 100)) : 0;
  return `<div class="goal-progress"><div class="panel-heading"><div><h2>Meta de ingresos propios netos</h2><p>No incluye préstamos; descuenta los costos asociados.</p></div><button class="s" data-a="goal">Editar meta</button></div><div class="row"><span>${cop(month.netIncome)} de ${cop(S.goal)}</span><strong>${Math.round(percent)}%</strong></div><div class="bar"><i style="width:${percent}%"></i></div><p class="mu">${S.goal ? `Faltan ${cop(Math.max(0, S.goal - month.netIncome))} para la meta.` : 'Define una meta para ver tu avance.'}</p></div>`;
}
