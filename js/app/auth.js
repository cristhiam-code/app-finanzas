// ACCESO: registro libre, inicio de sesión y recuperación mediante Supabase Auth.
// Conserva el host actual para que confirmación y recuperación vuelvan
// al mismo entorno (Production o Preview) desde el que inició el usuario.
const AUTH_REDIRECT = new URL("/", window.location.origin).toString();


$("login").querySelector("label").textContent = "Correo electrónico";
$("u").type = "email";
$("u").inputMode = "email";
$("u").autocomplete = "username";
$("u").placeholder = "tu-correo@ejemplo.com";
$("pw").autocomplete = "current-password";

let authMode = "login";
function showAuthForm(mode = "login") {
  authMode = mode;
  $("landing").hidden = false;
  $("login").hidden = false;
  $("app").hidden = true;
  document.body.classList.add("auth-open");
  $("auth-title").textContent = mode === "signup" ? "Crea tu cuenta" : "Inicia sesión";
  $("signup").textContent = mode === "signup" ? "Crear cuenta gratis" : "Crear cuenta";
  $("le").textContent = "";
  requestAnimationFrame(() => $("u").focus());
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

function authMessage(message, isError = false) {
  $("le").textContent = message;
  $("le").classList.toggle("bad", isError);
}
function setBusy(button, busy, label) {
  button.disabled = busy;
  if (label) button.textContent = busy ? "Procesando…" : label;
}
function showPasswordReset() {
  $("landing").hidden = false;
  $("login").hidden = false;
  document.body.classList.add("auth-open");
  $("app").hidden = true;
  $("login").innerHTML = `
    <span class="eyebrow">SEGURIDAD DE TU CUENTA</span>
    <h1>NÚCLEO</h1>
    <p>Elige una contraseña nueva.</p>
    <label for="new-password">Nueva contraseña</label>
    <input id="new-password" type="password" autocomplete="new-password" minlength="8">
    <p id="le" class="bad" role="alert"></p>
    <button class="p" id="save-password" style="width:100%">Guardar contraseña</button>`;
  $("save-password").onclick = async () => {
    const button = $("save-password");
    setBusy(button, true);
    try {
      const password = $("new-password").value;
      if (password.length < 8) throw Error("Usa al menos 8 caracteres.");
      const client = await supaClient();
      const { error } = await client.auth.updateUser({ password });
      if (error) throw error;
      authMessage("Contraseña actualizada. Ya puedes entrar a NÚCLEO.");
      setTimeout(() => location.reload(), 1200);
    } catch (error) {
      authMessage(error.message || "No se pudo actualizar la contraseña.", true);
      setBusy(button, false, "Guardar contraseña");
    }
  };
}
async function signIn() {
  const button = $("lb");
  setBusy(button, true);
  authMessage("");
  try {
    const client = await supaClient();
    const { error } = await client.auth.signInWithPassword({ email: $("u").value.trim(), password: $("pw").value });
    if (error) throw error;
    await start();
  } catch (error) {
    console.error("No se pudo iniciar sesión:", error);
    authMessage("No se pudo iniciar sesión. Verifica el correo y la contraseña.", true);
  } finally { setBusy(button, false, "Entrar"); }
}
async function signUp() {
  const email = $("u").value.trim(), password = $("pw").value, button = $("signup");
  authMessage("");
  if (!email) return authMessage("Escribe tu correo electrónico.", true);
  if (password.length < 8) return authMessage("La contraseña debe tener al menos 8 caracteres.", true);
  setBusy(button, true);
  try {
    const client = await supaClient();
    const { data, error } = await client.auth.signUp({ email, password, options: { emailRedirectTo: AUTH_REDIRECT } });
    if (error) throw error;
    if (data.session) await start();
    else authMessage("Cuenta creada. Revisa tu correo y confirma la dirección antes de iniciar sesión.");
  } catch (error) {
    console.error("No se pudo crear la cuenta:", error);
    authMessage("No se pudo crear la cuenta. Revisa el correo e inténtalo de nuevo.", true);
  } finally { setBusy(button, false, "Crear cuenta"); }
}
async function recoverPassword() {
  const email = $("u").value.trim(), button = $("forgot");
  if (!email) return authMessage("Escribe tu correo para enviarte el enlace de recuperación.", true);
  setBusy(button, true);
  authMessage("");
  try {
    const client = await supaClient();
    const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo: AUTH_REDIRECT });
    if (error) throw error;
    authMessage("Si el correo está registrado, recibirás un enlace para cambiar tu contraseña.");
  } catch (error) { authMessage("No pudimos enviar el enlace. Inténtalo más tarde.", true); }
  finally { setBusy(button, false, "Olvidé mi contraseña"); }
}
$("lb").onclick = signIn;
$("signup").onclick = signUp;
$("forgot").onclick = recoverPassword;
$("pw").onkeydown = event => {
  if (event.key !== "Enter") return;
  event.preventDefault();
  if (authMode === "signup") signUp();
  else signIn();
};
$("toggle-password").onclick = () => {
  const password = $("pw"), visible = password.type === "text";
  password.type = visible ? "password" : "text";
  $("toggle-password").textContent = visible ? "Mostrar" : "Ocultar";
  $("toggle-password").setAttribute("aria-pressed", String(!visible));
  password.focus();
};
(async () => {
  try {
    const client = await supaClient();
    const { data: authListener } = client.auth.onAuthStateChange(event => {
      if (event === "SIGNED_OUT") location.reload();
      if (event === "PASSWORD_RECOVERY") showPasswordReset();
    });
    window.addEventListener("pagehide", () => authListener.subscription.unsubscribe(), { once: true });
    const { data } = await client.auth.getSession();
    if (data.session) await start();
  } catch (error) { console.error("No se pudo comprobar la sesión:", error); }
})();
