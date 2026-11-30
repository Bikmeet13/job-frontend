export const savedJobKey = (job) => {
  const source = String(job.source || "internal").toLowerCase();
  const externalId = job.external_job_id ?? (source !== "internal" ? job.id : null);
  const internalId = job.job_id ?? (source === "internal" ? job.id : null);
  return externalId != null ? `${source}:${externalId}` : `internal:${internalId}`;
};
