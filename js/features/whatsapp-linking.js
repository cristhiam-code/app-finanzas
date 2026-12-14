// Prototipo aislado del vínculo seguro entre una cuenta NÚCLEO y WhatsApp.
// No usa almacenamiento persistente. En producción, este estado debe vivir en
// servidor/DB con restricciones únicas, límites de intentos y transacciones.
(function (root) {
  "use strict";

  function normalizePhone(value) {
    const phone = String(value || "").trim();
    return /^\\+[1-9]\\d{7,14}$/.test(phone) ? phone : null;
  }

  function createLinkingManager(options) {
    const config = options || {};
    const ttlMs = Number.isFinite(config.ttlMs) && config.ttlMs > 0 ? config.ttlMs : 10 * 60 * 1000;
    const now = typeof config.now === "function" ? config.now : () => Date.now();
    // Se exigen proveedores criptográficos seguros: no hay fallback a Math.random
    // ni almacenamiento del código en texto plano.
    if (typeof config.generateCode !== "function" || typeof config.hashCode !== "function" || typeof config.generateChallengeId !== "function") {
      throw new TypeError("Se requieren generateCode, generateChallengeId y hashCode seguros del entorno servidor.");
    }
    const challenges = new Map();
    const linksByPhone = new Map();
    const linksByUser = new Map();

    function purgeExpired(at) {
      for (const [id, challenge] of challenges) {
        if (challenge.expiresAt <= at) challenges.delete(id);
      }
    }

    async function createChallenge(input) {
      const userId = String(input?.authenticatedUserId || "").trim();
      if (!userId) return { status: "invalid_context", message: "Debes iniciar sesión en NÚCLEO para conectar WhatsApp." };
      if (linksByUser.has(userId)) return { status: "already_linked", message: "Esta cuenta ya tiene un WhatsApp vinculado." };
      const at = now();
      purgeExpired(at);
      for (const [id, challenge] of challenges) {
        if (challenge.userId === userId) challenges.delete(id);
      }
      let code;
      let codeHash;
      // Evita que dos desafíos activos compartan un código y puedan vincular
      // el número a la cuenta equivocada.
      for (let attempt = 0; attempt < 5; attempt += 1) {
        code = String(await config.generateCode());
        if (!/^\\d{6}$/.test(code)) throw new TypeError("generateCode debe devolver exactamente seis dígitos.");
        codeHash = await config.hashCode(code);
        if (typeof codeHash !== "string" || !codeHash) throw new TypeError("hashCode debe devolver un hash no vacío.");
        if (![...challenges.values()].some(challenge => challenge.codeHash === codeHash)) break;
        code = null;
      }
      if (!code) return { status: "code_generation_conflict", message: "No se pudo generar un código único. Inténtalo de nuevo." };
      const challengeId = String(await config.generateChallengeId());
      if (!challengeId || challenges.has(challengeId)) throw new TypeError("El identificador del desafío debe ser único.");
      const expiresAt = at + ttlMs;
      challenges.set(challengeId, { userId, codeHash, expiresAt });
      return { status: "code_created", challengeId, code, expiresAt, message: "Envía este código desde el número de WhatsApp que deseas vincular. Es de un solo uso y vence pronto." };
    }

    async function verifyAndLink(input) {
      const code = String(input?.code || "").trim();
      const phone = normalizePhone(input?.phoneE164);
      if (input?.webhookVerified !== true) return { status: "untrusted_webhook", message: "No se aceptó la solicitud porque el origen de WhatsApp no está verificado." };
      if (!/^\\d{6}$/.test(code) || !phone) return { status: "invalid_input", message: "El código o el número de WhatsApp no tiene un formato válido." };
      const at = now();
      purgeExpired(at);
      const suppliedHash = await config.hashCode(code);
      const match = [...challenges.entries()].find(([, challenge]) => challenge.codeHash === suppliedHash);
      if (!match) return { status: "invalid_or_expired_code", message: "El código no es válido o ya venció. Genera uno nuevo desde NÚCLEO." };
      const [challengeId, challenge] = match;
      if (linksByPhone.has(phone)) return { status: "phone_already_linked", message: "Este número ya está vinculado a una cuenta NÚCLEO." };
      if (linksByUser.has(challenge.userId)) return { status: "account_already_linked", message: "Esta cuenta ya tiene un número vinculado." };
      // El desafío se consume antes de crear el vínculo: no puede reutilizarse.
      challenges.delete(challengeId);
      const link = { userId: challenge.userId, phoneE164: phone, linkedAt: at };
      linksByPhone.set(phone, link);
      linksByUser.set(challenge.userId, link);
      return { status: "linked", phoneE164: phone, message: "WhatsApp quedó vinculado a tu cuenta NÚCLEO." };
    }

    function getLink(input) {
      const userId = String(input?.authenticatedUserId || "").trim();
      if (!userId) return null;
      const link = linksByUser.get(userId);
      return link ? { phoneE164: link.phoneE164, linkedAt: link.linkedAt } : null;
    }

    function unlink(input) {
      const userId = String(input?.authenticatedUserId || "").trim();
      if (!userId) return { status: "invalid_context" };
      const link = linksByUser.get(userId);
      if (!link) return { status: "not_linked" };
      linksByUser.delete(userId);
      linksByPhone.delete(link.phoneE164);
      return { status: "unlinked", message: "WhatsApp fue desvinculado de tu cuenta NÚCLEO." };
    }

    return { createChallenge, verifyAndLink, getLink, unlink };
  }

  const api = { normalizePhone, createLinkingManager };
  root.NucleoWhatsAppLinking = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
