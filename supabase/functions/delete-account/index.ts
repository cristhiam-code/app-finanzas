import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async request => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (request.method !== "POST") {
    return new Response(JSON.stringify({ error: "Método no permitido." }), {
      status: 405,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const authHeader = request.headers.get("Authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    return new Response(JSON.stringify({ error: "Sesión no válida." }), {
      status: 401,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !anonKey || !serviceRoleKey) {
      throw new Error("La configuración del servidor de eliminación no está completa.");
    }

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false },
    });
    const accessToken = authHeader.slice("Bearer ".length).trim();
    const { data: userData, error: userError } = await userClient.auth.getUser(accessToken);
    if (userError || !userData.user) {
      return new Response(JSON.stringify({ error: "Sesión no válida." }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // La función exige una autenticación reciente, comprobada en el JWT validado
    // por Supabase. La validación del formulario del navegador no es suficiente.
    const { data: claimsData, error: claimsError } = await userClient.auth.getClaims(accessToken);
    const authTime = Number(claimsData?.claims?.auth_time);
    const ageSeconds = Math.floor(Date.now() / 1000) - authTime;
    if (claimsError || !Number.isFinite(authTime) || ageSeconds < 0 || ageSeconds > 300) {
      return new Response(JSON.stringify({
        error: "Por seguridad, vuelve a confirmar tu contraseña antes de eliminar la cuenta.",
        code: "RECENT_AUTH_REQUIRED",
      }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const body = await request.json().catch(() => ({}));
    if (body.confirmation !== "ELIMINAR MI CUENTA") {
      return new Response(JSON.stringify({ error: "La confirmación no coincide." }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false },
    });
    const { error: deleteError } = await adminClient.auth.admin.deleteUser(userData.user.id);
    if (deleteError) throw deleteError;

    console.log(JSON.stringify({
      event: "account_deleted",
      accountIdHash: await sha256(userData.user.id),
      timestamp: new Date().toISOString(),
    }));

    return new Response(JSON.stringify({ deleted: true }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    console.error("No se pudo eliminar la cuenta:", error);
    return new Response(JSON.stringify({
      error: "No se pudo completar la eliminación. La cuenta no fue confirmada.",
    }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});

async function sha256(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest)).map(byte => byte.toString(16).padStart(2, "0")).join("");
}
