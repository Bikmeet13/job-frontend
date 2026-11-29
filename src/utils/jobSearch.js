export const searchTermsFor = (query) => String(query || "").toLowerCase().split(/[,\s]+/).map((term) => term.trim()).filter(Boolean);

export const jobSearchText = (job) => [job.title, job.company, job.skills, job.description, job.job_category, job.jobCategory]
  .map((value) => String(value || "").toLowerCase())
  .join(" ");

export const matchesJobSearch = (job, query) => {
  const terms = searchTermsFor(query);
  if (!terms.length) return true;
  const haystack = jobSearchText(job);
  return terms.every((term) => haystack.includes(term));
};

export const jobRelevanceScore = (job, query, location) => {
  const terms = searchTermsFor(query);
  const title = String(job.title || "").toLowerCase();
  const company = String(job.company || "").toLowerCase();
  const skills = String(job.skills || "").toLowerCase();
  const description = String(job.description || "").toLowerCase();
  let score = 0;
  terms.forEach((term) => {
    if (title.includes(term)) score += 12;
    if (skills.includes(term)) score += 6;
    if (company.includes(term)) score += 4;
    if (description.includes(term)) score += 2;
  });
  if (location && String(job.location || "").toLowerCase().includes(String(location).toLowerCase())) score += 8;
  const posted = new Date(job.posted_at || job.postedAt || job.created_at || job.created || 0).getTime();
  if (posted > Date.now() - 7 * 24 * 60 * 60 * 1000) score += 3;
  return score;
};

export const isPostedWithin = (job, days, now = Date.now()) => {
  if (!days) return true;
  const posted = new Date(job.posted_at || job.postedAt || job.created_at || job.created || 0).getTime();
  return Number.isFinite(posted) && posted >= Number(now) - Number(days) * 24 * 60 * 60 * 1000;
};

export const isMarketlenceApply = (job) => {
  const method = String(job.application_method || "").toLowerCase();
  return ["manage", "email", "marketlence_email"].includes(method) || !(job.apply_link || job.applyLink);
};
