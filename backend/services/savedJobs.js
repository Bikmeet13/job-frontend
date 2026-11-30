function normalizeSavedJobTarget(body = {}) {
  const source = String(body.source || "internal").trim().toLowerCase() || "internal";
  if (source !== "internal") {
    const externalJobId = String(body.external_job_id || "").trim().slice(0, 300);
    return externalJobId ? { jobId: null, externalJobId, source } : null;
  }
  const jobId = Number(body.job_id);
  return Number.isInteger(jobId) && jobId > 0 ? { jobId, externalJobId: null, source: "internal" } : null;
}

module.exports = { normalizeSavedJobTarget };
