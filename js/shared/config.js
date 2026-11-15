// SUPABASE DE PRUEBAS: este archivo solo apunta al proyecto gratuito de desarrollo.
// La clave publishable es pública; nunca incluyas una service_role key.
const SUPA_URL = "https://bgkdyrctlzynaqepusej.supabase.co";
const SUPA_KEY = "sb_publishable_28ikP-f55PK365ykcdtYrw_rBCR7zNA";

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
