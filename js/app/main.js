// ARRANQUE: recupera la sesión y mantiene sincronizados los datos.
let started = false;

// Diagnóstico temporal: permite medir cada etapa del arranque en el navegador.
async function measureStartupStage(name, task) {
  const start = performance.now();
  try { return await task(); }
  finally {
    const elapsed = Math.round(performance.now() - start);
    console.info(`[NÚCLEO startup] ${name}: ${elapsed} ms`);
  }
}
let renderFrame = 0;

// Los créditos no bloquean la primera vista. El límite solo informa de una demora:
// nunca convierte una carga pendiente en una carga exitosa.
const CREDIT_LOAD_LIMIT_MS = 15000;
function loadCreditData() {
  if (!globalThis.CreditModule) {
    S.creditReady = true;
    S.creditError = "No se pudo iniciar el módulo de créditos.";
    scheduleRender();
    return;
  }
  S.creditReady = false;
  S.creditError = "";
  const timeoutId = setTimeout(() => {
    if (!S.creditReady && !S.creditError) {
      S.creditError = "Los créditos están tardando más de lo habitual. Reintenta para actualizar la información.";
      scheduleRender();
    }
  }, CREDIT_LOAD_LIMIT_MS);
  Promise.resolve()
    .then(() => CreditModule.load({ quiet: true }))
    .then(() => {
      clearTimeout(timeoutId);
      scheduleRender();
    })
    .catch(error => {
      clearTimeout(timeoutId);
      S.creditReady = true;
      S.creditError = error.message || "No se pudieron cargar los créditos.";
      console.error("Error inesperado al cargar los créditos:", error);
      scheduleRender();
    });
}

// Agrupa cambios simultáneos de Supabase en un solo render por frame.
function scheduleRender() {
  if (renderFrame) return;
  renderFrame = requestAnimationFrame(() => {
    renderFrame = 0;
    render();
  });
}

async function start() {
  if (started) return;
  started = true;
  document.body.classList.remove("auth-open");
  $("landing").hidden = true;
  $("login").hidden = true;
  // El splash permanece hasta que Supabase haya recuperado los datos base.
  // La lectura de créditos continúa en segundo plano y no bloquea el dashboard.
  try {
    await Promise.all([
      measureStartupStage("validación de permisos", initAdminAccess),
      measureStartupStage("carga inicial de datos", init),
    ]);
  } catch (error) {
    console.error("No se pudo completar el arranque de NÚCLEO:", error);
    S.db = null;
    S.cloud = false;
    S.ready = true;
    S.err = navigator.onLine
      ? "No pudimos preparar tus datos. Comprueba tu conexión e inténtalo de nuevo."
      : "No hay conexión para recuperar tus datos. Conéctate e inténtalo de nuevo.";
  }
  $("loading").hidden = true;
  $("app").hidden = false;
  if (!S.cloud) render();
  else scheduleRender();
}

// La autenticación llama explícitamente al punto único de arranque.
window.start = start;

addEventListener("DOMContentLoaded", async () => {
  // Retira únicamente la antigua marca de acceso local; no toca datos financieros.
  localStorage.removeItem("cd_ok");
  try {
    const client = await measureStartupStage("cliente Supabase", supaClient);
    const { data, error } = await measureStartupStage("recuperación de sesión", () => client.auth.getSession());
    if (error) throw error;
    if (data.session) await start();
    else $("landing").hidden = false;
    $("loading").hidden = true;
  } catch (error) {
    console.error("No se pudo comprobar la sesión:", error);
    $("loading").hidden = true;
    $("landing").hidden = false;
    $("login").hidden = true;
    document.body.classList.remove("auth-open");
    $("le").textContent = navigator.onLine
      ? "No pudimos validar tu sesión. Comprueba tus datos e inténtalo de nuevo."
      : "No pudimos recuperar tu sesión sin conexión. Conéctate a internet e inicia sesión en este dispositivo.";
  }
});

async function init() {
  try {
    const db = await supaDb();
    S.db = db;
    S.cloud = true;
    S.err = "";
    S.warn = "";
  } catch (error) {
    S.db = null;
    S.cloud = false;
    S.err = navigator.onLine
      ? "No pudimos conectar con la base de datos. Tus registros en Supabase no se han modificado."
      : "No hay conexión. Conéctate a internet para cargar tus registros guardados.";
    S.ready = true;
    return;
  }

  // Mantiene el Resumen oculto hasta que lleguen los datos base y los créditos.
  // Las suscripciones notifican de inmediato, pero render() no presenta datos parciales.
  const sub = (name, key) => S.db.collection(name).onSnapshot(snapshot => {
    S[key] = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
    scheduleRender();
  });
  sub("debts", "debts");
  sub("payments", "payments");
  sub("incomes", "incomes");
  sub("expenses", "expenses");
  S.db.doc("settings/budget").onSnapshot(snapshot => {
    S.budget = snapshot.exists ? snapshot.data() : {};
    scheduleRender();
  });
  S.db.doc("settings/goal").onSnapshot(snapshot => {
    S.goal = snapshot.exists ? snapshot.data().value : 0;
    scheduleRender();
  });
  S.db.doc("settings/cats").onSnapshot(snapshot => {
    S.cats = snapshot.exists && snapshot.data().list ? snapshot.data().list : null;
    scheduleRender();
  });
  S.db.doc("settings/closed").onSnapshot(snapshot => {
    S.closed = snapshot.exists ? snapshot.data() : {};
    scheduleRender();
  });
  // Los snapshots base ya están disponibles: podemos mostrar el dashboard.
  // Los créditos se cargan en segundo plano y sus importes permanecen protegidos.
  S.ready = true;
  scheduleRender();
  loadCreditData();
}

A.toggleDebtCardValues = () => { debtCardValuesVisible = !debtCardValuesVisible; render(); };

$("app").onclick = async event => {
  const target = event.target.closest("[data-a]");
  if (target && (S.db || ["tab", "out"].includes(target.dataset.a))) {
    try {
      await A[target.dataset.a](target.dataset.i);
    } catch (error) {
      alert(error.message || "No se pudo completar la acción. Inténtalo nuevamente.");
    }
  }
};

async function refreshData() {
  // Durante el arranque init() es la única autoridad de la primera lectura.
  // Evita que visibilitychange/online o el temporizador inicien otra lectura
  // mientras las suscripciones y los créditos aún están consolidándose.
  if (!S.db || !S.ready) return;
  try {
    await S.db.refresh();
    if (globalThis.CreditModule) await CreditModule.load({ quiet: true });
    if (S.warn) {
      S.warn = "";
      scheduleRender();
    }
  } catch (error) {
    console.error("No se pudieron sincronizar los datos:", error);
    S.warn = navigator.onLine
      ? "No se pudo actualizar desde Supabase. Tus últimos datos cargados siguen visibles; los cambios pendientes se conservarán en este dispositivo."
      : S.offlinePending
        ? `Sin conexión: ${S.offlinePending} movimiento(s) pendiente(s). Puedes seguir registrando ingresos y gastos.`
        : "Sin conexión. Puedes registrar ingresos y gastos; se guardarán en este dispositivo y se sincronizarán al recuperar internet.";
    scheduleRender();
  }
}

addEventListener("online", refreshData);
addEventListener("offline", () => {
  if (!S.db) return;
  S.warn = S.offlinePending
    ? `Sin conexión: ${S.offlinePending} movimiento(s) pendiente(s). Puedes seguir registrando ingresos y gastos.`
    : "Sin conexión. Puedes registrar ingresos y gastos; se guardarán en este dispositivo y se sincronizarán al recuperar internet.";
  scheduleRender();
});
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) refreshData();
});

// Una consulta de actualización cada cinco minutos mientras la app permanece abierta.
setInterval(() => {
  if (!document.hidden) refreshData();
}, 5 * 60 * 1000);
