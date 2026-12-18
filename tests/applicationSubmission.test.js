import { test } from "node:test";
import assert from "node:assert/strict";
import submission from "../backend/services/applicationSubmission.js";

test("applications reuse a saved profile resume when no replacement is uploaded", () => {
  assert.deepEqual(
    submission.resolveApplicationResume({ file: null, profileResume: "https://cdn.example.com/resume.pdf" }),
    { error: null, resume: "https://cdn.example.com/resume.pdf" },
  );
});

test("a newly uploaded PDF takes precedence over the profile resume", () => {
  assert.deepEqual(
    submission.resolveApplicationResume({ file: { path: "/uploads/new.pdf", mimetype: "application/pdf", originalname: "new.pdf" }, profileResume: "/uploads/old.pdf" }),
    { error: null, resume: "/uploads/new.pdf" },
  );
});

test("applications reject invalid replacements and missing resumes", () => {
  assert.match(submission.resolveApplicationResume({ file: { path: "/uploads/file.exe", mimetype: "application/octet-stream", originalname: "file.exe" }, profileResume: "/uploads/old.pdf" }).error, /PDF/);
  assert.match(submission.resolveApplicationResume({ file: null, profileResume: "" }).error, /save one/);
});

test("application deadlines stay open through the full final day in India", () => {
  assert.equal(submission.applicationDeadlineOpen("2026-12-18", Date.parse("2026-12-18T18:29:59.999Z")), true);
  assert.equal(submission.applicationDeadlineOpen("2026-12-18", Date.parse("2026-12-18T18:30:00.000Z")), false);
  assert.equal(submission.applicationDeadlineOpen("Check company careers page", Date.parse("2030-01-01")), true);
});
