import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanJobResults, isExpiredJob, isUsefulJobListing, jobDeadlineLabel } from "../src/utils/jobQuality.js";

const now = Date.parse("2026-12-18T12:00:00.000Z");

test("expired jobs are hidden after their final application day", () => {
  assert.equal(isExpiredJob({ last_date: "2026-12-17" }, now), true);
  assert.equal(isExpiredJob({ last_date: "2026-12-18" }, now), false);
  assert.equal(isExpiredJob({ last_date: "Check company careers page" }, now), false);
});

test("deadline labels create honest urgency without closing early", () => {
  assert.equal(jobDeadlineLabel({ last_date: "2026-12-18" }, Date.parse("2026-12-18T12:00:00Z")), "Closes today");
  assert.equal(jobDeadlineLabel({ last_date: "2026-12-19" }, Date.parse("2026-12-18T12:00:00Z")), "Closes tomorrow");
  assert.equal(jobDeadlineLabel({ last_date: "2026-12-17" }, now), "Applications closed");
});

test("generic scraped pages are not treated as jobs", () => {
  assert.equal(isUsefulJobListing({ title: "View Details", source: "official" }), false);
  assert.equal(isUsefulJobListing({ title: "5 Myths About Working at SAP", source: "official" }), false);
  assert.equal(isUsefulJobListing({ title: "Store Manager", source: "official" }), true);
  assert.equal(isUsefulJobListing({ title: "View Details" }), true, "reviewed internal titles are not silently removed");
});

test("duplicate results collapse to the stronger listing", () => {
  const jobs = [
    { id: "external", title: "Backend Engineer", company: "Acme", location: "Delhi", source: "feed", postedAt: "2026-12-16" },
    { id: 42, title: " Backend Engineer ", company: "ACME", location: "Delhi", posted_at: "2026-12-15" },
    { id: 7, title: "Designer", company: "Studio", location: "Mumbai", last_date: "2026-12-01" },
  ];
  const cleaned = cleanJobResults(jobs, now);
  assert.deepEqual(cleaned.map((job) => job.id), [42]);
});
