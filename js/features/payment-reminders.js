// RECORDATORIOS: qué vence pronto y avisos de deudas y cuotas de créditos
function dueList(ds) {
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return (ds || [])
    .filter((d) => d.act && d.dueDate && d.intDue + d.cuDue > 0)
    .map((d) => ({
      id: d.id,
      name: d.name,
      amount: d.intDue + d.cuDue,
      diff: Math.round((new Date(d.dueDate + "T00:00:00").getTime() - todayStart) / 86400000),
      isCredit: false,
    }))
    .sort((a, b) => a.diff - b.diff);
}

function getCreditReminderData() {
  if (typeof S === "undefined" || !S) return {};
  return {
    contracts: S.creditContracts || [],
    installments: S.creditInstallments || [],
    allocations: S.creditAllocations || [],
    transactions: S.creditTransactions || [],
  };
}

function creditDueList(creditData = {}) {
  const contracts = creditData.contracts || [];
  const installments = creditData.installments || [];
  const allocations = creditData.allocations || [];
  const transactions = creditData.transactions || [];
  if (!installments.length || !contracts.length) return [];

  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const activeTxIds = new Set(
    transactions.filter((tx) => tx.isVoided !== true).map((tx) => tx.id)
  );
  const contractById = new Map(contracts.map((c) => [c.id, c]));

  return installments
    .filter((inst) => inst && inst.dueDate)
    .map((inst) => {
      const contract = contractById.get(inst.creditId);
      if (!contract || contract.direction !== "payable" || contract.status !== "active") {
        return null;
      }
      const paid = allocations
        .filter((a) => a.installmentId === inst.id && activeTxIds.has(a.transactionId))
        .reduce(
          (acc, a) => ({
            principal: acc.principal + Number(a.principal || 0),
            interest: acc.interest + Number(a.interest || 0),
            fees: acc.fees + Number(a.fees || 0),
          }),
          { principal: 0, interest: 0, fees: 0 }
        );
      const remaining =
        Math.max(0, Number(inst.principalDue || 0) - paid.principal) +
        Math.max(0, Number(inst.interestDue || 0) - paid.interest) +
        Math.max(0, Number(inst.feesDue || 0) - paid.fees);
      if (remaining <= 0) return null;

      const diff = Math.round(
        (new Date(String(inst.dueDate).slice(0, 10) + "T00:00:00").getTime() - todayStart) / 86400000
      );
      const labelBase = contract.name || "Crédito por pagar";
      const cuotaTag = inst.installmentNo ? " · Cuota #" + inst.installmentNo : "";
      return {
        id: "credit-" + inst.id,
        installmentId: inst.id,
        creditId: contract.id,
        name: labelBase + cuotaTag,
        amount: remaining,
        diff,
        isCredit: true,
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.diff - b.diff);
}

function allDueList(ds, creditData = getCreditReminderData()) {
  return [...dueList(ds), ...creditDueList(creditData)].sort((a, b) => a.diff - b.diff);
}

const dueText = (r) =>
  r.diff < 0
    ? `Vencido hace ${-r.diff} ${r.diff === -1 ? "día" : "días"}`
    : r.diff === 0
      ? "Vence hoy"
      : r.diff === 1
        ? "Vence mañana"
        : `Vence en ${r.diff} días`;

function dueHTML(ds, creditData = getCreditReminderData()) {
  const L = allDueList(ds, creditData).filter((r) => r.diff <= 7);
  if (!L.length) return "";
  return `<section class="panel-card"><div class="panel-heading"><div><h2>Vencimientos</h2><p>Mes actual · incluye pagos vencidos y cuotas de crédito</p></div></div>${L.map((r) => `<div class="transaction-row due-row"><div class="transaction-info due-info"><strong>${esc(r.name)}</strong>${r.isCredit ? ` <span class="tag w">Crédito</span>` : ""}<small class="${r.diff < 0 ? "bad" : ""}">${dueText(r)}</small></div><strong class="due-amount">${cop(r.amount)}</strong>${r.isCredit ? "" : `<button class="s due-pay" data-a="addPay" data-i="${esc(r.id)}">Pagar</button>`}</div>`).join("")}</section>`;
}

const canNotify = () => "Notification" in window && "serviceWorker" in navigator;

async function notifyDue() {
  if (!canNotify() || Notification.permission !== "granted" || !S.ready) return;
  const key = "cd_nt_" + today();
  let sent = [];
  try {
    sent = JSON.parse(localStorage.getItem(key) || "[]");
  } catch (e) {}
  const reg = await navigator.serviceWorker.ready;
  for (const r of allDueList(calc(), getCreditReminderData()).filter((x) => x.diff <= 1)) {
    if (sent.includes(r.id)) continue;
    await reg.showNotification("Finanzas", {
      body: `${r.name}: ${dueText(r)} · ${cop(r.amount)}`,
      icon: "icons/icon-192.png",
      badge: "icons/icon-192.png",
      tag: "due-" + r.id,
      vibrate: [200, 100, 200],
    });
    sent.push(r.id);
  }
  try {
    localStorage.setItem(key, JSON.stringify(sent));
  } catch (e) {}
}

A.notif = async () => {
  if (!canNotify())
    return alert("Este navegador no permite notificaciones. En iPhone, agrega la app a la pantalla de inicio y ábrela desde ahí.");
  if ((await Notification.requestPermission()) !== "granted")
    return alert("Las notificaciones quedaron bloqueadas. Actívalas en los ajustes del teléfono.");
  const reg = await navigator.serviceWorker.ready;
  await reg.showNotification("Notificaciones activadas", {
    body: "Te avisaré cuando una deuda o cuota de crédito venza hoy o mañana mientras la app esté abierta o al volver a ella.",
    icon: "icons/icon-192.png",
  });
  toast("Notificaciones activadas ✓");
  notifyDue();
};

setInterval(notifyDue, 60000);
setTimeout(notifyDue, 4000);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) notifyDue();
});
addEventListener("load", () => {
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
});
const notifState = () => (canNotify() ? (Notification.permission === "granted" ? "activadas" : "desactivadas") : "no disponibles");