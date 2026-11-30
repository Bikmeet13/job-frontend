import test from "node:test";
import assert from "node:assert/strict";
import { calculateProfileStrength } from "../src/utils/profileStrength.js";

test("profile strength rewards meaningful candidate details", () => {
  const result = calculateProfileStrength({
    bio: "Candidate focused on customer outcomes and measurable growth.",
    skills: "Sales, Excel, Negotiation",
    experience: "Two years in inside sales",
    education: "B.Com",
    projects: "Improved conversions by 20%",
    resume: "https://example.com/resume.pdf",
    photo: "https://example.com/photo.jpg",
  });
  assert.equal(result.score, 100);
  assert.deepEqual(result.missing, []);
});

test("profile strength names the next missing actions", () => {
  const result = calculateProfileStrength({ skills: "Excel" });
  assert.equal(result.score, 0);
  assert.ok(result.missing.some((item) => item.key === "skills"));
  assert.ok(result.missing.some((item) => item.key === "resume"));
});
