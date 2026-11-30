import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const server = readFileSync(new URL("../backend/server.js", import.meta.url), "utf8");
const jobsPage = readFileSync(new URL("../src/pages/Jobs.jsx", import.meta.url), "utf8");

test("Visa Jobs preview is authenticated and persisted per account", () => {
  assert.match(server, /app\.get\("\/api\/visa-jobs\/preview", verifyToken/);
  assert.match(server, /CREATE TABLE IF NOT EXISTS visa_preview_usage \(user_id INTEGER PRIMARY KEY/);
  assert.match(server, /ON CONFLICT \(user_id\) DO NOTHING/);
});

test("expired Visa previews are rejected by the server", () => {
  assert.match(server, /preview\.remaining_ms <= 0/);
  assert.match(server, /one-time Visa Jobs preview has ended/);
  assert.doesNotMatch(jobsPage, /mlVisaPreviewStartedAt/);
  assert.doesNotMatch(jobsPage, /sessionStorage\.setItem\([^\n]*VisaPreview/);
});
