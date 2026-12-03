// Validación y resúmenes sin contenido financiero identificable.
globalThis.BackupRestore = (() => {
  const REQUIRED = ["debts", "payments", "incomes", "expenses", "settings"];
  const TOP_LEVEL = [...REQUIRED, "credits"];
  const CREDIT_COLLECTIONS = ["contracts", "installments", "transactions", "allocations"];
  const OPTIONAL_CREDIT_COLLECTIONS = ["reversals", "deletions", "edits"];
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const HISTORY_FIELDS = ["date", "time", "result", "reason", "backupType", "sections", "restoredItemCount", "id"];

  function invalid(code, message) {
    const error = Error(message);
    error.restoreReason = code;
    return error;
  }

  function isRecord(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
  }

  function validate(snapshot) {
    if (!isRecord(snapshot)) throw invalid("invalid_structure", "El respaldo debe contener un objeto JSON.");
    const unexpected = Object.keys(snapshot).filter(key => !TOP_LEVEL.includes(key));
    if (unexpected.length) throw invalid("invalid_structure", "El respaldo contiene secciones no reconocidas.");
    const missing = REQUIRED.filter(key => !Object.prototype.hasOwnProperty.call(snapshot, key));
    if (missing.length) throw invalid("incomplete_backup", "El respaldo está incompleto. Faltan secciones requeridas.");

    for (const collection of REQUIRED) {
      const records = snapshot[collection];
      if (!isRecord(records)) throw invalid("invalid_structure", `La colección ${collection} no tiene un formato válido.`);
      for (const [id, record] of Object.entries(records)) {
        if (!id.trim() || !isRecord(record)) {
          throw invalid("invalid_record", `El respaldo contiene un registro inválido en ${collection}.`);
        }
      }
    }

    if (Object.prototype.hasOwnProperty.call(snapshot, "credits")) {
      const credits = snapshot.credits;
      if (!isRecord(credits)) throw invalid("invalid_credits", "La sección de créditos no tiene un formato válido.");
      const allowed = [...CREDIT_COLLECTIONS, ...OPTIONAL_CREDIT_COLLECTIONS];
      if (Object.keys(credits).some(key => !allowed.includes(key)) ||
          CREDIT_COLLECTIONS.some(key => !Array.isArray(credits[key])) ||
          OPTIONAL_CREDIT_COLLECTIONS.some(key => credits[key] !== undefined && !Array.isArray(credits[key]))) {
        throw invalid("invalid_credits", "La sección de créditos está incompleta o contiene colecciones inválidas.");
      }
      for (const collection of allowed) {
        for (const record of credits[collection] || []) {
          if (!isRecord(record) || typeof record.id !== "string" || !UUID.test(record.id)) {
            throw invalid("invalid_record", `El respaldo contiene un registro de crédito inválido en ${collection}.`);
          }
        }
      }
    }
    return snapshot;
  }

  function parse(text) {
    let value;
    try {
      value = JSON.parse(text);
    } catch {
      throw invalid("invalid_json", "El archivo seleccionado no contiene JSON válido.");
    }
    return validate(value);
  }

  function countRecords(snapshot) {
    return REQUIRED.reduce((total, key) => total + Object.keys(snapshot[key]).length, 0) +
      (snapshot.credits
        ? [...CREDIT_COLLECTIONS, ...OPTIONAL_CREDIT_COLLECTIONS]
          .reduce((total, key) => total + (snapshot.credits[key]?.length || 0), 0)
        : 0);
  }

  function summary(snapshot) {
    validate(snapshot);
    const income = Object.keys(snapshot.incomes).length;
    const expenses = Object.keys(snapshot.expenses).length;
    const debts = Object.keys(snapshot.debts).length;
    const payments = Object.keys(snapshot.payments).length;
    const settings = Object.keys(snapshot.settings).length;
    const creditRecords = snapshot.credits
      ? [...CREDIT_COLLECTIONS, ...OPTIONAL_CREDIT_COLLECTIONS]
        .reduce((total, key) => total + (snapshot.credits[key]?.length || 0), 0)
      : null;
    const creditTransactions = snapshot.credits?.transactions?.length || 0;
    return {
      income,
      expenses,
      debts,
      payments,
      credits: creditRecords,
      settings,
      movements: income + expenses + payments + creditTransactions,
      total: countRecords(snapshot),
    };
  }

  function localDateTime(now = new Date()) {
    const pad = number => String(number).padStart(2, "0");
    return {
      date: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`,
      time: `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`,
    };
  }

  function historyEntry(details, now = new Date()) {
    if (!details || !["in_progress", "success", "failed"].includes(details.result) ||
        typeof details.reason !== "string" || typeof details.backupType !== "string" ||
        !Array.isArray(details.sections) || !Number.isSafeInteger(details.restoredItemCount) ||
        details.restoredItemCount < 0) {
      throw invalid("invalid_history", "No se pudo preparar el registro del historial.");
    }
    const { date, time } = localDateTime(now);
    return {
      date,
      time,
      result: details.result,
      reason: details.reason,
      backupType: details.backupType,
      sections: [...new Set(details.sections)],
      restoredItemCount: details.restoredItemCount,
      id: details.id || crypto.randomUUID(),
    };
  }

  function validateHistoryEntry(entry) {
    return isRecord(entry) &&
      Object.keys(entry).length === HISTORY_FIELDS.length &&
      HISTORY_FIELDS.every(key => Object.prototype.hasOwnProperty.call(entry, key)) &&
      /^\d{4}-\d{2}-\d{2}$/.test(entry.date) &&
      /^\d{2}:\d{2}:\d{2}$/.test(entry.time) &&
      ["in_progress", "success", "failed"].includes(entry.result) &&
      typeof entry.reason === "string" &&
      typeof entry.backupType === "string" &&
      Array.isArray(entry.sections) &&
      entry.sections.every(section => TOP_LEVEL.includes(section)) &&
      Number.isSafeInteger(entry.restoredItemCount) && entry.restoredItemCount >= 0 &&
      typeof entry.id === "string" && UUID.test(entry.id);
  }

  return Object.freeze({ validate, parse, summary, countRecords, historyEntry, validateHistoryEntry });
})();
