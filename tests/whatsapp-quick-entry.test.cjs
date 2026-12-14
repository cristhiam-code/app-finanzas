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
