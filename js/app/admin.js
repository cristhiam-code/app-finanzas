// Panel de control de NÚCLEO. La autorización efectiva siempre se valida en la Edge Function.
let ADMIN_DIRECTORY = [];
let ADMIN_PAGE = 1;
const ADMIN_PAGE_SIZE = 10;

async function initAdminAccess() {
  try {
    const client = await supaClient();
    const { data, error } = await client.auth.getUser();
    if (error) throw error;
    S.isAdmin = data.user?.app_metadata?.role === "admin";
    if (!S.isAdmin && S.tab === "admin") S.tab = "summary";
  } catch (error) {
    console.warn("No se pudo validar el rol:", error);
    S.isAdmin = false;
  }
}
function adminPanelHTML() {
  return `<section class="panel-card admin-panel">
    <div class="panel-heading"><div><span class="eyebrow">CENTRO DE CONTROL</span><h2>Administración de NÚCLEO</h2><p>Supervisa las cuentas y la operación. No se muestran ni modifican movimientos, ingresos o deudas de los usuarios.</p></div><button class="p" type="button" data-admin-refresh>Actualizar datos</button></div>
    <div class="admin-stats">
      <article><small>Usuarios registrados</small><strong id="admin-total">—</strong></article>
      <article><small>Cuentas activas</small><strong id="admin-active">—</strong></article>
      <article><small>Cuentas suspendidas</small><strong id="admin-blocked">—</strong></article>
      <article><small>Administradores</small><strong id="admin-admins">—</strong></article>
    </div>
    <div class="admin-toolbar">
      <label class="admin-search"><span>Buscar por correo</span><input id="admin-search" type="search" placeholder="nombre@correo.com" autocomplete="off"></label>
      <label class="admin-filter"><span>Estado</span><select id="admin-filter"><option value="all">Todos</option><option value="active">Activos</option><option value="blocked">Suspendidos</option><option value="unverified">Sin confirmar</option><option value="admin">Administradores</option></select></label>
    </div>
    <div id="admin-feedback" class="notice" role="status" aria-live="polite">Cargando directorio de cuentas…</div>
    <div class="admin-table-head"><span>Cuenta</span><span>Actividad</span><span>Estado y acciones</span></div>
    <div id="admin-users" class="admin-users"></div>
    <div class="admin-pagination"><span id="admin-page-label">—</span><div><button type="button" data-admin-page="-1" disabled>Anterior</button><button type="button" data-admin-page="1" disabled>Siguiente</button></div></div>
    <p class="admin-footnote">Las acciones de suspensión y reactivación quedan protegidas en el servidor. La suspensión bloquea nuevos inicios de sesión, pero no revoca automáticamente sesiones ya abiertas. No puedes suspender tu propia cuenta ni otras cuentas administradoras.</p>
  </section>`;
}
function adminDate(value) {
  if (!value) return "Nunca";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString("es-CO", {dateStyle:"medium",timeStyle:"short"});
}
function adminIsBanned(user) { return !!(user.bannedUntil && new Date(user.bannedUntil) > new Date()); }
function adminFilteredUsers() {
  const query = (document.getElementById("admin-search")?.value || "").trim().toLowerCase();
  const filter = document.getElementById("admin-filter")?.value || "all";
  return ADMIN_DIRECTORY.filter(user => {
    if (query && !(user.email || "").toLowerCase().includes(query)) return false;
    const banned = adminIsBanned(user);
    if (filter === "active" && banned) return false;
    if (filter === "blocked" && !banned) return false;
    if (filter === "unverified" && user.emailConfirmedAt) return false;
    if (filter === "admin" && !user.isAdmin) return false;
    return true;
  });
}
function renderAdminUsers() {
  const list = document.getElementById("admin-users");
  if (!list) return;
  const filtered = adminFilteredUsers();
  const pages = Math.max(1, Math.ceil(filtered.length / ADMIN_PAGE_SIZE));
  ADMIN_PAGE = Math.min(Math.max(1, ADMIN_PAGE), pages);
  const start = (ADMIN_PAGE - 1) * ADMIN_PAGE_SIZE;
  const current = filtered.slice(start, start + ADMIN_PAGE_SIZE);
  list.innerHTML = current.map(user => {
    const banned = adminIsBanned(user);
    const verified = !!user.emailConfirmedAt;
    const action = banned ? "unban" : "ban";
    return `<article class="admin-user-row">
      <div class="admin-user-main"><strong>${esc(user.email || "Correo no disponible")}</strong><small>Alta: ${esc(adminDate(user.createdAt))} · ${user.isAdmin ? "Administrador" : "Usuario"}</small></div>
      <div class="admin-user-activity"><small>Último acceso</small><span>${esc(adminDate(user.lastSignInAt))}</span><small>${verified ? "Correo confirmado" : "Correo pendiente de confirmar"}</small></div>
      <div class="admin-user-controls"><span class="admin-status ${banned ? "is-blocked" : "is-active"}">${banned ? "Suspendida" : "Activa"}</span>
        ${user.isAdmin ? '<span class="admin-role">Protegido</span>' : `<button type="button" class="s admin-action ${banned ? "" : "danger"}" data-admin-action="${action}" data-user-id="${esc(user.id)}" data-user-email="${esc(user.email || "")}">${banned ? "Reactivar cuenta" : "Suspender cuenta"}</button>`}</div>
    </article>`;
  }).join("") || '<p class="empty-state">No hay cuentas que coincidan con la búsqueda.</p>';
  const label = document.getElementById("admin-page-label");
  if (label) label.textContent = filtered.length ? `Mostrando ${start + 1}–${Math.min(start + ADMIN_PAGE_SIZE, filtered.length)} de ${filtered.length}` : "0 cuentas";
  document.querySelectorAll("[data-admin-page]").forEach(button => { button.disabled = Number(button.dataset.adminPage) < 0 ? ADMIN_PAGE <= 1 : ADMIN_PAGE >= pages; });
}
async function loadAdminUsers() {
  if (!S.isAdmin) throw Error("No tienes permisos de administrador.");
  const feedback = document.getElementById("admin-feedback");
  const list = document.getElementById("admin-users");
  if (feedback) feedback.textContent = "Consultando directorio seguro de cuentas…";
  if (list) list.innerHTML = "";
  const client = await supaClient();
  const { data, error } = await client.functions.invoke("nucleo-admin", {body:{action:"list"}});
  if (error) throw error;
  ADMIN_DIRECTORY = Array.isArray(data?.users) ? data.users : [];
  const banned = ADMIN_DIRECTORY.filter(adminIsBanned).length;
  const count = (id, value) => { const node=document.getElementById(id); if(node) node.textContent=String(value); };
  count("admin-total", data?.total ?? ADMIN_DIRECTORY.length);
  count("admin-active", ADMIN_DIRECTORY.length - banned);
  count("admin-blocked", banned);
  count("admin-admins", ADMIN_DIRECTORY.filter(user => user.isAdmin).length);
  if (feedback) feedback.textContent = data?.truncated ? "Directorio parcial: se alcanzó el límite de consulta." : "Directorio actualizado. Solo se consultaron datos de autenticación; no se accedió a información financiera.";
  renderAdminUsers();
}
async function runAdminAction(action, userId, email) {
  const suspend = action === "ban";
  const prompt = suspend ? `¿Suspender la cuenta de ${email || "este usuario"}? Bloquea nuevos inicios de sesión; las sesiones que ya estén abiertas podrían seguir activas hasta expirar.` : `¿Reactivar la cuenta de ${email || "este usuario"}?`;
  if (!window.confirm(prompt)) return;
  const feedback = document.getElementById("admin-feedback");
  if (feedback) feedback.textContent = suspend ? "Suspendiendo cuenta…" : "Reactivando cuenta…";
  try {
    const client = await supaClient();
    const { data, error } = await client.functions.invoke("nucleo-admin", {body:{action,userId}});
    if (error) throw error;
    if (!data?.success) throw Error(data?.error || "No se pudo completar la acción.");
    await loadAdminUsers();
    if (feedback) feedback.textContent = suspend ? "Cuenta suspendida correctamente." : "Cuenta reactivada correctamente.";
  } catch (error) { if (feedback) feedback.textContent = error.message || "No se pudo actualizar la cuenta."; }
}
document.addEventListener("click", async event => {
  const refresh = event.target.closest("[data-admin-refresh]");
  if (refresh) {
    refresh.disabled = true;
    try { await loadAdminUsers(); }
    catch (error) { const node=document.getElementById("admin-feedback"); if(node)node.textContent=error.message||"No se pudo cargar el panel."; }
    finally { refresh.disabled = false; }
    return;
  }
  const page = event.target.closest("[data-admin-page]");
  if (page) { ADMIN_PAGE += Number(page.dataset.adminPage); renderAdminUsers(); return; }
  const action = event.target.closest("[data-admin-action]");
  if (action) { action.disabled = true; await runAdminAction(action.dataset.adminAction, action.dataset.userId, action.dataset.userEmail); action.disabled = false; }
});
document.addEventListener("input", event => { if (event.target.id === "admin-search") { ADMIN_PAGE = 1; renderAdminUsers(); } });
document.addEventListener("change", event => { if (event.target.id === "admin-filter") { ADMIN_PAGE = 1; renderAdminUsers(); } });
document.addEventListener("click", event => {
  if (!event.target.closest('[data-a="tab"][data-i="admin"]') || !S.isAdmin) return;
  setTimeout(() => loadAdminUsers().catch(error => { const node=document.getElementById("admin-feedback"); if (node) node.textContent=error.message||"No se pudo cargar el panel."; }), 0);
});
