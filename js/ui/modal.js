// MODALES Y FORMULARIOS: interacción visual y control de foco.
let returnFocus;
let modalScrollY = 0;
let modalBodyLocked = false;
let closeTimer = null;
function openModal() {
  clearTimeout(closeTimer); closeTimer = null;
  const modal = $("m"), sheet = $("f");
  modal.classList.remove("closing"); sheet.classList.remove("closing"); sheet.style.transform = "";
  if (!modalBodyLocked) {
    modalScrollY = window.scrollY || window.pageYOffset || 0;
    document.body.style.position = "fixed";
    document.body.style.top = `-${modalScrollY}px`;
    document.body.style.left = "0"; document.body.style.right = "0";
    document.body.style.width = "100%"; document.body.style.overflow = "hidden";
    document.documentElement.classList.add("modal-open");
    modalBodyLocked = true;
  }
  modal.classList.add("o");
}
function closeModal(immediate = false) {
  const modal = $("m"), sheet = $("f");
  const done = () => {
    closeTimer = null;
    modal.classList.remove("o", "closing");
    sheet.classList.remove("closing", "dragging", "settings-panel", "help-panel", "category-panel", "report-panel", "profile-panel", "restore-preview-panel", "restore-history-panel");
    sheet.style.transform = "";
    if (!modalBodyLocked) return;
    document.body.style.position = ""; document.body.style.top = "";
    document.body.style.left = ""; document.body.style.right = "";
    document.body.style.width = ""; document.body.style.overflow = "";
    document.documentElement.classList.remove("modal-open");
    modalBodyLocked = false;
    window.scrollTo(0, modalScrollY);
  };
  clearTimeout(closeTimer);
  if (immediate || !modal.classList.contains("o") || matchMedia("(prefers-reduced-motion: reduce)").matches) return done();
  modal.classList.add("closing"); sheet.classList.add("closing");
  closeTimer = setTimeout(done, 200);
}
function closeForm(force = false) {
  const f = $("f");
  if (!force && f.dataset.dirty === "1" && !confirm("Hay cambios sin guardar. ¿Quieres descartarlos?")) return false;
  closeModal();
  f.dataset.dirty = "0";
  returnFocus?.focus({ preventScroll: true });
}
$("m").addEventListener("click", e => {
  if (e.target === $("m")) closeForm();
});
$("f").addEventListener("input", () => { $("f").dataset.dirty = "1"; });
$("f").addEventListener("change", () => { $("f").dataset.dirty = "1"; });
function form(title, fields, ok, successMessage = "Movimiento guardado", submitLabel = "Guardar") {
  const f = $("f");
  f.classList.remove("settings-panel", "help-panel", "category-panel", "report-panel", "restore-preview-panel", "restore-history-panel");
  f.onclick = null;
  f.oninput = null;
  f.dataset.dirty = "0";
  returnFocus = document.activeElement;
  f.innerHTML = `<div class="form-header"><h2 id="form-title">${esc(title)}</h2><button type="button" id="form-close" class="form-close" aria-label="Cerrar formulario" title="Cerrar">×</button></div>` + fields.map(x =>
    `<label for="field-${x.k}">${esc(x.l)}</label>` + (x.opts
      ? `<select id="field-${x.k}" name="${x.k}">${x.opts.map(o => `<option value="${esc(o[0])}" ${o[0] == x.v ? "selected" : ""}>${esc(o[1])}</option>`).join("")}</select>`
      : `<input id="field-${x.k}" name="${x.k}" value="${esc(x.v ?? "")}" ${x.t ? `type="${x.t}"` : 'inputmode="numeric"'} ${x.t === "date" ? "required" : ""}>`) + (x.help ? `<small class="field-help">${esc(x.help)}</small>` : "")
  ).join("") + `<p id="form-preview" class="form-preview" hidden></p><p id="form-error" class="bad" role="alert"></p><div class="form-actions"><button type="button" id="x">Cancelar</button><button class="p" id="save">${esc(submitLabel)}</button></div>`;
  returnFocus = document.activeElement;
  openModal();
  $("x").onclick = closeForm;
  $("form-close").onclick = closeForm;
  // No forzar focus al abrir: evita que iOS despliegue el teclado y desplace el bottom sheet.
  f.onsubmit = async e => {
    e.preventDefault();
    if ($("save").disabled) return;
    const values = Object.fromEntries(new FormData(f));
    $("save").disabled = true;
    $("save").textContent = "Guardando…";
    $("x").disabled = true;
    $("form-close").disabled = true;
    $("form-error").textContent = "";
    try {
      await ok(values);
      closeForm(true);
      toast(S.offlinePending ? "Guardado en este dispositivo · pendiente de sincronizar" : successMessage);
    } catch (error) {
      $("form-error").textContent = error.message || "No se pudo guardar. Intenta de nuevo.";
    } finally {
      if ($("save")) { $("save").disabled = false; $("save").textContent = submitLabel; $("x").disabled = false; $("form-close").disabled = false; }
    }
  };
}
document.addEventListener("keydown", e => {
  if (!$("m").classList.contains("o")) return;
  if (e.key === "Escape" && !$("save")?.disabled) { e.preventDefault(); closeForm(); }
  if (e.key === "Tab") {
    const controls = [...$("f").querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), a[href]')].filter(el => !el.closest('[hidden]'));
    const first = controls[0], last = controls.at(-1);
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
  }
});

(function enableSheetSwipe() {
  const modal = $("m"), sheet = $("f");
  let startY = 0, dy = 0, tracking = false;
  const HEAD = ".form-header, .settings-head, .help-head, .category-head, .report-head";
  sheet.addEventListener("touchstart", e => {
    if (!modal.classList.contains("o") || e.touches.length !== 1) return;
    const onHead = !!e.target.closest(HEAD);
    if (!onHead && sheet.scrollTop > 0) return;
    if (!onHead && e.target.closest("input, select, textarea, button")) return;
    startY = e.touches[0].clientY; dy = 0; tracking = true;
  }, { passive: true });
  sheet.addEventListener("touchmove", e => {
    if (!tracking) return;
    dy = e.touches[0].clientY - startY;
    if (dy <= 0) { sheet.style.transform = ""; return; }
    sheet.classList.add("dragging");
    sheet.style.transform = `translateY(${dy}px)`;
  }, { passive: true });
  const end = () => {
    if (!tracking) return;
    tracking = false;
    sheet.classList.remove("dragging");
    const close = dy > 110;
    sheet.style.transform = "";
    dy = 0;
    if (close) closeForm();
  };
  sheet.addEventListener("touchend", end);
  sheet.addEventListener("touchcancel", end);
})();
