// Exclusión mutua entre escrituras, sincronización y restauraciones por cuenta.
globalThis.NucleoWriteLock = Object.freeze({
  run(user, action, required = false, failIfBusy = false) {
    const locks = navigator.locks;
    if (!locks?.request) {
      if (required) {
        const error = Error("Este navegador no permite garantizar una restauración segura entre pestañas. Abre NÚCLEO en un navegador actualizado e inténtalo de nuevo.");
        error.code = "LOCK_UNAVAILABLE";
        throw error;
      }
      return action();
    }
    return locks.request(
      `nucleo-app-data:${user.id}`,
      { mode: "exclusive", ...(failIfBusy ? { ifAvailable: true } : {}) },
      lock => {
        if (!lock) {
          const error = Error("Otra pestaña está guardando o restaurando datos. Espera unos segundos y vuelve a intentarlo.");
          error.code = "LOCK_BUSY";
          throw error;
        }
        return action();
      }
    );
  },
});
