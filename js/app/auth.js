// ACCESO NÚCLEO: inicio de sesión, registro validado y recuperación.
const AUTH_REDIRECT = new URL("/", window.location.origin).toString();
let authMode = "login";
const NUCLEO_TERMS_VERSION = "2026-11-25";
const NUCLEO_PRIVACY_VERSION = "2026-11-25";

function authMessage(message, isError = false) {
  const node = $("le");
  if (!node) return;
  node.textContent = message;
  node.classList.toggle("is-error", isError);
  node.classList.toggle("is-success", !!message && !isError);
}
function setBusy(button, busy, label) {
  button.disabled = busy;
  button.textContent = busy ? "Procesando…" : label;
}
const AUTH_EMAIL_KEY = "nucleo_last_login_email";

function rememberedEmail() {
  try { return localStorage.getItem(AUTH_EMAIL_KEY) || ""; }
  catch { return ""; }
}
function rememberEmail(email) {
  try {
    if (validEmail(email)) localStorage.setItem(AUTH_EMAIL_KEY, email);
  } catch (error) {
    console.warn("No se pudo recordar el correo de acceso:", error);
  }
}

function showAuthForm(mode = "login") {
  authMode = mode;
  $("landing").hidden = false;
  $("login").hidden = false;
  $("app").hidden = true;
  document.body.classList.add("auth-open");
  $("lb").hidden = false;
  $("signup").hidden = mode === "signup";
  $("signup").textContent = "Crear cuenta gratis";
  $("signup").onclick = () => showAuthForm("signup");
  $("auth-title").textContent = mode === "signup" ? "Crea tu espacio financiero" : "Bienvenido a NÚCLEO";
  $("auth-description").textContent = mode === "signup"
    ? "Una cuenta personal para tomar decisiones financieras con más claridad."
    : "Ingresa para continuar donde dejaste tus finanzas.";
  $("name-field").hidden = mode !== "signup";
  $("signup-consents").hidden = mode !== "signup";
  $("forgot").hidden = mode !== "login";
  $("signup").hidden = mode === "signup";
  if (mode === "signup") {
    $("age-confirm").checked = false;
    $("terms-confirm").checked = false;
    $("privacy-confirm").checked = false;
  }
  $("lb").textContent = mode === "signup" ? "Crear mi cuenta" : "Entrar a mi cuenta";
  $("pw").autocomplete = mode === "signup" ? "new-password" : "current-password";
  $("pw").value = "";
  $("le").textContent = "";
  $("le").className = "auth-message";
  $("u").setAttribute("autocomplete", mode === "signup" ? "email" : "username");
  if (mode === "login" && !$("u").value.trim()) $("u").value = rememberedEmail();
  $("toggle-password").textContent = "Mostrar";
  $("pw").type = "password";
  requestAnimationFrame(() => (mode === "signup" ? $("full-name") : $("u")).focus());
}
function showLanding() {
  $("login").hidden = true;
  $("landing").hidden = false;
  $("app").hidden = true;
  document.body.classList.remove("auth-open");
}
$("landing-signup").onclick = () => showAuthForm("signup");
$("landing-login").onclick = () => showAuthForm("login");
$("back-to-landing").onclick = showLanding;
$("signup").onclick = () => showAuthForm("signup");

function validEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}
async function signIn() {
  const button = $("lb");
  const email = $("u").value.trim().toLowerCase();
  const password = $("pw").value;
  authMessage("");
  if (!validEmail(email)) return authMessage("Escribe un correo electrónico válido.", true);
  if (!password) return authMessage("Escribe tu contraseña.", true);
  setBusy(button, true, "Entrar a mi cuenta");
  try {
    const client = await supaClient();
    const { error } = await client.auth.signInWithPassword({ email, password });
    if (error) throw error;
    rememberEmail(email);
    await window.start();
  } catch (error) {
    console.error("Error de acceso NÚCLEO:", error);
    const message = error.message || "";
    authMessage(/email not confirmed/i.test(message)
      ? "Debes confirmar tu correo desde el enlace que enviamos antes de iniciar sesión."
      : "No pudimos iniciar sesión. Revisa el correo y la contraseña.", true);
  } finally {
    if (!$("app").hidden) return;
    setBusy(button, false, "Entrar a mi cuenta");
  }
}
async function signUp() {
  const button = $("lb");
  const name = $("full-name").value.trim();
  const email = $("u").value.trim().toLowerCase();
  const password = $("pw").value;
  authMessage("");
  if (name.length < 2) return authMessage("Escribe tu nombre para personalizar tu espacio.", true);
  if (!validEmail(email)) return authMessage("Escribe un correo electrónico válido.", true);
  if (password.length < 10) return authMessage("Crea una contraseña de al menos 10 caracteres.", true);
  if (!$("age-confirm").checked) return authMessage("Debes confirmar que tienes 18 años o más.", true);
  if (!$("terms-confirm").checked) return authMessage("Acepta los términos y condiciones para continuar.", true);
  if (!$("privacy-confirm").checked) return authMessage("Acepta el tratamiento de datos para continuar.", true);
  setBusy(button, true, "Crear mi cuenta");
  try {
    const client = await supaClient();
    const { data, error } = await client.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: AUTH_REDIRECT,
        data: {
          full_name: name,
          age_confirmed: true,
          age_confirmed_at: new Date().toISOString(),
          terms_version: NUCLEO_TERMS_VERSION,
          privacy_version: NUCLEO_PRIVACY_VERSION,
          terms_accepted: true,
          treatment_authorized: true,
        }
      }
    });
    if (error) throw error;
    if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
      throw Error("Ese correo ya tiene una cuenta. Inicia sesión o recupera tu contraseña.");
    }
    rememberEmail(email);
    if (data.session) {
      await window.start();
    } else {
      authMessage("¡Tu registro está casi listo! Revisa la bandeja de entrada y confirma tu correo para activar la cuenta.");
      $("signup-consents").hidden = true;
      $("name-field").hidden = true;
      $("signup").hidden = false;
      $("signup").textContent = "Volver a iniciar sesión";
      $("signup").onclick = () => showAuthForm("login");
      $("lb").hidden = true;
      $("forgot").hidden = true;
    }
  } catch (error) {
    console.error("Error de registro NÚCLEO:", error);
    const message = error.message || "";
    authMessage(/already registered|already exists|identities/i.test(message)
      ? "Ese correo ya está registrado. Inicia sesión o recupera tu contraseña."
      : /password/i.test(message)
        ? "La contraseña no cumple los requisitos de seguridad."
      : /signup_disabled|signups not allowed/i.test(message)
          ? "El registro de nuevas cuentas está desactivado en el proyecto. Estamos terminando la configuración de acceso."
          : /rate limit|email rate/i.test(message)
          ? "Se alcanzó el límite temporal de correos. Espera unos minutos e inténtalo de nuevo."
          : "No se pudo crear la cuenta: " + message, true);
  } finally {
    if (!$("app").hidden) return;
    if (!$("lb").hidden) setBusy(button, false, "Crear mi cuenta");
  }
}
async function recoverPassword() {
  const email = $("u").value.trim().toLowerCase();
  const button = $("forgot");
  if (!validEmail(email)) return authMessage("Escribe un correo válido para enviarte el enlace.", true);
  setBusy(button, true, "Olvidé mi contraseña");
  authMessage("");
  try {
    const client = await supaClient();
    const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo: AUTH_REDIRECT });
    if (error) throw error;
    authMessage("Si el correo está registrado, recibirás un enlace para restablecer tu contraseña.");
  } catch (error) {
    console.error("Error al recuperar contraseña:", error);
    authMessage("No pudimos enviar el enlace en este momento. Inténtalo más tarde.", true);
  } finally { setBusy(button, false, "Olvidé mi contraseña"); }
}
$("auth-form").onsubmit = event => {
  event.preventDefault();
  if (authMode === "signup") signUp();
  else signIn();
};
$("forgot").onclick = recoverPassword;
$("pw").onkeydown = event => {
  if (event.key === "Enter") {
    event.preventDefault();
    authMode === "signup" ? signUp() : signIn();
  }
};
$("toggle-password").onclick = () => {
  const password = $("pw"), visible = password.type === "text";
  password.type = visible ? "password" : "text";
  $("toggle-password").textContent = visible ? "Mostrar" : "Ocultar";
  $("toggle-password").setAttribute("aria-pressed", String(!visible));
  password.focus();
};

function showPasswordReset() {
  $("landing").hidden = false;
  $("login").hidden = false;
  document.body.classList.add("auth-open");
  $("app").hidden = true;
  $("login").innerHTML = `
    <a class="auth-brand" href="#"><img src="icons/apple-touch-icon.png" alt=""><span>NÚCLEO <small>FINANZAS</small></span></a>
    <span class="eyebrow">SEGURIDAD DE TU CUENTA</span>
    <h1>Actualiza tu contraseña</h1>
    <p>Elige una contraseña segura para proteger tu espacio financiero.</p>
    <label for="new-password">Nueva contraseña</label>
    <input id="new-password" type="password" autocomplete="new-password" minlength="10" placeholder="Mínimo 10 caracteres">
    <p id="le" class="auth-message" role="alert"></p>
    <button class="p auth-submit" id="save-password" type="button">Guardar contraseña</button>`;
  $("save-password").onclick = async () => {
    const button = $("save-password"), password = $("new-password").value;
    if (password.length < 10) return authMessage("Usa al menos 10 caracteres.", true);
    setBusy(button, true, "Guardar contraseña");
    try {
      const client = await supaClient();
      const { error } = await client.auth.updateUser({ password });
      if (error) throw error;
      authMessage("Contraseña actualizada. Ya puedes iniciar sesión.");
      setTimeout(() => location.reload(), 1400);
    } catch (error) {
      authMessage(error.message || "No se pudo actualizar la contraseña.", true);
      setBusy(button, false, "Guardar contraseña");
    }
  };
}
(async () => {
  try {
    const client = await supaClient();
    const { data: authListener } = client.auth.onAuthStateChange(event => {
      if (event === "SIGNED_OUT") location.reload();
      if (event === "PASSWORD_RECOVERY") showPasswordReset();
    });
    window.addEventListener("pagehide", () => authListener.subscription.unsubscribe(), { once: true });
  } catch (error) {
    console.error("No se pudo inicializar el listener de autenticación:", error);
  }
})();
