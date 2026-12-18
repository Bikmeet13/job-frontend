import { test } from "node:test";
import assert from "node:assert/strict";
import { jobTrustSignal } from "../src/utils/jobTrust.js";

test("trust signals only call an employer verified when the stored flag is true", () => {
  assert.equal(jobTrustSignal({ employer_id: 7, employer_verified: true }).label, "Verified employer");
  assert.equal(jobTrustSignal({ employer_id: 7, employer_verified: false }).label, "Approved employer listing");
});

test("verified delivery and external sources receive accurate labels", () => {
  assert.equal(jobTrustSignal({ application_delivery_verified: true }).label, "Verified hiring email");
  assert.equal(jobTrustSignal({ source: "arbeitnow" }).label, "External company source");
  assert.equal(jobTrustSignal({}).label, "MarketLence reviewed");
});
