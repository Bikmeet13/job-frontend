import { test } from "node:test";
import assert from "node:assert/strict";
import { rankSimilarJobs, similarJobScore } from "../src/utils/similarJobs.js";

const current = { id: 1, title: "React Developer", skills: "React, JavaScript, CSS", location: "Delhi", mode: "Hybrid", job_category: "Private" };

test("similar jobs explain why a role is recommended", () => {
  const result = similarJobScore(current, { id: 2, title: "React Engineer", skills: "React, TypeScript", location: "Delhi", mode: "Hybrid", job_category: "Private" });
  assert.ok(result.score >= 20);
  assert.ok(result.reasons.includes("Similar role"));
  assert.ok(result.reasons.includes("Same location"));
});

test("similar jobs prioritize relevant roles and exclude expired jobs", () => {
  const now = Date.parse("2026-12-18T12:00:00Z");
  const results = rankSimilarJobs(current, [
    current,
    { id: 2, title: "Accountant", skills: "Tally", location: "Mumbai" },
    { id: 3, title: "React Engineer", skills: "React, JavaScript", location: "Delhi", mode: "Hybrid" },
    { id: 4, title: "React Lead", skills: "React", location: "Delhi", last_date: "2026-12-01" },
  ], { now });
  assert.deepEqual(results.map(({ job }) => job.id), [3]);
});
