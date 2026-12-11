(function () {
  let queue = Promise.resolve();

  function createConfirm(options = {}) {
    return new Promise(resolve => {
      const {
        title = "¿Estás seguro?",
        message = "",
        confirmText = "Confirmar",
        cancelText = "Cancelar",
        tone = "default"
      } = options;

      const previousFocus = document.activeElement;
      const overlay = document.createElement("div");
      overlay.className = "nucleo-confirm-overlay";
      overlay.dataset.tone = tone === "danger" ? "danger" : "default";

      const dialog = document.createElement("section");
      dialog.className = "nucleo-confirm";
      dialog.setAttribute("role", "alertdialog");
      dialog.setAttribute("aria-modal", "true");

      const heading = document.createElement("h2");
      heading.className = "nucleo-confirm-title";
      heading.id = "nucleo-confirm-title";
      heading.textContent = title;

      const description = document.createElement("p");
      description.className = "nucleo-confirm-message";
      description.id = "nucleo-confirm-message";
      description.textContent = message;

      dialog.setAttribute("aria-labelledby", heading.id);
      if (message) dialog.setAttribute("aria-describedby", description.id);

      const actions = document.createElement("div");
      actions.className = "nucleo-confirm-actions";

      const cancel = document.createElement("button");
      cancel.type = "button";
      cancel.className = "nucleo-confirm-cancel";
      cancel.textContent = cancelText;

      const accept = document.createElement("button");
      accept.type = "button";
      accept.className = "nucleo-confirm-accept";
      accept.textContent = confirmText;

      actions.append(cancel, accept);
      dialog.append(heading);
      if (message) dialog.append(description);
      dialog.append(actions);
      overlay.append(dialog);

      let finished = false;

      function finish(result) {
        if (finished) return;
        finished = true;
        document.removeEventListener("keydown", onKeydown, true);
        overlay.remove();
        if (previousFocus && typeof previousFocus.focus === "function" && previousFocus.isConnected) {
          previousFocus.focus({ preventScroll: true });
        }
        resolve(result);
      }

      function onKeydown(event) {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopImmediatePropagation();
          finish(false);
          return;
        }

        if (event.key === "Tab") {
          event.preventDefault();
          (event.shiftKey ? cancel : accept).focus();
        }
      }

      cancel.addEventListener("click", () => finish(false));
      accept.addEventListener("click", () => finish(true));
      overlay.addEventListener("click", event => {
        if (event.target === overlay) finish(false);
      });

      document.addEventListener("keydown", onKeydown, true);
      document.body.append(overlay);
      cancel.focus({ preventScroll: true });
    });
  }

  globalThis.showConfirm = function (options = {}) {
    const task = () => createConfirm(options);
    const result = queue.then(task, task);
    queue = result.then(() => undefined, () => undefined);
    return result;
  };
})();
