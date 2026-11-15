// ACCESO: Supabase valida la cuenta; el navegador no guarda una contraseña maestra.
$("login").querySelector("label").textContent = "Correo electrónico";
$("u").type = "email";
$("u").inputMode = "email";
$("u").autocomplete = "username";
$("u").placeholder = "tu-correo@ejemplo.com";
$("pw").autocomplete = "current-password";

$("lb").onclick = async () => {
  const button = $("lb");
  button.disabled = true;
  $("le").textContent = "";
  try {
    const client = await supaClient();
    const { error } = await client.auth.signInWithPassword({
      email: $("u").value.trim(),
      password: $("pw").value,
    });
    if (error) throw error;
    await start();
  } catch (e) {
    console.error("No se pudo iniciar sesión:", e);
    $("le").textContent = `No se pudo iniciar sesión: ${e.message}`;
  } finally {
    button.disabled = false;
  }
};
$("pw").onkeydown = (e) => {
  if (e.key === "Enter") $("lb").click();
};

$("toggle-password").onclick = () => {
  const password = $("pw");
  const isVisible = password.type === "text";
  password.type = isVisible ? "password" : "text";
  $("toggle-password").textContent = isVisible ? "Mostrar" : "Ocultar";
  $("toggle-password").setAttribute("aria-pressed", String(!isVisible));
  password.focus();
};
