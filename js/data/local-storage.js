// ALMACENAMIENTO: guarda deudas, pagos, gastos e ingresos en el celular
function localDb() {
  const K = "cd_data";
  let D;
  try {
    D = JSON.parse(localStorage.getItem(K));
  } catch (e) {}
  if (!D) D = SEED;
  try {
    navigator.storage &&
      navigator.storage.persist &&
      navigator.storage.persist();
  } catch (e) {}
  const subs = [],
    save = () => {
      try {
        localStorage.setItem(K, JSON.stringify(D));
      } catch (e) {
        alert("No se pudo guardar: libera espacio");
      }
      subs.forEach((f) => f());
    };
  const col = (n) => ({
    onSnapshot(cb) {
      const f = () =>
        cb({
          docs: Object.entries(D[n] || {}).map(([id, v]) => ({
            id,
            data: () => v,
          })),
        });
      subs.push(f);
      f();
      return () => {};
    },
    async add(v) {
      const id = "x" + Date.now() + Math.random().toString(36).slice(2, 6);
      (D[n] = D[n] || {})[id] = v;
      save();
      return { id };
    },
  });
  const doc = (p) => {
    const [n, id] = p.split("/");
    return {
      async set(v) {
        (D[n] = D[n] || {})[id] = v;
        save();
      },
      async update(v) {
        D[n][id] = { ...D[n][id], ...v };
        save();
      },
      async delete() {
        delete D[n][id];
        save();
      },
      onSnapshot(cb) {
        const f = () => {
          const v = (D[n] || {})[id];
          cb({ exists: !!v, data: () => v });
        };
        subs.push(f);
        f();
        return () => {};
      },
    };
  };
  return {
    collection: col,
    doc,
    export: () => JSON.stringify(D),
    import: (t) => {
      const x = JSON.parse(t);
      if (!x.debts) throw Error("x");
      D = x;
      save();
    },
  };
}
