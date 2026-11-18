// ARRANQUE: valida la sesión en Supabase, conecta la base y atiende los toques
let started = false;
let renderQueued = false;

// Agrupa las notificaciones que llegan en el mismo frame.
// Las ocho suscripciones pueden actualizar S antes de pintar la interfaz.
function queueRender() {
  if (renderQueued) return;
  renderQueued = true;
  const scrollY = window.scrollY;
  requestAnimationFrame(() => {
    renderQueued = false;
    render();
    // Una actualización remota no debe devolver al usuario al inicio de la página.
    if (Math.abs(window.scrollY - scrollY) > 2) window.scrollTo(0, scrollY);
  });
}
async function start() {
  if (started) return;
  started = true;
  $("login").hidden = true;
  $("app").hidden = false;
  await init();
  $("loading").hidden = true;
  queueRender();
}
addEventListener("DOMContentLoaded", async () => {
  localStorage.removeItem("cd_ok");
  try {
    const client = await supaClient();
    const { data, error } = await client.auth.getSession();
    if (error) throw error;
    if (data.session) await start();
    else $("login").hidden = false;
    $("loading").hidden = true;
    client.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") location.reload();
    });
  } catch (e) {
    console.error("No se pudo comprobar la sesión:", e);
    $("loading").hidden = true;
    $("login").hidden = false;
    $("le").textContent = `No se pudo conectar con Supabase: ${e.message}`;
  }
});
async function init() {
  let c;
  try {
    c = await supaDb();
    S.cloud = true;
    S.err = "";
  } catch (e) {
    S.cloud = false;
    S.err = "No pudimos cargar tus datos. Actualiza la página para intentar de nuevo.";
    S.ready = true;
    return;
  }
  S.db = c;
  S.ready = true;
  const sub = (n, k) =>
    c.collection(n).onSnapshot((s) => {
      S[k] = s.docs.map((d) => ({ id: d.id, ...d.data() }));
      queueRender();
    });
  sub("debts", "debts");
  sub("payments", "payments");
  sub("incomes", "incomes");
  sub("expenses", "expenses");
  c.doc("settings/budget").onSnapshot((s) => {
    S.budget = s.exists ? s.data() : {};
    queueRender();
  });
  c.doc("settings/goal").onSnapshot((s) => {
    S.goal = s.exists ? s.data().value : 0;
    queueRender();
  });
  c.doc("settings/cats").onSnapshot((s) => {
    S.cats = s.exists && s.data().list ? s.data().list : null;
    queueRender();
  });
  c.doc("settings/closed").onSnapshot((s) => {
    S.closed = s.exists ? s.data() : {};
    queueRender();
  });
}
$("app").onclick = async (e) => {
  const t = e.target.closest("[data-a]");
  if (t && (S.db || ["tab", "out"].includes(t.dataset.a))) {
    try {
      await A[t.dataset.a](t.dataset.i);
    } catch (er) {
      alert(er.message || "No se pudo completar la acción");
    }
  }
};

// Al volver a la app o recuperar internet, se actualizan los datos solos.
const autoRefresh = () => S.db && S.db.refresh && S.db.refresh().catch(() => {});
addEventListener("online", autoRefresh);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) autoRefresh();
});

// Comprobación ligera entre dispositivos mientras la página está visible.
setInterval(() => {
  if (!document.hidden && S.db) S.db.refresh().then(() => {
    if (S.warn) { S.warn = ""; render(); }
  }).catch(() => {
    S.warn = "No pudimos actualizar los últimos cambios. Revisa tu conexión antes de registrar movimientos.";
    queueRender();
  });
}, 30000);
