// ALMACENAMIENTO OFFLINE: cache privada por usuario y cola idempotente de movimientos.
(() => {
  const DB_NAME = "nucleo-offline-v1", DB_VERSION = 1;
  let opening;
  function openDb() {
    try { navigator.storage?.persist?.(); } catch {}
    if (!("indexedDB" in window)) return Promise.reject(Error("Este navegador no permite almacenamiento offline."));
    if (!opening) opening = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains("snapshots")) db.createObjectStore("snapshots", { keyPath: "userId" });
        if (!db.objectStoreNames.contains("queue")) {
          const store = db.createObjectStore("queue", { keyPath: "id", autoIncrement: true });
          store.createIndex("ownerId", "ownerId", { unique: false });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || Error("No se pudo abrir el almacenamiento offline."));
      request.onblocked = () => reject(Error("Cierra otras pestañas de NÚCLEO para preparar el almacenamiento offline."));
    }).catch(error => { opening = null; throw error; });
    return opening;
  }
  function transact(name, mode, action) {
    return openDb().then(db => new Promise((resolve, reject) => {
      const tx = db.transaction(name, mode), store = tx.objectStore(name);
      let request;
      try { request = action(store); } catch (error) { reject(error); return; }
      tx.oncomplete = () => resolve(request?.result);
      tx.onerror = () => reject(tx.error || Error("Falló el almacenamiento offline."));
      tx.onabort = () => reject(tx.error || Error("Se canceló el almacenamiento offline."));
    }));
  }
  window.NucleoOffline = {
    getSnapshot: userId => transact("snapshots", "readonly", store => store.get(userId)),
    saveSnapshot: (userId, snapshot) => transact("snapshots", "readwrite", store => store.put({ userId, snapshot, savedAt: Date.now() })),
    enqueue: (ownerId, operation) => transact("queue", "readwrite", store => store.add({ ownerId, operation, createdAt: Date.now() })),
    listQueue: ownerId => transact("queue", "readonly", store => store.index("ownerId").getAll(ownerId)),
    removeQueue: id => transact("queue", "readwrite", store => store.delete(id)),
    countQueue: ownerId => transact("queue", "readonly", store => store.index("ownerId").count(ownerId)),
    clearUserData: async ownerId => {
      if (!ownerId) throw Error("Falta el identificador de la cuenta.");
      await transact("snapshots", "readwrite", store => store.delete(ownerId));
      await transact("queue", "readonly", store => store.index("ownerId").getAllKeys(ownerId)).then(keys =>
        Promise.all(keys.map(id => transact("queue", "readwrite", store => store.delete(id))))
      );
    }
  };
})();