const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const files = ["js/features/reports.js", "js/features/agreement-simulator.js"];
const urls = file => fs.readFileSync(path.join(__dirname, "..", file), "utf8")
  .match(/https:\/\/cdn\.jsdelivr\.net\/npm\/jspdf[^"']+/g) || [];

test("los dos módulos cargan las mismas versiones fijas de jsPDF", () => {
  const [first, second] = files.map(urls);
  assert.equal(first.length, 2);
  assert.deepEqual(first, second);
  assert.match(first[0], /\/jspdf@4\.2\.1\/dist\/jspdf\.umd\.min\.js$/);
  assert.match(first[1], /\/jspdf-autotable@5\.0\.9\/dist\/jspdf\.plugin\.autotable\.min\.js$/);
});

test("no queda ninguna versión antigua de jsPDF", () => {
  for (const file of files) {
    const text = fs.readFileSync(path.join(__dirname, "..", file), "utf8");
    assert.doesNotMatch(text, /jspdf@2\.|jspdf-autotable@3\./);
  }
});
