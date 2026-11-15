// SUPABASE: acceso directo y autenticado a public.app_data.
// Cada operación queda limitada al usuario de la sesión y protegida por RLS.
let _sbClient = null;
const SUPA_COLLECTIONS = ["debts", "payments", "incomes", "expenses", "settings"];

function loadSupaLib() {
  return new Promise((res, rej) => {
    if (window.supabase) return res(window.supabase);
    const s = document.createElement("script");
    s.src = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.117.2";
    s.onload = () =>
      window.supabase ? res(window.supabase) : rej(Error("La librería de Supabase no cargó."));
    s.onerror = () => rej(Error("Sin internet para cargar Supabase."));
    document.head.appendChild(s);
  });
}

async function supaClient() {
  if (!SUPA_URL.startsWith("https://") || SUPA_KEY.length < 20)
    throw Error("Falta configurar SUPA_URL o SUPA_KEY en js/config.js.");
  if (!_sbClient) {
    const lib = await loadSupaLib();
    _sbClient = lib.createClient(SUPA_URL, SUPA_KEY);
  }
  return _sbClient;
}

async function supaDb() {
  const client = await supaClient();
  let snapshot = Object.fromEntries(SUPA_COLLECTIONS.map(name => [name, {}]));
  let pending = false;
  const listeners = [];
  let queue = Promise.resolve();

  const assertCollection = name => {
    if (!SUPA_COLLECTIONS.includes(name)) throw Error("Colección no permitida.");
  };

  async function sessionUser() {
    const { data, error } = await client.auth.getSession();
    if (error) throw error;
    const session = data.session;
    if (!session?.user?.id) throw Error("Tu sesión venció. Vuelve a iniciar sesión.");
    S.email = session.user.email || "";
    return session.user;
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
      }, { onConflict: "collection,id" });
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

      // La restauración solo modifica filas del usuario autenticado.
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
          wanted.push({ collection, id, data: value, owner_id: user.id });
        }
      }

      if (wanted.length) {
        const { error } = await client.from("app_data")
          .upsert(wanted, { onConflict: "collection,id" });
        if (error) throw Error(error.message || "No se pudieron restaurar los registros.");
      }

      const wantedKeys = new Set(wanted.map(row => row.collection + "/" + row.id));
      for (const row of current || []) {
        if (!wantedKeys.has(row.collection + "/" + row.id)) {
          const { error } = await client.from("app_data")
            .delete()
            .eq("owner_id", user.id)
            .eq("collection", row.collection)
            .eq("id", row.id);
          if (error) throw Error(error.message || "No se pudo retirar un registro anterior al respaldo.");
        }
      }
      return;
    }
    throw Error("Operación de base de datos no reconocida.");
  }

  async function request(operation) {
    const user = await sessionUser();
    await writeOperation(operation, user);
    await readSnapshot(user);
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
    refresh: () => pending ? Promise.resolve() : schedule(),
    async export() {
      await schedule();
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
