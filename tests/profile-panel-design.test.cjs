"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const actions = fs.readFileSync(path.join(__dirname, "../js/ui/actions.js"), "utf8");
const avatarModule = fs.readFileSync(path.join(__dirname, "../js/features/profile-avatar.js"), "utf8");
const panelStart = actions.indexOf("A.profileEdit = async");
const panel = actions.slice(panelStart);

test("el panel conserva todos los identificadores públicos", () => {
  const ids = [
    "profile-title", "profile-close", "profile-avatar-file", "profile-avatar-upload",
    "profile-avatar-remove", "profile-avatar-status", "profile-avatar-frame",
    "profile-avatar-image", "profile-avatar", "profile-first-name", "profile-last-name",
    "profile-phone", "profile-email", "profile-display-name", "profile-error",
    "profile-cancel", "save"
  ];
  for (const id of ids) assert.ok(panel.includes(id), `Falta el identificador ${id}`);
  for (const name of ["firstName", "lastName", "phone", "displayName"]) {
    assert.match(panel, new RegExp(`name="${name}"`));
  }
});

test("el marcado elimina la ayuda técnica y el candado emoji", () => {
  assert.ok(!panel.includes("🔒"));
  assert.ok(!panel.includes("JPG, PNG o WebP"));
  assert.ok(panel.includes("Solo tú ves tu foto"));
});

test("la cámara es accesible y el botón quitar se oculta sin foto", () => {
  assert.match(panel, /id="profile-avatar-camera"[^>]*aria-label="Cambiar foto"/);
  assert.match(panel, /id="profile-avatar-remove"[^>]*\$\{avatarUrl \? "" : "hidden"\}/);
  assert.match(panel, /removeButton\.hidden = !url/);
  assert.match(panel, /removeButton\.hidden = true/);
});

test("los handlers usan propiedades y no acumulan listeners en el formulario", () => {
  assert.match(panel, /uploadButton\.onclick = openAvatarPicker/);
  assert.match(panel, /cameraButton\.onclick = openAvatarPicker/);
  assert.match(panel, /\$\(id\)\.oninput = updateProfilePreview/);
  assert.doesNotMatch(panel, /(?:f|document\.getElementById\(["']f["']\))\.addEventListener/);
});

test("la subida y eliminación siguen delegadas a ProfileAvatar", () => {
  assert.match(panel, /ProfileAvatar\.upload\(client, file\)/);
  assert.match(panel, /ProfileAvatar\.remove\(client\)/);
  assert.match(avatarModule, /async function upload|upload\s*=/);
  assert.match(avatarModule, /async function remove|remove\s*=/);
});

test("el CSS del perfil corrige la especificidad del diseño anterior y deja el pie fijo", () => {
  const css = require("node:fs").readFileSync(require("node:path").join(__dirname, "../css/liquid-glass.css"), "utf8");
  assert.match(css, /#m form\.profile-panel \.profile-section\.pf-card/);
  assert.match(css, /#m form\.profile-panel \.profile-actions\{position:sticky;bottom:0/);
  assert.match(css, /\.profile-display-section\.pf-card\{margin:0 0 12px/);
});
