import { test } from "node:test";
import assert from "node:assert/strict";
import { comparedJobKey, parseComparedJobs, toggleComparedJob } from "../src/utils/jobComparison.js";

const job = (id, source = "internal") => ({ id, source, title: `Job ${id}`, company: "MarketLence" });

test("job comparison safely parses stored jobs and removes duplicates", () => {
  assert.deepEqual(parseComparedJobs("not-json"), []);
  assert.deepEqual(parseComparedJobs(JSON.stringify([job(1), job(1), job(2)])).map(comparedJobKey), ["internal:1", "internal:2"]);
});

test("job comparison adds and removes the same job", () => {
  const added = toggleComparedJob([], job(1));
  assert.equal(added.items.length, 1);
  assert.deepEqual(toggleComparedJob(added.items, job(1)).items, []);
});

test("job comparison limits selection to three jobs", () => {
  const current = [job(1), job(2), job(3)];
  const result = toggleComparedJob(current, job(4));
  assert.equal(result.limitReached, true);
  assert.deepEqual(result.items, current);
});
