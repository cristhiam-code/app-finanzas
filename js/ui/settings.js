// PANEL DE AJUSTES: interfaz y delegación de acciones existentes.
A.settings = () => {
  const f = $("f");
  f.classList.remove("help-panel", "category-panel", "report-panel");
  const groups = [
    { title: "ORGANIZACIÓN FINANCIERA", rows: [
      ["reporte", "▤", "Resumen de intereses y categorías", "Consulta el comportamiento de tus movimientos"],
      ["cats", "▦", "Categorías de gastos", "Organiza y personaliza tus categorías"],
      ["budget", "◫", "Presupuesto por categoría", "Establece límites para tus gastos"],
    ]},
    { title: "DATOS Y RESPALDO", rows: [
      ["bk", "↓", "Guardar copia de seguridad", "Descarga una copia de tus registros"],
      ["rs", "↑", "Restaurar copia", "Recupera datos desde un archivo de respaldo"],
      ["refresh", "↻", "Actualizar datos", "Sincroniza la información de tu cuenta"],
    ]},
    { title: "AYUDA Y CUENTA", rows: [
      ["profileEdit", "●", "Información personal", "Consulta y actualiza tu nombre"],
      ["privacyCenter", "⌁", "Privacidad y datos personales", "Consulta documentos, versiones y derechos"],
      ["help", "?", "Centro de ayuda", "Consulta cómo funciona cada módulo"],
      ...(S.isAdmin ? [["admin", "⌘", "Administración", "Herramientas de administración"]] : []),
      ["accountDelete", "!", "Eliminar mi cuenta", "Elimina la cuenta y los datos asociados de forma permanente"],
      ["out", "↪", "Cerrar sesión", "Salir de tu cuenta en este dispositivo"],
    ]},
  ];
  f.classList.add("settings-panel");
  f.dataset.dirty = "0";
  f.onsubmit = e => e.preventDefault();
  f.oninput = null;
  f.innerHTML = `
    <header class="settings-head">
      <div><span class="settings-kicker">NÚCLEO FINANZAS</span><h2>Configuración</h2><p>Personaliza tu espacio y administra tu cuenta.</p></div>
      <button type="button" id="x" class="settings-close" aria-label="Cerrar configuración">×</button>
    </header>
    <div class="settings-account"><span class="settings-avatar" aria-hidden="true">${nucleoIcon("home")}</span><span><strong>${esc(S.profileName || "Tu cuenta")}</strong><small>${esc(S.email || "Sesión activa")}</small></span><span class="settings-account-status">Activa</span></div>
    <section class="settings-group"><h3>PERSONALIZACIÓN</h3><div class="theme-choices" role="group" aria-label="Apariencia">
      <button type="button" data-theme-choice="auto" aria-pressed="${(localStorage.getItem(THEME_KEY) || "auto") === "auto"}">Automático</button>
      <button type="button" data-theme-choice="light" aria-pressed="${localStorage.getItem(THEME_KEY) === "light"}">Claro</button>
      <button type="button" data-theme-choice="dark" aria-pressed="${localStorage.getItem(THEME_KEY) === "dark"}">Oscuro</button>
    </div></section>
    ${groups.map(group => `<section class="settings-group"><h3>${group.title}</h3><div class="settings-options">${group.rows.map(([a, icon, title, desc]) => `<button type="button" class="settings-option ${a === "out" ? "settings-logout" : ""}" data-set="${a}"><span class="settings-option-icon" aria-hidden="true">${nucleoIcon(({reporte:"chart",cats:"budget",budget:"wallet",bk:"shield",rs:"wallet",refresh:"movements",profileEdit:"home",help:"shield",admin:"admin",out:"close"})[a] || "chart")}</span><span class="settings-option-copy"><strong>${title}</strong><small>${desc}</small></span><span class="settings-chevron" aria-hidden="true">${nucleoIcon("chevron")}</span></button>`).join("")}</div></section>`).join("")}
    <footer class="settings-foot">Valores en pesos colombianos (COP) · ${nucleoVersionLabel()}</footer>`;
  openModal();
  $("x").onclick = () => closeForm(true);
  f.onclick = async (e) => {
    const themeButton = e.target.closest("[data-theme-choice]");
    if (themeButton) {
      localStorage.setItem(THEME_KEY, themeButton.dataset.themeChoice);
      applyTheme();
      render();
      A.settings();
      return;
    }
    const b = e.target.closest("[data-set]");
    if (!b) return;
    const action = b.dataset.set;
    const keepsModalOpen = ["reporte", "cats", "budget", "help", "admin", "profileEdit", "privacyCenter", "accountDelete"].includes(action);
    if (!keepsModalOpen) closeModal();
    try {
      await A[action]();
    } catch (er) {
      alert(er.message || "No se pudo completar la acción");
    }
  };
};
