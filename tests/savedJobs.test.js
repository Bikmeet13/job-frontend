import { test } from "node:test";
import assert from "node:assert/strict";
import savedJobs from "../backend/services/savedJobs.js";

test("saved job targets distinguish internal and external listings", () => {
  assert.deepEqual(savedJobs.normalizeSavedJobTarget({ source: "internal", job_id: "42" }), { jobId: 42, externalJobId: null, source: "internal" });
  assert.deepEqual(savedJobs.normalizeSavedJobTarget({ source: "adzuna", external_job_id: "ext-7" }), { jobId: null, externalJobId: "ext-7", source: "adzuna" });
  assert.equal(savedJobs.normalizeSavedJobTarget({ source: "internal", job_id: "bad" }), null);
});
