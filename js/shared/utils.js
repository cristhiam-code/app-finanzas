// UTILIDADES: pesos, fechas, textos seguros, cifrado y localStorage
const cop = (n) =>
  new Intl.NumberFormat("es-CO", {
    style: "currency",
    currency: "COP",
    maximumFractionDigits: 0,
  }).format(n || 0);
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c],
  );
// Formatea importes COP positivos; permite pegar moneda y separadores comunes.
// Los signos/otros caracteres se dejan intactos para que la validación de num() los rechace.
function formatThousandsInput(input) {
  if (!input || typeof input.value !== "string") return "";
  const raw = input.value;
  const start = typeof input.selectionStart === "number" ? input.selectionStart : raw.length;
  const end = typeof input.selectionEnd === "number" ? input.selectionEnd : start;
  const allowed = raw.replace(/COP/gi, "").replace(/[\\s$.,]/g, "");
  if (allowed && !/^\\d+$/.test(allowed)) return raw;
  const digitsBefore = position => raw.slice(0, position).replace(/\\D/g, "").length;
  const digits = raw.replace(/\\D/g, "");
  const formatted = digits.replace(/\\B(?=(\\d{3})+(?!\\d))/g, ".");
  const caretFor = count => {
    if (count <= 0) return 0;
    let seen = 0;
    for (let i = 0; i < formatted.length; i++) {
      if (/\\d/.test(formatted[i]) && ++seen === count) return i + 1;
    }
    return formatted.length;
  };
  input.value = formatted;
  if (typeof input.setSelectionRange === "function") {
    try { input.setSelectionRange(caretFor(digitsBefore(start)), caretFor(digitsBefore(end))); } catch (_) {}
  }
  return digits;
}
// Listener delegado: también cubre inputs monetarios creados dinámicamente en tablas.
function bindThousandsFormatting(root) {
  if (!root || root.dataset.moneyFormattingBound === "1") return;
  root.dataset.moneyFormattingBound = "1";
  root.addEventListener("input", event => {
    if (event.target?.matches?.("[data-money-input]")) formatThousandsInput(event.target);
  });
}
const num = (v) => {
  const text = String(v ?? "").trim();
  if (!text) return 0;
  if (!/^\d+(?:[.,]\d{3})*$/.test(text)) throw Error("Usa pesos enteros positivos, por ejemplo 300000 o 300.000.");
  const amount = Number(text.replace(/[.,]/g, ""));
  if (!Number.isSafeInteger(amount)) throw Error("El valor es demasiado grande.");
  return amount;
};
const today = () => {
  const d = new Date();
  return (
    d.getFullYear() +
    "-" +
    String(d.getMonth() + 1).padStart(2, "0") +
    "-" +
    String(d.getDate()).padStart(2, "0")
  );
};
const mk = () => today().slice(0, 7);

const compactCop = (value) => new Intl.NumberFormat("es-CO", { notation: "compact", maximumFractionDigits: 1 }).format(Number(value) || 0);

const shortDate = (date) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ""))) return String(date || "");
  const [, month, day] = date.split("-").map(Number);
  return `${day} ${MESES[month - 1].slice(0, 3)}`;
};
async function sha(t) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t));
  return [...new Uint8Array(b)]
    .map((x) => x.toString(16).padStart(2, "0"))
    .join("");
}
function ls(k, v) {
  try {
    if (v === undefined) return localStorage.getItem(k);
    v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v);
  } catch (e) {
    return null;
  }
}

// nombre de un mes "YYYY-MM" en español: mLabel("2026-03") -> "marzo 2026"
const MESES = ["enero","febrero","marzo","abril","mayo","junio","julio","agosto","septiembre","octubre","noviembre","diciembre"],
  mLabel = (k) => {
    const [y, m] = k.split("-");
    return MESES[+m - 1] + " " + y;
  };
