// Pide la aceptación de Términos y Política a las cuentas que no la tengan registrada.
const NucleoConsent = (() => {
  const VERSION = "2026-11-25";

  function show(client) {
    if (document.getElementById("consent-dialog")) return;
    const dialog = document.createElement("dialog");
    dialog.id = "consent-dialog";
    dialog.style.cssText = "max-width:420px;width:calc(100% - 32px);padding:20px;border-radius:16px;border:1px solid var(--bd);background:Canvas;color:CanvasText;line-height:1.5";
    dialog.innerHTML = `<h2>Antes de continuar</h2>
      <p>Lee los <a href="terminos.html" target="_blank" rel="noopener">Términos y Condiciones</a> y la <a href="privacidad.html" target="_blank" rel="noopener">Política de Datos</a>.</p>
      <label style="display:flex;align-items:flex-start;gap:10px;margin:14px 0;cursor:pointer"><input type="checkbox" style="width:18px;height:18px;min-width:18px;margin:2px 0 0;flex-shrink:0;accent-color:#4ea1ff"> <span>He leído y acepto los Términos y autorizo el tratamiento de mis datos.</span></label>
      <p role="alert"></p>
      <button type="button" class="p" data-accept disabled>Aceptar</button>
      <button type="button" data-exit>Cerrar sesión</button>`;
    const check = dialog.querySelector("input");
    const accept = dialog.querySelector("[data-accept]");
    const message = dialog.querySelector('[role="alert"]');
    // No se puede saltar con la tecla Escape.
    dialog.addEventListener("cancel", event => event.preventDefault());
    dialog.addEventListener("close", () => { if (dialog.isConnected) dialog.showModal(); });
    check.onchange = () => { accept.disabled = !check.checked; };
    accept.onclick = async () => {
      accept.disabled = true;
      message.textContent = "";
      const { error } = await client.rpc("record_consent_acceptance", {
        p_terms_version: VERSION,
        p_privacy_version: VERSION,
        p_terms_accepted: check.checked,
        p_treatment_authorized: check.checked,
      });
      if (error) {
        message.textContent = "No se pudo guardar tu aceptación. Inténtalo de nuevo.";
        accept.disabled = false;
        return;
      }
      dialog.remove();
    };
    dialog.querySelector("[data-exit]").onclick = async () => {
      try { await A.out(); }
      catch (error) { message.textContent = error.message; }
    };
    document.body.append(dialog);
    dialog.showModal();
  }

  async function check() {
    try {
      const client = await supaClient();
      const { data, error } = await client.from("consent_acceptances").select("id")
        .eq("terms_version", VERSION).eq("privacy_version", VERSION).limit(1);
      // Sin conexión o con error no se bloquea la app; se revisa en el próximo arranque.
      if (error) throw error;
      if (!data.length) show(client);
    } catch (error) {
      console.warn("No se pudo comprobar la aceptación:", error);
    }
  }

  return { check };
})();
