const assert = require("node:assert/strict");
const test = require("node:test");
const WhatsApp = require("../js/features/whatsapp-quick-entry.js");
const categories = ["Mercado", "Transporte", "Arriendo", "Salud"];

test("a greeting never creates a movement", () => {
  const result = WhatsApp.parseMessage("Hola", categories);
  assert.equal(result.status, "menu");
  assert.match(result.message, /Registrar un gasto/);
});
test("parses a common expense and waits for confirmation", () => {
  const result = WhatsApp.parseMessage("Gasté 15.000 en mercado", categories);
  assert.equal(result.status, "awaiting_confirmation");
  assert.equal(result.movement.type, "expense");
  assert.equal(result.movement.amount, 15000);
  assert.equal(result.movement.category, "Mercado");
});
test("asks for category when it cannot identify one", () => {
  const result = WhatsApp.parseMessage("Gasté 30.000", categories);
  assert.equal(result.status, "awaiting_category");
  assert.equal(result.movement.amount, 30000);
});
test("asks for amount when it is missing", () => {
  const result = WhatsApp.parseMessage("Gasté en mercado", categories);
  assert.equal(result.status, "awaiting_amount");
  assert.equal(result.movement.category, "Mercado");
});
test("supports a category answer and then asks for confirmation", () => {
  const first = WhatsApp.parseMessage("Gasté 30.000", categories);
  const second = WhatsApp.handleReply(first, "Transporte", categories);
  assert.equal(second.status, "awaiting_confirmation");
  assert.equal(second.movement.category, "Transporte");
});
test("supports an amount answer and then asks for confirmation", () => {
  const first = WhatsApp.parseMessage("Gasté en mercado", categories);
  const second = WhatsApp.handleReply(first, "22.500", categories);
  assert.equal(second.status, "awaiting_confirmation");
  assert.equal(second.movement.amount, 22500);
});
test("confirmation produces the existing NÚCLEO expense shape", () => {
  const pending = WhatsApp.parseMessage("Gasté 15.000 en mercado", categories);
  const result = WhatsApp.handleReply(pending, "Sí", categories);
  assert.equal(result.status, "confirmed");
  assert.equal(result.record.collection, "expenses");
  assert.deepEqual(
    { cat: result.record.data.cat, amount: result.record.data.amount, note: result.record.data.note },
    { cat: "Mercado", amount: 15000, note: "mercado" }
  );
  assert.equal(result.record.data.date, null);
  assert.equal(result.record.id, null);
  assert.equal(result.requiresPersistence, true);
});
test("a received loan is not classified as own income", () => {
  const result = WhatsApp.parseMessage("Me prestaron 300.000", categories);
  assert.equal(result.status, "awaiting_description");
  assert.equal(result.movement.kind, "loan");
  assert.equal(result.movement.amount, 300000);
});
test("confirmation of a loan preserves kind=loan in the income record", () => {
  const pending = WhatsApp.parseMessage("Me prestaron 300.000", categories);
  const described = WhatsApp.handleReply(pending, "Préstamo de un familiar", categories);
  const confirmed = WhatsApp.handleReply(described, "Sí", categories);
  assert.equal(confirmed.status, "confirmed");
  assert.equal(confirmed.record.collection, "incomes");
  assert.equal(confirmed.record.data.kind, "loan");
});
test("unknown messages are not recorded", () => {
  assert.equal(WhatsApp.parseMessage("¿Cómo estás?", categories).status, "unknown_intent");
});
test("a negative confirmation cancels without producing a record", () => {
  const pending = WhatsApp.parseMessage("Gasté 15.000 en mercado", categories);
  const result = WhatsApp.handleReply(pending, "No", categories);
  assert.equal(result.status, "cancelled");
  assert.equal("record" in result, false);
});

test("a generic received amount asks whether it is own income or a loan", () => {
  const result = WhatsApp.parseMessage("Recibí 200.000", categories);
  assert.equal(result.status, "awaiting_income_kind");
  assert.equal(result.movement.kind, null);
});
test("a repayment or refund is not recorded as own income", () => {
  const result = WhatsApp.parseMessage("Me devolvieron 50.000", categories);
  assert.equal(result.status, "unsupported_refund");
});
test("a sale asks for net earnings instead of recording gross sales", () => {
  const result = WhatsApp.parseMessage("Vendí 300.000", categories);
  assert.equal(result.status, "awaiting_amount");
});
test("a message containing two movements is not parsed as one", () => {
  const result = WhatsApp.parseMessage("Gasté 15.000 en mercado y 20.000 en transporte", categories);
  assert.equal(result.status, "multiple_amounts");
});
test("a message mixing income and expense intents is rejected", () => {
  const result = WhatsApp.parseMessage("Recibí 300.000 y pagué 100.000", categories);
  assert.equal(result.status, "ambiguous_intent");
});
test("amount parsing supports million values and the mil suffix", () => {
  assert.equal(WhatsApp.parseAmount("1.500.000"), 1500000);
  assert.equal(WhatsApp.parseAmount("30 mil"), 30000);
});
test("custom user categories are recognized", () => {
  const result = WhatsApp.parseMessage("Gasté 18.000 en veterinaria", ["Veterinaria"]);
  assert.equal(result.status, "awaiting_confirmation");
  assert.equal(result.movement.category, "Veterinaria");
});
test("an invalid answer to income classification does not advance", () => {
  const pending = WhatsApp.parseMessage("Recibí 200.000", categories);
  const result = WhatsApp.handleReply(pending, "No sé", categories);
  assert.equal(result.status, "awaiting_income_kind");
});
test("a confirmed loan remains a loan and not own income", () => {
  const pending = WhatsApp.parseMessage("Me prestaron 300.000", categories);
  const described = WhatsApp.handleReply(pending, "Préstamo familiar", categories);
  const confirmed = WhatsApp.handleReply(described, "Sí", categories);
  assert.equal(confirmed.record.data.kind, "loan");
});

test("a sale flow asks for net earnings and accepts that amount", () => {
  const pending = WhatsApp.parseMessage("Vendí 300.000", categories);
  assert.equal(pending.status, "awaiting_amount");
  assert.equal(pending.movement.amount, null);
  const result = WhatsApp.handleReply(pending, "80.000", categories);
  assert.equal(result.status, "awaiting_confirmation");
  assert.equal(result.movement.amount, 80000);
  assert.equal(result.movement.kind, "own");
});


test("conversation manager keeps a pending movement between messages", () => {
  const manager = WhatsApp.createConversationManager({ now: () => 1000 });
  const first = manager.processMessage({
    conversationId: "wa:+573001", authenticatedUserId: "user-1",
    messageId: "wamid-1", text: "Gasté 30.000", categories
  });
  assert.equal(first.status, "awaiting_category");
  assert.equal(manager.getState({ conversationId: "wa:+573001", authenticatedUserId: "user-1" }).status, "awaiting_category");
  const second = manager.processMessage({
    conversationId: "wa:+573001", authenticatedUserId: "user-1",
    messageId: "wamid-2", text: "Mercado", categories
  });
  assert.equal(second.status, "awaiting_confirmation");
  assert.equal(second.movement.amount, 30000);
  assert.equal(second.movement.category, "Mercado");
});

test("conversation state is isolated between users and conversations", () => {
  const manager = WhatsApp.createConversationManager();
  manager.processMessage({ conversationId: "wa:1", authenticatedUserId: "user-1", messageId: "m1", text: "Gasté 30.000", categories });
  manager.processMessage({ conversationId: "wa:2", authenticatedUserId: "user-2", messageId: "m2", text: "Gasté en mercado", categories });
  assert.equal(manager.getState({ conversationId: "wa:1", authenticatedUserId: "user-1" }).status, "awaiting_category");
  assert.equal(manager.getState({ conversationId: "wa:2", authenticatedUserId: "user-2" }).status, "awaiting_amount");
  assert.equal(manager.getState({ conversationId: "wa:1", authenticatedUserId: "user-2" }), null);
});

test("a conversation cannot be taken over by a different authenticated user", () => {
  const manager = WhatsApp.createConversationManager();
  manager.processMessage({ conversationId: "wa:shared", authenticatedUserId: "user-1", messageId: "m1", text: "Gasté 30.000", categories });
  const result = manager.processMessage({ conversationId: "wa:shared", authenticatedUserId: "user-2", messageId: "m2", text: "Mercado", categories });
  assert.equal(result.status, "identity_conflict");
  assert.equal(manager.getState({ conversationId: "wa:shared", authenticatedUserId: "user-1" }).status, "awaiting_category");
});

test("replayed message IDs are ignored and cannot confirm twice", () => {
  const manager = WhatsApp.createConversationManager();
  const input = { conversationId: "wa:1", authenticatedUserId: "user-1", messageId: "m1", text: "Gasté 15.000 en mercado", categories };
  manager.processMessage(input);
  const confirmation = { ...input, messageId: "m2", text: "Sí" };
  assert.equal(manager.processMessage(confirmation).status, "confirmed");
  assert.equal(manager.processMessage(confirmation).status, "duplicate_message");
  assert.equal(manager.getState({ conversationId: "wa:1", authenticatedUserId: "user-1" }), null);
});

test("pending conversation expires after its configured TTL", () => {
  let clock = 1000;
  const manager = WhatsApp.createConversationManager({ ttlMs: 500, now: () => clock });
  manager.processMessage({ conversationId: "wa:1", authenticatedUserId: "user-1", messageId: "m1", text: "Gasté 30.000", categories });
  clock = 1600;
  assert.equal(manager.getState({ conversationId: "wa:1", authenticatedUserId: "user-1" }), null);
  const reply = manager.processMessage({ conversationId: "wa:1", authenticatedUserId: "user-1", messageId: "m2", text: "Mercado", categories });
  assert.equal(reply.status, "unknown_intent");
});

test("a pending conversation can be explicitly cancelled", () => {
  const manager = WhatsApp.createConversationManager();
  manager.processMessage({ conversationId: "wa:1", authenticatedUserId: "user-1", messageId: "m1", text: "Gasté 30.000", categories });
  assert.equal(manager.cancelConversation({ conversationId: "wa:1", authenticatedUserId: "user-1" }).status, "cancelled");
  assert.equal(manager.getState({ conversationId: "wa:1", authenticatedUserId: "user-1" }), null);
});

test("conversation manager rejects missing trusted identity or message identifiers", () => {
  const manager = WhatsApp.createConversationManager();
  assert.equal(manager.processMessage({ conversationId: "wa:1", messageId: "m1", text: "Hola" }).status, "invalid_context");
  assert.equal(manager.processMessage({ conversationId: "wa:1", authenticatedUserId: "user-1", text: "Hola" }).status, "invalid_context");
});
