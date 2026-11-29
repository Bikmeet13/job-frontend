import { test } from "node:test";
import assert from "node:assert/strict";
import { jobRelevanceScore, matchesJobSearch } from "../src/utils/jobSearch.js";

test("job search matches title, company, skills, and description", () => {
  const job = { title: "Backend Engineer", company: "Acme Health", skills: "Node.js PostgreSQL", description: "Build hospital software" };
  assert.equal(matchesJobSearch(job, "backend node"), true);
  assert.equal(matchesJobSearch(job, "acme health"), true);
  assert.equal(matchesJobSearch(job, "hospital"), true);
  assert.equal(matchesJobSearch(job, "surgeon"), false);
});

test("best-match scoring prioritises title and selected location", () => {
  const titleMatch = { title: "Surgeon", company: "Care", location: "Delhi" };
  const descriptionMatch = { title: "Doctor", company: "Care", location: "Mumbai", description: "Surgeon wanted" };
  assert.ok(jobRelevanceScore(titleMatch, "surgeon", "Delhi") > jobRelevanceScore(descriptionMatch, "surgeon", "Delhi"));
});
