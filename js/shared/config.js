// Configuración por entorno para NÚCLEO Finanzas.
// Producción solo se selecciona en el dominio oficial; previews y localhost usan TEST.
// Las publishable keys son públicas. Nunca incluir service_role ni secret keys.

const NUCLEO_ENVIRONMENTS = {
  production: {
    url: "https://cdjosmnezexndxuiaktw.supabase.co",
    key: "sb_publishable_qqz_GcoaxaVuKn-tj6WvYg_fA0ySWrH",
  },
  test: {
    url: "https://bgkdyrctlzynaqepusej.supabase.co",
    key: "sb_publishable_28ikP-f55PK365ykcdtYrw_rBCR7zNA",
  },
};

// Único dominio verificado actualmente como Production en Vercel.
// Los aliases de Preview y dominios antiguos deben permanecer en TEST.
const NUCLEO_PRODUCTION_HOSTS = new Set([
  "app-finanzas-drosalud.vercel.app",
  "app-finanzas-one-lilac.vercel.app",
]);

const NUCLEO_HOST = window.location.hostname.toLowerCase();
const NUCLEO_ENV = NUCLEO_PRODUCTION_HOSTS.has(NUCLEO_HOST)
  ? "production"
  : "test";

const SUPA_URL = NUCLEO_ENVIRONMENTS[NUCLEO_ENV].url;
const SUPA_KEY = NUCLEO_ENVIRONMENTS[NUCLEO_ENV].key;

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
