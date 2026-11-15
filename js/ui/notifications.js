// AVISOS: mensajes en pantalla que reemplazan las ventanas emergentes (alert)
function toast(msg, tipo = "ok") {
  let t = document.getElementById("toast");
  if (!t) {
    t = document.createElement("div");
    t.id = "toast";
    t.setAttribute("role", "status");
    document.body.appendChild(t);
  }
  t.textContent = msg;
  t.className = "toast " + tipo + " show";
  clearTimeout(toast.h);
  toast.h = setTimeout(() => t.classList.remove("show"), 4000);
}
window.alert = (m) => toast(String(m), /no se pudo|inválid|error|bloquead|supera|obligatori|no permite/i.test(m) ? "err" : "ok");
