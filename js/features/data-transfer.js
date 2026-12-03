// COPIAS DE DATOS: exportación y restauración protegida de respaldos.
const RESTORE_LABELS = {
  debts: "Deudas",
  payments: "Pagos de deudas",
  incomes: "Ingresos",
  expenses: "Gastos",
  settings: "Ajustes",
  credits: "Créditos",
};

const RESTORE_FAILURE_REASONS = {
  file_read: "No se pudo leer el archivo seleccionado.",
  invalid_file: "El archivo no tiene extensión JSON.",
  invalid_json: "El archivo no contenía JSON válido.",
  invalid_structure: "El respaldo tenía una estructura inválida.",
  incomplete_backup: "Al respaldo le faltaban colecciones requeridas.",
  invalid_record: "El respaldo contenía registros con formato inválido.",
  invalid_credits: "La sección de créditos estaba incompleta o inválida.",
  offline: "No había conexión a internet.",
  pending_movements: "Había movimientos pendientes de sincronizar.",
  LOCK_UNAVAILABLE: "El navegador no pudo garantizar el bloqueo Web Locks.",
  LOCK_BUSY: "Otra pestaña estaba guardando o restaurando datos.",
  current_backup_export_failed: "No se pudo crear el respaldo actual.",
  backup_download_failed: "No se pudo iniciar la descarga del respaldo actual.",
  restore_failed: "La restauración no se pudo completar o confirmar. Verifica el resultado antes de reintentar.",
  restore_in_progress: "Restauración confirmada y en curso.",
};

function restoreReason(error) {
  return RESTORE_FAILURE_REASONS[error?.restoreReason || error?.code] ||
    RESTORE_FAILURE_REASONS.restore_failed;
}

function backupType(snapshot) {
  if (!snapshot) return "no verificado";
  return snapshot.credits ? "con créditos" : "antiguo, sin créditos";
}

function downloadBackup(text, filename) {
  let url;
  try {
    const blob = new Blob([text], { type: "application/json" });
    url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
  } catch (error) {
    if (url) URL.revokeObjectURL(url);
    const wrapped = Error("No se pudo iniciar la descarga del respaldo. No se restauró ningún dato.");
    wrapped.restoreReason = "backup_download_failed";
    wrapped.cause = error;
    throw wrapped;
  }
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function markBackupDownloaded() {
  ls("cd_bk", String(Date.now()));
  render();
}

A.bk = async () => {
  const text = await S.db.export();
  downloadBackup(text, "nucleo-backup-" + today() + ".json");
  markBackupDownloaded();
};

function restorePreviewRows(summary, isCurrent) {
  const values = [
    ["Ingresos", summary.income],
    ["Gastos", summary.expenses],
    ["Deudas", summary.debts],
    ["Pagos de deudas", summary.payments],
    ["Créditos", summary.credits],
    ["Ajustes", summary.settings],
    ["Movimientos agregados", summary.movements],
    ["Elementos incluidos", summary.total],
  ];
  return values.map(([label, count]) => {
    let value = count === null
      ? isCurrent ? "No disponibles en el respaldo actual" : "No incluidos; se conservarán los actuales"
      : `${count} registro${count === 1 ? "" : "s"}`;
    return `<div class="restore-preview-row"><span>${label}</span><strong>${value}</strong></div>`;
  }).join("");
}

function showRestorePreview(currentSnapshot, incoming, incomingSummary) {
  return new Promise(resolve => {
    const formNode = $("f"), modal = $("m");
    let settled = false;
    formNode.classList.remove("settings-panel", "help-panel", "category-panel", "report-panel");
    formNode.classList.add("restore-preview-panel");
    formNode.dataset.dirty = "0";
    formNode.onsubmit = event => {
      event.preventDefault();
      finish(false);
    };
    formNode.onclick = null;
    formNode.oninput = null;
    formNode.innerHTML = `
      <header class="settings-head">
        <div><span class="settings-kicker">REVISIÓN DE RESPALDO</span><h2>Vista previa de restauración</h2><p>Se muestran cantidades agregadas; no se presentan datos personales ni movimientos individuales.</p></div>
        <button type="button" class="settings-close" data-restore-cancel aria-label="Cancelar restauración">×</button>
      </header>
      <div class="restore-preview-grid">
        <section class="restore-preview-card" aria-label="Datos actuales">
          <h3>Datos actuales</h3>${restorePreviewRows(BackupRestore.summary(currentSnapshot), true)}
        </section>
        <section class="restore-preview-card" aria-label="Datos del respaldo">
          <h3>Datos del respaldo</h3>${restorePreviewRows(incomingSummary, false)}
        </section>
      </div>
      <p class="restore-preview-note">Tipo: <strong>${esc(backupType(incoming))}</strong>. Secciones incluidas: <strong>${Object.keys(incoming).map(key => esc(RESTORE_LABELS[key])).join(", ")}</strong>.</p>
      <p class="restore-preview-note">La restauración reemplaza las secciones incluidas. Si el respaldo antiguo no incluye créditos, los créditos actuales se conservarán. El respaldo actual ya se descargó; verifica el archivo antes de continuar.</p>
      <div class="form-actions restore-preview-actions">
        <button type="button" data-restore-cancel>Cancelar</button>
        <button type="button" class="p" data-restore-confirm>Restaurar datos</button>
      </div>`;
    openModal();

    function finish(confirmed) {
      if (settled) return;
      settled = true;
      modal.removeEventListener("click", onModalClick);
      formNode.removeEventListener("keydown", onKeyDown);
      closeModal(true);
      formNode.dataset.dirty = "0";
      resolve(confirmed);
    }
    function onModalClick(event) {
      if (event.target === modal) finish(false);
    }
    function onKeyDown(event) {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        finish(false);
      }
    }
    modal.addEventListener("click", onModalClick);
    formNode.addEventListener("keydown", onKeyDown);
    formNode.querySelectorAll("[data-restore-cancel]").forEach(button => {
      button.onclick = () => finish(false);
    });
    formNode.querySelector("[data-restore-confirm]").onclick = () => finish(true);
  });
}

async function saveRestoreFailure(error, snapshot) {
  const entry = BackupRestore.historyEntry({
    result: "failed",
    reason: restoreReason(error),
    backupType: backupType(snapshot),
    sections: snapshot ? Object.keys(snapshot) : [],
    restoredItemCount: snapshot ? BackupRestore.countRecords(snapshot) : 0,
  });
  await S.db.appendRestoreHistory(entry);
}

A.rs = () => {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ".json,application/json";
  input.onchange = async () => {
    const file = input.files?.[0];
    if (!file) return;

    let incoming = null;
    let historyId = "";
    try {
      if (!/\.json$/i.test(file.name || "")) {
        const error = Error("Selecciona un archivo con extensión .json.");
        error.restoreReason = "invalid_file";
        throw error;
      }
      let text;
      try { text = await file.text(); }
      catch {
        const error = Error("No se pudo leer el archivo seleccionado.");
        error.restoreReason = "file_read";
        throw error;
      }
      incoming = BackupRestore.parse(text);
      if (!navigator.onLine) {
        const error = Error("Para restaurar una copia necesitas conexión a internet.");
        error.restoreReason = "offline";
        throw error;
      }

      const incomingSummary = BackupRestore.summary(incoming);
      const result = await S.db.restoreSafely(incoming, async ({ currentSnapshot }) => {
        let currentText;
        try { currentText = JSON.stringify(currentSnapshot); }
        catch {
          const error = Error("No se pudo preparar el respaldo actual. No se restauró ningún dato.");
          error.restoreReason = "current_backup_export_failed";
          throw error;
        }
        downloadBackup(currentText, "nucleo-backup-previo-" + today() + ".json");
        markBackupDownloaded();

        const confirmed = await showRestorePreview(currentSnapshot, incoming, incomingSummary);
        if (!confirmed) return false;

        const entry = BackupRestore.historyEntry({
          result: "in_progress",
          reason: RESTORE_FAILURE_REASONS.restore_in_progress,
          backupType: backupType(incoming),
          sections: Object.keys(incoming),
          restoredItemCount: incomingSummary.total,
        });
        await S.db.beginRestoreHistory(entry);
        historyId = entry.id;
        return true;
      });
      if (result.cancelled) return;

      try {
        await S.db.finishRestoreHistory(historyId, "success", "Restauración completada.");
      } catch (historyError) {
        alert(`Los datos se restauraron, pero el historial no pudo actualizarse. No vuelvas a restaurar por este aviso. ${historyError.message}`);
        return;
      }
      alert(result.refreshWarning
        ? `La copia se restauró. ${result.refreshWarning}`
        : "Copia restaurada. NÚCLEO actualizó los datos desde el servidor.");
    } catch (error) {
      let historyError = null;
      try {
        if (historyId) {
          await S.db.finishRestoreHistory(historyId, "failed", restoreReason(error));
        } else {
          await saveRestoreFailure(error, incoming);
        }
      } catch (recordError) {
        historyError = recordError;
      }
      const historyMessage = historyError
        ? ` Además, no se pudo registrar el resultado en el historial: ${historyError.message}`
        : "";
      alert(`No se pudo restaurar la copia: ${error.message}${historyMessage}`);
    }
  };
  input.click();
};

A.restoreHistory = async () => {
  const entries = await S.db.listRestoreHistory();
  const formNode = $("f");
  formNode.classList.remove("settings-panel", "help-panel", "category-panel", "report-panel", "restore-preview-panel");
  formNode.classList.add("restore-history-panel");
  formNode.dataset.dirty = "0";
  formNode.onsubmit = event => event.preventDefault();
  formNode.onclick = null;
  formNode.oninput = null;
  formNode.innerHTML = `
    <header class="settings-head">
      <div><span class="settings-kicker">DATOS Y RESPALDO</span><h2>Historial de restauraciones</h2><p>Historial local de este navegador y esta cuenta. No incluye nombres de archivos ni movimientos individuales.</p></div>
      <button type="button" class="settings-close" data-history-close aria-label="Cerrar historial">×</button>
    </header>
    <div class="restore-history-list">${entries.length ? entries.map(entry => `
      <article class="restore-history-item">
        <div class="restore-history-heading"><strong>${esc(entry.date)} · ${esc(entry.time)}</strong><span class="tag ${entry.result === "success" ? "g" : entry.result === "failed" ? "r" : ""}">${entry.result === "success" ? "Completada" : entry.result === "failed" ? "Fallida" : "En curso"}</span></div>
        <p>${esc(entry.reason)}</p>
        <small>${esc(entry.backupType)} · ${entry.restoredItemCount} elementos · ${entry.sections.map(section => esc(RESTORE_LABELS[section])).join(", ") || "Sin secciones verificadas"}</small>
        <small class="restore-history-id">ID técnico: ${esc(entry.id)}</small>
      </article>
    `).join("") : '<p class="mu">Todavía no hay restauraciones registradas en este navegador.</p>'}</div>`;
  openModal();
  formNode.querySelector("[data-history-close]").onclick = () => closeForm(true);
};
