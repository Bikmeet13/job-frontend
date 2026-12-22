import { test } from "node:test";
import assert from "node:assert/strict";
import { isTransientGatewayError, retryTransientServiceRequest } from "../src/utils/serviceRetry.js";

test("OTP requests retry temporary Railway gateway failures", async () => {
  let attempts = 0;
  const delays = [];
  const response = await retryTransientServiceRequest(async () => {
    attempts += 1;
    if (attempts < 3) throw { response: { status: 502 } };
    return { data: { message: "sent" } };
  }, { sleep: async (delay) => delays.push(delay) });
  assert.equal(response.data.message, "sent");
  assert.equal(attempts, 3);
  assert.deepEqual(delays, [1200, 2400]);
});

test("OTP requests do not retry validation or provider errors", async () => {
  let attempts = 0;
  await assert.rejects(() => retryTransientServiceRequest(async () => {
    attempts += 1;
    throw { response: { status: 400 } };
  }, { sleep: async () => {} }));
  assert.equal(attempts, 1);
  assert.equal(isTransientGatewayError({ response: { status: 503 } }), true);
});
