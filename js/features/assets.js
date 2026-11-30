// Registro manual de efectivo, ahorros y otros bienes para conocer el patrimonio.
// Se guarda en settings/assets: no modifica ingresos, gastos, deudas ni movimientos.
globalThis.AssetsModule = (() => {
  const TYPES = { cash: "Dinero disponible", savings: "Ahorros", other: "Otros bienes" };
  const items = () => Array.isArray(S.assets) ? S.assets : [];
  const total = () => items().reduce((sum, item) => sum + Number(item.amount || 0), 0);
  function load() {
    if (!S.db) return;
    S.db.doc("settings/assets").onSnapshot(snapshot => {
      S.assets = snapshot.exists && Array.isArray(snapshot.data()?.items) ? snapshot.data().items : [];
      if (typeof scheduleRender === "function") scheduleRender();
    });
  }
  async function save(next) { await S.db.doc("settings/assets").set({ items: next }); }
  function html(debtBalance) {
    const assets = items(), amount = total(), net = amount - Number(debtBalance || 0);
    return `<section class="panel-card asset-panel" aria-label="Situación patrimonial">
      <div class="panel-heading"><div><span class="eyebrow">SITUACIÓN PATRIMONIAL</span><h2>Lo que tienes y lo que debes</h2><p>Registra tus saldos actuales. Estos valores no se calculan automáticamente desde tus movimientos.</p></div><button class="p s" type="button" data-a="assetAdd">+ Agregar</button></div>
      <div class="patrimony-grid"><div><small>Total de bienes y dinero</small><strong>${cop(amount)}</strong></div><div><small>Deudas pendientes</small><strong>${cop(debtBalance)}</strong></div><div><small>Lo que te queda al restar deudas</small><strong>${cop(net)}</strong></div></div>
      <div class="asset-list">${assets.length ? assets.map(item => `<div class="asset-row"><div class="asset-row-main"><strong>${esc(item.name)}</strong><small>${esc(TYPES[item.type] || "Otros bienes")}</small><strong>${cop(item.amount)}</strong></div><div class="asset-row-actions"><button type="button" class="s" data-a="assetEdit" data-i="${esc(item.id)}">Editar</button><button type="button" class="s" data-a="assetDelete" data-i="${esc(item.id)}">Eliminar</button></div></div>`).join("") : '<div class="empty-state"><h3>Aún no has registrado lo que tienes</h3><p>Agrega el dinero que tienes disponible, tus ahorros u otros bienes. No agregues aquí tus deudas.</p></div>'}</div>
      <p class="field-help">Actualiza estos valores cuando cambien. El total es manual y no representa un saldo bancario verificado.</p>
    </section>`;
  }
  function edit(id) {
    const current = items().find(item => item.id === id);
    return form(current ? "Editar valor registrado" : "Agregar lo que tienes", [
      { k: "name", l: "Nombre", t: "text", v: current?.name || "" },
      { k: "type", l: "Tipo", v: current?.type || "cash", opts: Object.entries(TYPES).map(([key,label]) => [key,label]) },
      { k: "amount", l: "Valor actual (COP)", v: current?.amount ?? "" },
    ], async values => {
      const name = String(values.name || "").trim(), amount = num(values.amount);
      if (!name) throw Error("Escribe un nombre para este valor.");
      if (!Number.isSafeInteger(amount) || amount <= 0) throw Error("El valor debe ser mayor que cero.");
      if (!Object.prototype.hasOwnProperty.call(TYPES, values.type)) throw Error("Selecciona un tipo válido.");
      const record = { id: current?.id || crypto.randomUUID(), name, type: values.type, amount };
      await save(current ? items().map(item => item.id === id ? record : item) : [...items(), record]);
    }, "Valor guardado");
  }
  return Object.freeze({ load, html, total, add: () => edit(null), edit, async remove(id) {
    const item = items().find(row => row.id === id);
    if (!item) throw Error("No encontramos ese registro.");
    if (!confirm("¿Eliminar " + item.name + " de tu situación patrimonial?")) return;
    await save(items().filter(row => row.id !== id)); render();
  }});
})();
A.assetAdd = () => AssetsModule.add();
A.assetEdit = id => AssetsModule.edit(id);
A.assetDelete = id => AssetsModule.remove(id);
