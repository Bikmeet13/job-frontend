import { test } from "node:test";
import assert from "node:assert/strict";
import delivery from "../backend/services/emailDelivery.js";

const { sendEmailOrThrow } = delivery;

test("email delivery returns the accepted provider message", async () => {
  const resend = { emails: { send: async () => ({ data: { id: "email-123" }, error: null }) } };
  assert.deepEqual(await sendEmailOrThrow(resend, { to: "person@example.test" }), { id: "email-123" });
});

test("email delivery rejects SDK error responses that do not throw", async () => {
  const resend = { emails: { send: async () => ({ data: null, error: { name: "validation_error", message: "Invalid recipient" } }) } };
  await assert.rejects(() => sendEmailOrThrow(resend, {}), { code: "validation_error", message: "Invalid recipient" });
});

test("email delivery rejects responses without a provider message ID", async () => {
  const resend = { emails: { send: async () => ({ data: {}, error: null }) } };
  await assert.rejects(() => sendEmailOrThrow(resend, {}), { code: "EMAIL_NOT_ACCEPTED" });
});

test("email delivery falls back to Hostinger SMTP when Resend rejects OTP mail", async () => {
  const resend = { emails: { send: async () => ({ data: null, error: { name: "provider_error", message: "Rejected" } }) } };
  let delivered;
  const smtpTransport = { sendMail: async (message) => { delivered = message; return { messageId: "smtp-123" }; } };
  const result = await sendEmailOrThrow(resend, { from: "MarketLence <care@marketlence.com>", to: "candidate@example.test" }, { smtpTransport, smtpFrom: "care@marketlence.com" });
  assert.deepEqual(result, { id: "smtp-123", provider: "smtp" });
  assert.equal(delivered.from, "care@marketlence.com");
});

test("email delivery reports failure when both providers reject the message", async () => {
  const resend = { emails: { send: async () => { const error = new Error("Resend down"); error.code = "RESEND_DOWN"; throw error; } } };
  const smtpTransport = { sendMail: async () => { const error = new Error("SMTP down"); error.code = "SMTP_DOWN"; throw error; } };
  await assert.rejects(() => sendEmailOrThrow(resend, {}, { smtpTransport }), { code: "SMTP_DOWN", primaryCode: "RESEND_DOWN" });
});
