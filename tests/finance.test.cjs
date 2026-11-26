const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const context = {};
context.globalThis = context;
vm.runInNewContext(
  fs.readFileSync(path.join(__dirname, "../js/core/finance.js"), "utf8"),
  context,
);
const Finance = context.Finance;
const plain = value => JSON.parse(JSON.stringify(value));
context.window = context;
vm.runInNewContext(
  fs.readFileSync(path.join(__dirname, "../js/features/debt-schedule.js"), "utf8"),
  context,
);

const state = {
  debts: [{ id: "debt-1", name: "Tarjeta" }],
  payments: [
    { id: "payment-1", debtId: "debt-1", date: "2026-06-03", amount: 100, type: "interes" },
  ],
  incomes: [
    { id: "income-1", date: "2026-06-04", source: "Salario", gross: 1000, cost: 30, kind: "own" },
  ],
  expenses: [
    { id: "expense-1", date: "2026-06-05", amount: 50, cat: "Mercado" },
    { id: "expense-2", date: "2026-07-05", amount: 900, cat: "Arriendo" },
  ],
};

test("monthly totals preserve legacy interest-only payments and income costs", () => {
  const month = Finance.month(state, "2026-06");
  assert.equal(month.incoming, 1000);
  assert.equal(month.outgoing, 180);
  assert.equal(month.result, 820);
  assert.equal(month.ownIncome, 1000);
  assert.equal(month.netIncome, 970);
  assert.equal(month.debtPaid, 100);
  assert.equal(month.interestPaid, 100);
  assert.equal(month.debtPrincipalPaid, 0);
  assert.equal(month.rows.length, 4);
});

test("loans are financing, not own income or economic profit", () => {
  const month = Finance.month({
    debts: [], expenses: [], payments: [],
    incomes: [{ id: "loan", date: "2026-06-01", source: "Banco", gross: 500000, cost: 0, kind: "loan" }]
  }, "2026-06");
  assert.equal(month.incoming, 500000);
  assert.equal(month.financingInflows, 500000);
  assert.equal(month.ownIncome, 0);
  assert.equal(month.result, 0);
  assert.equal(month.cashFlowChange, 500000);
});

test("principal repayment reduces cash and debt but is not an economic expense", () => {
  const month = Finance.month({
    debts: [{ id: "d", name: "Banco" }], incomes: [],
    expenses: [{ id: "rent", date: "2026-06-01", amount: 100000, cat: "Arriendo" }],
    payments: [{ id: "p", debtId: "d", date: "2026-06-02", amount: 300000, parts: { capital: 250000, interest: 40000, fees: 10000 } }]
  }, "2026-06");
  assert.equal(month.debtPrincipalPaid, 250000);
  assert.equal(month.interestPaid, 40000);
  assert.equal(month.debtFeesPaid, 10000);
  assert.equal(month.economicExpenses, 150000);
  assert.equal(month.result, -150000);
  assert.equal(month.cashOutflow, 400000);
  assert.equal(month.cashFlowChange, -400000);
});

test("refinancing keeps new loan separate from old debt principal repayment", () => {
  const month = Finance.month({
    debts: [{ id: "old", name: "Deuda anterior" }], expenses: [],
    incomes: [{ id: "new-loan", date: "2026-06-01", source: "Nuevo crédito", gross: 800000, kind: "loan" }],
    payments: [{ id: "old-payment", debtId: "old", date: "2026-06-02", amount: 800000, parts: { capital: 800000, interest: 0, fees: 0 } }]
  }, "2026-06");
  assert.equal(month.ownIncome, 0);
  assert.equal(month.financingInflows, 800000);
  assert.equal(month.debtPrincipalPaid, 800000);
  assert.equal(month.result, 0);
  assert.equal(month.cashFlowChange, 0);
});

test("legacy payment explicitly typed as capital remains compatible", () => {
  const month = Finance.month({
    debts: [{ id: "d", name: "Banco" }], incomes: [], expenses: [],
    payments: [{ id: "p", debtId: "d", date: "2026-06-02", amount: 200, type: "capital" }]
  }, "2026-06");
  assert.equal(month.debtPrincipalPaid, 200);
  assert.equal(month.interestPaid, 0);
  assert.equal(month.result, 0);
  assert.equal(month.cashOutflow, 200);
});

test("monthly totals match when reusing movements across month queries", () => {
  const allMovements = Finance.movements(state);
  const withDefaultMovements = Finance.month(state, "2026-06");
  const withReusedMovements = Finance.month(state, "2026-06", allMovements);
  const followingMonth = Finance.month(state, "2026-07", allMovements);
  assert.deepEqual(JSON.parse(JSON.stringify(withReusedMovements)), JSON.parse(JSON.stringify(withDefaultMovements)));
  assert.equal(followingMonth.incoming, 0);
  assert.equal(followingMonth.outgoing, 900);
  assert.equal(followingMonth.result, -900);
  assert.equal(followingMonth.rows.length, 1);
});

test("debt simulator does not promise a payoff date while relational credits are excluded", () => {
  const context = {
    S: { simB: 500_000, creditReady: true, creditError: "", creditIntegrityError: "",
      creditContracts: [{ id: "credit-1", direction: "payable", status: "active" }] },
    cop: value => String(value),
    esc: value => String(value),
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../js/features/debt-simulator.js"), "utf8"), context);
  const html = context.simHTML([{ id: "legacy", name: "Deuda", act: true, bal: 1000, interestEstimateKnown: true }]);
  assert.match(html, /todavía no incorpora los créditos relacionales/i);
  context.S.creditReady = false;
  const loadingHtml = context.simHTML([{ id: "legacy", act: true, bal: 1000, interestEstimateKnown: true }]);
  assert.match(loadingHtml, /módulo de créditos todavía no está cargado/i);
});

test("monthly financial totals remain provisional until relational credits are loaded", () => {
  const loadingState = {
    db: {}, debts: [], payments: [], incomes: [], expenses: [],
    creditReady: undefined, creditContracts: undefined,
  };
  const loadingMonth = Finance.month(loadingState, "2026-06");
  assert.equal(loadingMonth.economicResultComplete, false);
  assert.equal(loadingMonth.cashFlowComplete, false);
  const loadedMonth = Finance.month({ ...loadingState, creditReady: true, creditContracts: [], creditTransactions: [] }, "2026-06");
  assert.equal(loadedMonth.economicResultComplete, true);
  assert.equal(loadedMonth.cashFlowComplete, true);
});

test("voided credit payments are excluded from the movement ledger and monthly totals", () => {
  const monthState = {
    debts: [], incomes: [], expenses: [], payments: [],
    creditReady: true, creditError: "",
    creditContracts: [{ id: "credit-1", name: "Prueba", direction: "payable" }],
    creditTransactions: [
      { id: "voided", creditId: "credit-1", transactionType: "payment", date: "2026-06-08", amount: 200, principalAmount: 200, interestAmount: 0, feesAmount: 0, cashDirection: "outflow", isVoided: true },
      { id: "active", creditId: "credit-1", transactionType: "payment", date: "2026-06-09", amount: 100, principalAmount: 100, interestAmount: 0, feesAmount: 0, cashDirection: "outflow", isVoided: false },
    ],
  };
  const movements = Finance.movements(monthState);
  assert.equal(movements.length, 1);
  assert.equal(movements[0].id, "active");
  const month = Finance.month(monthState, "2026-06", movements);
  assert.equal(month.cashOutflow, 100);
  assert.equal(month.debtPrincipalPaid, 100);
  assert.equal(month.debtPaid, 100);
  assert.equal(month.economicResult, 0);
});

test("credit summary excludes voided principal payments from the current balance", () => {
  const context = {
    S: { debts: [] },
    A: {},
    Finance: { validateLegacyCreditLinks: () => {} },
    mk: () => "2026-11",
    today: () => "2026-11-26",
  };
  context.globalThis = context;
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../js/features/credits.js"), "utf8"), context);
  context.CreditModule.normalizeData({
    contracts: [{
      id: "credit-1", direction: "payable", name: "Prueba", principal: 1000,
      interest_mode: "balance", frequency: "monthly", start_date: "2026-10-01",
      first_due_date: "2026-11-01", installment_count: 1, rate: 0,
      rate_unit: "annual_effective", fixed_interest_amount: 0, fee_per_installment: 0,
      single_interest_mode: "simple", originated_cash: true, status: "active", schedule_version: 1,
    }],
    installments: [{
      id: "installment-1", credit_id: "credit-1", installment_no: 1, due_date: "2026-11-01",
      opening_balance: 1000, principal_due: 1000, interest_due: 0, fees_due: 0,
      total_due: 1000, schedule_version: 1, is_current: true,
    }],
    transactions: [
      { id: "voided", credit_id: "credit-1", transaction_type: "payment", transaction_date: "2026-11-05", amount: 200, principal_amount: 200, interest_amount: 0, fees_amount: 0, cash_direction: "outflow", is_voided: true },
      { id: "active", credit_id: "credit-1", transaction_type: "payment", transaction_date: "2026-11-06", amount: 100, principal_amount: 100, interest_amount: 0, fees_amount: 0, cash_direction: "outflow", is_voided: false },
    ],
    allocations: [{ id: "allocation-1", credit_id: "credit-1", transaction_id: "active", installment_id: "installment-1", allocation_type: "installment", principal_amount: 100, interest_amount: 0, fees_amount: 0 }],
  });
  assert.equal(context.S.creditTransactions.find(row => row.id === "voided").isVoided, true);
  assert.equal(context.CreditModule.summary("2026-11").payableBalance, 900);
  assert.equal(context.S.creditIntegrityError, "");
});

test("new credit principal affects cash flow but not income or expenses", () => {
  const monthState = {
    debts: [{ id: "debt-1", name: "Histórica" }],
    payments: [{ id: "legacy-payment", debtId: "debt-1", date: "2026-06-03", amount: 50, type: "capital" }],
    incomes: [
      { id: "salary", date: "2026-06-04", source: "Salario", gross: 1000, cost: 0, kind: "own" },
      { id: "legacy-loan", date: "2026-06-05", source: "Préstamo antiguo", gross: 500, cost: 0, kind: "loan" },
    ],
    expenses: [{ id: "market", date: "2026-06-06", amount: 100, cat: "Mercado" }],
    creditContracts: [{ id: "payable", name: "Crédito recibido" }, { id: "receivable", name: "Préstamo entregado" }],
    creditTransactions: [
      { id: "disbursement", creditId: "payable", transactionType: "disbursement", date: "2026-06-07", amount: 80000, principalAmount: 80000, interestAmount: 0, feesAmount: 0, cashDirection: "inflow" },
      { id: "payment-out", creditId: "payable", transactionType: "payment", date: "2026-06-08", amount: 1100, principalAmount: 1000, interestAmount: 80, feesAmount: 20, cashDirection: "outflow" },
      { id: "payment-in", creditId: "receivable", transactionType: "payment", date: "2026-06-09", amount: 550, principalAmount: 500, interestAmount: 40, feesAmount: 10, cashDirection: "inflow" },
    ],
  };
  const month = Finance.month(monthState, "2026-06");

  assert.equal(month.incoming, 82050);
  assert.equal(month.outgoing, 1250);
  assert.equal(month.cashFlow, 80800);
  assert.equal(month.result, 850);
  assert.equal(month.ownIncome, 1050);
  assert.equal(month.netIncome, 1050);
  assert.equal(month.financingInflows, 80500);
  assert.equal(month.expenses.reduce((total, row) => total + row.amount, 0), 200);
  assert.equal(month.rows.filter(row => row.source === "creditTransactions").length, 3);
});


test("percentage interest is estimated from the outstanding principal", () => {
  context.S = {
    debts: [{ id: "rate-monthly", name: "Crédito", initialAmount: 1000000, balanceType: "principal_only", interestStatus: "accruing", interestBase: "current_principal", debtProfileVersion: 1, interestMode: "percentage", interestRate: 2, interestPeriod: "monthly" }],
    payments: [], incomes: [], expenses: []
  };
  context.mk = () => "2026-11";
  vm.runInNewContext(
    fs.readFileSync(path.join(__dirname, "../js/core/calculations.js"), "utf8"),
    context,
  );
  let debt = context.calc()[0];
  assert.equal(debt.estimatedMonthlyInterest, 20000);
  assert.equal(debt.intDue, 20000);

  context.S.payments.push({
    id: "partial-payment", debtId: "rate-monthly", date: "2026-11-10", amount: 255000,
    parts: { capital: 250000, interest: 5000, fees: 0 }
  });
  debt = context.calc()[0];
  assert.equal(debt.bal, 750000);
  assert.equal(debt.estimatedMonthlyInterest, 15000);
  assert.equal(debt.intDue, 10000);
});

test("debt balance is marked provisional when legacy payments are unclassified", () => {
  context.S = {
    debts: [{ id: "legacy-unknown", name: "Deuda antigua", initialAmount: 1000000, monthlyInterest: 50000 }],
    payments: [{ id: "unknown-payment", debtId: "legacy-unknown", date: "2026-11-05", amount: 200000, type: "cuota" }],
    incomes: [], expenses: [],
  };
  const debt = context.calc()[0];
  assert.equal(debt.cap, 0);
  assert.equal(debt.bal, 1000000);
  assert.equal(debt.unclassifiedPaymentAmount, 200000);
  assert.equal(debt.balanceProvisional, true);
  assert.equal(debt.interestEstimateKnown, false);
  assert.equal(debt.estimatedMonthlyInterest, 0);
  assert.equal(debt.intDue, 0);
});

test("annual percentage interest is divided by twelve for a monthly estimate", () => {
  context.S = {
    debts: [{ id: "rate-annual", name: "Crédito anual", initialAmount: 1000000, balanceType: "principal_only", interestStatus: "accruing", interestBase: "current_principal", debtProfileVersion: 1, interestMode: "percentage", interestRate: 24, interestPeriod: "annual" }],
    payments: [], incomes: [], expenses: []
  };
  const debt = context.calc()[0];
  assert.equal(debt.estimatedMonthlyInterest, 20000);
});

test("legacy debt without a confirmed profile does not invent an interest estimate", () => {
  context.S = {
    debts: [{ id: "legacy", name: "Deuda anterior", initialAmount: 1000000, monthlyInterest: 45000 }],
    payments: [], incomes: [], expenses: []
  };
  const debt = context.calc()[0];
  assert.equal(debt.interestEstimateKnown, false);
  assert.equal(debt.estimatedMonthlyInterest, 0);
  assert.equal(debt.intDue, 0);
});

test("confirmed fixed monthly interest is estimated only with fixed-amount base", () => {
  context.S = {
    debts: [{ id: "fixed", name: "Deuda con interés fijo", initialAmount: 1000000,
      balanceType: "consolidated_includes_interest", interestStatus: "accruing",
      interestBase: "fixed_amount", debtProfileVersion: 1,
      interestMode: "fixed", monthlyInterest: 45000 }],
    payments: [], incomes: [], expenses: []
  };
  const debt = context.calc()[0];
  assert.equal(debt.interestEstimateKnown, true);
  assert.equal(debt.estimatedMonthlyInterest, 45000);
  assert.equal(debt.intDue, 45000);
});

test("consolidated balance with frozen interest never accrues a new estimate", () => {
  context.S = {
    debts: [{ id: "frozen", name: "Saldo consolidado", initialAmount: 580000,
      balanceType: "consolidated_includes_interest", interestStatus: "frozen",
      interestBase: "unknown", debtProfileVersion: 1, interestMode: "percentage", interestRate: 10 }],
    payments: [], incomes: [], expenses: []
  };
  const debt = context.calc()[0];
  assert.equal(debt.interestEstimateKnown, true);
  assert.equal(debt.estimatedMonthlyInterest, 0);
  assert.equal(debt.intDue, 0);
});

test("confirmed frozen interest is known even when balance composition is unknown", () => {
  context.S = {
    debts: [{ id: "frozen-unknown", name: "Saldo por confirmar", initialAmount: 500000,
      balanceType: "unknown", interestStatus: "frozen", interestBase: "unknown",
      debtProfileVersion: 1, interestMode: "percentage", interestRate: 10 }],
    payments: [], incomes: [], expenses: []
  };
  const debt = context.calc()[0];
  assert.equal(debt.interestEstimateKnown, true);
  assert.equal(debt.estimatedMonthlyInterest, 0);
  assert.equal(debt.intDue, 0);
});

test("unknown balance composition prevents percentage interest estimates", () => {
  context.S = {
    debts: [{ id: "unknown", name: "Saldo no aclarado", initialAmount: 500000,
      balanceType: "unknown", interestStatus: "accruing", interestBase: "current_principal",
      debtProfileVersion: 1, interestMode: "percentage", interestRate: 10 }],
    payments: [], incomes: [], expenses: []
  };
  const debt = context.calc()[0];
  assert.equal(debt.interestEstimateKnown, false);
  assert.equal(debt.estimatedMonthlyInterest, 0);
  assert.equal(debt.intDue, 0);
});


test("credit-card purchase is an economic expense but not an immediate cash outflow", () => {
  const month = Finance.month({
    debts: [{ id: "card", name: "Tarjeta", kind: "credit_card" }],
    incomes: [],
    payments: [],
    expenses: [{ id: "purchase", date: "2026-06-10", amount: 300000, cat: "Mercado", paymentMethod: "credit_card", debtId: "card" }]
  }, "2026-06");
  assert.equal(month.ordinaryExpenses, 300000);
  assert.equal(month.cardPurchases, 300000);
  assert.equal(month.economicExpenses, 300000);
  assert.equal(month.economicResult, -300000);
  assert.equal(month.cashOutflow, 0);
  assert.equal(month.cashFlowChange, 0);
});

test("credit-card repayment reduces cash and liability without repeating the purchase expense", () => {
  const month = Finance.month({
    debts: [{ id: "card", name: "Tarjeta", kind: "credit_card" }],
    incomes: [],
    expenses: [{ id: "purchase", date: "2026-06-10", amount: 300000, cat: "Mercado", paymentMethod: "credit_card", debtId: "card" }],
    payments: [{ id: "payment", debtId: "card", date: "2026-06-20", amount: 100000, parts: { capital: 100000, interest: 0, fees: 0 } }]
  }, "2026-06");
  assert.equal(month.economicExpenses, 300000);
  assert.equal(month.debtPrincipalPaid, 100000);
  assert.equal(month.cashOutflow, 100000);
  assert.equal(month.planningOutflow, 100000);
  assert.equal(month.economicResult, -300000);
  assert.equal(month.cashFlowChange, -100000);
});

test("credit-card balance adds purchases and subtracts principal repayments", () => {
  context.S = {
    debts: [{ id: "card", name: "Tarjeta", kind: "credit_card", initialAmount: 500000 }],
    expenses: [{ id: "purchase", debtId: "card", paymentMethod: "credit_card", amount: 300000, date: "2026-11-10" }],
    payments: [{ id: "payment", debtId: "card", amount: 100000, date: "2026-11-20", parts: { capital: 100000, interest: 0, fees: 0 } }],
    incomes: []
  };
  const card = context.calc()[0];
  assert.equal(card.bal, 700000);
});


test("principal recovered from a receivable credit is cash inflow, not income or debt paid", () => {
  const month = Finance.month({
    debts: [], expenses: [], incomes: [], payments: [],
    creditContracts: [{ id: "receivable", name: "Préstamo entregado" }],
    creditTransactions: [{
      id: "recovery", creditId: "receivable", transactionType: "payment",
      date: "2026-06-15", amount: 550, principalAmount: 500,
      interestAmount: 40, feesAmount: 10, cashDirection: "inflow"
    }]
  }, "2026-06");
  assert.equal(month.incoming, 550);
  assert.equal(month.ownIncome, 50);
  assert.equal(month.result, 50);
  assert.equal(month.debtPaid, 0);
  assert.equal(month.creditPrincipalRecovered, 500);
});


test("standalone interest expenses are classified as financial cost, not ordinary expense", () => {
  const month = Finance.month({
    debts: [{ id: "d", name: "Préstamo" }],
    incomes: [{ id: "salary", date: "2026-11-01", source: "Salario", gross: 1000000, cost: 0, kind: "own" }],
    payments: [{ id: "p", debtId: "d", date: "2026-11-03", amount: 50000, parts: { capital: 0, interest: 50000, fees: 0 } }],
    expenses: [
      { id: "rent", date: "2026-11-02", amount: 300000, cat: "Arriendo" },
      { id: "interest", date: "2026-11-04", amount: 80000, cat: "Intereses" },
    ],
  }, "2026-11");

  assert.equal(month.ordinaryExpenses, 300000);
  assert.equal(month.standaloneInterestPaid, 80000);
  assert.equal(month.embeddedInterestPaid, 50000);
  assert.equal(month.interestPaid, 130000);
  assert.equal(month.economicExpenses, 430000);
  assert.equal(month.economicResult, 570000);
  assert.equal(month.cashOutflow, 430000);
  assert.equal(month.cashFlowChange, 570000);
  assert.equal(month.expenses.reduce((total, row) => total + row.amount, 0), 430000);
});

test("debt principal payments are excluded from expense categories", () => {
  const month = Finance.month({
    debts: [{ id: "d", name: "Préstamo" }],
    incomes: [],
    expenses: [{ id: "market", date: "2026-11-01", amount: 100000, cat: "Mercado" }],
    payments: [{ id: "p", debtId: "d", date: "2026-11-02", amount: 250000, parts: { capital: 250000, interest: 0, fees: 0 } }],
  }, "2026-11");

  assert.equal(month.ordinaryExpenses, 100000);
  assert.equal(month.expenses.reduce((total, row) => total + row.amount, 0), 100000);
  assert.equal(month.debtPrincipalPaid, 250000);
  assert.equal(month.cashOutflow, 350000);
  assert.equal(month.economicExpenses, 100000);
});


test("legacy debt payments with ambiguous allocation remain unclassified", () => {
  const payment = { id: "legacy-installment", debtId: "d", date: "2026-11-05", amount: 200000, type: "cuota" };
  const month = Finance.month({
    debts: [{ id: "d", name: "Préstamo" }],
    incomes: [{ id: "salary", date: "2026-11-01", source: "Salario", gross: 1000000, cost: 0, kind: "own" }],
    expenses: [],
    payments: [payment],
  }, "2026-11");

  assert.equal(Finance.parts(payment).allocationKnown, false);
  assert.equal(month.debtPrincipalPaid, 0);
  assert.equal(month.interestPaid, 0);
  assert.equal(month.unclassifiedPaymentAmount, 200000);
  assert.equal(month.unclassifiedPaymentCount, 1);
  assert.equal(month.debtPaid, 200000);
  assert.equal(month.cashOutflow, 200000);
  assert.equal(month.cashFlowChange, 800000);
  assert.equal(month.economicResult, 1000000);
  assert.equal(month.economicResultComplete, false);
});

test("incomplete explicit payment parts are not silently completed", () => {
  const payment = {
    id: "partial-split", debtId: "d", date: "2026-11-05", amount: 200000,
    parts: { capital: 150000, interest: 50000 },
  };
  assert.equal(Finance.parts(payment).allocationKnown, false);
  const month = Finance.month({
    debts: [{ id: "d", name: "Préstamo" }],
    incomes: [], expenses: [], payments: [payment],
  }, "2026-11");
  assert.equal(month.debtPrincipalPaid, 0);
  assert.equal(month.interestPaid, 0);
  assert.equal(month.unclassifiedPaymentAmount, 200000);
  assert.equal(month.cashOutflow, 200000);
  assert.equal(month.economicResultComplete, false);
});


test("monthly plan outflow includes consolidated balance reductions and lending principal", () => {
  const month = Finance.month({
    debts: [{ id: "consolidated", name: "Saldo consolidado" }],
    incomes: [],
    expenses: [{ id: "rent", date: "2026-11-01", amount: 100, cat: "Arriendo" }],
    payments: [{
      id: "consolidated-payment", debtId: "consolidated", date: "2026-11-10",
      amount: 1000, allocationMode: "consolidated_balance", balanceReduction: 700,
      parts: { capital: 0, interest: 200, fees: 100 },
    }],
    creditContracts: [{ id: "lent", name: "Préstamo entregado" }],
    creditTransactions: [{
      id: "lend-out", creditId: "lent", transactionType: "disbursement",
      date: "2026-11-12", amount: 500, principalAmount: 500,
      interestAmount: 0, feesAmount: 0, cashDirection: "outflow",
    }],
  }, "2026-11");
  assert.equal(month.debtPrincipalPaid, 0);
  assert.equal(month.debtBalanceReduction, 700);
  assert.equal(month.planningOutflow, 1600);
});

test("consolidated debt payments reduce the balance without being mislabeled as principal", () => {
  const payment = {
    id: "consolidated-payment", debtId: "consolidated", date: "2026-11-10",
    amount: 1000, allocationMode: "consolidated_balance", balanceReduction: 700,
    parts: { capital: 0, interest: 200, fees: 100 },
  };
  Finance.validatePayment(payment);
  const month = Finance.month({
    debts: [{ id: "consolidated", name: "Saldo consolidado" }],
    incomes: [], expenses: [], payments: [payment],
  }, "2026-11");
  assert.equal(month.debtPrincipalPaid, 0);
  assert.equal(month.debtBalanceReduction, 700);
  assert.equal(month.consolidatedBalanceReduction, 700);
  assert.equal(month.interestPaid, 200);
  assert.equal(month.debtFeesPaid, 100);
  assert.equal(month.economicExpenses, 300);
  assert.equal(month.cashOutflow, 1000);
  assert.equal(month.economicResultComplete, true);
});

test("unclassified payment can still record a known reduction of total debt balance", () => {
  const payment = {
    id: "unknown-payment-with-reduction", debtId: "d", date: "2026-11-10",
    amount: 1000, allocationMode: "unknown", balanceReduction: 700,
  };
  Finance.validatePayment(payment);
  const month = Finance.month({
    debts: [{ id: "d", name: "Deuda sin composición" }],
    incomes: [], expenses: [], payments: [payment],
  }, "2026-11");
  assert.equal(month.debtPrincipalPaid, 0);
  assert.equal(month.debtBalanceReduction, 700);
  assert.equal(month.unclassifiedBalanceReduction, 700);
  assert.equal(month.unclassifiedPaymentAmount, 300);
  assert.equal(month.unclassifiedPaymentCount, 1);
  assert.equal(month.cashOutflow, 1000);
  assert.equal(month.economicResultComplete, false);
});

test("consolidated balance is reduced by confirmed balance reduction, not accounting principal", () => {
  context.S = {
    debts: [{ id: "consolidated", name: "Saldo consolidado", initialAmount: 1000,
      balanceType: "consolidated_includes_interest", interestStatus: "accruing",
      interestBase: "consolidated_balance", debtProfileVersion: 1,
      interestMode: "percentage", interestRate: 10, interestPeriod: "monthly" }],
    payments: [{ id: "payment", debtId: "consolidated", date: "2026-11-10",
      amount: 250, allocationMode: "consolidated_balance", balanceReduction: 200,
      parts: { capital: 0, interest: 50, fees: 0 } }],
    incomes: [], expenses: [],
  };
  const debt = context.calc()[0];
  assert.equal(debt.cap, 0);
  assert.equal(debt.balanceReduction, 200);
  assert.equal(debt.bal, 800);
  assert.equal(debt.balanceProvisional, false);
  assert.equal(debt.estimatedMonthlyInterest, 80);
});


test("biweekly traditional debt counts every 15-day installment in the selected month", () => {
  context.S = {
    debts: [{ id: "biweekly", name: "Cuota quincenal", initialAmount: 500_000,
      balanceType: "principal_only", interestStatus: "none", interestBase: "unknown",
      debtProfileVersion: 1, installmentAmount: 217_000, totalInstallments: 5,
      paymentFrequency: "biweekly", firstDueDate: "2026-11-03" }],
    payments: [{ id: "p1", debtId: "biweekly", date: "2026-11-03", amount: 217_000,
      parts: { capital: 217_000, interest: 0, fees: 0 } }],
    incomes: [], expenses: [],
  };
  context.mk = () => "2026-11";
  const debt = context.calc()[0];
  assert.equal(debt.scheduledInstallmentsThisMonth, 2);
  assert.equal(debt.scheduledCapitalThisMonth, 434_000);
  assert.equal(debt.cuDue, 217_000);
  assert.equal(debt.done, 1);
  assert.equal(debt.remainingInstallments, 4);
});

test("consolidated balance installments are not misclassified as principal or used for extra-payment planning", () => {
  context.S = {
    debts: [{ id: "consolidated-schedule", name: "Saldo consolidado", initialAmount: 900_000,
      balanceType: "consolidated_includes_interest", interestStatus: "none", interestBase: "consolidated_balance",
      debtProfileVersion: 1, installmentAmount: 150_000, totalInstallments: 6,
      paymentFrequency: "monthly", firstDueDate: "2026-11-15" }],
    payments: [], incomes: [], expenses: [],
  };
  context.mk = () => "2026-11";
  const debt = context.calc()[0];
  assert.equal(debt.scheduledInstallmentsThisMonth, 1);
  assert.equal(debt.installmentDueKnown, false);
  assert.equal(debt.scheduledCapitalThisMonth, 0);
  assert.equal(debt.cuPerInstallment, 0);
  assert.equal(debt.cuDue, 0);
});

test("semi-monthly schedule counts both configured due days in a month", () => {
  const dates = context.DebtSchedule.inMonth({
    paymentFrequency: "semi_monthly", firstDueDate: "2026-11-05",
    dueDay: 5, secondDueDay: 20,
  }, "2026-11");
  assert.deepEqual(plain(dates.map(context.DebtSchedule.format)), ["2026-11-05", "2026-11-20"]);
});

test("weekly schedule counts all occurrences and respects its first due date", () => {
  const dates = context.DebtSchedule.inMonth({
    paymentFrequency: "weekly", firstDueDate: "2026-11-04",
  }, "2026-11");
  assert.deepEqual(plain(dates.map(context.DebtSchedule.format)), [
    "2026-11-04", "2026-11-11", "2026-11-18", "2026-11-25",
  ]);
});

test("unclassified legacy payment suppresses unreliable installment amount due", () => {
  context.S = {
    debts: [{ id: "unknown-installment", name: "Pago sin desglose", initialAmount: 1_000_000,
      balanceType: "unknown", interestStatus: "unknown", interestBase: "unknown",
      installmentAmount: 217_000, paymentFrequency: "biweekly", firstDueDate: "2026-11-03" }],
    payments: [{ id: "unknown-p", debtId: "unknown-installment", date: "2026-11-03",
      amount: 217_000, type: "cuota" }],
    incomes: [], expenses: [],
  };
  const debt = context.calc()[0];
  assert.equal(debt.scheduledInstallmentsThisMonth, 2);
  assert.equal(debt.installmentDueKnown, false);
  assert.equal(debt.cuDue, 0);
});


test("unavailable credit data marks monthly economic result and cash flow as incomplete", () => {
  const month = Finance.month({
    debts: [], payments: [], expenses: [],
    incomes: [{ id: "salary", date: "2026-06-01", source: "Salario", gross: 1000, cost: 0, kind: "own" }],
    creditReady: false,
    creditError: "No se pudieron actualizar los créditos.",
    creditContracts: [],
    creditTransactions: [],
  }, "2026-06");

  assert.equal(month.ownIncome, 1000);
  assert.equal(month.economicResult, 1000);
  assert.equal(month.economicResultComplete, false);
  assert.equal(month.cashFlowComplete, false);
  assert.equal(month.creditDataComplete, false);
  assert.ok(month.completenessNotes.some(note => note.includes("módulo de créditos")));
});

test("successfully loaded empty credit module does not make monthly totals incomplete", () => {
  const month = Finance.month({
    debts: [], payments: [], expenses: [],
    incomes: [{ id: "salary", date: "2026-06-01", source: "Salario", gross: 1000, cost: 0, kind: "own" }],
    creditReady: true,
    creditError: "",
    creditContracts: [],
    creditTransactions: [],
  }, "2026-06");

  assert.equal(month.economicResultComplete, true);
  assert.equal(month.cashFlowComplete, true);
  assert.equal(month.creditDataComplete, true);
  assert.deepEqual(plain(month.completenessNotes), []);
});


test("monthly plan stops when relational credit obligations cannot be verified", () => {
  const planContext = {
    cop: value => String(value),
    esc: value => String(value),
    mk: () => "2026-11",
  };
  vm.runInNewContext(
    fs.readFileSync(path.join(__dirname, "../js/features/monthly-plan.js"), "utf8"),
    planContext,
  );
  const html = planContext.planHTML([], 1_000_000, 100_000, { ready: false });
  assert.match(html, /no se pudieron verificar las cuotas de los créditos nuevos/i);
  assert.doesNotMatch(html, /Abona a capital solo el excedente disponible/);
});

test("legacy debt migration only permits fully reconciled principal-only obligations", () => {
  const context = { S: { debts: [] }, A: {}, Finance: {}, globalThis: null };
  context.globalThis = context;
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../js/features/credits.js"), "utf8"), context);
  const eligibleDebt = { id: "legacy-1", kind: "loan", balanceType: "principal_only", interestStatus: "none" };
  const eligibleBalance = { act: true, bal: 900, balanceProvisional: false, unclassifiedPaymentCount: 0 };
  assert.equal(context.CreditModule.legacyMigrationEligibility(eligibleDebt, eligibleBalance).eligible, true);
  assert.equal(context.CreditModule.legacyMigrationEligibility(
    { ...eligibleDebt, balanceType: "consolidated_includes_interest" }, eligibleBalance
  ).eligible, false);
  assert.equal(context.CreditModule.legacyMigrationEligibility(
    eligibleDebt, { ...eligibleBalance, balanceProvisional: true }
  ).eligible, false);
  assert.equal(context.CreditModule.legacyMigrationEligibility(
    eligibleDebt, { ...eligibleBalance, unclassifiedPaymentCount: 1 }
  ).eligible, false);
  assert.equal(context.CreditModule.legacyMigrationEligibility(
    { ...eligibleDebt, interestStatus: "accruing", interestBase: "original_principal" }, eligibleBalance
  ).eligible, false);
  assert.equal(context.CreditModule.legacyMigrationEligibility(
    { ...eligibleDebt, interestStatus: "accruing", interestBase: "current_principal" }, eligibleBalance
  ).eligible, false);
  assert.equal(context.CreditModule.legacyMigrationEligibility(
    { ...eligibleDebt, monthlyInterest: 1000 }, eligibleBalance
  ).eligible, false);
  assert.equal(context.CreditModule.legacyMigrationEligibility(
    { ...eligibleDebt, kind: "other" }, eligibleBalance
  ).eligible, false);
  assert.equal(context.CreditModule.legacyMigrationEligibility(
    { ...eligibleDebt, kind: "credit_card" }, eligibleBalance
  ).eligible, false);
});

test("credit summary combines payable balances and due installments but separates receivables", () => {
  const creditContext = {
    S: {
      creditReady: true,
      creditError: "",
      creditContracts: [
        { id: "payable", direction: "payable", status: "active", principal: 1000 },
        { id: "receivable", direction: "receivable", status: "active", principal: 500 },
      ],
      creditTransactions: [
        { creditId: "payable", transactionType: "payment", principalAmount: 200 },
        { creditId: "receivable", transactionType: "payment", principalAmount: 100 },
      ],
      creditInstallments: [
        { id: "due-payable", creditId: "payable", isCurrent: true, dueDate: "2026-11-15", principalDue: 300, interestDue: 50, feesDue: 10 },
        { id: "future-payable", creditId: "payable", isCurrent: true, dueDate: "2026-12-15", principalDue: 700, interestDue: 0, feesDue: 0 },
        { id: "due-receivable", creditId: "receivable", isCurrent: true, dueDate: "2026-11-20", principalDue: 100, interestDue: 10, feesDue: 0 },
        { id: "future-receivable", creditId: "receivable", isCurrent: true, dueDate: "2026-12-20", principalDue: 400, interestDue: 0, feesDue: 0 },
      ],
      creditAllocations: [
        { installmentId: "due-payable", principal: 100, interest: 20, fees: 0 },
        { installmentId: "future-payable", principal: 100, interest: 0, fees: 0 },
        { installmentId: "due-receivable", principal: 100, interest: 0, fees: 0 },
      ],
    },
    A: {},
    globalThis: null,
  };
  creditContext.globalThis = creditContext;
  vm.runInNewContext(
    fs.readFileSync(path.join(__dirname, "../js/features/credits.js"), "utf8"),
    creditContext,
  );
  const summary = creditContext.CreditModule.summary("2026-11");
  assert.equal(summary.payableBalance, 800);
  assert.equal(summary.receivableBalance, 400);
  assert.equal(summary.payableDueThisMonth, 240);
  assert.equal(summary.activePayableCount, 1);
  assert.equal(summary.activeReceivableCount, 1);
  assert.equal(summary.reconciled, true);
  assert.deepEqual(plain(summary.reconciliationIssues), []);
  assert.equal(summary.verified, true);
});


test("legacy debt is linked only when both records reference each other", () => {
  const linkedState = {
    debts: [
      { id: "legacy-linked", name: "Banco", linkedCreditId: "credit-linked" },
      { id: "legacy-one-sided", name: "Cooperativa", linkedCreditId: "credit-missing" },
      { id: "legacy-mismatch", name: "Tienda", linkedCreditId: "credit-other" },
    ],
    creditContracts: [
      { id: "credit-linked", direction: "payable", sourceLegacyDebtId: "legacy-linked" },
      { id: "credit-other", direction: "payable", sourceLegacyDebtId: "different-legacy-id" },
    ],
    payments: [
      { id: "old-payment", debtId: "legacy-linked", date: "2026-06-02", amount: 100, type: "capital" },
    ],
    incomes: [], expenses: [],
  };

  assert.deepEqual([...Finance.linkedLegacyDebtIds(linkedState)], ["legacy-linked"]);
  const oldPayment = Finance.movements(linkedState).find(row => row.id === "old-payment");
  assert.equal(oldPayment.nonEditable, true);
  assert.equal(oldPayment.lockedLabel, "Historial previo protegido");
  const month = Finance.month(linkedState, "2026-06");
  assert.equal(month.debtPrincipalPaid, 100);
  assert.equal(month.cashOutflow, 100);
});

test("reciprocally linked legacy debt is excluded from active traditional debt calculations", () => {
  context.mk = () => "2026-11";
  context.S = {
    debts: [{ id: "legacy-linked", name: "Banco", linkedCreditId: "credit-linked", initialAmount: 900000 }],
    creditContracts: [{ id: "credit-linked", direction: "payable", sourceLegacyDebtId: "legacy-linked", principal: 900000 }],
    payments: [], incomes: [], expenses: [],
  };
  assert.deepEqual(plain(context.calc()), []);
});


test("migrated legacy debt cannot be edited, deleted, or receive new legacy payments", async () => {
  const actionsContext = {
    Finance,
    S: {
      debts: [{ id: "legacy-linked", name: "Banco", linkedCreditId: "credit-linked" }],
      payments: [{ id: "old-payment", debtId: "legacy-linked", date: "2026-06-02", amount: 100 }],
      creditContracts: [{ id: "credit-linked", direction: "payable", sourceLegacyDebtId: "legacy-linked" }],
      expenses: [], closed: {},
    },
    globalThis: null,
  };
  actionsContext.globalThis = actionsContext;
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../js/ui/actions.js"), "utf8"), actionsContext);
  assert.throws(() => vm.runInNewContext('A.editDebt("legacy-linked")', actionsContext), /trasladada al módulo de créditos/);
  await assert.rejects(() => vm.runInNewContext('A.delDebt("legacy-linked")', actionsContext), /trasladada al módulo de créditos/);
  assert.throws(() => vm.runInNewContext('A.addPay("legacy-linked")', actionsContext), /trasladada al módulo de créditos/);
  assert.throws(() => vm.runInNewContext('A.editPay("old-payment")', actionsContext), /trasladada al módulo de créditos/);
  await assert.rejects(() => vm.runInNewContext('A.delPay("old-payment")', actionsContext), /trasladada al módulo de créditos/);
});

test("backup validation requires reciprocal one-to-one legacy debt links", () => {
  const debts = { "legacy-1": { linkedCreditId: "credit-1" } };
  const contracts = [{ id: "credit-1", direction: "payable", source_legacy_debt_id: "legacy-1" }];
  assert.equal(Finance.validateLegacyCreditLinks(debts, contracts), true);
  assert.throws(
    () => Finance.validateLegacyCreditLinks(
      { "legacy-1": { linkedCreditId: "credit-1" } },
      [{ id: "credit-1", direction: "payable", source_legacy_debt_id: "other-id" }],
    ),
    /vínculo.*incompleto|contradictorio/,
  );
  assert.throws(
    () => Finance.validateLegacyCreditLinks(
      { "legacy-1": { linkedCreditId: "credit-1" } },
      [
        { id: "credit-1", direction: "payable", source_legacy_debt_id: "legacy-1" },
        { id: "credit-2", direction: "payable", source_legacy_debt_id: "legacy-1" },
      ],
    ),
    /más de un crédito/,
  );
});


test("credit summary refuses verification when current schedule and principal ledger diverge", () => {
  const creditContext = {
    S: {
      creditReady: true,
      creditError: "",
      creditContracts: [{ id: "payable", direction: "payable", status: "active", principal: 1000, name: "Crédito" }],
      creditTransactions: [{ creditId: "payable", transactionType: "payment", principalAmount: 200 }],
      creditInstallments: [{ id: "current", creditId: "payable", isCurrent: true, dueDate: "2026-11-15", principalDue: 700, interestDue: 0, feesDue: 0 }],
      creditAllocations: [],
    },
    A: {},
    globalThis: null,
  };
  creditContext.globalThis = creditContext;
  vm.runInNewContext(
    fs.readFileSync(path.join(__dirname, "../js/features/credits.js"), "utf8"),
    creditContext,
  );
  const summary = creditContext.CreditModule.summary("2026-11");
  assert.equal(summary.payableBalance, 800);
  assert.equal(summary.reconciled, false);
  assert.equal(summary.verified, false);
  assert.ok(summary.reconciliationIssues[0].includes("no coincide"));
});


test("credit schedule reconciliation errors make economic result and cash flow partial", () => {
  const month = Finance.month({
    debts: [], payments: [], expenses: [],
    incomes: [{ id: "salary", date: "2026-06-01", source: "Salario", gross: 1000, cost: 0, kind: "own" }],
    creditReady: true,
    creditError: "",
    creditIntegrityError: "El saldo de capital no coincide con el cronograma actual.",
    creditContracts: [],
    creditTransactions: [],
  }, "2026-06");

  assert.equal(month.economicResultComplete, false);
  assert.equal(month.cashFlowComplete, false);
  assert.ok(month.completenessNotes.some(note => note.includes("cronograma actual")));
});


test("editing and deleting a legacy payment recalculates cash, capital, interest and result", () => {
  const state = {
    debts: [{ id: "debt", name: "Banco" }],
    incomes: [],
    expenses: [],
    payments: [{
      id: "payment", debtId: "debt", date: "2026-06-10", amount: 1000,
      allocationMode: "principal_split",
      parts: { capital: 800, interest: 150, fees: 50 },
    }],
  };
  let month = Finance.month(state, "2026-06");
  assert.equal(month.cashOutflow, 1000);
  assert.equal(month.debtPrincipalPaid, 800);
  assert.equal(month.interestPaid, 150);
  assert.equal(month.debtFeesPaid, 50);
  assert.equal(month.economicResult, -200);

  state.payments[0] = {
    ...state.payments[0],
    parts: { capital: 900, interest: 50, fees: 50 },
  };
  month = Finance.month(state, "2026-06");
  assert.equal(month.cashOutflow, 1000);
  assert.equal(month.debtPrincipalPaid, 900);
  assert.equal(month.interestPaid, 50);
  assert.equal(month.debtFeesPaid, 50);
  assert.equal(month.economicResult, -100);

  state.payments.splice(0, 1);
  month = Finance.month(state, "2026-06");
  assert.equal(month.cashOutflow, 0);
  assert.equal(month.debtPrincipalPaid, 0);
  assert.equal(month.interestPaid, 0);
  assert.equal(month.debtFeesPaid, 0);
  assert.equal(month.economicResult, 0);
});


test("credit summary refuses verification when legacy debt linkage is one-sided", () => {
  const creditContext = {
    S: {
      creditReady: true,
      creditError: "",
      debts: [{ id: "legacy", linkedCreditId: "another-credit" }],
      creditContracts: [{
        id: "credit", direction: "payable", status: "active",
        principal: 1000, sourceLegacyDebtId: "legacy", name: "Crédito migrado",
      }],
      creditTransactions: [],
      creditInstallments: [{
        id: "current", creditId: "credit", isCurrent: true,
        dueDate: "2026-11-30", principalDue: 1000, interestDue: 0, feesDue: 0,
      }],
      creditAllocations: [],
    },
    Finance: {
      validateLegacyCreditLinks(debts, contracts) {
        if (debts.legacy?.linkedCreditId !== contracts[0]?.id) {
          throw Error("El respaldo contiene un vínculo de deuda y crédito incompleto o contradictorio.");
        }
        return true;
      },
    },
    A: {},
    globalThis: null,
  };
  creditContext.globalThis = creditContext;
  vm.runInNewContext(
    fs.readFileSync(path.join(__dirname, "../js/features/credits.js"), "utf8"),
    creditContext,
  );
  const summary = creditContext.CreditModule.summary("2026-11");
  assert.equal(summary.reconciled, false);
  assert.equal(summary.verified, false);
  assert.ok(summary.reconciliationIssues[0].includes("incompleto"));
});


test("month close is blocked when the financial result or credit cash flow is incomplete", async () => {
  const alerts = [];
  let closeWrites = 0;
  const actionsContext = {
    Finance,
    S: {
      viewM: "2026-06",
      closed: {},
      debts: [], payments: [], incomes: [], expenses: [],
      creditReady: false,
      creditError: "",
      db: { doc: () => ({ update: async () => { closeWrites += 1; } }) },
    },
    mk: () => "2026-11",
    mLabel: value => value,
    today: () => "2026-11-25",
    alert: message => alerts.push(message),
    confirm: () => true,
    globalThis: null,
  };
  actionsContext.globalThis = actionsContext;
  vm.runInNewContext(
    fs.readFileSync(path.join(__dirname, "../js/ui/actions.js"), "utf8"),
    actionsContext,
  );
  await vm.runInNewContext("A.close()", actionsContext);
  assert.equal(closeWrites, 0);
  assert.ok(alerts[0].includes("información financiera está incompleta"));
});


test("global refresh reloads relational credits as well as legacy financial data", async () => {
  const calls = [];
  const actionsContext = {
    S: { db: { refresh: async () => { calls.push("legacy"); } } },
    CreditModule: { load: async () => { calls.push("credits"); return true; } },
    render: () => calls.push("render"),
    alert: () => calls.push("alert"),
    globalThis: null,
  };
  actionsContext.globalThis = actionsContext;
  vm.runInNewContext(
    fs.readFileSync(path.join(__dirname, "../js/ui/actions.js"), "utf8"),
    actionsContext,
  );
  await vm.runInNewContext("A.refresh()", actionsContext);
  assert.deepEqual(calls, ["legacy", "credits", "render", "alert"]);
});


test("editing an unclassified legacy payment does not infer its split from the current debt profile", () => {
  const debt = { id: "debt", balanceType: "principal_only" };
  assert.equal(Finance.paymentBalanceType({
    id: "old", amount: 500, type: "cuota",
  }, debt), "unknown");
  assert.equal(Finance.paymentBalanceType({
    id: "known", amount: 500, allocationMode: "principal_split",
    parts: { capital: 400, interest: 100, fees: 0 },
  }, { ...debt, balanceType: "consolidated_includes_interest" }), "principal_only");
  assert.equal(Finance.paymentBalanceType({
    id: "consolidated", amount: 500, allocationMode: "consolidated_balance",
  }, debt), "consolidated_includes_interest");
  assert.equal(Finance.paymentBalanceType(null, debt), "principal_only");
});


test("credit summary flags principal overpayment instead of silently clamping the balance to zero", () => {
  const creditContext = {
    S: {
      creditReady: true,
      creditError: "",
      creditContracts: [{ id: "credit", direction: "payable", status: "settled", principal: 1000, name: "Crédito" }],
      creditTransactions: [{ creditId: "credit", transactionType: "payment", principalAmount: 1100 }],
      creditInstallments: [],
      creditAllocations: [],
      debts: [],
    },
    Finance: { validateLegacyCreditLinks: () => true },
    A: {},
    globalThis: null,
  };
  creditContext.globalThis = creditContext;
  vm.runInNewContext(
    fs.readFileSync(path.join(__dirname, "../js/features/credits.js"), "utf8"),
    creditContext,
  );
  const summary = creditContext.CreditModule.summary("2026-11");
  assert.equal(summary.payableBalance, 0);
  assert.equal(summary.reconciled, false);
  assert.equal(summary.verified, false);
});


test("legacy debt balance is provisional when confirmed payments exceed its opening balance", () => {
  context.mk = () => "2026-11";
  context.S = {
    debts: [{ id: "debt", name: "Banco", initialAmount: 1000, balanceType: "principal_only" }],
    payments: [{
      id: "overpayment", debtId: "debt", date: "2026-11-10", amount: 1100,
      allocationMode: "principal_split",
      parts: { capital: 1100, interest: 0, fees: 0 },
    }],
    expenses: [], incomes: [],
  };
  const debt = plain(context.calc())[0];
  assert.equal(debt.bal, 0);
  assert.equal(debt.balanceOverpaid, true);
  assert.equal(debt.balanceProvisional, true);
  assert.equal(debt.act, false);
});


test("month close is blocked when traditional debt balances are provisional", async () => {
  const alerts = [];
  let closeWrites = 0;
  const actionsContext = {
    Finance,
    S: {
      viewM: "2026-06",
      closed: {},
      debts: [], payments: [], incomes: [], expenses: [],
      creditReady: true,
      creditError: "",
      creditIntegrityError: "",
      db: { doc: () => ({ update: async () => { closeWrites += 1; } }) },
    },
    calc: () => [{ balanceProvisional: true }],
    mk: () => "2026-11",
    mLabel: value => value,
    today: () => "2026-11-25",
    alert: message => alerts.push(message),
    confirm: () => true,
    globalThis: null,
  };
  actionsContext.globalThis = actionsContext;
  vm.runInNewContext(
    fs.readFileSync(path.join(__dirname, "../js/ui/actions.js"), "utf8"),
    actionsContext,
  );
  await vm.runInNewContext("A.close()", actionsContext);
  assert.equal(closeWrites, 0);
  assert.ok(alerts[0].includes("saldos de deuda provisionales"));
});
