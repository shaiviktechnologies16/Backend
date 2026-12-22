import test from "node:test";
import assert from "node:assert/strict";
import { resolveSafeHttpTarget } from "../src/common/utils/safe-http-request.util.js";
import {
  signCheckoutAccessToken,
  verifyCheckoutAccessToken,
} from "../src/features/payment/application/services/shaivik-payments.service.js";
import { ResetPasswordUseCase } from "../src/features/admin/admin-auth/application/use-cases/reset-password.usecase.js";
import { DisablePublicAgentUseCase } from "../src/features/agent/application/use-cases/disable-public-agent.usecase.js";
import { AgentToolSchemaService } from "../src/features/agent-tool/application/services/agent-tool-schema.service.js";
import { AgentToolExecutorService } from "../src/features/agent-tool/application/services/agent-tool-executor.service.js";

const payment = {
  paymentId: "pay_test_123",
  applicationId: "app_test_123",
  environment: "TEST",
};

test("checkout token rejects tampering, expiry, and scope mismatches", () => {
  process.env.PAYMENT_CHECKOUT_TOKEN_SECRET = "x".repeat(64);
  const token = signCheckoutAccessToken(payment);
  assert.equal(verifyCheckoutAccessToken(token, payment), true);
  assert.equal(verifyCheckoutAccessToken(`${token}tampered`, payment), false);
  assert.equal(verifyCheckoutAccessToken(undefined, payment), false);
  assert.equal(verifyCheckoutAccessToken("not-a-token", payment), false);
  assert.equal(verifyCheckoutAccessToken(token, { ...payment, paymentId: "other" }), false);
  assert.equal(verifyCheckoutAccessToken(token, { ...payment, applicationId: "other" }), false);
  assert.equal(verifyCheckoutAccessToken(token, { ...payment, environment: "LIVE" }), false);
  const expired = signCheckoutAccessToken({ ...payment, ttlSeconds: -1 });
  assert.equal(verifyCheckoutAccessToken(expired, payment), false);
});

test("safe HTTP target rejects private and metadata address literals", async () => {
  for (const address of [
    "127.0.0.1",
    "0.0.0.0",
    "10.0.0.1",
    "172.16.0.1",
    "192.168.0.1",
    "169.254.169.254",
    "::1",
  ]) {
    await assert.rejects(
      () => resolveSafeHttpTarget(new URL(`http://${address.includes(":") ? `[${address}]` : address}/`)),
      /private|loopback|restricted/i,
    );
  }
});

test("password reset consumes a token before updating the password", async () => {
  let consumeCalls = 0;
  const useCase = new ResetPasswordUseCase({
    adminAuthRepository: {
      updatePassword: async () => {},
    },
    passwordResetTokenRepository: {
      findValid: async () => ({ id: "reset-1", expiresAt: new Date(Date.now() + 60_000), user: { id: "user-1" } }),
      consume: async () => (++consumeCalls === 1),
    },
    passwordService: { hash: async () => "hash" },
    adminSessionRepository: { deleteByUserId: async () => {} },
    tokenHashService: { hash: (value) => value },
  });
  await useCase.execute({ token: "token", newPassword: "strong-password" });
  await assert.rejects(() => useCase.execute({ token: "token", newPassword: "strong-password" }), /invalid or expired/i);
});

test("disabling an agent requires project owner/admin access", async () => {
  let checked = false;
  const useCase = new DisablePublicAgentUseCase({
    agentRepository: { findById: async () => ({ projectId: "project-1", visibility: "PUBLIC", publicKey: "pk", disablePublic() { this.visibility = "PRIVATE"; this.publicKey = null; } }), update: async (agent) => agent },
    checkProjectAccessUseCase: { execute: async ({ projectId, userId, allowedRoles }) => { checked = projectId === "project-1" && userId === "user-1" && allowedRoles.length === 2; } },
  });
  const updated = await useCase.execute({ userId: "user-1", agentId: "agent-1" });
  assert.equal(checked, true);
  assert.equal(updated.visibility, "PRIVATE");
});

test("agent tools expose the restricted Shaivik fallback", () => {
  const tools = new AgentToolSchemaService().toOllamaTools([]);
  assert.equal(tools.some((tool) => tool.function?.name === "fetch_shaivik_website"), true);
});

test("Shaivik fallback rejects an unapproved configured domain", async () => {
  const previous = process.env.SHAIVIK_MAIN_WEBSITE_URL;
  process.env.SHAIVIK_MAIN_WEBSITE_URL = "https://example.com";
  const executor = new AgentToolExecutorService({
    websiteFetcherService: { fetch: async () => ({ status: "SUCCESS" }) },
  });
  await assert.rejects(
    () => executor.execute({ name: "fetch_shaivik_website" }),
    /not allowed/i,
  );
  if (previous === undefined) delete process.env.SHAIVIK_MAIN_WEBSITE_URL;
  else process.env.SHAIVIK_MAIN_WEBSITE_URL = previous;
});

