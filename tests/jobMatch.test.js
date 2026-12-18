import { test } from "node:test";
import assert from "node:assert/strict";
import { calculateJobMatch, rankJobsForProfile } from "../src/utils/jobMatch.js";

test("job match explains matched and missing skills", () => {
  const match = calculateJobMatch(
    { title: "Backend Engineer", skills: "Node.js, PostgreSQL, Docker", location: "Delhi" },
    { skills: "Node.js, PostgreSQL", experience: "Backend developer", location: "Delhi" },
  );
  assert.ok(match.score >= 75);
  assert.deepEqual(match.matchedSkills, ["node.js", "postgresql"]);
  assert.deepEqual(match.missingSkills, ["docker"]);
  assert.ok(match.reasons.includes("preferred location"));
});

test("job match stays unavailable until a profile has useful data", () => {
  assert.equal(calculateJobMatch({ skills: "React" }, {}).score, null);
});

test("profile ranking puts the strongest skill match first", () => {
  const jobs = [
    { id: 1, title: "Designer", skills: "Figma" },
    { id: 2, title: "React Developer", skills: "React, JavaScript" },
  ];
  assert.equal(rankJobsForProfile(jobs, { skills: "React, JavaScript" })[0].id, 2);
});
