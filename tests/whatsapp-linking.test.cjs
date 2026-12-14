const assert = require("node:assert/strict");
const test = require("node:test");
const Linking = require("../js/features/whatsapp-linking.js");

function makeManager(options = {}) {
  let codeSequence = 100000;
  let idSequence = 0;
  return Linking.createLinkingManager({
    now: options.now || (() => 1000),
    ttlMs: options.ttlMs,
    generateCode: () => String(codeSequence++),
    generateChallengeId: () => "challenge-" + (++idSequence),
    hashCode: async code => "test-hash:" + code
  });
}

test("normalizes only E.164 phone numbers", () => {
  assert.equal(Linking.normalizePhone("+573001234567"), "+573001234567");
  assert.equal(Linking.normalizePhone("3001234567"), null);
  assert.equal(Linking.normalizePhone("+57 3001234567"), null);
});

test("requires secure code, challenge ID and hash providers", () => {
  assert.throws(() => Linking.createLinkingManager(), /generateCode/);
});

test("requires an authenticated NÚCLEO account to create a challenge", async () => {
  const manager = makeManager();
  assert.equal((await manager.createChallenge({})).status, "invalid_context");
});

test("a code cannot link a phone until the webhook origin is verified", async () => {
  const manager = makeManager();
  const challenge = await manager.createChallenge({ authenticatedUserId: "user-1" });
  const result = await manager.verifyAndLink({ code: challenge.code, phoneE164: "+573001234567", webhookVerified: false });
  assert.equal(result.status, "untrusted_webhook");
  assert.equal(manager.getLink({ authenticatedUserId: "user-1" }), null);
});

test("a verified WhatsApp sender is linked to the account that created the code", async () => {
  const manager = makeManager();
  const challenge = await manager.createChallenge({ authenticatedUserId: "user-1" });
  const result = await manager.verifyAndLink({ code: challenge.code, phoneE164: "+573001234567", webhookVerified: true });
  assert.equal(result.status, "linked");
  assert.equal(result.phoneE164, "+573001234567");
  assert.equal(manager.getLink({ authenticatedUserId: "user-1" }).phoneE164, "+573001234567");
  assert.equal(manager.getLink({ authenticatedUserId: "user-2" }), null);
});

test("a challenge is single-use", async () => {
  const manager = makeManager();
  const challenge = await manager.createChallenge({ authenticatedUserId: "user-1" });
  assert.equal((await manager.verifyAndLink({ code: challenge.code, phoneE164: "+573001234567", webhookVerified: true })).status, "linked");
  const replay = await manager.verifyAndLink({ code: challenge.code, phoneE164: "+573009876543", webhookVerified: true });
  assert.equal(replay.status, "invalid_or_expired_code");
});

test("an incorrect code cannot link a phone", async () => {
  const manager = makeManager();
  await manager.createChallenge({ authenticatedUserId: "user-1" });
  const result = await manager.verifyAndLink({ code: "999999", phoneE164: "+573001234567", webhookVerified: true });
  assert.equal(result.status, "invalid_or_expired_code");
});

test("a phone already linked to one account cannot be linked to another", async () => {
  const manager = makeManager();
  const first = await manager.createChallenge({ authenticatedUserId: "user-1" });
  await manager.verifyAndLink({ code: first.code, phoneE164: "+573001234567", webhookVerified: true });
  const second = await manager.createChallenge({ authenticatedUserId: "user-2" });
  const result = await manager.verifyAndLink({ code: second.code, phoneE164: "+573001234567", webhookVerified: true });
  assert.equal(result.status, "phone_already_linked");
});

test("an account cannot create a second active link", async () => {
  const manager = makeManager();
  const first = await manager.createChallenge({ authenticatedUserId: "user-1" });
  await manager.verifyAndLink({ code: first.code, phoneE164: "+573001234567", webhookVerified: true });
  assert.equal((await manager.createChallenge({ authenticatedUserId: "user-1" })).status, "already_linked");
});

test("a new challenge replaces the previous challenge for the same account", async () => {
  const manager = makeManager();
  const first = await manager.createChallenge({ authenticatedUserId: "user-1" });
  const second = await manager.createChallenge({ authenticatedUserId: "user-1" });
  assert.equal((await manager.verifyAndLink({ code: first.code, phoneE164: "+573001234567", webhookVerified: true })).status, "invalid_or_expired_code");
  assert.equal((await manager.verifyAndLink({ code: second.code, phoneE164: "+573001234567", webhookVerified: true })).status, "linked");
});

test("an expired challenge cannot be consumed", async () => {
  let clock = 1000;
  const manager = makeManager({ now: () => clock, ttlMs: 500 });
  const challenge = await manager.createChallenge({ authenticatedUserId: "user-1" });
  clock = 1501;
  const result = await manager.verifyAndLink({ code: challenge.code, phoneE164: "+573001234567", webhookVerified: true });
  assert.equal(result.status, "invalid_or_expired_code");
});

test("an account can unlink its own WhatsApp number and release it", async () => {
  const manager = makeManager();
  const first = await manager.createChallenge({ authenticatedUserId: "user-1" });
  await manager.verifyAndLink({ code: first.code, phoneE164: "+573001234567", webhookVerified: true });
  assert.equal(manager.unlink({ authenticatedUserId: "user-2" }).status, "not_linked");
  assert.equal(manager.unlink({ authenticatedUserId: "user-1" }).status, "unlinked");
  assert.equal(manager.getLink({ authenticatedUserId: "user-1" }), null);
  const second = await manager.createChallenge({ authenticatedUserId: "user-2" });
  assert.equal((await manager.verifyAndLink({ code: second.code, phoneE164: "+573001234567", webhookVerified: true })).status, "linked");
});

test("active challenges cannot share the same six-digit code", async () => {
  const codes = ["123456", "123456", "654321"];
  let id = 0;
  const manager = Linking.createLinkingManager({
    now: () => 1000,
    generateCode: () => codes.shift(),
    generateChallengeId: () => "collision-test-" + (++id),
    hashCode: async code => "test-hash:" + code
  });
  const first = await manager.createChallenge({ authenticatedUserId: "user-1" });
  const second = await manager.createChallenge({ authenticatedUserId: "user-2" });
  assert.equal(first.code, "123456");
  assert.equal(second.code, "654321");
  assert.equal((await manager.verifyAndLink({ code: first.code, phoneE164: "+573001234567", webhookVerified: true })).status, "linked");
  assert.equal((await manager.verifyAndLink({ code: second.code, phoneE164: "+573009876543", webhookVerified: true })).status, "linked");
});
