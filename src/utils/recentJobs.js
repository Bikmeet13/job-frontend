export const RECENT_JOBS_KEY = "marketlenceRecentlyViewedJobs";

export const parseRecentlyViewedJobs = (value) => {
  try {
    const jobs = JSON.parse(value || "[]");
    return Array.isArray(jobs) ? jobs.filter((job) => job && job.id != null).slice(0, 8) : [];
  } catch {
    return [];
  }
};

export const rememberRecentlyViewedJob = (currentJobs, job, viewedAt = Date.now()) => {
  if (!job?.id) return Array.isArray(currentJobs) ? currentJobs.slice(0, 8) : [];
  const item = {
    id: job.id,
    job_slug: job.job_slug || null,
    source: job.source || null,
    title: job.title || "Job opportunity",
    company: job.company || "Company not specified",
    location: job.location || "Location not specified",
    mode: job.mode || null,
    viewedAt,
  };
  const dedupeKey = `${item.source || "internal"}:${item.id}`;
  return [item, ...(Array.isArray(currentJobs) ? currentJobs : []).filter((entry) => `${entry.source || "internal"}:${entry.id}` !== dedupeKey)].slice(0, 8);
};
