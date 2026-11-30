const text = (value) => String(value || "").trim();

export const profileStrengthItems = (profile = {}) => [
  { key: "bio", label: "Add a professional introduction", weight: 15, complete: text(profile.bio).length >= 40 },
  { key: "skills", label: "List at least 3 skills", weight: 20, complete: text(profile.skills).split(",").filter((skill) => skill.trim()).length >= 3 },
  { key: "experience", label: "Add work experience", weight: 20, complete: Boolean(text(profile.experience)) },
  { key: "education", label: "Add education or training", weight: 15, complete: Boolean(text(profile.education)) },
  { key: "projects", label: "Show a project or achievement", weight: 10, complete: Boolean(text(profile.projects)) },
  { key: "resume", label: "Upload your resume", weight: 15, complete: Boolean(text(profile.resume)) },
  { key: "photo", label: "Add a profile photo", weight: 5, complete: Boolean(text(profile.photo)) },
];

export function calculateProfileStrength(profile) {
  const items = profileStrengthItems(profile);
  return {
    score: items.reduce((score, item) => score + (item.complete ? item.weight : 0), 0),
    missing: items.filter((item) => !item.complete),
  };
}
