const isPdfUpload = (file) => Boolean(file) && (
  file.mimetype === "application/pdf" || String(file.originalname || "").toLowerCase().endsWith(".pdf")
);

const resolveApplicationResume = ({ file, profileResume }) => {
  if (file && !isPdfUpload(file)) return { error: "Please upload your resume as a PDF.", resume: null };
  const resume = file?.path || String(profileResume || "").trim() || null;
  if (!resume) return { error: "Add a PDF resume or save one to your candidate profile first.", resume: null };
  return { error: null, resume };
};

const applicationDeadlineOpen = (lastDate, now = Date.now()) => {
  const raw = String(lastDate || "").trim();
  if (!raw || /check|not disclosed|open until/i.test(raw)) return true;
  const timestamp = /^\d{4}-\d{2}-\d{2}$/.test(raw)
    ? Date.parse(`${raw}T23:59:59.999+05:30`)
    : Date.parse(raw);
  return !Number.isFinite(timestamp) || timestamp >= Number(now);
};

module.exports = { applicationDeadlineOpen, isPdfUpload, resolveApplicationResume };
