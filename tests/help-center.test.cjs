const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.join(__dirname, "..");

function loadHelpCenter() {
  const form = {
    classList: { add() {}, remove() {} },
    dataset: {},
    querySelectorAll() { return []; },
  };
  const closeButton = {};
  const context = {
    $: id => id === "f" ? form : id === "help-close" ? closeButton : null,
    esc: value => String(value ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])),
    openModal: () => {},
    closeForm: () => {},
  };
  context.globalThis = context;
  vm.createContext(context);
  vm.runInContext(
    fs.readFileSync(path.join(root, "js/features/help-center.js"), "utf8"),
    context,
  );
  context.HelpCenter.open("indicadores");
  return { context, form };
}

test("help center exposes the existing NÚCLEO screens and financial actions", () => {
  const { context, form } = loadHelpCenter();
  const ids = context.HelpCenter.articles.map(article => article.id);

  assert.deepEqual(JSON.parse(JSON.stringify(ids)), [
    "primeros-pasos",
    "resumen",
    "movimientos",
    "deudas",
    "creditos",
    "acuerdos",
    "indicadores",
    "informes",
    "correcciones",
    "respaldo",
  ]);
  assert.match(form.innerHTML, /Centro de ayuda/);
  assert.match(form.innerHTML, /data-help-topic="acuerdos"/);
  assert.match(form.innerHTML, /Gasto contable/);
  assert.match(form.innerHTML, /Flujo de caja/);
  assert.match(form.innerHTML, /préstamo/i);
});

test("help center only documents implemented modules", () => {
  const source = fs.readFileSync(path.join(root, "js/features/help-center.js"), "utf8");

  assert.doesNotMatch(source, /situaci[oó]n patrimonial/i);
  assert.doesNotMatch(source, /Gemini|inteligencia artificial|asistente virtual/i);
  assert.match(source, /Simulador de acuerdos/);
  assert.match(source, /Guardar PDF/);
  assert.match(source, /Trasladar a Créditos/);
  assert.match(source, /Reabrir mes/);
});

test("A.help delegates to HelpCenter and preserves the global action", () => {
  const panels = fs.readFileSync(path.join(root, "js/ui/panels.js"), "utf8");

  assert.match(panels, /A\.help = \(\) => \{\s*if \(globalThis\.HelpCenter\) HelpCenter\.open\(\);/);
  assert.doesNotMatch(panels, /NÚCLEO muestra un asistente|función Gemini|Situación patrimonial/i);
});

test("help center layout adapts to wide desktop and narrow screens using theme colors", () => {
  const styles = fs.readFileSync(path.join(root, "css/styles.css"), "utf8");

  assert.match(styles, /#m > form#f\.help-panel\s*\{[^}]*width: min\(920px,/s);
  assert.match(styles, /#m > form#f\.help-panel\s*\{[^}]*max-width: 920px/s);
  assert.match(styles, /@media \(max-width: 900px\)/);
  assert.match(styles, /#m > form#f \.help-layout\s*\{\s*display: block/s);
  assert.match(styles, /#m > form#f \.help-index button\.active,[\s\S]*?color: var\(--ac\)/);
  assert.doesNotMatch(styles, /#m > form#f \.help-index button\.active,[\s\S]*?color: var\(--primary\)/);
});
