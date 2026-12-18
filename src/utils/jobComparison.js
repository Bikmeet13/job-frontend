export const COMPARED_JOBS_KEY = "marketlenceComparedJobs";
export const MAX_COMPARED_JOBS = 3;

export const comparedJobKey = (job = {}) => `${job.source || "internal"}:${job.id || job.job_slug || "unknown"}`;

const comparisonSnapshot = (job = {}) => ({
  id: job.id,
  job_slug: job.job_slug,
  source: job.source || "internal",
  title: job.title || "Untitled role",
  company: job.company || "Company not disclosed",
  location: job.location || "Not specified",
  salary: job.salary || "Not disclosed",
  experience: job.experience || "Not specified",
  mode: job.mode || "Onsite",
  type: job.type || "Full-time",
  skills: job.skills || "",
  last_date: job.last_date || job.lastDate || "Check job details",
  employer_id: job.employer_id,
  employer_verified: job.employer_verified,
  application_delivery_verified: job.application_delivery_verified,
  applyLink: job.applyLink || job.apply_link || "",
});

export const parseComparedJobs = (value) => {
  try {
    const parsed = JSON.parse(value || "[]");
    if (!Array.isArray(parsed)) return [];
    const unique = [];
    parsed.forEach((job) => {
      if (!job || typeof job !== "object" || !job.id || unique.some((item) => comparedJobKey(item) === comparedJobKey(job))) return;
      unique.push(comparisonSnapshot(job));
    });
    return unique.slice(0, MAX_COMPARED_JOBS);
  } catch {
    return [];
  }
};

export const toggleComparedJob = (current = [], job, max = MAX_COMPARED_JOBS) => {
  const key = comparedJobKey(job);
  const exists = current.some((item) => comparedJobKey(item) === key);
  if (exists) return { items: current.filter((item) => comparedJobKey(item) !== key), limitReached: false };
  if (current.length >= max) return { items: current, limitReached: true };
  return { items: [...current, comparisonSnapshot(job)], limitReached: false };
};
