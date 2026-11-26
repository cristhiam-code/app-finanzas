// RECORDATORIOS: qué vence pronto y avisos del teléfono
function dueList(ds, excludedIds = new Set()) {
  const now = new Date(),
    last = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  return ds
    .filter((d) => d.act && d.dueDay && d.intDue + d.cuDue > 0 && !excludedIds.has(String(d.id)))
    .map((d) => ({
      id: d.id,
      name: d.name,
      amount: d.intDue + d.cuDue,
      interestLabel: d.interestStatus === "confirmed" ? "Interés confirmado · soporte registrado" : "Interés estimado · pendiente de verificación",
      diff: Math.min(d.dueDay, last) - now.getDate(),
    }))
    .sort((a, b) => a.diff - b.diff);
}
const dueText = (r) =>
  r.diff < 0
    ? `Vencido hace ${-r.diff} ${r.diff === -1 ? "día" : "días"}`
    : r.diff === 0
      ? "Vence hoy"
      : r.diff === 1
        ? "Vence mañana"
        : `Vence en ${r.diff} días`;
function creditDueList() {
  if (!S.creditReady || S.creditError || !globalThis.CreditModule?.reminders) return [];
  return CreditModule.reminders();
}
function reminderList(ds) {
  const credits = creditDueList();
  const linkedLegacyIds = new Set((S.creditContracts || []).map(c => c.sourceLegacyDebtId).filter(Boolean).map(String));
  return [...dueList(ds, linkedLegacyIds), ...credits].sort((a, b) => a.diff - b.diff);
}
function dueHTML(ds) {
  const L = reminderList(ds).filter((r) => r.diff <= 7);
  if (!L.length) return "";
  return `<section class="panel-card"><div class="panel-heading"><div><h2>Vencimientos</h2><p>Importes calculados con los valores registrados · no confirman por sí solos una cuota contractual</p></div></div>${L.map((r) => `<div class="transaction-row due-row"><div class="transaction-info due-info"><strong>${esc(r.name)}</strong><small class="${r.diff < 0 ? "bad" : ""}">${dueText(r)}</small><small>${r.interestLabel}</small></div><strong class="due-amount">${cop(r.amount)}</strong><button class="s due-pay" data-a="${r.kind === "credit" ? "creditPayment" : "addPay"}" data-i="${esc(r.id)}">${r.kind === "credit" ? (r.direction === "receivable" ? "Registrar cobro" : "Pagar") : "Pagar"}</button></div>`).join("")}</section>`;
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
  for (const r of reminderList(calc()).filter((x) => x.diff <= 1)) {
    if (sent.includes(r.id)) continue;
    await reg.showNotification("Finanzas", {
      body: `${r.name}: ${dueText(r)} · ${cop(r.amount)} · ${r.interestLabel}`,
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
    body: "Te avisaré cuando una deuda o cuota de crédito venza hoy o mañana.",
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
