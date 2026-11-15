// SUPABASE: acceso autenticado a public.app_data, protegido por RLS.
let _sbClient = null;
let _supaLibPromise = null;
const SUPA_COLLECTIONS = ["debts", "payments", "incomes", "expenses", "settings"];

function loadSupaLib() {
  if (window.supabase) return Promise.resolve(window.supabase);
  if (!_supaLibPromise) {
    _supaLibPromise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.117.2";
      script.onload = () => window.supabase
        ? resolve(window.supabase)
        : reject(Error("La librería de Supabase no cargó correctamente."));
      script.onerror = () => reject(Error("No hay conexión para cargar Supabase."));
      document.head.appendChild(script);
    }).catch(error => {
      _supaLibPromise = null;
      throw error;
    });
  }
  return _supaLibPromise;
}

async function supaClient() {
  if (!SUPA_URL.startsWith("https://") || SUPA_KEY.length < 20) {
    throw Error("Revisa SUPA_URL y SUPA_KEY en js/shared/config.js.");
  }
  if (!_sbClient) {
    const lib = await loadSupaLib();
    _sbClient = lib.createClient(SUPA_URL, SUPA_KEY, {
      auth: {
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: true,
      },
    });
  }
  return _sbClient;
}

async function supaDb() {
  const client = await supaClient();
  let snapshot = Object.fromEntries(SUPA_COLLECTIONS.map(name => [name, {}]));
  let pending = false;
  let refreshPromise = null;
  const listeners = [];
  let queue = Promise.resolve();

  const assertCollection = name => {
    if (!SUPA_COLLECTIONS.includes(name)) throw Error("Colección no permitida.");
  };

  async function sessionUser() {
    const { data, error } = await client.auth.getSession();
    if (error) throw error;
    const user = data.session?.user;
    if (!user?.id) throw Error("Tu sesión ya no está activa. Inicia sesión nuevamente.");
    S.email = user.email || "";
    return user;
  }

  function emit() {
    listeners.slice().forEach(listener => listener.fire());
  }

  async function readSnapshot(user) {
    const { data, error } = await client
      .from("app_data")
      .select("collection,id,data")
      .eq("owner_id", user.id);
    if (error) throw Error(error.message || "No se pudieron leer tus datos.");

    const next = Object.fromEntries(SUPA_COLLECTIONS.map(name => [name, {}]));
    for (const row of data || []) {
      if (SUPA_COLLECTIONS.includes(row.collection)) {
        next[row.collection][row.id] = row.data;
      }
    }
    snapshot = next;
    S.err = "";
    emit();
    return snapshot;
  }

  async function writeOperation(operation, user) {
    if (!operation) return;
    if (operation.action === "set") {
      assertCollection(operation.collection);
      if (!operation.id) throw Error("Falta el identificador del registro.");
      const { error } = await client.from("app_data").upsert({
        collection: operation.collection,
        id: operation.id,
        data: operation.value,
        owner_id: user.id,
      }, { onConflict: "owner_id,collection,id" });
      if (error) throw Error(error.message || "No se pudo guardar el registro.");
      return;
    }
    if (operation.action === "delete") {
      assertCollection(operation.collection);
      const { error } = await client.from("app_data")
        .delete()
        .eq("owner_id", user.id)
        .eq("collection", operation.collection)
        .eq("id", operation.id);
      if (error) throw Error(error.message || "No se pudo eliminar el registro.");
      return;
    }
    if (operation.action === "restore") {
      const incoming = operation.value;
      if (!incoming || typeof incoming !== "object" || Array.isArray(incoming))
        throw Error("El archivo de respaldo no tiene un formato válido.");
      const unexpected = Object.keys(incoming).filter(key => !SUPA_COLLECTIONS.includes(key));
      if (unexpected.length) throw Error("El respaldo contiene secciones no reconocidas: " + unexpected.join(", "));

      const { data: current, error: readError } = await client
        .from("app_data")
        .select("collection,id")
        .eq("owner_id", user.id);
      if (readError) throw Error(readError.message || "No se pudo preparar la restauración.");

      const wanted = [];
      for (const collection of SUPA_COLLECTIONS) {
        const records = incoming[collection] || {};
        if (!records || typeof records !== "object" || Array.isArray(records))
          throw Error("El respaldo contiene una colección inválida.");
        for (const [id, value] of Object.entries(records)) {
          if (!id || typeof id !== "string" || !value || typeof value !== "object" || Array.isArray(value))
            throw Error("El respaldo contiene un registro inválido en " + collection + ".");
          wanted.push({ collection, id, data: value, owner_id: user.id });
        }
      }

      if (wanted.length) {
        const { error } = await client.from("app_data")
          .upsert(wanted, { onConflict: "owner_id,collection,id" });
        if (error) throw Error(error.message || "No se pudieron restaurar los registros.");
      }

      const wantedKeys = new Set(wanted.map(row => row.collection + "/" + row.id));
      const obsolete = (current || []).filter(row => !wantedKeys.has(row.collection + "/" + row.id));
      for (const row of obsolete) {
        const { error } = await client.from("app_data")
          .delete()
          .eq("owner_id", user.id)
          .eq("collection", row.collection)
          .eq("id", row.id);
        if (error) throw Error(error.message || "No se pudo retirar un registro anterior al respaldo.");
      }
      return;
    }
    throw Error("Operación de base de datos no reconocida.");
  }

  async function request(operation) {
    const user = await sessionUser();
    await writeOperation(operation, user);

    if (!operation || operation.action === "restore") {
      await readSnapshot(user);
    } else if (operation.action === "set") {
      snapshot[operation.collection][operation.id] = operation.value;
      emit();
    } else if (operation.action === "delete") {
      delete snapshot[operation.collection][operation.id];
      emit();
    }
    return snapshot;
  }

  const schedule = operation => {
    const next = queue.then(() => request(operation));
    queue = next.catch(() => {});
    return next;
  };

  await schedule();

  async function mutate(operation) {
    if (pending) throw Error("Espera a que termine el guardado anterior.");
    pending = true;
    try {
      await schedule(operation);
    } finally {
      pending = false;
    }
  }

  function refresh() {
    if (pending) return Promise.resolve(snapshot);
    if (!refreshPromise) {
      refreshPromise = schedule().finally(() => {
        refreshPromise = null;
      });
    }
    return refreshPromise;
  }

  return {
    collection: name => {
      assertCollection(name);
      return {
        onSnapshot(callback) {
          const listener = {
            fire: () => callback({
              docs: Object.entries(snapshot[name] || {}).map(([id, data]) => ({
                id,
                data: () => data,
              })),
            }),
          };
          listeners.push(listener);
          listener.fire();
          return () => {
            const index = listeners.indexOf(listener);
            if (index >= 0) listeners.splice(index, 1);
          };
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
        update: value => mutate({
          action: "set",
          collection,
          id,
          value: { ...(snapshot[collection]?.[id] || {}), ...value },
        }),
        delete: () => mutate({ action: "delete", collection, id }),
        onSnapshot(callback) {
          const listener = {
            fire: () => {
              const value = snapshot[collection]?.[id];
              callback({ exists: !!value, data: () => value });
            },
          };
          listeners.push(listener);
          listener.fire();
          return () => {
            const index = listeners.indexOf(listener);
            if (index >= 0) listeners.splice(index, 1);
          };
        },
      };
    },
    refresh,
    async export() {
      await refresh();
      return JSON.stringify(snapshot);
    },
    async import(text) {
      let value;
      try { value = JSON.parse(text); }
      catch { throw Error("El archivo de respaldo no contiene JSON válido."); }
      await mutate({ action: "restore", value });
    },
  };
}
