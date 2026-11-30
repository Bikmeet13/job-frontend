const JOB_REPORT_REASONS = Object.freeze([
  "Scam or suspicious",
  "Misleading information",
  "Expired or no longer available",
  "Duplicate listing",
  "Discriminatory or inappropriate",
  "Other",
]);

const JOB_REPORT_STATUSES = Object.freeze(["open", "reviewed", "dismissed", "actioned"]);

function normalizeJobReportReason(value) {
  const reason = String(value || "").trim();
  return JOB_REPORT_REASONS.includes(reason) ? reason : "";
}

function normalizeJobReportStatus(value) {
  const status = String(value || "").trim().toLowerCase();
  return JOB_REPORT_STATUSES.includes(status) ? status : "";
}

module.exports = { JOB_REPORT_REASONS, JOB_REPORT_STATUSES, normalizeJobReportReason, normalizeJobReportStatus };
