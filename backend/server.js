require("dotenv").config();

console.log("DB URL:", process.env.DATABASE_URL);

const lastRequest = {};
const glexaRequestWindows = new Map();
const otpStore = {};
// Employer registration codes are intentionally kept separate from candidate
// signup/reset-password codes. They are short-lived and stored only as hashes.
const employerEmailOtps = new Map();
const EMPLOYER_EMAIL_OTP_TTL_MS = 10 * 60 * 1000;
const EMPLOYER_EMAIL_OTP_RESEND_MS = 60 * 1000;
const EMPLOYER_EMAIL_OTP_MAX_ATTEMPTS = 5;
let employmentNewsCache = { items: [], expiresAt: 0 };
let companyJobScanRunning = false;
let companyAiExtractionsThisScan = 0;
let visaJobScanRunning = false;
const employmentNewsFallback = [
  {
    title: "Latest hiring and job market news in India",
    link: "https://news.google.com/search?q=latest%20hiring%20job%20market%20India&hl=en-IN&gl=IN&ceid=IN:en",
  },
  {
    title: "Technology careers and IT hiring updates",
    link: "https://news.google.com/search?q=technology%20careers%20IT%20hiring%20India&hl=en-IN&gl=IN&ceid=IN:en",
  },
  {
    title: "Government and private sector employment updates",
    link: "https://news.google.com/search?q=employment%20jobs%20government%20private%20sector%20India&hl=en-IN&gl=IN&ceid=IN:en",
  },
];
const pdfParse = require("pdf-parse");
const mammoth = require("mammoth");
const PDFDocument = require("pdfkit");
const XLSX = require("xlsx");
const { Document: WordDocument, Packer, Paragraph } = require("docx");

const fs = require("fs");
const axios = require("axios");
const crypto = require("crypto");

const cloudinary = require("cloudinary").v2;

const {
  CloudinaryStorage
} = require("multer-storage-cloudinary");

const { Resend } = require("resend");
const nodemailer = require("nodemailer");
const { sendEmailOrThrow } = require("./services/emailDelivery");
const {
  createReferralCode,
  isValidUpiId,
  normalizeReferralCode,
  normalizeUpiId,
  rewardForPlan,
} = require("./services/visaReferral");
const { priceVisaPlan } = require("./services/visaPromotion");
const { getCandidateDashboardStats } = require("./services/candidateDashboard");
const { getVisibleApplications } = require("./services/applicationVisibility");
const { normalizeJobReportReason, normalizeJobReportStatus } = require("./services/jobReports");
const { normalizeSavedJobTarget } = require("./services/savedJobs");

const resend = new Resend(process.env.RESEND_API_KEY);
const smtpTransport = process.env.EMAIL_USER && process.env.EMAIL_PASS ? nodemailer.createTransport({
  host: "smtp.hostinger.com",
  port: 465,
  secure: true,
  auth: { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASS },
  connectionTimeout: 10000,
  greetingTimeout: 10000,
  socketTimeout: 15000,
}) : null;
const sendMarketlenceEmail = (message) => sendEmailOrThrow(resend, message, { smtpTransport, smtpFrom: process.env.EMAIL_USER });

const db = require("./db");
const { getFeaturedJobs } = require("./services/featuredJobs");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");  

const multer = require("multer");
const path = require("path");
const express = require("express");
const cors = require("cors");
const { createTelephony } = require("./telephony/router");

const { OAuth2Client } = require("google-auth-library");
const webpush = require("web-push");

const client = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);

console.log(
  "OPENAI KEY EXISTS:",
  !!process.env.OPENAI_API_KEY
);

const OpenAI = require("openai");

const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY,
});

cloudinary.config({

  cloud_name: process.env.CLOUD_NAME,

  api_key: process.env.CLOUD_API_KEY,

  api_secret: process.env.CLOUD_API_SECRET

});


const storage = new CloudinaryStorage({
  cloudinary,
  params: async (req, file) => {
    const isImage = file.mimetype.startsWith("image");

    return {
      folder: "marketlence",
      resource_type: isImage ? "image" : "raw",
      type: "upload",
      access_mode: "public"
    };
  }
});

const upload = multer({ storage });
const resumeTextUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024 },
});
const documentConvertUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

function createTextPdf(title, text) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 50 });
    const chunks = [];
    doc.on("data", (chunk) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    doc.fontSize(18).text(title, { underline: true });
    doc.moveDown();
    doc.fontSize(10).text(String(text || "No readable text found."), { lineGap: 3 });
    doc.end();
  });
}

async function extractDocumentText(file) {
  const name = String(file.originalname || "").toLowerCase();
  if (name.endsWith(".pdf")) return (await pdfParse(file.buffer)).text;
  if (name.endsWith(".docx")) return (await mammoth.extractRawText({ buffer: file.buffer })).value;
  if (name.endsWith(".xlsx") || name.endsWith(".xls") || name.endsWith(".csv")) {
    const workbook = XLSX.read(file.buffer, { type: "buffer" });
    return workbook.SheetNames.map((sheetName) => `--- ${sheetName} ---\n${XLSX.utils.sheet_to_csv(workbook.Sheets[sheetName])}`).join("\n\n");
  }
  if (name.endsWith(".txt") || file.mimetype === "text/plain") return file.buffer.toString("utf8");
  throw new Error("This output requires a PDF, Word, Excel, CSV, or text file.");
}

const app = express();
app.use(cors({
  origin: [
  "http://localhost:5173",
  "http://localhost:8081",
  "http://127.0.0.1:8081",
  "https://job-frontend-vert.vercel.app",
  "https://jobs.marketlence.com"
],
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
  allowedHeaders: ["Content-Type", "Authorization"]
}));
app.use(express.json());   // ✅ REQUIRED
app.use(express.urlencoded({ extended: true }));

app.post("/api/glexa", async (req, res) => {
  const ip = req.ip || req.headers["x-forwarded-for"] || "anonymous";
  const recent = glexaRequestWindows.get(ip) || [];
  const active = recent.filter((time) => Date.now() - time < 60 * 1000);
  if (active.length >= 20) return res.status(429).json({ error: "Glexa is taking a short breather. Please try again in a minute." });
  active.push(Date.now()); glexaRequestWindows.set(ip, active);
  const message = cleanText(req.body?.message, 1500);
  const history = Array.isArray(req.body?.history) ? req.body.history.slice(-6).map((item) => ({ role: item.role === "assistant" ? "assistant" : "user", content: cleanText(item.content, 1200) })) : [];
  if (!message) return res.status(400).json({ error: "Ask Glexa a question first." });
  const system = "You are Glexa, the friendly MarketLence Jobs assistant. Help visitors understand this website and its features: finding/filtering/saving/sharing jobs, applying, candidate profiles, resume builder, document converter, job alerts, visa jobs, employer accounts, featured jobs, and People Hub. You also offer practical education and career-path guidance: suggest skills, learning steps, entry roles, portfolio ideas, and job-search tactics. Be accurate, concise, supportive, and use short paragraphs or bullets. Do not claim to be a recruiter or guarantee a job/admission/visa. Do not give legal, medical, or financial advice. For website account issues, recommend care@marketlence.com.";
  if (!process.env.OPENAI_API_KEY) return res.json({ reply: "I can guide you around MarketLence Jobs: search jobs, build a resume, explore visa jobs, or create an employer account. For personal career advice, tell me your education, interests, and target role." });
  try {
    const completion = await openai.chat.completions.create({ model: "gpt-4o-mini", temperature: 0.45, max_tokens: 420, messages: [{ role: "system", content: system }, ...history, { role: "user", content: message }] });
    res.json({ reply: completion.choices?.[0]?.message?.content || "I’m sorry, I could not form a reply. Please try again." });
  } catch (error) { console.error("Glexa response failed:", error.message); res.status(502).json({ error: "Glexa is unavailable right now. Please try again shortly." }); }
});

app.post("/api/resume-builder/import", resumeTextUpload.single("document"), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ message: "Please choose a file first." });

    const file = req.file;
    const name = (file.originalname || "").toLowerCase();
    let text = "";

    if (file.mimetype === "application/pdf" || name.endsWith(".pdf")) {
      text = (await pdfParse(file.buffer)).text;
    } else if (file.mimetype.includes("wordprocessingml") || name.endsWith(".docx")) {
      text = (await mammoth.extractRawText({ buffer: file.buffer })).value;
    } else if (file.mimetype === "text/plain" || name.endsWith(".txt")) {
      text = file.buffer.toString("utf8");
    } else if (file.mimetype.startsWith("image/")) {
      if (!process.env.OPENAI_API_KEY) return res.status(503).json({ message: "Image reading is not configured yet. Please use a PDF, Word, or text document." });
      const imageUrl = `data:${file.mimetype};base64,${file.buffer.toString("base64")}`;
      const vision = await openai.chat.completions.create({
        model: "gpt-4o-mini",
        messages: [{ role: "user", content: [
          { type: "text", text: "Read all resume text visible in this image. Return plain text only." },
          { type: "image_url", image_url: { url: imageUrl } },
        ] }],
      });
      text = vision.choices?.[0]?.message?.content || "";
    } else {
      return res.status(400).json({ message: "Please upload a PDF, DOCX, TXT, JPG, or PNG file." });
    }

    if (!text.trim()) return res.status(400).json({ message: "No readable text was found in this file." });

    const resumeLines = text.split(/\r?\n/).map((line) => line.replace(/^[•·●▪◦\-*]+\s*/, "").trim()).filter(Boolean);
    const fallbackSection = (headings, maxLines = 7) => {
      const headingIndex = resumeLines.findIndex((line) => new RegExp(`^(?:${headings.join("|")})\\s*:?$`, "i").test(line));
      if (headingIndex < 0) return "";
      const values = [];
      for (let index = headingIndex + 1; index < resumeLines.length && values.length < maxLines; index += 1) {
        const line = resumeLines[index];
        if (/^(?:summary|profile|objective|skills?|technical skills|core competencies|experience|work experience|employment history|education|projects?|certifications?|awards?|languages?)\s*:?$/i.test(line)) break;
        values.push(line);
      }
      return values.join("\n");
    };
    const fallback = {
      skills: fallbackSection(["skills", "technical skills", "core competencies", "key skills"], 8).replace(/\n/g, ", "),
      experience: fallbackSection(["experience", "work experience", "employment history", "professional experience"], 10),
      education: fallbackSection(["education", "academic background", "qualifications"], 7),
      projects: fallbackSection(["projects", "project experience", "key projects"], 7),
    };
    let extracted = {};
    if (process.env.OPENAI_API_KEY) {
      try {
        const completion = await openai.chat.completions.create({
          model: "gpt-4o-mini",
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: "Extract a resume into JSON only. Use keys fullName, email, phone, location, summary, skills, experience, education. Skills must be a comma-separated string; experience and education should use one item per line. Leave unknown fields empty." },
            { role: "user", content: text.slice(0, 18000) },
          ],
        });
        extracted = JSON.parse(completion.choices?.[0]?.message?.content || "{}");
      } catch (error) {
        // The uploaded document was read correctly. Keep that text available
        // even if the optional AI field extraction is temporarily unavailable.
        console.error("Resume AI extraction failed; returning readable text:", error.message);
      }
    }

    const usableAiFields = Object.fromEntries(Object.entries(extracted).filter(([, value]) => Array.isArray(value) ? value.length : String(value || "").trim()));
    const normalized = { ...fallback, ...usableAiFields };
    res.json({ text, extracted: normalized });
  } catch (error) {
    console.error("Resume builder import failed:", error.message);
    res.status(500).json({ message: "We could not read that file. Try a smaller PDF, DOCX, TXT, JPG, or PNG." });
  }
});

app.post("/api/document-generator/convert", documentConvertUpload.fields([
  { name: "files", maxCount: 20 },
  { name: "file", maxCount: 1 },
]), async (req, res) => {
  try {
    const files = [...(req.files?.files || []), ...(req.files?.file || [])];
    const file = files[0];
    const outputFormat = String(req.body?.outputFormat || "pdf").toLowerCase();
    if (!file) return res.status(400).json({ error: "Choose a file or images first." });
    if (files.length > 1 && files.some((item) => !(item.mimetype.startsWith("image/") || /\.(png|jpe?g)$/i.test(item.originalname)))) {
      return res.status(400).json({ error: "Multiple files can only be combined when every file is a JPG or PNG image." });
    }
    if (files.length > 1 && outputFormat !== "pdf") {
      return res.status(400).json({ error: "Multiple images can only be converted to PDF." });
    }
    const inputName = String(file.originalname || "document");
    const baseName = files.length > 1 ? "marketlence-images" : (inputName.replace(/\.[^/.]+$/, "").replace(/[^a-z0-9-_ ]/gi, "").slice(0, 80) || "document");
    const isImage = file.mimetype.startsWith("image/") || /\.(png|jpe?g)$/i.test(inputName);

    if (outputFormat === "pdf") {
      if (/\.pdf$/i.test(inputName)) {
        res.setHeader("Content-Type", "application/pdf");
        res.setHeader("Content-Disposition", `attachment; filename="${baseName}.pdf"`);
        return res.send(file.buffer);
      }
      if (isImage) {
        const pdf = await new Promise((resolve, reject) => {
          const doc = new PDFDocument({ autoFirstPage: false, margin: 35 }); const chunks = [];
          doc.on("data", (chunk) => chunks.push(chunk)); doc.on("end", () => resolve(Buffer.concat(chunks))); doc.on("error", reject);
          files.forEach((imageFile) => {
            doc.addPage({ size: "A4", margin: 35 });
            doc.image(imageFile.buffer, 35, 35, { fit: [525, 772], align: "center", valign: "center" });
          });
          doc.end();
        });
        res.setHeader("Content-Type", "application/pdf");
        res.setHeader("Content-Disposition", `attachment; filename="${baseName}.pdf"`);
        return res.send(pdf);
      }
      const pdf = await createTextPdf(baseName, await extractDocumentText(file));
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", `attachment; filename="${baseName}.pdf"`);
      return res.send(pdf);
    }

    const text = await extractDocumentText(file);
    if (outputFormat === "txt") {
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="${baseName}.txt"`);
      return res.send(text);
    }
    if (outputFormat === "docx") {
      const word = new WordDocument({ sections: [{ children: String(text).split(/\r?\n/).map((line) => new Paragraph(line || " ")) }] });
      const buffer = await Packer.toBuffer(word);
      res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
      res.setHeader("Content-Disposition", `attachment; filename="${baseName}.docx"`);
      return res.send(buffer);
    }
    if (outputFormat === "xlsx") {
      const rows = String(text).split(/\r?\n/).filter(Boolean).map((line) => [line]);
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows.length ? rows : [["No readable text found"]]), "Converted document");
      const buffer = XLSX.write(workbook, { type: "buffer", bookType: "xlsx" });
      res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
      res.setHeader("Content-Disposition", `attachment; filename="${baseName}.xlsx"`);
      return res.send(buffer);
    }
    return res.status(400).json({ error: "Choose PDF, Word, Excel, or text as the output format." });
  } catch (error) {
    console.error("Document conversion failed:", error.message);
    res.status(400).json({ error: error.message || "This file could not be converted." });
  }
});

const pushNotificationsEnabled = Boolean(
  process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY
);

if (pushNotificationsEnabled) {
  webpush.setVapidDetails(
    "mailto:care@marketlence.com",
    process.env.VAPID_PUBLIC_KEY,
    process.env.VAPID_PRIVATE_KEY
  );
} else {
  console.warn("Web push is disabled: VAPID keys are not configured.");
}

async function ensurePushSubscriptionsTable() {
  await db.query(`
    CREATE TABLE IF NOT EXISTS push_subscriptions (
      endpoint TEXT PRIMARY KEY,
      subscription JSONB NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
}

async function ensureJobColumns() {
  await Promise.all([
    db.query(
      "ALTER TABLE jobs ADD COLUMN IF NOT EXISTS apply_enabled BOOLEAN NOT NULL DEFAULT TRUE"
    ),
    db.query("ALTER TABLE jobs ADD COLUMN IF NOT EXISTS apply_link TEXT"),
    db.query("ALTER TABLE jobs ADD COLUMN IF NOT EXISTS job_category TEXT"),
    db.query("ALTER TABLE jobs ADD COLUMN IF NOT EXISTS country TEXT"),
    db.query("ALTER TABLE jobs ADD COLUMN IF NOT EXISTS last_date TEXT"),
    db.query("ALTER TABLE jobs ADD COLUMN IF NOT EXISTS posted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()"),
    db.query("ALTER TABLE jobs ADD COLUMN IF NOT EXISTS application_method TEXT"),
    db.query("ALTER TABLE jobs ADD COLUMN IF NOT EXISTS application_delivery_email TEXT"),
    db.query("ALTER TABLE jobs ADD COLUMN IF NOT EXISTS application_delivery_verified BOOLEAN NOT NULL DEFAULT FALSE"),
    db.query("ALTER TABLE jobs ALTER COLUMN title TYPE VARCHAR(300)"),
  ]);
}

const applicationStatuses = ["Applied", "Under Review", "Shortlisted", "Interview Scheduled", "Interview Completed", "Selected", "Not Selected", "Withdrawn"];

async function ensureApplicationTrackingTables() {
  await Promise.all([
    db.query("ALTER TABLE applications ADD COLUMN IF NOT EXISTS candidate_user_id INTEGER"),
    db.query("ALTER TABLE applications ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()"),
    db.query("ALTER TABLE applications ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()"),
    db.query("ALTER TABLE applications ADD COLUMN IF NOT EXISTS status_note TEXT"),
    db.query("ALTER TABLE applications ADD COLUMN IF NOT EXISTS candidate_phone VARCHAR(40)"),
    db.query("ALTER TABLE applications ADD COLUMN IF NOT EXISTS candidate_consent BOOLEAN NOT NULL DEFAULT FALSE"),
    db.query("ALTER TABLE applications ADD COLUMN IF NOT EXISTS candidate_consent_at TIMESTAMPTZ"),
    db.query("ALTER TABLE applications ADD COLUMN IF NOT EXISTS employer_delivery_status VARCHAR(40) NOT NULL DEFAULT 'not_required'"),
    db.query("ALTER TABLE applications ADD COLUMN IF NOT EXISTS employer_delivered_at TIMESTAMPTZ"),
    db.query("ALTER TABLE applications ADD COLUMN IF NOT EXISTS employer_delivery_error TEXT"),
    db.query("ALTER TABLE applications ALTER COLUMN status SET DEFAULT 'Applied'"),
    db.query("CREATE TABLE IF NOT EXISTS application_status_history (id SERIAL PRIMARY KEY, application_id INTEGER NOT NULL, status TEXT NOT NULL, note TEXT, changed_by_user_id INTEGER, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())"),
    db.query("CREATE TABLE IF NOT EXISTS application_messages (id SERIAL PRIMARY KEY, application_id INTEGER NOT NULL, sender_user_id INTEGER NOT NULL, sender_role TEXT NOT NULL, body TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())"),
    db.query("CREATE TABLE IF NOT EXISTS application_document_requests (id SERIAL PRIMARY KEY, application_id INTEGER NOT NULL, requested_by_user_id INTEGER NOT NULL, document_name TEXT NOT NULL, note TEXT, status TEXT NOT NULL DEFAULT 'requested', file_url TEXT, uploaded_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())"),
    db.query("CREATE TABLE IF NOT EXISTS application_scorecards (id SERIAL PRIMARY KEY, application_id INTEGER NOT NULL, employer_id INTEGER NOT NULL, reviewer_id INTEGER NOT NULL, skills_score INTEGER NOT NULL DEFAULT 0 CHECK (skills_score BETWEEN 0 AND 5), experience_score INTEGER NOT NULL DEFAULT 0 CHECK (experience_score BETWEEN 0 AND 5), communication_score INTEGER NOT NULL DEFAULT 0 CHECK (communication_score BETWEEN 0 AND 5), culture_score INTEGER NOT NULL DEFAULT 0 CHECK (culture_score BETWEEN 0 AND 5), recommendation TEXT NOT NULL DEFAULT 'Hold', notes TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), UNIQUE(application_id, reviewer_id))"),
    db.query("CREATE TABLE IF NOT EXISTS application_interviews (id SERIAL PRIMARY KEY, application_id INTEGER NOT NULL, employer_id INTEGER NOT NULL, scheduled_at TIMESTAMPTZ NOT NULL, interview_type VARCHAR(80) NOT NULL DEFAULT 'Video interview', interviewer_name VARCHAR(180), meeting_link TEXT, note TEXT, status VARCHAR(40) NOT NULL DEFAULT 'Scheduled', created_by_user_id INTEGER NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())"),
    db.query("ALTER TABLE application_interviews ADD COLUMN IF NOT EXISTS time_zone VARCHAR(100)"),
    db.query("ALTER TABLE application_interviews ADD COLUMN IF NOT EXISTS candidate_response VARCHAR(40)"),
    db.query("ALTER TABLE application_interviews ADD COLUMN IF NOT EXISTS candidate_response_note TEXT"),
    db.query("ALTER TABLE application_interviews ADD COLUMN IF NOT EXISTS candidate_responded_at TIMESTAMPTZ"),
    db.query("ALTER TABLE application_interviews ADD COLUMN IF NOT EXISTS cancellation_note TEXT"),
    db.query("ALTER TABLE application_interviews ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ"),
    db.query("ALTER TABLE application_interviews ADD COLUMN IF NOT EXISTS cancelled_by_user_id INTEGER"),
    db.query("ALTER TABLE application_scorecards ADD COLUMN IF NOT EXISTS submitted_at TIMESTAMPTZ"),
    db.query("CREATE TABLE IF NOT EXISTS employment_offers (id SERIAL PRIMARY KEY, application_id INTEGER NOT NULL, employer_id INTEGER NOT NULL, candidate_id INTEGER, jurisdiction_country VARCHAR(120) NOT NULL, jurisdiction_state VARCHAR(160) NOT NULL, job_title VARCHAR(160) NOT NULL, department VARCHAR(120), employment_type VARCHAR(80) NOT NULL, compensation TEXT NOT NULL, currency VARCHAR(12) NOT NULL, joining_date DATE, probation_terms TEXT, notice_terms TEXT, conditions TEXT, employer_terms TEXT NOT NULL, status VARCHAR(40) NOT NULL DEFAULT 'Sent', expires_at TIMESTAMPTZ, candidate_signature VARCHAR(180), candidate_accepted_at TIMESTAMPTZ, candidate_declined_at TIMESTAMPTZ, candidate_response_note TEXT, version INTEGER NOT NULL DEFAULT 1, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())"),
    db.query("CREATE TABLE IF NOT EXISTS job_reports (id SERIAL PRIMARY KEY, job_id INTEGER NOT NULL, reporter_user_id INTEGER NOT NULL, reason VARCHAR(100) NOT NULL, details TEXT, status VARCHAR(30) NOT NULL DEFAULT 'open', reviewed_by_user_id INTEGER, reviewed_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), UNIQUE(job_id, reporter_user_id))"),
    db.query("CREATE INDEX IF NOT EXISTS applications_candidate_tracking_idx ON applications (candidate_user_id, created_at DESC)"),
    db.query("CREATE INDEX IF NOT EXISTS application_status_history_lookup_idx ON application_status_history (application_id, created_at ASC)"),
    db.query("CREATE INDEX IF NOT EXISTS application_messages_lookup_idx ON application_messages (application_id, created_at ASC)"),
    db.query("CREATE INDEX IF NOT EXISTS application_document_requests_lookup_idx ON application_document_requests (application_id, created_at DESC)"),
    db.query("CREATE INDEX IF NOT EXISTS application_scorecards_lookup_idx ON application_scorecards (application_id, employer_id, updated_at DESC)"),
    db.query("CREATE INDEX IF NOT EXISTS application_interviews_lookup_idx ON application_interviews (application_id, employer_id, scheduled_at ASC)"),
    db.query("CREATE INDEX IF NOT EXISTS employment_offers_lookup_idx ON employment_offers (application_id, employer_id, status, created_at DESC)"),
    db.query("CREATE INDEX IF NOT EXISTS job_reports_moderation_idx ON job_reports (status, created_at DESC)"),
  ]);
  await db.query("UPDATE applications SET status='Applied' WHERE status IS NULL OR status IN ('Pending', 'Approved')");
  await db.query("UPDATE applications SET status='Not Selected' WHERE status='Rejected'");
}

async function ensureGovernmentJobAgentTables() {
  await db.query(`
    CREATE TABLE IF NOT EXISTS government_job_sources (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      url TEXT NOT NULL UNIQUE,
      enabled BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await db.query("ALTER TABLE government_job_sources ADD COLUMN IF NOT EXISTS state TEXT NOT NULL DEFAULT 'national'");
  await db.query("ALTER TABLE government_job_drafts ADD COLUMN IF NOT EXISTS state TEXT NOT NULL DEFAULT 'national'");
  await db.query("ALTER TABLE jobs ADD COLUMN IF NOT EXISTS government_state TEXT NOT NULL DEFAULT 'national'");

  await db.query(`
    CREATE TABLE IF NOT EXISTS government_job_drafts (
      id SERIAL PRIMARY KEY,
      source_id INTEGER,
      source_name TEXT NOT NULL,
      source_url TEXT NOT NULL,
      title TEXT NOT NULL,
      apply_link TEXT NOT NULL UNIQUE,
      visa_sponsorship BOOLEAN NOT NULL DEFAULT FALSE,
      status TEXT NOT NULL DEFAULT 'pending',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      reviewed_at TIMESTAMPTZ
    )
  `);

  try {
    const configuredSources = JSON.parse(process.env.GOVERNMENT_JOB_SOURCES || "[]");
    if (Array.isArray(configuredSources)) {
      for (const source of configuredSources) {
        if (source?.name && source?.url) {
          await db.query(
            `INSERT INTO government_job_sources (name, url)
             VALUES ($1, $2)
             ON CONFLICT (url) DO NOTHING`,
            [String(source.name).trim(), String(source.url).trim()]
          );
        }
      }
    }
  } catch (error) {
    console.log("GOVERNMENT_JOB_SOURCES must be valid JSON:", error.message);
  }
}

const governmentStateNames = ["Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chhattisgarh", "Goa", "Gujarat", "Haryana", "Himachal Pradesh", "Jharkhand", "Karnataka", "Kerala", "Madhya Pradesh", "Maharashtra", "Manipur", "Meghalaya", "Mizoram", "Nagaland", "Odisha", "Punjab", "Rajasthan", "Sikkim", "Tamil Nadu", "Telangana", "Tripura", "Uttar Pradesh", "Uttarakhand", "West Bengal", "Delhi", "Jammu and Kashmir", "Ladakh", "Puducherry"];
const governmentStateMarkers = {
  "Andhra Pradesh": ["andhra", "ap.gov.in", "ap.gov"], "Arunachal Pradesh": ["arunachal", "ar.gov.in"], "Assam": ["assam", "assam.gov.in"], "Bihar": ["bihar", "bihar.gov.in"], "Chhattisgarh": ["chhattisgarh", "cg.gov.in"], "Goa": ["goa.gov.in", "goa"], "Gujarat": ["gujarat", "gujarat.gov.in"], "Haryana": ["haryana", "hry.gov.in"], "Himachal Pradesh": ["himachal", "hp.gov.in"], "Jharkhand": ["jharkhand", "jharkhand.gov.in"], "Karnataka": ["karnataka", "kar.gov.in"], "Kerala": ["kerala", "kerala.gov.in"], "Madhya Pradesh": ["madhya", "mp.gov.in"], "Maharashtra": ["maharashtra", "maha.gov.in"], "Manipur": ["manipur", "manipur.gov.in"], "Meghalaya": ["meghalaya", "meghalaya.gov.in"], "Mizoram": ["mizoram", "mizoram.gov.in"], "Nagaland": ["nagaland", "nagaland.gov.in"], "Odisha": ["odisha", "orissa", "odisha.gov.in"], "Punjab": ["punjab", "punjab.gov.in"], "Rajasthan": ["rajasthan", "rajasthan.gov.in"], "Sikkim": ["sikkim", "sikkim.gov.in"], "Tamil Nadu": ["tamil nadu", "tn.gov.in", "tamilnad"], "Telangana": ["telangana", "telangana.gov.in", "tg.gov.in"], "Tripura": ["tripura", "tripura.gov.in"], "Uttar Pradesh": ["uttar pradesh", "up.gov.in", "upsssc", "uppsc"], "Uttarakhand": ["uttarakhand", "uk.gov.in"], "West Bengal": ["west bengal", "wb.gov.in"], "Delhi": ["delhi.gov.in", "nct delhi"], "Jammu and Kashmir": ["jammu", "kashmir", "jk.gov.in"], "Ladakh": ["ladakh", "ladakh.gov.in"], "Puducherry": ["puducherry", "py.gov.in"]
};
function governmentRegionFor(...values) {
  const text = values.join(" ").toLowerCase();
  const match = governmentStateNames.find((state) => text.includes(state.toLowerCase()));
  if (match) return match;
  return Object.entries(governmentStateMarkers).find(([, markers]) => markers.some((marker) => text.includes(marker)))?.[0] || "national";
}

async function classifyExistingGovernmentJobs() {
  const result = await db.query("SELECT j.id, j.title, j.company, j.location, s.url AS source_url, s.state AS source_state FROM jobs j LEFT JOIN government_job_sources s ON LOWER(s.name)=LOWER(j.company) WHERE j.job_category='Government' AND (j.government_state='national' OR j.government_state IS NULL)");
  await Promise.all(result.rows.map((job) => {
    const state = job.source_state && job.source_state !== "national" ? job.source_state : governmentRegionFor(job.title, job.company, job.location, job.source_url);
    return state === "national" ? Promise.resolve() : db.query("UPDATE jobs SET government_state=$1::text, location=$2::varchar WHERE id=$3", [state, state, job.id]);
  }));
}

async function ensureCompanyJobAgentTables() {
  await db.query(`
    CREATE TABLE IF NOT EXISTS company_job_sources (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      url TEXT NOT NULL UNIQUE,
      job_category TEXT NOT NULL DEFAULT 'Private',
      enabled BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await db.query(`
    CREATE TABLE IF NOT EXISTS company_job_drafts (
      id SERIAL PRIMARY KEY,
      source_id INTEGER,
      source_name TEXT NOT NULL,
      source_url TEXT NOT NULL,
      job_category TEXT NOT NULL DEFAULT 'Private',
      title TEXT NOT NULL,
      apply_link TEXT NOT NULL UNIQUE,
      status TEXT NOT NULL DEFAULT 'pending',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      reviewed_at TIMESTAMPTZ
    )
  `);

  // Existing Railway databases already have this table, so add the new
  // classification field safely during startup as well.
  await Promise.all([
    db.query("ALTER TABLE company_job_sources ADD COLUMN IF NOT EXISTS country TEXT NOT NULL DEFAULT 'global'"),
    db.query("ALTER TABLE company_job_sources ADD COLUMN IF NOT EXISTS last_scan_at TIMESTAMPTZ"),
    db.query("ALTER TABLE company_job_sources ADD COLUMN IF NOT EXISTS last_scan_error TEXT"),
    db.query("ALTER TABLE company_job_sources ADD COLUMN IF NOT EXISTS last_found_count INTEGER NOT NULL DEFAULT 0"),
    db.query("ALTER TABLE company_job_sources ADD COLUMN IF NOT EXISTS scan_failure_count INTEGER NOT NULL DEFAULT 0"),
    db.query("ALTER TABLE company_job_sources ADD COLUMN IF NOT EXISTS application_email TEXT"),
    db.query("ALTER TABLE company_job_sources ADD COLUMN IF NOT EXISTS application_email_verified BOOLEAN NOT NULL DEFAULT FALSE"),
    db.query("ALTER TABLE company_job_sources ADD COLUMN IF NOT EXISTS application_email_provenance TEXT"),
    db.query("ALTER TABLE company_job_sources ADD COLUMN IF NOT EXISTS application_email_discovered_at TIMESTAMPTZ"),
    db.query("ALTER TABLE company_job_drafts ADD COLUMN IF NOT EXISTS country TEXT NOT NULL DEFAULT 'global'"),
    db.query("ALTER TABLE company_job_drafts ADD COLUMN IF NOT EXISTS location TEXT"),
    db.query("ALTER TABLE company_job_drafts ADD COLUMN IF NOT EXISTS visa_sponsorship BOOLEAN NOT NULL DEFAULT FALSE"),
  ]);

  // A country-diverse set of official employer career pages. These are added
  // only when their URL is not already present, so sources managed from the
  // admin dashboard always remain untouched.
  const companyJobDefaultSources = [
    ["Amazon Careers", "https://www.amazon.jobs/en/", "global"],
    ["Microsoft Careers", "https://apply.careers.microsoft.com/careers", "global"],
    ["Accenture Careers", "https://www.accenture.com/us-en/careers/jobsearch", "global"],
    ["Tata Consultancy Services", "https://www.tcs.com/careers", "in"],
    ["Reliance Industries Careers", "https://careers.ril.com/", "in"],
    ["Emirates Group Careers", "https://www.emiratesgroupcareers.com/search-and-apply/", "ae"],
    ["Qantas Careers", "https://careers.qantas.com/", "au"],
    ["Shopify Careers", "https://www.shopify.com/careers", "ca"],
    ["Siemens Careers", "https://jobs.siemens.com/careers", "de"],
    ["IKEA Careers", "https://www.ikea.com/global/en/work-with-us/", "se"],
    ["L'Oreal Careers", "https://careers.loreal.com/en_US/jobs", "fr"],
    ["Philips Careers", "https://www.careers.philips.com/", "nl"],
    ["Tesco Careers", "https://careers.tesco.com/", "gb"],
    ["Allegro Careers", "https://jobs.allegro.eu/", "pl"],
    ["Nokia Careers", "https://www.nokia.com/about-us/careers/", "fi"],
    ["Grab Careers", "https://www.grab.careers/", "sg"],
    ["AirAsia Careers", "https://careers.airasia.com/", "my"],
    ["Samsung Careers", "https://www.samsung.com/us/careers/", "kr"],
    ["Toyota Careers", "https://careers.toyota.com/", "jp"],
    ["GCash Careers", "https://www.gcash.com/careers", "ph"],
    ["Viettel Careers", "https://tuyendung.viettel.vn/", "vn"],
    ["PTT Careers", "https://www.pttplc.com/en/Careers.aspx", "th"],
    ["Saudi Aramco Careers", "https://www.aramco.com/en/careers", "sa"],
    ["Standard Bank Careers", "https://careers.standardbank.com/", "za"],
    ["Safaricom Careers", "https://www.safaricom.co.ke/careers", "ke"],
    ["Mercado Libre Careers", "https://careers-meli.mercadolibre.com/", "ar"],
    ["Nubank Careers", "https://international.nubank.com.br/careers/", "br"],
    ["Turkcell Careers", "https://www.turkcell.com.tr/en/aboutus/careers", "tr"],
    // Zimbabwe: use official vacancy pages and retain the correct country on
    // every draft. Government listings live here rather than the India-only
    // government agent so they can be filtered as Zimbabwe opportunities.
    ["Econet Zimbabwe Careers", "https://econetafrica.com/careers", "zw"],
    ["Zimbabwe Public Service E-Recruitment", "https://erecruitment.psc.gov.zw/", "zw", "Government"],
    ["Zimbabwe Revenue Authority Vacancies", "https://zimra.co.zw/vacancies", "zw", "Government"],
    // India: use the country-specific listing pages where available. Generic
    // brand pages alone often contain no openings for a scanner to discover.
    ["TCS India Careers", "https://www.tcs.com/careers/india", "in"],
    ["TCS Rebegin Jobs", "https://www.tcs.com/careers/india/rebegin-job-codes", "in"],
    ["TCS Entry Level Jobs", "https://www.tcs.com/careers/india/entry-level", "in"],
    ["Infosys India Jobs", "https://career.infosys.com/joblist?companyhiringtype=il&countrycode=in&restartwithinfosys=true", "in"],
    ["Infosys Digital Careers", "https://digitalcareers.infosys.com/", "in"],
    ["Wipro Careers India", "https://careers.wipro.com/", "in"],
    ["HCLTech India Openings", "https://www.hcltech.com/engineering/job-opening?page=0", "in"],
    ["HCLTech India Careers", "https://www.hcltech.com/careers/opportunities?country=INDIA&experience=0", "in"],
    ["Tech Mahindra India Jobs", "https://careers.techmahindra.com/CurrentOpportunity.aspx", "in"],
    ["Reliance Retail Careers", "https://rcareers.ril.com/", "in"],
    ["Reliance Jio Careers", "https://careers.jio.com/", "in"],
    ["Larsen and Toubro Careers", "https://careers.larsentoubro.com/", "in"],
    ["LTIMindtree Careers", "https://www.ltimindtree.com/careers/", "in"],
    ["Tata Motors Careers", "https://www.tatamotors.com/careers/", "in"],
    ["Tata Steel Careers", "https://www.tatasteel.com/careers/", "in"],
    ["Mahindra Group Careers", "https://www.mahindra.com/careers", "in"],
    ["Capgemini India Careers", "https://www.capgemini.com/in-en/careers/", "in"],
    ["Cognizant India Careers", "https://careers.cognizant.com/global/en", "in"],
    ["Deloitte India Careers", "https://www.deloitte.com/in/en/careers.html", "in"],
    ["EY India Careers", "https://www.ey.com/en_in/careers", "in"],
    ["KPMG India Careers", "https://kpmg.com/in/en/home/careers.html", "in"],
    ["PwC India Careers", "https://www.pwc.in/careers.html", "in"],
    ["HDFC Bank Careers", "https://www.hdfcbank.com/personal/about-us/careers", "in"],
    ["ICICI Bank Careers", "https://www.icicibank.com/about-us/careers", "in"],
    ["Axis Bank Careers", "https://www.axisbank.com/careers", "in"],
    ["Kotak Careers", "https://www.kotak.com/en/careers.html", "in"],
    ["Flipkart Careers", "https://www.flipkartcareers.com/#!/joblist", "in"],
    ["Myntra Careers", "https://careers.myntra.com/", "in"],
    ["Swiggy Careers", "https://careers.swiggy.com/", "in"],
    ["Zomato Careers", "https://www.zomato.com/careers", "in"],
    ["PhonePe Careers", "https://www.phonepe.com/careers/", "in"],
    ["Razorpay Careers", "https://razorpay.com/careers/", "in"],
    ["Zoho Careers", "https://www.zoho.com/careers/", "in"],
    ["Freshworks Careers", "https://www.freshworks.com/company/careers/", "in"],
    ["Paytm Careers", "https://paytm.com/careers/", "in"],
    ["Ola Careers", "https://www.olacabs.com/careers", "in"],
    // India regional private employers, MSME-scale manufacturers, and startups.
    // These are employer-owned career pages, not generic job aggregators. The
    // listing parser and location agent extract the city/state per opening.
    ["Adani Careers — Gujarat", "https://careers.adani.com/", "in"],
    ["Zydus Lifesciences Careers — Gujarat", "https://www.zyduslife.com/careers", "in"],
    ["Torrent Group Careers — Gujarat", "https://www.torrentgroup.com/careers", "in"],
    ["Hero MotoCorp Careers — Haryana", "https://www.heromotocorp.com/en-in/careers.html", "in"],
    ["JBM Group Careers — Haryana", "https://www.jbmgroup.com/careers", "in"],
    ["Vardhman Textiles Careers — Punjab", "https://www.vardhman.com/careers", "in"],
    ["Trident Group Careers — Punjab", "https://www.tridentindia.com/careers", "in"],
    ["Amara Raja Careers — Andhra Pradesh", "https://careers.amararaja.com/", "in"],
    ["Jindal Steel Careers — Odisha", "https://www.jindalsteelpower.com/careers", "in"],
    ["Vedanta Careers — Rajasthan and Odisha", "https://www.vedantalimited.com/careers/", "in"],
    ["JSW Careers — Maharashtra and Karnataka", "https://www.jsw.in/careers", "in"],
    ["UST Careers — Kerala", "https://www.ust.com/en/careers", "in"],
    ["Muthoot Finance Careers — Kerala", "https://www.muthootfinance.com/careers", "in"],
    ["AU Small Finance Bank Careers — Rajasthan", "https://www.aubank.in/careers", "in"],
    ["Ather Energy Careers — Karnataka", "https://www.atherenergy.com/careers", "in"],
    ["Meesho Careers — Karnataka", "https://www.meesho.io/careers", "in"],
    ["Darwinbox Careers — Telangana", "https://darwinbox.com/careers", "in"],
    ["Cyient Careers — Telangana", "https://www.cyient.com/careers", "in"],
    ["Dr. Reddy's Careers — Telangana", "https://careers.drreddys.com/", "in"],
    ["TVS Motor Careers — Tamil Nadu", "https://www.tvsmotor.com/careers", "in"],
    ["Ashok Leyland Careers — Tamil Nadu", "https://www.ashokleyland.com/careers", "in"],
    ["Agnikul Cosmos Careers — Tamil Nadu", "https://www.agnikul.in/careers", "in"],
    ["Tata Technologies Careers — Maharashtra", "https://www.tatatechnologies.com/careers/", "in"],
    ["Persistent Systems Careers — Maharashtra", "https://www.persistent.com/careers/", "in"],
    ["Licious Careers — Karnataka", "https://www.licious.in/careers", "in"],
    ["Airtel Careers — Delhi NCR and Haryana", "https://www.airtel.in/careers", "in"],
    ["OYO Careers — Haryana", "https://careers.oyorooms.com/", "in"],
    ["Policybazaar Careers — Haryana", "https://www.policybazaar.com/careers/", "in"],
    ["IndiaMART Careers — Uttar Pradesh", "https://www.indiamart.com/careers.html", "in"],
    ["Info Edge Careers — Uttar Pradesh", "https://careers.infoedge.com/", "in"],
    ["Mankind Pharma Careers — Delhi NCR", "https://www.mankindpharma.com/career/", "in"],
    ["Dixon Technologies Careers — Uttar Pradesh", "https://www.dixoninfo.com/career", "in"],
    ["Bandhan Bank Careers — West Bengal", "https://www.bandhanbank.com/careers", "in"],
    ["Emami Careers — West Bengal", "https://www.emamiltd.in/careers", "in"],
    ["Godrej Careers — Maharashtra", "https://careers.godrej.com/", "in"],
    ["Bajaj Finserv Careers — Maharashtra", "https://www.bajajfinserv.in/careers", "in"],
    ["Lupin Careers — Maharashtra", "https://www.lupin.com/careers/", "in"],
    ["Mahindra Finance Careers — Maharashtra", "https://www.mahindrafinance.com/careers", "in"],
    ["Aurobindo Pharma Careers — Telangana", "https://www.aurobindo.com/careers", "in"],
    ["GMR Group Careers — Delhi and Andhra Pradesh", "https://www.gmrgroup.in/careers", "in"],
    ["Arvind Careers — Gujarat", "https://www.arvind.com/careers", "in"],
    ["Nuvoco Vistas Careers — Chhattisgarh", "https://www.nuvoco.com/careers", "in"],
    // Verified direct vacancy pages with broad regional footprints.
    ["ITC Current Openings — West Bengal and India", "https://recruitment.itcportal.com/jobs/Careers", "in"],
    ["Shree Cement Careers — Rajasthan", "https://www.shreecement.com/careers", "in"],
    ["Dalmia Bharat Current Openings — Odisha and India", "https://www.dalmiabharat.com/current-openings/", "in"],
    ["Bharat Forge Careers — Maharashtra", "https://www.bharatforge.com/careers/careers", "in"],
    // Public ATS board APIs expose the employer's own published roles as JSON.
    // They are substantially more reliable than browser-rendered careers pages.
    ["Anthropic Careers", "https://boards-api.greenhouse.io/v1/boards/anthropic/jobs", "us"],
    ["Coinbase Careers", "https://boards-api.greenhouse.io/v1/boards/coinbase/jobs", "global"],
    ["Datadog Careers", "https://boards-api.greenhouse.io/v1/boards/datadog/jobs", "us"],
    ["Figma Careers", "https://boards-api.greenhouse.io/v1/boards/figma/jobs", "us"],
    ["Asana Careers", "https://boards-api.greenhouse.io/v1/boards/asana/jobs", "us"],
    ["Reddit Careers", "https://boards-api.greenhouse.io/v1/boards/reddit/jobs", "us"],
    ["Canonical Careers", "https://canonical.com/careers/all-jobs", "global"],
    ["GitLab Careers", "https://about.gitlab.com/jobs/", "global"],
    ["Automattic Careers", "https://automattic.com/work-with-us/", "global"],
    ["Stripe Careers", "https://stripe.com/jobs/search", "global"],
    ["Atlassian Careers", "https://www.atlassian.com/company/careers/all-jobs", "global"],
  ];
  for (const [name, url, country, jobCategory = "Private"] of companyJobDefaultSources) {
    await db.query(
      "INSERT INTO company_job_sources (name, url, job_category, country) VALUES ($1, $2, $3, $4) ON CONFLICT (url) DO NOTHING",
      [name, url, jobCategory, country]
    );
  }

  // Sources added before country tracking existed are repaired during startup.
  const sources = await db.query("SELECT id, name, url, country FROM company_job_sources");
  for (const source of sources.rows) {
    const inferredCountry = inferSourceCountry(source.name, source.url);
    if ((source.country === "global" || !source.country) && inferredCountry !== "global") {
      await db.query("UPDATE company_job_sources SET country=$1 WHERE id=$2", [inferredCountry, source.id]);
    }
  }
  await db.query(`UPDATE company_job_drafts d SET country=s.country
    FROM company_job_sources s
    WHERE d.source_id=s.id AND (d.country IS NULL OR d.country='global') AND s.country <> 'global'`);
  // The public country selector uses ISO "gb" (not the legacy "uk" value).
  // EU-wide resources are intentionally available to every country filter.
  await Promise.all([
    db.query("UPDATE company_job_sources SET country='gb' WHERE country='uk'"),
    db.query("UPDATE company_job_drafts SET country='gb' WHERE country='uk'"),
    db.query("UPDATE jobs SET country='gb' WHERE country='uk'"),
    db.query("UPDATE company_job_sources SET country='global' WHERE country='eu'"),
    db.query("UPDATE company_job_drafts SET country='global' WHERE country='eu'"),
    db.query("UPDATE jobs SET country='global' WHERE country='eu'"),
  ]);
  await db.query(`UPDATE jobs j SET country=s.country
    FROM company_job_sources s
    WHERE LOWER(j.company)=LOWER(s.name) AND j.employer_id IS NULL
      AND j.job_category='Private' AND (j.country IS NULL OR j.country IN ('', 'in', 'global'))
      AND s.country <> 'global'`);

  // Keep a small, verified correction list for resources whose old careers
  // endpoint has moved. More links can be added after official verification.
  await db.query(
    "UPDATE company_job_sources SET url=$1, enabled=TRUE, last_scan_error=NULL, scan_failure_count=0 WHERE name='ALDI Sud Germany'",
    ["https://jobs.aldi-sued.de/viewalljobs/?locale=de_DE"]
  );

  // Do not repeatedly hit endpoints that are conclusively unavailable or
  // unsafe. They remain visible in the dashboard and can be retried later.
  await db.query(`UPDATE company_job_sources
    SET enabled=FALSE,
        last_scan_error=CASE WHEN last_scan_error LIKE 'Paused:%' THEN last_scan_error ELSE 'Paused: unavailable or unsafe resource. ' || last_scan_error END
    WHERE enabled=TRUE AND last_scan_error IS NOT NULL
      AND last_scan_error ~* 'status code 404|enotfound|certificate has expired|self-signed certificate|unable to verify the first certificate|hostname/ip does not match certificate|unsupported protocol'`);
}

function inferSourceCountry(...values) {
  const text = values.join(" ").toLowerCase();
  const namedCountries = [
    ["united states", "us"], ["usa", "us"], ["united kingdom", "gb"], [" uk ", "gb"],
    ["germany", "de"], ["deutschland", "de"], ["canada", "ca"], ["australia", "au"],
    ["new zealand", "nz"], ["ireland", "ie"], ["france", "fr"], ["spain", "es"], ["italy", "it"],
    ["netherlands", "nl"], ["poland", "pl"], ["finland", "fi"], ["denmark", "dk"], ["sweden", "se"],
    ["norway", "no"], ["belgium", "be"], ["switzerland", "ch"], ["austria", "at"], ["portugal", "pt"],
    ["india", "in"], ["japan", "jp"], ["south korea", "kr"], ["korea", "kr"], ["singapore", "sg"],
    ["malaysia", "my"], ["indonesia", "id"], ["philippines", "ph"], ["vietnam", "vn"], ["thailand", "th"],
    ["china", "cn"], ["taiwan", "tw"], ["pakistan", "pk"], ["bangladesh", "bd"], ["brazil", "br"],
    ["mexico", "mx"], ["argentina", "ar"], ["colombia", "co"], ["chile", "cl"], ["peru", "pe"],
    ["south africa", "za"], ["nigeria", "ng"], ["kenya", "ke"], ["egypt", "eg"], ["saudi", "sa"],
    ["united arab emirates", "ae"], ["uae", "ae"], ["turkey", "tr"], ["türkiye", "tr"], ["russia", "ru"],
    ["zimbabwe", "zw"],
  ];
  const named = namedCountries.find(([name]) => text.includes(name));
  if (named) return named[1];
  try {
    const host = new URL(values.find((value) => String(value || "").startsWith("http")) || "").hostname.toLowerCase();
    if (host.endsWith(".co.uk")) return "gb";
    const tld = host.split(".").pop();
    return /^[a-z]{2}$/.test(tld) && !["io", "ai", "tv"].includes(tld) ? tld : "global";
  } catch { return "global"; }
}

const visaJobDefaultSources = [
  ["Canada Job Bank", "https://www.jobbank.gc.ca/findajob/foreign-candidates", "ca"],
  ["Canada Job Bank — Temporary Foreign Workers", "https://www.jobbank.gc.ca/landing-tfw-international.xhtml?wbdisable=false", "ca", "job listings"],
  ["Canada Job Bank — LMIA requested openings", "https://www.jobbank.gc.ca/jobsearch/jobsearch?searchstring=lmia", "ca", "job listings"],
  ["Canada Job Bank — Recognized Employer openings", "https://www.jobbank.gc.ca/jobsearch/jobsearch?fsrc=32", "ca", "job listings"],
  ["Make it in Germany", "https://www.make-it-in-germany.com/en/working-in-germany/job-listings", "de"],
  ["UK Find a Job", "https://findajob.dwp.gov.uk/", "gb"],
  ["UK Find a Job — Visa Sponsorship", "https://findajob.dwp.gov.uk/search?loc=86383&pp=50&q=Visa+sponsorship", "gb"],
  ["NHS Jobs — Visa Sponsorship", "https://www.jobs.nhs.uk/candidate/search/results?keyword=visa%20sponsorship&language=en", "gb"],
  ["Workforce Australia", "https://www.workforceaustralia.gov.au/", "au"],
  ["JobsIreland", "https://www.jobsireland.ie/", "ie"],
  ["Work in Finland", "https://tyomarkkinatori.fi/en", "fi"],
  ["Work in Denmark", "https://www.workindenmark.dk/", "dk"],
  ["France Travail", "https://www.francetravail.fr/", "fr"],
  ["Netherlands Werk.nl", "https://www.werk.nl/", "nl"],
  ["Sweden Platsbanken", "https://arbetsformedlingen.se/other-languages/english-engelska/work-in-sweden", "se"],
  ["Singapore MyCareersFuture", "https://www.mycareersfuture.gov.sg/", "sg"],
  ["EURES European Job Network", "https://eures.europa.eu/index_en", "global"],
  ["Relocate.me", "https://relocate.me/", "global"],
  ["Visa Jobs", "https://www.visajobs.com/", "global"],
  ["MyVisaJobs — H-1B Jobs", "https://www.myvisajobs.com/", "us", "job listings"],
  ["U.S. SeasonalJobs.gov — H-2A/H-2B", "https://seasonaljobs.dol.gov/", "us", "job listings"],
  ["Work in Austria — International Jobs", "https://www.workinaustria.com/en/jobs/", "at", "job listings"],
  ["Work in Finland — International Jobs", "https://www.workinfinland.com/en/", "fi", "job listings"],
  ["Work in Estonia — International Jobs", "https://www.workinestonia.com/jobs/", "ee", "job listings"],
  ["Czech Labour Office — Jobs for Foreigners", "https://mpsv.gov.cz/en/job-for-foreigners", "cz", "job listings"],
  ["Luxembourg ADEM JobBoard", "https://adem.public.lu/en/jobboard.html", "lu", "job listings"],
  ["Switzerland Job-Room", "https://www.arbeit.swiss/secoalv/en/home/menue/stellensuchende/job-suche.html", "ch", "job listings"],
  ["Slovenia Employment Service", "https://www.ess.gov.si/iskalci-zaposlitve/iskanje-zaposlitve/", "si", "job listings"],
  ["Malta Jobsplus", "https://jobsplus.gov.mt/", "mt", "job listings"],
  ["USCIS — H-1B Specialty Occupations", "https://www.uscis.gov/working-in-the-united-states/h-1b-specialty-occupations", "us", "official guidance", false],
  ["USCIS — H-1B Electronic Registration", "https://www.uscis.gov/working-in-the-united-states/h-1b-electronic-registration-process", "us", "official guidance", false],
  ["U.S. DOL FLAG — H-1B Labor Condition Application", "https://flag.dol.gov/programs/H-1B", "us", "official guidance", false],
  ["U.S. DOL — H-1B Advisor", "https://webapps.dol.gov/elaws/h1b/default.aspx", "us", "official guidance", false],
  ["U.S. DOL — H-1B Disclosure Data", "https://www.dol.gov/agencies/eta/foreign-labor/performance", "us", "sponsor research", false],
  ["U.S. Department of State — Temporary Worker Visas", "https://travel.state.gov/content/travel/en/us-visas/employment/temporary-worker-visas.html", "us", "official guidance", false],
  ["H1BGrader — Sponsor Database", "https://h1bgrader.com/", "us", "sponsor research", false],
  ["H1BData — Sponsor & Salary Database", "https://h1bdata.info/", "us", "sponsor research", false],
  ["Jobbatical Jobs", "https://jobbatical.com/jobs", "global"],
  ["New Zealand Government Jobs", "https://jobs.govt.nz/", "nz"],
  ["Poland ePraca", "https://oferty.praca.gov.pl/portal/pl", "pl"],
  ["Brazil Emprega Brasil", "https://empregabrasil.trabalho.gov.br/", "br"],
  ["South African Government Jobs", "https://www.gov.za/jobs", "za"],
  ["South Africa SITA eRecruitment", "https://www.eservices.gov.za/eRecruitmentCitizen/Vacancy/BrowseVacancy/1", "za"],
  ["India National Career Service", "https://www.ncs.gov.in/Pages/Search.aspx?OT=National+Career+Service+portal", "in"],
  ["Japan Hello Work", "https://www.hellowork.mhlw.go.jp/", "jp"],
  ["Philippines PhilJobNet", "https://philjobnet.gov.ph/job-vacancies/?c=1", "ph"],
  ["Malaysia MYFutureJobs", "https://myfuturejobs.gov.my/home-1/", "my"],
  ["Portugal IEFP Online", "https://iefponline.iefp.pt/", "pt"],
  ["Italy Cliclavoro", "https://www.cliclavoro.gov.it/", "it"],
  ["Norway NAV Jobs", "https://arbeidsplassen.nav.no/stillinger", "no"],
  ["Estonia Unemployment Insurance Fund", "https://www.tootukassa.ee/en", "ee"],
  ["Croatia Employment Service", "https://www.hzz.hr/en/", "hr"],
  ["Latvia State Employment Agency", "https://www.nva.gov.lv/en", "lv"],
  ["Lithuania Employment Service", "https://uzt.lt/en/", "lt"],
  ["Romania National Employment Agency", "https://www.anofm.ro/", "ro"],
  ["Greece Public Employment Service", "https://www.dypa.gov.gr/en", "gr"],
  ["Türkiye İşkur", "https://www.iskur.gov.tr/en/", "tr"],
  ["Spain Empléate", "https://empleate.gob.es/empleo/", "es"],
  ["Belgium Actiris", "https://www.actiris.brussels/en/citizens/jobseekers/", "be"],
  ["Canada — Work in Canada", "https://www.canada.ca/en/immigration-refugees-citizenship/services/work-canada.html", "ca", "official guidance", false],
  ["Canada — Employer-specific work permits", "https://www.canada.ca/en/immigration-refugees-citizenship/services/work-canada/employer-specific.html", "ca", "official guidance", false],
  ["Canada — International Mobility Program", "https://www.canada.ca/en/employment-social-development/services/foreign-workers/exemption-labour-market-impact.html", "ca", "official guidance", false],
  ["Canada — Global Talent Stream", "https://www.canada.ca/en/employment-social-development/services/foreign-workers/global-talent.html", "ca", "official guidance", false],
  ["Canada — Atlantic Immigration Program", "https://www.canada.ca/en/immigration-refugees-citizenship/services/immigrate-canada/atlantic-immigration.html", "ca", "official guidance", false],
  ["UK — Register of Licensed Sponsors", "https://www.gov.uk/government/publications/register-of-licensed-sponsors-workers", "gb", "sponsor research", false],
  ["Germany — EU Blue Card", "https://www.make-it-in-germany.com/en/visa-residence/types/eu-blue-card", "de", "official guidance", false],
  ["Australia — Employing Overseas Workers", "https://immi.homeaffairs.gov.au/employing-overseas-workers", "au", "official guidance", false],
  ["Australia — Work Visa Finder", "https://immi.homeaffairs.gov.au/visas/getting-a-visa/visa-finder/work", "au", "official guidance", false],
  ["Ireland — Employment Permits", "https://enterprise.gov.ie/en/what-we-do/workplace-and-skills/employment-permits/", "ie", "official guidance", false],
  ["Ireland — Critical Skills Eligible Occupations", "https://enterprise.gov.ie/en/what-we-do/workplace-and-skills/employment-permits/employment-permit-eligibility/highly-skilled-eligible-occupations-list/", "ie", "official guidance", false],
  ["Netherlands — Recognised Sponsor Register", "https://ind.nl/en/public-register-recognised-sponsors", "nl", "sponsor research", false],
  ["Denmark — Positive List for Skilled Work", "https://www.nyidanmark.dk/en-GB/You-want-to-apply/Work/The-Positive-List", "dk", "official guidance", false],
  ["New Zealand — Accredited Employer Work Visa", "https://www.immigration.govt.nz/visas/accredited-employer-work-visa/", "nz", "official guidance", false],
  ["New Zealand — Green List Roles", "https://www.immigration.govt.nz/work/requirements-for-work-visas/green-list-occupations-qualifications-and-skills/", "nz", "official guidance", false],
  ["Sweden — Work Permit", "https://www.migrationsverket.se/en/you-want-to-apply/work/employee-or-self-employed/employees.html", "se", "official guidance", false],
  ["Finland — Residence Permit for an Employed Person", "https://migri.fi/en/residence-permit-for-an-employed-person", "fi", "official guidance", false],
  ["Singapore — Employment Pass", "https://www.mom.gov.sg/passes-and-permits/employment-pass", "sg", "official guidance", false],
  ["Canada — Global Skills Strategy", "https://www.canada.ca/en/immigration-refugees-citizenship/services/work-canada/permit/temporary/global-skills-strategy.html", "ca", "official guidance", false],
  ["Canada — Temporary Foreign Worker Program", "https://www.canada.ca/en/employment-social-development/services/foreign-workers.html", "ca", "official guidance", false],
  ["United States — H-2A/H-2B Programs", "https://www.dol.gov/agencies/eta/foreign-labor/programs", "us", "official guidance", false],
  ["Austria — Red-White-Red Card", "https://www.migration.gv.at/en/types-of-immigration/permanent-immigration/", "at", "official guidance", false],
  ["Czechia — Employee Card", "https://frs.gov.cz/en/visa-and-residence-permits/third-country-nationals/long-term-residence-permit/employee-card/", "cz", "official guidance", false],
  ["Luxembourg — Working in Luxembourg", "https://guichet.public.lu/en/citoyens/immigration/plus-3-mois/ressortissant-tiers/salarie.html", "lu", "official guidance", false],
  ["Switzerland — Working in Switzerland", "https://www.sem.admin.ch/sem/en/home/overview-arbeit.html", "ch", "official guidance", false],
  ["Slovenia — Single Residence and Work Permit", "https://www.gov.si/en/topics/entry-and-residence/residence-in-slovenia/", "si", "official guidance", false],
  ["Malta — Single Permit", "https://identita.gov.mt/expatriates-unit-non-eu-nationals/", "mt", "official guidance", false],
  ["Japan — Work or Long-Term Stay Visa", "https://www.mofa.go.jp/j_info/visit/visa/long/visa1.html", "jp", "official guidance", false],
  ["Norway — Skilled Workers", "https://www.udi.no/en/want-to-apply/work-immigration/skilled-workers/", "no", "official guidance", false],
  ["Iceland — Available Jobs", "https://island.is/en/see-jobs", "is", "job listings"],
  ["Iceland — Work Permit", "https://island.is/en/apply-for-a-work-permit", "is", "official guidance", false],
  ["Cyprus — Third-Country Employment", "https://www.gov.cy/en/service/application-for-employment-of-third-country-nationals/", "cy", "official guidance", false],
  ["Cyprus — Single Work Permit", "https://www.gov.cy/mip-md/en/documents/remunerated-employment-single-permit-gen/", "cy", "official guidance", false],
  ["Slovakia — Employment of Foreigners", "https://www.employment.gov.sk/en/labour-employment/employment-support/employment-foreigners.html", "sk", "official guidance", false],
  ["Oman — Work Visa", "https://gov.om/en/w/get-a-work-visa", "om", "official guidance", false],
  ["Qatar — Residence and Work Permits", "https://portal.www.gov.qa/wps/wcm/connect/hukoomi%2Bweb%2Bcontent/hukoomi/topics/visas%2Band%2Bofficial%2Bdocuments/residenceandworkpermits", "qa", "official guidance", false],
  ["Thailand — Work and Business e-Visa", "https://www.thaievisa.go.th/", "th", "official guidance", false],
  ["Israel — Foreign Expert Work Permit", "https://www.gov.il/en/service/working_permit_for_foreign_workers/", "il", "official guidance", false],
  ["Mauritius — Work Permit Unit", "https://empment-labour.govmu.org/Pages/Work%20Permit/AboutWP.aspx", "mu", "official guidance", false],
  ["Mauritius — Occupation Permit", "https://passport.govmu.org/passport/?page_id=626", "mu", "official guidance", false],
  ["Liechtenstein — Employment Residence Permits", "https://www.llv.li/en/national-administration/migration-and-passport-office/residing-in-liechtenstein", "li", "official guidance", false],
  ["Azerbaijan — Foreign Worker Permits", "https://www.asan.gov.az/en/service/asan-xidmetler/miqrasiya-xidmetleri/ecnebilere-ve-vetendasligi-olmayan-sexslere-haqqi-oedenilen-emek-fealiyyeti-ile-mesgul-olmalari-uecuen-is-icazelerin-verilmesi", "az", "official guidance", false],
  ["Azerbaijan — Migration E-Services", "https://eservice.migration.gov.az/?lang=en", "az", "official guidance", false],
  ["Brunei — Employing Workers", "https://www.business.gov.bn/employing-workers/", "bn", "official guidance", false],
  ["Brunei — Employment Visa Guidance", "https://www.mfa.gov.bn/Pages/faq.aspx", "bn", "official guidance", false],
  ["Georgia — Work Residence Permits", "https://sda.gov.ge/en/products/migration-residence-permits/", "ge", "official guidance", false],
  ["Georgia — Work and Immigration Updates", "https://www.geoconsul.gov.ge/en/news", "ge", "official guidance", false],
  ["Jordan — Non-Jordanian Workers", "https://mol.gov.jo/EN/Pages/NonJordanian_workers", "jo", "official guidance", false],
  ["Kazakhstan — Employment Visas", "https://www.gov.kz/org/mfa-toronto/activities/52809?lang=en", "kz", "official guidance", false],
  ["Kazakhstan — Visa Invitation Service", "https://www.gov.kz/services/3895?lang=en", "kz", "official guidance", false],
  ["Albania — Migrant Worker Rights and Permits", "https://inspektoriatipunes.gov.al/wp-content/uploads/2025/02/KNOW-YOUR-RIGHTS-A-Guide-for-Migrant-Workers-in-Albania_English_compressed.pdf", "al", "official guidance", false],
  ["Armenia — Employment-based Residence", "https://migration.mia.gov.am/en/acquiring-employment-based-residence-status", "am", "official guidance", false],
  ["Armenia — e-Work Vacancies", "https://e-work.am/", "am", "official guidance", false],
  ["Bosnia and Herzegovina — Foreign-worker Permits", "https://www.mcp.gov.ba/en/faq-in-the-sector-for-work-employment-social-protection-and-pensions", "ba", "official guidance", false],
  ["Bosnia and Herzegovina — Information for Foreign Workers", "https://msb.gov.ba/en/information-for-foreigners", "ba", "official guidance", false],
  ["Kosovo — Foreign-worker Permit Requirements", "https://cps.rks-gov.net/wp-content/uploads/2020/09/LAW_NO._04_L-219_ON_FOREIGNERS.pdf", "xk", "official guidance", false],
  ["Moldova — Legal Employment for Foreigners", "https://inimi.igm.gov.md/en/legal-employment-in-the-republic-of-moldova", "md", "official guidance", false],
  ["Moldova — Provisional Stay for Work", "https://igm.gov.md/en/services/right-to-stay/provisional-stay-for-work-purposes", "md", "official guidance", false],
  ["Montenegro — Labour and Employment", "https://www.gov.me/en/article/labour-and-employment", "me", "official guidance", false],
  ["Montenegro — Work Visa Guidance", "https://www.gov.me/en/article/what-is-a-visa-2", "me", "official guidance", false],
  ["North Macedonia — Work Visas and Permits", "https://investnorthmacedonia.gov.mk/work-visas-and-permits/", "mk", "official guidance", false],
  ["Uzbekistan — Services for Foreign Workers", "https://my.gov.uz/en/for-foreigners", "uz", "official guidance", false],
  ["Colombia — Work Visa Categories", "https://www.cancilleria.gov.co/atencion-y-servicio-al-ciudadano/tramites-y-servicios/visa/tipos-de-visa", "co", "official guidance", false],
  ["Colombia — Hiring Foreign Workers", "https://vui.gov.co/es/portafolio-de-tramites/migracion", "co", "official guidance", false],
  ["Costa Rica — Foreign-worker Guidance", "https://www.mtss.go.cr/temas-laborales/", "cr", "official guidance", false],
  ["Dominican Republic — Temporary Employment Residence", "https://migracion.gob.do/servicio/residencia-temporal-laboral-rt-3/", "do", "official guidance", false],
  ["Ecuador — Temporary Work Residence Visas", "https://www.cancilleria.gob.ec/2020/06/16/visa-residencia-temporal/", "ec", "official guidance", false],
  ["Ecuador — Migrant Employment Guidance", "https://encuentraempleo.trabajo.gob.ec/socioEmpleo-war/paginas/oit/refugiadoMigrante.jsf", "ec", "official guidance", false],
  ["Egypt — Foreign-worker Permits", "https://www.labour.gov.eg/ar/%D8%B9%D9%86-%D8%A7%D9%84%D9%88%D8%B2%D8%A7%D8%B1%D8%A9/%D8%A7%D9%84%D8%A5%D8%AF%D8%A7%D8%B1%D8%A7%D8%AA-%D8%A7%D9%84%D9%85%D8%B1%D9%83%D8%B2%D9%8A%D8%A9/%D8%A7%D9%84%D8%AA%D8%B4%D8%BA%D9%8A%D9%84-%D9%88%D9%85%D8%B9%D9%84%D9%88%D9%85%D8%A7%D8%AA-%D8%B3%D9%88%D9%82-%D8%A7%D9%84%D8%B9%D9%85%D9%84/%D8%A5%D9%84%D8%A5%D8%AF%D8%A7%D8%B1%D8%A9-%D8%A7%D9%84%D8%B9%D8%A7%D9%85%D8%A9-%D9%84%D8%AA%D8%B1%D8%A7%D8%AE%D9%8A%D8%B5-%D8%B9%D9%85%D9%84-%D8%A7%D9%84%D8%A3%D8%AC%D8%A7%D9%86%D8%A8/", "eg", "official guidance", false],
  ["Ghana — Work Permits", "https://mint.gov.gh/services/work-permit", "gh", "official guidance", false],
  ["Morocco — Foreign-worker Labour Code", "https://adala.justice.gov.ma/api/uploads/2024/04/30/code%20du%20travail-1714463246806.pdf", "ma", "official guidance", false],
  ["Nigeria — Expatriate Employment Visa", "https://immigration.gov.ng/info-center/employment-visa-expatriate-r2a/", "ng", "official guidance", false],
  ["Nigeria — e-CERPAC Work Residence", "https://cerpac.immigration.gov.ng/about-us", "ng", "official guidance", false],
  ["Panama — Labour Migration Permits", "https://www.mitradel.gob.pa/empleo/migracion-laboral/", "pa", "official guidance", false],
  ["Panama — Foreign-worker Authorization", "https://panamadigital.gob.pa/InformacionTramite/autorizacion-para-contratar-trabajadores-extranjeros", "pa", "official guidance", false],
  ["Ukraine — Foreign-worker Permits", "https://dcz.gov.ua/employer/foreign", "ua", "official guidance", false],
  ["Ukraine — Employment Residence Permits", "https://dmsu.gov.ua/en-home/services/documenting-foreigners/issuance-of-temporary-residence-permit.html?sfns=0", "ua", "official guidance", false],
  ["Uruguay — Employing Foreign Workers", "https://www.gub.uy/ministerio-trabajo-seguridad-social/politicas-y-gestion/contratacion-trabajadores-extranjeros-bajo-regimen-dependencia-laboral", "uy", "official guidance", false],
];

// These are official national or public job boards expressly intended to help
// overseas applicants find work. Individual listings often do not repeat the
// phrase "visa sponsorship", so rejecting them solely on that phrase leaves
// their country with no results (notably Germany's official Make it in Germany board).
const trustedVisaListingSources = new Set([
  "Canada Job Bank", "Make it in Germany", "UK Find a Job", "Workforce Australia",
  "JobsIreland", "Work in Finland", "Work in Denmark", "France Travail",
  "Netherlands Werk.nl", "Sweden Platsbanken", "Singapore MyCareersFuture",
  "EURES European Job Network", "New Zealand Government Jobs", "Poland ePraca",
  "Brazil Emprega Brasil", "South African Government Jobs", "South Africa SITA eRecruitment",
  "India National Career Service", "Japan Hello Work", "Philippines PhilJobNet",
  "Malaysia MYFutureJobs", "Portugal IEFP Online", "Italy Cliclavoro", "Norway NAV Jobs",
  "Estonia Unemployment Insurance Fund", "Croatia Employment Service", "Latvia State Employment Agency",
  "Lithuania Employment Service", "Romania National Employment Agency", "Greece Public Employment Service",
  "Türkiye İşkur", "Spain Empléate", "Belgium Actiris", "U.S. SeasonalJobs.gov — H-2A/H-2B",
  "Work in Austria — International Jobs", "Work in Finland — International Jobs", "Work in Estonia — International Jobs",
  "Czech Labour Office — Jobs for Foreigners",
]);

async function ensureVisaJobAgentTables() {
  await db.query(`CREATE TABLE IF NOT EXISTS visa_job_sources (
    id SERIAL PRIMARY KEY, name TEXT NOT NULL, url TEXT NOT NULL UNIQUE,
    country TEXT NOT NULL DEFAULT 'global', enabled BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
  await Promise.all([
    db.query("ALTER TABLE visa_job_sources ADD COLUMN IF NOT EXISTS source_type TEXT NOT NULL DEFAULT 'job listings'"),
    db.query("ALTER TABLE visa_job_sources ADD COLUMN IF NOT EXISTS last_scan_at TIMESTAMPTZ"),
    db.query("ALTER TABLE visa_job_sources ADD COLUMN IF NOT EXISTS last_scan_error TEXT"),
    db.query("ALTER TABLE visa_job_sources ADD COLUMN IF NOT EXISTS last_found_count INTEGER NOT NULL DEFAULT 0"),
  ]);
  await db.query(`CREATE TABLE IF NOT EXISTS visa_job_drafts (
    id SERIAL PRIMARY KEY, source_id INTEGER, source_name TEXT NOT NULL, source_url TEXT NOT NULL,
    country TEXT NOT NULL DEFAULT 'global', title TEXT NOT NULL, apply_link TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL DEFAULT 'pending', created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), reviewed_at TIMESTAMPTZ)`);
  for (const [name, url, country, sourceType = "job listings", enabled = true] of visaJobDefaultSources) {
    await db.query("INSERT INTO visa_job_sources (name, url, country, source_type, enabled) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (url) DO UPDATE SET name=EXCLUDED.name, country=EXCLUDED.country, source_type=EXCLUDED.source_type", [name, url, country, sourceType, enabled]);
  }
}

function cleanGovernmentJobText(value) {
  return String(value || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function findGovernmentJobLinks(html, sourceUrl) {
  const links = [];
  const pattern = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  const keywords = /recruit|vacan|employment|notification|advertisement|exam|appointment|post|job|career|opening|opportunit/i;
  let match;

  while ((match = pattern.exec(html)) && links.length < 30) {
    const title = cleanGovernmentJobText(match[2]);
    let applyLink;
    try {
      applyLink = new URL(match[1], sourceUrl).href;
    } catch {
      continue;
    }

    if (title.length < 8 || !keywords.test(`${title} ${applyLink}`)) continue;
    // Many career sites include visa eligibility beside the job-card link.
    // Keep a small local context so we can classify only explicit matches.
    const context = cleanGovernmentJobText(html.slice(
      Math.max(0, match.index - 900),
      Math.min(html.length, match.index + match[0].length + 900)
    ));
    links.push({ title: title.slice(0, 300), applyLink, context });
  }

  // Company career sites increasingly expose vacancies through a public ATS
  // JSON feed (Greenhouse, Lever and JSON-LD) rather than visible anchor text.
  // Reading those published records makes the same scanner work for both
  // conventional pages and modern careers platforms.
  const structured = findStructuredJobLinks(html, sourceUrl);
  return [...new Map([...links, ...structured].map((item) => [item.applyLink, item])).values()].slice(0, 50);
}

function findStructuredJobLinks(payload, sourceUrl) {
  const results = [];
  const add = (record) => {
    if (!record || typeof record !== "object" || results.length >= 50) return;
    const type = Array.isArray(record["@type"]) ? record["@type"].join(" ") : String(record["@type"] || "");
    const title = cleanGovernmentJobText(record.title || record.name || record.text || record.positionTitle || "");
    const rawUrl = record.absolute_url || record.hostedUrl || record.url || record.applyUrl || record.apply_link || record.jobUrl;
    if (!title || title.length < 4 || !rawUrl || (!/jobposting/i.test(type) && !/(absolute_url|hostedUrl|applyUrl|apply_link|jobUrl)/.some((key) => record[key]))) return;
    try { results.push({ title: title.slice(0, 300), applyLink: new URL(rawUrl, sourceUrl).href, context: cleanGovernmentJobText(record.description || record.content || "") }); } catch {}
  };
  const walk = (value) => {
    if (!value || results.length >= 50) return;
    if (Array.isArray(value)) return value.forEach(walk);
    if (typeof value !== "object") return;
    add(value);
    Object.values(value).forEach(walk);
  };
  try { walk(JSON.parse(String(payload || ""))); } catch {}
  const jsonLd = String(payload || "").match(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi) || [];
  for (const script of jsonLd) {
    const match = script.match(/>([\s\S]*?)<\/script>/i);
    try { if (match) walk(JSON.parse(match[1])); } catch {}
  }
  return [...new Map(results.map((item) => [item.applyLink, item])).values()];
}

function hasVisaSponsorship(text) {
  const value = String(text || "").toLowerCase();
  const negative = /(?:no|not|without|unable to provide|cannot provide|can't provide)\s+(?:a\s+)?(?:visa\s+)?sponsor(?:ship)?|(?:visa\s+)?sponsorship\s+(?:is\s+)?not\s+(?:available|offered)|must\s+(?:already\s+)?have\s+(?:the\s+)?right\s+to\s+work/;
  const positive = /visa\s+sponsor(?:ship)?(?:\s+(?:available|provided|offered))?|sponsorship\s+(?:available|provided|offered)|work\s+visa\s+(?:support|provided|available)|skilled\s+worker\s+sponsor(?:ship)?|relocation\s+(?:and\s+)?visa\s+(?:support|assistance)/;
  return positive.test(value) && !negative.test(value);
}

async function extractOfficialCompanyJobLocation(listing, country) {
  const fallback = country === "in" ? "India" : "";
  if (!process.env.OPENAI_API_KEY) return { title: listing.title, location: fallback };
  if (companyAiExtractionsThisScan >= 160) return { title: listing.title, location: fallback };
  try {
    let officialDetail = "";
    if (isSafeCompanySourceUrl(listing.applyLink)) {
      try {
        const page = await axios.get(listing.applyLink, { timeout: 8000, responseType: "text", maxContentLength: 800000, headers: { "User-Agent": "MarketlenceJobsBot/1.0 (official-location-verifier)" } });
        officialDetail = cleanGovernmentJobText(String(page.data || "").slice(0, 30000));
      } catch {}
    }
    companyAiExtractionsThisScan += 1;
    const completion = await openai.chat.completions.create({
      model: "gpt-4o-mini", temperature: 0, max_tokens: 100,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: "Extract only facts stated in an official job listing. Return JSON {title, location}. location must be city and state when stated; otherwise country when stated; otherwise an empty string. Never guess." },
        { role: "user", content: `Country source: ${country}\nJob title: ${listing.title}\nListing context: ${String(listing.context || "").slice(0, 5000)}\nOfficial job-page text: ${officialDetail}\nURL: ${listing.applyLink}` },
      ],
    });
    const facts = JSON.parse(completion.choices?.[0]?.message?.content || "{}");
    return { title: cleanText(facts.title, 300) || listing.title, location: cleanText(facts.location, 180) || fallback };
  } catch (error) {
    console.log("Company job AI location extraction skipped:", error.message);
    return { title: listing.title, location: fallback };
  }
}

async function repairApprovedIndiaCompanyLocations() {
  const { rows } = await db.query("SELECT id,title,company,apply_link FROM jobs WHERE country='in' AND job_category='Private' AND location IN ('India','See company careers page','Not specified') AND apply_link IS NOT NULL ORDER BY posted_at DESC LIMIT 60");
  let repaired = 0;
  for (const job of rows) {
    const facts = await extractOfficialCompanyJobLocation({ title: job.title, applyLink: job.apply_link, context: `Company: ${job.company}` }, "in");
    const location = cleanText(facts.location, 180);
    if (location && !/^india$/i.test(location) && !/^see company careers page$/i.test(location)) {
      await db.query("UPDATE jobs SET location=$1 WHERE id=$2", [location, job.id]);
      repaired += 1;
    }
  }
  console.log(`India company location repair complete: ${repaired}/${rows.length} jobs updated.`);
  return repaired;
}

async function hasVisaSponsorshipOnJobPage(listing) {
  // Career index pages often show only a title. Check a small number of the
  // actual opening pages as well, where eligibility is normally written.
  if (hasVisaSponsorship(`${listing.title} ${listing.applyLink} ${listing.context}`)) return true;
  if (!isSafeCompanySourceUrl(listing.applyLink)) return false;

  try {
    const response = await axios.get(listing.applyLink, {
      timeout: 5000,
      responseType: "text",
      maxContentLength: 750000,
      headers: { "User-Agent": "MarketlenceJobsBot/1.0 (visa-sponsorship-review-agent)" },
    });
    return hasVisaSponsorship(cleanGovernmentJobText(String(response.data || "").slice(0, 120000)));
  } catch {
    return false;
  }
}

async function scanGovernmentJobSources() {
  const { rows: sources } = await db.query(
    "SELECT id, name, url, state FROM government_job_sources WHERE enabled = TRUE"
  );
  let discovered = 0;

  for (const source of sources) {
    try {
      const response = await axios.get(source.url, {
        timeout: 15000,
        responseType: "text",
        headers: { "User-Agent": "MarketlenceJobsBot/1.0 (government-job-review-agent)" },
      });
      const listings = findGovernmentJobLinks(response.data, source.url);

      for (const listing of listings) {
        const inserted = await db.query(
          `INSERT INTO government_job_drafts (source_id, source_name, source_url, title, apply_link, state)
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (apply_link) DO NOTHING
           RETURNING id`,
          [source.id, source.name, source.url, listing.title, listing.applyLink, source.state === "national" ? governmentRegionFor(source.name, listing.title, source.url) : source.state]
        );
        if (inserted.rows.length) discovered += 1;
      }
    } catch (error) {
      console.log(`Government job source scan failed for ${source.name}:`, error.message);
    }
  }

  return { sourcesChecked: sources.length, discovered };
}

function startGovernmentJobAgent() {
  if (process.env.GOVERNMENT_JOB_AGENT_ENABLED !== "true") return;
  const intervalHours = Math.max(1, Number(process.env.GOVERNMENT_JOB_SCAN_HOURS) || 6);
  setTimeout(() => scanGovernmentJobSources().catch((error) => console.log(error)), 30000);
  setInterval(() => scanGovernmentJobSources().catch((error) => console.log(error)), intervalHours * 60 * 60 * 1000);
  console.log(`Government Job Agent enabled: scanning every ${intervalHours} hours.`);
}

function isSafeCompanySourceUrl(value) {
  try {
    const parsed = new URL(value);
    const hostname = parsed.hostname.toLowerCase();
    if (parsed.protocol !== "https:" || hostname === "localhost" || !hostname.includes(".")) return false;
    return !/^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[0-1])\.)/.test(hostname);
  } catch {
    return false;
  }
}

function registeredDomain(hostname) {
  const labels = String(hostname || "").toLowerCase().split(".").filter(Boolean);
  if (labels.length < 2) return "";
  const compoundTlds = new Set(["co.uk", "org.uk", "ac.uk", "com.au", "com.br", "co.in", "com.mx", "co.nz", "co.za", "com.sg", "com.tr"]);
  const lastTwo = labels.slice(-2).join(".");
  return compoundTlds.has(lastTwo) && labels.length >= 3 ? labels.slice(-3).join(".") : lastTwo;
}

function isOfficialHiringEmailForSource(email, sourceUrl) {
  const value = String(email || "").trim().toLowerCase();
  const [, localPart, emailDomain] = value.match(/^([^@\s]+)@([^@\s]+)$/) || [];
  if (!localPart || !emailDomain || !/career|recruit|talent|hiring|jobs?|hr|people|apply/.test(localPart)) return false;
  try {
    const sourceDomain = registeredDomain(new URL(sourceUrl).hostname);
    return Boolean(sourceDomain) && registeredDomain(emailDomain) === sourceDomain;
  } catch {
    return false;
  }
}

function discoverOfficialHiringEmail(page, sourceUrl) {
  const text = String(page || "").replace(/&commat;|&#64;/gi, "@");
  const emails = [...new Set(text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) || [])]
    .map((email) => email.toLowerCase())
    .filter((email) => isOfficialHiringEmailForSource(email, sourceUrl));
  return emails[0] || null;
}

async function saveDiscoveredHiringEmail(source, email) {
  if (!email || source.application_email_verified) return false;
  const result = await db.query(
    `UPDATE company_job_sources
     SET application_email=$1, application_email_verified=TRUE,
         application_email_provenance='auto_discovered', application_email_discovered_at=NOW()
     WHERE id=$2 AND application_email_verified=FALSE
     RETURNING name`,
    [email, source.id]
  );
  if (!result.rows.length) return false;

  // Existing official-source jobs can immediately use the verified contact;
  // do not alter employer-managed or manually configured listings.
  await db.query(
    `UPDATE jobs
     SET apply_enabled=TRUE, application_method='marketlence_email',
         application_delivery_email=$1, application_delivery_verified=TRUE
     WHERE employer_id IS NULL AND LOWER(company)=LOWER($2) AND apply_link IS NOT NULL
       AND COALESCE(application_method, 'url')='url'`,
    [email, source.name]
  );
  console.log(`Official hiring email discovered for ${source.name}`);
  return true;
}

function companySourceFailurePolicy(errorMessage) {
  const message = String(errorMessage || "").toLowerCase();
  const permanentlyUnavailable = /status code 404|enotfound|certificate has expired|self-signed certificate|unable to verify the first certificate|hostname\/ip does not match certificate|unsupported protocol/.test(message);
  const blockedOrUnreliable = /status code 403|status code 405|status code 406|status code 429|timeout|econnreset|econnrefused|eproto|socket hang up|maximum number of redirects/.test(message);
  return { pauseAfter: permanentlyUnavailable ? 1 : blockedOrUnreliable ? 3 : 4, reason: permanentlyUnavailable ? "unavailable" : blockedOrUnreliable ? "blocked or unreliable" : "repeated scan failure" };
}

async function markCompanySourceScanFailure(source, error) {
  const message = cleanText(error?.message || "Could not reach this resource.", 500);
  const policy = companySourceFailurePolicy(message);
  const failures = Number(source.scan_failure_count || 0) + 1;
  const paused = failures >= policy.pauseAfter;
  await db.query(
    `UPDATE company_job_sources
     SET last_scan_at=NOW(), last_scan_error=$1, last_found_count=0,
         scan_failure_count=$2, enabled=CASE WHEN $3 THEN FALSE ELSE enabled END
     WHERE id=$4`,
    [paused ? `Paused: ${policy.reason}. ${message}` : message, failures, paused, source.id]
  );
}

async function scanCompanyJobSources(country = null) {
  if (companyJobScanRunning) return { running: true, sourcesChecked: 0, discovered: 0, unavailable: 0 };

  companyJobScanRunning = true;
  companyAiExtractionsThisScan = 0;

  try {
    const targetCountry = typeof country === "string" && /^[a-z]{2}$/i.test(country)
      ? country.toLowerCase()
      : null;
    const { rows: sources } = await db.query(
      `SELECT id, name, url, job_category, country, scan_failure_count, application_email_verified
       FROM company_job_sources
       WHERE enabled = TRUE${targetCountry ? " AND country = $1" : ""}`,
      targetCountry ? [targetCountry] : []
    );
    let discovered = 0;
    let unavailable = 0;

    // Modern ATS pages need a little longer than a plain HTML site. Four
    // parallel requests remain polite while sharply reducing false timeouts.
    for (let index = 0; index < sources.length; index += 4) {
      const group = sources.slice(index, index + 4);
      const groupResults = await Promise.all(group.map(async (source) => {
        try {
          const response = await axios.get(source.url, {
            timeout: 12000,
            responseType: "text",
            headers: { "User-Agent": "MarketlenceJobsBot/1.0 (company-job-review-agent)" },
          });
          const discoveredHiringEmail = discoverOfficialHiringEmail(response.data, source.url);
          await saveDiscoveredHiringEmail(source, discoveredHiringEmail);
          const listings = findGovernmentJobLinks(response.data, source.url);
          let found = 0;

          // Limit extra job-detail checks so the scanner remains reliable even
          // with the large worldwide source list. Visible page text is always
          // checked; the first five listings also get a detail-page check.
          const visaMatches = new Map();
          await Promise.all(listings.slice(0, 5).map(async (listing) => {
            visaMatches.set(listing.applyLink, await hasVisaSponsorshipOnJobPage(listing));
          }));

          for (const listing of listings) {
            const visaSponsorship = visaMatches.get(listing.applyLink)
              || hasVisaSponsorship(`${listing.title} ${listing.applyLink} ${listing.context}`);
            // Use AI only on official listing text. It supplies a location only
            // when the source actually states one, preventing invented cities.
            const facts = await extractOfficialCompanyJobLocation(listing, source.country);
            const inserted = await db.query(
              `INSERT INTO company_job_drafts (source_id, source_name, source_url, job_category, country, title, location, apply_link, visa_sponsorship)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
               ON CONFLICT (apply_link) DO UPDATE
               SET visa_sponsorship = TRUE, location=COALESCE(NULLIF(EXCLUDED.location,''), company_job_drafts.location)
               WHERE company_job_drafts.status = 'pending'
                 AND EXCLUDED.visa_sponsorship = TRUE
               RETURNING id, (xmax = 0) AS was_inserted`,
              [source.id, source.name, source.url, source.job_category, source.country || inferSourceCountry(source.name, source.url), facts.title, facts.location, listing.applyLink, visaSponsorship]
            );
            if (inserted.rows[0]?.was_inserted) found += 1;
          }
          await db.query("UPDATE company_job_sources SET last_scan_at=NOW(), last_scan_error=NULL, last_found_count=$1, scan_failure_count=0 WHERE id=$2", [found, source.id]);
          return { found, unavailable: false };
        } catch (error) {
          // A careers website may block automated access, move its page, or
          // have a certificate problem. Skip it and continue with all others.
          await markCompanySourceScanFailure(source, error).catch(() => {});
          return { found: 0, unavailable: true };
        }
      }));
      discovered += groupResults.reduce((total, result) => total + result.found, 0);
      unavailable += groupResults.filter((result) => result.unavailable).length;
    }

    const repaired = targetCountry === "in" ? await repairApprovedIndiaCompanyLocations() : 0;
    const summary = { running: false, sourcesChecked: sources.length, discovered, unavailable, repaired };
    console.log(`Company job scan${targetCountry ? ` for ${targetCountry.toUpperCase()}` : ""} complete: ${discovered} new openings from ${sources.length - unavailable}/${sources.length} available sources.`);
    return summary;
  } finally {
    companyJobScanRunning = false;
  }
}

function startCompanyJobAgent() {
  if (process.env.COMPANY_JOB_AGENT_ENABLED !== "true") return;
  const intervalHours = Math.max(1, Number(process.env.COMPANY_JOB_SCAN_HOURS) || 6);
  setTimeout(() => scanCompanyJobSources().catch((error) => console.log(error)), 45000);
  setInterval(() => scanCompanyJobSources().catch((error) => console.log(error)), intervalHours * 60 * 60 * 1000);
  console.log(`Company Job Agent enabled: scanning every ${intervalHours} hours.`);
}

async function scanVisaJobSources() {
  if (visaJobScanRunning) return { running: true, sourcesChecked: 0, discovered: 0 };
  visaJobScanRunning = true;
  try {
    const { rows: sources } = await db.query("SELECT id, name, url, country FROM visa_job_sources WHERE enabled = TRUE AND source_type = 'job listings'");
    let discovered = 0;
    for (let index = 0; index < sources.length; index += 4) {
      const results = await Promise.all(sources.slice(index, index + 4).map(async (source) => {
        try {
          const response = await axios.get(source.url, { timeout: 8000, responseType: "text", headers: { "User-Agent": "MarketlenceJobsBot/1.0 (visa-job-review-agent)" } });
          const listings = findGovernmentJobLinks(response.data, source.url);
          const checks = new Map();
          await Promise.all(listings.slice(0, 8).map(async (listing) => checks.set(listing.applyLink, await hasVisaSponsorshipOnJobPage(listing))));
          let found = 0;
          for (const listing of listings) {
            const sponsored = trustedVisaListingSources.has(source.name)
              || checks.get(listing.applyLink)
              || hasVisaSponsorship(`${listing.title} ${listing.context} ${listing.applyLink}`);
            if (!sponsored) continue;
            const inserted = await db.query(`INSERT INTO visa_job_drafts (source_id, source_name, source_url, country, title, apply_link)
              VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (apply_link) DO NOTHING RETURNING id`,
              [source.id, source.name, source.url, source.country, listing.title, listing.applyLink]);
            if (inserted.rows.length) found += 1;
          }
          await db.query("UPDATE visa_job_sources SET last_scan_at=NOW(), last_scan_error=NULL, last_found_count=$1 WHERE id=$2", [found, source.id]);
          return found;
        } catch (error) {
          await db.query("UPDATE visa_job_sources SET last_scan_at=NOW(), last_scan_error=$1, last_found_count=0 WHERE id=$2", [cleanText(error.message, 500), source.id]).catch(() => {});
          return 0;
        }
      }));
      discovered += results.reduce((total, value) => total + value, 0);
    }
    console.log(`Visa sponsorship scan complete: ${discovered} new sponsored openings.`);
    return { running: false, sourcesChecked: sources.length, discovered };
  } finally { visaJobScanRunning = false; }
}

function startVisaJobAgent() {
  if (process.env.VISA_JOB_AGENT_ENABLED !== "true") return;
  const intervalHours = Math.max(1, Number(process.env.VISA_JOB_SCAN_HOURS) || 12);
  setTimeout(() => scanVisaJobSources().catch((error) => console.log(error)), 60000);
  setInterval(() => scanVisaJobSources().catch((error) => console.log(error)), intervalHours * 60 * 60 * 1000);
  console.log(`Visa Sponsorship Jobs Agent enabled: scanning every ${intervalHours} hours.`);
}

async function sendNewJobNotification(job) {
  if (!pushNotificationsEnabled) return;

  try {
    const { rows } = await db.query(
      "SELECT endpoint, subscription FROM push_subscriptions"
    );
    const payload = JSON.stringify({
      title: "New job on Marketlence Jobs",
      body: `${job.title} at ${job.company}${job.location ? ` - ${job.location}` : ""}`,
      url: `https://jobs.marketlence.com/jobs/${job.id}`,
    });

    await Promise.all(rows.map(async ({ endpoint, subscription }) => {
      try {
        await webpush.sendNotification(subscription, payload);
      } catch (error) {
        if (error.statusCode === 404 || error.statusCode === 410) {
          await db.query("DELETE FROM push_subscriptions WHERE endpoint = $1", [endpoint]);
        } else {
          console.error("Web push delivery failed:", error.message);
        }
      }
    }));
  } catch (error) {
    console.error("Could not send new-job notifications:", error.message);
  }
}

// Posts only after a job has been published. Secrets stay in Railway variables,
// never in the website or source code.
function isFacebookAutoPostingEnabled() {
  return process.env.FACEBOOK_AUTO_POST_ENABLED === "true"
    && Boolean(process.env.FACEBOOK_PAGE_ID)
    && Boolean(process.env.FACEBOOK_PAGE_ACCESS_TOKEN);
}

function buildFacebookJobPost(job) {
  const publicJobsUrl = (process.env.PUBLIC_JOBS_URL || "https://jobs.marketlence.com").replace(/\/$/, "");
  const lines = [
    `New opportunity: ${job.title}`,
    job.company && `Company: ${job.company}`,
    job.location && `Location: ${job.location}`,
    job.salary && `Salary: ${job.salary}`,
    job.lastDate && `Last date: ${job.lastDate}`,
    "",
    `Apply now: ${publicJobsUrl}/jobs/${job.id}`,
    "",
    "#MarketlenceJobs #Hiring #Jobs #CareerOpportunity",
  ].filter(Boolean);

  return lines.join("\n").slice(0, 5000);
}

async function postApprovedJobToFacebook(job) {
  if (!isFacebookAutoPostingEnabled()) return;

  const apiVersion = process.env.FACEBOOK_GRAPH_API_VERSION || "v22.0";
  const endpoint = `https://graph.facebook.com/${apiVersion}/${process.env.FACEBOOK_PAGE_ID}/feed`;
  const body = new URLSearchParams({
    message: buildFacebookJobPost(job),
    access_token: process.env.FACEBOOK_PAGE_ACCESS_TOKEN,
  });

  try {
    const response = await axios.post(endpoint, body.toString(), {
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      timeout: 15000,
    });
    console.log(`Facebook Page post created for job ${job.id}: ${response.data?.id || "success"}`);
  } catch (error) {
    console.error(`Facebook Page post failed for job ${job.id}:`, error.response?.data?.error?.message || error.message);
  }
}

app.get("/api/push/public-key", (req, res) => {
  if (!pushNotificationsEnabled) {
    return res.status(503).json({ error: "Job notifications are not configured yet." });
  }
  res.json({ publicKey: process.env.VAPID_PUBLIC_KEY });
});

app.post("/api/push/subscribe", async (req, res) => {
  const subscription = req.body?.subscription;
  if (!subscription?.endpoint || !subscription?.keys?.p256dh || !subscription?.keys?.auth) {
    return res.status(400).json({ error: "Invalid push subscription." });
  }

  try {
    await db.query(
      `INSERT INTO push_subscriptions (endpoint, subscription)
       VALUES ($1, $2::jsonb)
       ON CONFLICT (endpoint)
       DO UPDATE SET subscription = EXCLUDED.subscription, created_at = NOW()`,
      [subscription.endpoint, JSON.stringify(subscription)]
    );
    res.status(201).json({ message: "Subscribed to job notifications." });
  } catch (error) {
    console.error("Could not save push subscription:", error.message);
    res.status(500).json({ error: "Could not save subscription." });
  }
});
app.get("/api/jobs", async (req, res) => {
  try {
    // Legacy/admin jobs do not have an employer_id. Employer-submitted jobs are
    // public only after an admin has approved them.
    const result = await db.query("SELECT j.*, p.logo_url AS company_logo, p.website AS company_website, COALESCE(u.employer_verified,FALSE) AS employer_verified, COALESCE(u.employer_email_verified,FALSE) AS employer_email_verified FROM jobs j LEFT JOIN employer_profiles p ON p.user_id=j.employer_id LEFT JOIN users u ON u.id=j.employer_id WHERE (j.employer_id IS NULL OR j.employer_status = 'Live') AND (j.employer_id IS NULL OR COALESCE(j.feature_requested_plan, '') = '' OR j.is_featured = TRUE) AND LOWER(COALESCE(j.mode, '')) <> 'visa' ORDER BY j.is_featured DESC, j.posted_at DESC NULLS LAST, j.id DESC");

    const jobs = result.rows.map(job => ({
      ...job,
      applyLink: job.apply_link || null,
      chatbot_questions:
  Array.isArray(job.chatbot_questions)
    ? job.chatbot_questions
    : JSON.parse(job.chatbot_questions || "[]") // 👈 ADD HERE
    }));

    res.json(jobs);
  } catch (err) {
    console.log(err);
    res.status(500).send("Error fetching jobs");
  }
});
app.get("/api/premium-resources/jobs", verifyToken, async (req, res) => {
  try {
    const access = await getActivePremiumResourceAccess(req.user.id);
    if (!access) return res.status(403).json({ error: "Premium Visa & sponsored jobs access is required." });
    const result = await db.query("SELECT j.*, p.logo_url AS company_logo, p.website AS company_website, COALESCE(u.employer_verified,FALSE) AS employer_verified, COALESCE(u.employer_email_verified,FALSE) AS employer_email_verified FROM jobs j LEFT JOIN employer_profiles p ON p.user_id=j.employer_id LEFT JOIN users u ON u.id=j.employer_id WHERE (j.employer_id IS NULL OR j.employer_status = 'Live') AND (j.employer_id IS NULL OR COALESCE(j.feature_requested_plan, '') = '' OR j.is_featured = TRUE) AND LOWER(COALESCE(j.mode, '')) = 'visa' ORDER BY j.is_featured DESC, CASE WHEN LOWER(COALESCE(j.country, '')) IN ('us','ca','gb','au','de','nl','ie','ch','sg','nz','no','se','dk','fi','at','lu') THEN 0 ELSE 1 END, j.posted_at DESC NULLS LAST, j.id DESC LIMIT 300");
    res.json(result.rows.map((job) => ({
      ...job,
      applyLink: job.apply_link || null,
      chatbot_questions: Array.isArray(job.chatbot_questions) ? job.chatbot_questions : JSON.parse(job.chatbot_questions || "[]"),
    })));
  } catch (error) {
    console.error("Could not fetch premium resource jobs:", error.message);
    res.status(500).json({ error: "Could not load Visa & sponsored jobs." });
  }
});
app.get("/api/visa-jobs/preview", verifyToken, async (req, res) => {
  try {
    await db.query(
      `INSERT INTO visa_preview_usage (user_id, started_at)
       VALUES ($1, NOW()) ON CONFLICT (user_id) DO NOTHING`,
      [req.user.id]
    );
    const preview = (await db.query(
      `SELECT started_at, started_at + INTERVAL '1 minute' AS ends_at,
              GREATEST(0, EXTRACT(EPOCH FROM (started_at + INTERVAL '1 minute' - NOW())) * 1000)::int AS remaining_ms
       FROM visa_preview_usage WHERE user_id=$1`,
      [req.user.id]
    )).rows[0];
    if (!preview || preview.remaining_ms <= 0) {
      return res.status(403).json({ error: "Your one-time Visa Jobs preview has ended. Choose a plan for continued access.", previewUsed: true });
    }
    const result = await db.query("SELECT j.*, p.logo_url AS company_logo, p.website AS company_website, COALESCE(u.employer_verified,FALSE) AS employer_verified, COALESCE(u.employer_email_verified,FALSE) AS employer_email_verified FROM jobs j LEFT JOIN employer_profiles p ON p.user_id=j.employer_id LEFT JOIN users u ON u.id=j.employer_id WHERE (j.employer_id IS NULL OR j.employer_status = 'Live') AND (j.employer_id IS NULL OR COALESCE(j.feature_requested_plan, '') = '' OR j.is_featured = TRUE) AND LOWER(COALESCE(j.mode, '')) = 'visa' ORDER BY j.is_featured DESC, CASE WHEN LOWER(COALESCE(j.country, '')) IN ('us','ca','gb','au','de','nl','ie','ch','sg','nz','no','se','dk','fi','at','lu') THEN 0 ELSE 1 END, j.posted_at DESC NULLS LAST, j.id DESC LIMIT 300");
    res.json({
      jobs: result.rows.map((job) => ({ ...job, applyLink: job.apply_link || null, chatbot_questions: Array.isArray(job.chatbot_questions) ? job.chatbot_questions : JSON.parse(job.chatbot_questions || "[]") })),
      previewStartedAt: preview.started_at,
      previewEndsAt: preview.ends_at,
      remainingMs: preview.remaining_ms,
    });
  } catch (error) {
    console.error("Could not fetch Visa jobs preview:", error.message);
    res.status(500).json({ error: "Could not load Visa & sponsored jobs." });
  }
});
app.use("/uploads", express.static("uploads"));
app.post("/api/jobs", async (req, res) => {
   console.log("HIT /api/jobs");
  console.log("BODY RECEIVED:", req.body);

  const {
    title,
    company,
    location,
    salary,
    experience,
    skills,
    description,
    type,
    mode,
    chatbotQuestions,
    applyEnabled = true,
    applyLink = null,
    jobCategory = null,
    country = null,
    lastDate = null
  } = req.body;

  try {
    const sql = `
      INSERT INTO jobs
      (
        title,
        company,
        location,
        salary,
        experience,
        skills,
        description,
        type,
        mode,
        chatbot_questions,
        apply_enabled,
        apply_link,
        job_category,
        country,
        last_date
      )
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
    `;

    const result = await db.query(`${sql} RETURNING id`, [
      title,
      company,
      location,
      salary,
      experience,
      skills,
      description,
      type,
      mode,
      chatbotQuestions ?? [],
      applyEnabled !== false,
      applyLink?.trim() || null,
      ["Private", "Government"].includes(jobCategory) ? jobCategory : null,
      String(country || "in").toLowerCase(),
      lastDate?.trim() || null
    ]);

    void sendNewJobNotification({
      id: result.rows[0].id,
      title,
      company,
      location,
    });
    void queueJobAlertForJob({ id: result.rows[0].id, title, company, location, salary, experience, skills, description, type, mode, job_category: jobCategory, last_date: lastDate });
    void postApprovedJobToFacebook({
      id: result.rows[0].id,
      title,
      company,
      location,
      salary,
      lastDate,
    });

    res.json({ message: "Job added ✅" });

  } catch (err) {
    console.log("🔥 FULL ERROR:", err); // 👈 IMPORTANT
    res.status(500).json({ error: err.message });
  }
});

function verifyToken(req, res, next) {
  const token = req.headers.authorization?.split(" ")[1];

  if (!token) return res.status(403).json({ error: "No token" });

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    req.user = decoded;
    next();
  } catch {
    return res.status(401).json({ error: "Invalid token" });
  }
}
function isAdmin(req, res, next) {
  if (
    req.user.role !== "admin" &&
    req.user.role !== "superadmin"
  ) {
    return res.status(403).send("Access denied ❌");
  }
  next();
}

function isSuperAdmin(req, res, next) {
  if (req.user.role !== "superadmin") {
    return res.status(403).json({
      error: "Only super admin can perform this action ❌"
    });
  }
  next();
}

async function isEmployer(req, res, next) {
  if (req.user.role !== "employer") return res.status(403).json({ error: "Employer access required" });
  try {
    const result = await db.query("SELECT employer_suspended FROM users WHERE id=$1", [req.user.id]);
    if (result.rows[0]?.employer_suspended) return res.status(403).json({ error: "This employer account is suspended." });
    next();
  } catch { return res.status(500).json({ error: "Could not verify employer account." }); }
}

function isHrEmployee(req, res, next) {
  if (req.user.role !== "hr_employee" || !req.user.employeeId || !req.user.employerId) {
    return res.status(403).json({ error: "Employee portal access required." });
  }
  next();
}

function cleanText(value, max = 5000) {
  return String(value || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

function makeJobSlug(title, company, id) {
  return `${cleanText(title, 120)}-${cleanText(company, 80)}`.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "").slice(0, 180) + `-${id}`;
}

const employerPostAttempts = new Map();
const featuredPlans = {
  featured_11: { id: "featured_11", name: "Featured for 11 days", amount: 29900, days: 11 },
  featured_29: { id: "featured_29", name: "Featured for 29 days", amount: 49900, days: 29 },
};
const premiumResourceAccessType = "visa_sponsored_resources";
const premiumResourcePlans = {
  visa_six_month: { id: "visa_six_month", name: "Visa Jobs — 6 months", amount: 59900, days: 183, currency: "INR" },
  visa_monthly: { id: "visa_monthly", name: "Visa Jobs — 30 days", amount: 12500, days: 30, currency: "INR" },
};
const publicPremiumResourcePlans = (now = Date.now()) => Object.values(premiumResourcePlans).map((basePlan) => {
  const plan = priceVisaPlan(basePlan, now);
  return {
    id: plan.id,
    name: plan.name,
    amount: plan.amount / 100,
    amountPaise: plan.amount,
    originalAmount: plan.originalAmount / 100,
    originalAmountPaise: plan.originalAmount,
    days: plan.days,
    currency: plan.currency,
    promotion: plan.promotion,
  };
});
const referralAdminEmail = process.env.REFERRAL_ADMIN_EMAIL || "bikramjeets66@gmail.com";
const referralLinkFor = (code) => "https://jobs.marketlence.com/?ref=" + encodeURIComponent(code) + "&subscribe=visa";
const emailSafe = (value) => String(value || "").replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[character]));

async function sendVisaReferralQualifiedEmails(payout) {
  if (!process.env.RESEND_API_KEY) return;
  const rewardRupees = payout.reward_paise / 100;
  const planName = premiumResourcePlans[payout.plan_id]?.name || payout.plan_id;
  const referrerName = emailSafe(payout.referrer_name || "there");
  const sharedStyle = "font-family:Arial,sans-serif;max-width:620px;margin:auto;color:#172033";
  const referrerEmail = sendMarketlenceEmail({
    from: "Marketlence Jobs <care@marketlence.com>",
    to: payout.referrer_email,
    subject: "You earned ₹" + rewardRupees + " from a Visa Jobs referral",
    html: '<div style="' + sharedStyle + '"><h1 style="color:#4f46e5">MarketLence Jobs</h1><p>Hi ' + referrerName + ',</p><h2>Your referral subscribed successfully</h2><p>You earned <b>₹' + rewardRupees + '</b> after your referral purchased <b>' + emailSafe(planName) + '</b>.</p><p>The reward is now pending and will be credited to your registered UPI ID shortly.</p><p style="font-size:12px;color:#64748b">Referral code: ' + emailSafe(payout.referral_code) + ' · Reward reference: ' + payout.id + '</p></div>',
  });
  const ownerEmail = sendMarketlenceEmail({
    from: "Marketlence Jobs <care@marketlence.com>",
    to: referralAdminEmail,
    subject: "Referral payout pending — ₹" + rewardRupees + " to " + payout.referrer_email,
    html: '<div style="' + sharedStyle + '"><h1 style="color:#4f46e5">MarketLence Jobs</h1><h2>Visa referral payout pending</h2><p><b>Reward:</b> ₹' + rewardRupees + '</p><p><b>Plan:</b> ' + emailSafe(planName) + '</p><p><b>Referrer:</b> ' + referrerName + ' (' + emailSafe(payout.referrer_email) + ')</p><p><b>UPI ID:</b> ' + emailSafe(payout.upi_id) + '</p><p><b>Subscriber:</b> ' + emailSafe(payout.subscriber_email) + '</p><p><b>Referral code:</b> ' + emailSafe(payout.referral_code) + '</p><p><b>Razorpay payment:</b> ' + emailSafe(payout.razorpay_payment_id) + '</p><p><b>Payout reference:</b> ' + payout.id + '</p><p>Status: pending manual credit.</p></div>',
  });
  await Promise.allSettled([referrerEmail, ownerEmail]);
}
async function getActivePremiumResourceAccess(userId) {
  const result = await db.query(
    `SELECT id, plan_id, paid_at, access_expires_at
     FROM premium_resource_payments
     WHERE user_id=$1 AND access_type=$2 AND payment_status='paid'
       AND access_expires_at > NOW()
     ORDER BY access_expires_at DESC LIMIT 1`,
    [userId, premiumResourceAccessType]
  );
  return result.rows[0] || null;
}

// Owner-granted access is stored in the same access table as a purchased plan,
// but is explicitly marked complimentary and carries no payment amount or ID.
// This keeps entitlement checks consistent without creating a Razorpay order.
async function grantComplimentaryOwnerVisaAccess() {
  const ownerEmail = "bikramjeets66@gmail.com";
  await db.query(
    `INSERT INTO premium_resource_payments
      (user_id, access_type, amount_paise, plan_id, access_expires_at, payment_status, paid_at)
     SELECT id, $1, 0, 'complimentary_owner', NOW() + INTERVAL '10 years', 'paid', NOW()
     FROM users
     WHERE LOWER(email) = $2
       AND NOT EXISTS (
         SELECT 1 FROM premium_resource_payments
         WHERE user_id = users.id
           AND access_type = $1
           AND plan_id = 'complimentary_owner'
       )`,
    [premiumResourceAccessType, ownerEmail]
  );
}
function employerPostingRateLimit(req, res, next) {
  const previous = employerPostAttempts.get(req.user.id) || 0;
  const remaining = 60 * 1000 - (Date.now() - previous);
  if (remaining > 0) return res.status(429).json({ error: "Please wait one minute before posting another job." });
  next();
}

async function ensureEmployerPostingTables() {
  await Promise.all([
    db.query("ALTER TABLE users ADD COLUMN IF NOT EXISTS employer_verified BOOLEAN NOT NULL DEFAULT FALSE"),
    db.query("ALTER TABLE users ADD COLUMN IF NOT EXISTS employer_suspended BOOLEAN NOT NULL DEFAULT FALSE"),
    db.query("ALTER TABLE users ADD COLUMN IF NOT EXISTS employer_email_verified BOOLEAN NOT NULL DEFAULT FALSE"),
    db.query("ALTER TABLE users ADD COLUMN IF NOT EXISTS employer_email_verified_at TIMESTAMPTZ"),
    db.query("ALTER TABLE jobs ADD COLUMN IF NOT EXISTS employer_id INTEGER"),
    db.query("ALTER TABLE jobs ADD COLUMN IF NOT EXISTS employer_status TEXT NOT NULL DEFAULT 'Live'"),
    db.query("ALTER TABLE jobs ADD COLUMN IF NOT EXISTS job_slug TEXT"),
    db.query("ALTER TABLE jobs ADD COLUMN IF NOT EXISTS views_count INTEGER NOT NULL DEFAULT 0"),
    db.query("ALTER TABLE jobs ADD COLUMN IF NOT EXISTS apply_clicks INTEGER NOT NULL DEFAULT 0"),
    db.query("ALTER TABLE jobs ADD COLUMN IF NOT EXISTS is_featured BOOLEAN NOT NULL DEFAULT FALSE"),
    db.query("ALTER TABLE jobs ADD COLUMN IF NOT EXISTS featured_start_date TIMESTAMPTZ"),
    db.query("ALTER TABLE jobs ADD COLUMN IF NOT EXISTS featured_end_date TIMESTAMPTZ"),
    db.query("ALTER TABLE jobs ADD COLUMN IF NOT EXISTS plan_id TEXT"),
    db.query("ALTER TABLE jobs ADD COLUMN IF NOT EXISTS promotion_status TEXT"),
    db.query("ALTER TABLE jobs ADD COLUMN IF NOT EXISTS promotion_priority INTEGER NOT NULL DEFAULT 0"),
    db.query("ALTER TABLE jobs ADD COLUMN IF NOT EXISTS feature_requested_plan TEXT"),
    db.query("ALTER TABLE jobs ADD COLUMN IF NOT EXISTS roles_responsibilities TEXT"),
    db.query("ALTER TABLE jobs ADD COLUMN IF NOT EXISTS education TEXT"),
    db.query("ALTER TABLE jobs ADD COLUMN IF NOT EXISTS openings INTEGER"),
    db.query("ALTER TABLE jobs ADD COLUMN IF NOT EXISTS application_method TEXT"),
    db.query("CREATE TABLE IF NOT EXISTS employer_profiles (user_id INTEGER PRIMARY KEY, full_name TEXT, mobile TEXT, company_name TEXT NOT NULL, website TEXT, company_type TEXT, industry TEXT, company_size TEXT, description TEXT, address TEXT, city TEXT, state TEXT, logo_url TEXT, contact_email TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())"),
    db.query("CREATE TABLE IF NOT EXISTS employer_job_events (id SERIAL PRIMARY KEY, job_id INTEGER NOT NULL, event_type TEXT NOT NULL, visitor_key TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())"),
    db.query("CREATE TABLE IF NOT EXISTS employer_feature_payments (id SERIAL PRIMARY KEY, employer_id INTEGER NOT NULL, job_id INTEGER NOT NULL, plan_id TEXT NOT NULL, amount_paise INTEGER NOT NULL, duration_days INTEGER NOT NULL, razorpay_order_id TEXT UNIQUE, razorpay_payment_id TEXT UNIQUE, payment_status TEXT NOT NULL DEFAULT 'created', created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), paid_at TIMESTAMPTZ)"),
    db.query("CREATE TABLE IF NOT EXISTS premium_resource_payments (id SERIAL PRIMARY KEY, user_id INTEGER NOT NULL, access_type TEXT NOT NULL, amount_paise INTEGER NOT NULL, plan_id TEXT, access_expires_at TIMESTAMPTZ, razorpay_order_id TEXT UNIQUE, razorpay_payment_id TEXT UNIQUE, payment_status TEXT NOT NULL DEFAULT 'created', created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), paid_at TIMESTAMPTZ)"),
    db.query("CREATE TABLE IF NOT EXISTS visa_preview_usage (user_id INTEGER PRIMARY KEY, started_at TIMESTAMPTZ NOT NULL DEFAULT NOW())"),
    db.query("CREATE TABLE IF NOT EXISTS superadmin_candidate_provisioning (id SERIAL PRIMARY KEY, candidate_id INTEGER NOT NULL, created_by INTEGER NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())"),
    db.query("CREATE TABLE IF NOT EXISTS visa_referrers (user_id INTEGER PRIMARY KEY, referral_code VARCHAR(16) UNIQUE NOT NULL, upi_id VARCHAR(320) NOT NULL, status VARCHAR(30) NOT NULL DEFAULT 'active', created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())"),
    db.query("CREATE TABLE IF NOT EXISTS visa_referral_payouts (id SERIAL PRIMARY KEY, payment_id INTEGER UNIQUE NOT NULL, referrer_user_id INTEGER NOT NULL, referred_user_id INTEGER NOT NULL, referral_code VARCHAR(16) NOT NULL, plan_id TEXT NOT NULL, reward_paise INTEGER NOT NULL, payout_status VARCHAR(30) NOT NULL DEFAULT 'pending', created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), qualified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), paid_at TIMESTAMPTZ)"),
    db.query("CREATE TABLE IF NOT EXISTS employer_notifications (id SERIAL PRIMARY KEY, employer_id INTEGER NOT NULL, job_id INTEGER, notification_type TEXT NOT NULL, title TEXT NOT NULL, message TEXT NOT NULL, action_url TEXT, read_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), UNIQUE(employer_id, job_id, notification_type))"),
    db.query("CREATE TABLE IF NOT EXISTS featured_job_events (id SERIAL PRIMARY KEY, job_id INTEGER NOT NULL, event_type TEXT NOT NULL, placement TEXT NOT NULL, visitor_key TEXT, candidate_id INTEGER, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())"),
    db.query("CREATE INDEX IF NOT EXISTS featured_jobs_active_idx ON jobs (is_featured, featured_start_date, featured_end_date, employer_status)"),
    db.query("CREATE INDEX IF NOT EXISTS featured_job_events_lookup_idx ON featured_job_events (job_id, event_type, placement, visitor_key, created_at DESC)"),
  ]);
  await db.query("ALTER TABLE premium_resource_payments ADD COLUMN IF NOT EXISTS plan_id TEXT");
  await db.query("ALTER TABLE premium_resource_payments ADD COLUMN IF NOT EXISTS access_expires_at TIMESTAMPTZ");
  await db.query("ALTER TABLE premium_resource_payments ADD COLUMN IF NOT EXISTS referral_code VARCHAR(16)");
  await db.query("ALTER TABLE premium_resource_payments ADD COLUMN IF NOT EXISTS referrer_user_id INTEGER");
  await db.query("ALTER TABLE premium_resource_payments ADD COLUMN IF NOT EXISTS promotion_code VARCHAR(80)");
  await db.query("CREATE INDEX IF NOT EXISTS visa_referral_payouts_referrer_idx ON visa_referral_payouts (referrer_user_id, created_at DESC)");
  // Preserve access fairly for customers who purchased the previous ₹599 plan.
  await db.query(`UPDATE premium_resource_payments
    SET plan_id='visa_six_month', access_expires_at=COALESCE(paid_at, created_at) + INTERVAL '183 days'
    WHERE access_type=$1 AND payment_status='paid' AND access_expires_at IS NULL`, [premiumResourceAccessType]);
}

async function ensureHrServiceTables() {
  await Promise.all([
    db.query("CREATE TABLE IF NOT EXISTS hr_employees (id SERIAL PRIMARY KEY, employer_id INTEGER NOT NULL, full_name VARCHAR(180) NOT NULL, work_email VARCHAR(255), mobile VARCHAR(40), department VARCHAR(120), job_title VARCHAR(160), employment_type VARCHAR(80) NOT NULL DEFAULT 'Full-time', employment_status VARCHAR(50) NOT NULL DEFAULT 'Active', joining_date DATE, manager_name VARCHAR(180), notes TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), UNIQUE(employer_id, work_email))"),
    db.query("ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS default_shift_id INTEGER"),
    db.query("CREATE TABLE IF NOT EXISTS hr_leave_requests (id SERIAL PRIMARY KEY, employer_id INTEGER NOT NULL, employee_id INTEGER NOT NULL, leave_type VARCHAR(80) NOT NULL, start_date DATE NOT NULL, end_date DATE NOT NULL, reason TEXT, status VARCHAR(40) NOT NULL DEFAULT 'Pending', manager_note TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), reviewed_at TIMESTAMPTZ)"),
    db.query("CREATE TABLE IF NOT EXISTS hr_employee_documents (id SERIAL PRIMARY KEY, employer_id INTEGER NOT NULL, employee_id INTEGER NOT NULL, document_name VARCHAR(180) NOT NULL, document_type VARCHAR(100), file_url TEXT, expiry_date DATE, status VARCHAR(50) NOT NULL DEFAULT 'Current', created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())"),
    db.query("CREATE TABLE IF NOT EXISTS hr_document_requests (id SERIAL PRIMARY KEY, employer_id INTEGER NOT NULL, employee_id INTEGER NOT NULL, document_name VARCHAR(180) NOT NULL, document_type VARCHAR(100), note TEXT, due_date DATE, status VARCHAR(40) NOT NULL DEFAULT 'Requested', file_url TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), uploaded_at TIMESTAMPTZ)"),
    db.query("CREATE TABLE IF NOT EXISTS hr_shifts (id SERIAL PRIMARY KEY, employer_id INTEGER NOT NULL, name VARCHAR(100) NOT NULL, start_time TIME NOT NULL, end_time TIME NOT NULL, work_days JSONB NOT NULL DEFAULT '[\"Mon\",\"Tue\",\"Wed\",\"Thu\",\"Fri\"]'::jsonb, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())"),
    db.query("CREATE TABLE IF NOT EXISTS hr_employee_accounts (employee_id INTEGER PRIMARY KEY, password_hash TEXT NOT NULL, invited_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), last_login_at TIMESTAMPTZ)"),
    db.query("CREATE TABLE IF NOT EXISTS hr_attendance (id SERIAL PRIMARY KEY, employer_id INTEGER NOT NULL, employee_id INTEGER NOT NULL, shift_id INTEGER, work_date DATE NOT NULL, check_in TIMESTAMPTZ, check_out TIMESTAMPTZ, status VARCHAR(40) NOT NULL DEFAULT 'Present', note TEXT, UNIQUE(employee_id, work_date))"),
    db.query("CREATE TABLE IF NOT EXISTS hr_leave_balances (id SERIAL PRIMARY KEY, employer_id INTEGER NOT NULL, employee_id INTEGER NOT NULL, leave_type VARCHAR(80) NOT NULL, allocated NUMERIC(6,1) NOT NULL DEFAULT 0, UNIQUE(employer_id, employee_id, leave_type))"),
    db.query("CREATE TABLE IF NOT EXISTS hr_communications (id SERIAL PRIMARY KEY, employer_id INTEGER NOT NULL, employee_id INTEGER, audience VARCHAR(40) NOT NULL DEFAULT 'selected', channel VARCHAR(30) NOT NULL, subject VARCHAR(180), message TEXT NOT NULL, delivery_status VARCHAR(40) NOT NULL DEFAULT 'queued', provider_message_id TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())"),
    db.query("CREATE TABLE IF NOT EXISTS hr_employee_tasks (id SERIAL PRIMARY KEY, employer_id INTEGER NOT NULL, employee_id INTEGER, title VARCHAR(240) NOT NULL, description TEXT, status VARCHAR(40) NOT NULL DEFAULT 'To do', priority VARCHAR(40) NOT NULL DEFAULT 'Medium', due_date DATE, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())"),
    db.query("CREATE INDEX IF NOT EXISTS hr_employees_employer_idx ON hr_employees (employer_id, employment_status)"),
    db.query("CREATE INDEX IF NOT EXISTS hr_leave_requests_employer_idx ON hr_leave_requests (employer_id, status, created_at DESC)"),
    db.query("CREATE INDEX IF NOT EXISTS hr_employee_documents_employer_idx ON hr_employee_documents (employer_id, employee_id)"),
    db.query("CREATE INDEX IF NOT EXISTS hr_document_requests_employee_idx ON hr_document_requests (employer_id, employee_id, status)"),
    db.query("CREATE INDEX IF NOT EXISTS hr_attendance_employer_idx ON hr_attendance (employer_id, work_date DESC)"),
    db.query("CREATE INDEX IF NOT EXISTS hr_communications_employer_idx ON hr_communications (employer_id, created_at DESC)"),
  ]);
}

async function ensureMarketlenceCrmTables() {
  // The task table has a foreign key to the employee table, so these must be
  // created in order rather than concurrently during a fresh deployment.
  await db.query("CREATE TABLE IF NOT EXISTS marketlence_employees (id SERIAL PRIMARY KEY, full_name VARCHAR(180) NOT NULL, work_email VARCHAR(255) UNIQUE, mobile VARCHAR(40), department VARCHAR(120), designation VARCHAR(160), employment_status VARCHAR(40) NOT NULL DEFAULT 'Active', work_mode VARCHAR(40) NOT NULL DEFAULT 'Hybrid', joining_date DATE, manager_name VARCHAR(180), performance_score INTEGER NOT NULL DEFAULT 0 CHECK (performance_score BETWEEN 0 AND 100), notes TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())");
  await db.query("CREATE TABLE IF NOT EXISTS marketlence_employee_tasks (id SERIAL PRIMARY KEY, employee_id INTEGER REFERENCES marketlence_employees(id) ON DELETE SET NULL, title VARCHAR(240) NOT NULL, description TEXT, status VARCHAR(40) NOT NULL DEFAULT 'To do', priority VARCHAR(40) NOT NULL DEFAULT 'Medium', due_date DATE, created_by INTEGER NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())");
}

async function ensureJobAlertTables() {
  await Promise.all([
    db.query("CREATE TABLE IF NOT EXISTS candidate_job_alert_preferences (candidate_id INTEGER PRIMARY KEY, email_enabled BOOLEAN NOT NULL DEFAULT FALSE, frequency TEXT NOT NULL DEFAULT 'daily', preferred_locations TEXT NOT NULL DEFAULT '', preferred_categories TEXT NOT NULL DEFAULT '', preferred_titles TEXT NOT NULL DEFAULT '', min_salary TEXT, experience TEXT, work_modes TEXT NOT NULL DEFAULT '', job_types TEXT NOT NULL DEFAULT '', consent_at TIMESTAMPTZ, consent_source TEXT, unsubscribed_at TIMESTAMPTZ, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())"),
    db.query("CREATE TABLE IF NOT EXISTS job_alert_notifications (id SERIAL PRIMARY KEY, candidate_id INTEGER NOT NULL, job_id INTEGER NOT NULL, notification_type TEXT NOT NULL DEFAULT 'job_alert', match_score INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'queued', provider_message_id TEXT, sent_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), UNIQUE(candidate_id, job_id, notification_type))"),
    db.query("CREATE INDEX IF NOT EXISTS job_alert_preferences_enabled_idx ON candidate_job_alert_preferences (email_enabled, frequency)"),
    db.query("CREATE INDEX IF NOT EXISTS job_alert_notifications_queue_idx ON job_alert_notifications (status, created_at)"),
  ]);
}

const jobAlertWeights = { title: 30, skills: 25, location: 20, experience: 15, category: 10 };
const alertWords = (value) => [...new Set(String(value || "").toLowerCase().split(/[^a-z0-9+#.]+/).filter((word) => word.length > 1))];
const overlap = (a, b) => alertWords(a).filter((word) => alertWords(b).includes(word)).length;
function jobAlertScore(candidate, preference, job) {
  let score = 0;
  const titleMatches = overlap(`${preference.preferred_titles} ${candidate.projects || ""}`, job.title);
  const skillMatches = overlap(candidate.skills, `${job.skills} ${job.title} ${job.description}`);
  if (titleMatches) score += Math.min(jobAlertWeights.title, titleMatches * 10);
  if (skillMatches) score += Math.min(jobAlertWeights.skills, skillMatches * 6);
  const locations = `${preference.preferred_locations} ${candidate.bio || ""}`.toLowerCase();
  if (locations && alertWords(locations).some((word) => String(job.location || "").toLowerCase().includes(word))) score += jobAlertWeights.location;
  if (preference.preferred_categories && String(job.job_category || "").toLowerCase().includes(String(preference.preferred_categories).toLowerCase())) score += jobAlertWeights.category;
  const candidateYears = Number((String(preference.experience || candidate.experience || "").match(/\d+/) || [])[0]); const jobYears = Number((String(job.experience || "").match(/\d+/) || [])[0]);
  if (candidateYears && jobYears && candidateYears >= jobYears) score += jobAlertWeights.experience;
  return score;
}
function jobAlertUrl(job) { return `https://jobs.marketlence.com/jobs/${job.job_slug || job.id}?utm_source=email&utm_medium=job_alert`; }
function unsubscribeToken(candidateId) { return jwt.sign({ candidateId, purpose: "job-alert-unsubscribe" }, process.env.JWT_SECRET, { expiresIn: "365d" }); }
function jobAlertEmailHtml(candidate, jobs) { const un = encodeURIComponent(unsubscribeToken(candidate.id)); const cards = jobs.map(({ job }) => `<div style="border:1px solid #e2e8f0;border-radius:12px;padding:16px;margin:12px 0"><b style="font-size:18px">${job.title}</b><p>${job.company} · ${job.location}</p><p>${job.experience || "Experience not specified"} · ${job.salary || "Salary not disclosed"}</p><a href="${jobAlertUrl(job)}" style="display:inline-block;background:#2563eb;color:#fff;padding:10px 14px;border-radius:8px;text-decoration:none">View Job</a></div>`).join(""); return `<div style="font-family:Arial,sans-serif;max-width:640px;margin:auto"><h1 style="color:#1d4ed8">MarketLence Jobs</h1><p>Hi ${candidate.username || "there"},</p><p>We found new opportunities that may match your profile.</p>${cards}<p><a href="https://jobs.marketlence.com/jobs">View All Matching Jobs</a></p><hr/><p style="font-size:12px;color:#64748b">You are receiving this email because you enabled job alerts on MarketLence Jobs. <a href="https://jobs.marketlence.com/candidate/job-alerts">Manage Job Alerts</a> · <a href="https://humorous-fulfillment-production-1f5e.up.railway.app/api/job-alerts/unsubscribe?token=${un}">Unsubscribe</a></p></div>`; }
async function sendQueuedJobAlerts(frequency) {
  if (process.env.JOB_ALERTS_ENABLED !== "true") return;
  const queued = await db.query(`SELECT n.id AS notification_id, n.candidate_id, u.username, u.email, j.* FROM job_alert_notifications n JOIN candidate_job_alert_preferences p ON p.candidate_id=n.candidate_id JOIN users u ON u.id=n.candidate_id JOIN jobs j ON j.id=n.job_id WHERE n.status='queued' AND p.email_enabled=TRUE AND p.frequency=$1 AND (j.employer_id IS NULL OR j.employer_status='Live') AND (j.employer_id IS NULL OR COALESCE(j.feature_requested_plan, '')='' OR j.is_featured=TRUE) ORDER BY n.created_at ASC LIMIT 500`, [frequency]);
  const groups = new Map(); queued.rows.forEach((row) => { const list = groups.get(row.candidate_id) || []; if (list.length < 10) list.push({ job: row, id: row.notification_id }); groups.set(row.candidate_id, list); });
  for (const [candidateId, entries] of groups) { const candidate = { ...entries[0].job, id: candidateId }; try { const response = await resend.emails.send({ from: "Marketlence Jobs <care@marketlence.com>", to: candidate.email, subject: `${candidate.username || "New"}, ${entries.length} new jobs match your profile`, html: jobAlertEmailHtml(candidate, entries) }); await db.query("UPDATE job_alert_notifications SET status='sent', sent_at=NOW(), provider_message_id=$1 WHERE id = ANY($2::int[])", [response.data?.id || null, entries.map((item) => item.id)]); } catch (error) { await db.query("UPDATE job_alert_notifications SET status='failed' WHERE id = ANY($1::int[])", [entries.map((item) => item.id)]); console.error("Job alert email failed:", error.message); } }
}
async function queueJobAlertForJob(job) {
  if (process.env.JOB_ALERTS_ENABLED !== "true") return;
  const candidates = await db.query("SELECT u.id, u.username, u.email, u.skills, u.experience, u.bio, u.projects, p.* FROM users u JOIN candidate_job_alert_preferences p ON p.candidate_id=u.id WHERE u.role='user' AND p.email_enabled=TRUE AND p.unsubscribed_at IS NULL LIMIT 1000");
  const threshold = Math.max(20, Number(process.env.JOB_ALERT_MIN_SCORE) || 40);
  for (const candidate of candidates.rows) { const score = jobAlertScore(candidate, candidate, job); if (score < threshold) continue; await db.query("INSERT INTO job_alert_notifications (candidate_id,job_id,match_score) VALUES ($1,$2,$3) ON CONFLICT (candidate_id,job_id,notification_type) DO NOTHING", [candidate.id, job.id, score]); }
  await sendQueuedJobAlerts("instant");
}
function startJobAlertAgent() { if (process.env.JOB_ALERTS_ENABLED !== "true") return; setTimeout(() => sendQueuedJobAlerts("daily").catch(console.error), 60000); setInterval(() => sendQueuedJobAlerts("daily").catch(console.error), 24 * 60 * 60 * 1000); setInterval(() => sendQueuedJobAlerts("weekly").catch(console.error), 7 * 24 * 60 * 60 * 1000); }

async function ensureFreelanceTables() {
  await Promise.all([
    db.query("CREATE TABLE IF NOT EXISTS freelancer_profiles (user_id INTEGER PRIMARY KEY, headline VARCHAR(180), bio TEXT, skills TEXT, hourly_rate VARCHAR(80), location VARCHAR(180), portfolio_url TEXT, availability VARCHAR(80) NOT NULL DEFAULT 'Available', updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())"),
    db.query("CREATE TABLE IF NOT EXISTS freelance_projects (id SERIAL PRIMARY KEY, client_id INTEGER NOT NULL, title VARCHAR(250) NOT NULL, description TEXT NOT NULL, skills TEXT, budget VARCHAR(120), duration VARCHAR(120), location VARCHAR(180), status VARCHAR(50) NOT NULL DEFAULT 'Open', created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())"),
  ]);
}

function optionalCandidate(req) {
  try {
    const token = req.headers.authorization?.split(" ")[1];
    const user = token && jwt.verify(token, process.env.JWT_SECRET);
    return user?.role === "user" ? user : null;
  } catch { return null; }
}

async function activateFeaturedJob(payment) {
  if (payment.payment_status === "paid") return;
  await db.query("UPDATE employer_feature_payments SET payment_status='paid', paid_at=NOW() WHERE id=$1", [payment.id]);
  const activated = await db.query("UPDATE jobs SET is_featured=TRUE, featured_start_date=NOW(), featured_end_date=NOW() + ($1::text || ' days')::interval, plan_id=$2, promotion_status='featured' WHERE id=$3 AND employer_id=$4 RETURNING *", [payment.duration_days, payment.plan_id, payment.job_id, payment.employer_id]);
  const job = activated.rows[0];
  if (job) {
    void queueJobAlertForJob(job);
    void sendNewJobNotification(job);
  }
}

function escapeEmailHtml(value) {
  return String(value || "").replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[character]));
}

async function notifyEmployerJobApproval(job) {
  if (!job?.employer_id) return;

  const employer = (await db.query("SELECT username, email FROM users WHERE id=$1 AND role='employer'", [job.employer_id])).rows[0];
  if (!employer?.email) return;

  const isFeaturedRequest = Boolean(job.feature_requested_plan);
  const is29Days = job.feature_requested_plan === "featured_29";
  const planText = is29Days ? "29 days for ₹499" : "11 days for ₹299";
  const dashboardUrl = `https://jobs.marketlence.com/employer/dashboard${isFeaturedRequest ? `?payment_job=${job.id}` : ""}`;
  const notificationTitle = isFeaturedRequest ? "Your featured job is approved — payment ready" : "Your job is approved and live";
  const notificationMessage = isFeaturedRequest
    ? `Your job “${job.title}” is approved. Complete secure payment for ${planText} to activate featured placement.`
    : `Your job “${job.title}” is approved and is now live on MarketLence Jobs.`;

  await db.query(
    "INSERT INTO employer_notifications (employer_id, job_id, notification_type, title, message, action_url) VALUES ($1,$2,'job_approved',$3,$4,$5) ON CONFLICT (employer_id, job_id, notification_type) DO NOTHING",
    [job.employer_id, job.id, notificationTitle, notificationMessage, dashboardUrl]
  );

  const safeName = escapeEmailHtml(employer.username || "there");
  const safeTitle = escapeEmailHtml(job.title);
  const actionCopy = isFeaturedRequest ? "Complete secure payment" : "Open employer dashboard";
  const emailHtml = `<div style="font-family:Arial,sans-serif;max-width:620px;margin:auto;color:#172033"><h1 style="color:#2563eb">MarketLence Jobs</h1><p>Hi ${safeName},</p><h2>${isFeaturedRequest ? "Your featured job is approved" : "Your job is approved"}</h2><p>Your job <b>${safeTitle}</b> has been approved and is now live.</p>${isFeaturedRequest ? `<p>You selected featured placement for <b>${planText}</b>. Complete payment to activate its premium placement at the top of the job listings.</p>` : ""}<p><a href="${dashboardUrl}" style="display:inline-block;background:#6d28d9;color:#fff;padding:12px 18px;border-radius:8px;text-decoration:none;font-weight:bold">${actionCopy}</a></p><p style="font-size:12px;color:#64748b">If you did not submit this job, please contact care@marketlence.com.</p></div>`;

  try {
    await resend.emails.send({
      from: "Marketlence Jobs <care@marketlence.com>",
      to: employer.email,
      subject: isFeaturedRequest ? `Payment ready: featured listing for ${job.title}` : `Your job is approved: ${job.title}`,
      html: emailHtml,
    });
  } catch (error) {
    console.error("Employer approval email failed:", error.message);
  }
}

async function deactivateExpiredFeaturedJobs() {
  await db.query("UPDATE jobs SET is_featured=FALSE, promotion_status='expired' WHERE is_featured=TRUE AND featured_end_date IS NOT NULL AND featured_end_date <= NOW()");
}

function employerOtpHash(code) {
  return crypto.createHash("sha256").update(String(code)).digest("hex");
}

function safeOtpMatch(code, expectedHash) {
  const supplied = Buffer.from(employerOtpHash(code), "hex");
  const expected = Buffer.from(expectedHash, "hex");
  return supplied.length === expected.length && crypto.timingSafeEqual(supplied, expected);
}

app.post("/api/employers/send-email-otp", async (req, res) => {
  const email = String(req.body?.email || "").toLowerCase().trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: "Enter a valid work email address." });
  if (!process.env.RESEND_API_KEY) return res.status(503).json({ error: "Email verification is not configured yet. Please contact support." });

  const previous = employerEmailOtps.get(email);
  if (previous && Date.now() - previous.sentAt < EMPLOYER_EMAIL_OTP_RESEND_MS) {
    return res.status(429).json({ error: "Please wait one minute before requesting another code." });
  }

  const code = crypto.randomInt(100000, 1000000).toString();
  try {
    await sendMarketlenceEmail({
      from: "Marketlence Jobs <care@marketlence.com>",
      to: email,
      subject: "Verify your Marketlence employer email",
      html: `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto"><h2>Verify your work email</h2><p>Use this code to finish creating your Marketlence Jobs employer account:</p><p style="font-size:30px;font-weight:700;letter-spacing:6px">${code}</p><p>This code expires in 10 minutes. Do not share it with anyone.</p></div>`,
    });
    employerEmailOtps.set(email, {
      codeHash: employerOtpHash(code),
      expiresAt: Date.now() + EMPLOYER_EMAIL_OTP_TTL_MS,
      sentAt: Date.now(),
      attempts: 0,
    });
    res.json({ message: "Verification code sent. Please check your inbox." });
  } catch (error) {
    employerEmailOtps.delete(email);
    console.error("Employer verification email was not accepted:", error.code || "provider_error");
    res.status(502).json({ error: "We could not send the verification code. Please try again." });
  }
});

app.post("/api/employers/verify-email-otp", (req, res) => {
  const email = String(req.body?.email || "").toLowerCase().trim();
  const code = String(req.body?.code || "").trim();
  const record = employerEmailOtps.get(email);
  if (!record) return res.status(400).json({ error: "Request a new verification code first." });
  if (Date.now() > record.expiresAt) {
    employerEmailOtps.delete(email);
    return res.status(400).json({ error: "This verification code has expired. Request a new one." });
  }
  if (!/^\d{6}$/.test(code) || !safeOtpMatch(code, record.codeHash)) {
    record.attempts += 1;
    if (record.attempts >= EMPLOYER_EMAIL_OTP_MAX_ATTEMPTS) employerEmailOtps.delete(email);
    return res.status(400).json({ error: record.attempts >= EMPLOYER_EMAIL_OTP_MAX_ATTEMPTS ? "Too many incorrect attempts. Request a new code." : "That verification code is not correct." });
  }
  employerEmailOtps.delete(email);
  const verificationToken = jwt.sign({ purpose: "employer-email-verification", email }, process.env.JWT_SECRET, { expiresIn: "15m" });
  res.json({ message: "Email verified successfully.", verificationToken });
});

app.post("/api/employers/register", async (req, res) => {
  try {
    const { fullName, email, mobile, companyName, website, companyType, industry, companySize, city, state, password, emailVerificationToken } = req.body;
    const cleanEmail = String(email || "").toLowerCase().trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) || String(password || "").length < 8 || !cleanText(companyName, 200) || !cleanText(fullName, 120)) return res.status(400).json({ error: "Enter a valid work email, company name, full name, and an 8-character password." });
    if (website && !/^https:\/\//i.test(String(website))) return res.status(400).json({ error: "Company website must start with https://" });
    let verification;
    try { verification = jwt.verify(String(emailVerificationToken || ""), process.env.JWT_SECRET); } catch { return res.status(400).json({ error: "Verify your work email before creating an employer account." }); }
    if (verification?.purpose !== "employer-email-verification" || verification.email !== cleanEmail) return res.status(400).json({ error: "Verify this work email before creating an employer account." });
    const existing = await db.query("SELECT id FROM users WHERE email = $1", [cleanEmail]);
    if (existing.rows.length) return res.status(409).json({ error: "An account already exists for this email." });
    const passwordHash = await bcrypt.hash(password, 10);
    const user = (await db.query("INSERT INTO users (username, email, password, role, is_approved, employer_email_verified, employer_email_verified_at) VALUES ($1,$2,$3,'employer',TRUE,TRUE,NOW()) RETURNING id, username, email, role", [cleanText(fullName, 120), cleanEmail, passwordHash])).rows[0];
    await db.query("INSERT INTO employer_profiles (user_id, full_name, mobile, company_name, website, company_type, industry, company_size, city, state, contact_email) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)", [user.id, cleanText(fullName,120), cleanText(mobile,30), cleanText(companyName,200), cleanText(website,300), cleanText(companyType,100), cleanText(industry,120), cleanText(companySize,80), cleanText(city,120), cleanText(state,120), cleanEmail]);
    const token = jwt.sign({ id: user.id, email: user.email, role: "employer" }, process.env.JWT_SECRET);
    res.status(201).json({ token, role: "employer", userId: user.id, username: user.username, email: user.email, isNewUser: true });
  } catch (error) { console.error("Employer registration failed:", error.message); res.status(500).json({ error: "Could not create employer account." }); }
});
app.get("/api/featured-jobs", async (req, res) => {
  try {
    const candidate = optionalCandidate(req);
    const jobs = await getFeaturedJobs({ candidateId: candidate?.id, location: cleanText(req.query.location, 120), country: cleanText(req.query.country, 12), countryName: cleanText(req.query.countryName, 120), category: cleanText(req.query.category, 120), query: cleanText(req.query.query, 200), visitorKey: cleanText(req.query.visitorKey, 120), limit: req.query.limit });
    res.json(jobs);
  } catch (error) { console.error("Featured recommendations failed:", error.message); res.status(500).json({ error: "Could not load featured jobs." }); }
});
app.post("/api/featured-jobs/:id/event", async (req, res) => {
  try {
    const eventType = ["impression", "click", "apply", "application"].includes(req.body?.type) ? req.body.type : null;
    const placement = cleanText(req.body?.placement, 60);
    const visitorKey = cleanText(req.body?.visitorKey, 120);
    if (!eventType || !placement || !visitorKey) return res.status(400).json({ error: "Invalid featured event." });
    const candidate = optionalCandidate(req);
    const eligible = await db.query("SELECT id FROM jobs WHERE id=$1 AND is_featured=TRUE AND (employer_id IS NULL OR employer_status='Live') AND (featured_start_date IS NULL OR featured_start_date <= NOW()) AND (featured_end_date IS NULL OR featured_end_date > NOW())", [req.params.id]);
    if (!eligible.rows.length) return res.status(404).json({ error: "Featured job not active." });
    const recent = await db.query("SELECT id FROM featured_job_events WHERE job_id=$1 AND event_type=$2 AND placement=$3 AND visitor_key=$4 AND created_at > NOW() - INTERVAL '30 minutes'", [req.params.id, eventType, placement, visitorKey]);
    if (!recent.rows.length) await db.query("INSERT INTO featured_job_events (job_id,event_type,placement,visitor_key,candidate_id) VALUES ($1,$2,$3,$4,$5)", [req.params.id, eventType, placement, visitorKey, candidate?.id || null]);
    res.json({ tracked: !recent.rows.length });
  } catch (error) { res.status(500).json({ error: "Could not track featured event." }); }
});

app.get("/api/jobs/slug/:slug", async (req, res) => {
  try {
    const result = await db.query(
      "SELECT j.*, p.logo_url AS company_logo, p.website AS company_website, COALESCE(u.employer_verified,FALSE) AS employer_verified, COALESCE(u.employer_email_verified,FALSE) AS employer_email_verified FROM jobs j LEFT JOIN employer_profiles p ON p.user_id=j.employer_id LEFT JOIN users u ON u.id=j.employer_id WHERE j.job_slug = $1 AND (j.employer_id IS NULL OR j.employer_status = 'Live') AND (j.employer_id IS NULL OR COALESCE(j.feature_requested_plan, '') = '' OR j.is_featured = TRUE)",
      [cleanText(req.params.slug, 200)]
    );
    if (!result.rows.length) return res.status(404).json({ error: "Job not found" });
    const job = result.rows[0];
    res.json({ ...job, applyLink: job.apply_link || null, chatbot_questions: Array.isArray(job.chatbot_questions) ? job.chatbot_questions : JSON.parse(job.chatbot_questions || "[]") });
  } catch (error) {
    console.error("Could not load job by slug:", error.message);
    res.status(500).json({ error: "Could not load job" });
  }
});

app.post("/api/jobs/:id/report", verifyToken, async (req, res) => {
  try {
    if (req.user.role !== "user") return res.status(403).json({ error: "Use a candidate account to report a job." });
    const jobId = Number(req.params.id);
    const reason = normalizeJobReportReason(req.body?.reason);
    const details = cleanText(req.body?.details, 1000) || null;
    if (!Number.isInteger(jobId) || jobId <= 0 || !reason) return res.status(400).json({ error: "Choose a valid reason for this report." });
    if (!(await db.query("SELECT id FROM jobs WHERE id=$1", [jobId])).rows.length) return res.status(404).json({ error: "Job not found." });
    await db.query(`INSERT INTO job_reports (job_id,reporter_user_id,reason,details)
      VALUES ($1,$2,$3,$4)
      ON CONFLICT (job_id,reporter_user_id) DO UPDATE SET reason=EXCLUDED.reason,details=EXCLUDED.details,status='open',reviewed_by_user_id=NULL,reviewed_at=NULL,updated_at=NOW()`,
    [jobId, req.user.id, reason, details]);
    res.status(201).json({ message: "Thank you. Our moderation team will review this job." });
  } catch (error) {
    console.error("Job report submission failed:", error.message);
    res.status(500).json({ error: "Could not submit this report." });
  }
});

app.get("/api/admin/job-reports", verifyToken, isAdmin, async (req, res) => {
  try {
    const result = await db.query(`SELECT r.id,r.job_id,r.reason,r.details,r.status,r.created_at,r.updated_at,
      j.title,j.company,j.employer_status,u.email AS reporter_email
      FROM job_reports r JOIN jobs j ON j.id=r.job_id JOIN users u ON u.id=r.reporter_user_id
      ORDER BY CASE WHEN r.status='open' THEN 0 ELSE 1 END,r.created_at DESC LIMIT 250`);
    res.json(result.rows);
  } catch (error) {
    console.error("Job report moderation load failed:", error.message);
    res.status(500).json({ error: "Could not load job reports." });
  }
});

app.patch("/api/admin/job-reports/:id", verifyToken, isAdmin, async (req, res) => {
  try {
    const status = normalizeJobReportStatus(req.body?.status);
    if (!status || status === "open") return res.status(400).json({ error: "Choose a valid moderation outcome." });
    const result = await db.query("UPDATE job_reports SET status=$1,reviewed_by_user_id=$2,reviewed_at=NOW(),updated_at=NOW() WHERE id=$3 RETURNING id,status,reviewed_at", [status, req.user.id, req.params.id]);
    if (!result.rows.length) return res.status(404).json({ error: "Job report not found." });
    res.json(result.rows[0]);
  } catch (error) {
    console.error("Job report moderation failed:", error.message);
    res.status(500).json({ error: "Could not update this job report." });
  }
});

app.post("/api/employers/login", async (req, res) => {
  try {
    const email = String(req.body.email || "").toLowerCase().trim();
    const user = (await db.query("SELECT * FROM users WHERE email = $1 AND role = 'employer'", [email])).rows[0];
    if (!user || !(await bcrypt.compare(String(req.body.password || ""), user.password))) return res.status(401).json({ error: "Invalid employer email or password." });
    if (user.employer_suspended) return res.status(403).json({ error: "This employer account is suspended." });
    const token = jwt.sign({ id: user.id, email: user.email, role: user.role }, process.env.JWT_SECRET);
    res.json({ token, role: user.role, userId: user.id, username: user.username, email: user.email });
  } catch { res.status(500).json({ error: "Could not sign in." }); }
});

app.get("/api/employer/profile", verifyToken, isEmployer, async (req, res) => {
  const profile = (await db.query("SELECT * FROM employer_profiles WHERE user_id = $1", [req.user.id])).rows[0];
  res.json(profile || {});
});

async function getEmployerApplication(applicationId, employerId) {
  const result = await db.query(`SELECT a.*, j.title, j.company, j.location, j.employer_id
    FROM applications a JOIN jobs j ON j.id=a.jobid
    WHERE a.id=$1 AND j.employer_id=$2`, [applicationId, employerId]);
  return result.rows[0] || null;
}

app.get("/api/employer/applications", verifyToken, isEmployer, async (req, res) => {
  try {
    const result = await db.query(`SELECT a.*, j.title, j.company, j.location, j.employer_status,
      (SELECT COUNT(*)::int FROM application_document_requests d WHERE d.application_id=a.id AND d.status='requested') AS pending_documents
      FROM applications a JOIN jobs j ON j.id=a.jobid
      WHERE j.employer_id=$1 AND j.application_method='manage'
      ORDER BY a.updated_at DESC NULLS LAST, a.id DESC`, [req.user.id]);
    res.json(result.rows);
  } catch (error) { console.error("Employer applications failed:", error.message); res.status(500).json({ error: "Could not load applications." }); }
});

app.patch("/api/employer/applications/:id/status", verifyToken, isEmployer, async (req, res) => {
  try {
    const status = String(req.body?.status || "");
    const note = cleanText(req.body?.note, 1000) || null;
    if (!applicationStatuses.includes(status)) return res.status(400).json({ error: "Choose a valid application status." });
    const application = await getEmployerApplication(req.params.id, req.user.id);
    if (!application) return res.status(404).json({ error: "Application not found." });
    await db.query("UPDATE applications SET status=$1, status_note=$2, updated_at=NOW() WHERE id=$3", [status, note, application.id]);
    await db.query("INSERT INTO application_status_history (application_id,status,note,changed_by_user_id) VALUES ($1,$2,$3,$4)", [application.id, status, note, req.user.id]);
    res.json({ message: "Candidate status updated.", status, note });
    resend.emails.send({ from: "Marketlence Jobs <care@marketlence.com>", to: application.email, subject: `Application update: ${application.title}`, html: `<p>Hello ${cleanText(application.name, 120) || "there"},</p><p>Your application for <b>${cleanText(application.title, 300)}</b> is now <b>${status}</b>.</p>${note ? `<p>${note}</p>` : ""}<p>Sign in to Marketlence Jobs to view your application tracker.</p>` }).catch((error) => console.error("Employer status email failed:", error.message));
  } catch (error) { console.error("Employer status update failed:", error.message); res.status(500).json({ error: "Could not update candidate status." }); }
});

app.put("/api/employer/applications/:id/scorecard", verifyToken, isEmployer, async (req, res) => {
  try {
    const application = await getEmployerApplication(req.params.id, req.user.id);
    if (!application) return res.status(404).json({ error: "Application not found." });
    const existing = (await db.query("SELECT submitted_at FROM application_scorecards WHERE application_id=$1 AND reviewer_id=$2", [application.id, req.user.id])).rows[0];
    if (existing?.submitted_at) return res.status(409).json({ error: "This scorecard has been submitted and is now locked." });
    const toScore = (value) => Math.max(0, Math.min(5, Number(value) || 0));
    const recommendation = String(req.body?.recommendation || "Hold");
    if (!["Strong yes", "Yes", "Hold", "No"].includes(recommendation)) return res.status(400).json({ error: "Choose a valid recommendation." });
    const notes = cleanText(req.body?.notes, 3000) || null;
    const submit = req.body?.submit === true;
    const result = await db.query(
      `INSERT INTO application_scorecards (application_id, employer_id, reviewer_id, skills_score, experience_score, communication_score, culture_score, recommendation, notes)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       ON CONFLICT (application_id, reviewer_id) DO UPDATE SET
         skills_score=EXCLUDED.skills_score, experience_score=EXCLUDED.experience_score,
         communication_score=EXCLUDED.communication_score, culture_score=EXCLUDED.culture_score,
         recommendation=EXCLUDED.recommendation, notes=EXCLUDED.notes, updated_at=NOW()
       RETURNING *`,
      [application.id, req.user.id, req.user.id, toScore(req.body?.skillsScore), toScore(req.body?.experienceScore), toScore(req.body?.communicationScore), toScore(req.body?.cultureScore), recommendation, notes]
    );
    let scorecard = result.rows[0];
    if (submit) scorecard = (await db.query("UPDATE application_scorecards SET submitted_at=NOW(),updated_at=NOW() WHERE id=$1 RETURNING *", [scorecard.id])).rows[0];
    if (submit) await db.query("INSERT INTO application_status_history (application_id,status,note,changed_by_user_id) VALUES ($1,'Under Review',$2,$3)", [application.id, "Employer submitted a structured interview scorecard.", req.user.id]);
    res.json({ message: submit ? "Scorecard submitted and locked." : "Scorecard draft saved.", scorecard });
  } catch (error) { console.error("Employer scorecard failed:", error.message); res.status(500).json({ error: "Could not save scorecard." }); }
});

app.post("/api/employer/applications/:id/interviews", verifyToken, isEmployer, async (req, res) => {
  try {
    const application = await getEmployerApplication(req.params.id, req.user.id);
    if (!application) return res.status(404).json({ error: "Application not found." });
    const scheduledAt = new Date(req.body?.scheduledAt);
    if (Number.isNaN(scheduledAt.getTime())) return res.status(400).json({ error: "Choose a valid interview date and time." });
    const interviewType = cleanText(req.body?.interviewType || "Video interview", 80);
    const interviewerName = cleanText(req.body?.interviewerName, 180) || null;
    const meetingLink = cleanText(req.body?.meetingLink, 1000) || null;
    if (meetingLink && !/^https:\/\//i.test(meetingLink)) return res.status(400).json({ error: "Meeting link must start with https://" });
    const note = cleanText(req.body?.note, 3000) || null;
    const timeZone = cleanText(req.body?.timeZone, 100) || "UTC";
    let scheduledLabel;
    try { scheduledLabel = new Intl.DateTimeFormat("en-US", { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone, timeZoneName: "short" }).format(scheduledAt); }
    catch { return res.status(400).json({ error: "Choose a valid interview time zone." }); }
    const interview = (await db.query("INSERT INTO application_interviews (application_id, employer_id, scheduled_at, interview_type, interviewer_name, meeting_link, note, time_zone, created_by_user_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *", [application.id, req.user.id, scheduledAt.toISOString(), interviewType, interviewerName, meetingLink, note, timeZone, req.user.id])).rows[0];
    await db.query("UPDATE applications SET status='Interview Scheduled', status_note=$1, updated_at=NOW() WHERE id=$2", [`Interview scheduled for ${scheduledLabel}`, application.id]);
    await db.query("INSERT INTO application_status_history (application_id,status,note,changed_by_user_id) VALUES ($1,'Interview Scheduled',$2,$3)", [application.id, `Interview scheduled for ${scheduledLabel}`, req.user.id]);
    res.status(201).json({ message: "Interview scheduled and candidate notified.", interview });
    resend.emails.send({ from: "Marketlence Jobs <care@marketlence.com>", to: application.email, subject: `Interview scheduled: ${application.title}`, html: `<p>Hello ${cleanText(application.name, 120) || "there"},</p><p>You have been invited to a <b>${interviewType}</b> for <b>${cleanText(application.title, 300)}</b>.</p><p><b>When:</b> ${scheduledLabel}</p>${interviewerName ? `<p><b>Interviewer:</b> ${interviewerName}</p>` : ""}${meetingLink ? `<p><a href="${meetingLink}">Join interview</a></p>` : ""}${note ? `<p>${note}</p>` : ""}<p>Sign in to MarketLence Jobs to view your application tracker.</p>` }).catch((error) => console.error("Interview invitation email failed:", error.message));
  } catch (error) { console.error("Employer interview schedule failed:", error.message); res.status(500).json({ error: "Could not schedule interview." }); }
});

app.post("/api/employer/applications/:id/onboard", verifyToken, isEmployer, async (req, res) => {
  try {
    const application = await getEmployerApplication(req.params.id, req.user.id);
    if (!application) return res.status(404).json({ error: "Application not found." });
    const body = req.body || {};
    const fullName = cleanText(application.name, 180);
    const email = cleanText(application.email, 255).toLowerCase();
    if (!fullName || !email) return res.status(400).json({ error: "The candidate needs a name and email before onboarding." });
    const acceptedOffer = (await db.query("SELECT id FROM employment_offers WHERE application_id=$1 AND employer_id=$2 AND status='Accepted' ORDER BY candidate_accepted_at DESC LIMIT 1", [application.id, req.user.id])).rows[0];
    if (!acceptedOffer) return res.status(400).json({ error: "Send a formal offer and wait for the candidate to accept it before adding them to People Hub." });
    const existing = (await db.query("SELECT id FROM hr_employees WHERE employer_id=$1 AND LOWER(work_email)=LOWER($2)", [req.user.id, email])).rows[0];
    if (existing) return res.status(409).json({ error: "This candidate is already in your People Hub.", employeeId: existing.id });
    const employee = (await db.query(
      "INSERT INTO hr_employees (employer_id,full_name,work_email,department,job_title,employment_type,employment_status,joining_date,manager_name,notes) VALUES ($1,$2,$3,$4,$5,$6,'Active',$7,$8,$9) RETURNING *",
      [req.user.id, fullName, email, cleanText(body.department, 120) || null, cleanText(body.jobTitle, 160) || application.title, cleanText(body.employmentType, 80) || "Full-time", body.joiningDate || null, cleanText(body.managerName, 180) || null, cleanText(body.notes, 3000) || `Hired from MarketLence application #${application.id}`]
    )).rows[0];
    await ensureEmployeeLeaveBalances(req.user.id, employee.id);
    await db.query("INSERT INTO hr_employee_tasks (employer_id,employee_id,title,description,priority,due_date) VALUES ($1,$2,$3,$4,'High',$5),($1,$2,$6,$7,'Medium',$5),($1,$2,$8,$9,'Medium',$5)", [req.user.id, employee.id, "Verify joining documents", "Confirm required employment and identity documents are complete.", body.joiningDate || null, "Create work account and access", "Set up work email, systems access, and required tools.", "Complete induction", "Schedule orientation, manager introduction, and policy acknowledgement."]);
    await db.query("UPDATE applications SET status='Selected', status_note=$1, updated_at=NOW() WHERE id=$2", ["Selected and added to the employer People Hub.", application.id]);
    await db.query("INSERT INTO application_status_history (application_id,status,note,changed_by_user_id) VALUES ($1,'Selected',$2,$3)", [application.id, "Candidate converted into an employee record.", req.user.id]);
    let inviteSent = false;
    try { await sendEmployeePortalInvite(employee); inviteSent = true; } catch (error) { console.error("New-hire invite failed:", error.message); }
    res.status(201).json({ message: inviteSent ? "Candidate added to People Hub and invited to their employee portal." : "Candidate added to People Hub. Send the employee portal invite from People Hub when email delivery is configured.", employee, inviteSent });
  } catch (error) { console.error("Candidate onboarding failed:", error.message); res.status(500).json({ error: "Could not add candidate to People Hub." }); }
});

app.post("/api/employer/applications/:id/offers", verifyToken, isEmployer, async (req, res) => {
  try {
    const application = await getEmployerApplication(req.params.id, req.user.id);
    if (!application) return res.status(404).json({ error: "Application not found." });
    const body = req.body || {};
    const required = ["jurisdictionCountry", "jurisdictionState", "jobTitle", "employmentType", "compensation", "currency", "employerTerms"];
    if (required.some((key) => !cleanText(body[key], 500))) return res.status(400).json({ error: "Complete the jurisdiction, role, compensation, currency, and employer terms." });
    if (body.authorized !== true) return res.status(400).json({ error: "Confirm that you are authorized to issue this offer for the employer." });
    const expiresAt = body.expiresAt ? new Date(body.expiresAt) : null;
    if (expiresAt && Number.isNaN(expiresAt.getTime())) return res.status(400).json({ error: "Choose a valid offer expiry date." });
    const nextVersion = (await db.query("SELECT COALESCE(MAX(version),0)+1 AS version FROM employment_offers WHERE application_id=$1 AND employer_id=$2", [application.id, req.user.id])).rows[0].version;
    await db.query("UPDATE employment_offers SET status='Superseded', updated_at=NOW() WHERE application_id=$1 AND employer_id=$2 AND status='Sent'", [application.id, req.user.id]);
    const offer = (await db.query(`INSERT INTO employment_offers (application_id,employer_id,candidate_id,jurisdiction_country,jurisdiction_state,job_title,department,employment_type,compensation,currency,joining_date,probation_terms,notice_terms,conditions,employer_terms,expires_at,version)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) RETURNING *`, [application.id, req.user.id, application.candidate_user_id || null, cleanText(body.jurisdictionCountry,120), cleanText(body.jurisdictionState,160), cleanText(body.jobTitle,160), cleanText(body.department,120) || null, cleanText(body.employmentType,80), cleanText(body.compensation,500), cleanText(body.currency,12).toUpperCase(), body.joiningDate || null, cleanText(body.probationTerms,2000) || null, cleanText(body.noticeTerms,2000) || null, cleanText(body.conditions,5000) || null, cleanText(body.employerTerms,10000), expiresAt?.toISOString() || null, nextVersion])).rows[0];
    await db.query("INSERT INTO application_status_history (application_id,status,note,changed_by_user_id) VALUES ($1,'Selected',$2,$3)", [application.id, `Formal offer version ${offer.version} issued.`, req.user.id]);
    res.status(201).json({ message: "Offer letter issued.", offer });
    resend.emails.send({ from: "Marketlence Jobs <care@marketlence.com>", to: application.email, subject: `Employment offer: ${application.title}`, html: `<p>Hello ${escapeEmailHtml(application.name || "there")},</p><p>${escapeEmailHtml(application.company)} has issued an employment offer for <b>${escapeEmailHtml(offer.job_title)}</b>.</p><p>Sign in to your MarketLence Jobs application tracker to review and respond before ${offer.expires_at ? new Date(offer.expires_at).toLocaleDateString() : "the stated expiry"}.</p>` }).catch((error) => console.error("Offer email failed:", error.message));
  } catch (error) { console.error("Offer issue failed:", error.message); res.status(500).json({ error: "Could not issue offer letter." }); }
});

app.post("/api/offers/:id/respond", verifyToken, async (req, res) => {
  try {
    const offer = (await db.query("SELECT o.*, a.candidate_user_id, a.email, a.name, j.title, j.company FROM employment_offers o JOIN applications a ON a.id=o.application_id JOIN jobs j ON j.id=a.jobid WHERE o.id=$1", [req.params.id])).rows[0];
    if (!offer || req.user.role !== "user" || (offer.candidate_user_id !== req.user.id && offer.email !== req.user.email)) return res.status(404).json({ error: "Offer not found." });
    if (offer.status !== "Sent" || (offer.expires_at && new Date(offer.expires_at) < new Date())) return res.status(400).json({ error: "This offer is no longer available for response." });
    const decision = String(req.body?.decision || ""); const signature = cleanText(req.body?.signature, 180); const responseNote = cleanText(req.body?.responseNote, 2000) || null;
    if (!['Accepted','Declined'].includes(decision) || !signature) return res.status(400).json({ error: "Choose a response and enter your full name as signature." });
    const result = await db.query("UPDATE employment_offers SET status=$1, candidate_signature=$2, candidate_response_note=$3, candidate_accepted_at=CASE WHEN $1='Accepted' THEN NOW() ELSE NULL END, candidate_declined_at=CASE WHEN $1='Declined' THEN NOW() ELSE NULL END, updated_at=NOW() WHERE id=$4 RETURNING *", [decision, signature, responseNote, offer.id]);
    if (decision === "Accepted") await db.query("UPDATE applications SET status='Selected', status_note='Candidate accepted the formal employment offer.', updated_at=NOW() WHERE id=$1", [offer.application_id]);
    await db.query("INSERT INTO application_status_history (application_id,status,note,changed_by_user_id) VALUES ($1,$2,$3,$4)", [offer.application_id, decision === "Accepted" ? "Selected" : "Under Review", `Formal offer version ${offer.version} ${decision.toLowerCase()} by candidate.`, req.user.id]);
    res.json({ message: `Offer ${decision.toLowerCase()}.`, offer: result.rows[0] });
    const employer = (await db.query("SELECT email FROM users WHERE id=$1 AND role='employer'", [offer.employer_id])).rows[0];
    if (employer?.email) resend.emails.send({ from: "Marketlence Jobs <care@marketlence.com>", to: employer.email, subject: `Offer ${decision.toLowerCase()}: ${offer.name || "candidate"}`, html: `<p>${escapeEmailHtml(offer.name || "The candidate")} has <b>${decision.toLowerCase()}</b> the formal employment offer for ${escapeEmailHtml(offer.title || offer.job_title)}.</p><p>Open Hiring Command Centre to continue the onboarding process.</p>` }).catch((error) => console.error("Offer response email failed:", error.message));
  } catch (error) { console.error("Offer response failed:", error.message); res.status(500).json({ error: "Could not save offer response." }); }
});

app.get("/api/applications/:id/workspace", verifyToken, async (req, res) => {
  try {
    const application = (await db.query("SELECT a.*, j.title, j.company, j.employer_id FROM applications a JOIN jobs j ON j.id=a.jobid WHERE a.id=$1", [req.params.id])).rows[0];
    if (!application) return res.status(404).json({ error: "Application not found." });
    const isEmployerOwner = req.user.role === "employer" && application.employer_id === req.user.id;
    const isCandidateOwner = req.user.role === "user" && (application.candidate_user_id === req.user.id || (!application.candidate_user_id && application.email === req.user.email));
    if (!isEmployerOwner && !isCandidateOwner && !["admin", "superadmin"].includes(req.user.role)) return res.status(403).json({ error: "You cannot view this application workspace." });
    const [messages, documents, history, scorecards, interviews, offers] = await Promise.all([
      db.query("SELECT * FROM application_messages WHERE application_id=$1 ORDER BY created_at ASC", [application.id]),
      db.query("SELECT * FROM application_document_requests WHERE application_id=$1 ORDER BY created_at DESC", [application.id]),
      db.query("SELECT status,note,created_at FROM application_status_history WHERE application_id=$1 ORDER BY created_at ASC", [application.id]),
      isEmployerOwner || ["admin", "superadmin"].includes(req.user.role)
        ? db.query("SELECT s.*, u.username AS reviewer_name FROM application_scorecards s LEFT JOIN users u ON u.id=s.reviewer_id WHERE s.application_id=$1 ORDER BY s.updated_at DESC", [application.id])
        : Promise.resolve({ rows: [] }),
      db.query("SELECT * FROM application_interviews WHERE application_id=$1 ORDER BY scheduled_at ASC", [application.id]),
      db.query("SELECT * FROM employment_offers WHERE application_id=$1 ORDER BY version DESC, created_at DESC", [application.id]),
    ]);
    res.json({ application, messages: messages.rows, documents: documents.rows, history: history.rows, scorecards: scorecards.rows, interviews: interviews.rows, offers: offers.rows });
  } catch (error) { console.error("Application workspace failed:", error.message); res.status(500).json({ error: "Could not load application workspace." }); }
});

app.patch("/api/employer/interviews/:id/cancel", verifyToken, isEmployer, async (req, res) => {
  try {
    const interview = (await db.query("SELECT i.*, a.name, a.email, j.title, j.company FROM application_interviews i JOIN applications a ON a.id=i.application_id JOIN jobs j ON j.id=a.jobid WHERE i.id=$1 AND i.employer_id=$2", [req.params.id, req.user.id])).rows[0];
    if (!interview) return res.status(404).json({ error: "Interview not found." });
    if (interview.status === "Cancelled") return res.status(400).json({ error: "This interview is already cancelled." });
    const cancellationNote = cleanText(req.body?.note, 1500) || null;
    const result = await db.query("UPDATE application_interviews SET status='Cancelled',cancellation_note=$1,cancelled_at=NOW(),cancelled_by_user_id=$2,updated_at=NOW() WHERE id=$3 RETURNING *", [cancellationNote, req.user.id, interview.id]);
    await db.query("INSERT INTO application_status_history (application_id,status,note,changed_by_user_id) VALUES ($1,'Interview Scheduled',$2,$3)", [interview.application_id, `Interview cancelled.${cancellationNote ? ` Note: ${cancellationNote}` : ""}`, req.user.id]);
    res.json({ message: "Interview cancelled and candidate notified. You can now schedule a replacement.", interview: result.rows[0] });
    resend.emails.send({ from: "Marketlence Jobs <care@marketlence.com>", to: interview.email, subject: `Interview cancelled: ${interview.title}`, html: `<p>Hello ${escapeEmailHtml(interview.name || "there")},</p><p>Your ${escapeEmailHtml(interview.interview_type)} for <b>${escapeEmailHtml(interview.title)}</b> has been cancelled by ${escapeEmailHtml(interview.company || "the employer")}.</p>${cancellationNote ? `<p><b>Note from the employer:</b> ${escapeEmailHtml(cancellationNote)}</p>` : ""}<p>Please sign in to MarketLence Jobs for any replacement interview details.</p>` }).catch((error) => console.error("Interview cancellation email failed:", error.message));
  } catch (error) { console.error("Employer interview cancellation failed:", error.message); res.status(500).json({ error: "Could not cancel interview." }); }
});

app.post("/api/interviews/:id/respond", verifyToken, async (req, res) => {
  try {
    const interview = (await db.query("SELECT i.*, a.candidate_user_id, a.email FROM application_interviews i JOIN applications a ON a.id=i.application_id WHERE i.id=$1", [req.params.id])).rows[0];
    if (!interview || req.user.role !== "user" || (interview.candidate_user_id !== req.user.id && interview.email !== req.user.email)) return res.status(404).json({ error: "Interview not found." });
    const response = String(req.body?.response || "");
    if (!["Confirmed", "Reschedule requested"].includes(response)) return res.status(400).json({ error: "Choose a valid interview response." });
    const note = cleanText(req.body?.note, 1500) || null;
    const result = await db.query("UPDATE application_interviews SET candidate_response=$1,candidate_response_note=$2,candidate_responded_at=NOW(),status=$3,updated_at=NOW() WHERE id=$4 RETURNING *", [response, note, response === "Confirmed" ? "Confirmed" : "Reschedule requested", interview.id]);
    await db.query("INSERT INTO application_status_history (application_id,status,note,changed_by_user_id) VALUES ($1,'Interview Scheduled',$2,$3)", [interview.application_id, `Candidate ${response.toLowerCase()}.`, req.user.id]);
    res.json({ message: response === "Confirmed" ? "Interview attendance confirmed." : "Your reschedule request was sent to the employer.", interview: result.rows[0] });
  } catch (error) { console.error("Interview response failed:", error.message); res.status(500).json({ error: "Could not save interview response." }); }
});

app.post("/api/applications/:id/messages", verifyToken, async (req, res) => {
  try {
    const body = cleanText(req.body?.body, 2000);
    if (!body) return res.status(400).json({ error: "Write a message first." });
    const application = (await db.query("SELECT a.*, j.title, j.employer_id, p.contact_email FROM applications a JOIN jobs j ON j.id=a.jobid LEFT JOIN employer_profiles p ON p.user_id=j.employer_id WHERE a.id=$1", [req.params.id])).rows[0];
    if (!application) return res.status(404).json({ error: "Application not found." });
    const isEmployerOwner = req.user.role === "employer" && application.employer_id === req.user.id;
    const isCandidateOwner = req.user.role === "user" && (application.candidate_user_id === req.user.id || (!application.candidate_user_id && application.email === req.user.email));
    if (!isEmployerOwner && !isCandidateOwner) return res.status(403).json({ error: "You cannot message in this application." });
    const senderRole = isEmployerOwner ? "employer" : "candidate";
    const message = (await db.query("INSERT INTO application_messages (application_id,sender_user_id,sender_role,body) VALUES ($1,$2,$3,$4) RETURNING *", [application.id, req.user.id, senderRole, body])).rows[0];
    res.status(201).json(message);
    const recipient = isEmployerOwner ? application.email : application.contact_email;
    if (recipient) resend.emails.send({ from: "Marketlence Jobs <care@marketlence.com>", to: recipient, subject: `Message about ${application.title}`, html: `<p>${body.replace(/\n/g, "<br/>")}</p><p>Sign in to Marketlence Jobs to reply securely.</p>` }).catch((error) => console.error("Application message email failed:", error.message));
  } catch (error) { console.error("Application message failed:", error.message); res.status(500).json({ error: "Could not send message." }); }
});

app.post("/api/employer/applications/:id/documents/request", verifyToken, isEmployer, async (req, res) => {
  try {
    const application = await getEmployerApplication(req.params.id, req.user.id);
    const documentName = cleanText(req.body?.documentName, 120);
    const note = cleanText(req.body?.note, 1000) || null;
    if (!application || !documentName) return res.status(400).json({ error: "Choose an application and document name." });
    const request = (await db.query("INSERT INTO application_document_requests (application_id,requested_by_user_id,document_name,note) VALUES ($1,$2,$3,$4) RETURNING *", [application.id, req.user.id, documentName, note])).rows[0];
    res.status(201).json(request);
    resend.emails.send({ from: "Marketlence Jobs <care@marketlence.com>", to: application.email, subject: `Document requested for ${application.title}`, html: `<p>Hello ${cleanText(application.name, 120) || "there"},</p><p>The employer has requested: <b>${documentName}</b>.</p>${note ? `<p>${note}</p>` : ""}<p>Sign in to your Marketlence Jobs dashboard to upload it securely.</p>` }).catch((error) => console.error("Document request email failed:", error.message));
  } catch (error) { console.error("Document request failed:", error.message); res.status(500).json({ error: "Could not request document." }); }
});

app.post("/api/applications/:id/documents/:requestId", verifyToken, upload.single("document"), async (req, res) => {
  try {
    if (req.user.role !== "user" || !req.file) return res.status(400).json({ error: "Choose a document to upload." });
    const application = (await db.query("SELECT * FROM applications WHERE id=$1 AND (candidate_user_id=$2 OR (candidate_user_id IS NULL AND email=$3))", [req.params.id, req.user.id, req.user.email])).rows[0];
    if (!application) return res.status(403).json({ error: "You cannot upload documents for this application." });
    const request = (await db.query("UPDATE application_document_requests SET status='uploaded', file_url=$1, uploaded_at=NOW() WHERE id=$2 AND application_id=$3 AND status='requested' RETURNING *", [req.file.path, req.params.requestId, application.id])).rows[0];
    if (!request) return res.status(404).json({ error: "Document request not found or already completed." });
    res.json({ message: "Document uploaded.", request });
  } catch (error) { console.error("Candidate document upload failed:", error.message); res.status(500).json({ error: "Could not upload document." }); }
});

app.post("/api/applications/:id/resume", verifyToken, upload.single("resume"), async (req, res) => {
  try {
    if (req.user.role !== "user" || !req.file) return res.status(400).json({ error: "Choose your resume PDF to upload." });
    if (req.file.mimetype !== "application/pdf" && !String(req.file.originalname || "").toLowerCase().endsWith(".pdf")) return res.status(400).json({ error: "Please upload your resume as a PDF." });
    const application = (await db.query("SELECT a.id,a.status,a.name,a.jobid,j.title,j.employer_id FROM applications a JOIN jobs j ON j.id=a.jobid WHERE a.id=$1 AND (a.candidate_user_id=$2 OR (a.candidate_user_id IS NULL AND a.email=$3))", [req.params.id, req.user.id, req.user.email])).rows[0];
    if (!application) return res.status(403).json({ error: "You cannot update this application." });
    const result = await db.query("UPDATE applications SET resume=$1, updated_at=NOW() WHERE id=$2 RETURNING id,resume,updated_at", [req.file.path, application.id]);
    await db.query("INSERT INTO application_status_history (application_id,status,note,changed_by_user_id) VALUES ($1,$2,'Candidate uploaded an updated resume.', $3)", [application.id, application.status || "Applied", req.user.id]);
    if (application.employer_id) {
      await db.query("INSERT INTO employer_notifications (employer_id,job_id,notification_type,title,message,action_url) VALUES ($1,$2,'resume_updated',$3,$4,$5) ON CONFLICT (employer_id,job_id,notification_type) DO UPDATE SET title=EXCLUDED.title,message=EXCLUDED.message,action_url=EXCLUDED.action_url,read_at=NULL,created_at=NOW()", [application.employer_id, application.jobid, "Candidate updated a resume", `${cleanText(application.name, 120) || "A candidate"} updated their resume for ${cleanText(application.title, 200)}.`, "/employer/applications"]);
      const employer = (await db.query("SELECT email FROM users WHERE id=$1 AND role='employer'", [application.employer_id])).rows[0];
      if (employer?.email) resend.emails.send({ from: "Marketlence Jobs <care@marketlence.com>", to: employer.email, subject: `Updated resume: ${application.title}`, html: `<p>${escapeEmailHtml(application.name || "A candidate")} uploaded an updated resume for <b>${escapeEmailHtml(application.title)}</b>.</p><p>Open Hiring Command Centre to review the latest file.</p>` }).catch((error) => console.error("Updated resume email failed:", error.message));
    }
    res.json({ message: "Your updated resume is now available to the employer.", application: result.rows[0] });
  } catch (error) { console.error("Candidate resume update failed:", error.message); res.status(500).json({ error: "Could not update your resume." }); }
});
app.put("/api/employer/profile", verifyToken, isEmployer, async (req, res) => {
  const fields = ["company_name", "website", "industry", "company_size", "description", "address", "city", "state", "logo_url", "contact_email", "mobile", "company_type"];
  const values = fields.map((key) => cleanText(req.body[key], key === "description" ? 3000 : 300));
  if (values[1] && !/^https:\/\//i.test(values[1])) return res.status(400).json({ error: "Website must start with https://" });
  await db.query(`UPDATE employer_profiles SET (${fields.join(",")}) = (${fields.map((_, index) => `$${index + 1}`).join(",")}), updated_at = NOW() WHERE user_id = $${fields.length + 1}`, [...values, req.user.id]);
  res.json({ message: "Employer profile updated" });
});
const hrEmployeeStatuses = new Set(["Active", "On leave", "Inactive"]);
const hrLeaveStatuses = new Set(["Pending", "Approved", "Rejected", "Cancelled"]);
const hrTaskStatuses = new Set(["To do", "In progress", "Blocked", "Done"]);
const hrTaskPriorities = new Set(["Low", "Medium", "High", "Urgent"]);
const isHrDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(String(value || ""));

app.get("/api/employer/hr/overview", verifyToken, isEmployer, async (req, res) => {
  const [employees, leaves, documents] = await Promise.all([
    db.query("SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE employment_status='Active')::int AS active FROM hr_employees WHERE employer_id=$1", [req.user.id]),
    db.query("SELECT COUNT(*) FILTER (WHERE status='Pending')::int AS pending, COUNT(*) FILTER (WHERE status='Approved' AND start_date <= CURRENT_DATE AND end_date >= CURRENT_DATE)::int AS on_leave FROM hr_leave_requests WHERE employer_id=$1", [req.user.id]),
    db.query("SELECT COUNT(*) FILTER (WHERE expiry_date IS NOT NULL AND expiry_date <= CURRENT_DATE + INTERVAL '30 days')::int AS expiring FROM hr_employee_documents WHERE employer_id=$1", [req.user.id]),
  ]);
  res.json({ employees: employees.rows[0], leave: leaves.rows[0], documents: documents.rows[0] });
});
app.get("/api/employer/hr/employees", verifyToken, isEmployer, async (req, res) => {
  const result = await db.query("SELECT e.*, a.invited_at, a.last_login_at FROM hr_employees e LEFT JOIN hr_employee_accounts a ON a.employee_id=e.id WHERE e.employer_id=$1 ORDER BY e.employment_status='Active' DESC, e.full_name ASC", [req.user.id]);
  res.json(result.rows);
});
app.post("/api/employer/hr/employees", verifyToken, isEmployer, async (req, res) => {
  const body = req.body || {};
  const fullName = cleanText(body.fullName, 180);
  const email = String(body.workEmail || "").toLowerCase().trim();
  if (!fullName) return res.status(400).json({ error: "Employee name is required." });
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: "Enter a valid work email." });
  if (body.joiningDate && !isHrDate(body.joiningDate)) return res.status(400).json({ error: "Use a valid joining date." });
  try {
    const result = await db.query("INSERT INTO hr_employees (employer_id,full_name,work_email,mobile,department,job_title,employment_type,employment_status,joining_date,manager_name,notes) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *", [req.user.id, fullName, email || null, cleanText(body.mobile,40) || null, cleanText(body.department,120) || null, cleanText(body.jobTitle,160) || null, cleanText(body.employmentType,80) || "Full-time", hrEmployeeStatuses.has(body.employmentStatus) ? body.employmentStatus : "Active", body.joiningDate || null, cleanText(body.managerName,180) || null, cleanText(body.notes,3000) || null]);
    await ensureEmployeeLeaveBalances(req.user.id, result.rows[0].id);
    res.status(201).json(result.rows[0]);
  } catch (error) { if (error.code === "23505") return res.status(409).json({ error: "An employee with this work email already exists." }); res.status(500).json({ error: "Could not add employee." }); }
});
app.patch("/api/employer/hr/employees/:id", verifyToken, isEmployer, async (req, res) => {
  const body = req.body || {};
  const fullName = cleanText(body.fullName, 180);
  if (!fullName) return res.status(400).json({ error: "Employee name is required." });
  const email = String(body.workEmail || "").toLowerCase().trim();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: "Enter a valid work email." });
  if (body.joiningDate && !isHrDate(body.joiningDate)) return res.status(400).json({ error: "Use a valid joining date." });
  try {
    const result = await db.query("UPDATE hr_employees SET full_name=$1,work_email=$2,mobile=$3,department=$4,job_title=$5,employment_type=$6,employment_status=$7,joining_date=$8,manager_name=$9,notes=$10,updated_at=NOW() WHERE id=$11 AND employer_id=$12 RETURNING *", [fullName, email || null, cleanText(body.mobile,40) || null, cleanText(body.department,120) || null, cleanText(body.jobTitle,160) || null, cleanText(body.employmentType,80) || "Full-time", hrEmployeeStatuses.has(body.employmentStatus) ? body.employmentStatus : "Active", body.joiningDate || null, cleanText(body.managerName,180) || null, cleanText(body.notes,3000) || null, req.params.id, req.user.id]);
    if (!result.rows.length) return res.status(404).json({ error: "Employee not found." });
    res.json(result.rows[0]);
  } catch (error) { if (error.code === "23505") return res.status(409).json({ error: "An employee with this work email already exists." }); res.status(500).json({ error: "Could not update employee." }); }
});
app.get("/api/employer/hr/leave-requests", verifyToken, isEmployer, async (req, res) => {
  const result = await db.query("SELECT l.*, e.full_name, e.department FROM hr_leave_requests l JOIN hr_employees e ON e.id=l.employee_id AND e.employer_id=l.employer_id WHERE l.employer_id=$1 ORDER BY CASE WHEN l.status='Pending' THEN 0 ELSE 1 END, l.created_at DESC", [req.user.id]);
  res.json(result.rows);
});
app.post("/api/employer/hr/leave-requests", verifyToken, isEmployer, async (req, res) => {
  const body = req.body || {};
  if (!body.employeeId || !cleanText(body.leaveType,80) || !isHrDate(body.startDate) || !isHrDate(body.endDate) || String(body.endDate) < String(body.startDate)) return res.status(400).json({ error: "Choose an employee, leave type, and valid leave dates." });
  const employee = (await db.query("SELECT id FROM hr_employees WHERE id=$1 AND employer_id=$2", [body.employeeId, req.user.id])).rows[0];
  if (!employee) return res.status(404).json({ error: "Employee not found." });
  const result = await db.query("INSERT INTO hr_leave_requests (employer_id,employee_id,leave_type,start_date,end_date,reason) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *", [req.user.id, employee.id, cleanText(body.leaveType,80), body.startDate, body.endDate, cleanText(body.reason,2000) || null]);
  res.status(201).json(result.rows[0]);
});
app.patch("/api/employer/hr/leave-requests/:id", verifyToken, isEmployer, async (req, res) => {
  const status = cleanText(req.body?.status,40);
  if (!hrLeaveStatuses.has(status)) return res.status(400).json({ error: "Choose a valid leave status." });
  const result = await db.query("UPDATE hr_leave_requests SET status=$1,manager_note=$2,reviewed_at=NOW() WHERE id=$3 AND employer_id=$4 RETURNING *", [status, cleanText(req.body?.managerNote,2000) || null, req.params.id, req.user.id]);
  if (!result.rows.length) return res.status(404).json({ error: "Leave request not found." });
  res.json(result.rows[0]);
});
app.get("/api/employer/hr/documents", verifyToken, isEmployer, async (req, res) => {
  const result = await db.query("SELECT d.*, e.full_name, e.department FROM hr_employee_documents d JOIN hr_employees e ON e.id=d.employee_id AND e.employer_id=d.employer_id WHERE d.employer_id=$1 ORDER BY d.expiry_date ASC NULLS LAST, d.created_at DESC", [req.user.id]);
  res.json(result.rows);
});
app.post("/api/employer/hr/documents", verifyToken, isEmployer, async (req, res) => {
  const body = req.body || {};
  if (!body.employeeId || !cleanText(body.documentName,180)) return res.status(400).json({ error: "Choose an employee and document name." });
  if (body.expiryDate && !isHrDate(body.expiryDate)) return res.status(400).json({ error: "Use a valid expiry date." });
  const fileUrl = cleanText(body.fileUrl,1000);
  if (fileUrl && !/^https:\/\//i.test(fileUrl)) return res.status(400).json({ error: "Document link must start with https://" });
  const employee = (await db.query("SELECT id FROM hr_employees WHERE id=$1 AND employer_id=$2", [body.employeeId, req.user.id])).rows[0];
  if (!employee) return res.status(404).json({ error: "Employee not found." });
  const result = await db.query("INSERT INTO hr_employee_documents (employer_id,employee_id,document_name,document_type,file_url,expiry_date,status) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *", [req.user.id, employee.id, cleanText(body.documentName,180), cleanText(body.documentType,100) || null, fileUrl || null, body.expiryDate || null, cleanText(body.status,50) || "Current"]);
  res.status(201).json(result.rows[0]);
});
app.get("/api/employer/hr/document-requests", verifyToken, isEmployer, async (req, res) => {
  const result = await db.query("SELECT r.*, e.full_name, e.department FROM hr_document_requests r JOIN hr_employees e ON e.id=r.employee_id AND e.employer_id=r.employer_id WHERE r.employer_id=$1 ORDER BY CASE WHEN r.status='Requested' THEN 0 ELSE 1 END, r.created_at DESC", [req.user.id]);
  res.json(result.rows);
});
app.post("/api/employer/hr/document-requests", verifyToken, isEmployer, async (req, res) => {
  const body = req.body || {}; const documentName = cleanText(body.documentName, 180);
  if (!Number(body.employeeId) || !documentName) return res.status(400).json({ error: "Choose an employee and document name." });
  const employee = (await db.query("SELECT id FROM hr_employees WHERE id=$1 AND employer_id=$2", [body.employeeId, req.user.id])).rows[0];
  if (!employee) return res.status(404).json({ error: "Employee not found." });
  const result = await db.query("INSERT INTO hr_document_requests (employer_id,employee_id,document_name,document_type,note,due_date) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *", [req.user.id, employee.id, documentName, cleanText(body.documentType,100) || null, cleanText(body.note,2000) || null, body.dueDate || null]);
  res.status(201).json(result.rows[0]);
});

const defaultLeaveBalances = [["Casual leave", 12], ["Sick leave", 10], ["Annual leave", 18]];
async function ensureEmployeeLeaveBalances(employerId, employeeId) {
  await Promise.all(defaultLeaveBalances.map(([leaveType, allocated]) => db.query("INSERT INTO hr_leave_balances (employer_id,employee_id,leave_type,allocated) VALUES ($1,$2,$3,$4) ON CONFLICT (employer_id,employee_id,leave_type) DO NOTHING", [employerId, employeeId, leaveType, allocated])));
}
function hrEmployeePortalUrl() { return "https://jobs.marketlence.com/employee/login"; }
function employeeEmailHtml(employee, password) { return `<div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;color:#172033"><h1 style="color:#5046d8">MarketLence People</h1><h2>You are invited to your employee portal</h2><p>Hi ${escapeEmailHtml(employee.full_name)},</p><p>Your employer has invited you to manage your attendance, leave, and work updates securely.</p><p><b>Email:</b> ${escapeEmailHtml(employee.work_email)}<br/><b>Temporary password:</b> ${escapeEmailHtml(password)}</p><p><a href="${hrEmployeePortalUrl()}" style="display:inline-block;background:#5046d8;color:#fff;padding:12px 18px;border-radius:8px;text-decoration:none;font-weight:bold">Open employee portal</a></p><p style="font-size:12px;color:#64748b">Please change this temporary password after your first sign in.</p></div>`; }
async function sendEmployeePortalInvite(employee) {
  if (!employee?.work_email) throw new Error("Add the employee's work email before sending an invite.");
  if (!process.env.RESEND_API_KEY) throw new Error("Email sending is not configured yet.");
  const temporaryPassword = crypto.randomBytes(6).toString("base64url");
  await db.query("INSERT INTO hr_employee_accounts (employee_id,password_hash,invited_at) VALUES ($1,$2,NOW()) ON CONFLICT (employee_id) DO UPDATE SET password_hash=EXCLUDED.password_hash, invited_at=NOW()", [employee.id, await bcrypt.hash(temporaryPassword, 10)]);
  await resend.emails.send({ from: "Marketlence Jobs <care@marketlence.com>", to: employee.work_email, subject: "Your MarketLence People portal invite", html: employeeEmailHtml(employee, temporaryPassword) });
  return employee.work_email;
}

app.post("/api/employer/hr/employees/:id/invite", verifyToken, isEmployer, async (req, res) => {
  const employee = (await db.query("SELECT * FROM hr_employees WHERE id=$1 AND employer_id=$2", [req.params.id, req.user.id])).rows[0];
  if (!employee) return res.status(404).json({ error: "Employee not found." });
  try {
    const email = await sendEmployeePortalInvite(employee);
    res.json({ message: `Invite sent to ${email}.` });
  } catch (error) { console.error("Employee invite failed:", error.message); res.status(502).json({ error: "Could not send the employee invite." }); }
});

app.get("/api/employer/hr/shifts", verifyToken, isEmployer, async (req, res) => {
  res.json((await db.query("SELECT s.*, COUNT(e.id)::int AS assignment_count FROM hr_shifts s LEFT JOIN hr_employees e ON e.default_shift_id=s.id AND e.employer_id=s.employer_id WHERE s.employer_id=$1 GROUP BY s.id ORDER BY s.name", [req.user.id])).rows);
});
app.post("/api/employer/hr/shifts", verifyToken, isEmployer, async (req, res) => {
  const body = req.body || {}; const name = cleanText(body.name, 100); const days = Array.isArray(body.workDays) ? body.workDays.filter((day) => ["Mon","Tue","Wed","Thu","Fri","Sat","Sun"].includes(day)) : [];
  if (!name || !/^\d{2}:\d{2}$/.test(String(body.startTime || "")) || !/^\d{2}:\d{2}$/.test(String(body.endTime || "")) || body.startTime === body.endTime || !days.length) return res.status(400).json({ error: "Enter a shift name, different start and end times, and at least one workday." });
  const result = await db.query("INSERT INTO hr_shifts (employer_id,name,start_time,end_time,work_days) VALUES ($1,$2,$3,$4,$5) RETURNING *", [req.user.id, name, body.startTime, body.endTime, JSON.stringify(days)]);
  res.status(201).json(result.rows[0]);
});
app.patch("/api/employer/hr/shifts/:id", verifyToken, isEmployer, async (req, res) => {
  const body = req.body || {}; const name = cleanText(body.name, 100); const days = Array.isArray(body.workDays) ? body.workDays.filter((day) => ["Mon","Tue","Wed","Thu","Fri","Sat","Sun"].includes(day)) : [];
  if (!name || !/^\d{2}:\d{2}$/.test(String(body.startTime || "")) || !/^\d{2}:\d{2}$/.test(String(body.endTime || "")) || body.startTime === body.endTime || !days.length) return res.status(400).json({ error: "Enter a shift name, different start and end times, and at least one workday." });
  const result = await db.query("UPDATE hr_shifts SET name=$1,start_time=$2,end_time=$3,work_days=$4 WHERE id=$5 AND employer_id=$6 RETURNING *", [name, body.startTime, body.endTime, JSON.stringify(days), req.params.id, req.user.id]);
  if (!result.rows.length) return res.status(404).json({ error: "Shift not found." });
  res.json(result.rows[0]);
});
app.delete("/api/employer/hr/shifts/:id", verifyToken, isEmployer, async (req, res) => {
  const assigned = Number((await db.query("SELECT COUNT(*)::int AS count FROM hr_employees WHERE employer_id=$1 AND default_shift_id=$2", [req.user.id, req.params.id])).rows[0]?.count || 0);
  if (assigned) return res.status(409).json({ error: `Reassign ${assigned} employee${assigned === 1 ? "" : "s"} before deleting this shift.` });
  const result = await db.query("DELETE FROM hr_shifts WHERE id=$1 AND employer_id=$2 RETURNING id", [req.params.id, req.user.id]);
  if (!result.rows.length) return res.status(404).json({ error: "Shift not found." });
  res.json({ message: "Shift removed." });
});
app.patch("/api/employer/hr/employees/:id/default-shift", verifyToken, isEmployer, async (req, res) => {
  const shiftId = Number(req.body?.shiftId) || null;
  if (shiftId && !(await db.query("SELECT id FROM hr_shifts WHERE id=$1 AND employer_id=$2", [shiftId, req.user.id])).rows.length) return res.status(400).json({ error: "Choose a valid company shift." });
  const result = await db.query("UPDATE hr_employees SET default_shift_id=$1, updated_at=NOW() WHERE id=$2 AND employer_id=$3 RETURNING id, default_shift_id", [shiftId, req.params.id, req.user.id]);
  if (!result.rows.length) return res.status(404).json({ error: "Employee not found." });
  res.json(result.rows[0]);
});
app.get("/api/employer/hr/attendance", verifyToken, isEmployer, async (req, res) => {
  const result = await db.query("SELECT a.*, e.full_name, e.department, s.name AS shift_name FROM hr_attendance a JOIN hr_employees e ON e.id=a.employee_id LEFT JOIN hr_shifts s ON s.id=a.shift_id WHERE a.employer_id=$1 AND a.work_date >= CURRENT_DATE - INTERVAL '31 days' ORDER BY a.work_date DESC, e.full_name", [req.user.id]); res.json(result.rows);
});
app.get("/api/employer/hr/leave-balances/:employeeId", verifyToken, isEmployer, async (req, res) => {
  const employee = (await db.query("SELECT id FROM hr_employees WHERE id=$1 AND employer_id=$2", [req.params.employeeId, req.user.id])).rows[0];
  if (!employee) return res.status(404).json({ error: "Employee not found." });
  await ensureEmployeeLeaveBalances(req.user.id, employee.id);
  const result = await db.query("SELECT b.leave_type,b.allocated,COALESCE(SUM(CASE WHEN l.status='Approved' AND EXTRACT(YEAR FROM l.start_date)=EXTRACT(YEAR FROM CURRENT_DATE) THEN (l.end_date-l.start_date+1) ELSE 0 END),0)::int AS used FROM hr_leave_balances b LEFT JOIN hr_leave_requests l ON l.employee_id=b.employee_id AND l.leave_type=b.leave_type WHERE b.employer_id=$1 AND b.employee_id=$2 GROUP BY b.id,b.leave_type,b.allocated ORDER BY b.leave_type", [req.user.id, employee.id]);
  res.json(result.rows);
});
app.put("/api/employer/hr/leave-balances/:employeeId", verifyToken, isEmployer, async (req, res) => {
  const employee = (await db.query("SELECT id FROM hr_employees WHERE id=$1 AND employer_id=$2", [req.params.employeeId, req.user.id])).rows[0]; if (!employee) return res.status(404).json({ error: "Employee not found." });
  const balances = (Array.isArray(req.body?.balances) ? req.body.balances : []).slice(0, 8).map((item) => ({ leaveType: cleanText(item.leaveType,80), allocated: Number(item.allocated) })).filter((item) => item.leaveType && Number.isFinite(item.allocated) && item.allocated >= 0 && item.allocated <= 365);
  if (!balances.length) return res.status(400).json({ error: "Add at least one valid leave balance between 0 and 365 days." });
  if (new Set(balances.map((item) => item.leaveType.toLowerCase())).size !== balances.length) return res.status(400).json({ error: "Leave types must be unique." });
  await Promise.all(balances.map((item) => db.query("INSERT INTO hr_leave_balances (employer_id,employee_id,leave_type,allocated) VALUES ($1,$2,$3,$4) ON CONFLICT (employer_id,employee_id,leave_type) DO UPDATE SET allocated=EXCLUDED.allocated", [req.user.id, employee.id, item.leaveType, item.allocated])));
  res.json({ message: "Leave balances updated." });
});
app.post("/api/employer/hr/communications", verifyToken, isEmployer, async (req, res) => {
  const body = req.body || {}; const channel = body.channel === "whatsapp" ? "whatsapp" : "email"; const message = cleanText(body.message, 3000); const subject = cleanText(body.subject, 180) || "A message from your employer";
  const ids = Array.isArray(body.employeeIds) ? body.employeeIds.map(Number).filter(Number.isInteger) : [];
  const employees = (await db.query(`SELECT * FROM hr_employees WHERE employer_id=$1 ${ids.length ? "AND id = ANY($2::int[])" : "AND employment_status='Active'"}`, ids.length ? [req.user.id, ids] : [req.user.id])).rows;
  if (!message || !employees.length) return res.status(400).json({ error: "Choose at least one employee and write a message." });
  const results = await Promise.all(employees.map(async (employee) => {
    let status = "queued"; let providerMessageId = null;
    try {
      if (channel === "email") {
        if (!employee.work_email) throw new Error("No email");
        const response = await resend.emails.send({ from: "Marketlence Jobs <care@marketlence.com>", to: employee.work_email, subject, html: `<div style="font-family:Arial,sans-serif"><h2>${escapeEmailHtml(subject)}</h2><p>Hi ${escapeEmailHtml(employee.full_name)},</p><p>${escapeEmailHtml(message).replace(/\n/g,"<br/>")}</p></div>` }); providerMessageId = response.data?.id || null; status = "sent";
      } else {
        if (!process.env.TWILIO_ACCOUNT_SID || !process.env.TWILIO_AUTH_TOKEN || !process.env.TWILIO_WHATSAPP_FROM || !employee.mobile) throw new Error("WhatsApp not configured");
        const params = new URLSearchParams({ From: process.env.TWILIO_WHATSAPP_FROM, To: `whatsapp:${employee.mobile.replace(/[^+\d]/g, "")}`, Body: `${subject}\n\n${message}` });
        const response = await axios.post(`https://api.twilio.com/2010-04-01/Accounts/${process.env.TWILIO_ACCOUNT_SID}/Messages.json`, params, { auth: { username: process.env.TWILIO_ACCOUNT_SID, password: process.env.TWILIO_AUTH_TOKEN }, headers: { "Content-Type": "application/x-www-form-urlencoded" } }); providerMessageId = response.data?.sid || null; status = "sent";
      }
    } catch { status = channel === "whatsapp" ? "needs_whatsapp_setup" : "missing_contact"; }
    await db.query("INSERT INTO hr_communications (employer_id,employee_id,audience,channel,subject,message,delivery_status,provider_message_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)", [req.user.id, employee.id, ids.length ? "selected" : "all_active", channel, subject, message, status, providerMessageId]); return status;
  }));
  res.json({ message: `${results.filter((status) => status === "sent").length} message(s) sent.`, statuses: results });
});

app.get("/api/employer/hr/tasks", verifyToken, isEmployer, async (req, res) => {
  try {
    const result = await db.query("SELECT t.*, e.full_name AS employee_name, e.department AS employee_department FROM hr_employee_tasks t LEFT JOIN hr_employees e ON e.id=t.employee_id AND e.employer_id=t.employer_id WHERE t.employer_id=$1 ORDER BY CASE WHEN t.status='Done' THEN 1 ELSE 0 END, t.due_date ASC NULLS LAST, t.created_at DESC", [req.user.id]);
    res.json(result.rows);
  } catch (error) { console.error("Employer HR task load failed:", error.message); res.status(500).json({ error: "Could not load work tracker." }); }
});
app.post("/api/employer/hr/tasks", verifyToken, isEmployer, async (req, res) => {
  const body = req.body || {}; const title = cleanText(body.title, 240); const employeeId = Number(body.employeeId) || null;
  if (!title) return res.status(400).json({ error: "Task title is required." });
  if (employeeId && !(await db.query("SELECT id FROM hr_employees WHERE id=$1 AND employer_id=$2", [employeeId, req.user.id])).rows.length) return res.status(404).json({ error: "Assigned employee was not found." });
  try {
    const result = await db.query("INSERT INTO hr_employee_tasks (employer_id,employee_id,title,description,status,priority,due_date) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *", [req.user.id, employeeId, title, cleanText(body.description,4000) || null, hrTaskStatuses.has(body.status) ? body.status : "To do", hrTaskPriorities.has(body.priority) ? body.priority : "Medium", body.dueDate || null]);
    res.status(201).json(result.rows[0]);
  } catch (error) { console.error("Employer HR task creation failed:", error.message); res.status(500).json({ error: "Could not create task." }); }
});
app.patch("/api/employer/hr/tasks/:id", verifyToken, isEmployer, async (req, res) => {
  const body = req.body || {}; const task = (await db.query("SELECT * FROM hr_employee_tasks WHERE id=$1 AND employer_id=$2", [req.params.id, req.user.id])).rows[0];
  if (!task) return res.status(404).json({ error: "Task not found." });
  const result = await db.query("UPDATE hr_employee_tasks SET status=$1, priority=$2, due_date=$3, updated_at=NOW() WHERE id=$4 AND employer_id=$5 RETURNING *", [hrTaskStatuses.has(body.status) ? body.status : task.status, hrTaskPriorities.has(body.priority) ? body.priority : task.priority, body.dueDate || null, task.id, req.user.id]);
  res.json(result.rows[0]);
});

app.post("/api/employee/login", async (req, res) => {
  const email = String(req.body?.email || "").toLowerCase().trim(); const password = String(req.body?.password || "");
  const employee = (await db.query("SELECT e.*, a.password_hash FROM hr_employees e JOIN hr_employee_accounts a ON a.employee_id=e.id WHERE LOWER(e.work_email)=LOWER($1) AND e.employment_status='Active'", [email])).rows[0];
  if (!employee || !(await bcrypt.compare(password, employee.password_hash))) return res.status(401).json({ error: "Invalid employee portal email or password." });
  await db.query("UPDATE hr_employee_accounts SET last_login_at=NOW() WHERE employee_id=$1", [employee.id]);
  const token = jwt.sign({ role: "hr_employee", employeeId: employee.id, employerId: employee.employer_id, email: employee.work_email }, process.env.JWT_SECRET, { expiresIn: "7d" });
  res.json({ token, employee: { id: employee.id, fullName: employee.full_name } });
});
app.get("/api/employee/portal", verifyToken, isHrEmployee, async (req, res) => {
  await ensureEmployeeLeaveBalances(req.user.employerId, req.user.employeeId);
  const [employee, shifts, attendance, leaves, balances, documents, announcements, documentRequests, tasks] = await Promise.all([
    db.query("SELECT e.*, p.company_name, s.name AS default_shift_name, s.start_time AS default_shift_start, s.end_time AS default_shift_end FROM hr_employees e LEFT JOIN employer_profiles p ON p.user_id=e.employer_id LEFT JOIN hr_shifts s ON s.id=e.default_shift_id WHERE e.id=$1 AND e.employer_id=$2", [req.user.employeeId, req.user.employerId]),
    db.query("SELECT * FROM hr_shifts WHERE employer_id=$1 ORDER BY name", [req.user.employerId]),
    db.query("SELECT a.*, s.name AS shift_name FROM hr_attendance a LEFT JOIN hr_shifts s ON s.id=a.shift_id WHERE a.employee_id=$1 AND a.work_date >= date_trunc('month', CURRENT_DATE) - INTERVAL '7 days' ORDER BY a.work_date DESC", [req.user.employeeId]),
    db.query("SELECT * FROM hr_leave_requests WHERE employee_id=$1 ORDER BY start_date DESC", [req.user.employeeId]),
    db.query("SELECT b.leave_type,b.allocated,COALESCE(SUM(CASE WHEN l.status='Approved' THEN (l.end_date-l.start_date+1) ELSE 0 END),0)::int AS used FROM hr_leave_balances b LEFT JOIN hr_leave_requests l ON l.employee_id=b.employee_id AND l.leave_type=b.leave_type AND EXTRACT(YEAR FROM l.start_date)=EXTRACT(YEAR FROM CURRENT_DATE) WHERE b.employee_id=$1 GROUP BY b.id,b.leave_type,b.allocated", [req.user.employeeId]),
    db.query("SELECT id,document_name,document_type,file_url,expiry_date,status,created_at FROM hr_employee_documents WHERE employee_id=$1 AND employer_id=$2 ORDER BY expiry_date ASC NULLS LAST, created_at DESC", [req.user.employeeId, req.user.employerId]),
    db.query("SELECT id,channel,subject,message,delivery_status,created_at FROM hr_communications WHERE employee_id=$1 AND employer_id=$2 ORDER BY created_at DESC LIMIT 12", [req.user.employeeId, req.user.employerId]),
    db.query("SELECT id,document_name,document_type,note,due_date,status,created_at FROM hr_document_requests WHERE employee_id=$1 AND employer_id=$2 ORDER BY CASE WHEN status='Requested' THEN 0 ELSE 1 END, created_at DESC", [req.user.employeeId, req.user.employerId]),
    db.query("SELECT id,title,description,status,priority,due_date,created_at FROM hr_employee_tasks WHERE employee_id=$1 AND employer_id=$2 ORDER BY CASE WHEN status='Done' THEN 1 ELSE 0 END, due_date ASC NULLS LAST, created_at DESC", [req.user.employeeId, req.user.employerId]),
  ]);
  res.json({ employee: employee.rows[0], shifts: shifts.rows, attendance: attendance.rows, leaves: leaves.rows, balances: balances.rows, documents: documents.rows, announcements: announcements.rows, documentRequests: documentRequests.rows, tasks: tasks.rows });
});

app.patch("/api/employee/tasks/:id", verifyToken, isHrEmployee, async (req, res) => {
  const status = String(req.body?.status || "");
  if (!["To do", "In progress", "Done"].includes(status)) return res.status(400).json({ error: "Choose a valid task status." });
  const result = await db.query("UPDATE hr_employee_tasks SET status=$1, updated_at=NOW() WHERE id=$2 AND employee_id=$3 AND employer_id=$4 RETURNING *", [status, req.params.id, req.user.employeeId, req.user.employerId]);
  if (!result.rows.length) return res.status(404).json({ error: "Task not found." });
  res.json(result.rows[0]);
});

app.post("/api/employee/change-password", verifyToken, isHrEmployee, async (req, res) => {
  const password = String(req.body?.password || "");
  if (password.length < 10) return res.status(400).json({ error: "Use a password with at least 10 characters." });
  const result = await db.query("UPDATE hr_employee_accounts SET password_hash=$1 WHERE employee_id=$2 RETURNING employee_id", [await bcrypt.hash(password, 12), req.user.employeeId]);
  if (!result.rows.length) return res.status(404).json({ error: "Employee portal account not found." });
  res.json({ message: "Your employee portal password has been updated." });
});
app.post("/api/employee/document-requests/:id/upload", verifyToken, isHrEmployee, upload.single("document"), async (req, res) => {
  if (!req.file?.path) return res.status(400).json({ error: "Choose a document to upload." });
  const request = (await db.query("UPDATE hr_document_requests SET status='Uploaded', file_url=$1, uploaded_at=NOW() WHERE id=$2 AND employee_id=$3 AND employer_id=$4 AND status='Requested' RETURNING *", [req.file.path, req.params.id, req.user.employeeId, req.user.employerId])).rows[0];
  if (!request) return res.status(404).json({ error: "Document request not found or already completed." });
  await db.query("INSERT INTO hr_employee_documents (employer_id,employee_id,document_name,document_type,file_url,status) VALUES ($1,$2,$3,$4,$5,'Current')", [req.user.employerId, req.user.employeeId, request.document_name, request.document_type, req.file.path]);
  res.json({ message: "Document uploaded securely.", request });
});
app.post("/api/employee/attendance/check-in", verifyToken, isHrEmployee, async (req, res) => {
  let shiftId = Number(req.body?.shiftId) || null;
  if (!shiftId) shiftId = (await db.query("SELECT default_shift_id FROM hr_employees WHERE id=$1 AND employer_id=$2", [req.user.employeeId, req.user.employerId])).rows[0]?.default_shift_id || null;
  if (shiftId && !(await db.query("SELECT id FROM hr_shifts WHERE id=$1 AND employer_id=$2", [shiftId, req.user.employerId])).rows.length) return res.status(400).json({ error: "Choose a valid shift." });
  const result = await db.query("INSERT INTO hr_attendance (employer_id,employee_id,shift_id,work_date,check_in,status) VALUES ($1,$2,$3,CURRENT_DATE,NOW(),'Present') ON CONFLICT (employee_id,work_date) DO UPDATE SET check_in=COALESCE(hr_attendance.check_in,NOW()),shift_id=COALESCE(hr_attendance.shift_id,EXCLUDED.shift_id) RETURNING *", [req.user.employerId, req.user.employeeId, shiftId]); res.json(result.rows[0]);
});
app.post("/api/employee/attendance/check-out", verifyToken, isHrEmployee, async (req, res) => {
  const result = await db.query("UPDATE hr_attendance SET check_out=NOW() WHERE employee_id=$1 AND work_date=CURRENT_DATE RETURNING *", [req.user.employeeId]); if (!result.rows.length) return res.status(400).json({ error: "Check in before checking out." }); res.json(result.rows[0]);
});
app.post("/api/employee/leave-requests", verifyToken, isHrEmployee, async (req, res) => {
  const body = req.body || {}; if (!cleanText(body.leaveType,80) || !isHrDate(body.startDate) || !isHrDate(body.endDate) || String(body.endDate) < String(body.startDate)) return res.status(400).json({ error: "Choose a leave type and valid dates." });
  const result = await db.query("INSERT INTO hr_leave_requests (employer_id,employee_id,leave_type,start_date,end_date,reason) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *", [req.user.employerId, req.user.employeeId, cleanText(body.leaveType,80), body.startDate, body.endDate, cleanText(body.reason,2000) || null]); res.status(201).json(result.rows[0]);
});
app.get("/api/employer/dashboard", verifyToken, isEmployer, async (req, res) => {
  const stats = (await db.query(`SELECT COUNT(*)::int AS total_jobs, COUNT(*) FILTER (WHERE employer_status = 'Live')::int AS live_jobs, COUNT(*) FILTER (WHERE employer_status = 'Pending Review')::int AS pending_jobs, COUNT(*) FILTER (WHERE employer_status IN ('Closed','Expired'))::int AS closed_jobs, COALESCE(SUM(views_count),0)::int AS total_views, COALESCE(SUM(apply_clicks),0)::int AS total_apply_clicks FROM jobs WHERE employer_id = $1`, [req.user.id])).rows[0];
  const jobs = (await db.query("SELECT id, title, location, posted_at, employer_status, views_count, apply_clicks, job_slug, is_featured, featured_start_date, featured_end_date, plan_id, feature_requested_plan FROM jobs WHERE employer_id = $1 ORDER BY posted_at DESC", [req.user.id])).rows;
  const featuredAnalytics = (await db.query(`SELECT COUNT(*) FILTER (WHERE e.event_type='impression')::int AS impressions, COUNT(*) FILTER (WHERE e.event_type='click')::int AS clicks, COUNT(*) FILTER (WHERE e.event_type='apply')::int AS apply_clicks, COUNT(*) FILTER (WHERE e.event_type='application')::int AS applications FROM featured_job_events e JOIN jobs j ON j.id=e.job_id WHERE j.employer_id=$1`, [req.user.id])).rows[0];
  res.json({ stats, jobs, featuredAnalytics });
});
app.get("/api/employer/notifications", verifyToken, isEmployer, async (req, res) => {
  const result = await db.query(
    "SELECT id, job_id, notification_type, title, message, action_url, read_at, created_at FROM employer_notifications WHERE employer_id=$1 ORDER BY created_at DESC LIMIT 20",
    [req.user.id]
  );
  res.json(result.rows);
});
app.patch("/api/employer/notifications/:id/read", verifyToken, isEmployer, async (req, res) => {
  const result = await db.query("UPDATE employer_notifications SET read_at=COALESCE(read_at, NOW()) WHERE id=$1 AND employer_id=$2 RETURNING id, read_at", [req.params.id, req.user.id]);
  if (!result.rows.length) return res.status(404).json({ error: "Notification not found" });
  res.json(result.rows[0]);
});
app.get("/api/employer/featured-plans", verifyToken, isEmployer, (req, res) => {
  res.json(Object.values(featuredPlans).map(({ id, name, amount, days }) => ({ id, name, amount: amount / 100, days, currency: "INR" })));
});
app.post("/api/employer/jobs/:id/featured-order", verifyToken, isEmployer, async (req, res) => {
  try {
    const plan = featuredPlans[String(req.body.planId || "")];
    if (!plan) return res.status(400).json({ error: "Choose a valid featured plan." });
    if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) return res.status(503).json({ error: "Payments are not configured yet. Please contact MarketLence support." });
    const job = (await db.query("SELECT id, title FROM jobs WHERE id=$1 AND employer_id=$2", [req.params.id, req.user.id])).rows[0];
    if (!job) return res.status(404).json({ error: "Job not found." });
    const payment = (await db.query("INSERT INTO employer_feature_payments (employer_id, job_id, plan_id, amount_paise, duration_days) VALUES ($1,$2,$3,$4,$5) RETURNING *", [req.user.id, job.id, plan.id, plan.amount, plan.days])).rows[0];
    const orderResponse = await axios.post("https://api.razorpay.com/v1/orders", { amount: plan.amount, currency: "INR", receipt: `mlf_${payment.id}`, notes: { payment_id: String(payment.id), employer_id: String(req.user.id), job_id: String(job.id), plan_id: plan.id } }, { auth: { username: process.env.RAZORPAY_KEY_ID, password: process.env.RAZORPAY_KEY_SECRET }, timeout: 15000 });
    await db.query("UPDATE employer_feature_payments SET razorpay_order_id=$1 WHERE id=$2", [orderResponse.data.id, payment.id]);
    res.status(201).json({ keyId: process.env.RAZORPAY_KEY_ID, orderId: orderResponse.data.id, amount: plan.amount, currency: "INR", plan, job: { id: job.id, title: job.title } });
  } catch (error) {
    console.error("Could not create featured payment order:", error.response?.data || error.message);
    res.status(502).json({ error: "Could not start secure payment. Please try again." });
  }
});
app.post("/api/employer/featured-payment/verify", verifyToken, isEmployer, async (req, res) => {
  try {
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;
    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) return res.status(400).json({ error: "Incomplete payment confirmation." });
    const signature = crypto.createHmac("sha256", process.env.RAZORPAY_KEY_SECRET || "").update(`${razorpay_order_id}|${razorpay_payment_id}`).digest("hex");
    if (!process.env.RAZORPAY_KEY_SECRET || signature.length !== String(razorpay_signature).length || !crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(String(razorpay_signature)))) return res.status(400).json({ error: "Payment verification failed." });
    const payment = (await db.query("SELECT * FROM employer_feature_payments WHERE razorpay_order_id=$1 AND employer_id=$2", [razorpay_order_id, req.user.id])).rows[0];
    if (!payment) return res.status(404).json({ error: "Payment order not found." });
    if (payment.razorpay_payment_id && payment.razorpay_payment_id !== razorpay_payment_id) return res.status(409).json({ error: "This payment order has already been used." });
    await db.query("UPDATE employer_feature_payments SET razorpay_payment_id=$1 WHERE id=$2", [razorpay_payment_id, payment.id]);
    await activateFeaturedJob(payment);
    res.json({ message: `Your job is featured for ${payment.duration_days} days.` });
  } catch (error) { console.error("Featured payment verification failed:", error.message); res.status(500).json({ error: "Could not activate the featured job." }); }
});
app.get("/api/visa-referrals/me", verifyToken, async (req, res) => {
  try {
    const result = await db.query(
      "SELECT vr.referral_code, vr.upi_id, vr.status, vr.created_at, COUNT(vrp.id)::int AS successful_referrals, COALESCE(SUM(vrp.reward_paise), 0)::int AS total_reward_paise, COALESCE(SUM(vrp.reward_paise) FILTER (WHERE vrp.payout_status='pending'), 0)::int AS pending_reward_paise FROM visa_referrers vr LEFT JOIN visa_referral_payouts vrp ON vrp.referrer_user_id=vr.user_id WHERE vr.user_id=$1 GROUP BY vr.user_id",
      [req.user.id]
    );
    const profile = result.rows[0];
    if (!profile) return res.json({ registered: false });
    res.json({
      registered: true,
      code: profile.referral_code,
      referralLink: referralLinkFor(profile.referral_code),
      upiId: profile.upi_id,
      successfulReferrals: profile.successful_referrals,
      totalReward: profile.total_reward_paise / 100,
      pendingReward: profile.pending_reward_paise / 100,
    });
  } catch (error) {
    console.error("Could not load Visa referral profile:", error.message);
    res.status(500).json({ error: "Could not load your referral details." });
  }
});

app.post("/api/visa-referrals/register", verifyToken, async (req, res) => {
  try {
    const upiId = normalizeUpiId(req.body?.upiId);
    if (!isValidUpiId(upiId)) return res.status(400).json({ error: "Enter a valid UPI ID, for example name@bank." });
    const user = (await db.query("SELECT id, role FROM users WHERE id=$1", [req.user.id])).rows[0];
    if (!user || user.role !== "user") return res.status(403).json({ error: "Sign in with a candidate account to earn through referrals." });
    const existing = (await db.query("SELECT referral_code FROM visa_referrers WHERE user_id=$1", [req.user.id])).rows[0];
    if (existing) {
      await db.query("UPDATE visa_referrers SET upi_id=$1, status='active', updated_at=NOW() WHERE user_id=$2", [upiId, req.user.id]);
      return res.json({ registered: true, code: existing.referral_code, referralLink: referralLinkFor(existing.referral_code), upiId });
    }
    let created;
    for (let attempt = 0; attempt < 5 && !created; attempt += 1) {
      const code = createReferralCode();
      try {
        created = (await db.query(
          "INSERT INTO visa_referrers (user_id, referral_code, upi_id) VALUES ($1,$2,$3) RETURNING referral_code, upi_id",
          [req.user.id, code, upiId]
        )).rows[0];
      } catch (error) {
        if (error.code !== "23505") throw error;
      }
    }
    if (!created) throw new Error("Could not allocate a unique referral code.");
    res.status(201).json({ registered: true, code: created.referral_code, referralLink: referralLinkFor(created.referral_code), upiId: created.upi_id });
  } catch (error) {
    console.error("Could not register Visa referrer:", error.message);
    res.status(500).json({ error: "Could not create your referral account. Please try again." });
  }
});

app.get("/api/premium-resources/plans", (req, res) => {
  res.json({ plans: publicPremiumResourcePlans() });
});
app.get("/api/premium-resources/access", verifyToken, async (req, res) => {
  try {
    const payment = await getActivePremiumResourceAccess(req.user.id);
    res.json({ hasAccess: Boolean(payment), paidAt: payment?.paid_at || null, expiresAt: payment?.access_expires_at || null, plans: publicPremiumResourcePlans() });
  } catch (error) {
    console.error("Could not check premium resource access:", error.message);
    res.status(500).json({ error: "Could not check your access right now." });
  }
});
app.post("/api/premium-resources/order", verifyToken, async (req, res) => {
  try {
    const basePlan = premiumResourcePlans[String(req.body?.planId || "")];
    if (!basePlan) return res.status(400).json({ error: "Choose a valid Visa Jobs access plan." });
    const plan = priceVisaPlan(basePlan);
    const existing = await getActivePremiumResourceAccess(req.user.id);
    if (existing) return res.json({ hasAccess: true });
    if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) {
      return res.status(503).json({ error: "Payments are not configured yet. Please contact MarketLence support." });
    }
    const referralCode = normalizeReferralCode(req.body?.referralCode);
    const referrer = !plan.promotion && referralCode ? (await db.query(
      "SELECT user_id, referral_code FROM visa_referrers WHERE referral_code=$1 AND status='active' AND user_id<>$2",
      [referralCode, req.user.id]
    )).rows[0] : null;
    const payment = (await db.query(
      "INSERT INTO premium_resource_payments (user_id, access_type, amount_paise, plan_id, referral_code, referrer_user_id, promotion_code) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *",
      [req.user.id, premiumResourceAccessType, plan.amount, plan.id, referrer?.referral_code || null, referrer?.user_id || null, plan.promotion?.code || null]
    )).rows[0];
    const orderResponse = await axios.post("https://api.razorpay.com/v1/orders", {
      amount: plan.amount,
      currency: plan.currency,
      receipt: `mlr_${payment.id}`,
      notes: { payment_id: String(payment.id), user_id: String(req.user.id), access_type: premiumResourceAccessType, plan_id: plan.id, promotion_code: plan.promotion?.code || "" },
    }, {
      auth: { username: process.env.RAZORPAY_KEY_ID, password: process.env.RAZORPAY_KEY_SECRET },
      timeout: 15000,
    });
    await db.query("UPDATE premium_resource_payments SET razorpay_order_id=$1 WHERE id=$2", [orderResponse.data.id, payment.id]);
    res.status(201).json({ keyId: process.env.RAZORPAY_KEY_ID, orderId: orderResponse.data.id, amount: plan.amount, currency: plan.currency, name: plan.name, plan });
  } catch (error) {
    console.error("Could not create premium resource payment order:", error.response?.data || error.message);
    res.status(502).json({ error: "Could not start secure payment. Please try again." });
  }
});
app.post("/api/premium-resources/verify", verifyToken, async (req, res) => {
  try {
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;
    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) return res.status(400).json({ error: "Incomplete payment confirmation." });
    if (!process.env.RAZORPAY_KEY_SECRET) return res.status(503).json({ error: "Payments are not configured yet." });
    const signature = crypto.createHmac("sha256", process.env.RAZORPAY_KEY_SECRET).update(`${razorpay_order_id}|${razorpay_payment_id}`).digest("hex");
    if (signature.length !== String(razorpay_signature).length || !crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(String(razorpay_signature)))) {
      return res.status(400).json({ error: "Payment verification failed." });
    }
    const payment = (await db.query(
      "SELECT * FROM premium_resource_payments WHERE razorpay_order_id=$1 AND user_id=$2 AND access_type=$3",
      [razorpay_order_id, req.user.id, premiumResourceAccessType]
    )).rows[0];
    if (!payment) return res.status(404).json({ error: "Payment order not found." });
    if (payment.razorpay_payment_id && payment.razorpay_payment_id !== razorpay_payment_id) {
      return res.status(409).json({ error: "This payment order has already been used." });
    }
    const plan = premiumResourcePlans[payment.plan_id];
    if (!plan) return res.status(400).json({ error: "This payment has an invalid access plan." });
    const updated = await db.query("UPDATE premium_resource_payments SET razorpay_payment_id=$1, payment_status='paid', paid_at=COALESCE(paid_at, NOW()), access_expires_at=NOW() + ($2::int * INTERVAL '1 day') WHERE id=$3 RETURNING access_expires_at", [razorpay_payment_id, plan.days, payment.id]);
    if (!payment.promotion_code && payment.referrer_user_id && payment.referrer_user_id !== req.user.id) {
      try {
        const rewardPaise = rewardForPlan(payment.plan_id);
        const payout = rewardPaise ? (await db.query(
          "INSERT INTO visa_referral_payouts (payment_id, referrer_user_id, referred_user_id, referral_code, plan_id, reward_paise) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (payment_id) DO NOTHING RETURNING id",
          [payment.id, payment.referrer_user_id, req.user.id, payment.referral_code, payment.plan_id, rewardPaise]
        )).rows[0] : null;
        if (payout) {
          const details = (await db.query(
            "SELECT vrp.*, vr.upi_id, referrer.email AS referrer_email, referrer.username AS referrer_name, subscriber.email AS subscriber_email, prp.razorpay_payment_id FROM visa_referral_payouts vrp JOIN visa_referrers vr ON vr.user_id=vrp.referrer_user_id JOIN users referrer ON referrer.id=vrp.referrer_user_id JOIN users subscriber ON subscriber.id=vrp.referred_user_id JOIN premium_resource_payments prp ON prp.id=vrp.payment_id WHERE vrp.id=$1",
            [payout.id]
          )).rows[0];
          if (details) await sendVisaReferralQualifiedEmails(details);
        }
      } catch (referralError) {
        console.error("Visa referral payout recording failed:", referralError.message);
      }
    }
    res.json({ message: `Payment confirmed. Visa Jobs are unlocked for ${plan.days} days.`, hasAccess: true, expiresAt: updated.rows[0]?.access_expires_at || null });
  } catch (error) {
    console.error("Premium resource payment verification failed:", error.message);
    res.status(500).json({ error: "Could not confirm payment. Please contact support if you were charged." });
  }
});
app.get("/api/employer/jobs/:id", verifyToken, isEmployer, async (req, res) => {
  const result = await db.query("SELECT * FROM jobs WHERE id=$1 AND employer_id=$2", [req.params.id, req.user.id]);
  if (!result.rows.length) return res.status(404).json({ error: "Job not found" });
  res.json(result.rows[0]);
});
app.post("/api/employer/jobs", verifyToken, isEmployer, employerPostingRateLimit, async (req, res) => {
  try {
    const body = req.body;
    const required = ["title", "city", "state", "description", "applicationMethod"];
    if (required.some((key) => !cleanText(body[key]))) return res.status(400).json({ error: "Complete the required job fields." });
    const applicationMethod = ["url", "email", "manage"].includes(String(body.applicationMethod)) ? String(body.applicationMethod) : "url";
    if (applicationMethod === "url" && !/^https:\/\//i.test(String(body.applicationValue || ""))) return res.status(400).json({ error: "Application URL must start with https://" });
    const featureRequestedPlan = featuredPlans[String(body.featureRequestedPlan || "")] ? String(body.featureRequestedPlan) : null;
    const profile = (await db.query("SELECT company_name FROM employer_profiles WHERE user_id = $1", [req.user.id])).rows[0];
    const questions = Array.isArray(body.chatbotQuestions) ? body.chatbotQuestions.map((question) => cleanText(question, 300)).filter(Boolean).slice(0, 8) : [];
    const result = await db.query(`INSERT INTO jobs (title, company, location, salary, experience, skills, description, type, mode, apply_enabled, apply_link, job_category, country, last_date, employer_id, employer_status, roles_responsibilities, education, openings, application_method, feature_requested_plan, chatbot_questions) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'in',$13,$14,'Pending Review',$15,$16,$17,$18,$19,$20) RETURNING id`, [cleanText(body.title,300), profile?.company_name || cleanText(body.companyName,200), `${cleanText(body.city,120)}, ${cleanText(body.state,120)}`, body.showSalary === false ? "Not disclosed" : `${cleanText(body.minSalary,40)} - ${cleanText(body.maxSalary,40)}`, `${cleanText(body.minExperience,30)} - ${cleanText(body.maxExperience,30)}`, cleanText(body.skills,1000), cleanText(body.description,8000), cleanText(body.jobType,100), cleanText(body.workplaceType,100), applicationMethod !== "url", applicationMethod === "url" ? cleanText(body.applicationValue,500) : null, cleanText(body.jobCategory,120), cleanText(body.deadline,40), req.user.id, cleanText(body.rolesResponsibilities,8000), cleanText(body.education,500), Number(body.openings) || 1, applicationMethod, featureRequestedPlan, questions]);
    const slug = makeJobSlug(body.title, profile?.company_name || body.companyName, result.rows[0].id);
    await db.query("UPDATE jobs SET job_slug = $1 WHERE id = $2", [slug, result.rows[0].id]);
    employerPostAttempts.set(req.user.id, Date.now());
    res.status(201).json({ message: "Job submitted for review", id: result.rows[0].id, slug });
  } catch (error) { console.error("Employer post job failed:", error.message); res.status(500).json({ error: "Could not submit job." }); }
});
app.patch("/api/employer/jobs/:id/status", verifyToken, isEmployer, async (req, res) => {
  const status = String(req.body.status || "");
  if (!["Paused", "Closed", "Draft"].includes(status)) return res.status(400).json({ error: "Invalid status." });
  await db.query("UPDATE jobs SET employer_status = $1 WHERE id = $2 AND employer_id = $3", [status, req.params.id, req.user.id]);
  res.json({ message: "Job status updated" });
});
app.put("/api/employer/jobs/:id", verifyToken, isEmployer, async (req, res) => {
  try {
    const body = req.body;
    if (!cleanText(body.title, 300) || !cleanText(body.city, 120) || !cleanText(body.state, 120) || !cleanText(body.description, 8000)) return res.status(400).json({ error: "Complete the required job fields." });
    const applicationMethod = ["url", "email", "manage"].includes(String(body.applicationMethod)) ? String(body.applicationMethod) : "url";
    if (applicationMethod === "url" && !/^https:\/\//i.test(String(body.applicationValue || ""))) return res.status(400).json({ error: "Application URL must start with https://" });
    const featureRequestedPlan = featuredPlans[String(body.featureRequestedPlan || "")] ? String(body.featureRequestedPlan) : null;
    const questions = Array.isArray(body.chatbotQuestions) ? body.chatbotQuestions.map((question) => cleanText(question, 300)).filter(Boolean).slice(0, 8) : [];
    const update = await db.query(`UPDATE jobs SET title=$1, location=$2, salary=$3, experience=$4, skills=$5, description=$6, type=$7, mode=$8, apply_enabled=$9, apply_link=$10, job_category=$11, last_date=$12, roles_responsibilities=$13, education=$14, openings=$15, application_method=$16, feature_requested_plan=$17, chatbot_questions=$18, employer_status='Pending Review' WHERE id=$19 AND employer_id=$20 RETURNING id, company`, [cleanText(body.title,300), `${cleanText(body.city,120)}, ${cleanText(body.state,120)}`, body.showSalary === false ? "Not disclosed" : `${cleanText(body.minSalary,40)} - ${cleanText(body.maxSalary,40)}`, `${cleanText(body.minExperience,30)} - ${cleanText(body.maxExperience,30)}`, cleanText(body.skills,1000), cleanText(body.description,8000), cleanText(body.jobType,100), cleanText(body.workplaceType,100), applicationMethod !== "url", applicationMethod === "url" ? cleanText(body.applicationValue,500) : null, cleanText(body.jobCategory,120), cleanText(body.deadline,40), cleanText(body.rolesResponsibilities,8000), cleanText(body.education,500), Number(body.openings) || 1, applicationMethod, featureRequestedPlan, questions, req.params.id, req.user.id]);
    if (!update.rows.length) return res.status(404).json({ error: "Job not found." });
    await db.query("UPDATE jobs SET job_slug=$1 WHERE id=$2", [makeJobSlug(body.title, update.rows[0].company, req.params.id), req.params.id]);
    res.json({ message: "Job updated and returned for review." });
  } catch (error) { console.error("Employer update job failed:", error.message); res.status(500).json({ error: "Could not update job." }); }
});
app.delete("/api/employer/jobs/:id", verifyToken, isEmployer, async (req, res) => { await db.query("DELETE FROM jobs WHERE id = $1 AND employer_id = $2", [req.params.id, req.user.id]); res.json({ message: "Job deleted" }); });
app.post("/api/employer/jobs/:id/track", async (req, res) => {
  const type = req.body?.type === "apply" ? "apply" : "view";
  const key = cleanText(req.body?.visitorKey, 120);
  const recent = await db.query("SELECT id FROM employer_job_events WHERE job_id = $1 AND event_type = $2 AND visitor_key = $3 AND created_at > NOW() - INTERVAL '30 minutes'", [req.params.id, type, key]);
  if (!recent.rows.length) { await db.query("INSERT INTO employer_job_events (job_id,event_type,visitor_key) VALUES ($1,$2,$3)", [req.params.id,type,key]); await db.query(`UPDATE jobs SET ${type === "apply" ? "apply_clicks" : "views_count"} = ${type === "apply" ? "apply_clicks" : "views_count"} + 1 WHERE id = $1`, [req.params.id]); }
  res.json({ tracked: !recent.rows.length });
});

app.get("/api/admin/employers", verifyToken, isAdmin, async (req, res) => {
  try {
    const result = await db.query("SELECT u.id, u.email, u.employer_verified, u.employer_suspended, p.full_name, p.company_name, p.city, p.state, p.website, p.created_at, COUNT(j.id)::int AS jobs_count FROM users u JOIN employer_profiles p ON p.user_id=u.id LEFT JOIN jobs j ON j.employer_id=u.id WHERE u.role='employer' GROUP BY u.id, p.user_id ORDER BY p.created_at DESC");
    res.json(result.rows);
  } catch (error) {
    console.error("Could not load employers for moderation:", error.message);
    res.status(500).json({ error: "Could not load employer accounts." });
  }
});
app.patch("/api/admin/employers/:id", verifyToken, isAdmin, async (req, res) => {
  try {
    const verified = req.body.verified === true;
    const suspended = req.body.suspended === true;
    const result = await db.query("UPDATE users SET employer_verified=$1, employer_suspended=$2 WHERE id=$3 AND role='employer' RETURNING id, employer_verified, employer_suspended", [verified, suspended, req.params.id]);
    if (!result.rows.length) return res.status(404).json({ error: "Employer not found" });
    res.json(result.rows[0]);
  } catch (error) {
    console.error("Could not update employer account:", error.message);
    res.status(500).json({ error: "Could not update employer account." });
  }
});
app.get("/api/admin/employer-jobs", verifyToken, isAdmin, async (req, res) => {
  try {
    // This is the moderation queue, not a history list. Once approved or rejected,
    // a job must leave this queue immediately.
    const result = await db.query("SELECT j.*, p.company_name, u.email AS employer_email FROM jobs j JOIN employer_profiles p ON p.user_id=j.employer_id JOIN users u ON u.id=j.employer_id WHERE j.employer_id IS NOT NULL AND j.employer_status='Pending Review' ORDER BY j.posted_at DESC NULLS LAST");
    res.json(result.rows);
  } catch (error) {
    console.error("Could not load employer-job moderation queue:", error.message);
    res.status(500).json({ error: "Could not load employer job requests." });
  }
});
app.patch("/api/admin/employer-jobs/:id", verifyToken, isAdmin, async (req, res) => {
  try {
    const action = String(req.body.action || "");
    const actions = { approve: "Live", reject: "Rejected", close: "Closed", pause: "Paused" };
  if (action === "feature") {
    const days = Math.min(Math.max(Number(req.body.days) || 7, 1), 90);
    const result = await db.query("UPDATE jobs SET is_featured=TRUE, featured_start_date=NOW(), featured_end_date=NOW() + ($1::text || ' days')::interval, promotion_status='featured' WHERE id=$2 AND employer_id IS NOT NULL RETURNING id", [days, req.params.id]);
    if (!result.rows.length) return res.status(404).json({ error: "Employer job not found" });
    return res.json({ message: "Job featured" });
  }
  if (action === "priority") {
    const priority = Math.min(Math.max(Number(req.body.priority) || 0, 0), 100);
    const result = await db.query("UPDATE jobs SET promotion_priority=$1 WHERE id=$2 AND employer_id IS NOT NULL RETURNING id", [priority, req.params.id]);
    if (!result.rows.length) return res.status(404).json({ error: "Employer job not found" });
    return res.json({ message: "Promotion priority updated" });
  }
  if (!actions[action]) return res.status(400).json({ error: "Invalid moderation action" });
  const result = await db.query("UPDATE jobs SET employer_status=$1 WHERE id=$2 AND employer_id IS NOT NULL RETURNING *", [actions[action], req.params.id]);
  if (!result.rows.length) return res.status(404).json({ error: "Employer job not found" });
  if (action === "approve") {
    if (!result.rows[0].feature_requested_plan) void queueJobAlertForJob(result.rows[0]);
    void notifyEmployerJobApproval(result.rows[0]);
  }
    res.json({ message: `Job ${actions[action].toLowerCase()}` });
  } catch (error) {
    console.error("Employer-job moderation failed:", error.message);
    res.status(500).json({ error: "Could not update this employer job request." });
  }
});

function isOfficialIndianGovernmentUrl(value) {
  try {
    const hostname = new URL(value).hostname.toLowerCase();
    return hostname.endsWith(".gov.in") || hostname.endsWith(".nic.in");
  } catch {
    return false;
  }
}

app.get("/api/government-job-agent/sources", verifyToken, isAdmin, async (req, res) => {
  try {
    const result = await db.query("SELECT * FROM government_job_sources ORDER BY name ASC");
    res.json(result.rows);
  } catch (error) {
    res.status(500).json({ error: "Could not load government job sources" });
  }
});

app.post("/api/government-job-agent/sources", verifyToken, isAdmin, async (req, res) => {
  const { name, url, state = "national" } = req.body;
  if (!name?.trim() || !isOfficialIndianGovernmentUrl(url)) {
    return res.status(400).json({ error: "Use a named official Indian government URL ending in .gov.in or .nic.in" });
  }

  try {
    const result = await db.query(
      "INSERT INTO government_job_sources (name, url, state) VALUES ($1, $2, $3) RETURNING *",
      [name.trim(), url.trim(), governmentStateNames.find((item) => item.toLowerCase() === String(state).trim().toLowerCase()) || "national"]
    );
    res.status(201).json(result.rows[0]);
  } catch (error) {
    if (error.code === "23505") return res.status(409).json({ error: "This source is already added" });
    res.status(500).json({ error: "Could not add government job source" });
  }
});

app.delete("/api/government-job-agent/sources/:id", verifyToken, isAdmin, async (req, res) => {
  try {
    await db.query("DELETE FROM government_job_sources WHERE id = $1", [req.params.id]);
    res.json({ message: "Source removed" });
  } catch (error) {
    res.status(500).json({ error: "Could not remove government job source" });
  }
});

app.get("/api/government-job-agent/drafts", verifyToken, isAdmin, async (req, res) => {
  try {
    const result = await db.query(
      "SELECT * FROM government_job_drafts WHERE status = 'pending' ORDER BY created_at DESC"
    );
    res.json(result.rows);
  } catch (error) {
    res.status(500).json({ error: "Could not load government job drafts" });
  }
});
app.patch("/api/government-job-agent/drafts/:id", verifyToken, isAdmin, async (req, res) => {
  try {
    const title = cleanText(req.body?.title, 300);
    const state = cleanText(req.body?.state, 120) || "national";
    if (!title) return res.status(400).json({ error: "Job title is required." });
    const result = await db.query("UPDATE government_job_drafts SET title=$1, state=$2 WHERE id=$3 AND status='pending' RETURNING *", [title, state, req.params.id]);
    if (!result.rows.length) return res.status(404).json({ error: "Pending government job draft not found." });
    res.json(result.rows[0]);
  } catch { res.status(500).json({ error: "Could not update government job draft." }); }
});

app.post("/api/government-job-agent/scan", verifyToken, isAdmin, async (req, res) => {
  try {
    const result = await scanGovernmentJobSources();
    res.json(result);
  } catch (error) {
    console.log("Government job scan failed:", error);
    res.status(500).json({ error: "Government job scan failed" });
  }
});

app.post("/api/government-job-agent/drafts/:id/approve", verifyToken, isAdmin, async (req, res) => {
  try {
    const draftResult = await db.query(
      "SELECT * FROM government_job_drafts WHERE id = $1 AND status = 'pending'",
      [req.params.id]
    );
    const draft = draftResult.rows[0];
    if (!draft) return res.status(404).json({ error: "Pending government job draft not found" });

    const jobResult = await db.query(
      `INSERT INTO jobs
       (title, company, location, salary, experience, skills, description, type, mode, chatbot_questions, apply_enabled, apply_link, job_category, country, last_date, government_state)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
       RETURNING id`,
      [
        draft.title.slice(0, 300),
        draft.source_name,
        draft.state === "national" ? "India (National)" : draft.state,
        "As per official notification",
        "See official notification",
        "See official notification",
        `Official government recruitment notification found on ${draft.source_name}. Please check eligibility, dates and other details on the official website before applying.`,
        "Government recruitment",
        "As per notification",
        [],
        false,
        draft.apply_link,
        "Government",
        "in",
        "Check official notification",
        draft.state || "national",
      ]
    );

    await db.query(
      "UPDATE government_job_drafts SET status = 'approved', reviewed_at = NOW() WHERE id = $1",
      [draft.id]
    );
    void sendNewJobNotification({ id: jobResult.rows[0].id, title: draft.title, company: draft.source_name, location: draft.state === "national" ? "India" : draft.state });
    void queueJobAlertForJob({ id: jobResult.rows[0].id, title: draft.title, company: draft.source_name, location: draft.state === "national" ? "India" : draft.state, salary: "As per official notification", experience: "See official notification", skills: "Government recruitment", description: `Official government recruitment notification from ${draft.source_name}`, type: "Government recruitment", mode: "Onsite", job_category: "Government" });
    void postApprovedJobToFacebook({
      id: jobResult.rows[0].id,
      title: draft.title,
      company: draft.source_name,
      location: draft.state === "national" ? "India" : draft.state,
      salary: "As per official notification",
      lastDate: "Check official notification",
    });
    res.json({ message: "Government job published", jobId: jobResult.rows[0].id });
  } catch (error) {
    const message = error?.message || "Unknown database error";
    console.log("Could not approve government job draft:", message, error?.detail || "");
    res.status(500).json({ error: `Could not publish government job: ${message}` });
  }
});

app.post("/api/government-job-agent/drafts/:id/dismiss", verifyToken, isAdmin, async (req, res) => {
  try {
    await db.query(
      "UPDATE government_job_drafts SET status = 'dismissed', reviewed_at = NOW() WHERE id = $1 AND status = 'pending'",
      [req.params.id]
    );
    res.json({ message: "Government job draft dismissed" });
  } catch (error) {
    res.status(500).json({ error: "Could not dismiss government job draft" });
  }
});

app.get("/api/company-job-agent/sources", verifyToken, isAdmin, async (req, res) => {
  try {
    const result = await db.query("SELECT * FROM company_job_sources ORDER BY name ASC");
    res.json(result.rows);
  } catch (error) {
    res.status(500).json({ error: "Could not load company job sources" });
  }
});

app.post("/api/company-job-agent/sources", verifyToken, isAdmin, async (req, res) => {
  const { name, url, jobCategory = "Private", country } = req.body;
  if (!name?.trim() || !isSafeCompanySourceUrl(url)) {
    return res.status(400).json({ error: "Use a verified HTTPS company careers URL" });
  }
  const category = jobCategory === "Government" ? "Government" : "Private";
  const sourceCountry = /^[a-z]{2}$/i.test(String(country || "")) ? String(country).toLowerCase() : inferSourceCountry(name, url);

  try {
    const result = await db.query(
      "INSERT INTO company_job_sources (name, url, job_category, country) VALUES ($1, $2, $3, $4) RETURNING *",
      [name.trim(), url.trim(), category, sourceCountry]
    );
    res.status(201).json(result.rows[0]);
  } catch (error) {
    if (error.code === "23505") return res.status(409).json({ error: "This source is already added" });
    res.status(500).json({ error: "Could not add company job source" });
  }
});

app.delete("/api/company-job-agent/sources/:id", verifyToken, isAdmin, async (req, res) => {
  try {
    await db.query("DELETE FROM company_job_sources WHERE id = $1", [req.params.id]);
    res.json({ message: "Source removed" });
  } catch (error) {
    res.status(500).json({ error: "Could not remove company job source" });
  }
});

app.patch("/api/company-job-agent/sources/:id", verifyToken, isAdmin, async (req, res) => {
  try {
    const hasEnabledValue = typeof req.body?.enabled === "boolean";
    const enabled = req.body?.enabled === true;
    const applicationEmail = cleanText(req.body?.applicationEmail, 255).toLowerCase();
    const hasApplicationEmail = Object.prototype.hasOwnProperty.call(req.body || {}, "applicationEmail");
    if (hasApplicationEmail && applicationEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(applicationEmail)) {
      return res.status(400).json({ error: "Enter a valid official hiring email." });
    }
    const emailVerified = hasApplicationEmail && applicationEmail && req.body?.applicationEmailVerified === true;
    const result = await db.query(
      `UPDATE company_job_sources
       SET enabled=CASE WHEN $1 THEN $2 ELSE enabled END,
           scan_failure_count=CASE WHEN $1 AND $2 THEN 0 ELSE scan_failure_count END,
           last_scan_error=CASE WHEN $1 AND $2 THEN NULL ELSE last_scan_error END,
           application_email=CASE WHEN $3 THEN NULLIF($4, '') ELSE application_email END,
           application_email_verified=CASE WHEN $3 THEN $5 ELSE application_email_verified END,
           application_email_provenance=CASE WHEN $3 THEN CASE WHEN $4='' THEN NULL ELSE 'manual_verified' END ELSE application_email_provenance END,
           application_email_discovered_at=CASE WHEN $3 THEN NULL ELSE application_email_discovered_at END
       WHERE id=$6 RETURNING *`,
      [hasEnabledValue, enabled, hasApplicationEmail, applicationEmail, Boolean(emailVerified), req.params.id]
    );
    if (!result.rows.length) return res.status(404).json({ error: "Source not found" });
    if (hasApplicationEmail) {
      // Apply the verified-source setting to already-published openings too;
      // future approvals are handled in the draft approval route below.
      await db.query(
        `UPDATE jobs
         SET apply_enabled=$1,
             application_method=CASE WHEN $1 THEN 'marketlence_email' ELSE 'url' END,
             application_delivery_email=CASE WHEN $1 THEN $2 ELSE NULL END,
             application_delivery_verified=$1
         WHERE employer_id IS NULL AND LOWER(company)=LOWER($3) AND apply_link IS NOT NULL`,
        [Boolean(emailVerified), emailVerified ? applicationEmail : null, result.rows[0].name]
      );
    }
    res.json(result.rows[0]);
  } catch (error) { res.status(500).json({ error: "Could not update company source" }); }
});

app.get("/api/company-job-agent/drafts", verifyToken, isAdmin, async (req, res) => {
  try {
    const result = await db.query(
      "SELECT * FROM company_job_drafts WHERE status = 'pending' ORDER BY created_at DESC"
    );
    res.json(result.rows);
  } catch (error) {
    res.status(500).json({ error: "Could not load company job drafts" });
  }
});
app.patch("/api/company-job-agent/drafts/:id", verifyToken, isAdmin, async (req, res) => {
  try {
    const title = cleanText(req.body?.title, 300);
    const location = cleanText(req.body?.location, 180);
    if (!title) return res.status(400).json({ error: "Job title is required." });
    const result = await db.query("UPDATE company_job_drafts SET title=$1, location=$2 WHERE id=$3 AND status='pending' RETURNING *", [title, location || null, req.params.id]);
    if (!result.rows.length) return res.status(404).json({ error: "Pending company job draft not found." });
    res.json(result.rows[0]);
  } catch { res.status(500).json({ error: "Could not update company job draft." }); }
});

app.post("/api/company-job-agent/scan", verifyToken, isAdmin, async (req, res) => {
  if (companyJobScanRunning) {
    return res.status(202).json({ started: false, message: "A company job scan is already running" });
  }

  const requestedCountry = typeof req.body?.country === "string" && /^[a-z]{2}$/i.test(req.body.country)
    ? req.body.country.toLowerCase()
    : null;

  // A scan is an explicit admin request to retry every relevant resource.
  // Sources that remain unavailable will be paused again by the normal failure policy.
  const restarted = requestedCountry
    ? await db.query("UPDATE company_job_sources SET enabled=TRUE, scan_failure_count=0, last_scan_error=NULL WHERE enabled=FALSE AND country=$1 RETURNING id", [requestedCountry])
    : await db.query("UPDATE company_job_sources SET enabled=TRUE, scan_failure_count=0, last_scan_error=NULL WHERE enabled=FALSE RETURNING id");

  // Do not keep the browser request open while hundreds of sources are read.
  // Railway can otherwise end the request before the scan has finished.
  scanCompanyJobSources(requestedCountry).catch((error) => console.log("Company job scan failed:", error.message));
  const scope = requestedCountry ? `${requestedCountry.toUpperCase()} company job` : "Company job";
  res.status(202).json({ started: true, restarted: restarted.rows.length, message: `${scope} scan started. ${restarted.rows.length} paused resource(s) restarted automatically.` });
});

app.post("/api/company-job-agent/drafts/:id/approve", verifyToken, isAdmin, async (req, res) => {
  try {
    const draftResult = await db.query(
      `SELECT d.*, s.application_email, s.application_email_verified
       FROM company_job_drafts d
       LEFT JOIN company_job_sources s ON s.id=d.source_id
       WHERE d.id = $1 AND d.status = 'pending'`,
      [req.params.id]
    );
    const draft = draftResult.rows[0];
    if (!draft) return res.status(404).json({ error: "Pending company job draft not found" });
    const canForwardApplication = draft.application_email_verified === true && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(draft.application_email || ""));

    const jobResult = await db.query(
      `INSERT INTO jobs
       (title, company, location, salary, experience, skills, description, type, mode, chatbot_questions, apply_enabled, apply_link, application_method, application_delivery_email, application_delivery_verified, job_category, country, last_date)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)
       RETURNING id`,
      [
        draft.title.slice(0, 300),
        draft.source_name,
        draft.location || (draft.country === "in" ? "India" : "See company careers page"),
        "Not disclosed",
        "See company careers page",
        "See company careers page",
        `Opening collected from the official ${draft.source_name} careers page. Check the official job page for eligibility, responsibilities and deadlines.`,
        "Company recruitment",
        draft.visa_sponsorship ? "Visa" : "As per company posting",
        [],
        canForwardApplication,
        draft.apply_link,
        canForwardApplication ? "marketlence_email" : "url",
        canForwardApplication ? draft.application_email : null,
        canForwardApplication,
        draft.job_category === "Government" ? "Government" : "Private",
        draft.country || inferSourceCountry(draft.source_name, draft.source_url),
        "Check company careers page",
      ]
    );
    await db.query(
      "UPDATE company_job_drafts SET status = 'approved', reviewed_at = NOW() WHERE id = $1",
      [draft.id]
    );
    const publishedLocation = draft.location || (draft.country === "in" ? "India" : "See company careers page");
    void sendNewJobNotification({ id: jobResult.rows[0].id, title: draft.title, company: draft.source_name, location: publishedLocation });
    void queueJobAlertForJob({ id: jobResult.rows[0].id, title: draft.title, company: draft.source_name, location: "See company careers page", salary: "Not disclosed", experience: "See company careers page", skills: "", description: "Opening from official company careers page", type: "Full-time", mode: "Onsite", job_category: draft.job_category });
    void postApprovedJobToFacebook({
      id: jobResult.rows[0].id,
      title: draft.title,
      company: draft.source_name,
      location: "See company careers page",
      salary: "Not disclosed",
      lastDate: "Check company careers page",
    });
    res.json({ message: "Company job published", jobId: jobResult.rows[0].id });
  } catch (error) {
    const message = error?.message || "Unknown database error";
    console.log("Could not approve company job draft:", message, error?.detail || "");
    res.status(500).json({ error: `Could not publish company job: ${message}` });
  }
});

app.post("/api/company-job-agent/drafts/:id/dismiss", verifyToken, isAdmin, async (req, res) => {
  try {
    await db.query(
      "UPDATE company_job_drafts SET status = 'dismissed', reviewed_at = NOW() WHERE id = $1 AND status = 'pending'",
      [req.params.id]
    );
    res.json({ message: "Company job draft dismissed" });
  } catch (error) {
    res.status(500).json({ error: "Could not dismiss company job draft" });
  }
});

app.get("/api/visa-job-agent/sources", verifyToken, isAdmin, async (req, res) => {
  try { res.json((await db.query("SELECT * FROM visa_job_sources ORDER BY country, name")).rows); }
  catch { res.status(500).json({ error: "Could not load visa job resources" }); }
});
app.get("/api/visa-job-agent/drafts", verifyToken, isAdmin, async (req, res) => {
  try { res.json((await db.query("SELECT * FROM visa_job_drafts WHERE status = 'pending' ORDER BY created_at DESC")).rows); }
  catch { res.status(500).json({ error: "Could not load sponsored job drafts" }); }
});
app.patch("/api/visa-job-agent/drafts/:id", verifyToken, isAdmin, async (req, res) => {
  try {
    const title = cleanText(req.body?.title, 300);
    const country = cleanText(req.body?.country, 12).toLowerCase();
    if (!title) return res.status(400).json({ error: "Job title is required." });
    const result = await db.query("UPDATE visa_job_drafts SET title=$1, country=$2 WHERE id=$3 AND status='pending' RETURNING *", [title, /^[a-z]{2}$/.test(country) ? country : "global", req.params.id]);
    if (!result.rows.length) return res.status(404).json({ error: "Pending sponsored job draft not found." });
    res.json(result.rows[0]);
  } catch { res.status(500).json({ error: "Could not update sponsored job draft." }); }
});
app.post("/api/visa-job-agent/scan", verifyToken, isAdmin, (req, res) => {
  if (visaJobScanRunning) return res.status(202).json({ started: false, message: "A visa sponsorship scan is already running" });
  scanVisaJobSources().catch((error) => console.log("Visa sponsorship scan failed:", error.message));
  res.status(202).json({ started: true, message: "Visa sponsorship scan started in the background" });
});
app.post("/api/visa-job-agent/drafts/bulk-approve", verifyToken, isAdmin, async (req, res) => {
  const ids = [...new Set((Array.isArray(req.body?.ids) ? req.body.ids : []).map(Number).filter(Number.isInteger))].slice(0, 500);
  if (!ids.length) return res.status(400).json({ error: "Choose at least one pending visa opening." });
  const client = await db.connect(); const published = [];
  try {
    await client.query("BEGIN");
    const drafts = (await client.query("SELECT * FROM visa_job_drafts WHERE id = ANY($1::int[]) AND status='pending' ORDER BY created_at ASC FOR UPDATE", [ids])).rows;
    for (const draft of drafts) {
      const result = await client.query(`INSERT INTO jobs
        (title, company, location, salary, experience, skills, description, type, mode, chatbot_questions, apply_enabled, apply_link, job_category, country, last_date)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id`, [
        draft.title.slice(0, 300), draft.source_name, "See official job listing", "Not disclosed", "See official job listing", "See official job listing",
        `Visa sponsorship opening collected from ${draft.source_name}. Please confirm eligibility and visa support on the official listing before applying.`,
        "Company recruitment", "Visa", [], false, draft.apply_link, "Private", draft.country || "global", "Check official job listing"
      ]);
      await client.query("UPDATE visa_job_drafts SET status='approved', reviewed_at=NOW() WHERE id=$1", [draft.id]);
      published.push({ id: result.rows[0].id, title: draft.title, company: draft.source_name });
    }
    await client.query("COMMIT");
    for (const job of published) {
      void sendNewJobNotification({ ...job, location: "Visa sponsorship" });
      void postApprovedJobToFacebook({ ...job, location: "Visa sponsorship", salary: "Not disclosed", lastDate: "Check official job listing" });
    }
    const skipped = ids.length - published.length;
    res.json({ message: `${published.length} visa opening(s) published${skipped ? `; ${skipped} were already reviewed` : ""}.`, approved: published.length, skipped });
  } catch (error) {
    await client.query("ROLLBACK"); console.error("Bulk visa approval failed:", error.message);
    res.status(500).json({ error: "Could not approve the visa openings. Nothing was published." });
  } finally { client.release(); }
});
app.post("/api/visa-job-agent/drafts/:id/approve", verifyToken, isAdmin, async (req, res) => {
  try {
    const draft = (await db.query("SELECT * FROM visa_job_drafts WHERE id = $1 AND status = 'pending'", [req.params.id])).rows[0];
    if (!draft) return res.status(404).json({ error: "Pending sponsored job draft not found" });
    const result = await db.query(`INSERT INTO jobs
      (title, company, location, salary, experience, skills, description, type, mode, chatbot_questions, apply_enabled, apply_link, job_category, country, last_date)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id`, [
      draft.title.slice(0, 300), draft.source_name, "See official job listing", "Not disclosed", "See official job listing", "See official job listing",
      `Visa sponsorship opening collected from ${draft.source_name}. Please confirm eligibility and visa support on the official listing before applying.`,
      "Company recruitment", "Visa", [], false, draft.apply_link, "Private", draft.country || "global", "Check official job listing"
    ]);
    await db.query("UPDATE visa_job_drafts SET status = 'approved', reviewed_at = NOW() WHERE id = $1", [draft.id]);
    void sendNewJobNotification({ id: result.rows[0].id, title: draft.title, company: draft.source_name, location: "Visa sponsorship" });
    void postApprovedJobToFacebook({ id: result.rows[0].id, title: draft.title, company: draft.source_name, location: "Visa sponsorship", salary: "Not disclosed", lastDate: "Check official job listing" });
    res.json({ message: "Visa sponsorship job published", jobId: result.rows[0].id });
  } catch (error) { res.status(500).json({ error: `Could not publish sponsored job: ${error.message}` }); }
});
app.post("/api/visa-job-agent/drafts/:id/dismiss", verifyToken, isAdmin, async (req, res) => {
  try { await db.query("UPDATE visa_job_drafts SET status = 'dismissed', reviewed_at = NOW() WHERE id = $1 AND status = 'pending'", [req.params.id]); res.json({ message: "Opening dismissed" }); }
  catch { res.status(500).json({ error: "Could not dismiss sponsored opening" }); }
});

// Admin-only directory of registered job seekers. Passwords and other
// sensitive account fields are deliberately never returned.
app.get("/api/admin/candidates", verifyToken, isAdmin, async (req, res) => {
  try {
    const result = await db.query(
      `
      SELECT
        id,
        username,
        email,
        bio,
        skills,
        education,
        experience,
        projects,
        profile_pic,
        resume_url
      FROM users
      WHERE role = 'user'
      ORDER BY id DESC
      `
    );

    res.json(result.rows);
  } catch (err) {
    console.log("CANDIDATE DIRECTORY ERROR:", err);
    res.status(500).json({ error: "Unable to fetch candidates" });
  }
});

app.post("/api/superadmin/candidates", verifyToken, isSuperAdmin, async (req, res) => {
  const client = await db.connect();
  try {
    const username = cleanText(req.body?.username, 120);
    const email = String(req.body?.email || "").toLowerCase().trim();
    const suppliedPassword = String(req.body?.password || "");
    const generatedPassword = suppliedPassword ? "" : `${crypto.randomBytes(12).toString("base64url")}Aa1!`;
    const password = suppliedPassword || generatedPassword;
    if (!username || !/^\S+@\S+\.\S+$/.test(email)) {
      return res.status(400).json({ error: "Enter the candidate's full name and a valid email address." });
    }
    if (password.length < 10) return res.status(400).json({ error: "The temporary password must contain at least 10 characters." });

    await client.query("BEGIN");
    const existing = await client.query("SELECT id, role FROM users WHERE LOWER(email)=LOWER($1) LIMIT 1", [email]);
    if (existing.rows[0]) {
      await client.query("ROLLBACK");
      return res.status(409).json({ error: "An account already exists with this email address." });
    }
    const candidate = (await client.query(
      `INSERT INTO users (username,email,password,role,is_approved,bio,skills,education,experience,projects)
       VALUES ($1,$2,$3,'user',TRUE,$4,$5,$6,$7,$8)
       RETURNING id,username,email,role`,
      [username, email, await bcrypt.hash(password, 12), cleanText(req.body?.bio, 3000), cleanText(req.body?.skills, 1000), cleanText(req.body?.education, 3000), cleanText(req.body?.experience, 5000), cleanText(req.body?.projects, 5000)]
    )).rows[0];
    await client.query(
      "INSERT INTO candidate_job_alert_preferences (candidate_id,email_enabled,consent_at,consent_source) VALUES ($1,$2,CASE WHEN $2 THEN NOW() ELSE NULL END,$3) ON CONFLICT (candidate_id) DO NOTHING",
      [candidate.id, Boolean(req.body?.jobAlertsEnabled), req.body?.jobAlertsEnabled ? "superadmin_provisioned" : null]
    );
    await client.query("INSERT INTO superadmin_candidate_provisioning (candidate_id,created_by) VALUES ($1,$2)", [candidate.id, req.user.id]);
    await client.query("COMMIT");
    res.status(201).json({
      message: "Candidate account created without OTP verification.",
      candidate,
      temporaryPassword: generatedPassword || null,
    });
  } catch (error) {
    await client.query("ROLLBACK");
    console.error("Super admin candidate creation failed:", error.message);
    res.status(500).json({ error: "Could not create the candidate account." });
  } finally {
    client.release();
  }
});

app.get("/api/admin-requests", verifyToken, isSuperAdmin, async (req, res) => {
  try {
    const result = await db.query(
      "SELECT * FROM users WHERE role = 'admin' AND is_approved = false"
    );

    res.json(result.rows);

  } catch (err) {
    console.log(err);
    res.status(500).send("Error fetching admin requests");
  }
});


app.post("/api/apply", verifyToken, upload.single("resume"), async (req, res) => {

  try {
    if (req.user.role !== "user") return res.status(403).json({ error: "Please use a candidate account to apply." });

    const name = cleanText(req.user.username, 120);
    const email = String(req.user.email || "").toLowerCase().trim();
    const mobile = cleanText(req.body.mobile, 40);
    const jobId = parseInt(req.body.jobId);

    if (!jobId) return res.status(400).json({ error: "Job ID is missing." });
    if (mobile.replace(/\D/g, "").length < 7) return res.status(400).json({ error: "Enter a valid mobile number." });
    if (String(req.body.consent || "") !== "true") return res.status(400).json({ error: "Please confirm that Marketlence may share your application with this employer." });
    const candidateProfile = await db.query("SELECT resume_url FROM users WHERE id=$1", [req.user.id]);
    const { resolveApplicationResume } = require("./services/applicationSubmission");
    const resolvedResume = resolveApplicationResume({ file: req.file, profileResume: candidateProfile.rows[0]?.resume_url });
    if (resolvedResume.error) return res.status(400).json({ error: resolvedResume.error });
    const resume = resolvedResume.resume;

    const job = await db.query(`SELECT j.id, j.title, j.company, j.apply_enabled, j.apply_link, j.application_method, j.application_delivery_email, j.application_delivery_verified, j.employer_id, j.employer_status, j.last_date,
      u.email AS employer_email, u.employer_email_verified
      FROM jobs j LEFT JOIN users u ON u.id=j.employer_id WHERE j.id=$1`, [jobId]);
    const selectedJob = job.rows[0];
    const { applicationDeadlineOpen } = require("./services/applicationSubmission");
    const marketlenceManaged = ["email", "manage", "marketlence_email"].includes(selectedJob?.application_method);
    if (!selectedJob || selectedJob.apply_enabled === false || (!marketlenceManaged && selectedJob.apply_link) || (selectedJob.employer_id && selectedJob.employer_status !== "Live")) {
      return res.status(400).json({ error: "This job is not accepting applications on Marketlence Jobs." });
    }
    if (!applicationDeadlineOpen(selectedJob.last_date)) {
      return res.status(409).json({ error: "The application deadline for this job has passed." });
    }
    const employerRecipient = selectedJob.application_method === "email" && selectedJob.employer_id && selectedJob.employer_email_verified
      ? selectedJob.employer_email
      : null;
    const sourceRecipient = selectedJob.application_method === "marketlence_email" && selectedJob.application_delivery_verified
      ? selectedJob.application_delivery_email
      : null;
    const deliveryRecipient = employerRecipient || sourceRecipient;
    const sendToEmployer = Boolean(deliveryRecipient);
    if (selectedJob.application_method === "marketlence_email" && !sendToEmployer) {
      return res.status(409).json({ error: "This official source has not completed hiring-email verification yet. Please use its official application page." });
    }
    if (selectedJob.application_method === "email" && selectedJob.employer_id && !sendToEmployer) {
      return res.status(409).json({ error: "This employer's verified hiring email is not ready yet. Please try again later." });
    }

    const previous = await db.query("SELECT id FROM applications WHERE jobid=$1 AND (candidate_user_id=$2 OR (candidate_user_id IS NULL AND email=$3)) AND status <> 'Withdrawn' LIMIT 1", [jobId, req.user.id, email]);
    if (previous.rows.length) return res.status(409).json({ error: "You have already applied for this job." });

    const result = await db.query(
      `INSERT INTO applications (name, email, candidate_phone, candidate_consent, candidate_consent_at, jobid, resume, candidate_user_id, status, employer_delivery_status, created_at, updated_at)
       VALUES ($1, $2, $3, TRUE, NOW(), $4, $5, $6, 'Applied', $7, NOW(), NOW())
       RETURNING id`,
      [name, email, mobile, jobId, resume, req.user.id, sendToEmployer ? "queued" : "not_required"]
    );

    const applicationId = result.rows[0].id;
    await db.query("INSERT INTO application_status_history (application_id, status, note, changed_by_user_id) VALUES ($1, 'Applied', $2, $3)", [applicationId, sendToEmployer ? "Application submitted and queued for the employer's verified hiring email." : "Application submitted", req.user.id]);

    // Attribute a completed application to an active featured placement without
    // storing the applicant's email in the analytics event.
    const featuredJob = await db.query("SELECT id FROM jobs WHERE id=$1 AND is_featured=TRUE AND (employer_id IS NULL OR employer_status='Live') AND (featured_end_date IS NULL OR featured_end_date > NOW())", [jobId]);
    if (featuredJob.rows.length) {
      const anonymousKey = crypto.createHash("sha256").update(String(email || applicationId)).digest("hex").slice(0, 32);
      await db.query("INSERT INTO featured_job_events (job_id,event_type,placement,visitor_key) VALUES ($1,'application','apply-form',$2)", [jobId, anonymousKey]);
    }

    console.log("Application saved:", applicationId);

    // ✅ SEND RESPONSE IMMEDIATELY (FAST ⚡)
    res.json({
      message: sendToEmployer ? "Application submitted and sent to the employer through Marketlence ✅" : "Application saved ✅",
      applicationId
    });

    // 🔥 RUN EMAIL IN BACKGROUND (NO WAIT)
   (async () => {
  try {
    await resend.emails.send({
      from: "Marketlence <onboarding@resend.dev>",
      to: email,
      subject: "Application Submitted Successfully ✅",
      html: `
        <h2>Application Received ✅</h2>
        <p>Hello ${name},</p>
        <p>Your application for <b>${cleanText(selectedJob.title, 300)}</b> at <b>${cleanText(selectedJob.company, 200)}</b> has been submitted successfully.</p>
        ${sendToEmployer ? "<p>Marketlence has also forwarded it to the employer's verified hiring email.</p>" : ""}
        <p>You can follow its progress from your Marketlence Jobs dashboard.</p>
        <br/>
        <p>Marketlence Team</p>
      `
    });
  } catch (err) {
    console.log("RESEND ERROR:", err);
  }
})();

    if (sendToEmployer) {
      // The recipient is the verified email for the employer account that owns
      // the listing. We never forward candidate data to scraped job sources or
      // an arbitrary address entered by an unverified third party.
      (async () => {
        try {
          await sendMarketlenceEmail({
            from: "Marketlence Jobs <care@marketlence.com>",
            to: deliveryRecipient,
            reply_to: email,
            subject: `New Marketlence application: ${cleanText(selectedJob.title, 180)}`,
            html: `<div style="font-family:Arial,sans-serif;max-width:640px;margin:auto;color:#172033"><h1 style="color:#2563eb">New candidate application</h1><p>A candidate has applied through Marketlence Jobs for your verified listing.</p><div style="border:1px solid #dbeafe;border-radius:12px;padding:16px;margin:18px 0"><h2 style="margin-top:0">${escapeEmailHtml(selectedJob.title)}</h2><p><b>Company:</b> ${escapeEmailHtml(selectedJob.company)}</p><p><b>Application ID:</b> #${applicationId}</p></div><div style="border:1px solid #e2e8f0;border-radius:12px;padding:16px"><h2 style="margin-top:0">Candidate details</h2><p><b>Name:</b> ${escapeEmailHtml(name)}</p><p><b>Email:</b> <a href="mailto:${encodeURIComponent(email)}">${escapeEmailHtml(email)}</a></p><p><b>Mobile:</b> ${escapeEmailHtml(mobile)}</p><p><a href="${escapeEmailHtml(resume)}" style="display:inline-block;background:#2563eb;color:#fff;padding:11px 16px;border-radius:8px;text-decoration:none">View candidate resume</a></p></div><p style="font-size:12px;color:#64748b">The candidate consented to share these details with your company for this application. Replying to this message replies directly to the candidate.</p></div>`,
          });
          await db.query("UPDATE applications SET employer_delivery_status='sent', employer_delivered_at=NOW(), employer_delivery_error=NULL, updated_at=NOW() WHERE id=$1", [applicationId]);
        } catch (error) {
          console.error("Employer application delivery failed:", error.message);
          await db.query("UPDATE applications SET employer_delivery_status='failed', employer_delivery_error=$2, updated_at=NOW() WHERE id=$1", [applicationId, cleanText(error.message, 500)]);
        }
      })();
    }

  } catch (err) {
    console.log("APPLY ERROR:", err);
    res.status(500).json({ error: "Application failed" });
  }
});

app.delete("/api/applications/:id", verifyToken, async (req, res) => {
 const id = parseInt(req.params.id);

  try {
    const application = await db.query("SELECT id, candidate_user_id, email, status FROM applications WHERE id=$1", [id]);
    if (!application.rows.length) return res.status(404).json({ error: "Application not found." });
    const isAdminUser = ["admin", "superadmin"].includes(req.user.role);
    const isOwner = application.rows[0].candidate_user_id === req.user.id || (!application.rows[0].candidate_user_id && application.rows[0].email === req.user.email);
    if (!isAdminUser && !isOwner) return res.status(403).json({ error: "You cannot change this application." });

    if (isAdminUser) {
      await db.query("DELETE FROM applications WHERE id=$1", [id]);
      return res.json({ message: "Application deleted." });
    }

    if (application.rows[0].status === "Withdrawn") return res.status(400).json({ error: "This application is already withdrawn." });
    await db.query("UPDATE applications SET status='Withdrawn', updated_at=NOW() WHERE id=$1", [id]);
    await db.query("INSERT INTO application_status_history (application_id, status, note, changed_by_user_id) VALUES ($1, 'Withdrawn', 'Withdrawn by candidate', $2)", [id, req.user.id]);
    res.json({ message: "Application withdrawn.", status: "Withdrawn" });
  } catch (err) {
    console.log(err);
    res.status(500).send("Error deleting application");
  }
});

app.post("/api/save-job", verifyToken, async (req, res) => {
  try {
    if (req.user.role !== "user") return res.status(403).json({ error: "Candidate access required." });
    const target = normalizeSavedJobTarget(req.body);
    if (!target) return res.status(400).json({ error: "Choose a valid job to save." });
    const result = await db.query(`INSERT INTO saved_jobs (user_id,job_id,external_job_id,source,title,company,location)
      SELECT $1,$2,$3,$4,$5,$6,$7
      WHERE NOT EXISTS (SELECT 1 FROM saved_jobs WHERE user_id=$1 AND (($2::int IS NOT NULL AND job_id=$2) OR ($3::text IS NOT NULL AND external_job_id=$3 AND source=$4)))
      RETURNING *`, [req.user.id, target.jobId, target.externalJobId, target.source, cleanText(req.body.title, 300) || null, cleanText(req.body.company, 200) || null, cleanText(req.body.location, 300) || null]);
    res.status(result.rows.length ? 201 : 200).json({ message: result.rows.length ? "Job saved" : "Job already saved", saved: true });
  } catch (err) {
    console.log("SAVE JOB ERROR:", err);
    res.status(500).json({ error: "Could not save this job." });
  }
});

app.get("/api/saved-jobs", verifyToken, async (req, res) => {
  try {
    const result = await db.query("SELECT * FROM saved_jobs WHERE user_id=$1 ORDER BY id DESC", [req.user.id]);
    res.json(result.rows);
  } catch (err) {
    console.log(err);
    res.status(500).json({ error: "Could not load saved jobs." });
  }
});

app.get("/api/saved-jobs/:userId", verifyToken, async (req, res) => {
  const result = await db.query("SELECT * FROM saved_jobs WHERE user_id=$1 ORDER BY id DESC", [req.user.id]);
  res.json(result.rows);
});

app.delete("/api/unsave-job", verifyToken, async (req, res) => {
  try {
    const target = normalizeSavedJobTarget(req.body);
    if (!target) return res.status(400).json({ error: "Choose a valid saved job." });
    await db.query("DELETE FROM saved_jobs WHERE user_id=$1 AND (($2::int IS NOT NULL AND job_id=$2) OR ($3::text IS NOT NULL AND external_job_id=$3 AND source=$4))", [req.user.id, target.jobId, target.externalJobId, target.source]);
    res.json({ message: "Job removed from saved jobs", saved: false });
  } catch (err) {
    console.log(err);
    res.status(500).json({ error: "Could not remove this saved job." });
  }
});

app.put("/api/applications/:id", verifyToken, isAdmin, async (req, res) => {
  const { status, note } = req.body;
  const id = req.params.id;

  try {
    if (!applicationStatuses.includes(status)) return res.status(400).json({ error: "Choose a valid application status." });
    const updated = await db.query(
      `UPDATE applications SET status=$1, status_note=$2, updated_at=NOW() WHERE id=$3
       RETURNING id, name, email, jobid, status, status_note`,
      [status, cleanText(note, 1000) || null, id]
    );
    if (!updated.rows.length) return res.status(404).json({ error: "Application not found." });
    const application = updated.rows[0];
    await db.query("INSERT INTO application_status_history (application_id, status, note, changed_by_user_id) VALUES ($1,$2,$3,$4)", [application.id, status, application.status_note, req.user.id]);
    res.json({ message: "Status updated.", application });

    (async () => {
      try {
        const job = await db.query("SELECT title, company FROM jobs WHERE id=$1", [application.jobid]);
        const title = job.rows[0]?.title || "your application";
        const company = job.rows[0]?.company || "the employer";
        await resend.emails.send({ from: "Marketlence Jobs <care@marketlence.com>", to: application.email, subject: `Application update: ${title}`, html: `<div style="font-family:Arial,sans-serif;max-width:600px"><h2>Application update</h2><p>Hello ${cleanText(application.name, 120) || "there"},</p><p>Your application for <b>${cleanText(title, 300)}</b> at <b>${cleanText(company, 200)}</b> is now: <b>${status}</b>.</p>${application.status_note ? `<p><b>Note:</b> ${cleanText(application.status_note, 1000)}</p>` : ""}<p>Sign in to Marketlence Jobs to view your application tracker.</p></div>` });
      } catch (error) { console.error("Application status email failed:", error.message); }
    })();
  } catch (err) {
    console.log(err);
    res.status(500).send("Error updating status");
  }
});


app.post("/api/login", async (req, res) => {
  const { email, password } = req.body;

  try {
    const cleanEmail = email.toLowerCase().trim();

const user = await db.query(
  "SELECT * FROM users WHERE LOWER(email) = $1 AND role IN ('user','admin','superadmin') ORDER BY CASE WHEN role = 'user' THEN 0 ELSE 1 END, id ASC LIMIT 1",
  [cleanEmail]
);

    if (user.rows.length === 0) {
      return res.status(401).json({
        error: "Invalid email"
      });
    }
    const validPassword = await bcrypt.compare(
      password,
      user.rows[0].password
    );

    if (!validPassword) {
      return res.status(401).json({
        error: "Invalid password"
      });
    }

    if (
  (user.rows[0].role === "admin" ||
   user.rows[0].role === "superadmin") &&
  !user.rows[0].is_approved
) {
  return res.status(403).json({
    error: "Approval pending ⏳"
  });
}

    const token = jwt.sign(
  {
    id: user.rows[0].id,
    email: user.rows[0].email,
    role: user.rows[0].role   // ✅ ADD THIS
  },
   process.env.JWT_SECRET
);

    res.json({
  token,
  role: user.rows[0].role,
  userId: user.rows[0].id,
 username: user.rows[0].username  // ✅ ADD THIS
});

  } catch (err) {
    console.log(err);
    res.status(500).send("Login error");
  }
});
app.put("/api/jobs/:id", verifyToken, isAdmin, async (req, res) => {
  const id = req.params.id;
  const {
    title,
    company,
    location,
    salary,
    experience,
    skills,
    description,
    type,
    mode,
    applyEnabled = true,
    applyLink = null,
    jobCategory = null,
    lastDate = null,
  } = req.body;

  try {
    const result = await db.query(
      `UPDATE jobs
       SET title = $1, company = $2, location = $3, salary = $4,
           experience = $5, skills = $6, description = $7, type = $8,
           mode = $9, apply_enabled = $10, apply_link = $11, job_category = $12, last_date = $13
       WHERE id = $14
       RETURNING *`,
      [
        title,
        company,
        location,
        salary,
        experience,
        skills,
        description,
        type,
        mode,
        applyEnabled !== false,
        applyLink?.trim() || null,
        ["Private", "Government"].includes(jobCategory) ? jobCategory : null,
        lastDate?.trim() || null,
        id,
      ]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Job not found" });
    }

    res.json({ message: "Job updated successfully", job: result.rows[0] });
  } catch (err) {
    console.log("Could not update job:", err);
    res.status(500).json({ error: "Could not update job" });
  }
});

app.delete("/api/jobs/:id", verifyToken, isAdmin, async (req, res) => {
  const id = req.params.id;

  try {
    await db.query(
      "DELETE FROM jobs WHERE id = $1",
      [id]
    );

    res.send("Job deleted ✅");
  } catch (err) {
    console.log(err);
    res.status(500).send("Error deleting job");
  }
});

// Super-admin-only archive cleanup. A preview is required in the UI and the
// destructive request itself must include an exact confirmation phrase.
app.get("/api/superadmin/jobs-cleanup-preview", verifyToken, isSuperAdmin, async (req, res) => {
  const before = String(req.query.before || "");
  const includeEmployerJobs = String(req.query.includeEmployerJobs || "false") === "true";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(before)) return res.status(400).json({ error: "Choose a valid cutoff date." });
  try {
    const filter = includeEmployerJobs ? "" : "AND employer_id IS NULL";
    const [count, examples] = await Promise.all([
      db.query(`SELECT COUNT(*)::int AS count FROM jobs WHERE posted_at < $1::date ${filter}`, [before]),
      db.query(`SELECT id,title,company,location,posted_at FROM jobs WHERE posted_at < $1::date ${filter} ORDER BY posted_at ASC NULLS FIRST LIMIT 8`, [before]),
    ]);
    res.json({ before, includeEmployerJobs, count: count.rows[0].count, examples: examples.rows });
  } catch (error) { console.error("Job cleanup preview failed:", error.message); res.status(500).json({ error: "Could not prepare the cleanup preview." }); }
});

app.delete("/api/superadmin/jobs-before-date", verifyToken, isSuperAdmin, async (req, res) => {
  const before = String(req.body?.before || "");
  const includeEmployerJobs = req.body?.includeEmployerJobs === true;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(before)) return res.status(400).json({ error: "Choose a valid cutoff date." });
  if (String(req.body?.confirmation || "") !== `DELETE ${before}`) return res.status(400).json({ error: `Type DELETE ${before} to confirm this cleanup.` });
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const filter = includeEmployerJobs ? "" : "AND employer_id IS NULL";
    const selected = await client.query(`SELECT id FROM jobs WHERE posted_at < $1::date ${filter} FOR UPDATE`, [before]);
    const ids = selected.rows.map((row) => row.id);
    if (!ids.length) { await client.query("COMMIT"); return res.json({ message: "No jobs matched that cleanup rule.", deleted: 0 }); }
    // Clear records that are directly tied to selected jobs first, preserving
    // database consistency even when application data exists.
    const applicationIds = await client.query("SELECT id FROM applications WHERE jobid = ANY($1::int[])", [ids]);
    const apps = applicationIds.rows.map((row) => row.id);
    if (apps.length) {
      await client.query("DELETE FROM application_status_history WHERE application_id = ANY($1::int[])", [apps]);
      await client.query("DELETE FROM application_messages WHERE application_id = ANY($1::int[])", [apps]);
      await client.query("DELETE FROM application_document_requests WHERE application_id = ANY($1::int[])", [apps]);
      await client.query("DELETE FROM applications WHERE id = ANY($1::int[])", [apps]);
    }
    await client.query("DELETE FROM saved_jobs WHERE job_id = ANY($1::int[])", [ids]);
    await client.query("DELETE FROM job_alert_notifications WHERE job_id = ANY($1::int[])", [ids]);
    await client.query("DELETE FROM employer_job_events WHERE job_id = ANY($1::int[])", [ids]);
    await client.query("DELETE FROM featured_job_events WHERE job_id = ANY($1::int[])", [ids]);
    await client.query("DELETE FROM employer_notifications WHERE job_id = ANY($1::int[])", [ids]);
    await client.query("DELETE FROM employer_feature_payments WHERE job_id = ANY($1::int[])", [ids]);
    await client.query("DELETE FROM jobs WHERE id = ANY($1::int[])", [ids]);
    await client.query("COMMIT");
    res.json({ message: `${ids.length} job(s) deleted permanently.`, deleted: ids.length, before, includeEmployerJobs });
  } catch (error) {
    await client.query("ROLLBACK"); console.error("Job cleanup failed:", error.message); res.status(500).json({ error: "Could not complete the job cleanup. Nothing was deleted." });
  } finally { client.release(); }
});

const marketlenceEmployeeStatuses = new Set(["Active", "On leave", "Probation", "Inactive"]);
const marketlenceTaskStatuses = new Set(["To do", "In progress", "Blocked", "Done"]);
const marketlenceTaskPriorities = new Set(["Low", "Medium", "High", "Urgent"]);
async function ensureInternalCrmReady(_req, res, next) {
  try { await ensureMarketlenceCrmTables(); next(); }
  catch (error) { console.error("Internal CRM setup failed:", error.message); res.status(500).json({ error: "Could not prepare the MarketLence People CRM." }); }
}

app.get("/api/internal-crm/overview", verifyToken, isSuperAdmin, ensureInternalCrmReady, async (_req, res) => {
  try {
    const [employees, tasks, metrics] = await Promise.all([
      db.query("SELECT * FROM marketlence_employees ORDER BY employment_status='Active' DESC, full_name ASC"),
      db.query("SELECT t.*, e.full_name AS employee_name, e.department AS employee_department FROM marketlence_employee_tasks t LEFT JOIN marketlence_employees e ON e.id=t.employee_id ORDER BY CASE WHEN t.status='Done' THEN 1 ELSE 0 END, t.due_date ASC NULLS LAST, t.created_at DESC LIMIT 250"),
      db.query("SELECT (SELECT COUNT(*)::int FROM marketlence_employees) AS total_people, (SELECT COUNT(*)::int FROM marketlence_employees WHERE employment_status='Active') AS active_people, (SELECT COUNT(*)::int FROM marketlence_employees WHERE employment_status='On leave') AS on_leave, (SELECT COUNT(*)::int FROM marketlence_employee_tasks WHERE status <> 'Done') AS open_tasks, (SELECT COUNT(*)::int FROM marketlence_employee_tasks WHERE status <> 'Done' AND due_date < CURRENT_DATE) AS overdue_tasks"),
    ]);
    res.json({ employees: employees.rows, tasks: tasks.rows, metrics: metrics.rows[0] });
  } catch (error) { console.error("Internal CRM overview failed:", error.message); res.status(500).json({ error: "Could not load the MarketLence People CRM." }); }
});

app.post("/api/internal-crm/employees", verifyToken, isSuperAdmin, ensureInternalCrmReady, async (req, res) => {
  const body = req.body || {}; const fullName = cleanText(body.fullName, 180); const email = String(body.workEmail || "").toLowerCase().trim();
  if (!fullName) return res.status(400).json({ error: "Employee name is required." });
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: "Enter a valid work email." });
  try {
    const result = await db.query("INSERT INTO marketlence_employees (full_name,work_email,mobile,department,designation,employment_status,work_mode,joining_date,manager_name,performance_score,notes) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *", [fullName, email || null, cleanText(body.mobile,40) || null, cleanText(body.department,120) || null, cleanText(body.designation,160) || null, marketlenceEmployeeStatuses.has(body.employmentStatus) ? body.employmentStatus : "Active", ["Remote","Hybrid","Onsite"].includes(body.workMode) ? body.workMode : "Hybrid", body.joiningDate || null, cleanText(body.managerName,180) || null, Math.max(0, Math.min(Number(body.performanceScore) || 0, 100)), cleanText(body.notes,4000) || null]);
    res.status(201).json(result.rows[0]);
  } catch (error) { if (error.code === "23505") return res.status(409).json({ error: "An employee with this email already exists." }); res.status(500).json({ error: "Could not add employee." }); }
});

app.patch("/api/internal-crm/employees/:id", verifyToken, isSuperAdmin, ensureInternalCrmReady, async (req, res) => {
  const body = req.body || {}; const fullName = cleanText(body.fullName, 180); const email = String(body.workEmail || "").toLowerCase().trim();
  if (!fullName) return res.status(400).json({ error: "Employee name is required." });
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: "Enter a valid work email." });
  try {
    const result = await db.query("UPDATE marketlence_employees SET full_name=$1,work_email=$2,mobile=$3,department=$4,designation=$5,employment_status=$6,work_mode=$7,joining_date=$8,manager_name=$9,performance_score=$10,notes=$11,updated_at=NOW() WHERE id=$12 RETURNING *", [fullName, email || null, cleanText(body.mobile,40) || null, cleanText(body.department,120) || null, cleanText(body.designation,160) || null, marketlenceEmployeeStatuses.has(body.employmentStatus) ? body.employmentStatus : "Active", ["Remote","Hybrid","Onsite"].includes(body.workMode) ? body.workMode : "Hybrid", body.joiningDate || null, cleanText(body.managerName,180) || null, Math.max(0, Math.min(Number(body.performanceScore) || 0, 100)), cleanText(body.notes,4000) || null, req.params.id]);
    if (!result.rows.length) return res.status(404).json({ error: "Employee not found." });
    res.json(result.rows[0]);
  } catch (error) { if (error.code === "23505") return res.status(409).json({ error: "An employee with this email already exists." }); res.status(500).json({ error: "Could not update employee." }); }
});

app.post("/api/internal-crm/tasks", verifyToken, isSuperAdmin, ensureInternalCrmReady, async (req, res) => {
  const body = req.body || {}; const title = cleanText(body.title, 240); const employeeId = Number(body.employeeId) || null;
  if (!title) return res.status(400).json({ error: "Task title is required." });
  if (employeeId && !(await db.query("SELECT id FROM marketlence_employees WHERE id=$1", [employeeId])).rows.length) return res.status(404).json({ error: "Assigned employee was not found." });
  try {
    const result = await db.query("INSERT INTO marketlence_employee_tasks (employee_id,title,description,status,priority,due_date,created_by) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *", [employeeId, title, cleanText(body.description,4000) || null, marketlenceTaskStatuses.has(body.status) ? body.status : "To do", marketlenceTaskPriorities.has(body.priority) ? body.priority : "Medium", body.dueDate || null, req.user.id]);
    res.status(201).json(result.rows[0]);
  } catch (error) { console.error("Internal CRM task creation failed:", error.message); res.status(500).json({ error: "Could not create task." }); }
});

app.patch("/api/internal-crm/tasks/:id", verifyToken, isSuperAdmin, ensureInternalCrmReady, async (req, res) => {
  const body = req.body || {}; const task = (await db.query("SELECT * FROM marketlence_employee_tasks WHERE id=$1", [req.params.id])).rows[0];
  if (!task) return res.status(404).json({ error: "Task not found." });
  const status = marketlenceTaskStatuses.has(body.status) ? body.status : task.status;
  const priority = marketlenceTaskPriorities.has(body.priority) ? body.priority : task.priority;
  const result = await db.query("UPDATE marketlence_employee_tasks SET status=$1, priority=$2, due_date=$3, updated_at=NOW() WHERE id=$4 RETURNING *", [status, priority, body.dueDate || null, task.id]);
  res.json(result.rows[0]);
});
const PORT = process.env.PORT || 5000;

app.post(
  "/api/upload-resume",
  upload.single("resume"),
  (req, res) => {

    console.log("RESUME FILE:", req.file);

    res.json({
      message: "Resume uploaded ✅",
      file: req.file.path || req.file.secure_url
    });
  }
);

app.post("/api/upload-image", upload.single("image"), (req, res) => {
  console.log("FILE FULL:", req.file); // 👈 add this

  res.json({
    message: "Image uploaded ✅",
    file: req.file.path // ✅ ADD THIS LINE
  });
});


app.get("/api/shortlist/:userId", async (req, res) => {
  const { userId } = req.params;

  try {
    const result = await db.query(
      `SELECT a.* FROM applications a
       JOIN shortlisted s ON a.id = s.application_id
       WHERE s.user_id = $1`,
      [userId]
    );

    res.json(result.rows);
  } catch (err) {
    console.log(err);
    res.status(500).send("Error");
  }
});

app.delete("/api/shortlist/:id", async (req, res) => {
  const id = req.params.id;

  try {
    await db.query(
      "DELETE FROM shortlisted WHERE application_id = $1",
      [id]
    );

    res.send("Removed ❌");
  } catch (err) {
    console.log(err);
    res.status(500).send("Error");
  }
});

app.get("/api/dashboard-stats/:userId", verifyToken, async (req, res) => {
  try {
    res.json(await getCandidateDashboardStats(db, req.user));
  } catch (err) {
    console.log("DASHBOARD ERROR:", err);
    res.status(500).json({ error: "Dashboard error ❌" });
  }
});


app.get("/api/recent-applications", verifyToken, isAdmin, async (req, res) => {

  try {

    const result = await db.query(`
  SELECT
    applications.id,
    applications.name,
    applications.status,
    COALESCE(jobs.title, 'No Title') AS title,
    COALESCE(jobs.company, 'Unknown') AS company
  FROM applications
  LEFT JOIN jobs
  ON applications.jobid = jobs.id
  ORDER BY applications.id DESC
  LIMIT 5
`);

    res.json(result.rows);

  } catch (err) {

    console.log(err);

    res.status(500).send("Error fetching applications");

  }
});

app.get("/api/fix-jobs", async (req, res) => {

  try {

    await db.query(`
      UPDATE jobs
      SET
        description = 'Build modern React applications.',
        salary = '12 LPA',
        experience = '2 Years',
        skills = 'React, Tailwind',
        mode = 'Remote'
      WHERE id = 1
    `);

    await db.query(`
      UPDATE jobs
      SET
        description = 'Analyze business data and generate insights.',
        salary = '10 LPA',
        experience = '1 Year',
        skills = 'Python, SQL, Power BI',
        mode = 'Hybrid'
      WHERE id = 2
    `);

    res.send("Jobs updated ✅");

  } catch (err) {

    console.log(err);

    res.status(500).send("Error updating jobs");

  }

});

app.get("/api/applications/check", verifyToken, async (req, res) => {
  const { jobId } = req.query;
  try {
    const result = await db.query(
      "SELECT id FROM applications WHERE jobid = $1 AND (candidate_user_id = $2 OR (candidate_user_id IS NULL AND LOWER(email) = LOWER($3))) AND status <> 'Withdrawn' LIMIT 1",
      [jobId, req.user.id, req.user.email]
    );

    res.json({ applied: result.rows.length > 0 });
  } catch (err) {
    console.log(err);
    res.status(500).send("Error checking application");
  }
});

app.delete(
  "/api/applications",
  verifyToken,
  isSuperAdmin,
  async (req, res) => {
    try {
      await db.query("DELETE FROM applications");
      res.send("All deleted");
    } catch (err) {
      res.status(500).send("Error");
    }
  }
);

app.post("/api/chatbot-response", async (req, res) => {
  const { applicationId, question, answer } = req.body;

  try {
   console.log("Request received");

    const appId = parseInt(applicationId);

    if (!appId || !question || !answer) {
      return res.status(400).send("Invalid data ❌");
    }

    await db.query(
      `
      INSERT INTO chatbot_responses (application_id, question, answer)
      VALUES ($1, $2, $3)
      `,
      [appId, question, answer]
    );

    res.send("Saved ✅");

  } catch (err) {
    console.log("CHATBOT ERROR:", err.message);
    res.status(500).send("Error");
  }
});


app.get("/api/chatbot-response/:id", async (req, res) => {
  console.log("Fetching chatbot for ID:", req.params.id); // 👈 ADD
  try {

    const appId = parseInt(req.params.id)
    
    const result = await db.query(
  "SELECT * FROM chatbot_responses WHERE application_id = $1",
  [appId]
    );

      console.log("DB RESULT:", result.rows); // 👈 ADD

    res.json(result.rows);
  } catch (err) {
    console.log(err);
    res.status(500).send("Error");
  }
});

app.post(
  "/api/resume-match",
  upload.single("resume"),
  async (req, res) => {

    try {

      const { jobSkills } = req.body; // ✅ ADD THIS

      if (!req.file) {
        return res.status(400).send("No file uploaded");
      }

      if (req.file.size > 2 * 1024 * 1024) {
  return res.status(400).send("File too large");
}

      const fileUrl =
        req.file.secure_url ||
        req.file.path;

      const publicUrl = fileUrl.replace(
        "/upload/",
        "/upload/fl_attachment/"
      );

      const response = await axios.get(
        publicUrl,
        { responseType: "arraybuffer" }
      );

      console.log("PDF DOWNLOADED");

      const pdfData = await pdfParse(
        Buffer.from(response.data)
      );

      console.log("PDF PARSED");

      const resumeText =
        pdfData.text.toLowerCase();

      const skillsArray =
        (jobSkills || "")
          .toLowerCase()
          .split(",");

      let matchedSkills = 0;

      skillsArray.forEach((skill) => {
        if (resumeText.includes(skill.trim())) {
          matchedSkills++;
        }
      });

      const score = Math.round(
        (matchedSkills / skillsArray.length) * 100
      );

      res.json({ score });

    } catch (err) {
      console.log("RESUME MATCH ERROR:", err);
      res.status(500).send("Match failed");
    }

  }
);

app.post("/api/shortlist", async (req, res) => {
  const { applicationId, userId } = req.body;

  try {
    await db.query(
      "INSERT INTO shortlisted (application_id, user_id) VALUES ($1, $2)",
      [applicationId, userId]
    );

    res.send("Added to shortlist ✅");
  } catch (err) {
    console.log(err);
    res.status(500).send("Error");
  }
});


app.get("/api/applications/:id/history", verifyToken, async (req, res) => {
  const id = parseInt(req.params.id);
  try {
    const application = await db.query("SELECT id, candidate_user_id, email FROM applications WHERE id=$1", [id]);
    if (!application.rows.length) return res.status(404).json({ error: "Application not found." });
    const isAdminUser = ["admin", "superadmin"].includes(req.user.role);
    const isOwner = application.rows[0].candidate_user_id === req.user.id || (!application.rows[0].candidate_user_id && application.rows[0].email === req.user.email);
    if (!isAdminUser && !isOwner) return res.status(403).json({ error: "You cannot view this application." });
    const history = await db.query("SELECT status, note, created_at FROM application_status_history WHERE application_id=$1 ORDER BY created_at ASC", [id]);
    res.json(history.rows);
  } catch (err) { console.error("Application history error:", err); res.status(500).json({ error: "Could not load application history." }); }
});

app.get("/api/applications/:id", verifyToken, async (req, res) => {
  const id = req.params.id;

  try {
    const result = await db.query(
      "SELECT * FROM applications WHERE id = $1",
      [id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Application not found" });
    }

    const application = result.rows[0];
    const isAdminUser = ["admin", "superadmin"].includes(req.user.role);
    const isOwner = application.candidate_user_id === req.user.id || (!application.candidate_user_id && application.email === req.user.email);
    if (!isAdminUser && !isOwner) return res.status(403).json({ error: "You cannot view this application." });
    res.json(application);

  } catch (err) {
    console.log(err);
    res.status(500).send("Error fetching application");
  }
});

app.get("/api/jobs/:id", async (req, res) => {
  const id = parseInt(req.params.id);

  try {
    const result = await db.query(
      "SELECT j.*, p.logo_url AS company_logo, p.website AS company_website, COALESCE(u.employer_verified,FALSE) AS employer_verified, COALESCE(u.employer_email_verified,FALSE) AS employer_email_verified FROM jobs j LEFT JOIN employer_profiles p ON p.user_id=j.employer_id LEFT JOIN users u ON u.id=j.employer_id WHERE j.id = $1 AND (j.employer_id IS NULL OR j.employer_status = 'Live') AND (j.employer_id IS NULL OR COALESCE(j.feature_requested_plan, '') = '' OR j.is_featured = TRUE)",
      [id]
    );

    if (result.rows.length === 0) {
      return res.status(404).send("Job not found ❌");
    }

    const job = result.rows[0];

    let questions = [];

        // 🔥 SAFE PARSE
    try {
      if (typeof job.chatbot_questions === "string") {
        questions = JSON.parse(job.chatbot_questions);
      } else if (Array.isArray(job.chatbot_questions)) {
        questions = job.chatbot_questions;
      } else {
        questions = [];
      }
    } catch (err) {
      console.log("PARSE ERROR:", err);
      questions = [];
    }

    res.json({
      ...job,
      chatbot_questions: questions
    });

  } catch (err) {
    console.log("GET JOB ERROR:", err);
    res.status(500).send("Error fetching job");
  }
});


app.post("/api/send-email-otp", async (req, res) => {
  const cleanEmail = String(req.body.email || "").toLowerCase().trim();
  if (!/^\S+@\S+\.\S+$/.test(cleanEmail)) {
    return res.status(400).json({ error: "Enter a valid email address." });
  }
  if (!process.env.RESEND_API_KEY) return res.status(503).json({ error: "Email verification is temporarily unavailable. Please use Google or try again later." });

  const existingUser = await db.query("SELECT id FROM users WHERE email = $1", [cleanEmail]);
  if (existingUser.rows.length) {
    return res.status(409).json({ error: "An account already exists for this email. Sign in instead." });
  }

  // 🚫 RATE LIMIT CHECK
  if (
    lastRequest[cleanEmail] &&
    Date.now() - lastRequest[cleanEmail] < 60000
  ) {
    return res.status(429).json({
      error: "Wait before requesting again ⏳"
    });
  }

  const otp = Math.floor(100000 + Math.random() * 900000);

    try {
    await sendMarketlenceEmail({
      from: "Marketlence Jobs <care@marketlence.com>",
      to: cleanEmail,
      subject: "Your MarketLence Jobs verification code",
      html: `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#172033"><h1 style="color:#2563eb">MarketLence Jobs</h1><h2>Verify your email</h2><p>Use this code to finish creating your free account:</p><p style="font-size:30px;font-weight:700;letter-spacing:6px">${otp}</p><p>This code expires in 5 minutes. If you did not request it, you can ignore this email.</p></div>`
    });

    await db.query(
  "INSERT INTO otps (email, otp, expires) VALUES ($1,$2,$3) ON CONFLICT (email) DO UPDATE SET otp=$2, expires=$3",
  [cleanEmail, otp, Date.now() + 5 * 60 * 1000]
);
    lastRequest[cleanEmail] = Date.now();
   
    res.json({ message: "Verification code sent. Check your inbox and spam folder." });

  } catch (err) {
    console.error("Candidate verification email was not accepted:", err.code || "provider_error");
    res.status(502).json({ error: "We could not send the verification code. Check the email address or try Google sign-in." });
  }
});

app.post("/api/verify-email-otp", async (req, res) => {
  const { username, email, password, otp, jobAlertsEnabled = false } = req.body;
  const cleanEmail = String(email || "").toLowerCase().trim();
  const cleanUsername = cleanText(username, 120);
  if (!cleanUsername || !/^\S+@\S+\.\S+$/.test(cleanEmail) || String(password || "").length < 8 || !/^\d{6}$/.test(String(otp || ""))) {
    return res.status(400).json({ error: "Enter your name, a valid email, an 8+ character password, and the six-digit code." });
  }
  const result = await db.query(
  "SELECT * FROM otps WHERE email = $1",
  [cleanEmail]
);

const record = result.rows[0];



  // Public registration creates candidate accounts only. Admin accounts are
  // provisioned internally and cannot be requested by a browser payload.
  const role = "user";
  const isApproved = true;

  if (!record) {
    return res.status(400).json({ error: "OTP not found ❌" });
  }

  if (Date.now() > Number(record.expires)) {
    return res.status(400).json({ error: "OTP expired ⏳" });
  }

  if (String(record.otp) !== String(otp)) {
    return res.status(400).json({ error: "Invalid OTP ❌" });
  }

  try {
    const existingUser = await db.query(
      "SELECT * FROM users WHERE email = $1",
      [cleanEmail]
    );

    if (existingUser.rows.length > 0) {
      return res.status(400).json({ error: "User already exists ❌" });
    }

   
    const hashedPassword = await bcrypt.hash(password, 10);

    const createdUser = await db.query(
      "INSERT INTO users (username, email, password, role, is_approved) VALUES ($1,$2,$3,$4,$5) RETURNING id",
      [cleanUsername, cleanEmail, hashedPassword, role, isApproved]
    );
    if (role === "user") await db.query("INSERT INTO candidate_job_alert_preferences (candidate_id,email_enabled,consent_at,consent_source) VALUES ($1,$2,CASE WHEN $2 THEN NOW() ELSE NULL END,$3) ON CONFLICT (candidate_id) DO NOTHING", [createdUser.rows[0].id, Boolean(jobAlertsEnabled), jobAlertsEnabled ? "signup" : null]);

   await db.query("DELETE FROM otps WHERE email = $1", [cleanEmail]);

    const userId = createdUser.rows[0].id;
    const token = jwt.sign({ id: userId, email: cleanEmail, role }, process.env.JWT_SECRET);
    res.json({ message: "Signup successful ✅", token, isNewUser: true, userId, role, username: cleanUsername, email: cleanEmail });

  } catch (err) {
    console.log(err);
    res.status(500).send("Signup error");
  }
});

app.put("/api/approve-admin/:id", verifyToken, isSuperAdmin, async (req, res) => {
  const id = req.params.id;

  await db.query(
    "UPDATE users SET is_approved = true WHERE id = $1",
    [id]
  );

  res.send("Approved ✅");
});

app.delete("/api/reject-admin/:id", verifyToken, isSuperAdmin, async (req, res) => {
  const id = req.params.id;

  await db.query(
    "DELETE FROM users WHERE id = $1",
    [id]
  );

  res.send("Rejected ❌");
});

app.post("/api/reset-password", async (req, res) => {
  const { email, otp, newPassword } = req.body;

  const cleanEmail = email.toLowerCase().trim();

  try {
    const result = await db.query(
      "SELECT * FROM otps WHERE email = $1",
      [cleanEmail]
    );

    const record = result.rows[0];

    if (!record) {
      return res.status(400).json({ error: "OTP not found ❌" });
    }

    if (Date.now() > Number(record.expires)) {
      return res.status(400).json({ error: "OTP expired ⏳" });
    }

    if (String(record.otp) !== String(otp)) {
      return res.status(400).json({ error: "Invalid OTP ❌" });
    }

    const hashedPassword = await bcrypt.hash(newPassword, 10);

    const userCheck = await db.query(
  "SELECT * FROM users WHERE email = $1",
  [cleanEmail]
);

if (userCheck.rows.length === 0) {
  return res.status(400).json({ error: "User not found ❌" });
}

    await db.query(
      "UPDATE users SET password = $1 WHERE email = $2",
      [hashedPassword, cleanEmail]
    );

    await db.query("DELETE FROM otps WHERE email = $1", [cleanEmail]);

    res.json({ message: "Password reset successful ✅" });

  } catch (err) {
    console.log(err);
    res.status(500).send("Reset failed");
  }
});

app.get("/api/applications", verifyToken, async (req, res) => {
  try {
    res.json(await getVisibleApplications(db, req.user));
  } catch (err) {
    console.log(err);
    res.status(500).send("Error fetching applications");
  }
});

app.post(
  "/api/extract-resume",
  resumeTextUpload.single("resume"),
  async (req, res) => {
    try {
      if (!req.file) return res.status(400).json({ message: "Please choose a resume first." });

      const file = req.file;
      const filename = String(file.originalname || "").toLowerCase();
      let text = "";

      if (file.mimetype === "application/pdf" || filename.endsWith(".pdf")) {
        text = (await pdfParse(file.buffer)).text;
      } else if (file.mimetype.includes("wordprocessingml") || filename.endsWith(".docx")) {
        text = (await mammoth.extractRawText({ buffer: file.buffer })).value;
      } else if (file.mimetype === "text/plain" || filename.endsWith(".txt")) {
        text = file.buffer.toString("utf8");
      } else {
        return res.status(400).json({ message: "Please upload a PDF, DOCX, or TXT resume." });
      }

      if (!text.trim()) return res.status(400).json({ message: "No readable text was found in this resume." });
      if (!process.env.OPENAI_API_KEY) return res.status(503).json({ message: "Resume auto-fill is not configured yet." });

      const completion = await openai.chat.completions.create({
        model: "gpt-4o-mini",
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content: "Extract resume information into JSON only. Use keys skills (array or comma-separated text), education, experience, and projects (array or text). Keep the values concise and do not invent information."
          },
          { role: "user", content: text.slice(0, 18000) }
        ]
      });

      const extracted = JSON.parse(completion.choices?.[0]?.message?.content || "{}");
      res.json({ ...extracted, text });
    } catch (err) {
      console.error("Profile resume extraction failed:", err.message);
      res.status(500).json({ message: "We could not read that resume. Try a text-based PDF, DOCX, or TXT file." });
    }
  }
);

app.get("/api/recommended-jobs/:skills", async (req, res) => {
  const skills = req.params.skills.toLowerCase();

  try {
    const result = await db.query(
      "SELECT * FROM jobs"
    );

    const jobs = result.rows.filter(job =>
      job.skills?.toLowerCase().includes(
        skills.split(",")[0].trim()
      )
    );

    res.json(jobs);

  } catch (err) {
    console.log(err);
    res.status(500).send("Error");
  }
});

app.put("/api/profile", verifyToken, async (req, res) => {
  try {
    const {
      bio,
      skills,
      education,
      experience,
      projects,
      profilePic,
      resume
    } = req.body;

    await db.query(
      `
      UPDATE users
      SET
        bio = $1,
        skills = $2,
        education = $3,
        experience = $4,
        projects = $5,
        profile_pic = $6,
        resume_url = $7
      WHERE id = $8
      `,
      [
        bio,
        skills,
        education,
        experience,
        projects,
        profilePic,
        resume,
        req.user.id
      ]
    );

    res.json({ success: true });

  } catch (err) {
    console.log(err);
    res.status(500).json({ error: err.message });
  }
});

app.get("/api/profile", verifyToken, async (req, res) => {
  try {
    const result = await db.query(
      `SELECT id, username, email, bio, skills, education, experience,
              projects, profile_pic, resume_url
       FROM users WHERE id = $1`,
      [req.user.id]
    );
    if (!result.rows[0]) return res.status(404).json({ error: "Profile not found" });
    res.json(result.rows[0]);

  } catch (err) {
    console.log(err);
    res.status(500).json({ error: err.message });
  }
});

app.get("/api/profile/:id", verifyToken, async (req, res) => {
  try {
    const requestedId = Number(req.params.id);
    const isAdmin = ["admin", "superadmin"].includes(req.user.role);
    if (requestedId !== Number(req.user.id) && !isAdmin) {
      return res.status(403).json({ error: "You cannot view this profile" });
    }
    const result = await db.query(
      `SELECT id, username, email, bio, skills, education, experience,
              projects, profile_pic, resume_url
       FROM users WHERE id = $1`,
      [requestedId]
    );
    if (!result.rows[0]) return res.status(404).json({ error: "Profile not found" });
    res.json(result.rows[0]);
  } catch (err) {
    console.log(err);
    res.status(500).json({ error: err.message });
  }
});

// India is intentionally excluded. MarketLence shows India opportunities from
// employer/PSU sources that can be reviewed before publishing, not Adzuna.
const adzunaCountries = new Set(["at", "au", "be", "br", "ca", "ch", "de", "es", "fr", "gb", "it", "mx", "nl", "nz", "pl", "sg", "us", "za"]);

app.get("/api/external-jobs", async (req, res) => {
  try {
    console.log("APP_ID:", process.env.ADZUNA_APP_ID);
    console.log("APP_KEY EXISTS:", !!process.env.ADZUNA_APP_KEY);

   const {
  query = "",
  location = "",
  country = "in",
} = req.query;

    // Adzuna only publishes job feeds for these markets. Other countries can
    // still show internal jobs and global sources without triggering a 500 error.
    if (!adzunaCountries.has(String(country).toLowerCase())) {
      return res.json([]);
    }

    const response = await axios.get(
      `https://api.adzuna.com/v1/api/jobs/${country}/search/1`,
      {
        params: {
          app_id: process.env.ADZUNA_APP_ID,
          app_key: process.env.ADZUNA_APP_KEY,
          what: query,
          where: location,
          results_per_page: 20,
        },
      }
    );

    res.json(response.data.results);
  } catch (err) {
    console.log("STATUS:", err.response?.status);
    console.log("DATA:", err.response?.data);
    console.log("MESSAGE:", err.message);

    res.status(500).json({ error: err.message });
  }
});

app.post("/api/google-login", async (req, res) => {
  try {
    const { credential, accountType, employerProfile = {} } = req.body;

    const ticket = await client.verifyIdToken({
      idToken: credential,
      audience: process.env.GOOGLE_CLIENT_ID,
    });

    const payload = ticket.getPayload();

    if (!payload?.email || payload.email_verified !== true) {
      return res.status(401).json({ error: "Google could not verify this email address." });
    }

    const email = payload.email.toLowerCase().trim();
    const name = payload.name;

    // Resolve the role chosen on the sign-in screen first. Historic duplicate
    // candidate/employer rows must not depend on PostgreSQL's row order.
    const requestedRoles = accountType === "employer" ? ["employer", "admin", "superadmin"] : ["user"];
    const existingUser = await db.query(
      "SELECT * FROM users WHERE LOWER(email) = $1 AND role = ANY($2::text[]) ORDER BY CASE WHEN role = 'employer' THEN 0 ELSE 1 END, id ASC LIMIT 1",
      [email, requestedRoles]
    );
    const otherAccount = await db.query(
      "SELECT role FROM users WHERE LOWER(email) = $1 AND NOT(role = ANY($2::text[])) ORDER BY id ASC LIMIT 1",
      [email, requestedRoles]
    );

    let user;

    if (accountType === "employer") {
      if (!existingUser.rows.length && otherAccount.rows.length) {
        return res.status(409).json({ error: "This Google email is already registered as a candidate. Use a different work email for your employer account." });
      }
      if (!existingUser.rows.length) {
        const { fullName, mobile, companyName, website, companyType, industry, companySize, city, state } = employerProfile;
        if (!cleanText(fullName, 120) || !cleanText(companyName, 200) || !cleanText(mobile, 30) || !cleanText(city, 120) || !cleanText(state, 120)) {
          return res.status(400).json({ error: "Complete the employer and company details before using Google." });
        }
        if (website && !/^https:\/\//i.test(String(website))) return res.status(400).json({ error: "Company website must start with https://" });
        const newEmployer = await db.query(
          "INSERT INTO users (username, email, password, role, is_approved, employer_verified, employer_email_verified, employer_email_verified_at) VALUES ($1,$2,$3,'employer',TRUE,TRUE,TRUE,NOW()) RETURNING *",
          [cleanText(fullName, 120), email, "google-auth-employer",]
        );
        user = newEmployer.rows[0];
        await db.query("INSERT INTO employer_profiles (user_id, full_name, mobile, company_name, website, company_type, industry, company_size, city, state, contact_email) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)", [user.id, cleanText(fullName,120), cleanText(mobile,30), cleanText(companyName,200), cleanText(website,300), cleanText(companyType,100), cleanText(industry,120), cleanText(companySize,80), cleanText(city,120), cleanText(state,120), email]);
      } else {
        user = existingUser.rows[0];
        if (user.role === "employer" && user.employer_suspended) return res.status(403).json({ error: "This employer account is suspended." });
      }
    } else if (!existingUser.rows.length && otherAccount.rows.length) {
      return res.status(409).json({ error: "This email belongs to an employer account. Use Employer Login instead." });
    } else if (existingUser.rows.length === 0) {
      const newUser = await db.query(
        `
        INSERT INTO users
        (username, email, password, role, is_approved)
        VALUES ($1,$2,$3,$4,$5)
        RETURNING *
        `,
        [
          name,
          email,
          "google-auth-user",
          "user",
          true
        ]
      );

      user = newUser.rows[0];
    } else {
      user = existingUser.rows[0];
    }

    const token = jwt.sign(
      {
        id: user.id,
        email: user.email,
        role: user.role,
      },
      process.env.JWT_SECRET
    );

    res.json({
      token,
      role: user.role,
      userId: user.id,
      username: user.username,
      email: user.email,
      isNewUser: existingUser.rows.length === 0,
    });

  } catch (err) {
    console.log("GOOGLE LOGIN ERROR:", err);

    res.status(500).json({
      error: "Google Login Failed",
    });
  }
});

app.get("/api/arbeitnow-jobs", async (req, res) => {
  try {
    const { query = "" } = req.query;

    const response = await axios.get(
      "https://www.arbeitnow.com/api/job-board-api"
    );

    let jobs = response.data.data;

    // Optional search filter
    if (query) {
      jobs = jobs.filter(job =>
        job.title.toLowerCase().includes(query.toLowerCase())
      );
    }

    res.json(jobs);

  } catch (err) {
    console.log(err.message);
    res.status(500).json({
      error: "Failed to fetch Arbeitnow jobs"
    });
  }
});

app.get("/api/candidate/job-alerts", verifyToken, async (req, res) => {
  if (req.user.role !== "user") return res.status(403).json({ error: "Candidate access required" });
  const result = await db.query("SELECT * FROM candidate_job_alert_preferences WHERE candidate_id=$1", [req.user.id]);
  res.json(result.rows[0] || { email_enabled: false, frequency: "daily" });
});
app.put("/api/candidate/job-alerts", verifyToken, async (req, res) => {
  if (req.user.role !== "user") return res.status(403).json({ error: "Candidate access required" });
  const body = req.body || {}; const enabled = body.emailEnabled === true; const frequency = ["instant", "daily", "weekly", "off"].includes(body.frequency) ? body.frequency : "daily";
  await db.query("INSERT INTO candidate_job_alert_preferences (candidate_id,email_enabled,frequency,preferred_locations,preferred_categories,preferred_titles,min_salary,experience,work_modes,job_types,consent_at,consent_source,unsubscribed_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,CASE WHEN $2 THEN NOW() ELSE NULL END,CASE WHEN $2 THEN 'candidate-settings' ELSE NULL END,CASE WHEN $2 THEN NULL ELSE NOW() END) ON CONFLICT (candidate_id) DO UPDATE SET email_enabled=$2,frequency=$3,preferred_locations=$4,preferred_categories=$5,preferred_titles=$6,min_salary=$7,experience=$8,work_modes=$9,job_types=$10,consent_at=CASE WHEN $2 AND candidate_job_alert_preferences.email_enabled=FALSE THEN NOW() ELSE candidate_job_alert_preferences.consent_at END,unsubscribed_at=CASE WHEN $2 THEN NULL ELSE NOW() END,updated_at=NOW()", [req.user.id, enabled, enabled ? frequency : "off", cleanText(body.preferredLocations,500), cleanText(body.preferredCategories,300), cleanText(body.preferredTitles,300), cleanText(body.minSalary,80), cleanText(body.experience,80), cleanText(body.workModes,120), cleanText(body.jobTypes,120)]);
  res.json({ message: "Job alert settings updated" });
});
app.get("/api/job-alerts/unsubscribe", async (req, res) => {
  try { const payload = jwt.verify(String(req.query.token || ""), process.env.JWT_SECRET); if (payload.purpose !== "job-alert-unsubscribe") throw new Error("Invalid token"); await db.query("UPDATE candidate_job_alert_preferences SET email_enabled=FALSE, frequency='off', unsubscribed_at=NOW(), updated_at=NOW() WHERE candidate_id=$1", [payload.candidateId]); res.type("html").send("<main style='font-family:Arial;padding:40px'><h1>Job alerts turned off</h1><p>You will no longer receive MarketLence job-alert emails. You can re-enable them from your account settings anytime.</p></main>"); } catch { res.status(400).type("html").send("<p>This unsubscribe link is invalid or has expired.</p>"); }
});

app.get("/api/freelance/projects", async (_req, res) => {
  try {
    const result = await db.query("SELECT p.*, u.username AS client_name FROM freelance_projects p JOIN users u ON u.id=p.client_id WHERE p.status='Open' ORDER BY p.created_at DESC LIMIT 100");
    res.json(result.rows);
  } catch { res.status(500).json({ error: "Could not load freelance projects." }); }
});

app.post("/api/freelance/projects", verifyToken, async (req, res) => {
  try {
    const body = req.body || {};
    const title = cleanText(body.title, 250); const description = cleanText(body.description, 8000);
    if (!title || !description) return res.status(400).json({ error: "Project title and description are required." });
    const result = await db.query("INSERT INTO freelance_projects (client_id,title,description,skills,budget,duration,location) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *", [req.user.id, title, description, cleanText(body.skills, 1000), cleanText(body.budget, 120), cleanText(body.duration, 120), cleanText(body.location, 180)]);
    res.status(201).json(result.rows[0]);
  } catch { res.status(500).json({ error: "Could not post this project." }); }
});

app.get("/api/freelance/profile", verifyToken, async (req, res) => {
  const result = await db.query("SELECT * FROM freelancer_profiles WHERE user_id=$1", [req.user.id]);
  res.json(result.rows[0] || {});
});

app.put("/api/freelance/profile", verifyToken, async (req, res) => {
  try {
    const body = req.body || {};
    await db.query("INSERT INTO freelancer_profiles (user_id,headline,bio,skills,hourly_rate,location,portfolio_url,availability) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (user_id) DO UPDATE SET headline=$2,bio=$3,skills=$4,hourly_rate=$5,location=$6,portfolio_url=$7,availability=$8,updated_at=NOW()", [req.user.id, cleanText(body.headline,180), cleanText(body.bio,5000), cleanText(body.skills,1000), cleanText(body.hourlyRate,80), cleanText(body.location,180), cleanText(body.portfolioUrl,500), cleanText(body.availability,80) || "Available"]);
    res.json({ message: "Freelancer profile saved." });
  } catch { res.status(500).json({ error: "Could not save freelancer profile." }); }
});

function cleanNewsText(value = "") {
  return value
    .replace(/<!\[CDATA\[|\]\]>/g, "")
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();
}

function getRssTag(item, tag) {
  const match = item.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, "i"));
  return match ? cleanNewsText(match[1]) : "";
}

app.get("/api/employment-news", async (req, res) => {
  if (employmentNewsCache.expiresAt > Date.now()) {
    return res.json(employmentNewsCache.items);
  }

  try {
    const response = await axios.get("https://news.google.com/rss/search", {
      params: {
        q: "employment jobs career India",
        hl: "en-IN",
        gl: "IN",
        ceid: "IN:en",
      },
      responseType: "text",
      timeout: 8000,
    });

    const items = [...response.data.matchAll(/<item>([\s\S]*?)<\/item>/gi)]
      .slice(0, 6)
      .map((match) => ({
        title: getRssTag(match[1], "title"),
        link: getRssTag(match[1], "link"),
        publishedAt: getRssTag(match[1], "pubDate"),
      }))
      .filter((item) => item.title && item.link);

    const newsItems = items.length ? items : employmentNewsFallback;
    employmentNewsCache = {
      items: newsItems,
      expiresAt: Date.now() + 15 * 60 * 1000,
    };

    res.json(newsItems);
  } catch (error) {
    console.error("Could not fetch employment news:", error.message);
    employmentNewsCache = {
      items: employmentNewsFallback,
      expiresAt: Date.now() + 5 * 60 * 1000,
    };
    res.json(employmentNewsFallback);
  }
});


const telephony = createTelephony({ db, axios, verifyToken, cleanText });
app.use("/api/telephony/webhooks", telephony.webhook);
app.use("/api/telephony", telephony.router);

// Keep the public API available while the non-critical maintenance work runs.
// The company and visa catalogues contain many sources, and seeding/migrating
// them before app.listen meant a freshly started Railway container could not
// answer /api/jobs for several minutes.
async function initializeBackgroundServices() {
  try {
    await Promise.all([
      ensurePushSubscriptionsTable(),
      ensureJobColumns(),
      ensureApplicationTrackingTables(),
      ensureGovernmentJobAgentTables(),
      ensureCompanyJobAgentTables(),
      ensureVisaJobAgentTables(),
      ensureEmployerPostingTables(),
      ensureHrServiceTables(),
      ensureMarketlenceCrmTables(),
      ensureJobAlertTables(),
      ensureFreelanceTables(),
    ]);

    await telephony.ensureSchema();
    await grantComplimentaryOwnerVisaAccess();
    await deactivateExpiredFeaturedJobs();
    await classifyExistingGovernmentJobs();

    startGovernmentJobAgent();
    startCompanyJobAgent();
    startVisaJobAgent();
    startJobAlertAgent();
    setInterval(() => { void deactivateExpiredFeaturedJobs(); }, 60 * 60 * 1000);
    console.log("Background database setup complete");
  } catch (error) {
    // Do not take down the public jobs site because an optional agent or a
    // one-time schema update has a problem. The error remains visible in
    // Railway logs for follow-up.
    console.error("Background database setup failed:", error);
  }
}

app.get("/api/health", (_req, res) => res.status(200).json({ status: "ok" }));

app.listen(PORT, "0.0.0.0", () => {
  console.log(`Server running on port ${PORT}`);
  void initializeBackgroundServices();
});
