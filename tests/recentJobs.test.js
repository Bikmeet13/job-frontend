import { test } from "node:test";
import assert from "node:assert/strict";
import { parseRecentlyViewedJobs, rememberRecentlyViewedJob } from "../src/utils/recentJobs.js";

test("recently viewed jobs are deduplicated and newest first", () => {
  const existing = [{ id: 1, title: "Old title", source: null }, { id: 2, title: "Designer", source: null }];
  const result = rememberRecentlyViewedJob(existing, { id: 1, title: "Updated title", company: "Acme", location: "Delhi" }, 123);
  assert.equal(result.length, 2);
  assert.equal(result[0].title, "Updated title");
  assert.equal(result[0].viewedAt, 123);
});

test("recent job storage handles invalid values and stays bounded", () => {
  assert.deepEqual(parseRecentlyViewedJobs("not-json"), []);
  const many = Array.from({ length: 12 }, (_, index) => ({ id: index + 1 }));
  assert.equal(parseRecentlyViewedJobs(JSON.stringify(many)).length, 8);
});
