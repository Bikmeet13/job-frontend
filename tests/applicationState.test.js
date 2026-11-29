import { test } from "node:test";
import assert from "node:assert/strict";
import { applicationsByJob } from "../src/utils/applicationState.js";

test("application state is indexed by job and excludes withdrawn records", () => {
  const result = applicationsByJob([
    { id: 10, jobid: 100, status: "Applied" },
    { id: 11, job_id: 101, status: "Under Review" },
    { id: 12, jobId: 102, status: "Withdrawn" },
  ]);
  assert.equal(result["100"].id, 10);
  assert.equal(result["101"].id, 11);
  assert.equal(result["102"], undefined);
});
