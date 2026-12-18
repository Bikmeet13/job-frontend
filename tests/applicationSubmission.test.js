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
