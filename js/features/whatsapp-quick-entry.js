// Motor conversacional aislado para entrada rápida por WhatsApp.
// No persiste datos ni realiza llamadas de red. La persistencia requiere una
// futura integración autenticada y validada del lado del servidor.
(function (root) {
  "use strict";
  const DEFAULT_CATEGORIES = ["Arriendo", "Intereses", "Mercado", "Mecateo", "Ropa", "Servicios", "Transporte", "Colegio", "Salud", "Otros"];
  const normalize = value => String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
  const MENU = ["¡Hola! Soy el asistente de NÚCLEO.", "Puedo ayudarte a:", "1. Registrar un gasto.", "2. Registrar un ingreso.", "3. Consultar tus finanzas.", "", "Ejemplo: Gasté 15.000 en mercado."].join("\n");
  const AMOUNT_PATTERN = /(?:\$\s*)?(\d{1,3}(?:[.,]\d{3})+|\d+)(?:\s*(mil))?/gi;

  function parseAmount(text) {
    const matches = [...String(text ?? "").matchAll(AMOUNT_PATTERN)];
    if (matches.length !== 1) return null;
    const match = matches[0];
    const amount = Number(match[1].replace(/[.,]/g, "")) * (match[2] ? 1000 : 1);
    return Number.isSafeInteger(amount) && amount > 0 ? amount : null;
  }
  function countAmounts(text) {
    return [...String(text ?? "").matchAll(AMOUNT_PATTERN)].length;
  }
  function detectIntent(text) {
    const value = normalize(text);
    const expense = /\b(gaste|pague|compre|consumi|me cobraron|pague por)\b/.test(value);
    const loan = /\b(me prestaron|recibi un prestamo|recibi prestamo|desembolso de prestamo)\b/.test(value);
    const own = /\b(me pagaron|gane|ingreso|me consignaron|salario|sueldo|recibi|vendi)\b/.test(value);
    if ((expense && (loan || own)) || (loan && own)) return { type: "ambiguous" };
    if (expense) return { type: "expense", kind: null };
    if (loan) return { type: "income", kind: "loan" };
    if (own) {
      const explicitOwn = /\b(gane|ingreso|salario|sueldo)\b/.test(value);
      return { type: "income", kind: explicitOwn ? "own" : null };
    }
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
      .replace(AMOUNT_PATTERN, " ")
      .replace(/\b(gaste|pague|compre|consumi|me cobraron|recibi|me pagaron|gane|vendi|ingreso|me consignaron|salario|sueldo|me prestaron|recibi un prestamo|recibi prestamo|desembolso de prestamo|en|por|de|un|una|el|la|mil|y)\b/gi, " ")
      .replace(/[,$]/g, " ").replace(/\s+/g, " ").trim();
  }
  function resultForMovement(movement) {
    if (!movement.amount) return { status: "awaiting_amount", movement, message: "¿De cuánto fue el movimiento? Envíame el valor en pesos." };
    if (movement.type === "expense" && !movement.category) return { status: "awaiting_category", movement, message: "¿En qué categoría lo registramos? Dime una categoría de tu NÚCLEO." };
    if (movement.type === "income" && !movement.kind) return { status: "awaiting_income_kind", movement, message: "Para clasificarlo correctamente: ¿es ingreso propio (tu ganancia neta), un préstamo recibido o una devolución de dinero?" };
    if (!movement.description) return { status: "awaiting_description", movement, message: "¿Cuál fue el concepto o de dónde vino el dinero?" };
    return {
      status: "awaiting_confirmation", movement,
      message: [
        "Voy a preparar este movimiento:",
        movement.type === "expense" ? "Tipo: Gasto" : movement.kind === "loan" ? "Tipo: Préstamo recibido" : "Tipo: Ingreso propio (valor neto)",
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
    if (/\b(me devolvieron|me reembolsaron|me reintegraron|devolucion|reembolso)\b/.test(value)) return { status: "unsupported_refund", message: "Una devolución no debe contarse como ingreso propio. Este prototipo aún no tiene un tipo específico para registrar devoluciones, así que no guardaré ese movimiento." };
    const intent = detectIntent(original);
    if (intent?.type === "ambiguous") return { status: "ambiguous_intent", message: "Veo más de un tipo de movimiento en tu mensaje. Envíame cada gasto o ingreso por separado para evitar registros incorrectos." };
    if (!intent) return { status: "unknown_intent", message: "No identifiqué si quieres registrar un gasto o un ingreso. Puedes escribir, por ejemplo: “Gasté 15.000 en mercado”." };
    if (countAmounts(original) > 1) return { status: "multiple_amounts", message: "Tu mensaje parece incluir más de un valor o movimiento. Para evitar errores, registra cada movimiento en un mensaje separado." };
    if (intent.type === "income" && /\b(vendi)\b/.test(value)) {
      return {
        status: "awaiting_amount",
        movement: { type: "income", kind: "own", amount: null, category: null, description: "ganancia neta de venta", date: null },
        message: "Para NÚCLEO no registramos el total vendido como ingreso propio. ¿Cuánto fue tu ganancia neta después de descontar el costo de los productos?"
      };
    }
    const movement = {
      type: intent.type, kind: intent.kind, amount: parseAmount(original),
      category: intent.type === "expense" ? findCategory(original, categories) : null,
      description: cleanDescription(original), date: null
    };
    return resultForMovement(movement);
  }
  function handleReply(pending, reply, categories) {
    if (!pending || !pending.movement) return parseMessage(reply, categories);
    const value = normalize(reply);
    const movement = { ...pending.movement };
    if (/^(no|cancelar|cancela|anular)$/.test(value)) return { status: "cancelled", message: "No registré ningún movimiento. Puedes enviar otro cuando quieras." };
    if (pending.status === "awaiting_amount") {
      movement.amount = parseAmount(reply);
      if (!movement.amount) return { ...pending, message: "No pude identificar un único valor válido. Envíalo en pesos, por ejemplo: 15.000." };
      return resultForMovement(movement);
    }
    if (pending.status === "awaiting_category") {
      movement.category = findCategory(reply, categories);
      if (!movement.category) return { ...pending, message: "No reconozco esa categoría. Indícame una categoría existente en tu NÚCLEO." };
      if (!movement.description) movement.description = normalize(movement.category);
      return resultForMovement(movement);
    }
    if (pending.status === "awaiting_income_kind") {
      if (/\b(prestamo|me prestaron)\b/.test(value)) movement.kind = "loan";
      else if (/\b(ingreso propio|ganancia neta|salario|sueldo)\b/.test(value)) movement.kind = "own";
      else if (/\b(devolucion|reembolso|me devolvieron)\b/.test(value)) {
        return { status: "unsupported_refund", message: "Una devolución no debe contarse como ingreso propio. Este prototipo aún no tiene un tipo específico para registrar devoluciones, así que no guardaré ese movimiento." };
      } else return { ...pending, message: "Responde: ingreso propio, préstamo o devolución." };
      return resultForMovement(movement);
    }
    if (pending.status === "awaiting_description") {
      movement.description = String(reply ?? "").trim();
      if (!movement.description) return { ...pending, message: "Escribe un concepto breve para identificar el movimiento." };
      return resultForMovement(movement);
    }
    if (pending.status === "awaiting_confirmation") {
      if (/^(si|confirmar|confirmo)$/.test(value)) {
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
