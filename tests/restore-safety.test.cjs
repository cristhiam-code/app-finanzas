const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const { webcrypto } = require("node:crypto");
const { TextEncoder } = require("node:util");

const root = path.join(__dirname, "..");
const uuid = "00000000-0000-4000-8000-000000000001";

function snapshot(withCredits = false) {
  const value = {
    debts: { debt1: { name: "private debt" } },
    payments: { payment1: { amount: 100 } },
    incomes: { income1: { source: "private source", gross: 300 } },
    expenses: {},
    settings: { goal: { value: 500 } },
  };
  if (withCredits) {
    value.credits = {
      contracts: [{ id: uuid }],
      installments: [],
      transactions: [],
      allocations: [],
      reversals: [],
      deletions: [],
      edits: [],
    };
  }
  return value;
}

function loadSupport(context = {}) {
  const sandbox = { crypto: webcrypto, ...context };
  vm.createContext(sandbox);
  vm.runInContext(
    fs.readFileSync(path.join(root, "js/features/restore-support.js"), "utf8"),
    sandbox,
  );
  return sandbox;
}

function lockContext(locks) {
  const sandbox = { navigator: { locks } };
  vm.createContext(sandbox);
  vm.runInContext(
    fs.readFileSync(path.join(root, "js/data/write-lock.js"), "utf8"),
    sandbox,
  );
  return sandbox;
}

function makeDatabase({ initial = snapshot(), restoreError = null, online = true } = {}) {
  let remote = structuredClone(initial);
  let queueCount = 0;
  let lockHeld = false;
  let writeGate = null;
  const rpcCalls = [];
  const storage = new Map();
  const cacheWriteLockStates = [];
  const offlineSnapshots = new Map([["test-user", { snapshot: structuredClone(initial) }]]);
  const locks = {
    async request(name, options, callback) {
      if (lockHeld && options.ifAvailable) return callback(null);
      if (lockHeld) throw Error("Unexpected queued lock request in test.");
      lockHeld = true;
      try { return await callback({ name }); }
      finally { lockHeld = false; }
    },
  };
  const offline = {
    async countQueue() { return queueCount; },
    async listQueue() { return []; },
    async saveSnapshot(userId, value) {
      cacheWriteLockStates.push(lockHeld);
      offlineSnapshots.set(userId, { snapshot: structuredClone(value) });
    },
    async getSnapshot(userId) { return offlineSnapshots.get(userId) || null; },
    async removeQueue() {},
    async clearUserDataIfQueueEmpty(userId) {
      if (queueCount > 0) return { cleared: false, pending: queueCount };
      const cached = offlineSnapshots.get(userId);
      offlineSnapshots.delete(userId);
      return { cleared: true, pending: 0, snapshot: cached?.snapshot };
    },
  };
  const client = {
    auth: {
      async getSession() {
        return { data: { session: { user: { id: "test-user", email: "private@example.test" } } }, error: null };
      },
    },
    from(table) {
      if (table === "app_data") {
        return {
          async upsert(record) {
            if (writeGate) await writeGate();
            remote[record.collection] ||= {};
            remote[record.collection][record.id] = structuredClone(record.data);
            return { error: null };
          },
          select() {
            return {
              eq() {
                const rows = Object.entries(remote)
                  .filter(([collection]) => ["debts", "payments", "incomes", "expenses", "settings"].includes(collection))
                  .flatMap(([collection, records]) => Object.entries(records).map(([id, data]) => ({ collection, id, data })));
                const query = {
                  order() { return query; },
                  async range(from, to) { return { data: rows.slice(from, to + 1), error: null, count: rows.length }; },
                };
                return query;
              },
            };
          },
        };
      }
      return {
        select() {
          return {
            eq() {
              return {
                order() {
                  return {
                    async range() { return { data: [], error: null }; },
                  };
                },
              };
            },
          };
        },
      };
    },
    async rpc(name, args) {
      rpcCalls.push({ name, args });
      if (name === "export_user_snapshot") return { data: structuredClone(remote), error: null };
      if (name === "restore_user_snapshot") {
        if (restoreError) return { data: null, error: restoreError };
        const preservedCredits = args.p_snapshot.credits ? null : remote.credits;
        remote = structuredClone(args.p_snapshot);
        if (preservedCredits) remote.credits = preservedCredits;
        return { data: null, error: null };
      }
      throw Error(`Unexpected RPC ${name}`);
    },
  };
  const context = {
    console,
    crypto: webcrypto,
    TextEncoder,
    navigator: { onLine: online, locks },
    window: { supabase: { createClient: () => client }, NucleoOffline: offline, indexedDB: {} },
    NucleoOffline: offline,
    localStorage: {
      getItem(key) { return storage.has(key) ? storage.get(key) : null; },
      setItem(key, value) { storage.set(key, String(value)); },
    },
    S: { offlinePending: 0, warn: "", err: "", email: "", profileName: "" },
    SUPA_URL: "https://example.supabase.co",
    SUPA_KEY: "test-publishable-key-long-enough",
    CreditModule: { normalizeData() {} },
    scheduleRender() {},
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(root, "js/data/write-lock.js"), "utf8"), context);
  vm.runInContext(fs.readFileSync(path.join(root, "js/data/session-cleanup.js"), "utf8"), context);
  vm.runInContext(fs.readFileSync(path.join(root, "js/features/restore-support.js"), "utf8"), context);
  vm.runInContext(fs.readFileSync(path.join(root, "js/data/supabase.js"), "utf8"), context);

  return (async () => {
    const db = await vm.runInContext("supaDb()", context);
    return {
      db,
      rpcCalls,
      getRemote: () => structuredClone(remote),
      setQueueCount: count => { queueCount = count; },
      setWriteGate: gate => { writeGate = gate; },
      setLocks: value => { context.navigator.locks = value; },
      lockState: () => lockHeld,
      getCacheWriteLockStates: () => cacheWriteLockStates.slice(),
      hasCachedSnapshot: userId => offlineSnapshots.has(userId),
      getStorageKeys: () => [...storage.keys()],
      context,
    };
  })();
}

test("offline startup protects local snapshot persistence with the account Web Lock", async () => {
  const database = await makeDatabase({ online: false });

  assert.deepEqual(database.getCacheWriteLockStates(), [true]);
});

test("validates complete backups with and without credits", () => {
  const { BackupRestore } = loadSupport();
  assert.deepEqual(
    JSON.parse(JSON.stringify(BackupRestore.parse(JSON.stringify(snapshot())))),
    snapshot(),
  );
  assert.equal(BackupRestore.parse(JSON.stringify(snapshot(true))).credits.contracts.length, 1);
});

test("rejects damaged JSON, incomplete collections, and malformed records", () => {
  const { BackupRestore } = loadSupport();
  assert.throws(() => BackupRestore.parse("{"), error => error.restoreReason === "invalid_json");
  const incomplete = snapshot();
  delete incomplete.settings;
  assert.throws(() => BackupRestore.validate(incomplete), error => error.restoreReason === "incomplete_backup");
  const malformed = snapshot();
  malformed.expenses = { expense1: [] };
  assert.throws(() => BackupRestore.validate(malformed), error => error.restoreReason === "invalid_record");
});

test("validates credit collection shapes and credit record identifiers", () => {
  const { BackupRestore } = loadSupport();
  const malformed = snapshot(true);
  malformed.credits.transactions = [{}];
  assert.throws(() => BackupRestore.validate(malformed), error => error.restoreReason === "invalid_record");
  const incomplete = snapshot(true);
  delete incomplete.credits.allocations;
  assert.throws(() => BackupRestore.validate(incomplete), error => error.restoreReason === "invalid_credits");
});

test("preview counts are aggregate-only and legacy backups mark credits as retained", () => {
  const { BackupRestore } = loadSupport();
  const summary = BackupRestore.summary(snapshot());
  assert.deepEqual(
    JSON.parse(JSON.stringify(summary)),
    { income: 1, expenses: 0, debts: 1, payments: 1, credits: null, settings: 1, movements: 2, total: 4 },
  );
  assert.equal(BackupRestore.summary(snapshot(true)).credits, 1);
  assert.doesNotMatch(JSON.stringify(summary), /private debt|private source/);
});

test("history records contain only approved aggregate metadata", () => {
  const { BackupRestore } = loadSupport();
  const entry = BackupRestore.historyEntry({
    result: "in_progress",
    reason: "Restauración confirmada y en curso.",
    backupType: "con créditos",
    sections: ["incomes", "credits", "incomes"],
    restoredItemCount: 4,
  }, new Date(2026, 11, 2, 9, 8, 7));
  assert.deepEqual(Object.keys(entry).sort(), ["backupType", "date", "id", "reason", "restoredItemCount", "result", "sections", "time"]);
  assert.equal(entry.date, "2026-12-02");
  assert.equal(entry.time, "09:08:07");
  assert.deepEqual(JSON.parse(JSON.stringify(entry.sections)), ["incomes", "credits"]);
  assert.equal(BackupRestore.validateHistoryEntry(entry), true);
});

test("required Web Locks reject unsupported browsers and concurrent restores", async () => {
  const unsupported = lockContext(undefined);
  assert.throws(
    () => unsupported.NucleoWriteLock.run({ id: "u" }, async () => {}, true, true),
    error => error.code === "LOCK_UNAVAILABLE",
  );

  let locked = false;
  let release;
  let entered;
  const enteredPromise = new Promise(resolve => { entered = resolve; });
  const gate = new Promise(resolve => { release = resolve; });
  const context = lockContext({
    async request(name, options, callback) {
      if (locked && options.ifAvailable) return callback(null);
      locked = true;
      try { return await callback({ name }); }
      finally { locked = false; }
    },
  });
  const first = context.NucleoWriteLock.run({ id: "same-user" }, async () => {
    entered();
    await gate;
  }, true, true);
  await enteredPromise;
  await assert.rejects(
    context.NucleoWriteLock.run({ id: "same-user" }, async () => {}, true, true),
    error => error.code === "LOCK_BUSY",
  );
  release();
  await first;
  assert.equal(locked, false);
});

test("safe sign-out waits for an in-flight write and holds the shared lock through auth sign-out", async () => {
  const database = await makeDatabase();
  let releaseWrite;
  let notifyWriteStarted;
  const writeStarted = new Promise(resolve => { notifyWriteStarted = resolve; });
  const writeGate = new Promise(resolve => { releaseWrite = resolve; });
  database.setWriteGate(async () => {
    notifyWriteStarted();
    await writeGate;
  });

  const write = database.db.doc("incomes/new").set({ gross: 250 });
  await writeStarted;
  let signedOut = false;
  const signOut = database.db.signOutSafely(async () => {
    assert.equal(database.lockState(), true);
    signedOut = true;
  });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(signedOut, false);
  releaseWrite();
  await write;
  await signOut;

  assert.equal(signedOut, true);
  assert.equal(database.lockState(), false);
  assert.equal(database.hasCachedSnapshot("test-user"), false);
});

test("safe sign-out preserves cache and refuses when offline movements are pending", async () => {
  const database = await makeDatabase();
  database.setQueueCount(1);
  let signedOut = false;
  await assert.rejects(
    database.db.signOutSafely(async () => { signedOut = true; }),
    error => error.code === "OFFLINE_PENDING" && error.pending === 1,
  );
  assert.equal(signedOut, false);
  assert.equal(database.hasCachedSnapshot("test-user"), true);
});

test("safe restore refuses pending offline movements before exporting or calling the RPC", async () => {
  const database = await makeDatabase();
  database.setQueueCount(1);
  let previewCalled = false;
  await assert.rejects(
    database.db.restoreSafely(snapshot(), async () => { previewCalled = true; return true; }),
    error => error.restoreReason === "pending_movements",
  );
  assert.equal(previewCalled, false);
  assert.equal(database.rpcCalls.some(call => call.name === "restore_user_snapshot"), false);
});

test("the Web Lock remains held through preview and blocks concurrent writes", async () => {
  const database = await makeDatabase();
  const incoming = snapshot();
  incoming.incomes = {};
  const result = await database.db.restoreSafely(incoming, async ({ currentSnapshot }) => {
    assert.equal(database.lockState(), true);
    assert.equal(currentSnapshot.incomes.income1.source, "private source");
    await assert.rejects(
      database.db.doc("incomes/new").set({ gross: 10 }),
      error => error.code === "LOCK_BUSY",
    );
    return true;
  });
  assert.equal(result.restored, true);
  assert.equal(database.getRemote().incomes.income1, undefined);
  assert.equal(database.getRemote().incomes.new, undefined);
  assert.equal(database.rpcCalls.filter(call => call.name === "restore_user_snapshot").length, 1);
  assert.equal(database.lockState(), false);
});

test("restoring a legacy backup without credits preserves current credit records", async () => {
  const database = await makeDatabase({ initial: snapshot(true) });
  const currentCredits = database.getRemote().credits;
  await database.db.restoreSafely(snapshot(), async () => true);
  assert.deepEqual(database.getRemote().credits, currentCredits);
  const restoreCall = database.rpcCalls.find(call => call.name === "restore_user_snapshot");
  assert.equal(Object.prototype.hasOwnProperty.call(restoreCall.args.p_snapshot, "credits"), false);
});

test("an RPC failure leaves remote and in-memory records unchanged", async () => {
  const database = await makeDatabase({
    restoreError: { code: "23514", message: "The snapshot was rejected." },
  });
  const before = database.getRemote();
  const beforeIncome = [];
  database.db.collection("incomes").onSnapshot(snapshot => {
    beforeIncome.push(snapshot.docs.map(doc => doc.data()));
  });
  await assert.rejects(
    database.db.restoreSafely(snapshot(true), async () => true),
    /The snapshot was rejected/,
  );
  assert.deepEqual(database.getRemote(), before);
  assert.deepEqual(JSON.parse(JSON.stringify(beforeIncome.at(-1))), [{ source: "private source", gross: 300 }]);
  assert.equal(database.lockState(), false);
});

test("restore history is account-scoped and stores only validated fields", async () => {
  const database = await makeDatabase();
  const { BackupRestore } = database.context;
  const entry = BackupRestore.historyEntry({
    result: "in_progress",
    reason: "Restauración confirmada y en curso.",
    backupType: "antiguo, sin créditos",
    sections: ["debts", "payments", "incomes", "expenses", "settings"],
    restoredItemCount: 4,
  });
  await database.db.beginRestoreHistory(entry);
  await database.db.finishRestoreHistory(entry.id, "failed", "La RPC rechazó la restauración.");
  const history = await database.db.listRestoreHistory();
  assert.equal(history.length, 1);
  assert.equal(history[0].result, "failed");
  assert.deepEqual(Object.keys(history[0]).sort(), ["backupType", "date", "id", "reason", "restoredItemCount", "result", "sections", "time"]);
  assert.equal(JSON.stringify(history[0]).includes("private@example.test"), false);
  assert.equal(database.getStorageKeys().every(key => !key.includes("test-user")), true);
});

test("a failed automatic backup download prevents restore and records only a generic reason", async () => {
  const input = { files: [], click() {} };
  const alerts = [];
  const history = [];
  let restoreFlowCalled = false;
  let commitAllowed = false;
  const context = {
    crypto: webcrypto,
    navigator: { onLine: true },
    document: {
      createElement(tag) {
        if (tag === "input") return input;
        if (tag === "a") return { click() { throw Error("filename must never be logged"); } };
        throw Error(`Unexpected element ${tag}`);
      },
    },
    URL: { createObjectURL: () => "blob:test", revokeObjectURL() {} },
    Blob,
    setTimeout() {},
    A: {},
    S: {
      db: {
        async restoreSafely(incoming, beforeCommit) {
          restoreFlowCalled = true;
          const confirmed = await beforeCommit({ currentSnapshot: snapshot(true) });
          commitAllowed = confirmed;
          return { restored: confirmed, cancelled: !confirmed };
        },
        async appendRestoreHistory(entry) { history.push(entry); },
      },
    },
    alert(message) { alerts.push(message); },
    BackupRestore: null,
    ls() {},
    render() {},
    today: () => "2026-12-02",
    $() { throw Error("Preview should not open after a failed download."); },
    openModal() {},
    closeModal() {},
    closeForm() {},
    esc: value => String(value),
    console,
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(root, "js/features/restore-support.js"), "utf8"), context);
  vm.runInContext(fs.readFileSync(path.join(root, "js/features/data-transfer.js"), "utf8"), context);
  context.A.rs();
  input.files = [{ name: "backup.json", async text() { return JSON.stringify(snapshot()); } }];
  await input.onchange();

  assert.equal(restoreFlowCalled, true);
  assert.equal(commitAllowed, false);
  assert.equal(history.length, 1);
  assert.equal(history[0].result, "failed");
  assert.match(history[0].reason, /descarga/i);
  assert.doesNotMatch(JSON.stringify(history[0]), /filename must never be logged/);
  assert.match(alerts[0], /No se pudo iniciar la descarga/);
});

async function runInteractiveRestore(restoreFails) {
  const input = { files: [], click() {} };
  const formNode = {
    classList: { add() {}, remove() {} },
    dataset: {},
    querySelectorAll() { return []; },
    addEventListener() {},
    removeEventListener() {},
    querySelector() { return confirmButton; },
  };
  const modal = { addEventListener() {}, removeEventListener() {} };
  const alerts = [];
  const history = [];
  let confirmButton;
  const context = {
    crypto: webcrypto,
    navigator: { onLine: true },
    document: {
      createElement(tag) {
        if (tag === "input") return input;
        if (tag === "a") return { click() {} };
        throw Error(`Unexpected element ${tag}`);
      },
    },
    URL: { createObjectURL: () => "blob:test", revokeObjectURL() {} },
    Blob,
    setTimeout() {},
    A: {},
    S: {
      db: {
        async restoreSafely(incoming, beforeCommit) {
          if (!await beforeCommit({ currentSnapshot: snapshot(true) })) return { cancelled: true };
          if (restoreFails) throw Error("The failure mentioned private@example.test.");
          return { restored: true, cancelled: false };
        },
        async beginRestoreHistory(entry) { history.push(entry); },
        async finishRestoreHistory(id, result, reason) {
          const entry = history.find(item => item.id === id);
          Object.assign(entry, { result, reason });
        },
        async appendRestoreHistory(entry) { history.push(entry); },
      },
    },
    alert(message) { alerts.push(message); },
    ls() {},
    render() {},
    today: () => "2026-12-02",
    $: id => id === "f" ? formNode : id === "m" ? modal : null,
    openModal() {
      confirmButton = { onclick: null };
    },
    closeModal() {},
    closeForm() {},
    esc: value => String(value),
    console,
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(root, "js/features/restore-support.js"), "utf8"), context);
  vm.runInContext(fs.readFileSync(path.join(root, "js/features/data-transfer.js"), "utf8"), context);
  context.A.rs();
  input.files = [{ name: "backup.json", async text() { return JSON.stringify(snapshot()); } }];
  const operation = input.onchange();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(typeof confirmButton.onclick, "function");
  confirmButton.onclick();
  await operation;
  return { history, alerts };
}

test("confirmed restoration records a successful aggregate-only result", async () => {
  const { history, alerts } = await runInteractiveRestore(false);
  assert.equal(history.length, 1);
  assert.equal(history[0].result, "success");
  assert.equal(history[0].restoredItemCount, 4);
  assert.deepEqual(JSON.parse(JSON.stringify(history[0].sections)), ["debts", "payments", "incomes", "expenses", "settings"]);
  assert.doesNotMatch(JSON.stringify(history[0]), /private debt|private source|private@example\.test/);
  assert.match(alerts[0], /Copia restaurada/);
});

test("failed restoration updates its in-progress history with a generic reason", async () => {
  const { history, alerts } = await runInteractiveRestore(true);
  assert.equal(history.length, 1);
  assert.equal(history[0].result, "failed");
  assert.match(history[0].reason, /restauración/i);
  assert.doesNotMatch(JSON.stringify(history[0]), /private@example\.test/);
  assert.match(alerts[0], /The failure mentioned private@example\.test/);
});
