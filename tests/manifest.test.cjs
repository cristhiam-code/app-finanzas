const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.join(__dirname, "..");
const read = file => fs.readFileSync(path.join(root, file), "utf8");
const manifest = JSON.parse(read("manifest.webmanifest"));
const release = JSON.parse(read("version.json"));

function pngSize(file) {
  const buffer = fs.readFileSync(path.join(root, file));
  return `${buffer.readUInt32BE(16)}x${buffer.readUInt32BE(20)}`;
}

test("el manifest declara íconos de 192 y 512 que existen y miden lo declarado", () => {
  const sizes = manifest.icons.map(icon => icon.sizes);
  assert.ok(sizes.includes("192x192") && sizes.includes("512x512"));
  for (const icon of manifest.icons) {
    const file = icon.src.split("?")[0];
    assert.ok(fs.existsSync(path.join(root, file)), `falta ${file}`);
    assert.equal(pngSize(file), icon.sizes, file);
  }
});

test("la versión es la misma en version.json, el respaldo del código y el manifest", () => {
  assert.match(read("js/shared/version.js"), new RegExp(`version: "${release.version.replaceAll(".", "\\.")}"`));
  assert.match(read("js/shared/version.js"), new RegExp(`updatedAt: "${release.updatedAt}"`));
  for (const icon of manifest.icons) assert.ok(icon.src.endsWith(`?v=${release.version}`), icon.src);
});
