const normalise = (value) => String(value || "")
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, " ")
  .trim();

const NON_JOB_TITLES = [
  /^view details?$/,
  /^see (the )?full role description$/,
  /^where (we are|we re) hiring$/,
  /^careers?$/,
  /^jobs?$/,
  /^diversity equity (and|&) inclusion$/,
  /^\d+ myths? about working at /,
  /^how .+ can prepare for /,
];

export const isExpiredJob = (job, now = Date.now()) => {
  const raw = job.last_date || job.lastDate;
  if (!raw || /check|not disclosed|open until/i.test(String(raw))) return false;
  const deadline = new Date(raw);
  if (Number.isNaN(deadline.getTime())) return false;
  deadline.setHours(23, 59, 59, 999);
  return deadline.getTime() < Number(now);
};

export const isUsefulJobListing = (job) => {
  const title = normalise(job.title);
  if (!title || title.length < 3) return false;
  if (job.source && NON_JOB_TITLES.some((pattern) => pattern.test(title))) return false;
  return true;
};

export const jobDedupeKey = (job) => [job.title, job.company, job.location]
  .map(normalise)
  .join("|");

const qualityPriority = (job) => {
  let score = 0;
  if (!job.source) score += 20;
  if (job.is_featured || job.feature_requested_plan || job.featureRequestedPlan) score += 30;
  if (job.apply_enabled !== false && job.applyEnabled !== false) score += 5;
  const posted = new Date(job.posted_at || job.postedAt || job.created_at || job.created || 0).getTime();
  return score + (Number.isFinite(posted) ? posted / 1e13 : 0);
};

export const cleanJobResults = (jobs = [], now = Date.now()) => {
  const unique = new Map();
  jobs.forEach((job) => {
    if (!isUsefulJobListing(job) || isExpiredJob(job, now)) return;
    const key = jobDedupeKey(job);
    const current = unique.get(key);
    if (!current || qualityPriority(job) > qualityPriority(current)) unique.set(key, job);
  });
  return [...unique.values()];
};
