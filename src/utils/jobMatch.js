const normalise = (value) => String(value || "").toLowerCase().replace(/[^a-z0-9+#.\s-]/g, " ").replace(/\s+/g, " ").trim();

const splitSkills = (value) => [...new Set(String(value || "")
  .split(/[,;|/\n]+/)
  .map(normalise)
  .filter((item) => item.length > 1))];

const includesSkill = (profileText, skill) => {
  if (!skill) return false;
  if (profileText.includes(skill)) return true;
  const meaningful = skill.split(/\s+/).filter((word) => word.length > 2);
  return meaningful.length > 0 && meaningful.every((word) => profileText.includes(word));
};

export const calculateJobMatch = (job = {}, profile = {}) => {
  const profileText = normalise([profile.skills, profile.experience, profile.summary, profile.title].join(" "));
  const requiredSkills = splitSkills(job.skills);
  const matchedSkills = requiredSkills.filter((skill) => includesSkill(profileText, skill));
  const missingSkills = requiredSkills.filter((skill) => !includesSkill(profileText, skill));
  const hasProfile = profileText.length > 2;

  if (!hasProfile) return { score: null, matchedSkills: [], missingSkills: requiredSkills.slice(0, 4), reasons: [] };

  const skillScore = requiredSkills.length
    ? Math.round((matchedSkills.length / requiredSkills.length) * 70)
    : 35;
  const jobTitle = normalise(job.title);
  const titleWords = jobTitle.split(/\s+/).filter((word) => word.length > 3);
  const titleScore = titleWords.some((word) => profileText.includes(word)) ? 15 : 0;
  const preferredLocation = normalise(profile.location || profile.preferredLocations);
  const jobLocation = normalise(job.location);
  const locationScore = preferredLocation && jobLocation && (jobLocation.includes(preferredLocation) || preferredLocation.includes(jobLocation)) ? 15 : 0;
  const score = Math.min(98, Math.max(35, skillScore + titleScore + locationScore));
  const reasons = [];
  if (matchedSkills.length) reasons.push(`${matchedSkills.length} skill${matchedSkills.length === 1 ? "" : "s"} matched`);
  if (titleScore) reasons.push("role aligns with your profile");
  if (locationScore) reasons.push("preferred location");

  return { score, matchedSkills: matchedSkills.slice(0, 4), missingSkills: missingSkills.slice(0, 4), reasons };
};

export const rankJobsForProfile = (jobs = [], profile = {}) => [...jobs].sort((a, b) => {
  const aScore = calculateJobMatch(a, profile).score ?? -1;
  const bScore = calculateJobMatch(b, profile).score ?? -1;
  return bScore - aScore;
});
