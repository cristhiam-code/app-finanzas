// TEMA: preferencia visual y sincronización con el tema del sistema.
const THEME_KEY = "nucleo-theme"; // "auto" | "light" | "dark"
const systemDark = matchMedia("(prefers-color-scheme: dark)");
function applyTheme() {
  const pref = localStorage.getItem(THEME_KEY) || "auto";
  document.documentElement.dataset.theme = pref === "auto" ? (systemDark.matches ? "dark" : "light") : pref;
}
applyTheme();
systemDark.addEventListener("change", () => {
  if ((localStorage.getItem(THEME_KEY) || "auto") === "auto") { applyTheme(); render(); }
});
