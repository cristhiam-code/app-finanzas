// ESTADO: atajo $ y el objeto S con todo lo que la app tiene en memoria
const $ = (id) => document.getElementById(id),
  S = {
    tab: "summary",
    expenses: [],
    budget: {},
    simB: 0,
    debts: [],
    assets: [],
    payments: [],
    incomes: [],
    creditContracts: [],
    creditInstallments: [],
    creditTransactions: [],
    creditAllocations: [],
    creditReady: false,
    creditError: "",
    goal: 0,
    db: null,
    ready: false,
    cats: null,
    cloud: false,
    err: "",
    offlinePending: 0,
    viewM: null, // mes que se está viendo (null = el actual)
    closed: {}, // { "YYYY-MM": {at, gastos, n} } meses cerrados
  };
