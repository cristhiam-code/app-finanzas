// SUPABASE: acceso autenticado a public.app_data, protegido por RLS.
// Offline: cache local por usuario y cola idempotente limitada a ingresos y gastos cotidianos.
let _sbClientPromise = null;
let _supaLibPromise = null;
const SUPA_COLLECTIONS = ["debts", "payments", "incomes", "expenses", "settings"];
const SUPABASE_LIB_URL = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.117.2";

function loadSupaLib() {
  if (window.supabase) return Promise.resolve(window.supabase);
  if (!_supaLibPromise) {
    _supaLibPromise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = SUPABASE_LIB_URL;
      script.crossOrigin = "anonymous";
      script.onload = () => window.supabase ? resolve(window.supabase) : reject(Error("La librería de Supabase no cargó correctamente."));
      script.onerror = () => reject(Error("No está disponible la librería local de NÚCLEO. Conéctate a internet y vuelve a abrir la aplicación."));
      document.head.appendChild(script);
    }).catch(error => { _supaLibPromise = null; throw error; });
  }
  return _supaLibPromise;
}

// PAGINACION_INICIO
// Lee todas las filas por páginas, sin depender del límite de filas de la API.
// readPage(desde, hasta, pedirTotal) debe devolver { data, error, count }.
async function fetchAllRows(readPage, pageSize = 500) {
  const rows = [];
  let total = null;
  for (let page = 0; page < 2000; page++) {
    const { data, error, count } = await readPage(rows.length, rows.length + pageSize - 1, page === 0);
    if (error) throw error;
    if (page === 0 && Number.isInteger(count)) total = count;
    if (!data || !data.length) return rows;
    rows.push(...data);
    if (total !== null && rows.length >= total) return rows;
  }
  throw Error("Se superó el máximo de páginas al leer tus datos.");
}
// PAGINACION_FIN

async function supaClient() {
  if (!SUPA_URL.startsWith("https://") || SUPA_KEY.length < 20) throw Error("Revisa SUPA_URL y SUPA_KEY en js/shared/config.js.");
  // Comparte la inicialización: evita que llamadas simultáneas creen varios GoTrueClient.
  if (!_sbClientPromise) {
    _sbClientPromise = loadSupaLib()
      .then(lib => lib.createClient(SUPA_URL, SUPA_KEY, {
        auth: { autoRefreshToken: true, persistSession: true, detectSessionInUrl: true },
      }))
      .catch(error => {
        // Permite reintentar si la carga o creación del cliente falla.
        _sbClientPromise = null;
        throw error;
      });
  }
  return _sbClientPromise;
}

function decodeProfileEntities(value) {
  const named = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
  return String(value || "").replace(/&(#(?:x[0-9a-f]+|[0-9]+)|amp|lt|gt|quot|apos|nbsp);/gi, (match, entity) => {
    if (entity[0] !== "#") return named[entity.toLowerCase()] ?? match;
    const hex = entity[1]?.toLowerCase() === "x";
    const code = Number.parseInt(entity.slice(hex ? 2 : 1), hex ? 16 : 10);
    if (!Number.isFinite(code) || code < 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return match;
    try { return String.fromCodePoint(code); } catch { return match; }
  }).replace(/\\s+/g, " ").trim();
}

async function supaDb() {
  const offlineStoreAvailable = !!window.NucleoOffline && "indexedDB" in window;
  const client = await supaClient();
  let snapshot = Object.fromEntries(SUPA_COLLECTIONS.map(name => [name, {}]));
  let pending = false, refreshPromise = null, ownerId = "";
  const listeners = [];
  let queue = Promise.resolve();

  const assertCollection = name => {
    if (!SUPA_COLLECTIONS.includes(name)) throw Error("Colección no permitida.");
  };
  // Solo se encolan altas nuevas. Editar o borrar offline podría sobrescribir cambios hechos desde otro dispositivo.
  const isOfflineEligible = operation => operation && operation.action === "set" &&
    ["incomes", "expenses"].includes(operation.collection) &&
    !snapshot[operation.collection]?.[operation.id];
  const isNetworkFailure = error => !navigator.onLine || error instanceof TypeError ||
    /failed to fetch|fetch failed|network request|networkerror|offline|load failed/i.test(error?.message || "");

  async function sessionUser() {
    const { data, error } = await client.auth.getSession();
    if (error) throw error;
    const user = data.session?.user;
    if (!user?.id) throw Error("Tu sesión ya no está activa. Conéctate e inicia sesión nuevamente.");
    if (ownerId && ownerId !== user.id) throw Error("La cuenta cambió. Recarga NÚCLEO antes de continuar.");
    ownerId = user.id;
    S.email = user.email || "";
    const metadata = user.user_metadata || {};
    S.profileName = decodeProfileEntities(metadata.display_name || metadata.full_name || metadata.name || "");
    if (!S.profileName && S.email) S.profileName = S.email.split("@")[0];
    return user;
  }
  function emit() { listeners.slice().forEach(listener => listener.fire()); }
  async function persistLocal(user, lockHeld = false) {
    if (!offlineStoreAvailable || !ownerId) return;
    const persist = async () => {
      const currentUser = await sessionUser();
      if (currentUser.id !== user.id) throw Error("La cuenta cambió. Recarga NÚCLEO antes de continuar.");
      try { await NucleoOffline.saveSnapshot(currentUser.id, snapshot); }
      catch (error) { console.warn("No se pudo actualizar la copia local de NÚCLEO:", error); }
    };
    if (lockHeld) return persist();
    return NucleoWriteLock.run(user, persist);
  }
  function applyOperation(operation) {
    if (operation.action === "set") snapshot[operation.collection][operation.id] = operation.value;
    if (operation.action === "delete") delete snapshot[operation.collection][operation.id];
  }
  async function applyQueuedLocally(user, lockHeld = false) {
    if (!offlineStoreAvailable) { S.offlinePending = 0; return []; }
    const apply = async () => {
      const currentUser = await sessionUser();
      if (currentUser.id !== user.id) throw Error("La cuenta cambió. Recarga NÚCLEO antes de continuar.");
      const items = await NucleoOffline.listQueue(user.id);
      for (const item of items) applyOperation(item.operation);
      S.offlinePending = items.length;
      await persistLocal(user, true);
      return items;
    };
    if (lockHeld) return apply();
    return NucleoWriteLock.run(user, apply);
  }
  async function readSnapshot(user) {
    let data;
    try {
      // Orden único por clave primaria: las páginas no se repiten ni saltan filas.
      data = await fetchAllRows((from, to, first) => client.from("app_data")
        .select("collection,id,data", first ? { count: "exact" } : undefined)
        .eq("owner_id", user.id).order("collection", { ascending: true }).order("id", { ascending: true })
        .range(from, to));
    } catch (error) {
      throw Error(error.message || "No se pudieron leer tus datos.");
    }
    const next = Object.fromEntries(SUPA_COLLECTIONS.map(name => [name, {}]));
    for (const row of data || []) if (SUPA_COLLECTIONS.includes(row.collection)) next[row.collection][row.id] = row.data;
    snapshot = next;
    await applyQueuedLocally(user, true);
    S.err = "";
    emit();
    return snapshot;
  }
  function throwSupabaseError(error, fallback) {
    if (!error) return;
    const wrapped = Error(error.message || fallback);
    if (error.code) wrapped.code = error.code;
    throw wrapped;
  }
  async function readCredits() {
    const user = await sessionUser();
    const tables = ["credit_contracts", "credit_installments", "credit_transactions", "credit_payment_allocations"];
    const readTable = async table => {
      const pageSize = 500, rows = [];
      for (let offset = 0; ; offset += pageSize) {
        const { data, error } = await client.from(table).select("*").eq("owner_id", user.id)
          .order("id", { ascending: true }).range(offset, offset + pageSize - 1);
        if (error) throwSupabaseError(error, `No se pudieron leer ${table}.`);
        rows.push(...(data || []));
        if (!data || data.length < pageSize) return rows;
      }
    };
    const results = await Promise.all(tables.map(readTable));
    const data = {
      contracts: results[0],
      installments: results[1],
      transactions: results[2],
      allocations: results[3],
    };
    if (globalThis.CreditModule) {
      CreditModule.normalizeData(data);
      if (typeof globalThis.scheduleRender === "function") scheduleRender();
    }
    return data;
  }
  async function createCredit(payload) {
    await sessionUser();
    const { data, error } = await client.rpc("create_credit_contract", {
      p_credit: payload.credit,
      p_schedule: payload.schedule,
      p_record_disbursement: payload.recordDisbursement,
      p_idempotency_key: payload.idempotencyKey,
    });
    if (error) throwSupabaseError(error, "No se pudo crear el crédito.");
    return data;
  }
  async function listAgreementSimulations() {
    const user = await sessionUser();
    const { data, error } = await client.from("credit_agreement_simulations")
      .select("id,title,status,terms,schedule,created_at,updated_at")
      .eq("owner_id", user.id).order("updated_at", { ascending: false });
    if (error) throwSupabaseError(error, "No se pudieron cargar las simulaciones.");
    return (data || []).map(row => ({
      id: row.id, title: row.title, status: row.status, terms: row.terms,
      schedule: row.schedule, createdAt: row.created_at, updatedAt: row.updated_at
    }));
  }
  async function createAgreementSimulation(record) {
    const user = await sessionUser();
    const { data, error } = await client.from("credit_agreement_simulations")
      .insert({ owner_id: user.id, title: record.title, status: record.status,
        terms: record.terms, schedule: record.schedule })
      .select("id").single();
    if (error) throwSupabaseError(error, "No se pudo guardar la simulación.");
    return data.id;
  }
  async function updateAgreementSimulation(id, record) {
    const user = await sessionUser();
    const { error } = await client.from("credit_agreement_simulations")
      .update({ title: record.title, status: record.status, terms: record.terms,
        schedule: record.schedule, updated_at: new Date().toISOString() })
      .eq("id", id).eq("owner_id", user.id);
    if (error) throwSupabaseError(error, "No se pudo actualizar la simulación.");
  }
  async function deleteAgreementSimulation(id) {
    const user = await sessionUser();
    const { error } = await client.from("credit_agreement_simulations")
      .delete().eq("id", id).eq("owner_id", user.id);
    if (error) throwSupabaseError(error, "No se pudo eliminar la simulación.");
  }
  async function recordCreditPayment(payload) {
    await sessionUser();
    const { data, error } = await client.rpc("record_credit_payment", {
      p_credit_id: payload.creditId,
      p_payment_date: payload.paymentDate,
      p_amount: payload.amount,
      p_allocation_mode: payload.allocationMode,
      p_manual_allocations: payload.manualAllocations,
      p_is_advance: payload.isAdvance,
      p_extra_principal: payload.extraPrincipal,
      p_reduction_mode: payload.reductionMode,
      p_revised_installments: payload.revisedInstallments,
      p_idempotency_key: payload.idempotencyKey,
    });
    if (error) throwSupabaseError(error, "No se pudo registrar el pago del crédito.");
    return data;
  }
  async function reverseCreditPayment(payload) {
    await sessionUser();
    const { data, error } = await client.rpc("reverse_credit_payment", {
      p_transaction_id: payload.transactionId,
      p_reason: payload.reason,
      p_idempotency_key: payload.idempotencyKey,
    });
    if (error) throwSupabaseError(error, "No se pudo anular el pago del crédito.");
    return data;
  }
  async function updateCreditContract(payload) {
    await sessionUser();
    const { data, error } = await client.rpc("update_credit_contract_without_payments", {
      p_credit_id: payload.credit.id,
      p_credit: payload.credit,
      p_schedule: payload.schedule,
      p_idempotency_key: payload.idempotencyKey,
    });
    if (error) throwSupabaseError(error, "No se pudieron actualizar las condiciones del crédito.");
    return data;
  }
  async function deleteCreditContract(payload) {
    await sessionUser();
    const { data, error } = await client.rpc("delete_credit_contract", {
      p_credit_id: payload.creditId,
      p_reason: payload.reason,
      p_idempotency_key: payload.idempotencyKey,
    });
    if (error) throwSupabaseError(error, "No se pudo eliminar el crédito.");
    return data;
  }
  async function exportSnapshot() {
    await refresh();
    return exportSnapshotLocked();
  }
  async function exportSnapshotLocked() {
    const { data, error } = await client.rpc("export_user_snapshot");
    if (!error) return JSON.stringify(data);
    if (error.code !== "PGRST202") throwSupabaseError(error, "No se pudo exportar la copia.");
    try {
      await readCredits();
    } catch (creditError) {
      if (["PGRST205", "42P01"].includes(creditError.code)) return JSON.stringify(snapshot);
      throw creditError;
    }
    throw Error("El esquema de créditos está habilitado, pero falta la función de exportación segura. No se generó una copia incompleta.");
  }
  async function pendingQueueCount(user) {
    if (!offlineStoreAvailable) return 0;
    return NucleoOffline.countQueue(user.id);
  }
  async function restoreSnapshot(incoming, user) {
    const rpcName = "restore_user_snapshot";
    const { error } = await client.rpc(rpcName, { p_snapshot: incoming });
    if (error?.code === "PGRST202" && !Object.prototype.hasOwnProperty.call(incoming, "credits")) {
      const legacyResult = await client.rpc("restore_app_data", { p_snapshot: incoming });
      if (legacyResult.error) throwSupabaseError(legacyResult.error, "No se pudo restaurar el respaldo.");
    } else if (error) {
      throwSupabaseError(error, "No se pudo restaurar el respaldo.");
    }

    let refreshWarning = "";
    try {
      await readSnapshot(user);
      if (incoming.credits) await readCredits();
    } catch (refreshError) {
      snapshot = Object.fromEntries(SUPA_COLLECTIONS.map(name => [
        name,
        incoming[name] || {},
      ]));
      S.offlinePending = 0;
      S.warn = "La restauración se confirmó en el servidor, pero no se pudieron actualizar todos los datos en esta pantalla. Recarga NÚCLEO con conexión.";
      await persistLocal(user, true);
      emit();
      refreshWarning = S.warn;
      console.warn("La restauración terminó, pero falló la actualización local:", refreshError);
    }
    return { refreshWarning };
  }
  async function safeRestore(incoming, beforeCommit) {
    const validated = globalThis.BackupRestore.validate(incoming);
    const user = await sessionUser();
    return NucleoWriteLock.run(user, async () => {
      if (!navigator.onLine) {
        const error = Error("Para restaurar una copia necesitas conexión a internet.");
        error.restoreReason = "offline";
        throw error;
      }
      if (await pendingQueueCount(user) > 0) {
        const error = Error("Hay movimientos offline pendientes de sincronizar. No se restauró nada; sincronízalos y vuelve a intentarlo.");
        error.restoreReason = "pending_movements";
        throw error;
      }

      await readSnapshot(user);
      if (await pendingQueueCount(user) > 0) {
        const error = Error("Hay movimientos offline pendientes de sincronizar. No se restauró nada; sincronízalos y vuelve a intentarlo.");
        error.restoreReason = "pending_movements";
        throw error;
      }

      let currentText, currentSnapshot;
      try {
        currentText = await exportSnapshotLocked();
        currentSnapshot = globalThis.BackupRestore.parse(currentText);
      } catch (error) {
        error.restoreReason = "current_backup_export_failed";
        throw error;
      }
      const confirmed = await beforeCommit({ currentSnapshot, currentText });
      if (!confirmed) return { cancelled: true };

      if (await pendingQueueCount(user) > 0) {
        const error = Error("Hay movimientos offline pendientes de sincronizar. No se restauró nada; sincronízalos y vuelve a intentarlo.");
        error.restoreReason = "pending_movements";
        throw error;
      }
      const result = await restoreSnapshot(validated, user);
      return { cancelled: false, restored: true, ...result };
    }, true, true);
  }
  async function restoreHistoryKey() {
    if (!ownerId) throw Error("No se pudo identificar la sesión para guardar el historial.");
    if (!globalThis.crypto?.subtle?.digest) throw Error("Este navegador no permite proteger el historial local por cuenta.");
    const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(ownerId));
    const scope = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("");
    return `nucleo_restore_history_v1:${scope}`;
  }
  async function readRestoreHistory() {
    const raw = localStorage.getItem(await restoreHistoryKey());
    if (raw === null) return [];
    let entries;
    try { entries = JSON.parse(raw); }
    catch { throw Error("El historial local de restauraciones está dañado y no se pudo leer."); }
    if (!Array.isArray(entries) || entries.some(entry => !globalThis.BackupRestore.validateHistoryEntry(entry))) {
      throw Error("El historial local de restauraciones tiene un formato inválido.");
    }
    return entries;
  }
  async function writeRestoreHistory(entries) {
    localStorage.setItem(await restoreHistoryKey(), JSON.stringify(entries));
  }
  async function appendRestoreHistory(entry) {
    await sessionUser();
    if (!globalThis.BackupRestore.validateHistoryEntry(entry) ||
        entry.result === "in_progress") {
      throw Error("El registro de restauración no tiene un formato válido.");
    }
    const entries = await readRestoreHistory();
    if (entries.some(item => item.id === entry.id)) throw Error("El identificador del historial ya existe.");
    entries.push(entry);
    await writeRestoreHistory(entries);
  }
  async function beginRestoreHistory(entry) {
    await sessionUser();
    if (!globalThis.BackupRestore.validateHistoryEntry(entry) ||
        entry.result !== "in_progress") {
      throw Error("No se pudo preparar el registro del historial.");
    }
    const entries = await readRestoreHistory();
    if (entries.some(item => item.id === entry.id)) throw Error("El identificador del historial ya existe.");
    entries.push(entry);
    await writeRestoreHistory(entries);
  }
  async function finishRestoreHistory(id, result, reason) {
    await sessionUser();
    if (!["success", "failed"].includes(result) || typeof reason !== "string") {
      throw Error("El resultado del historial no tiene un formato válido.");
    }
    const entries = await readRestoreHistory();
    const index = entries.findIndex(entry => entry.id === id);
    if (index < 0 || entries[index].result !== "in_progress") {
      throw Error("No se encontró una restauración pendiente en el historial.");
    }
    entries[index] = { ...entries[index], result, reason };
    if (!globalThis.BackupRestore.validateHistoryEntry(entries[index])) {
      throw Error("El resultado de restauración no tiene un formato válido.");
    }
    await writeRestoreHistory(entries);
  }
  async function listRestoreHistory() {
    await sessionUser();
    return (await readRestoreHistory()).slice().reverse();
  }
  async function signOutSafely(signOut) {
    if (typeof signOut !== "function") throw Error("No se pudo preparar el cierre de sesión.");
    const user = await sessionUser();
    const next = queue.then(async () => {
      if (pending) throw Error("Espera a que termine el guardado anterior antes de cerrar sesión.");
      const result = await globalThis.NucleoSessionCleanup.signOut({
        user,
        offlineStore: offlineStoreAvailable ? NucleoOffline : null,
        signOut,
      });
      snapshot = Object.fromEntries(SUPA_COLLECTIONS.map(name => [name, {}]));
      S.offlinePending = 0;
      return result;
    });
    queue = next.catch(() => {});
    return next;
  }
  async function writeOperation(operation, user) {
    if (!operation) return;
    if (operation.action === "set") {
      assertCollection(operation.collection);
      if (!operation.id) throw Error("Falta el identificador del registro.");
      const { error } = await client.from("app_data").upsert({
        collection: operation.collection, id: operation.id, data: operation.value, owner_id: user.id,
      }, { onConflict: "owner_id,collection,id" });
      if (error) throw Error(error.message || "No se pudo guardar el registro.");
      return;
    }
    if (operation.action === "delete") {
      assertCollection(operation.collection);
      const { error } = await client.from("app_data").delete()
        .eq("owner_id", user.id).eq("collection", operation.collection).eq("id", operation.id);
      if (error) throw Error(error.message || "No se pudo eliminar el registro.");
      return;
    }
    if (operation.action === "restore") {
      const incoming = operation.value;
      if (!incoming || typeof incoming !== "object" || Array.isArray(incoming)) throw Error("El archivo de respaldo no tiene un formato válido.");
      globalThis.BackupRestore.validate(incoming);
      // No restaurar mientras existan operaciones offline: se volverían a aplicar
      // después del reemplazo y podrían alterar el contenido del respaldo.
      const queued = await pendingQueueCount(user);
      if (queued > 0) {
        throw Error("No se puede restaurar mientras haya movimientos pendientes de sincronizar. Conéctate a internet y sincronízalos primero.");
      }
      await restoreSnapshot(incoming, user);
      return;
    }
    throw Error("Operación de base de datos no reconocida.");
  }
  async function syncQueue(user) {
    if (!offlineStoreAvailable || !navigator.onLine) return;
    const items = await NucleoOffline.listQueue(user.id);
    for (const item of items) {
      try {
        await writeOperation(item.operation, user);
        await NucleoOffline.removeQueue(item.id);
      } catch (error) {
        if (isNetworkFailure(error)) break;
        S.warn = "Hay movimientos pendientes que requieren revisión. No se han eliminado del dispositivo.";
        console.error("No se pudo sincronizar un movimiento pendiente:", error);
        break;
      }
    }
    const remaining = await NucleoOffline.countQueue(user.id);
    S.offlinePending = remaining;
    if (!remaining) S.warn = "";
    else if (!navigator.onLine) S.warn = `Sin conexión: ${remaining} movimiento(s) pendiente(s) de sincronizar.`;
    await persistLocal(user, true);
    emit();
  }
  // Coordina escrituras, sincronización y restauración entre pestañas del mismo
  // navegador. En navegadores sin Web Locks se bloquea la restauración para no
  // prometer una exclusión mutua que no podemos garantizar.
  async function request(operation) {
    const user = await sessionUser();
    return NucleoWriteLock.run(user, async () => {
      if (!operation) {
        await readSnapshot(user);
        await syncQueue(user);
        return snapshot;
      }
      try {
        await writeOperation(operation, user);
      } catch (error) {
        if (!isOfflineEligible(operation) || !isNetworkFailure(error)) throw error;
        if (!offlineStoreAvailable) throw Error("No se pudo guardar sin conexión en este dispositivo. Recupera internet e inténtalo de nuevo.");
        await NucleoOffline.enqueue(user.id, operation);
        applyOperation(operation);
        S.offlinePending = await NucleoOffline.countQueue(user.id);
        S.warn = `Sin conexión: movimiento guardado en este dispositivo. Pendientes de sincronizar: ${S.offlinePending}.`;
        await persistLocal(user, true);
        emit();
        return snapshot;
      }
      applyOperation(operation);
      await persistLocal(user, true);
      emit();
      return snapshot;
    }, operation?.action === "restore", !!operation && operation.action !== "restore");
  }
  const schedule = operation => {
    const next = queue.then(() => request(operation));
    queue = next.catch(() => {});
    return next;
  };

  const user = await sessionUser();
  if (navigator.onLine) {
    try {
      await NucleoWriteLock.run(user, async () => {
        await readSnapshot(user);
        await syncQueue(user);
      });
    } catch (error) {
      const cached = await NucleoOffline.getSnapshot(user.id);
      if (!cached?.snapshot) throw error;
      snapshot = cached.snapshot;
      await applyQueuedLocally(user);
      S.warn = "No se pudo actualizar desde internet. Se muestran tus últimos datos guardados en este dispositivo.";
      emit();
    }
  } else {
    if (!offlineStoreAvailable) throw Error("El almacenamiento offline no está disponible en este navegador. Conéctate a internet para usar NÚCLEO.");
    const cached = await NucleoOffline.getSnapshot(user.id);
    if (!cached?.snapshot) throw Error("Este dispositivo aún no tiene una copia de tus datos. Conéctate a internet y abre NÚCLEO una vez para prepararlo.");
    snapshot = cached.snapshot;
    await applyQueuedLocally(user);
    S.warn = S.offlinePending
      ? `Sin conexión: tienes ${S.offlinePending} movimiento(s) pendiente(s) de sincronizar.`
      : "Estás sin conexión. Puedes registrar ingresos y gastos; se sincronizarán al recuperar internet.";
    emit();
  }

  async function mutate(operation) {
    if (pending) throw Error("Espera a que termine el guardado anterior.");
    pending = true;
    try { await schedule(operation); }
    finally { pending = false; }
  }
  function refresh() {
    if (pending) return Promise.resolve(snapshot);
    if (!refreshPromise) refreshPromise = schedule().finally(() => { refreshPromise = null; });
    return refreshPromise;
  }
  return {
    collection: name => {
      assertCollection(name);
      return {
        onSnapshot(callback) {
          const listener = { fire: () => callback({ docs: Object.entries(snapshot[name] || {}).map(([id, data]) => ({ id, data: () => data })) }) };
          listeners.push(listener);
          listener.fire();
          return () => { const index = listeners.indexOf(listener); if (index >= 0) listeners.splice(index, 1); };
        },
        async add(value) {
          const id = crypto.randomUUID();
          await mutate({ action: "set", collection: name, id, value });
          return { id };
        },
      };
    },
    doc: path => {
      const [collection, id] = path.split("/");
      assertCollection(collection);
      if (!id) throw Error("Ruta de documento inválida.");
      return {
        set: value => mutate({ action: "set", collection, id, value }),
        update: value => mutate({ action: "set", collection, id, value: { ...(snapshot[collection]?.[id] || {}), ...value } }),
        delete: () => mutate({ action: "delete", collection, id }),
        onSnapshot(callback) {
          const listener = { fire: () => { const value = snapshot[collection]?.[id]; callback({ exists: !!value, data: () => value }); } };
          listeners.push(listener);
          listener.fire();
          return () => { const index = listeners.indexOf(listener); if (index >= 0) listeners.splice(index, 1); };
        },
      };
    },
    refresh,
    restoreSafely: safeRestore,
    appendRestoreHistory,
    beginRestoreHistory,
    finishRestoreHistory,
    listRestoreHistory,
    signOutSafely,
    async pendingCount() {
      const user = await sessionUser();
      if (!offlineStoreAvailable) return 0;
      const count = await NucleoOffline.countQueue(user.id);
      S.offlinePending = count;
      return count;
    },
    credits: {
      refresh: readCredits,
      create: createCredit,
      recordPayment: recordCreditPayment,
      reversePayment: reverseCreditPayment,
      deleteContract: deleteCreditContract,
      updateContract: updateCreditContract,
    },
    agreements: {
      list: listAgreementSimulations,
      create: createAgreementSimulation,
      update: updateAgreementSimulation,
      delete: deleteAgreementSimulation,
    },
    async export() { return exportSnapshot(); },
    async import(text) {
      let value;
      try { value = JSON.parse(text); } catch { throw Error("El archivo de respaldo no contiene JSON válido."); }
      await mutate({ action: "restore", value });
    },
  };
}