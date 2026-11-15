// ARRANQUE: valida la sesión en Supabase, conecta la base y atiende los toques
let started = false;
async function start() {
  if (started) return;
  started = true;
  $("login").hidden = true;
  $("app").hidden = false;
  await init();
  $("loading").hidden = true;
  render();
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
      render();
    });
  sub("debts", "debts");
  sub("payments", "payments");
  sub("incomes", "incomes");
  sub("expenses", "expenses");
  c.doc("settings/budget").onSnapshot((s) => {
    S.budget = s.exists ? s.data() : {};
    render();
  });
  c.doc("settings/goal").onSnapshot((s) => {
    S.goal = s.exists ? s.data().value : 0;
    render();
  });
  c.doc("settings/cats").onSnapshot((s) => {
    S.cats = s.exists && s.data().list ? s.data().list : null;
    render();
  });
  c.doc("settings/closed").onSnapshot((s) => {
    S.closed = s.exists ? s.data() : {};
    render();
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
    render();
  });
}, 30000);
