const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.join(__dirname, "..");
const views = fs.readFileSync(path.join(root, "js/ui/views.js"), "utf8");
const navigation = fs.readFileSync(path.join(root, "js/ui/navigation.js"), "utf8");
const styles = fs.readFileSync(path.join(root, "css/styles.css"), "utf8");

test("dashboard header keeps the brand, selected month and private profile photo together", () => {
  assert.match(views, /class="dashboard-header"/);
  assert.match(views, /class="dashboard-period"/);
  assert.match(views, /id="dashboard-avatar"[^>]*data-a="settings"/);
  assert.match(views, /ProfileAvatar\.ensureLoaded\(client\)/);
  assert.match(styles, /#app \.dashboard-header\s*\{[\s\S]*?grid-template-columns:auto minmax\(150px,1fr\) auto auto/);
  assert.match(styles, /@media\(max-width:380px\)/);
});

test("financial result stays prominent and its explanatory copy is disclosed on demand", () => {
  assert.match(views, /class="result-value"/);
  assert.match(views, /class="result-explanation"/);
  assert.match(views, /aria-label="Qué significa el resultado financiero"/);
  assert.doesNotMatch(views, /class="result-card">[\s\S]*?<p>Suma tus ingresos propios/);
  assert.match(styles, /\.result-explanation summary/);
  assert.match(styles, /\.result-card \.result-value/);
});

test("summary indicators align as a balanced two-by-two grid on desktop and mobile", () => {
  assert.match(styles, /#app \.credit-kpis\s*\{[\s\S]*?grid-template-rows:repeat\(2,minmax\(0,1fr\)\)/);
  assert.match(styles, /@media\(max-width:760px\)[\s\S]*?#app \.credit-kpis\s*\{[\s\S]*?grid-template-columns:repeat\(2,minmax\(0,1fr\)/);
});

test("secondary navigation uses distinct calculator and target icons", () => {
  assert.match(views, /calculator:/);
  assert.match(views, /target:/);
  assert.match(navigation, /nucleoIcon\("calculator"\)[\s\S]*?Simulador de acuerdos/);
  assert.match(navigation, /nucleoIcon\("target"\)[\s\S]*?Presupuesto/);
  assert.match(navigation, /nucleoIcon\("settings"\)[\s\S]*?Ajustes/);
});

test("financial result card uses the approved blue gradient in both themes", () => {
  assert.match(styles, /linear-gradient\(125deg,#2456a6 0%,#287fc1 58%,#45a9d5 100%\)/);
  assert.match(styles, /data-theme="dark" #app \.result-card \{ background:linear-gradient\(125deg,#173b75/);
});
