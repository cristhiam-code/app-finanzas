// Iconografía local Lucide-style: SVG inline, sin dependencias externas.
function nucleoIcon(name) {
  const paths = {
    home:'<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
    movements:'<path d="M7 7h14m0 0-4-4m4 4-4 4M17 17H3m0 0 4 4m-4-4 4-4"/>',
    debt:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M7 15h3"/>',
    budget:'<path d="M4 19V5m0 14h17M8 15l3-4 3 2 5-7"/>',
    banknote:'<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2"/><path d="M6 12h.01M18 12h.01"/>',
    shoppingBag:'<path d="M6 7h12l1 14H5L6 7Z"/><path d="M9 7V5a3 3 0 0 1 6 0v2"/>',
    badgePercent:'<path d="m12 3 2.2 1.3 2.6-.1.9 2.4 2.2 1.4-.6 2.5.6 2.5-2.2 1.4-.9 2.4-2.6-.1L12 18l-2.2-1.3-2.6.1-.9-2.4-2.2-1.4.6-2.5-.6-2.5 2.2-1.4.9-2.4 2.6.1z"/><path d="M9 9h.01M15 15h.01m-6 0 6-6"/>',
    scale:'<path d="m16 16 3-8 3 8c-.87 1.15-2.13 2-3 2s-2.13-.85-3-2Z"/><path d="m2 16 3-8 3 8c-.87 1.15-2.13 2-3 2s-2.13-.85-3-2Z"/><path d="M7 21h10M12 3v18M3 7h2c2 0 4-1 7-4 3 3 5 4 7 4h2"/>',
    admin:'<circle cx="9" cy="8" r="3"/><path d="M3 20v-1a6 6 0 0 1 12 0v1m2-10a3 3 0 1 0 0-6m1 10a5 5 0 0 1 3 5"/>',
    more:'<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
    add:'<path d="M12 5v14M5 12h14"/>',
    income:'<path d="M7 17 17 7M7 7h10v10"/>',
    expense:'<path d="M7 7 17 17M7 17h10V7"/>',
    settings:'<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-1.8 3.1-.2-.1a1.8 1.8 0 0 0-1.9 0l-.2.1h-3.5l-.1-.2a1.8 1.8 0 0 0-1.6-1.1 1.8 1.8 0 0 0-1.6 1.1l-.1.2H5.3l-.1-.2a1.8 1.8 0 0 0-1.6-1.1l-.2.1-1.8-3.1.1-.1A1.8 1.8 0 0 0 2 14v-4a1.8 1.8 0 0 0-.3-1.9l-.1-.1 1.8-3.1.2.1a1.8 1.8 0 0 0 1.9 0l.2-.1H9l.1.2a1.8 1.8 0 0 0 1.6 1.1 1.8 1.8 0 0 0 1.6-1.1l.1-.2h3.5l.1.2a1.8 1.8 0 0 0 1.6 1.1l.2-.1 1.8 3.1-.1.1a1.8 1.8 0 0 0-.3 1.9z"/>',
    chart:'<path d="M3 3v18h18M7 14l4-4 4 3 6-7"/>',
    calculator:'<rect x="5" y="3" width="14" height="18" rx="3"/><path d="M8.5 7.5h7M9 12h.01M12 12h.01M15 12h.01M9 16h.01M12 16h.01M15 16h.01"/>',
    pie:'<path d="M12 3.5a8.5 8.5 0 1 0 8.5 8.5H12z"/><path d="M15 3.8A8.5 8.5 0 0 1 20.2 9H15z"/>',
    sliders:'<path d="M4 7h9M17 7h3M4 12h3M11 12h9M4 17h11M19 17h1"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="17" r="2"/>',
    info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
    wallet:'<rect x="3" y="6" width="18" height="15" rx="2"/><path d="M3 10h18m-5 5h2M6 6V4a1 1 0 0 1 1-1h11"/>',
    shield:'<path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z"/><path d="m9 12 2 2 4-4"/>',
    landmark:'<path d="M3 21h18M5 21V10m14 11V10M3 10h18L12 3 3 10Zm4 0v11m5-11v11m5-11v11"/>',
    chevron:'<path d="m9 18 6-6-6-6"/>',
    close:'<path d="m18 6-12 12M6 6l12 12"/>'
  };
  return '<svg class="lucide-icon" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + (paths[name] || paths.chart) + '</svg>';
}

// La visibilidad protege todos los importes de la tarjeta de deudas del resumen.
let debtCardValuesVisible = true;

// Todas las vistas consumen el mismo flujo de ingresos y salidas.
// RESUMEN v2: ayuda del Resultado plegable, encabezado compacto y foto de perfil en el encabezado.
// El estado de la ayuda sobrevive a los re-renders (render() vuelve a pintar todo #app).
const RESULT_HELP_KEY = 'nucleo-result-help';
let resultHelpOpen = (() => { try { return localStorage.getItem(RESULT_HELP_KEY) === '1'; } catch { return false; } })();
let headerAvatarKey = null;
// Carga la foto una sola vez por cuenta, sin bloquear el render ni el arranque. Sin red o con error se queda la inicial.
function headerAvatarEnsure() {
  if (!S.cloud || !S.ready || !globalThis.ProfileAvatar) return;
  const key = String(S.email || S.profileName || 'sesion');
  if (headerAvatarKey === key) return;
  headerAvatarKey = key;
  Promise.resolve()
    .then(() => supaClient())
    .then(client => ProfileAvatar.ensureLoaded(client))
    .then(() => scheduleRender())
    .catch(() => {});
}
function headerAvatarHTML() {
  const url = globalThis.ProfileAvatar && ProfileAvatar.cachedUrl;
  const name = String(S.profileName || S.email || '').trim();
  const initial = (Array.from(name)[0] || 'N').toUpperCase();
  return `<button type="button" class="header-avatar" data-a="profileEdit" aria-label="Abrir mi perfil">${url ? `<img src="${esc(url)}" alt="Foto de perfil">` : `<span aria-hidden="true">${esc(initial)}</span>`}</button>`;
}
function monthStatusHTML(key, closed) {
  const live = !closed && key === mk();
  const inner = closed
    ? '<span>Mes cerrado</span><button class="s" data-a="open">Reabrir</button>'
    : key < mk() ? '' : key > mk() ? '<span>Mes futuro · planificación</span>' : '<span class="live-status">Mes en curso</span>';
  return `<div class="period-status${live ? ' period-status--live' : ''}">${inner}</div>`;
}
function dashboardHeaderHTML(key, closed) {
  const live = !closed && key === mk();
  return `<header class="dashboard-header">
      <div class="dashboard-brand">
        <h1 class="brand-wordmark">NÚCLEO</h1>
      </div>
      <div class="mobile-period">
        <div class="month-picker"><button data-a="mprev" aria-label="Mes anterior">‹</button><strong>${live ? '<i class="live-dot" aria-hidden="true"></i>' : ''}${esc(mLabel(key))}</strong><button data-a="mnext" aria-label="Mes siguiente" ${key >= nextMonthKey() ? 'disabled' : ''}>›</button></div>
        ${monthStatusHTML(key, closed)}
      </div>
      ${headerAvatarHTML()}
      <div class="header-actions">
        <button class="quick-action quick-income" data-a="addInc"><span aria-hidden="true">＋</span> Ingreso</button>
        <button class="quick-action quick-expense" data-a="addExp"><span aria-hidden="true">－</span> Gasto</button>
      </div>
    </header>`;
}
function resultCardHTML(month, creditDataAvailable) {
  return `<article class="result-card"><button type="button" class="result-help-toggle" data-a="resultHelp" aria-label="¿Cómo se calcula el resultado?" aria-expanded="${resultHelpOpen}" aria-controls="result-help">${nucleoIcon("info")}</button><span class="eyebrow">RESULTADO FINANCIERO DEL MES</span><strong class="result-value">${creditDataAvailable ? cop(month.result) : "No disponible"}</strong><p id="result-help" class="result-help"${resultHelpOpen ? '' : ' hidden'}>Suma tus ingresos propios y los intereses/cargos recibidos; resta gastos cotidianos e intereses/cargos pagados. No resta la parte de los pagos que reduce la deuda, así que no es el efectivo disponible.</p>${creditDataAvailable && month.financeIncome ? '<p class="result-note">Incluye ' + cop(month.financeIncome) + ' de intereses y cargos recibidos.</p>' : ''}</article>`;
}

function render() {
  if ($('app').hidden || !S.ready) return;
  if (S.ready && !S.cloud) {
    $('app').innerHTML = `<section class="panel-card"><span class="eyebrow">FINANZAS</span><h1>No pudimos cargar tus datos</h1><p role="alert">Revisa tu conexión e intenta de nuevo. No registres movimientos hasta recuperar el acceso.</p><button class="p" onclick="location.reload()">Reintentar</button> <button data-a="out">Volver a iniciar sesión</button></section>`;
    return;
  }
  headerAvatarEnsure();
  const currentMonthKey = mk();
  const creditDataAvailable = S.creditReady && !S.creditError;
  const key = S.viewM || currentMonthKey, movements = Finance.movements(S), month = Finance.month(S, key, movements), debts = calc();
  const debtMonth = key === currentMonthKey ? month : Finance.month(S, currentMonthKey, movements);
  const debtSummary = S.creditReady && !S.creditError && globalThis.CreditModule?.debtSummary
    ? CreditModule.debtSummary(debts)
    : { balance: debts.reduce((sum, d) => sum + d.bal, 0), pending: debts.reduce((sum, d) => sum + d.intDue + d.cuDue, 0) };
  const balance = debtSummary.balance;
  const pending = debtSummary.pending;
  const closed = S.closed?.[key], tab = S.tab || 'summary';
  const tabs = [['summary', 'Resumen'], ['movements', 'Movimientos'], ['debts', 'Deudas'], ['credits', 'Créditos'], ['agreement-simulator', 'Simulador de acuerdos'], ['budget', 'Presupuesto'], ...(S.isAdmin ? [['admin', 'Administración']] : [])];
  $('app').innerHTML = `<div class="dashboard">
    ${dashboardHeaderHTML(key, closed)}
    <nav class="section-nav" aria-label="Secciones">
      <div class="desktop-sidebar-brand"><img src="icons/apple-touch-icon.png" alt="" width="42" height="42"><span>NÚCLEO</span><small>FINANZAS PERSONALES</small></div>
      <span class="desktop-sidebar-label">MENÚ PRINCIPAL</span>
      ${tabs.map(([id, label]) => `<button data-a="tab" data-i="${id}" ${tab === id ? 'aria-current="page" class="active"' : ''}><span class="sidebar-nav-icon" aria-hidden="true">${nucleoIcon(({summary:'home',movements:'movements',debts:'debt',credits:'wallet','agreement-simulator':'calculator',budget:'pie',admin:'admin'})[id] || 'chart')}</span><span>${label}</span></button>`).join('')}
      <div class="desktop-sidebar-spacer"></div>
      <div class="desktop-profile"><span class="desktop-profile-label">PERFIL</span><strong>${esc(S.profileName || (S.email ? S.email.split('@')[0] : 'Mi cuenta'))}</strong><small>${esc(S.email || 'Cuenta personal')}</small><button data-a="settings">Ajustes de cuenta</button><button data-a="out">Cerrar sesión</button></div>
    </nav>
    <nav class="mobile-bottom-nav" aria-label="Navegación principal">
      <button data-a="tab" data-i="summary" ${tab === 'summary' ? 'aria-current="page" class="active"' : ''}><span class="nav-icon nav-home" aria-hidden="true">${nucleoIcon("home")}</span><small>Resumen</small></button>
      <button data-a="tab" data-i="movements" ${tab === 'movements' ? 'aria-current="page" class="active"' : ''}><span class="nav-icon nav-list" aria-hidden="true">${nucleoIcon("movements")}</span><small>Movimientos</small></button>
      <button class="mobile-add" data-a="quickAdd" aria-label="Registrar ingreso o gasto"><span aria-hidden="true">${nucleoIcon("add")}</span><small>Agregar</small></button>
      <button data-a="tab" data-i="debts" ${tab === 'debts' ? 'aria-current="page" class="active"' : ''}><span class="nav-icon nav-debts" aria-hidden="true">${nucleoIcon("debt")}</span><small>Deudas</small></button>
      <button data-a="more" aria-expanded="false" aria-controls="mobile-more-menu" ${['credits','agreement-simulator','budget','admin'].includes(tab) ? 'class="active"' : ''}><span class="nav-icon nav-more" aria-hidden="true">${nucleoIcon("more")}</span><small>Más</small></button>
    </nav>
    <div class="period-toolbar desktop-period"><div class="month-picker"><button data-a="mprev" aria-label="Mes anterior">‹</button><strong>${esc(mLabel(key))}</strong><button data-a="mnext" aria-label="Mes siguiente" ${key >= nextMonthKey() ? 'disabled' : ''}>›</button></div><div class="period-status">${closed ? `<span>Mes cerrado</span><button class="s" data-a="open">Reabrir mes</button>` : key < mk() ? '' : key > mk() ? '<span>Mes futuro · planificación</span>' : '<span class="live-status">Mes en curso</span>'}</div></div>
    ${S.warn ? `<p class="notice">${esc(S.warn)} <button class="s" data-a="refresh">Actualizar</button></p>` : ''}
    ${S.err ? `<p class="notice bad" role="alert">${esc(S.err)} <button class="s" onclick="location.reload()">Reintentar</button></p>` : ''}
    ${!creditDataAvailable ? (S.creditReady ? `<p class="notice bad" role="alert">No pudimos confirmar todos tus créditos. Los importes que dependen de esa información no se mostrarán como cero. <button class="s" data-a="creditRefresh">Reintentar carga</button></p>` : '<p class="notice">Actualizando créditos… Los importes relacionados permanecerán ocultos hasta confirmar la carga.</p>') : ''}
    ${closed ? '<p class="notice">Los movimientos de este mes están protegidos. Reabre el mes para hacer cambios.</p>' : ''}
    ${tab === 'summary' ? `<section class="cash-overview credit-cash-overview" aria-label="Indicadores financieros del mes">
      ${resultCardHTML(month, creditDataAvailable)}
      <div class="flow-cards credit-kpis"><article class="flow-card flow-card--income"><span class="flow-marker flow-marker--income">${nucleoIcon("banknote")}</span><div><span>Ingresos propios</span><strong>${cop(month.ownIncome)}</strong><small>Sin préstamos ni intereses recibidos.</small></div></article><article class="flow-card flow-card--ordinary"><span class="flow-marker flow-marker--ordinary">${nucleoIcon("shoppingBag")}</span><div><span>Gastos ordinarios</span><strong>${cop(month.ordinaryExpense || 0)}</strong><small>Costo de vida, sin deudas.</small></div></article><article class="flow-card flow-card--finance"><span class="flow-marker flow-marker--finance">${nucleoIcon("badgePercent")}</span><div><span>Intereses y cargos</span><strong>${creditDataAvailable ? cop(month.interestAndFees || 0) : "No disponible"}</strong><small>Costo de la deuda, sin capital.</small></div></article><article class="flow-card flow-card--cash"><span class="flow-marker flow-marker--cash">${nucleoIcon("scale")}</span><div><span>Flujo de caja</span><strong>${creditDataAvailable ? cop(month.cashFlow) : "No disponible"}</strong><small>${creditDataAvailable ? `${cop(month.incoming)} recibidos menos ${cop(month.outgoing)} pagados.` : "Incluye pagos de capital e intereses."}</small></div></article></div>
    </section>
    ${creditDataAvailable && !month.rows.length ? `<section class="welcome-card"><div><h2>Empieza con un movimiento</h2><p>Registra lo que recibes y lo que pagas. Si pagas una deuda, elige esa opción dentro de Gasto.</p></div><button class="p" data-a="addInc">Registrar ingreso</button><button data-a="addExp">Registrar gasto</button></section>` : ''}
    ${creditDataAvailable ? debtSummaryCard(balance, pending, debtMonth, mLabel(currentMonthKey)) : '<section class="panel-card"><h2>Deuda total no disponible</h2><p>No mostraremos un total incompleto mientras no podamos confirmar los créditos.</p></section>'}
    ${creditDataAvailable ? dueHTML(debts) : ''}
    ${creditDataAvailable ? `<section class="panel-card recent-movements-panel"><button type="button" class="recent-movements-toggle" data-a="toggleRecentMovements" aria-expanded="${S.recentMovementsExpanded ? "true" : "false"}" aria-controls="recent-movements-content"><span class="recent-movements-heading"><strong>Últimos movimientos</strong><small>${month.rows.length} movimientos este mes</small></span><span class="recent-movements-chevron ${S.recentMovementsExpanded ? "is-open" : ""}" aria-hidden="true">›</span></button><div id="recent-movements-content" class="recent-movements-content" ${S.recentMovementsExpanded ? "" : "hidden"}>${transactionsHTML(month.rows.slice(0, 6))}${month.rows.length > 6 ? '<button type="button" class="s recent-movements-all" data-a="tab" data-i="movements">Ver todos los movimientos</button>' : ""}</div></section>
    <section class="dashboard-grid dashboard-charts">${expenseTrendHTML(movements)}${expenseCategoriesHTML(month.expenses)}</section>` : '<section class="panel-card"><h2>Movimientos parcialmente disponibles</h2><p>Ocultamos el historial y los gráficos hasta confirmar que la carga de créditos terminó correctamente.</p></section>'}
    <details class="panel-card"><summary>Meta de ingresos y plan del mes</summary>${goalHTML(month)}${key === mk() ? (creditDataAvailable ? planHTML(debts, month.ownIncome, month.outgoing, { month: key, asOfDate: today(), ready: true, contracts: S.creditContracts || [], installments: S.creditInstallments || [], allocations: S.creditAllocations || [], transactions: S.creditTransactions || [] }) : '<p>El plan del mes no está disponible hasta confirmar los créditos.</p>') : '<p>El plan de pagos está disponible para el mes actual.</p>'}</details>` : ''}
    ${tab === 'movements' ? (creditDataAvailable ? movementsViewHTML(month, key) : '<section class="panel-card"><h2>Movimientos no disponibles</h2><p>Intenta cargar los créditos nuevamente para ver el historial completo.</p><button class="s" data-a="creditRefresh">Reintentar</button></section>') : ''}
    ${tab === 'debts' ? (creditDataAvailable ? debtsHTML(debts, balance, pending) : '<section class="panel-card"><h2>Deudas no disponibles</h2><p>No podemos confirmar el total de tus compromisos hasta cargar todos los créditos.</p><button class="s" data-a="creditRefresh">Reintentar</button></section>') : ''}
    ${tab === 'credits' ? CreditModule.html() : ''}
    ${tab === 'agreement-simulator' ? AgreementSimulator.html() : ''}
    ${tab === 'budget' ? (creditDataAvailable ? moneyHTML() : '<section class="panel-card"><h2>Presupuesto no disponible</h2><p>Las salidas y pagos pueden estar incompletos mientras no se confirmen los créditos.</p></section>') : ''}
    ${tab === 'admin' && S.isAdmin ? adminPanelHTML() : ''}
    ${nucleoReleaseBanner()}<footer class="app-footer">Resultado financiero y flujo de caja se muestran por separado <span>Valores en pesos colombianos (COP)</span><span class="app-version">${nucleoVersionLabel()}</span></footer>
  </div>`;
}

function debtSummaryMetrics(month, pending) {
  const paidPrincipal = month.rows
    .filter(row => row.source === "payments" ||
      (row.source === "creditTransactions" && row.transactionType === "payment" && row.direction === "expense"))
    .reduce((total, row) => total + Number(row.parts?.capital || 0), 0);
  const paid = Number(month.debtPaid || 0);
  const dueTotal = paid + Number(pending || 0);
  return {
    paid,
    paidPrincipal,
    paidPercentage: dueTotal > 0 ? Math.min(100, Math.round(paid / dueTotal * 100)) : 0,
  };
}

function signedCop(value) {
  return `${value < 0 ? "−" : "+"}${cop(Math.abs(value))}`;
}

function debtSummaryCard(balance, pending, month, monthLabel) {
  const metrics = debtSummaryMetrics(month, pending);
  const amount = value => debtCardValuesVisible ? cop(value) : "••••••";
  const percent = debtCardValuesVisible ? `${metrics.paidPercentage} %` : "•• %";
  const progressWidth = debtCardValuesVisible ? metrics.paidPercentage : 0;
  const cashFlow = debtCardValuesVisible ? signedCop(month.cashFlow) : "••••••";
  const result = debtCardValuesVisible ? signedCop(month.result) : "••••••";
  const eye = debtCardValuesVisible
    ? '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>'
    : '<path d="m3 3 18 18M10.6 10.6a2 2 0 0 0 2.8 2.8"/><path d="M9.9 5.2A10.8 10.8 0 0 1 12 5c6.4 0 10 7 10 7a16 16 0 0 1-3.1 3.8M6.2 6.2C3.5 8 2 12 2 12s3.6 7 10 7c1.2 0 2.3-.2 3.3-.6"/>';
  return `<section class="commitment-strip debt-summary-card" aria-label="Resumen de deudas">
    <header class="debt-summary-header">
      <div class="debt-summary-title"><span class="debt-summary-icon" aria-hidden="true">${nucleoIcon("landmark")}</span><h2>Tus deudas</h2></div>
      <button class="debt-visibility-toggle" type="button" data-a="toggleDebtCardValues" aria-label="${debtCardValuesVisible ? "Ocultar" : "Mostrar"} importes de deudas" aria-pressed="${!debtCardValuesVisible}"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">${eye}</svg><span>${debtCardValuesVisible ? "Ocultar" : "Mostrar"}</span></button>
    </header>
    <div class="debt-summary-metrics">
      <article class="debt-summary-metric"><span>Deuda total actual</span><strong>${amount(balance)}</strong><small>Lo que aún debes</small></article>
      <article class="debt-summary-metric"><span>Pendiente este mes</span><strong>${amount(pending)}</strong><small>Por pagar en ${esc(monthLabel)}</small></article>
    </div>
    <div class="debt-summary-paid">
      <div class="debt-summary-paid-heading"><span>Pagado este mes</span><strong>${amount(metrics.paid)}</strong></div>
      <div class="debt-summary-progress" role="progressbar" aria-label="Pagos realizados de lo programado en ${esc(monthLabel)}" aria-valuemin="0" aria-valuemax="100" ${debtCardValuesVisible ? `aria-valuenow="${metrics.paidPercentage}"` : 'aria-hidden="true"'}><span style="width:${progressWidth}%"></span></div>
      <small>${debtCardValuesVisible ? `${percent} de lo que tocaba pagar en ${esc(monthLabel)}` : "Porcentaje oculto"}</small>
    </div>
    <div class="debt-summary-capital"><div><span class="debt-summary-capital-icon" aria-hidden="true">${nucleoIcon("scale")}</span><span>Capital abonado</span></div><strong>${amount(metrics.paidPrincipal)}</strong></div>
    <p class="debt-summary-explanation">El capital reduce tu deuda, pero no es un gasto. Por eso el flujo de caja es <strong>${cashFlow}</strong> y el resultado, <strong>${result}</strong>.</p>
    <button class="debt-summary-link" type="button" data-a="tab" data-i="debts">Ver deudas</button>
  </section>`;
}

function transactionsHTML(rows) {
  if (!rows.length) return '<div class="empty-state"><h3>Aún no hay movimientos este mes</h3><p>Agrega un ingreso o gasto con los botones de arriba.</p></div>';
  return `<div class="transaction-list">${rows.map(r => {
    const split = r.parts ? `Capital ${cop(r.parts.capital)} · intereses ${cop(r.parts.interest)}${r.parts.fees ? ` · cargos ${cop(r.parts.fees)}` : ''}` : '';
    const locked = !!S.closed?.[r.date.slice(0, 7)];
    const actions = movementActionsHTML(r);
    return `<div class="transaction-row"><span class="transaction-icon ${r.direction === 'income' ? 'income' : 'expense'}" aria-hidden="true">${nucleoIcon(r.direction === "income" ? "income" : "expense")}</span><div class="transaction-info"><strong>${esc(r.title)}</strong><small>${esc(r.cat)} · ${esc(shortDate(r.date))}</small>${split ? `<small class="transaction-detail">${split}</small>` : ''}${r.source === 'payments' && r.note ? `<small class="transaction-detail">${esc(r.note)}</small>` : ''}</div><strong class="transaction-amount ${r.direction === 'income' ? 'ok' : ''}">${r.direction === 'income' ? '+' : '−'}${cop(r.amount)}</strong>${actions}</div>`;
  }).join('')}</div>`;
}
function movementActionsHTML(r) {
  const locked = !!S.closed?.[r.date.slice(0, 7)];
  return `<div class="movement-actions">${r.source === 'creditTransactions' && r.transactionType === 'payment'
      ? locked ? '<span class="tag">Cerrado</span>' : r.hasExtraPrincipal ? '<span class="tag">Abono extra · revisión manual</span>' : r.canReverse ? `<button class="s" data-a="creditReversePayment" data-i="${esc(r.id)}">Anular pago</button>` : '<span class="tag">Anula primero los pagos posteriores</span>'
      : r.source === 'creditTransactions' && r.transactionType === 'disbursement' && r.canDeleteCreditContract
        ? locked ? '<span class="tag">Cerrado</span>' : `<button class="s" data-a="creditDeleteContract" data-i="${esc(r.id)}">Eliminar crédito</button>`
        : r.nonEditable ? '<span class="movement-protected" role="img" aria-label="Crédito protegido" title="Este movimiento se administra desde el módulo Créditos"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg><span>Protegido</span></span>' : locked ? '<span class="movement-protected" role="img" aria-label="Mes cerrado" title="Reabre el mes para modificar este movimiento"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg><span>Cerrado</span></span>' : `<button class="icon-action" data-a="${r.action}" data-i="${esc(r.id)}" aria-label="Editar ${esc(r.title)}" title="Editar"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4Z"/></svg></button>${r.deleteAction ? `<button class="icon-action delete-action" data-a="${r.deleteAction}" data-i="${esc(r.id)}" aria-label="Eliminar ${esc(r.title)}" title="Eliminar"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2m3 0-1 14H6L5 6m4 4v6m6-6v6"/></svg></button>` : ''}`}</div>`;
}

// MOVIMIENTOS (vista móvil): solo presentación. Usa los totales y filas que ya calcula Finance.
let MOVEMENT_UI = { filter: 'all', openId: null, menuOpen: false };
const MOVEMENT_FILTERS = [['all', 'Todo'], ['income', 'Ingresos'], ['expense', 'Gastos'], ['debts', 'Deudas']];
function movementMatchesFilter(row, filter) {
  if (filter === 'income') return row.source === 'incomes';
  if (filter === 'expense') return row.source === 'expenses';
  if (filter === 'debts') return row.source === 'payments' || row.source === 'creditTransactions';
  return true;
}
function movementDayLabel(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ''))) return String(date || '');
  const [year, month, day] = date.split('-').map(Number);
  const parts = new Intl.DateTimeFormat('es-CO', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC' })
    .formatToParts(new Date(Date.UTC(year, month - 1, day)));
  const pick = type => (parts.find(part => part.type === type)?.value || '').replace('.', '');
  return `${pick('weekday')} ${pick('day')} ${pick('month')}`;
}
function movementSignedTotal(rows) {
  return rows.reduce((total, row) => total + (row.direction === 'income' ? 1 : -1) * Number(row.amount || 0), 0);
}
function movementRowHTML(r) {
  const open = MOVEMENT_UI.openId === r.uid, income = r.direction === 'income';
  const split = r.parts ? `Capital ${cop(r.parts.capital)} · intereses ${cop(r.parts.interest)}${r.parts.fees ? ` · cargos ${cop(r.parts.fees)}` : ''}` : '';
  const note = r.source === 'payments' && r.note ? `<p>${esc(r.note)}</p>` : '';
  const detail = open ? `<div class="mv-detail">${split ? `<p>${split}</p>` : ''}${note}<p>Fecha: ${esc(shortDate(r.date))}</p>${movementActionsHTML(r)}</div>` : '';
  return `<div class="mv-item${open ? ' open' : ''}"><button type="button" class="mv-row" data-a="mvToggle" data-i="${esc(r.uid)}" aria-expanded="${open}"><span class="mv-main"><strong>${esc(r.title)}</strong><small>${esc(r.cat)}</small></span><strong class="mv-amount${income ? ' in' : ''}">${income ? '+' : '−'}${cop(r.amount)}</strong></button>${detail}</div>`;
}
function movementsViewHTML(month, key) {
  const filter = MOVEMENT_FILTERS.some(([id]) => id === MOVEMENT_UI.filter) ? MOVEMENT_UI.filter : 'all';
  const rows = month.rows.filter(row => movementMatchesFilter(row, filter));
  const monthName = String(mLabel(key) || '');
  const count = filter === 'all' ? `${month.rows.length} movimientos` : `${rows.length} de ${month.rows.length} movimientos`;
  const groups = [];
  for (const row of rows) {
    const last = groups[groups.length - 1];
    if (last && last.date === row.date) last.rows.push(row); else groups.push({ date: row.date, rows: [row] });
  }
  const list = !month.rows.length
    ? '<div class="empty-state"><h3>Aún no hay movimientos este mes</h3><p>Agrega un ingreso o gasto con el botón +.</p></div>'
    : !rows.length
      ? '<div class="empty-state"><h3>No hay movimientos en este filtro</h3><p>Prueba con otro filtro o con “Todo”.</p></div>'
      : groups.map(group => {
        const total = movementSignedTotal(group.rows);
        return `<section class="mv-day"><header class="mv-day-head"><span>${esc(movementDayLabel(group.date))}</span><span>${total < 0 ? '−' : '+'}${cop(Math.abs(total))}</span></header>${group.rows.map(movementRowHTML).join('')}</section>`;
      }).join('');
  const menu = MOVEMENT_UI.menuOpen
    ? '<div class="mv-menu" role="menu"><button type="button" role="menuitem" data-a="mvReport">Ver reporte</button><button type="button" role="menuitem" data-a="mvPdf">Descargar extracto PDF</button></div>'
    : '';
  return `<section class="mv-view panel-card" aria-label="Movimientos">
    <header class="mv-head"><div><h2 class="mv-title">Movimientos</h2><p class="mv-sub">${esc(monthName.charAt(0).toUpperCase() + monthName.slice(1))} · ${count}</p></div><div class="mv-menu-wrap"><button type="button" class="mv-more" data-a="mvMenu" aria-label="Más opciones" aria-haspopup="menu" aria-expanded="${MOVEMENT_UI.menuOpen}"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/></svg></button>${menu}</div></header>
    <div class="mv-totals"><div><span>Entradas</span><strong class="in">+${cop(month.incoming)}</strong></div><div><span>Salidas</span><strong>−${cop(month.outgoing)}</strong></div></div>
    <div class="mv-filters" role="group" aria-label="Filtrar movimientos">${MOVEMENT_FILTERS.map(([id, label]) => `<button type="button" data-a="mvFilter" data-i="${id}" aria-pressed="${filter === id}" class="${filter === id ? 'active' : ''}">${label}</button>`).join('')}</div>
    <div class="mv-list">${list}</div>
  </section>`;
}
function debtsHTML(debts, balance, pending) {
  return `<section class="panel-card"><div class="panel-heading"><div><span class="eyebrow">COMPROMISOS</span><h2>Mis deudas</h2><p>Saldos actuales al día de hoy · independientes del mes consultado</p></div><div class="debt-heading-actions"><button class="s" data-a="exportDebtPdf">Descargar informe PDF</button><button class="p" data-a="addDebt">+ Agregar deuda</button></div></div><p class="explanation">Agregar una deuda registra lo que debes. El gasto se genera cuando pagas. Indica el capital pendiente al comenzar a usar la app; no vuelvas a registrar pagos anteriores a ese saldo.</p><div class="debt-totals"><div><small>Saldo actual</small><strong>${cop(balance)}</strong></div><div><small>Pendiente del mes actual</small><strong>${cop(pending)}</strong></div></div><div class="debt-list">${debts.length ? debts.map(d => `<div class="debt-row"><div class="debt-main"><span class="debt-number" aria-hidden="true">${d.act ? '↘' : '✓'}</span><div class="debt-name"><strong>${esc(d.name)}</strong><small>${d.act ? "Intereses " + cop(d.monthlyInterest || 0) + "/mes" + (d.dueDate ? " · próximo vencimiento: " + shortDate(d.dueDate) : d.firstDueDate ? " · primer vencimiento: " + shortDate(d.firstDueDate) : d.dueDay ? " · día de pago mensual: " + d.dueDay : "") : 'Deuda pagada'}</small>${d.totalInstallments ? `<small class="debt-installments">Cuotas: ${d.done} de ${d.totalInstallments} pagadas · faltan ${d.remainingInstallments}</small>` : ''}</div></div><div class="debt-balance"><strong>${cop(d.bal)}</strong><small>Capital pendiente</small></div><div class="debt-actions">${d.act ? `<button class="p s" data-a="addPay" data-i="${esc(d.id)}">Pagar</button>` : '<span class="tag g">Pagada</span>'}<button class="s" data-a="editDebt" data-i="${esc(d.id)}">Editar</button><button class="s" data-a="delDebt" data-i="${esc(d.id)}">Eliminar</button></div></div>`).join('') : '<div class="empty-state"><h3>Agrega tu primera deuda</h3><p>Después puedes registrar cada pago como un gasto y ver cómo baja el capital pendiente.</p></div>'}</div></section>${dueHTML(debts)}<details class="panel-card"><summary>Explorar cuándo terminaría de pagar</summary>${simHTML(debts)}</details>`;
}
function expenseTrendHTML(movements) {
  const key = S.viewM || mk(), [year, month] = key.split('-').map(Number);
  const months = Array.from({ length: 6 }, (_, i) => { const d = new Date(year, month - 6 + i, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; });
  const values = months.map(k => Finance.month(S, k, movements).outgoing), max = Math.max(...values, 1);
  return `<article class="panel-card chart-card"><div class="panel-heading"><div><h2>Cómo cambian tus salidas</h2><p>Últimos 6 meses</p></div></div><div class="bar-chart" role="img" aria-label="${esc(months.map((k, i) => `${mLabel(k)}: ${cop(values[i])}`).join('; '))}">${values.map((value, i) => `<div class="bar-column"><span class="bar-value" title="${cop(value)}">${compactCop(value)}</span><div class="bar-track"><i style="height:${(value === 0 ? 0 : Math.max(1, value / max * 100))}%"></i></div><small>${esc(MESES[Number(months[i].slice(5)) - 1].slice(0, 3))}</small></div>`).join('')}</div></article>`;
}
function expenseCategoryGroups(expenses) {
  const financialCategories = new Set(["Gastos financieros", "Intereses y cargos de créditos"]);
  const grouped = new Map();
  for (const expense of expenses) {
    const sourceCategory = String(expense.cat || "Otros");
    const category = financialCategories.has(sourceCategory) ? "Intereses y cargos" : sourceCategory;
    grouped.set(category, (grouped.get(category) || 0) + Number(expense.amount || 0));
  }
  return [...grouped].map(([name, amount]) => ({ name, amount })).sort((a, b) => b.amount - a.amount);
}
function expenseCategoriesHTML(expenses) {
  const palette = ['#1746A2', '#2875D0', '#48A6E8', '#153B70', '#659BCB', '#80BFE8', '#526E99', '#A4BCD5', '#365782', '#C1D2E5'];
  const groups = expenseCategoryGroups(expenses);
  const total = groups.reduce((sum, group) => sum + group.amount, 0);
  let from = 0;
  const slices = groups.map((g, i) => { const start = from; from += total ? g.amount / total * 100 : 0; return `${palette[i < 3 ? i : 3 + ((i - 3) % (palette.length - 3))]} ${start}% ${from}%`; });
  const legendDescription = groups.map(group => `${group.name}: ${cop(group.amount)}`).join("; ");
  return `<article class="panel-card chart-card"><div class="panel-heading"><div><h2>Gastos por categoría</h2><p>Gastos y costos financieros; el capital de créditos no se clasifica como gasto</p></div></div><div class="category-chart">${total ? `<div class="donut-chart" role="img" aria-label="Gastos clasificados ${cop(total)}. ${esc(legendDescription)}" style="background:conic-gradient(${slices.join(',')})"><div><strong title="${cop(total)}">${cop(total)}</strong><small>Gastos clasificados</small></div></div><div class="category-legend">${groups.map((g, i) => `<div class="legend-row"><span class="legend-dot" style="--dot-color:${palette[i < 3 ? i : 3 + ((i - 3) % (palette.length - 3))]}"></span><span>${esc(g.name)}</span><strong>${cop(g.amount)}</strong></div>`).join('')}</div>` : '<p class="empty-state">Tu distribución aparece cuando registres un gasto clasificado.</p>'}</div></article>`;
}
function moneyHTML() {
  const month = Finance.month(S, S.viewM || mk());
  const categories = [...new Set([
    ...(S.cats || CATS),
    'Pagos de deudas',
    'Costos de ingresos',
    ...month.expenses.map(e => e.cat).filter(category => category !== 'Intereses y cargos de créditos'),
    ...Object.keys(S.budget || {}).filter(category => category !== 'Intereses y cargos de créditos')
  ])];
  const rows = categories.map(c => {
    const spent = c === 'Pagos de deudas'
      ? month.debtPaid
      : Finance.sum(month.expenses.filter(e => e.cat === c));
    const limit = S.budget?.[c] || 0;
    return { active: !!limit || spent > 0, html: `<article class="budget-row"><div class="row"><strong>${esc(c)}</strong><span>${cop(spent)}${limit ? ` <small>de ${cop(limit)}</small>` : ''}</span></div>${limit ? `<div class="bar"><i style="width:${Math.min(100, spent / limit * 100)}%;${spent > limit ? 'background:var(--rd)' : ''}"></i></div><small class="${spent > limit ? 'bad' : 'mu'}">${spent > limit ? `Excedido en ${cop(spent - limit)}` : `Quedan ${cop(limit - spent)}`}</small>` : ''}</article>` };
  });
  const activeRows = rows.filter(row => row.active).map(row => row.html).join('');
  const inactiveRows = rows.filter(row => !row.active).map(row => row.html).join('');
  const inactiveCount = rows.length - rows.filter(row => row.active).length;
  return `<section class="panel-card"><div class="panel-heading"><div><span class="eyebrow">PRESUPUESTO</span><h2>Presupuesto mensual</h2><p>Los limites se repiten cada mes.</p></div><button class="p" data-a="budget">Definir límites</button></div><div class="budget-list">${activeRows}</div>${inactiveCount ? `<details class="budget-more"><summary>Sin limite ni gastos (${inactiveCount})</summary><div class="budget-list">${inactiveRows}</div></details>` : ''}<div class="panel-note">Salidas del mes: <strong>${cop(month.outgoing)}</strong></div><button class="s" data-a="cats">Administrar categorías cotidianas</button></section>`;
}
function goalHTML(month) {
  const percent = S.goal ? Math.max(0, Math.min(100, month.netIncome / S.goal * 100)) : 0;
  return `<div class="goal-progress"><div class="panel-heading"><div><h2>Meta de ingresos propios netos</h2><p>No incluye préstamos. Registra cada ingreso propio después de descontar sus costos.</p></div><button class="s" data-a="goal">Editar meta</button></div><div class="row"><span>${cop(month.netIncome)} de ${cop(S.goal)}</span><strong>${Math.round(percent)}%</strong></div><div class="bar"><i style="width:${percent}%"></i></div><p class="mu">${S.goal ? `Faltan ${cop(Math.max(0, S.goal - month.netIncome))} para la meta.` : 'Define una meta para ver tu avance.'}</p></div>`;
}
