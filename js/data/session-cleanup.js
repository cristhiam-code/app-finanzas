globalThis.NucleoSessionCleanup = Object.freeze({
  async signOut({ user, offlineStore, signOut }) {
    if (typeof signOut !== "function") throw Error("No se pudo preparar el cierre de sesión.");
    if (!offlineStore?.clearUserDataIfQueueEmpty) {
      const error = Error("No se pudo comprobar el almacenamiento offline. No se cerró la sesión; actualiza el navegador e inténtalo de nuevo.");
      error.code = "OFFLINE_STORAGE_UNAVAILABLE";
      throw error;
    }

    return NucleoWriteLock.run(user, async () => {
      let cleanup;
      try {
        cleanup = await offlineStore.clearUserDataIfQueueEmpty(user.id);
      } catch (cause) {
        const error = Error("No se pudo comprobar el almacenamiento offline. No se cerró la sesión y tus datos locales se conservaron.");
        error.code = "OFFLINE_STORAGE_UNAVAILABLE";
        error.cause = cause;
        throw error;
      }
      if (!cleanup || cleanup.cleared !== true) {
        const pending = Number(cleanup?.pending || 0);
        const error = Error(
          pending
            ? `No se cerró la sesión: hay ${pending} movimiento(s) offline pendiente(s) de sincronizar. Recupera la conexión, sincroniza y vuelve a intentarlo.`
            : "No se pudo confirmar que el almacenamiento offline estuviera vacío. No se cerró la sesión y tus datos se conservaron."
        );
        error.code = pending ? "OFFLINE_PENDING" : "OFFLINE_CLEANUP_UNVERIFIED";
        error.pending = pending;
        throw error;
      }

      try {
        return await signOut();
      } catch (signOutError) {
        if (cleanup.snapshot === undefined) throw signOutError;
        try {
          await offlineStore.saveSnapshot(user.id, cleanup.snapshot);
        } catch (restoreError) {
          const error = Error("No se pudo cerrar sesión ni recuperar la copia offline; conserva esta pestaña abierta y vuelve a intentarlo.");
          error.code = "OFFLINE_CACHE_RECOVERY_FAILED";
          error.cause = signOutError;
          error.recoveryError = restoreError;
          throw error;
        }
        throw signOutError;
      }
    }, true, true);
  },
});
