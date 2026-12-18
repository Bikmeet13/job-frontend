const isPdfUpload = (file) => Boolean(file) && (
  file.mimetype === "application/pdf" || String(file.originalname || "").toLowerCase().endsWith(".pdf")
);

const resolveApplicationResume = ({ file, profileResume }) => {
  if (file && !isPdfUpload(file)) return { error: "Please upload your resume as a PDF.", resume: null };
  const resume = file?.path || String(profileResume || "").trim() || null;
  if (!resume) return { error: "Add a PDF resume or save one to your candidate profile first.", resume: null };
  return { error: null, resume };
};

module.exports = { isPdfUpload, resolveApplicationResume };
