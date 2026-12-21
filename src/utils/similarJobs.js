import { isExpiredJob } from "./jobQuality.js";

const STOP_WORDS = new Set(["and", "the", "for", "with", "job", "jobs", "senior", "junior"]);
const words = (value) => new Set(String(value || "").toLowerCase().split(/[^a-z0-9+#.]+/).filter((word) => word.length > 1 && !STOP_WORDS.has(word)));
const overlap = (left, right) => [...left].filter((value) => right.has(value));
const normalized = (value) => String(value || "").trim().toLowerCase();

export const similarJobScore = (current = {}, candidate = {}) => {
  const titleMatches = overlap(words(current.title), words(candidate.title));
  const skillMatches = overlap(words(current.skills), words(candidate.skills));
  const sameLocation = Boolean(normalized(current.location) && normalized(current.location) === normalized(candidate.location));
  const sameMode = Boolean(normalized(current.mode) && normalized(current.mode) === normalized(candidate.mode));
  const currentCategory = normalized(current.job_category || current.jobCategory);
  const sameCategory = Boolean(currentCategory && currentCategory === normalized(candidate.job_category || candidate.jobCategory));
  const reasons = [];
  if (titleMatches.length) reasons.push("Similar role");
  if (skillMatches.length) reasons.push(`${skillMatches.slice(0, 2).join(", ")} skills`);
  if (sameLocation) reasons.push("Same location");
  if (sameMode) reasons.push(`Same ${candidate.mode || "work"} mode`);
  if (sameCategory) reasons.push("Same sector");
  return {
    score: titleMatches.length * 8 + skillMatches.length * 5 + (sameLocation ? 4 : 0) + (sameMode ? 2 : 0) + (sameCategory ? 3 : 0),
    reasons,
  };
};

export const rankSimilarJobs = (current, candidates = [], { limit = 4, now = Date.now() } = {}) => candidates
  .filter((candidate) => candidate && String(candidate.id) !== String(current?.id) && !isExpiredJob(candidate, now))
  .map((job) => ({ job, ...similarJobScore(current, job) }))
  .filter((result) => result.score > 0)
  .sort((left, right) => right.score - left.score)
  .slice(0, limit);
