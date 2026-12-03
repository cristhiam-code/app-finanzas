const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.join(__dirname, "..");

function fakeIndexedDB(seed = {}) {
  const snapshots = new Map(Object.entries(seed.snapshots || {}));
  const queue = (seed.queue || []).map(row => ({ ...row }));
  let initialized = false;

  const database = {
    objectStoreNames: { contains: () => initialized },
    createObjectStore(name) {
      if (name === "snapshots") return { createIndex() {} };
      return { createIndex() {} };
    },
    transaction(names) {
      const selected = Array.isArray(names) ? names : [names];
      const tx = { pending: 0, completeScheduled: false };
      const schedule = (operation) => {
        const request = {};
        tx.pending++;
        queueMicrotask(() => {
          try {
            request.result = operation();
            request.onsuccess?.({ target: request });
          } catch (error) {
            request.error = error;
            tx.error = error;
            tx.onerror?.({ target: tx });
          } finally {
            tx.pending--;
            if (tx.pending === 0 && !tx.completeScheduled) {
              tx.completeScheduled = true;
              queueMicrotask(() => tx.oncomplete?.());
            }
          }
        });
        return request;
      };
      tx.objectStore = name => {
        if (!selected.includes(name)) throw Error("Store not part of transaction.");
        if (name === "snapshots") {
          return {
            get: key => schedule(() => snapshots.get(key)),
            delete: key => schedule(() => snapshots.delete(key)),
          };
        }
        return {
          index(indexName) {
            if (indexName !== "ownerId") throw Error("Unexpected index.");
            return {
              count: ownerId => schedule(() => queue.filter(row => row.ownerId === ownerId).length),
            };
          },
        };
      };
      return tx;
    },
  };

  return {
    snapshots,
    queue,
    open() {
      const request = {};
      queueMicrotask(() => {
        request.result = database;
        if (!initialized) {
          request.onupgradeneeded?.();
          initialized = true;
        }
        request.onsuccess?.();
      });
      return request;
    },
  };
}

function loadOfflineStore({ seed, indexedDBAvailable = true } = {}) {
  const idb = fakeIndexedDB(seed);
  const context = {
    navigator: { storage: { persist() {} } },
    window: indexedDBAvailable ? { indexedDB: idb } : {},
    indexedDB: idb,
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(root, "js/data/offline-store.js"), "utf8"), context);
  return { store: context.window.NucleoOffline, idb };
}

function loadSessionCleanup(locks) {
  const context = { navigator: { locks } };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(root, "js/data/write-lock.js"), "utf8"), context);
  vm.runInContext(fs.readFileSync(path.join(root, "js/data/session-cleanup.js"), "utf8"), context);
  return context.NucleoSessionCleanup;
}

const user = { id: "account-a" };
const availableLocks = {
  async request(_name, _options, callback) { return callback({ name: "test-lock" }); },
};

test("offline cleanup keeps the account snapshot and queue when movements are pending", async () => {
  const { store, idb } = loadOfflineStore({
    seed: {
      snapshots: { "account-a": { userId: "account-a", snapshot: { incomes: { item1: {} } } } },
      queue: [{ id: 1, ownerId: "account-a" }],
    },
  });

  const result = await store.clearUserDataIfQueueEmpty(user.id);

  assert.equal(result.cleared, false);
  assert.equal(result.pending, 1);
  assert.ok(idb.snapshots.has("account-a"));
  assert.equal(idb.queue.length, 1);
});

test("offline cleanup removes only the requested account snapshot when its queue is empty", async () => {
  const { store, idb } = loadOfflineStore({
    seed: {
      snapshots: {
        "account-a": { userId: "account-a", snapshot: { incomes: { item1: {} } } },
        "account-b": { userId: "account-b", snapshot: { expenses: { item2: {} } } },
      },
      queue: [{ id: 1, ownerId: "account-b" }],
    },
  });

  const result = await store.clearUserDataIfQueueEmpty(user.id);

  assert.equal(result.cleared, true);
  assert.equal(result.pending, 0);
  assert.deepEqual(result.snapshot, { incomes: { item1: {} } });
  assert.equal(idb.snapshots.has("account-a"), false);
  assert.equal(idb.snapshots.has("account-b"), true);
  assert.equal(idb.queue.length, 1);
});

test("offline cleanup fails explicitly when IndexedDB is unavailable", async () => {
  const { store } = loadOfflineStore({ indexedDBAvailable: false });
  await assert.rejects(
    store.clearUserDataIfQueueEmpty(user.id),
    /no permite almacenamiento offline/i,
  );
});

test("sign out does not run when offline storage is unavailable or cannot be checked", async () => {
  const cleanup = loadSessionCleanup(availableLocks);
  let signOutCalls = 0;
  await assert.rejects(
    cleanup.signOut({ user, offlineStore: null, signOut: async () => { signOutCalls++; } }),
    error => error.code === "OFFLINE_STORAGE_UNAVAILABLE",
  );
  assert.equal(signOutCalls, 0);

  const storageError = Error("IndexedDB unavailable.");
  await assert.rejects(
    cleanup.signOut({
      user,
      offlineStore: { async clearUserDataIfQueueEmpty() { throw storageError; } },
      signOut: async () => { signOutCalls++; },
    }),
    error => error.code === "OFFLINE_STORAGE_UNAVAILABLE" && error.cause === storageError,
  );
  assert.equal(signOutCalls, 0);
});

test("sign out is blocked while pending offline movements exist", async () => {
  const cleanup = loadSessionCleanup(availableLocks);
  let signOutCalls = 0;
  await assert.rejects(
    cleanup.signOut({
      user,
      offlineStore: { async clearUserDataIfQueueEmpty() { return { cleared: false, pending: 2 }; } },
      signOut: async () => { signOutCalls++; },
    }),
    error => error.code === "OFFLINE_PENDING" && error.pending === 2,
  );
  assert.equal(signOutCalls, 0);
});

test("sign out requires the shared Web Lock and refuses a concurrent tab", async () => {
  const noLocks = loadSessionCleanup();
  let signOutCalls = 0;
  await assert.rejects(
    noLocks.signOut({
      user,
      offlineStore: { async clearUserDataIfQueueEmpty() { return { cleared: true }; } },
      signOut: async () => { signOutCalls++; },
    }),
    error => error.code === "LOCK_UNAVAILABLE",
  );

  const busy = loadSessionCleanup({
    async request(_name, _options, callback) { return callback(null); },
  });
  await assert.rejects(
    busy.signOut({
      user,
      offlineStore: { async clearUserDataIfQueueEmpty() { return { cleared: true }; } },
      signOut: async () => { signOutCalls++; },
    }),
    error => error.code === "LOCK_BUSY",
  );
  assert.equal(signOutCalls, 0);
});

test("an auth sign-out failure restores the cleared local snapshot", async () => {
  const cleanup = loadSessionCleanup({
    async request(_name, _options, callback) { return callback({ name: "test-lock" }); },
  });
  const restored = [];
  const signOutError = Error("Auth service unavailable.");
  await assert.rejects(
    cleanup.signOut({
      user,
      offlineStore: {
        async clearUserDataIfQueueEmpty(userId) {
          assert.equal(userId, "account-a");
          return { cleared: true, pending: 0, snapshot: { incomes: { item1: {} } } };
        },
        async saveSnapshot(userId, snapshot) { restored.push({ userId, snapshot }); },
      },
      signOut: async () => { throw signOutError; },
    }),
    error => error === signOutError,
  );
  assert.deepEqual(restored, [{ userId: "account-a", snapshot: { incomes: { item1: {} } } }]);
});
