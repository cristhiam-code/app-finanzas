// Administración segura de NÚCLEO. La autorización real vive en Edge Function.
async function initAdminAccess() {
  try {
    const client = await supaClient();
    const { data, error } = await client.auth.getUser();
    if (error) throw error;
    S.isAdmin = data.user?.app_metadata?.role === "admin";
    if (!S.isAdmin && S.tab === "admin") S.tab = "summary";
  } catch (error) { console.warn("No se pudo validar el rol:", error); S.isAdmin = false; }
}
function adminPanelHTML() {
  return `<section class="panel-card">
    <div class="panel-heading"><div><span class="eyebrow">CONTROL DE PLATAFORMA</span><h2>Administración de NÚCLEO</h2><p>Gestiona cuentas y consulta el estado general. Las finanzas privadas no se muestran aquí.</p></div><button class="p" data-admin-refresh>Actualizar</button></div>
    <div class="admin-stats"><article><small>Usuarios registrados</small><strong id="admin-total">—</strong></article><article><small>Cuentas activas</small><strong id="admin-active">—</strong></article><article><small>Cuentas bloqueadas</small><strong id="admin-blocked">—</strong></article></div>
    <div id="admin-feedback" class="notice" role="status">Cargando cuentas…</div><div id="admin-users"></div>
  </section>`;
}
async function loadAdminUsers() {
  if (!S.isAdmin) throw Error("No tienes permisos de administrador.");
  const feedback=document.getElementById("admin-feedback"), list=document.getElementById("admin-users");
  if(feedback) feedback.textContent="Consultando usuarios…";
  const client=await supaClient();
  const {data,error}=await client.functions.invoke("nucleo-admin",{body:{action:"list",page:1,perPage:100}});
  if(error) throw error;
  const users=data?.users||data?.data?.users||[], total=data?.total??data?.data?.total??users.length;
  const blocked=users.filter(u=>u.bannedUntil&&new Date(u.bannedUntil)>new Date()).length;
  const set=(id,val)=>{const el=document.getElementById(id);if(el)el.textContent=String(val);};
  set("admin-total",total);set("admin-active",users.length-blocked);set("admin-blocked",blocked);
  if(feedback)feedback.textContent="Listado actualizado. No se han consultado datos financieros.";
  if(list)list.innerHTML=users.map(u=>{const b=u.bannedUntil&&new Date(u.bannedUntil)>new Date();const d=u.createdAt?new Date(u.createdAt).toLocaleDateString("es-CO"):"—";return `<div class="transaction-row"><div class="transaction-info"><strong>${esc(u.email||"Sin correo")}</strong><small>Registro: ${esc(d)} · ${b?"Bloqueada":"Activa"} ${u.isAdmin?"· Administrador":""}</small></div><span class="tag ${b?"":"g"}">${b?"Bloqueada":"Activa"}</span></div>`;}).join("")||'<p class="empty-state">Aún no hay usuarios registrados.</p>';
}
document.addEventListener("click",async event=>{if(!event.target.closest("[data-admin-refresh]"))return;try{await loadAdminUsers();}catch(error){const n=document.getElementById("admin-feedback");if(n)n.textContent=error.message||"No se pudo cargar el listado."; }});
document.addEventListener("click",event=>{if(!event.target.closest('[data-a="tab"][data-i="admin"]')||!S.isAdmin)return;setTimeout(()=>loadAdminUsers().catch(error=>{const n=document.getElementById("admin-feedback");if(n)n.textContent=error.message||"No se pudo cargar el panel."; }),0);});
