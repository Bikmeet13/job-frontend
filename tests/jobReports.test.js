import { test } from "node:test";
import assert from "node:assert/strict";
import reports from "../backend/services/jobReports.js";

test("job report reasons and moderation statuses are allowlisted", () => {
  assert.equal(reports.normalizeJobReportReason("Scam or suspicious"), "Scam or suspicious");
  assert.equal(reports.normalizeJobReportReason("Delete this job"), "");
  assert.equal(reports.normalizeJobReportStatus("ACTIONED"), "actioned");
  assert.equal(reports.normalizeJobReportStatus("deleted"), "");
});
