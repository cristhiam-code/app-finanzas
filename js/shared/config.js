// SUPABASE: la anon key es pública; la seguridad depende de las políticas RLS.
// Nunca pegues aquí una service_role key ni una secret key.
const SUPA_URL = "https://cdjosmnezexndxuiaktw.supabase.co";
const SUPA_KEY = "sb_publishable_qqz_GcoaxaVuKn-tj6WvYg_fA0ySWrH";

// Categorías por defecto de gastos (puedes cambiarlas luego en el botón "Categorías")
const CATS = [
  "Arriendo",
  "Intereses",
  "Mercado",
  "Mecateo",
  "Ropa",
  "Servicios",
  "Transporte",
  "Colegio",
  "Salud",
  "Otros",
];
const T = [
  ["cuota", "Cuota"],
  ["capital", "Capital"],
  ["interes", "Interés"],
];

// No guardes datos personales ni financieros en archivos publicados.
const SEED = { debts: {}, settings: { goal: { value: 0 } } };
