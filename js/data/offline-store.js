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
  function clearUserDataIfQueueEmpty(userId) {
    if (typeof userId !== "string" || !userId) {
      return Promise.reject(Error("No se pudo identificar la cuenta para limpiar sus datos offline."));
    }
    return openDb().then(db => new Promise((resolve, reject) => {
      const tx = db.transaction(["snapshots", "queue"], "readwrite");
      const snapshots = tx.objectStore("snapshots");
      const queue = tx.objectStore("queue");
      const countRequest = queue.index("ownerId").count(userId);
      const snapshotRequest = snapshots.get(userId);
      let pendingCount, cachedSnapshot, countReady = false, snapshotReady = false;

      function clearIfSafe() {
        if (!countReady || !snapshotReady || pendingCount > 0) return;
        snapshots.delete(userId);
      }

      countRequest.onsuccess = () => {
        pendingCount = countRequest.result;
        countReady = true;
        clearIfSafe();
      };
      snapshotRequest.onsuccess = () => {
        cachedSnapshot = snapshotRequest.result;
        snapshotReady = true;
        clearIfSafe();
      };
      tx.oncomplete = () => resolve({
        cleared: pendingCount === 0,
        pending: pendingCount,
        snapshot: cachedSnapshot?.snapshot,
      });
      tx.onerror = () => reject(tx.error || Error("No se pudo comprobar el almacenamiento offline."));
      tx.onabort = () => reject(tx.error || Error("No se pudo completar la comprobación offline."));
    }));
  }
  window.NucleoOffline = {
    getSnapshot: userId => transact("snapshots", "readonly", store => store.get(userId)),
    saveSnapshot: (userId, snapshot) => transact("snapshots", "readwrite", store => store.put({ userId, snapshot, savedAt: Date.now() })),
    enqueue: (ownerId, operation) => transact("queue", "readwrite", store => store.add({ ownerId, operation, createdAt: Date.now() })),
    listQueue: ownerId => transact("queue", "readonly", store => store.index("ownerId").getAll(ownerId)),
    removeQueue: id => transact("queue", "readwrite", store => store.delete(id)),
    countQueue: ownerId => transact("queue", "readonly", store => store.index("ownerId").count(ownerId)),
    clearUserDataIfQueueEmpty,
  };
})();