// MODALES Y FORMULARIOS: interacción visual y control de foco.
const CALC_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="3" width="14" height="18" rx="3"/><path d="M8.5 7.5h7M9 12h.01M12 12h.01M15 12h.01M9 16h.01M12 16h.01M15 16h.01"/></svg>';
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
async function closeForm(force = false) {
  const f = $("f");
  const shouldForce = Boolean(force);
  if (!shouldForce && f.dataset.dirty === "1") {
    const ok = await showConfirm({
      title: "Descartar cambios",
      message: "Hay cambios sin guardar. ¿Quieres descartarlos?",
      confirmText: "Descartar",
      cancelText: "Seguir editando",
      tone: "warning"
    });
    if (!ok) return;
  } 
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
      : x.calc
        ? `<div class="calc-field"><input id="field-${x.k}" name="${x.k}" value="${esc(x.v ?? "")}" inputmode="numeric"><button type="button" class="calc-toggle" data-calc-toggle="${x.k}" aria-label="Abrir calculadora" aria-expanded="false" aria-controls="calc-pad-${x.k}">${CALC_ICON}</button></div><div class="calc-pad" id="calc-pad-${x.k}" data-calc-pad="${x.k}" hidden></div>`
        : `<input id="field-${x.k}" name="${x.k}" value="${esc(x.v ?? "")}" ${x.t ? `type="${x.t}"` : 'inputmode="numeric"'} ${x.t === "date" ? "required" : ""}>`) + (x.help ? `<small class="field-help">${esc(x.help)}</small>` : "")
  ).join("") + `<p id="form-preview" class="form-preview" hidden></p><p id="form-error" class="bad" role="alert"></p><div class="form-actions"><button type="button" id="x">Cancelar</button><button class="p" id="save">${esc(submitLabel)}</button></div>`;
  returnFocus = document.activeElement;
  openModal();
  const calcFields = fields.filter(x => x.calc);
  // Solo campos marcados explícitamente como monetarios/calculables.
  calcFields.forEach(x => {
    const field = f.querySelector("#field-" + x.k);
    if (field) field.addEventListener("input", () => formatThousandsInput(field));
  });
  if (calcFields.length) {
    const engines = {};
    const copCalc = n => "$ " + Math.round(n).toLocaleString("es-CO");
    const renderCalc = k => {
      const pad=f.querySelector(`[data-calc-pad="${k}"]`), state=engines[k]; if(!pad||!state)return;
      const t=state.cur?[...state.tokens,state.cur]:state.tokens.slice(), value=CalculatorEngine.evaluate(t);
      const valid=value!==null&&Number.isFinite(value)&&Math.round(value)>0;
      pad.querySelector(".calc-expr").textContent=CalculatorEngine.formatExpression(t.join(" "));
      pad.querySelector(".calc-result").textContent=value===null?"$ 0":!Number.isFinite(value)?"No se puede dividir por 0":copCalc(value);
      const use=pad.querySelector(".calc-use");use.disabled=!valid;use.textContent=valid?"Usar "+copCalc(value):"Usar este valor";
    };
    const padMarkup=k=>`<div class="calc-display"><span class="calc-expr"></span><span class="calc-result">$ 0</span></div>
      <button type="button" class="calc-use" disabled data-calc-use="${k}">Usar este valor</button><div class="calc-keys">
      <button type="button" class="clr" data-k="C">C</button><button type="button" data-k="⌫" aria-label="Borrar último dígito">⌫</button><button type="button" class="op" data-k="÷" aria-label="Dividir">÷</button><button type="button" class="op" data-k="×" aria-label="Multiplicar">×</button>
      <button type="button" data-k="7">7</button><button type="button" data-k="8">8</button><button type="button" data-k="9">9</button><button type="button" class="op" data-k="−" aria-label="Restar">−</button>
      <button type="button" data-k="4">4</button><button type="button" data-k="5">5</button><button type="button" data-k="6">6</button><button type="button" class="op" data-k="+" aria-label="Sumar">+</button>
      <button type="button" data-k="1">1</button><button type="button" data-k="2">2</button><button type="button" data-k="3">3</button><button type="button" class="eq" data-k="=" aria-label="Igual">=</button>
      <button type="button" class="wide" data-k="0">0</button><button type="button" data-k=".">,</button><button type="button" data-k="000">000</button></div>`;
    calcFields.forEach(x=>{
      const pad=f.querySelector(`[data-calc-pad="${x.k}"]`),toggle=f.querySelector(`[data-calc-toggle="${x.k}"]`);engines[x.k]={tokens:[],cur:""};
      toggle.addEventListener("click",()=>{const opening=pad.hidden;pad.hidden=!opening;toggle.setAttribute("aria-expanded",String(opening));if(opening){pad.innerHTML=padMarkup(x.k);const init=f.querySelector("#field-"+x.k).value.replace(/[.,\s]/g,"");engines[x.k]={tokens:[],cur:/^\d+$/.test(init)?init:""};renderCalc(x.k)}else pad.innerHTML=""});
    });
    f.onclick=e=>{
      const key=e.target.closest("[data-k]");
      if(key){const k=key.closest("[data-calc-pad]").dataset.calcPad,s=engines[k],v=key.dataset.k;
        if(/^\d$|^000$/.test(v))s.cur=(s.cur==="0"?"":s.cur)+v;
        else if(v==="."){if(!s.cur.includes("."))s.cur=(s.cur||"0")+"."}
        else if(v==="C"){s.tokens=[];s.cur=""}
        else if(v==="⌫"){if(s.cur)s.cur=s.cur.slice(0,-1);else if(s.tokens.length){const last=s.tokens.pop();if(!/[+−×÷-]/.test(last))s.cur=last.slice(0,-1)}}
        else if(v==="="){const n=CalculatorEngine.evaluate(s.cur?[...s.tokens,s.cur]:s.tokens);if(n!==null&&Number.isFinite(n)){s.tokens=[];s.cur=String(Math.round(n*100)/100)}}
        else {if(!s.cur&&!s.tokens.length&&v==="−")s.tokens.push("-");else{if(s.cur){s.tokens.push(s.cur);s.cur=""}else if(/[+−×÷-]/.test(s.tokens.at(-1)||""))s.tokens.pop();s.tokens.push(v.trim())}}
        renderCalc(k);return;
      }
      const use=e.target.closest("[data-calc-use]");
      if(use){const k=use.dataset.calcUse,s=engines[k],n=CalculatorEngine.evaluate(s.cur?[...s.tokens,s.cur]:s.tokens),field=f.querySelector("#field-"+k);if(Number.isFinite(n)&&Math.round(n)>0){field.value=CalculatorEngine.toPesos(n);field.dispatchEvent(new Event("input",{bubbles:true}));f.querySelector(`[data-calc-toggle="${k}"]`).click()}}
    };
  }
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
