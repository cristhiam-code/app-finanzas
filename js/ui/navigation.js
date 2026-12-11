// NAVEGACIÓN SECUNDARIA: menús móviles y acceso rápido a movimientos.
A.more = () => {
  const existing = $("mobile-more-menu");
  if (existing) {
    existing.remove();
    document.querySelector('.mobile-bottom-nav [data-a="more"]')?.setAttribute("aria-expanded", "false");
    return;
  }
  const menu = document.createElement("div");
  menu.id = "mobile-more-menu";
  menu.className = "mobile-more-menu";
  menu.setAttribute("role", "menu");
  menu.setAttribute("aria-label", "Más secciones");
  menu.innerHTML = `
    <button type="button" role="menuitem" data-a="tab" data-i="credits"><span aria-hidden="true">${nucleoIcon("wallet")}</span>Créditos</button>
    <button type="button" role="menuitem" data-a="tab" data-i="agreement-simulator"><span aria-hidden="true">${nucleoIcon("calculator")}</span>Simulador de acuerdos</button>
    <button type="button" role="menuitem" data-a="tab" data-i="budget"><span aria-hidden="true">${nucleoIcon("pie")}</span>Presupuesto</button>
    ${S.isAdmin ? `<button type="button" role="menuitem" data-a="tab" data-i="admin"><span aria-hidden="true">${nucleoIcon("admin")}</span>Administración</button>` : ""}
    <button type="button" role="menuitem" data-a="settings"><span aria-hidden="true">${nucleoIcon("sliders")}</span>Ajustes</button>`;
  menu.addEventListener("click", async event => {
    const target = event.target.closest("[data-a]");
    if (!target) return;
    const action = target.dataset.a;
    menu.remove();
    document.querySelector('.mobile-bottom-nav [data-a="more"]')?.setAttribute("aria-expanded", "false");
    try {
      await A[action](target.dataset.i);
    } catch (error) {
      alert(error.message || "No se pudo completar la acción.");
    }
  });
  document.body.append(menu);
  document.querySelector('.mobile-bottom-nav [data-a="more"]')?.setAttribute("aria-expanded", "true");
};

document.addEventListener("click", event => {
  const menu = $("mobile-more-menu");
  if (!menu || menu.contains(event.target) || event.target.closest('.mobile-bottom-nav [data-a="more"]')) return;
  menu.remove();
  document.querySelector('.mobile-bottom-nav [data-a="more"]')?.setAttribute("aria-expanded", "false");
});

document.addEventListener("keydown", event => {
  if (event.key !== "Escape") return;
  $("mobile-more-menu")?.remove();
  document.querySelector('.mobile-bottom-nav [data-a="more"]')?.setAttribute("aria-expanded", "false");
});

A.quickAdd = () => {
  const existing = $("quick-actions");
  if (existing) { existing.remove(); return; }
  const menu = document.createElement("div");
  menu.id = "quick-actions";
  menu.className = "quick-action-menu";
  menu.setAttribute("role", "group");
  menu.setAttribute("aria-label", "Nuevo movimiento");
  menu.innerHTML = `<button type="button" class="quick-action income-choice" data-quick="addInc"><span aria-hidden="true">${nucleoIcon("income")}</span><span><strong>Ingreso</strong><small>Dinero recibido</small></span></button><button type="button" class="quick-action expense-choice" data-quick="addExp"><span aria-hidden="true">${nucleoIcon("expense")}</span><span><strong>Gasto</strong><small>Dinero pagado</small></span></button>`;
  document.body.append(menu);
  menu.addEventListener("click", e => {
    const choice = e.target.closest("[data-quick]");
    if (!choice) return;
    const action = choice.dataset.quick;
    menu.remove();
    if (action === "addInc") A.addInc();
    if (action === "addExp") A.addExp();
  });
  returnFocus = document.activeElement;
};

document.addEventListener("click", e => {
  const menu = $("quick-actions");
  if (menu && !menu.contains(e.target) && !e.target.closest('[data-a="quickAdd"]')) menu.remove();
});

document.addEventListener("keydown", e => {
  if (e.key !== "Escape") return;
  const menu = $("quick-actions");
  if (menu) { menu.remove(); returnFocus?.focus(); }
});

// MOVIMIENTOS: filtros, detalle de fila y menú ⋯ (solo estado de pantalla, no se guarda).
A.mvFilter = filter => { MOVEMENT_UI.filter = filter; MOVEMENT_UI.openId = null; MOVEMENT_UI.menuOpen = false; render(); };
A.mvToggle = uid => { MOVEMENT_UI.openId = MOVEMENT_UI.openId === uid ? null : uid; MOVEMENT_UI.menuOpen = false; render(); };
A.mvMenu = () => { MOVEMENT_UI.menuOpen = !MOVEMENT_UI.menuOpen; render(); };
A.mvReport = () => { MOVEMENT_UI.menuOpen = false; render(); return A.reporte(); };
A.mvPdf = () => { MOVEMENT_UI.menuOpen = false; render(); return A.exportPdf(); };
document.addEventListener("click", event => {
  if (!MOVEMENT_UI.menuOpen || event.target.closest(".mv-menu-wrap")) return;
  MOVEMENT_UI.menuOpen = false;
  render();
});
document.addEventListener("keydown", event => {
  if (event.key !== "Escape" || !MOVEMENT_UI.menuOpen) return;
  MOVEMENT_UI.menuOpen = false;
  render();
});

// RESUMEN v2: ayuda del Resultado. Cambia solo la presentación; el estado vive en views.js y no se pierde al re-renderizar.
A.resultHelp = () => {
  resultHelpOpen = !resultHelpOpen;
  try { localStorage.setItem(RESULT_HELP_KEY, resultHelpOpen ? "1" : "0"); } catch {}
  const help = document.getElementById("result-help");
  const toggle = document.querySelector('[data-a="resultHelp"]');
  if (help) help.hidden = !resultHelpOpen;
  if (toggle) toggle.setAttribute("aria-expanded", String(resultHelpOpen));
};
