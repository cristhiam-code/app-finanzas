// Motor conversacional inicial para registrar movimientos desde WhatsApp.
// No realiza llamadas de red ni escribe en Supabase: devuelve registros compatibles
// con las colecciones actuales para que una futura Edge Function los persista
// después de autenticar al usuario y verificar su confirmación.
(function (root) {
  "use strict";
  const DEFAULT_CATEGORIES = ["Arriendo", "Intereses", "Mercado", "Mecateo", "Ropa", "Servicios", "Transporte", "Colegio", "Salud", "Otros"];
  const normalize = value => String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
  const MENU = ["¡Hola! Soy el asistente de NÚCLEO.", "Puedo ayudarte a:", "1. Registrar un gasto.", "2. Registrar un ingreso.", "3. Consultar tus finanzas.", "", "Ejemplo: Gasté 15.000 en mercado."].join("\n");

  function parseAmount(text) {
    const match = String(text ?? "").match(/(?:\$\s*)?(\d{1,3}(?:[.,]\d{3})+|\d+)(?:\s*(mil))?/i);
    if (!match) return null;
    const amount = Number(match[1].replace(/[.,]/g, "")) * (match[2] ? 1000 : 1);
    return Number.isSafeInteger(amount) && amount > 0 ? amount : null;
  }
  function detectIntent(text) {
    const value = normalize(text);
    if (/\b(me prestaron|recibi un prestamo|recibi prestamo|desembolso de prestamo)\b/.test(value)) return { type: "income", kind: "loan" };
    if (/\b(gaste|pague|compre|consumi|me cobraron|pague por)\b/.test(value)) return { type: "expense", kind: null };
    if (/\b(recibi|me pagaron|gane|vendi|ingreso|me consignaron|salario|sueldo)\b/.test(value)) return { type: "income", kind: "own" };
    return null;
  }
  function findCategory(text, categories) {
    const value = normalize(text);
    const available = Array.isArray(categories) && categories.length ? categories : DEFAULT_CATEGORIES;
    return available.find(category => {
      const candidate = normalize(category);
      return candidate && (" " + value + " ").includes(" " + candidate + " ");
    }) || null;
  }
  function cleanDescription(text) {
    return normalize(text)
      .replace(/(?:\$\s*)?\d{1,3}(?:[.,]\d{3})+|(?:\$\s*)?\d+/g, " ")
      .replace(/\b(gaste|pague|compre|consumi|me cobraron|recibi|me pagaron|gane|vendi|ingreso|me consignaron|salario|sueldo|me prestaron|recibi un prestamo|recibi prestamo|desembolso de prestamo|en|por|de|un|una|el|la)\b/gi, " ")
      .replace(/[,$]/g, " ").replace(/\s+/g, " ").trim();
  }
  function resultForMovement(movement) {
    if (!movement.amount) return { status: "awaiting_amount", movement, message: "¿De cuánto fue el movimiento? Envíame el valor en pesos." };
    if (movement.type === "expense" && !movement.category) return { status: "awaiting_category", movement, message: "¿En qué categoría lo registramos? Dime una categoría de tu NÚCLEO." };
    if (!movement.description) return { status: "awaiting_description", movement, message: "¿Cuál fue el concepto o de dónde vino el dinero?" };
    return {
      status: "awaiting_confirmation", movement,
      message: [
        "Voy a preparar este movimiento:",
        movement.type === "expense" ? "Tipo: Gasto" : movement.kind === "loan" ? "Tipo: Préstamo recibido" : "Tipo: Ingreso propio",
        "Valor: $" + movement.amount.toLocaleString("es-CO"),
        movement.type === "expense" ? "Categoría: " + movement.category : "Concepto: " + movement.description,
        movement.type === "expense" ? "Concepto: " + movement.description : "",
        "", "¿Confirmas el registro? Responde SÍ o NO."
      ].filter(Boolean).join("\n")
    };
  }
  function parseMessage(text, categories) {
    const original = String(text ?? "").trim();
    const value = normalize(original);
    if (!value || /^(hola|buenas|buenos dias|buenas tardes|buenas noches|hey|menu|ayuda)$/.test(value)) return { status: "menu", message: MENU };
    if (/^(3|consultar|consulta|ver mis finanzas)$/.test(value)) return { status: "not_supported", message: "La consulta de saldos y deudas todavía no está habilitada en este prototipo." };
    const intent = detectIntent(original);
    if (!intent) return { status: "unknown_intent", message: "No identifiqué si quieres registrar un gasto o un ingreso. Puedes escribir, por ejemplo: “Gasté 15.000 en mercado”." };
    return resultForMovement({
      type: intent.type, kind: intent.kind, amount: parseAmount(original),
      category: intent.type === "expense" ? findCategory(original, categories) : null,
      description: cleanDescription(original), date: null
    });
  }
  function handleReply(pending, reply, categories) {
    if (!pending || !pending.movement) return parseMessage(reply, categories);
    const value = normalize(reply);
    const movement = { ...pending.movement };
    if (/^(no|cancelar|cancela|anular)$/.test(value)) return { status: "cancelled", message: "No registré ningún movimiento. Puedes enviar otro cuando quieras." };
    if (pending.status === "awaiting_amount") {
      movement.amount = parseAmount(reply);
      if (!movement.amount) return { ...pending, message: "No pude identificar el valor. Envíalo en pesos, por ejemplo: 15.000." };
      return resultForMovement(movement);
    }
    if (pending.status === "awaiting_category") {
      movement.category = findCategory(reply, categories);
      if (!movement.category) return { ...pending, message: "No reconozco esa categoría. Indícame una categoría existente en tu NÚCLEO." };
      if (!movement.description) movement.description = movement.category;
      return resultForMovement(movement);
    }
    if (pending.status === "awaiting_description") {
      movement.description = String(reply ?? "").trim();
      if (!movement.description) return { ...pending, message: "Escribe un concepto breve para identificar el movimiento." };
      return resultForMovement(movement);
    }
    if (pending.status === "awaiting_confirmation") {
      if (/^(si|confirmar|confirmo|1)$/.test(value)) {
        const date = movement.date || null;
        const record = movement.type === "expense"
          ? { collection: "expenses", id: null, data: { date, cat: movement.category, amount: movement.amount, note: movement.description } }
          : { collection: "incomes", id: null, data: { date, source: movement.description, gross: movement.amount, kind: movement.kind || "own" } };
        return { status: "confirmed", record, requiresPersistence: true, message: "Confirmado. El prototipo preparó el movimiento, pero todavía no lo guardó en tu cuenta." };
      }
      return { ...pending, message: "Para evitar errores, responde SÍ para confirmar o NO para cancelar." };
    }
    return parseMessage(reply, categories);
  }
  const api = { DEFAULT_CATEGORIES, MENU, normalize, parseAmount, detectIntent, findCategory, parseMessage, handleReply };
  root.NucleoWhatsAppQuickEntry = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
