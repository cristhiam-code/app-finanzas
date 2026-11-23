// Metadatos públicos de versión. No contiene secretos ni datos de usuarios.
const NUCLEO_RELEASE_KEY = "nucleo_seen_release";
const NUCLEO_RELEASE_FALLBACK = Object.freeze({
  version: "0.11.0",
  updatedAt: "2026-11-23",
  channel: "production"
});
let NUCLEO_RELEASE = { ...NUCLEO_RELEASE_FALLBACK };
let NUCLEO_RELEASE_NOTICE = false;

function nucleoVersionDate() {
  const date = new Date(NUCLEO_RELEASE.updatedAt + "T12:00:00Z");
  return Number.isNaN(date.getTime())
    ? NUCLEO_RELEASE.updatedAt
    : date.toLocaleDateString("es-CO", {
        day: "numeric", month: "short", year: "numeric", timeZone: "UTC"
      });
}

function nucleoVersionLabel() {
  return "Versión " + NUCLEO_RELEASE.version + " · Actualizada " + nucleoVersionDate();
}

function dismissNucleoRelease() {
  try { localStorage.setItem(NUCLEO_RELEASE_KEY, NUCLEO_RELEASE.version); }
  catch (error) { console.warn("No se pudo guardar la versión vista:", error); }
  NUCLEO_RELEASE_NOTICE = false;
  if (typeof render === "function" && !$("app").hidden) render();
}

function nucleoReleaseBanner() {
  if (!NUCLEO_RELEASE_NOTICE) return "";
  return `<section class="notice release-notice" role="status">
    <strong>NÚCLEO se actualizó.</strong>
    <span>Ahora estás usando la versión ${NUCLEO_RELEASE.version}.</span>
    <button class="s" type="button" onclick="dismissNucleoRelease()">Entendido</button>
  </section>`;
}

async function loadNucleoRelease() {
  try {
    const response = await fetch("./version.json", { cache: "no-store" });
    if (!response.ok) throw Error("No se pudo consultar la versión publicada.");
    const release = await response.json();
    if (!release || !/^[0-9]+[.][0-9]+[.][0-9]+(?:-[a-zA-Z0-9.-]+)?$/.test(release.version)
      || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(release.updatedAt)) {
      throw Error("El archivo de versión no tiene un formato válido.");
    }

    NUCLEO_RELEASE = {
      version: release.version,
      updatedAt: release.updatedAt,
      channel: release.channel === "production" ? "production" : "preview"
    };

    let seen = "";
    try { seen = localStorage.getItem(NUCLEO_RELEASE_KEY) || ""; }
    catch (error) { console.warn("No se pudo leer la versión anterior:", error); }
    if (!seen) {
      try { localStorage.setItem(NUCLEO_RELEASE_KEY, NUCLEO_RELEASE.version); }
      catch (error) { console.warn("No se pudo guardar la versión inicial:", error); }
      NUCLEO_RELEASE_NOTICE = false;
    } else {
      NUCLEO_RELEASE_NOTICE = seen !== NUCLEO_RELEASE.version;
    }

    const label = document.getElementById("landing-version");
    if (label) label.textContent = nucleoVersionLabel();
    if (typeof render === "function") {
      const app = document.getElementById("app");
      if (app && !app.hidden) render();
    }
  } catch (error) {
    console.warn("Se conserva la versión integrada de NÚCLEO:", error);
    const label = document.getElementById("landing-version");
    if (label) label.textContent = nucleoVersionLabel();
  }
}

loadNucleoRelease();
