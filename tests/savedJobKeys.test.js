import { test } from "node:test";
import assert from "node:assert/strict";
import { savedJobKey } from "../src/utils/savedJobs.js";

test("saved job keys remain stable between listing and database shapes", () => {
  assert.equal(savedJobKey({ id: 10 }), savedJobKey({ job_id: 10, source: "internal" }));
  assert.equal(savedJobKey({ id: "x1", source: "adzuna" }), savedJobKey({ external_job_id: "x1", source: "adzuna" }));
});
