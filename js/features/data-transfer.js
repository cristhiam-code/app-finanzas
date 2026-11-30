// COPIAS DE DATOS: exportación y restauración protegida de respaldos.
A.bk = async () => {
  const u = URL.createObjectURL(
      new Blob([await S.db.export()], { type: "application/json" }),
    ),
    a = document.createElement("a");
  a.href = u;
  a.download = "nucleo-backup-" + today() + ".json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(u), 60_000);
  ls("cd_bk", String(Date.now()));
  render();
};

A.rs = () => {
  const i = document.createElement("input");
  i.type = "file";
  i.accept = ".json,application/json";
  i.onchange = async () => {
    try {
      const file = i.files?.[0];
      if (!file) return;
      if (!navigator.onLine) {
        throw Error("Para restaurar una copia necesitas conexión a internet.");
      }
      if (!confirm(
        "Restaurar reemplaza los datos incluidos en el archivo. Las copias nuevas incluyen créditos; una copia antigua sin esa sección conserva los créditos actuales, pero se rechazará si falta una deuda tradicional vinculada necesaria para conservar la integridad. Primero se comprobará la sincronización y se descargará un respaldo previo. ¿Continuar?"
      )) return;

      const pendingBeforeRefresh = await S.db.pendingCount();
      if (pendingBeforeRefresh > 0) {
        throw Error("Todavía hay movimientos pendientes de sincronizar. No se restauró nada. Conéctate y vuelve a intentarlo cuando la sincronización termine.");
      }

      try {
        await S.db.refresh();
      } catch (refreshError) {
        const pendingAfterFailure = await S.db.pendingCount();
        if (pendingAfterFailure > 0) {
          throw Error("Todavía hay movimientos pendientes de sincronizar. No se restauró nada. Conéctate y vuelve a intentarlo cuando la sincronización termine.");
        }
        throw refreshError;
      }

      const pendingAfterRefresh = await S.db.pendingCount();
      if (pendingAfterRefresh > 0) {
        throw Error("Todavía hay movimientos pendientes de sincronizar. No se restauró nada. Conéctate y vuelve a intentarlo cuando la sincronización termine.");
      }

      const backupText = await file.text();
      try { JSON.parse(backupText); }
      catch { throw Error("El archivo seleccionado no contiene JSON válido. No se modificó ningún dato."); }

      await A.bk();
      const pendingBeforeImport = await S.db.pendingCount();
      if (pendingBeforeImport > 0) {
        throw Error("Aún hay movimientos pendientes de sincronizar. No se restauró nada.");
      }

      if (!confirm(
        "Se inició la descarga del respaldo actual. Comprueba que el archivo se haya guardado en tu dispositivo. ¿Confirmas que deseas continuar y restaurar el archivo seleccionado?"
      )) return;

      await S.db.import(backupText);
      alert("Copia restaurada. NÚCLEO actualizó los datos desde el servidor.");
    } catch (e) {
      alert(`No se pudo restaurar la copia: ${e.message}`);
    }
  };
  i.click();
};
