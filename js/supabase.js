// SUPABASE: acceso autenticado y datos limitados a la cuenta iniciada.
let _sbClient = null;
function loadSupaLib() {
  return new Promise((res, rej) => {
    if (window.supabase) return res(window.supabase);
    const s = document.createElement("script");
    s.src = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.117.2";
    s.onload = () =>
      window.supabase ? res(window.supabase) : rej(Error("La librería no cargó"));
    s.onerror = () => rej(Error("Sin internet para cargar Supabase"));
    document.head.appendChild(s);
  });
}
async function supaClient() {
  if (!SUPA_URL.startsWith("https://") || SUPA_KEY.length < 20)
    throw Error("Falta configurar SUPA_URL o SUPA_KEY en js/config.js");
  if (!_sbClient) {
    const lib = await loadSupaLib();
    _sbClient = lib.createClient(SUPA_URL, SUPA_KEY);
  }
  return _sbClient;
}
// Los datos viven en Netlify Database; las cuentas existentes conservan su acceso.
async function supaDb() {
  const client = await supaClient();
  let snapshot = {}, revision, pending = false;
  const listeners = [];
  let queue = Promise.resolve();
  const schedule = operation => {
    const next = queue.then(() => request(operation));
    queue = next.catch(() => {});
    return next;
  };
  const emit = () => listeners.forEach(s => s.fire());
  async function request(operation) {
    const { data: { session }, error } = await client.auth.getSession();
    if (error || !session) throw Error('Tu sesión venció. Vuelve a iniciar sesión.');
    S.email = session.user.email || '';
    const result = await fetch('/api/finance', {
      method: operation ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${session.access_token}`, apikey: SUPA_KEY, 'Content-Type': 'application/json' },
      ...(operation ? { body: JSON.stringify({ ...operation, revision }) } : {}),
    });
    const payload = await result.json();
    if (!result.ok) {
      if (result.status === 409) await request();
      throw Error(payload.error || 'No se pudo completar la operación.');
    }
    // Evita reconstruir toda la interfaz cuando el sondeo no trae cambios.
    const nextSnapshot = payload.data || {};
    const changed = JSON.stringify(snapshot) !== JSON.stringify(nextSnapshot);
    snapshot = nextSnapshot;
    revision = payload.revision;
    S.err = '';
    if (changed) emit();
    return payload;
  }
  await request();
  async function mutate(operation) {
    if (pending) throw Error('Espera a que termine el guardado anterior.');
    pending = true;
    try { await schedule(operation); } finally { pending = false; }
  }
  return {
    collection: n => ({
      onSnapshot(cb) {
        const s = { fire: () => cb({ docs: Object.entries(snapshot[n] || {}).map(([id, data]) => ({ id, data: () => data })) }) };
        listeners.push(s); s.fire();
        return () => listeners.splice(listeners.indexOf(s), 1);
      },
      async add(value) {
        const id = crypto.randomUUID();
        await mutate({ action: 'set', collection: n, id, value });
        return { id };
      },
    }),
    doc: path => {
      const [collection, id] = path.split('/');
      return {
        set: value => mutate({ action: 'set', collection, id, value }),
        update: value => mutate({ action: 'set', collection, id, value: { ...(snapshot[collection]?.[id] || {}), ...value } }),
        delete: () => mutate({ action: 'delete', collection, id }),
        onSnapshot(cb) {
          const s = { fire: () => { const value = snapshot[collection]?.[id]; cb({ exists: !!value, data: () => value }); } };
          listeners.push(s); s.fire();
          return () => listeners.splice(listeners.indexOf(s), 1);
        },
      };
    },
    refresh: () => pending ? Promise.resolve() : schedule(),
    async export() { await schedule(); return JSON.stringify(snapshot); },
    async import(text) { await mutate({ action: 'restore', value: JSON.parse(text) }); },
  };
}
