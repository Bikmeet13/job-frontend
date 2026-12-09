import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import axios from "axios";
import { useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import { COUNTRIES } from "../data/countries";

const EDITING_JOB_DRAFT_KEY = "marketlence_admin_editing_job";
const EDITING_JOB_SESSION_KEY = "marketlence_admin_editing_job_session";

const readEditingJobDraft = () => {
  try {
    const savedDraft = sessionStorage.getItem(EDITING_JOB_SESSION_KEY) || localStorage.getItem(EDITING_JOB_DRAFT_KEY);
    return savedDraft ? JSON.parse(savedDraft) : null;
  } catch {
    return null;
  }
};

const persistEditingJobDraft = (draft) => {
  if (!draft) return;
  const serializedDraft = JSON.stringify(draft);
  try { sessionStorage.setItem(EDITING_JOB_SESSION_KEY, serializedDraft); } catch {}
  try { localStorage.setItem(EDITING_JOB_DRAFT_KEY, serializedDraft); } catch {}
};

function AdminDashboard() {

  const [shortlisted, setShortlisted] = useState([]);
    const [applications, setApplications] = useState([]);
  const [jobReports, setJobReports] = useState([]);
  const [jobs, setJobs] = useState([]);
  const [title, setTitle] = useState("");
const [company, setCompany] = useState("");
const [location, setLocation] = useState("");
const [salary, setSalary] = useState("");
const [experience, setExperience] = useState("");
const [skills, setSkills] = useState("");
const [type, setType] = useState("");
const [jobCategory, setJobCategory] = useState("");
const [mode, setMode] = useState("");
const [jobCountry, setJobCountry] = useState("in");
const [filterStatus, setFilterStatus] = useState("all");
const [filterType, setFilterType] = useState("all"); // all / shortlisted
const [chatData, setChatData] = useState([]);
const [activeChatId, setActiveChatId] = useState(null);
const [answersMap, setAnswersMap] = useState({});
const [loadingMap, setLoadingMap] = useState({});
const [countMap, setCountMap] = useState({});
const [questions, setQuestions] = useState([""]);
const [description, setDescription] = useState("");
const [lastDate, setLastDate] = useState("");
const [applyEnabled, setApplyEnabled] = useState(true);
const [applyLink, setApplyLink] = useState("");
const [jobSearch, setJobSearch] = useState("");
const [jobFilter, setJobFilter] = useState("all");
const [editingJob, setEditingJob] = useState(readEditingJobDraft);
const [adminRequests, setAdminRequests] = useState([]);
const [governmentSources, setGovernmentSources] = useState([]);
const [governmentDrafts, setGovernmentDrafts] = useState([]);
const [governmentSourceName, setGovernmentSourceName] = useState("");
const [governmentSourceUrl, setGovernmentSourceUrl] = useState("");
const [governmentSourceState, setGovernmentSourceState] = useState("national");
const [governmentScanning, setGovernmentScanning] = useState(false);
const [companySources, setCompanySources] = useState([]);
const [companyDrafts, setCompanyDrafts] = useState([]);
const [companyDraftSearch, setCompanyDraftSearch] = useState("");
const [companySourceName, setCompanySourceName] = useState("");
const [companySourceUrl, setCompanySourceUrl] = useState("");
const [companySourceCategory, setCompanySourceCategory] = useState("Private");
const [companySourceCountry, setCompanySourceCountry] = useState("global");
const [companyScanning, setCompanyScanning] = useState(false);
const [companyScanScope, setCompanyScanScope] = useState(null);
const [visaSources, setVisaSources] = useState([]);
const [visaDrafts, setVisaDrafts] = useState([]);
const [visaDraftSearch, setVisaDraftSearch] = useState("");
const [visaCountryFilter, setVisaCountryFilter] = useState("all");
const [visaResourceType, setVisaResourceType] = useState("all");
const [visaScanning, setVisaScanning] = useState(false);
const [showGovernmentAgent, setShowGovernmentAgent] = useState(false);
const [showCompanyAgent, setShowCompanyAgent] = useState(false);
const [showVisaAgent, setShowVisaAgent] = useState(false);
const [showPostedJobs, setShowPostedJobs] = useState(false);
const [selectedGovernmentDraftIds, setSelectedGovernmentDraftIds] = useState([]);
const [selectedCompanyDraftIds, setSelectedCompanyDraftIds] = useState([]);
const [selectedVisaDraftIds, setSelectedVisaDraftIds] = useState([]);
const [bulkApprovingGovernment, setBulkApprovingGovernment] = useState(false);
const [bulkApprovingCompany, setBulkApprovingCompany] = useState(false);
const [bulkApprovingVisa, setBulkApprovingVisa] = useState(false);
const [employerJobs, setEmployerJobs] = useState([]);
const [employers, setEmployers] = useState([]);
const [showEmployerModeration, setShowEmployerModeration] = useState(false);
const [employerModerationLoading, setEmployerModerationLoading] = useState(false);
const [candidateCount, setCandidateCount] = useState(null);
const [candidateRefreshing, setCandidateRefreshing] = useState(false);
const [showCandidateCreator, setShowCandidateCreator] = useState(false);
const [candidateCreating, setCandidateCreating] = useState(false);
const [createdCandidate, setCreatedCandidate] = useState(null);
const [candidateDraft, setCandidateDraft] = useState({ username: "", email: "", password: "", skills: "", experience: "", education: "", bio: "", jobAlertsEnabled: false });
const [cleanupDate, setCleanupDate] = useState("");
const [cleanupIncludeEmployer, setCleanupIncludeEmployer] = useState(false);
const [cleanupPreview, setCleanupPreview] = useState(null);
const [cleanupConfirmation, setCleanupConfirmation] = useState("");
const [cleanupLoading, setCleanupLoading] = useState(false);

const navigate = useNavigate();

const role = localStorage.getItem("role");
const loadJobReports = async () => {
  try {
    const response = await axios.get("https://humorous-fulfillment-production-1f5e.up.railway.app/api/admin/job-reports", { headers: { Authorization: `Bearer ${localStorage.getItem("token")}` } });
    setJobReports(Array.isArray(response.data) ? response.data : []);
  } catch (error) { console.log("Could not load job reports", error); }
};
const moderateJobReport = async (report, status) => {
  try {
    const response = await axios.patch(`https://humorous-fulfillment-production-1f5e.up.railway.app/api/admin/job-reports/${report.id}`, { status }, { headers: { Authorization: `Bearer ${localStorage.getItem("token")}` } });
    setJobReports((items) => items.map((item) => item.id === report.id ? { ...item, ...response.data } : item));
    toast.success("Job report updated");
  } catch (error) { toast.error(error.response?.data?.error || "Could not update job report"); }
};
const filteredCompanyDrafts = companyDrafts.filter((draft) => String(draft.title || "").toLowerCase().includes(companyDraftSearch.trim().toLowerCase()));
const filteredVisaSources = visaSources.filter((source) => (visaCountryFilter === "all" || source.country === visaCountryFilter) && (visaResourceType === "all" || (source.source_type || "job listings") === visaResourceType));
const visaCountries = [...new Set(visaSources.map((source) => source.country).filter(Boolean))].sort();
const filteredVisaDrafts = visaDrafts.filter((draft) => (visaCountryFilter === "all" || draft.country === visaCountryFilter) && String(draft.title || "").toLowerCase().includes(visaDraftSearch.trim().toLowerCase()));

useEffect(() => {
  try {
    if (editingJob) persistEditingJobDraft(editingJob);
    else sessionStorage.removeItem(EDITING_JOB_SESSION_KEY);
  } catch {
    // The editor remains available during the current render if session storage is unavailable.
  }
  if (!editingJob) { try { localStorage.removeItem(EDITING_JOB_DRAFT_KEY); } catch {} }
}, [editingJob]);

useEffect(() => {
  const restoreEditingJob = () => {
    if (document.visibilityState === "visible") {
      setEditingJob((currentDraft) => currentDraft || readEditingJobDraft());
    }
  };
  document.addEventListener("visibilitychange", restoreEditingJob);
  window.addEventListener("focus", restoreEditingJob);
  return () => {
    document.removeEventListener("visibilitychange", restoreEditingJob);
    window.removeEventListener("focus", restoreEditingJob);
  };
}, []);

useEffect(() => {
  const saveBeforeBackgrounding = () => {
    if (editingJob) persistEditingJobDraft(editingJob);
  };
  document.addEventListener("visibilitychange", saveBeforeBackgrounding);
  window.addEventListener("pagehide", saveBeforeBackgrounding);
  return () => {
    document.removeEventListener("visibilitychange", saveBeforeBackgrounding);
    window.removeEventListener("pagehide", saveBeforeBackgrounding);
  };
}, [editingJob]);

const closeEditingJob = () => {
  try { sessionStorage.removeItem(EDITING_JOB_SESSION_KEY); } catch {}
  try { localStorage.removeItem(EDITING_JOB_DRAFT_KEY); } catch {}
  setEditingJob(null);
};

const updateEditingJob = (changes) => {
  setEditingJob((currentDraft) => {
    if (!currentDraft) return currentDraft;
    const nextDraft = { ...currentDraft, ...changes };
    persistEditingJobDraft(nextDraft);
    return nextDraft;
  });
};

const loadEmployerModeration = async () => {
  setEmployerModerationLoading(true);
  try {
    const headers = { Authorization: `Bearer ${localStorage.getItem("token")}` };
    const [employerRes, jobsRes] = await Promise.all([
      axios.get("https://humorous-fulfillment-production-1f5e.up.railway.app/api/admin/employers", { headers }),
      axios.get("https://humorous-fulfillment-production-1f5e.up.railway.app/api/admin/employer-jobs", { headers }),
    ]);
    setEmployers(employerRes.data); setEmployerJobs(jobsRes.data);
  } catch (error) {
    console.error("Could not load employer moderation", error);
    toast.error(error.response?.data?.error || "Could not load employer requests. Please refresh.");
  } finally { setEmployerModerationLoading(false); }
};
const moderateEmployerJob = async (id, action) => { try { await axios.patch(`https://humorous-fulfillment-production-1f5e.up.railway.app/api/admin/employer-jobs/${id}`, { action }, { headers:{ Authorization:`Bearer ${localStorage.getItem("token")}` } }); toast.success("Employer job updated"); loadEmployerModeration(); } catch (e) { toast.error(e.response?.data?.error || "Could not update job"); } };
const updateEmployer = async (employer, changes) => { try { await axios.patch(`https://humorous-fulfillment-production-1f5e.up.railway.app/api/admin/employers/${employer.id}`, { verified: changes.verified ?? employer.employer_verified, suspended: changes.suspended ?? employer.employer_suspended }, { headers:{ Authorization:`Bearer ${localStorage.getItem("token")}` } }); toast.success("Employer updated"); loadEmployerModeration(); } catch { toast.error("Could not update employer"); } };
const refreshCandidates = async () => {
  setCandidateRefreshing(true);
  try {
    const response = await axios.get("https://humorous-fulfillment-production-1f5e.up.railway.app/api/admin/candidates", { headers: { Authorization: `Bearer ${localStorage.getItem("token")}` } });
    const count = Array.isArray(response.data) ? response.data.length : 0;
    setCandidateCount(count);
    toast.success(`${count} registered candidate${count === 1 ? "" : "s"} found`);
  } catch (error) { toast.error(error.response?.data?.error || "Could not refresh candidates"); }
  finally { setCandidateRefreshing(false); }
};

const createCandidateWithoutOtp = async (event) => {
  event.preventDefault();
  setCandidateCreating(true);
  setCreatedCandidate(null);
  try {
    const response = await axios.post("https://humorous-fulfillment-production-1f5e.up.railway.app/api/superadmin/candidates", candidateDraft, { headers: { Authorization: `Bearer ${localStorage.getItem("token")}` } });
    setCreatedCandidate(response.data);
    setCandidateCount((count) => typeof count === "number" ? count + 1 : count);
    setCandidateDraft({ username: "", email: "", password: "", skills: "", experience: "", education: "", bio: "", jobAlertsEnabled: false });
    toast.success("Candidate account created without OTP");
  } catch (error) {
    toast.error(error.response?.data?.error || "Could not create candidate account");
  } finally {
    setCandidateCreating(false);
  }
};

const previewJobCleanup = async () => {
  if (!cleanupDate) return toast.error("Choose a cutoff date first.");
  setCleanupLoading(true);
  try {
    const response = await axios.get("https://humorous-fulfillment-production-1f5e.up.railway.app/api/superadmin/jobs-cleanup-preview", {
      params: { before: cleanupDate, includeEmployerJobs: cleanupIncludeEmployer },
      headers: { Authorization: `Bearer ${localStorage.getItem("token")}` },
    });
    setCleanupPreview(response.data); setCleanupConfirmation("");
    toast.success(`${response.data.count} job(s) found for review.`);
  } catch (error) { toast.error(error.response?.data?.error || "Could not preview the cleanup."); }
  finally { setCleanupLoading(false); }
};

const deleteJobsBeforeDate = async () => {
  if (!cleanupPreview?.count) return toast.error("Preview matching jobs before deleting.");
  if (cleanupConfirmation !== `DELETE ${cleanupDate}`) return toast.error(`Type DELETE ${cleanupDate} exactly to confirm.`);
  setCleanupLoading(true);
  try {
    const response = await axios.delete("https://humorous-fulfillment-production-1f5e.up.railway.app/api/superadmin/jobs-before-date", {
      data: { before: cleanupDate, includeEmployerJobs: cleanupIncludeEmployer, confirmation: cleanupConfirmation },
      headers: { Authorization: `Bearer ${localStorage.getItem("token")}` },
    });
    const cutoff = new Date(`${cleanupDate}T00:00:00`);
    setJobs((current) => current.filter((job) => {
      const shouldDelete = job.posted_at && new Date(job.posted_at) < cutoff && (cleanupIncludeEmployer || !job.employer_id);
      return !shouldDelete;
    }));
    setCleanupPreview(null); setCleanupConfirmation("");
    toast.success(response.data.message);
  } catch (error) { toast.error(error.response?.data?.error || "Could not delete the selected jobs."); }
  finally { setCleanupLoading(false); }
};

const handleDelete = (id) => {
  const token = localStorage.getItem("token");
if (!token) return;
  if (window.confirm("Are you sure you want to delete this application?")) {
    deleteApplication(id);
  }
};

const handleJobDelete = (id) => {
  const token = localStorage.getItem("token");
if (!token) return;
  if (window.confirm("Are you sure you want to delete this job?")) {
    deleteJob(id);
  }
};

const addToShortlist = async (app) => {
  try {
    const token = localStorage.getItem("token");

    await axios.post(
      "https://humorous-fulfillment-production-1f5e.up.railway.app/api/shortlist",
      {
        applicationId: app.id,
        userId: 1
      },
      {
        headers: {
          Authorization: `Bearer ${token}`
        }
      }
    );

    setShortlisted([...shortlisted, app]);

  } catch (err) {
    console.log(err);
  }
};

const removeFromShortlist = async (id) => {
  try {
    const token = localStorage.getItem("token");

    await axios.delete(
      `https://humorous-fulfillment-production-1f5e.up.railway.app/api/shortlist/${id}`,
      {
        headers: {
          Authorization: `Bearer ${token}`
        }
      }
    );

    setShortlisted(shortlisted.filter(item => item.id !== id));
  } catch (err) {
    console.log(err);
  }
};

const deleteAllApplications = async () => {

  const token = localStorage.getItem("token");
if (!token) return;
  if (!window.confirm("Are you sure you want to delete ALL applications?")) return;

  try {
    await axios.delete(
      "https://humorous-fulfillment-production-1f5e.up.railway.app/api/applications",
      {
        headers: {
          Authorization: `Bearer ${localStorage.getItem("token")}`,
        },
      }
    );

    setApplications([]); // clear UI
    toast.success("All applications deleted ✅");

  } catch (err) {
    console.log(err);
    toast.error("Unauthorized or failed ❌");
  }
};

  const addJob = async (e) => {
  e.preventDefault();

  try {
    await axios.post(
  "https://humorous-fulfillment-production-1f5e.up.railway.app/api/jobs",
  {
    title,
    company,
    location,
    salary,
    experience,
    skills,
    description,
    lastDate,
    type,
    jobCategory,
    country: jobCountry,
    mode,
    chatbotQuestions: questions.filter(q => q.trim() !== ""),
    applyEnabled,
    applyLink
  },
  {
    headers: {
      Authorization: `Bearer ${localStorage.getItem("token")}`
    }
  }
);

    toast.success("Job added successfully 🚀");

    // refetch jobs instead
axios.get("https://humorous-fulfillment-production-1f5e.up.railway.app/api/jobs")
  .then(res => setJobs(res.data));
  
     // clear form
    setTitle("");
    setCompany("");
    setLocation("");
    setSalary("");
    setExperience("");
    setSkills("");
    setType("");
    setJobCategory("");
    setJobCountry("in");
    setMode("");
    setDescription("");
    setLastDate("");
    setApplyEnabled(true);
    setApplyLink("");
    
  
  } catch (err) {
    console.log(err);
    toast.error("Failed to add job ❌");
  }
};

const fetchAdminRequests = async () => {
  try {
    const res = await axios.get(
     "https://humorous-fulfillment-production-1f5e.up.railway.app/api/admin-requests",
      {
        headers: {
          Authorization: `Bearer ${localStorage.getItem("token")}`
        }
      }
    );

    setAdminRequests(res.data);

  } catch (err) {
    console.log(err);
  }
}; 

const deleteJob = async (id) => {
  console.log("Deleting job:", id);

  try {
    const res = await axios.delete(
      `https://humorous-fulfillment-production-1f5e.up.railway.app/api/jobs/${id}`,
      {
        headers: {
          Authorization: `Bearer ${localStorage.getItem("token")}`
        }
      }
    );

    console.log(res.data);

    setJobs(jobs.filter(job => job.id !== id));

    alert("Job deleted ✅");

  } catch (err) {
    console.log(err);
  }
};

const startEditingJob = (job) => {
  const draft = {
    ...job,
    applyEnabled: job.apply_enabled !== false,
    applyLink: job.apply_link || job.applyLink || "",
    jobCategory: job.job_category || job.jobCategory || "",
  };
  persistEditingJobDraft(draft);
  setEditingJob(draft);
};

const saveEditedJob = async (e) => {
  e.preventDefault();
  if (!editingJob) return;

  try {
    const res = await axios.put(
      `https://humorous-fulfillment-production-1f5e.up.railway.app/api/jobs/${editingJob.id}`,
      {
        title: editingJob.title,
        company: editingJob.company,
        location: editingJob.location,
        salary: editingJob.salary,
        experience: editingJob.experience,
        skills: editingJob.skills,
        description: editingJob.description,
        lastDate: editingJob.last_date || editingJob.lastDate || null,
        type: editingJob.type,
        jobCategory: editingJob.job_category || editingJob.jobCategory || null,
        mode: editingJob.mode,
        applyEnabled: editingJob.applyEnabled,
        applyLink: editingJob.applyLink,
      },
      { headers: { Authorization: `Bearer ${localStorage.getItem("token")}` } }
    );

    setJobs(jobs.map((job) => job.id === editingJob.id ? res.data.job : job));
    closeEditingJob();
    toast.success("Job updated successfully");
  } catch (err) {
    console.log(err);
    toast.error("Could not update the job");
  }
};

const approveAdmin = async (id) => {
  try {
    await axios.put(
      `https://humorous-fulfillment-production-1f5e.up.railway.app/api/approve-admin/${id}`,
      {},
      {
        headers: {
          Authorization: `Bearer ${localStorage.getItem("token")}`
        }
      }
    );

    toast.success("Approved ✅");
    fetchAdminRequests();

  } catch (err) {
    console.log(err);
    toast.error("Failed ❌");
  }
};

const fetchChat = async (id) => {
  setLoadingMap(prev => ({ ...prev, [id]: true }));

  try {
    const res = await axios.get(
      `https://humorous-fulfillment-production-1f5e.up.railway.app/api/chatbot-response/${id}`
    );

    setChatData(res.data);
    setActiveChatId(id);

  } catch (err) {
    console.log(err);
  }

  setLoadingMap(prev => ({ ...prev, [id]: false }));
};

const deleteApplication = async (id) => {
  try {
    const token = localStorage.getItem("token");
    await axios.delete(`https://humorous-fulfillment-production-1f5e.up.railway.app/api/applications/${id}`, {
      headers: {
        Authorization: `Bearer ${token}`
      }
    });
    setApplications(applications.filter(app => app.id !== id));
  } catch (err) {
    console.log(err);
  }
};

const handleLogout = () => {
  localStorage.removeItem("token");
  navigate("/login");
};
  const updateStatus = async (id, status) => {
  try {
    const token = localStorage.getItem("token");

    await axios.put(
      `https://humorous-fulfillment-production-1f5e.up.railway.app/api/applications/${id}`,
      { status },
      {
        headers: {
          Authorization: `Bearer ${token}`
        }
      }
    );

    // update UI
    setApplications(applications.map(app =>
      app.id === id ? { ...app, status } : app
    ));

  } catch (err) {
    console.log(err);
  }
};

const rejectAdmin = async (id) => {
  try {
    await axios.delete(
      `https://humorous-fulfillment-production-1f5e.up.railway.app/api/reject-admin/${id}`,
      {
        headers: {
          Authorization: `Bearer ${localStorage.getItem("token")}`
        }
      }
    );

    toast.success("Rejected ❌");
    fetchAdminRequests();

  } catch (err) {
    console.log(err);
    toast.error("Failed ❌");
  }
};

const governmentAgentHeaders = () => ({
  headers: { Authorization: `Bearer ${localStorage.getItem("token")}` }
});

const fetchGovernmentJobAgentData = async () => {
  try {
    const [sourcesRes, draftsRes] = await Promise.all([
      axios.get("https://humorous-fulfillment-production-1f5e.up.railway.app/api/government-job-agent/sources", governmentAgentHeaders()),
      axios.get("https://humorous-fulfillment-production-1f5e.up.railway.app/api/government-job-agent/drafts", governmentAgentHeaders()),
    ]);
    setGovernmentSources(sourcesRes.data);
    setGovernmentDrafts(draftsRes.data);
  } catch (err) {
    console.log(err);
  }
};

const addGovernmentSource = async (e) => {
  e.preventDefault();
  try {
    await axios.post(
      "https://humorous-fulfillment-production-1f5e.up.railway.app/api/government-job-agent/sources",
      { name: governmentSourceName, url: governmentSourceUrl, state: governmentSourceState },
      governmentAgentHeaders()
    );
    setGovernmentSourceName("");
    setGovernmentSourceUrl("");
    setGovernmentSourceState("national");
    toast.success("Official source added");
    fetchGovernmentJobAgentData();
  } catch (err) {
    toast.error(err.response?.data?.error || "Could not add source");
  }
};

const scanGovernmentSources = async () => {
  setGovernmentScanning(true);
  try {
    const result = await axios.post(
      "https://humorous-fulfillment-production-1f5e.up.railway.app/api/government-job-agent/scan",
      {},
      governmentAgentHeaders()
    );
    toast.success(`Scan complete: ${result.data.discovered} new notifications found`);
    fetchGovernmentJobAgentData();
  } catch (err) {
    toast.error("Government job scan failed");
  } finally {
    setGovernmentScanning(false);
  }
};

const reviewGovernmentDraft = async (id, action) => {
  try {
    await axios.post(
      `https://humorous-fulfillment-production-1f5e.up.railway.app/api/government-job-agent/drafts/${id}/${action}`,
      {},
      governmentAgentHeaders()
    );
    toast.success(action === "approve" ? "Government job published" : "Notification dismissed");
    fetchGovernmentJobAgentData();
  } catch (err) {
    toast.error(err.response?.data?.error || "Could not review this notification");
  }
};
const editGovernmentDraft = async (draft) => {
  const title = window.prompt("Edit job title", draft.title || ""); if (title === null) return;
  const state = window.prompt("Edit state (use national for nationwide jobs)", draft.state || "national"); if (state === null) return;
  try { await axios.patch(`https://humorous-fulfillment-production-1f5e.up.railway.app/api/government-job-agent/drafts/${draft.id}`, { title, state }, governmentAgentHeaders()); toast.success("Draft updated"); fetchGovernmentJobAgentData(); } catch (err) { toast.error(err.response?.data?.error || "Could not update draft"); }
};

const toggleGovernmentDraftSelection = (id) => {
  setSelectedGovernmentDraftIds((current) => current.includes(id)
    ? current.filter((selectedId) => selectedId !== id)
    : [...current, id]
  );
};

const toggleAllGovernmentDrafts = () => {
  setSelectedGovernmentDraftIds((current) => current.length === governmentDrafts.length ? [] : governmentDrafts.map((draft) => draft.id));
};

const approveSelectedGovernmentDrafts = async () => {
  if (!selectedGovernmentDraftIds.length || bulkApprovingGovernment) return;
  if (!window.confirm(`Approve and publish ${selectedGovernmentDraftIds.length} selected government opening(s)?`)) return;

  setBulkApprovingGovernment(true);
  const selectedIds = [...selectedGovernmentDraftIds];
  const results = await Promise.allSettled(selectedIds.map((id) => axios.post(
    `https://humorous-fulfillment-production-1f5e.up.railway.app/api/government-job-agent/drafts/${id}/approve`,
    {},
    governmentAgentHeaders()
  )));
  const approved = results.filter((result) => result.status === "fulfilled").length;
  setSelectedGovernmentDraftIds([]);
  await fetchGovernmentJobAgentData();
  setBulkApprovingGovernment(false);
  approved === selectedIds.length
    ? toast.success(`${approved} government opening(s) published`)
    : toast.error(`${approved} of ${selectedIds.length} government openings were published. Please retry the remaining ones.`);
};
const dismissSelectedGovernmentDrafts = async () => {
  if (!selectedGovernmentDraftIds.length || !window.confirm(`Dismiss ${selectedGovernmentDraftIds.length} selected government opening(s)?`)) return;
  const ids = [...selectedGovernmentDraftIds];
  const results = await Promise.allSettled(ids.map((id) => axios.post(`https://humorous-fulfillment-production-1f5e.up.railway.app/api/government-job-agent/drafts/${id}/dismiss`, {}, governmentAgentHeaders())));
  setSelectedGovernmentDraftIds([]); await fetchGovernmentJobAgentData();
  toast.success(`${results.filter((item) => item.status === "fulfilled").length} opening(s) dismissed`);
};

const removeGovernmentSource = async (id) => {
  try {
    await axios.delete(
      `https://humorous-fulfillment-production-1f5e.up.railway.app/api/government-job-agent/sources/${id}`,
      governmentAgentHeaders()
    );
    fetchGovernmentJobAgentData();
  } catch (err) {
    toast.error("Could not remove source");
  }
};

const fetchCompanyJobAgentData = async () => {
  try {
    const [sourcesRes, draftsRes] = await Promise.all([
      axios.get("https://humorous-fulfillment-production-1f5e.up.railway.app/api/company-job-agent/sources", governmentAgentHeaders()),
      axios.get("https://humorous-fulfillment-production-1f5e.up.railway.app/api/company-job-agent/drafts", governmentAgentHeaders()),
    ]);
    setCompanySources(sourcesRes.data);
    setCompanyDrafts(draftsRes.data);
  } catch (err) {
    console.log(err);
  }
};

const addCompanySource = async (e) => {
  e.preventDefault();
  try {
    await axios.post(
      "https://humorous-fulfillment-production-1f5e.up.railway.app/api/company-job-agent/sources",
      { name: companySourceName, url: companySourceUrl, jobCategory: companySourceCategory, country: companySourceCountry },
      governmentAgentHeaders()
    );
    setCompanySourceName("");
    setCompanySourceUrl("");
    setCompanySourceCategory("Private");
    setCompanySourceCountry("global");
    toast.success("Company careers source added");
    fetchCompanyJobAgentData();
  } catch (err) {
    toast.error(err.response?.data?.error || "Could not add company source");
  }
};

const scanCompanySources = async (country = null) => {
  setCompanyScanning(true);
  setCompanyScanScope(country || "all");
  try {
    const result = await axios.post(
      "https://humorous-fulfillment-production-1f5e.up.railway.app/api/company-job-agent/scan",
      country ? { country } : {},
      governmentAgentHeaders()
    );
    toast.success(result.data.message || "Company job scan started");
    // The scan runs in the background because there are many sources. Refresh
    // the review list shortly after the new openings have been collected.
    setTimeout(fetchCompanyJobAgentData, 8000);
  } catch (err) {
    toast.error("Company job scan failed");
  } finally {
    setCompanyScanning(false);
    setCompanyScanScope(null);
  }
};

const reviewCompanyDraft = async (id, action) => {
  try {
    await axios.post(
      `https://humorous-fulfillment-production-1f5e.up.railway.app/api/company-job-agent/drafts/${id}/${action}`,
      {},
      governmentAgentHeaders()
    );
    toast.success(action === "approve" ? "Company job published" : "Opening dismissed");
    fetchCompanyJobAgentData();
  } catch (err) {
    toast.error(err.response?.data?.error || "Could not review this opening");
  }
};
const editCompanyDraft = async (draft) => {
  const title = window.prompt("Edit job title", draft.title || ""); if (title === null) return;
  const location = window.prompt("Edit job location", draft.location || ""); if (location === null) return;
  try { await axios.patch(`https://humorous-fulfillment-production-1f5e.up.railway.app/api/company-job-agent/drafts/${draft.id}`, { title, location }, governmentAgentHeaders()); toast.success("Draft updated"); fetchCompanyJobAgentData(); } catch (err) { toast.error(err.response?.data?.error || "Could not update draft"); }
};

const toggleCompanyDraftSelection = (id) => {
  setSelectedCompanyDraftIds((current) => current.includes(id)
    ? current.filter((selectedId) => selectedId !== id)
    : [...current, id]
  );
};

const toggleAllCompanyDrafts = () => {
  const matchingIds = filteredCompanyDrafts.map((draft) => draft.id);
  setSelectedCompanyDraftIds((current) => matchingIds.every((id) => current.includes(id))
    ? current.filter((id) => !matchingIds.includes(id))
    : [...new Set([...current, ...matchingIds])]
  );
};

const approveSelectedCompanyDrafts = async () => {
  if (!selectedCompanyDraftIds.length || bulkApprovingCompany) return;
  if (!window.confirm(`Approve and publish ${selectedCompanyDraftIds.length} selected company opening(s)?`)) return;

  setBulkApprovingCompany(true);
  const selectedIds = [...selectedCompanyDraftIds];
  const results = await Promise.allSettled(selectedIds.map((id) => axios.post(
    `https://humorous-fulfillment-production-1f5e.up.railway.app/api/company-job-agent/drafts/${id}/approve`,
    {},
    governmentAgentHeaders()
  )));
  const approved = results.filter((result) => result.status === "fulfilled").length;
  setSelectedCompanyDraftIds([]);
  await fetchCompanyJobAgentData();
  setBulkApprovingCompany(false);
  approved === selectedIds.length
    ? toast.success(`${approved} company opening(s) published`)
    : toast.error(`${approved} of ${selectedIds.length} company openings were published. Please retry the remaining ones.`);
};
const dismissSelectedCompanyDrafts = async () => {
  if (!selectedCompanyDraftIds.length || !window.confirm(`Dismiss ${selectedCompanyDraftIds.length} selected company opening(s)?`)) return;
  const ids = [...selectedCompanyDraftIds];
  const results = await Promise.allSettled(ids.map((id) => axios.post(`https://humorous-fulfillment-production-1f5e.up.railway.app/api/company-job-agent/drafts/${id}/dismiss`, {}, governmentAgentHeaders())));
  setSelectedCompanyDraftIds([]); await fetchCompanyJobAgentData();
  toast.success(`${results.filter((item) => item.status === "fulfilled").length} opening(s) dismissed`);
};

const removeCompanySource = async (id) => {
  try {
    await axios.delete(
      `https://humorous-fulfillment-production-1f5e.up.railway.app/api/company-job-agent/sources/${id}`,
      governmentAgentHeaders()
    );
    fetchCompanyJobAgentData();
  } catch (err) {
    toast.error("Could not remove company source");
  }
};

const setCompanySourceEnabled = async (source, enabled) => {
  try {
    await axios.patch(
      `https://humorous-fulfillment-production-1f5e.up.railway.app/api/company-job-agent/sources/${source.id}`,
      { enabled },
      governmentAgentHeaders()
    );
    toast.success(enabled ? "Source re-enabled for the next scan" : "Source paused");
    fetchCompanyJobAgentData();
  } catch (err) { toast.error("Could not update this source"); }
};

const setCompanySourceHiringEmail = async (source) => {
  const email = window.prompt(`Official hiring email for ${source.name}. Only add an address you have verified belongs to this organisation. Leave blank to remove it.`, source.application_email || "");
  if (email === null) return;
  const cleanEmail = email.trim().toLowerCase();
  if (cleanEmail && !window.confirm(`Confirm that ${cleanEmail} is the official hiring recipient for ${source.name}. Candidate applications will be sent there.`)) return;
  try {
    await axios.patch(
      `https://humorous-fulfillment-production-1f5e.up.railway.app/api/company-job-agent/sources/${source.id}`,
      { applicationEmail: cleanEmail, applicationEmailVerified: Boolean(cleanEmail) },
      governmentAgentHeaders()
    );
    toast.success(cleanEmail ? "Verified hiring email saved" : "Hiring email removed");
    fetchCompanyJobAgentData();
  } catch (err) { toast.error(err.response?.data?.error || "Could not update the hiring email"); }
};

const fetchVisaJobAgentData = async () => {
  try {
    const [sources, drafts] = await Promise.all([
      axios.get("https://humorous-fulfillment-production-1f5e.up.railway.app/api/visa-job-agent/sources", governmentAgentHeaders()),
      axios.get("https://humorous-fulfillment-production-1f5e.up.railway.app/api/visa-job-agent/drafts", governmentAgentHeaders()),
    ]);
    setVisaSources(sources.data);
    setVisaDrafts(drafts.data);
  } catch (err) { console.log(err); }
};

const scanVisaSources = async () => {
  setVisaScanning(true);
  try {
    const result = await axios.post("https://humorous-fulfillment-production-1f5e.up.railway.app/api/visa-job-agent/scan", {}, governmentAgentHeaders());
    toast.success(result.data.message || "Visa sponsorship scan started");
    setTimeout(fetchVisaJobAgentData, 10000);
  } catch { toast.error("Visa sponsorship scan failed"); }
  finally { setVisaScanning(false); }
};

const reviewVisaDraft = async (id, action) => {
  try {
    await axios.post(`https://humorous-fulfillment-production-1f5e.up.railway.app/api/visa-job-agent/drafts/${id}/${action}`, {}, governmentAgentHeaders());
    toast.success(action === "approve" ? "Sponsored job published" : "Opening dismissed");
    fetchVisaJobAgentData();
  } catch (err) { toast.error(err.response?.data?.error || "Could not review sponsored opening"); }
};
const editVisaDraft = async (draft) => {
  const title = window.prompt("Edit job title", draft.title || ""); if (title === null) return;
  const country = window.prompt("Edit two-letter country code", draft.country || "global"); if (country === null) return;
  try { await axios.patch(`https://humorous-fulfillment-production-1f5e.up.railway.app/api/visa-job-agent/drafts/${draft.id}`, { title, country }, governmentAgentHeaders()); toast.success("Draft updated"); fetchVisaJobAgentData(); } catch (err) { toast.error(err.response?.data?.error || "Could not update draft"); }
};
const toggleVisaDraftSelection = (id) => setSelectedVisaDraftIds((current) => current.includes(id) ? current.filter((selectedId) => selectedId !== id) : [...current, id]);
const toggleAllVisaDrafts = () => {
  const ids = filteredVisaDrafts.map((draft) => draft.id);
  setSelectedVisaDraftIds((current) => ids.every((id) => current.includes(id)) ? current.filter((id) => !ids.includes(id)) : [...new Set([...current, ...ids])]);
};
const dismissSelectedVisaDrafts = async () => {
  if (!selectedVisaDraftIds.length || !window.confirm(`Dismiss ${selectedVisaDraftIds.length} selected sponsored opening(s)?`)) return;
  const ids = [...selectedVisaDraftIds];
  const results = await Promise.allSettled(ids.map((id) => axios.post(`https://humorous-fulfillment-production-1f5e.up.railway.app/api/visa-job-agent/drafts/${id}/dismiss`, {}, governmentAgentHeaders())));
  setSelectedVisaDraftIds([]); await fetchVisaJobAgentData();
  toast.success(`${results.filter((item) => item.status === "fulfilled").length} opening(s) dismissed`);
};
const approveAllVisibleVisaDrafts = async () => {
  const ids = filteredVisaDrafts.map((draft) => draft.id);
  if (!ids.length || bulkApprovingVisa) return;
  if (!window.confirm(`Approve and publish all ${ids.length} visa opening(s) currently shown? Please confirm that you have reviewed the active filters and official listing links.`)) return;
  setBulkApprovingVisa(true);
  try {
    const { data } = await axios.post("https://humorous-fulfillment-production-1f5e.up.railway.app/api/visa-job-agent/drafts/bulk-approve", { ids }, governmentAgentHeaders());
    setSelectedVisaDraftIds([]);
    await fetchVisaJobAgentData();
    toast.success(data.message || `${data.approved || 0} visa opening(s) published`);
  } catch (err) { toast.error(err.response?.data?.error || "Could not approve the visa openings. Nothing was published."); }
  finally { setBulkApprovingVisa(false); }
};


  
useEffect(() => {
   const token = localStorage.getItem("token"); 

  if (!token) {
  console.log("No token → skipping API");
  return;
}

  const fetchData = async () => {
    try {
      const token = localStorage.getItem("token");

      // jobs
      const jobsRes = await axios.get(
        "https://humorous-fulfillment-production-1f5e.up.railway.app/api/jobs"
      );
      setJobs(jobsRes.data);

      // applications
      const appRes = await axios.get(
        "https://humorous-fulfillment-production-1f5e.up.railway.app/api/applications",
        {
          headers: {
            Authorization: `Bearer ${token}`
          }
        }
      );
      setApplications(appRes.data);

      appRes.data.forEach(async (app) => {
  try {
    const r = await axios.get(
      `https://humorous-fulfillment-production-1f5e.up.railway.app/api/chatbot-response/${app.id}`
    );

    setAnswersMap(prev => ({
      ...prev,
      [app.id]: r.data.length > 0
    }));

    setCountMap(prev => ({
      ...prev,
      [app.id]: r.data.length
    }));

  } catch (err) {
    console.log(err);
      if (err.response?.status === 401) {
    console.log("Unauthorized → redirecting");
    localStorage.clear();
    navigate("/admin-login");}    
  }
});


      // shortlist
      const shortRes = await axios.get(
        "https://humorous-fulfillment-production-1f5e.up.railway.app/api/shortlist/1",
        {
          headers: {
            Authorization: `Bearer ${token}`
          }
        }
      );
      setShortlisted(shortRes.data);

    } catch (err) {
      console.log(err);
    }
  };

  fetchData();
}, []);

useEffect(() => {
  const token = localStorage.getItem("token");
  const role = localStorage.getItem("role");

  if (!token) {
    navigate("/login");
    return;
  }

  if (role !== "admin" && role !== "superadmin") {
    navigate("/");
  }
}, []);

useEffect(() => {
  if (role === "superadmin") {
    fetchAdminRequests();
  }
}, [role]);

useEffect(() => {
  if (role === "admin" || role === "superadmin") {
    fetchGovernmentJobAgentData();
    fetchCompanyJobAgentData();
    fetchVisaJobAgentData();
    loadEmployerModeration();
    refreshCandidates();
    loadJobReports();
  }
}, [role]);



const filteredApplications = (applications || []).filter(app => {

  if (filterStatus !== "all") {
    if ((app.status || "Applied") !== filterStatus) return false;
  }

  if (filterType === "shortlisted") {
    if (!shortlisted.find(item => item.id === app.id)) return false;
  }

  return true;
});

const filteredJobs = (jobs || []).filter((job) => {
  const searchText = `${job.title || ""} ${job.company || ""} ${job.location || ""}`.toLowerCase();
  const acceptsApplications = job.apply_enabled !== false || Boolean(job.apply_link || job.applyLink);

  if (jobSearch.trim() && !searchText.includes(jobSearch.trim().toLowerCase())) return false;
  if (jobFilter === "accepting" && !acceptsApplications) return false;
  if (jobFilter === "closed" && acceptsApplications) return false;
  return true;
});



 

  return (
  <div className="p-10 bg-gray-100 min-h-screen">

    <div className="max-w-5xl mx-auto">

      {role === "superadmin" && (
        <section className="mb-8 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-indigo-100 bg-gradient-to-r from-indigo-700 to-violet-700 p-5 text-white shadow-lg">
          <div><p className="text-xs font-black tracking-[0.18em] text-indigo-100">MARKETLENCE INTERNAL</p><h1 className="mt-1 text-2xl font-black">People CRM</h1><p className="mt-1 text-sm text-indigo-100">Track your own team, priorities, and employee records.</p></div>
          <button type="button" onClick={() => navigate("/admin/people")} className="rounded-xl bg-white px-5 py-3 font-black text-indigo-700 shadow-sm transition hover:-translate-y-0.5">Open People CRM →</button>
        </section>
      )}

      {role === "superadmin" && (
        <section className="mb-8 overflow-hidden rounded-2xl border border-blue-200 bg-white shadow-sm">
          <button type="button" onClick={() => setShowCandidateCreator((open) => !open)} className="flex w-full items-center justify-between bg-gradient-to-r from-blue-700 to-cyan-600 px-5 py-4 text-left text-white">
            <span><span className="block text-xs font-black tracking-[0.16em] text-blue-100">SUPER ADMIN · CANDIDATE ACCESS</span><span className="mt-1 block text-xl font-black">Create candidate without OTP</span></span><span className="text-2xl font-black">{showCandidateCreator ? "−" : "+"}</span>
          </button>
          {showCandidateCreator && <div className="p-5">
            <p className="mb-5 text-sm leading-6 text-slate-600">Create an approved candidate profile immediately. Leave the password blank to generate a secure temporary password.</p>
            <form onSubmit={createCandidateWithoutOtp} className="grid gap-4 md:grid-cols-2">
              <label className="text-sm font-bold text-slate-700">Full name<input required value={candidateDraft.username} onChange={(event) => setCandidateDraft({ ...candidateDraft, username: event.target.value })} className="mt-1 block w-full rounded-xl border border-slate-300 px-3 py-2.5" placeholder="Candidate name" /></label>
              <label className="text-sm font-bold text-slate-700">Email address<input required type="email" value={candidateDraft.email} onChange={(event) => setCandidateDraft({ ...candidateDraft, email: event.target.value })} className="mt-1 block w-full rounded-xl border border-slate-300 px-3 py-2.5" placeholder="candidate@example.com" /></label>
              <label className="text-sm font-bold text-slate-700">Temporary password <span className="font-normal text-slate-500">(optional)</span><input type="text" minLength="10" value={candidateDraft.password} onChange={(event) => setCandidateDraft({ ...candidateDraft, password: event.target.value })} className="mt-1 block w-full rounded-xl border border-slate-300 px-3 py-2.5" placeholder="Auto-generate securely" /></label>
              <label className="text-sm font-bold text-slate-700">Skills <span className="font-normal text-slate-500">(optional)</span><input value={candidateDraft.skills} onChange={(event) => setCandidateDraft({ ...candidateDraft, skills: event.target.value })} className="mt-1 block w-full rounded-xl border border-slate-300 px-3 py-2.5" placeholder="Sales, Excel, Customer Support" /></label>
              <label className="text-sm font-bold text-slate-700">Experience <span className="font-normal text-slate-500">(optional)</span><textarea value={candidateDraft.experience} onChange={(event) => setCandidateDraft({ ...candidateDraft, experience: event.target.value })} className="mt-1 block min-h-24 w-full rounded-xl border border-slate-300 px-3 py-2.5" /></label>
              <label className="text-sm font-bold text-slate-700">Education <span className="font-normal text-slate-500">(optional)</span><textarea value={candidateDraft.education} onChange={(event) => setCandidateDraft({ ...candidateDraft, education: event.target.value })} className="mt-1 block min-h-24 w-full rounded-xl border border-slate-300 px-3 py-2.5" /></label>
              <label className="text-sm font-bold text-slate-700 md:col-span-2">Professional introduction <span className="font-normal text-slate-500">(optional)</span><textarea value={candidateDraft.bio} onChange={(event) => setCandidateDraft({ ...candidateDraft, bio: event.target.value })} className="mt-1 block min-h-24 w-full rounded-xl border border-slate-300 px-3 py-2.5" /></label>
              <label className="flex items-center gap-2 text-sm font-semibold text-slate-700 md:col-span-2"><input type="checkbox" checked={candidateDraft.jobAlertsEnabled} onChange={(event) => setCandidateDraft({ ...candidateDraft, jobAlertsEnabled: event.target.checked })} /> Candidate has requested email job alerts</label>
              <div className="md:col-span-2"><button type="submit" disabled={candidateCreating} className="rounded-xl bg-blue-700 px-6 py-3 font-black text-white transition hover:bg-blue-800 disabled:opacity-50">{candidateCreating ? "Creating candidate…" : "Create approved candidate"}</button></div>
            </form>
            {createdCandidate && <div className="mt-5 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-950"><p className="font-black">Candidate created successfully</p><p className="mt-2"><b>Email:</b> {createdCandidate.candidate.email}</p>{createdCandidate.temporaryPassword && <p className="mt-1 break-all"><b>Temporary password:</b> <code className="rounded bg-white px-2 py-1 font-black">{createdCandidate.temporaryPassword}</code></p>}<p className="mt-2 text-xs font-semibold text-emerald-800">Copy these login details now. The generated password is shown only once.</p></div>}
          </div>}
        </section>
      )}

      <section className="mb-8 overflow-hidden rounded-2xl border border-rose-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 bg-gradient-to-r from-rose-700 to-red-600 px-5 py-4 text-white"><div><p className="text-xs font-black tracking-[.16em] text-rose-100">TRUST & SAFETY</p><h2 className="mt-1 text-xl font-black">Reported jobs</h2></div><span className="rounded-full bg-white/20 px-3 py-1 text-sm font-black">{jobReports.filter((report) => report.status === "open").length} open</span></div>
        <div className="space-y-3 p-5">{jobReports.filter((report) => report.status === "open").map((report) => <article key={report.id} className="rounded-xl border border-rose-100 bg-rose-50 p-4"><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs font-black uppercase tracking-wide text-rose-600">{report.reason}</p><h3 className="mt-1 font-black text-slate-950">{report.title}</h3><p className="text-sm text-slate-600">{report.company} · Job #{report.job_id}</p></div><button onClick={() => navigate(`/jobs/${report.job_id}`)} className="rounded-lg bg-white px-3 py-2 text-xs font-black text-rose-700 shadow-sm">Inspect job</button></div>{report.details && <p className="mt-3 rounded-lg bg-white p-3 text-sm text-slate-700">{report.details}</p>}<p className="mt-2 text-xs text-slate-500">Reported {new Date(report.created_at).toLocaleString()} · {report.reporter_email}</p><div className="mt-3 flex flex-wrap gap-2"><button onClick={() => moderateJobReport(report,"reviewed")} className="rounded-lg bg-blue-600 px-3 py-2 text-xs font-bold text-white">Mark reviewed</button><button onClick={() => moderateJobReport(report,"actioned")} className="rounded-lg bg-rose-700 px-3 py-2 text-xs font-bold text-white">Action taken</button><button onClick={() => moderateJobReport(report,"dismissed")} className="rounded-lg bg-slate-200 px-3 py-2 text-xs font-bold text-slate-700">Dismiss</button></div></article>)}{!jobReports.some((report) => report.status === "open") && <div className="rounded-xl bg-emerald-50 p-4 text-sm font-bold text-emerald-800">No open job reports. The moderation queue is clear.</div>}</div>
      </section>

      <section className="mb-8 rounded-2xl border border-orange-100 bg-orange-50 p-5 shadow-sm">
        <button type="button" onClick={() => setShowEmployerModeration(!showEmployerModeration)} className="flex w-full items-center justify-between text-left text-xl font-bold text-orange-950">Employer posting moderation <span>{showEmployerModeration ? "−" : "+"}</span></button>
        {showEmployerModeration && <>{employerModerationLoading ? <p className="mt-3 rounded-xl bg-white p-4 text-sm font-semibold text-orange-800">Refreshing employer requests…</p> : <><p className="mt-3 text-sm text-orange-800">Verify or suspend employer accounts, then review their pending job posts.</p><div className="mt-4 space-y-2">{employers.map((employer) => <div key={employer.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-white p-3 text-sm"><div><b>{employer.company_name}</b> · {employer.email}<span className="ml-2 text-slate-500">{employer.jobs_count} jobs</span></div><div className="flex gap-2"><button onClick={() => updateEmployer(employer,{verified:!employer.employer_verified})} className="rounded bg-blue-100 px-3 py-1 font-semibold text-blue-800">{employer.employer_verified ? "Verified" : "Verify"}</button><button onClick={() => updateEmployer(employer,{suspended:!employer.employer_suspended})} className="rounded bg-red-100 px-3 py-1 font-semibold text-red-700">{employer.employer_suspended ? "Unsuspend" : "Suspend"}</button></div></div>)}{!employers.length&&<p className="rounded-xl bg-white p-3 text-sm">No employer accounts yet.</p>}</div><h3 className="mt-5 font-bold text-orange-950">Pending employer jobs ({employerJobs.length})</h3><div className="mt-2 space-y-3">{employerJobs.map((job)=><div key={job.id} className="rounded-xl bg-white p-4"><b>{job.title}</b><p className="text-sm text-slate-600">{job.company_name} · {job.location} · {job.employer_status}</p><div className="mt-3 flex flex-wrap gap-2"><button onClick={()=>moderateEmployerJob(job.id,"approve")} className="rounded bg-green-600 px-3 py-2 text-sm font-semibold text-white">Approve</button><button onClick={()=>moderateEmployerJob(job.id,"reject")} className="rounded bg-red-100 px-3 py-2 text-sm font-semibold text-red-700">Reject</button><button onClick={()=>moderateEmployerJob(job.id,"feature")} className="rounded bg-amber-100 px-3 py-2 text-sm font-semibold text-amber-800">Feature 7 days</button><button onClick={()=>moderateEmployerJob(job.id,"close")} className="rounded bg-slate-200 px-3 py-2 text-sm font-semibold">Close</button></div></div>)}{!employerJobs.length&&<p className="rounded-xl bg-white p-3 text-sm">No employer jobs waiting for moderation.</p>}</div><div className="mt-5 flex justify-center"><button onClick={()=>setShowEmployerModeration(false)} className="rounded-lg border border-orange-300 bg-white px-5 py-2 font-semibold text-orange-800">Close Employer Moderation</button></div></>}</>}
      </section>

      <section className="mb-8 rounded-2xl border border-emerald-100 bg-emerald-50 p-5 shadow-sm">
        <button type="button" onClick={() => setShowGovernmentAgent(!showGovernmentAgent)} className="flex w-full items-center justify-between text-left text-xl font-bold text-emerald-950">
          Government Jobs Agent
          <span>{showGovernmentAgent ? "−" : "+"}</span>
        </button>
        {showGovernmentAgent && (
          <>
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm text-emerald-800">Only official .gov.in and .nic.in sources are collected. Every notification needs your approval before publishing.</p>
          </div>
          <button onClick={scanGovernmentSources} disabled={governmentScanning || governmentSources.length === 0} className="rounded-lg bg-emerald-600 px-4 py-2 font-semibold text-white disabled:cursor-not-allowed disabled:bg-emerald-300 hover:bg-emerald-700">
            {governmentScanning ? "Scanning official sources..." : "Scan official sources"}
          </button>
        </div>

        <form onSubmit={addGovernmentSource} className="mb-5 grid gap-2 md:grid-cols-[1fr_2fr_1fr_auto]">
          <input value={governmentSourceName} onChange={(e) => setGovernmentSourceName(e.target.value)} placeholder="Source name (for example, UPSC)" className="rounded-lg border p-2" required />
          <input type="url" value={governmentSourceUrl} onChange={(e) => setGovernmentSourceUrl(e.target.value)} placeholder="Official source URL ending in .gov.in or .nic.in" className="rounded-lg border p-2" required />
          <input value={governmentSourceState} onChange={(e) => setGovernmentSourceState(e.target.value)} placeholder="State or national" className="rounded-lg border p-2" />
          <button type="submit" className="rounded-lg bg-slate-800 px-4 py-2 font-semibold text-white hover:bg-slate-900">Add source</button>
        </form>

        <div className="mb-5 space-y-2">
          {governmentSources.map((source) => (
            <div key={source.id} className="flex flex-col gap-2 rounded-lg bg-white p-3 text-sm sm:flex-row sm:items-center sm:justify-between">
              <span><b>{source.name}</b> — {source.state === "national" ? "National" : source.state} · {source.url}</span>
              <button onClick={() => removeGovernmentSource(source.id)} className="font-semibold text-red-600 hover:text-red-800">Remove</button>
            </div>
          ))}
          {governmentSources.length === 0 && <p className="rounded-lg bg-white p-3 text-sm text-gray-600">Add official recruitment-notification pages first, then scan them.</p>}
        </div>

        <h3 className="mb-2 font-bold text-emerald-950">Notifications waiting for review ({governmentDrafts.length})</h3>
        {governmentDrafts.length > 0 && (
          <div className="mb-3 flex flex-col gap-3 rounded-xl border border-emerald-200 bg-emerald-100/70 p-3 sm:flex-row sm:items-center sm:justify-between">
            <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-emerald-950">
              <input type="checkbox" checked={selectedGovernmentDraftIds.length === governmentDrafts.length} onChange={toggleAllGovernmentDrafts} className="h-4 w-4 accent-emerald-600" />
              Select all openings
            </label>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={approveSelectedGovernmentDrafts} disabled={!selectedGovernmentDraftIds.length || bulkApprovingGovernment} className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:bg-emerald-300">
                {bulkApprovingGovernment ? "Publishing selected openings..." : `Approve selected (${selectedGovernmentDraftIds.length})`}
              </button>
              <button type="button" onClick={dismissSelectedGovernmentDrafts} disabled={!selectedGovernmentDraftIds.length} className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-bold text-white hover:bg-rose-700 disabled:cursor-not-allowed disabled:bg-rose-300">
                Dismiss selected ({selectedGovernmentDraftIds.length})
              </button>
            </div>
          </div>
        )}
        <div className="space-y-3">
          {governmentDrafts.map((draft) => (
            <div key={draft.id} className="rounded-xl bg-white p-4 shadow-sm">
              <label className="flex cursor-pointer items-start gap-3">
                <input type="checkbox" checked={selectedGovernmentDraftIds.includes(draft.id)} onChange={() => toggleGovernmentDraftSelection(draft.id)} className="mt-1 h-4 w-4 shrink-0 accent-emerald-600" aria-label={`Select ${draft.title}`} />
                <span className="font-semibold text-gray-900">{draft.title}</span>
              </label>
              <p className="mt-1 text-sm text-gray-600">Source: {draft.source_name}</p>
              <a href={draft.apply_link} target="_blank" rel="noreferrer" className="mt-2 block break-all text-sm text-blue-600 underline">Open official notification</a>
              <div className="mt-3 flex flex-wrap gap-2">
                <button onClick={() => editGovernmentDraft(draft)} className="rounded-lg bg-blue-600 px-4 py-2 font-semibold text-white hover:bg-blue-700">Edit</button>
                <button onClick={() => reviewGovernmentDraft(draft.id, "approve")} className="rounded-lg bg-green-600 px-4 py-2 font-semibold text-white hover:bg-green-700">Approve & publish</button>
                <button onClick={() => reviewGovernmentDraft(draft.id, "dismiss")} className="rounded-lg bg-gray-200 px-4 py-2 font-semibold text-gray-800 hover:bg-gray-300">Dismiss</button>
              </div>
            </div>
          ))}
          {governmentDrafts.length === 0 && <p className="rounded-lg bg-white p-3 text-sm text-gray-600">No new government job notifications are waiting for review.</p>}
        </div>
        <div className="mt-5 flex justify-center">
          <button type="button" onClick={() => setShowGovernmentAgent(false)} className="rounded-lg border border-emerald-300 bg-white px-5 py-2 font-semibold text-emerald-800 transition hover:bg-emerald-100">
            Close Government Jobs Agent
          </button>
        </div>
          </>
        )}
      </section>

      <section className="mb-8 rounded-2xl border border-violet-100 bg-violet-50 p-5 shadow-sm">
        <button type="button" onClick={() => setShowVisaAgent(!showVisaAgent)} className="flex w-full items-center justify-between text-left text-xl font-bold text-violet-950">
          🌍 Visa Jobs Agent <span>{showVisaAgent ? "−" : "+"}</span>
        </button>
        {showVisaAgent && <>
          <div className="mb-4 mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-violet-800">Job-listing sources are scanned separately. Official H-1B guidance and sponsor-research sources are provided for verification only and are never scanned or published as job openings.</p>
            <div className="flex shrink-0 flex-wrap gap-2"><select value={visaCountryFilter} onChange={(event) => setVisaCountryFilter(event.target.value)} className="rounded-lg border border-violet-200 bg-white px-3 py-2 text-sm font-semibold text-violet-950" aria-label="Filter visa resources by country"><option value="all">All countries</option>{visaCountries.map((country) => <option key={country} value={country}>{(COUNTRIES.find((item) => item.code === country)?.name) || country.toUpperCase()}</option>)}</select><select value={visaResourceType} onChange={(event) => setVisaResourceType(event.target.value)} className="rounded-lg border border-violet-200 bg-white px-3 py-2 text-sm font-semibold text-violet-950" aria-label="Filter visa resources by type"><option value="all">All resource types</option><option value="job listings">Job listings</option><option value="official guidance">Official guidance</option><option value="sponsor research">Sponsor research</option></select><button onClick={scanVisaSources} disabled={visaScanning || !visaSources.length} className="rounded-lg bg-violet-700 px-4 py-2 font-semibold text-white hover:bg-violet-800 disabled:cursor-not-allowed disabled:bg-violet-300">{visaScanning ? "Scanning sponsored jobs..." : "Scan visa resources"}</button></div>
          </div>
          <div className="mb-5 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {filteredVisaSources.map((source) => <a key={source.id} href={source.url} target="_blank" rel="noreferrer" className="rounded-lg bg-white p-3 text-sm text-violet-900 shadow-sm hover:ring-2 hover:ring-violet-300"><b>{source.name}</b><span className="mt-1 inline-block rounded-full bg-violet-100 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-violet-700">{source.source_type || "job listings"}</span><span className="mt-1 block text-xs text-gray-500">{source.country.toUpperCase()} · {(source.source_type || "job listings") !== "job listings" ? "Reference resource — not scanned" : source.last_scan_error ? `Scan issue: ${source.last_scan_error}` : source.last_scan_at ? `Last scan found ${source.last_found_count || 0} new listing(s)` : "Not scanned yet"} ↗</span></a>)}
            {!filteredVisaSources.length && <p className="rounded-lg bg-white p-3 text-sm text-gray-600 sm:col-span-2 lg:col-span-3">No visa resources match these filters.</p>}
          </div>
          <div className="mb-2 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"><h3 className="font-bold text-violet-950">Visa openings waiting for review ({filteredVisaDrafts.length}{visaDraftSearch ? ` of ${visaDrafts.length}` : ""})</h3><input type="search" value={visaDraftSearch} onChange={(event) => setVisaDraftSearch(event.target.value)} placeholder="Search pending visa jobs by title" className="w-full rounded-lg border border-violet-200 bg-white px-3 py-2 text-sm outline-none focus:border-violet-500 sm:max-w-sm" aria-label="Search pending visa openings by title" /></div>
          {filteredVisaDrafts.length > 0 && <div className="mb-3 flex flex-col gap-3 rounded-xl border border-violet-200 bg-violet-100/70 p-3 sm:flex-row sm:items-center sm:justify-between"><label className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-violet-950"><input type="checkbox" checked={filteredVisaDrafts.every((draft) => selectedVisaDraftIds.includes(draft.id))} onChange={toggleAllVisaDrafts} className="h-4 w-4 accent-violet-600" />Select matching openings</label><div className="flex flex-wrap gap-2"><button type="button" onClick={approveAllVisibleVisaDrafts} disabled={bulkApprovingVisa} className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:bg-emerald-300">{bulkApprovingVisa ? "Publishing all shown…" : `Approve all shown (${filteredVisaDrafts.length})`}</button><button type="button" onClick={dismissSelectedVisaDrafts} disabled={!selectedVisaDraftIds.length || bulkApprovingVisa} className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-bold text-white hover:bg-rose-700 disabled:cursor-not-allowed disabled:bg-rose-300">Dismiss selected ({selectedVisaDraftIds.length})</button></div></div>}
          <div className="space-y-3">
            {filteredVisaDrafts.map((draft) => <div key={draft.id} className="rounded-xl bg-white p-4 shadow-sm"><label className="flex cursor-pointer items-start gap-3"><input type="checkbox" checked={selectedVisaDraftIds.includes(draft.id)} onChange={() => toggleVisaDraftSelection(draft.id)} className="mt-1 h-4 w-4 shrink-0 accent-violet-600" aria-label={`Select ${draft.title}`} /><span className="font-semibold text-gray-900">{draft.title}</span></label><p className="mt-1 text-sm text-violet-700">Visa Job · {draft.source_name} · {draft.country.toUpperCase()}</p><a href={draft.apply_link} target="_blank" rel="noreferrer" className="mt-2 block break-all text-sm text-blue-600 underline">Open official listing</a><div className="mt-3 flex flex-wrap gap-2"><button onClick={() => editVisaDraft(draft)} className="rounded-lg bg-blue-600 px-4 py-2 font-semibold text-white hover:bg-blue-700">Edit</button><button onClick={() => reviewVisaDraft(draft.id, "approve")} className="rounded-lg bg-green-600 px-4 py-2 font-semibold text-white hover:bg-green-700">Approve & publish</button><button onClick={() => reviewVisaDraft(draft.id, "dismiss")} className="rounded-lg bg-gray-200 px-4 py-2 font-semibold text-gray-800 hover:bg-gray-300">Dismiss</button></div></div>)}
            {!visaDrafts.length && <p className="rounded-lg bg-white p-3 text-sm text-gray-600">No verified sponsored openings are waiting for review.</p>}
            {visaDrafts.length > 0 && !filteredVisaDrafts.length && <p className="rounded-lg bg-white p-3 text-sm text-gray-600">No pending sponsored opening matches that title.</p>}
          </div>
          <div className="mt-5 flex justify-center"><button type="button" onClick={() => setShowVisaAgent(false)} className="rounded-lg border border-violet-300 bg-white px-5 py-2 font-semibold text-violet-800 hover:bg-violet-100">Close Visa Jobs Agent</button></div>
        </>}
      </section>

      <section className="mb-8 rounded-2xl border border-blue-100 bg-blue-50 p-5 shadow-sm">
        <button type="button" onClick={() => setShowCompanyAgent(!showCompanyAgent)} className="flex w-full items-center justify-between text-left text-xl font-bold text-blue-950">
          Company Jobs Agent
          <span>{showCompanyAgent ? "−" : "+"}</span>
        </button>
        {showCompanyAgent && (
          <>
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm text-blue-800">Add only verified official company careers pages. Every opening stays in review until you approve it. Scans can save an explicit careers or hiring email published on the source's own domain, then enable secure Marketlence applications for that source.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={(event) => { event.preventDefault(); scanCompanySources("in"); }} disabled={companyScanning || companySources.length === 0} className="rounded-lg bg-indigo-700 px-4 py-2 font-semibold text-white disabled:cursor-not-allowed disabled:bg-indigo-300 hover:bg-indigo-800">{companyScanScope === "in" ? "Scanning India resources..." : companyScanning ? "Other scan in progress" : "Scan India private resources"}</button>
            <button type="button" onClick={(event) => { event.preventDefault(); scanCompanySources(); }} disabled={companyScanning || companySources.length === 0} className="rounded-lg bg-blue-600 px-4 py-2 font-semibold text-white disabled:cursor-not-allowed disabled:bg-blue-300 hover:bg-blue-700">{companyScanScope === "all" ? "Scanning all resources..." : companyScanning ? "Other scan in progress" : "Scan all resources (restart paused)"}</button>
          </div>
        </div>

        <form onSubmit={addCompanySource} className="mb-5 grid gap-2 md:grid-cols-[1fr_2fr_160px_150px_auto]">
          <input value={companySourceName} onChange={(e) => setCompanySourceName(e.target.value)} placeholder="Company name (for example, TCS)" className="rounded-lg border p-2" required />
          <input type="url" value={companySourceUrl} onChange={(e) => setCompanySourceUrl(e.target.value)} placeholder="Verified HTTPS company careers page" className="rounded-lg border p-2" required />
          <select value={companySourceCategory} onChange={(e) => setCompanySourceCategory(e.target.value)} className="rounded-lg border p-2">
            <option value="Private">Private company</option>
            <option value="Government">PSU / public-sector</option>
          </select>
          <select value={companySourceCountry} onChange={(e) => setCompanySourceCountry(e.target.value)} className="rounded-lg border p-2" aria-label="Country for this resource">
            <option value="global">Global / multiple countries</option>
            {COUNTRIES.map(({ code, name }) => <option key={code} value={code}>{name}</option>)}
          </select>
          <button type="submit" className="rounded-lg bg-slate-800 px-4 py-2 font-semibold text-white hover:bg-slate-900">Add source</button>
        </form>

        <div className="mb-5 space-y-2">
          {companySources.map((source) => (
            <div key={source.id} className="flex flex-col gap-2 rounded-lg bg-white p-3 text-sm sm:flex-row sm:items-center sm:justify-between">
              <span><b>{source.name}</b> ({source.job_category} · {(COUNTRIES.find((country) => country.code === source.country)?.name) || "Global"}) — {source.url}<small className={`block mt-1 ${source.last_scan_error ? "text-red-600" : "text-gray-500"}`}>{source.last_scan_error ? `Scan issue: ${source.last_scan_error}` : source.last_scan_at ? `Last scan found ${source.last_found_count || 0} new listing(s)` : "Not scanned yet"}</small><small className={`mt-1 block font-semibold ${source.application_email_verified ? "text-emerald-700" : "text-amber-700"}`}>{source.application_email_verified ? `${source.application_email_provenance === "auto_discovered" ? "Official hiring contact found automatically" : "Marketlence forwarding enabled"} → ${source.application_email}` : "Official site apply only — no published hiring email found"}</small></span>
              <div className="flex flex-wrap gap-3"><button onClick={() => setCompanySourceHiringEmail(source)} className="font-semibold text-emerald-700 hover:text-emerald-900">{source.application_email_verified ? "Change hiring email" : "Add verified hiring email"}</button><button onClick={() => setCompanySourceEnabled(source, !source.enabled)} className="font-semibold text-blue-700 hover:text-blue-900">{source.enabled ? "Pause" : "Retry"}</button><button onClick={() => removeCompanySource(source.id)} className="font-semibold text-red-600 hover:text-red-800">Remove</button></div>
            </div>
          ))}
          {companySources.length === 0 && <p className="rounded-lg bg-white p-3 text-sm text-gray-600">Add an official company careers page first, then scan it.</p>}
        </div>

        <div className="mb-2 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"><h3 className="font-bold text-blue-950">Company openings waiting for review ({filteredCompanyDrafts.length}{companyDraftSearch ? ` of ${companyDrafts.length}` : ""})</h3><input value={companyDraftSearch} onChange={(event) => setCompanyDraftSearch(event.target.value)} placeholder="Search pending jobs by title" className="w-full rounded-lg border border-blue-200 bg-white px-3 py-2 text-sm outline-none focus:border-blue-500 sm:max-w-sm" aria-label="Search pending company openings by title" /></div>
        {companyDrafts.length > 0 && (
          <div className="mb-3 flex flex-col gap-3 rounded-xl border border-blue-200 bg-blue-100/70 p-3 sm:flex-row sm:items-center sm:justify-between">
            <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-blue-950">
              <input type="checkbox" checked={filteredCompanyDrafts.length > 0 && filteredCompanyDrafts.every((draft) => selectedCompanyDraftIds.includes(draft.id))} onChange={toggleAllCompanyDrafts} className="h-4 w-4 accent-blue-600" />
              Select matching openings
            </label>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={approveSelectedCompanyDrafts} disabled={!selectedCompanyDraftIds.length || bulkApprovingCompany} className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-bold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:bg-blue-300">
                {bulkApprovingCompany ? "Publishing selected openings..." : `Approve selected (${selectedCompanyDraftIds.length})`}
              </button>
              <button type="button" onClick={dismissSelectedCompanyDrafts} disabled={!selectedCompanyDraftIds.length} className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-bold text-white hover:bg-rose-700 disabled:cursor-not-allowed disabled:bg-rose-300">
                Dismiss selected ({selectedCompanyDraftIds.length})
              </button>
            </div>
          </div>
        )}
        <div className="space-y-3">
          {filteredCompanyDrafts.map((draft) => (
            <div key={draft.id} className="rounded-xl bg-white p-4 shadow-sm">
              <label className="flex cursor-pointer items-start gap-3">
                <input type="checkbox" checked={selectedCompanyDraftIds.includes(draft.id)} onChange={() => toggleCompanyDraftSelection(draft.id)} className="mt-1 h-4 w-4 shrink-0 accent-blue-600" aria-label={`Select ${draft.title}`} />
                <span className="font-semibold text-gray-900">{draft.title}</span>
              </label>
              <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-gray-600">
                <span>{draft.source_name} · {draft.job_category}</span>
                {draft.visa_sponsorship && <span className="rounded-full bg-violet-100 px-2 py-1 text-xs font-bold text-violet-700">Visa detected</span>}
              </p>
              <a href={draft.apply_link} target="_blank" rel="noreferrer" className="mt-2 block break-all text-sm text-blue-600 underline">Open official company listing</a>
              <div className="mt-3 flex flex-wrap gap-2">
                <button onClick={() => editCompanyDraft(draft)} className="rounded-lg bg-blue-600 px-4 py-2 font-semibold text-white hover:bg-blue-700">Edit</button>
                <button onClick={() => reviewCompanyDraft(draft.id, "approve")} className="rounded-lg bg-green-600 px-4 py-2 font-semibold text-white hover:bg-green-700">Approve & publish</button>
                <button onClick={() => reviewCompanyDraft(draft.id, "dismiss")} className="rounded-lg bg-gray-200 px-4 py-2 font-semibold text-gray-800 hover:bg-gray-300">Dismiss</button>
              </div>
            </div>
          ))}
          {companyDrafts.length === 0 && <p className="rounded-lg bg-white p-3 text-sm text-gray-600">No new company openings are waiting for review.</p>}
          {companyDrafts.length > 0 && filteredCompanyDrafts.length === 0 && <p className="rounded-lg bg-white p-3 text-sm text-gray-600">No pending company opening matches that title.</p>}
        </div>
        <div className="mt-5 flex justify-center">
          <button type="button" onClick={() => setShowCompanyAgent(false)} className="rounded-lg border border-blue-300 bg-white px-5 py-2 font-semibold text-blue-800 transition hover:bg-blue-100">
            Close Company Jobs Agent
          </button>
        </div>
          </>
        )}
      </section>

      {role === "superadmin" && (
  <>
    <h1 className="text-2xl font-bold mb-4">🛡 Admin Requests</h1>

    {adminRequests.length === 0 ? (
      <p>No pending admin requests</p>
    ) : (
      adminRequests.map(req => (
        <div
          key={req.id}
          className="bg-white p-4 rounded-lg shadow mb-3 border"
        >
          <p><b>Name:</b> {req.username}</p>
          <p><b>Email:</b> {req.email}</p>

          <div className="flex gap-2 mt-2">
            <button
              onClick={() => approveAdmin(req.id)}
              className="bg-green-500 text-white px-3 py-1 rounded"
            >
              Approve
            </button>

            <button
              onClick={() => rejectAdmin(req.id)}
              className="bg-red-500 text-white px-3 py-1 rounded"
            >
              Reject
            </button>
          </div>
        </div>
      ))
    )}
  </>
)}

      {/* 🔹 JOBS SECTION */}
      <h1 className="text-2xl font-bold mb-4">💼 Jobs Section</h1>

      {role === "superadmin" && (
        <section className="mb-8 overflow-hidden rounded-2xl border border-rose-200 bg-white shadow-sm">
          <div className="bg-gradient-to-r from-rose-700 to-red-600 px-5 py-4 text-white">
            <p className="text-xs font-black tracking-[0.18em] text-rose-100">SUPER ADMIN · PERMANENT CLEANUP</p>
            <h2 className="mt-1 text-xl font-black">Delete jobs posted before a selected date</h2>
            <p className="mt-1 text-sm text-rose-100">Preview first, then type the required confirmation. This cannot be undone.</p>
          </div>
          <div className="p-5">
            <div className="grid gap-3 md:grid-cols-[1fr_auto_auto] md:items-end">
              <label className="text-sm font-bold text-slate-700">Delete jobs posted before
                <input type="date" value={cleanupDate} onChange={(event) => { setCleanupDate(event.target.value); setCleanupPreview(null); setCleanupConfirmation(""); }} className="mt-1 block w-full rounded-xl border border-slate-300 px-3 py-2.5" />
              </label>
              <label className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm font-semibold text-amber-900">
                <input type="checkbox" checked={cleanupIncludeEmployer} onChange={(event) => { setCleanupIncludeEmployer(event.target.checked); setCleanupPreview(null); setCleanupConfirmation(""); }} />
                Include employer-posted jobs
              </label>
              <button type="button" onClick={previewJobCleanup} disabled={cleanupLoading || !cleanupDate} className="rounded-xl bg-slate-900 px-5 py-3 font-bold text-white transition hover:bg-slate-700 disabled:opacity-50">
                {cleanupLoading ? "Loading…" : "Preview jobs"}
              </button>
            </div>
            <p className="mt-3 text-xs leading-5 text-slate-500">Employer jobs are protected by default. Select the checkbox only if you intentionally want to remove them too.</p>
            {cleanupPreview && <div className="mt-5 rounded-xl border border-rose-200 bg-rose-50 p-4">
              <p className="font-black text-rose-900"><span className="text-2xl">{cleanupPreview.count}</span> job(s) will be permanently deleted.</p>
              {cleanupPreview.examples?.length > 0 && <div className="mt-3 space-y-1 text-sm text-rose-900">{cleanupPreview.examples.map((job) => <p key={job.id}>• {job.title} — {job.company || "Unknown company"} ({job.posted_at ? String(job.posted_at).slice(0, 10) : "No date"})</p>)}</div>}
              {cleanupPreview.count > 0 && <div className="mt-4 flex flex-col gap-3 sm:flex-row"><input value={cleanupConfirmation} onChange={(event) => setCleanupConfirmation(event.target.value)} placeholder={`Type DELETE ${cleanupDate} to confirm`} className="min-w-0 flex-1 rounded-xl border border-rose-300 bg-white px-3 py-2.5 text-sm" /><button type="button" onClick={deleteJobsBeforeDate} disabled={cleanupLoading || cleanupConfirmation !== `DELETE ${cleanupDate}`} className="rounded-xl bg-rose-700 px-5 py-3 font-black text-white transition hover:bg-rose-800 disabled:cursor-not-allowed disabled:opacity-40">Delete {cleanupPreview.count} job(s)</button></div>}
              {cleanupPreview.count === 0 && <p className="mt-3 text-sm font-semibold text-emerald-700">Nothing matches this cleanup rule.</p>}
            </div>}
          </div>
        </section>
      )}

      <section className="mb-8">
        <button type="button" onClick={() => setShowPostedJobs(!showPostedJobs)} className="mb-4 flex w-full items-center justify-between rounded-xl bg-white p-4 text-left text-lg font-bold text-gray-800 shadow hover:bg-gray-50">
          Posted Jobs ({jobs.length})
          <span>{showPostedJobs ? "−" : "+"}</span>
        </button>
        {showPostedJobs && (
          <>
        <div className="mb-4 flex flex-col gap-3 rounded-xl bg-white p-4 shadow sm:flex-row">
          <input type="search" value={jobSearch} onChange={(e) => setJobSearch(e.target.value)} placeholder="Search by job title, company or location" className="min-w-0 flex-1 rounded-lg border p-2" />
          <select value={jobFilter} onChange={(e) => setJobFilter(e.target.value)} className="rounded-lg border p-2">
            <option value="all">All posted jobs</option>
            <option value="accepting">Accepting applications</option>
            <option value="closed">Applications closed</option>
          </select>
        </div>

        {filteredJobs.map((job) => {
          const acceptsApplications = job.apply_enabled !== false || Boolean(job.apply_link || job.applyLink);
          return (
            <div key={job.id} className="mb-3 flex flex-col gap-3 rounded-lg border bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="text-lg font-semibold">{job.title}</h3>
                <p className="text-sm text-gray-600">{job.company} · {job.location}</p>
                <p className={`mt-1 text-xs font-semibold ${acceptsApplications ? "text-green-700" : "text-amber-700"}`}>
                  {acceptsApplications ? (job.apply_link ? "Company apply link active" : "Internal applications active") : "Applications closed"}
                </p>
              </div>
              <div className="flex gap-2">
                <button onClick={() => startEditingJob(job)} className="rounded-lg bg-blue-600 px-4 py-2 font-medium text-white hover:bg-blue-700">Edit</button>
                <button onClick={() => handleJobDelete(job.id)} className="rounded-lg bg-red-500 px-4 py-2 font-medium text-white hover:bg-red-600">Delete</button>
              </div>
            </div>
          );
        })}
        {filteredJobs.length === 0 && <p className="rounded-lg bg-white p-4 text-gray-500 shadow">No posted jobs match this filter.</p>}
        <div className="mt-5 flex justify-center">
          <button type="button" onClick={() => setShowPostedJobs(false)} className="rounded-lg border border-gray-300 bg-white px-5 py-2 font-semibold text-gray-700 transition hover:bg-gray-100">
            Close Posted Jobs
          </button>
        </div>
          </>
        )}
      </section>

      {editingJob && createPortal(
        <div className="fixed inset-0 z-[100] overflow-y-auto bg-slate-950/55 p-4 backdrop-blur-sm sm:p-8" role="dialog" aria-modal="true" aria-labelledby="edit-job-title">
          <section className="mx-auto my-4 w-full max-w-3xl rounded-3xl border border-white/80 bg-white p-5 shadow-2xl sm:my-8 sm:p-7">
          <div className="mb-5 flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
            <div><p className="text-xs font-black tracking-[.15em] text-blue-600">JOB EDITOR</p><h2 id="edit-job-title" className="mt-1 text-xl font-black text-slate-950">Edit Job: {editingJob.title}</h2><p className="mt-1 text-sm text-slate-500">Your changes stay saved here if you switch tabs or refresh this page.</p></div>
            <button type="button" onClick={closeEditingJob} className="rounded-xl border border-slate-200 px-3 py-2 text-sm font-bold text-slate-700 transition hover:bg-slate-100">Cancel</button>
          </div>
          <form onSubmit={saveEditedJob} className="space-y-3">
            {[['title', 'Job Title'], ['company', 'Company'], ['location', 'Location'], ['salary', 'Salary'], ['experience', 'Experience'], ['skills', 'Skills'], ['type', 'Job Type']].map(([field, label]) => (
              <input key={field} type="text" placeholder={label} value={editingJob[field] || ""} onChange={(e) => updateEditingJob({ [field]: e.target.value })} className="w-full rounded border p-2" />
            ))}
            <select value={editingJob.mode || ""} onChange={(e) => updateEditingJob({ mode: e.target.value })} className="w-full rounded border p-2">
              <option value="">Work mode: Not set</option>
              <option value="Onsite">Onsite</option>
              <option value="Remote">Remote</option>
              <option value="Hybrid">Hybrid</option>
              <option value="Visa">Visa Jobs</option>
            </select>
            <select value={editingJob.jobCategory || ""} onChange={(e) => updateEditingJob({ jobCategory: e.target.value })} className="w-full rounded border p-2">
              <option value="">Job sector: Not set</option>
              <option value="Private">Private job</option>
              <option value="Government">Government job</option>
            </select>
            <label className="block text-sm font-semibold text-gray-700">
              Last date to apply
              <input type="date" value={editingJob.last_date || editingJob.lastDate || ""} onChange={(e) => updateEditingJob({ lastDate: e.target.value, last_date: e.target.value })} className="mt-1 w-full rounded border p-2" />
            </label>
            <textarea placeholder="Job Description" value={editingJob.description || ""} maxLength={3000} rows="7" onChange={(e) => updateEditingJob({ description: e.target.value })} className="w-full rounded border p-2" />
            <p className="text-right text-xs text-gray-500">{(editingJob.description || "").length}/3000 characters</p>
            <label className="flex items-center gap-3 rounded-lg border border-blue-100 bg-blue-50 p-3 text-sm font-semibold text-blue-900">
              <input type="checkbox" checked={editingJob.applyEnabled} onChange={(e) => updateEditingJob({ applyEnabled: e.target.checked })} className="h-4 w-4 accent-blue-600" />
              Enable internal Apply button for this job
            </label>
            {!editingJob.applyEnabled && <input type="url" placeholder="Company application link (https://...)" value={editingJob.applyLink || ""} onChange={(e) => updateEditingJob({ applyLink: e.target.value })} className="w-full rounded border p-2" />}
            <div className="flex flex-wrap justify-end gap-3 border-t border-slate-100 pt-4"><button type="button" onClick={closeEditingJob} className="rounded-xl border border-slate-200 px-5 py-2.5 font-bold text-slate-700 hover:bg-slate-100">Cancel</button><button type="submit" className="rounded-xl bg-green-600 px-6 py-2.5 font-semibold text-white shadow-lg shadow-green-200 transition hover:bg-green-700">Save Changes</button></div>
          </form>
        </section>
        </div>
      , document.body)}

      

      {/* 🔹 ADD JOB CARD */}
      <div className="bg-white p-6 rounded-lg shadow mb-8">
        <h2 className="text-xl font-bold mb-4">➕ Add Job</h2>

        <form onSubmit={addJob}>
          <input
            type="text"
            placeholder="Job Title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="border p-2 rounded w-full mb-3"
          />

          <input
            type="text"
            placeholder="Salary"
            value={salary}
            onChange={(e) => setSalary(e.target.value)}
            className="border p-2 rounded w-full mb-3"
          />

          <input
            type="text"
            placeholder="Experience"
            value={experience}
            onChange={(e) => setExperience(e.target.value)}
            className="border p-2 rounded w-full mb-3"
          />

          <input
            type="text"
            placeholder="Skills"
            value={skills}
            onChange={(e) => setSkills(e.target.value)}
            className="border p-2 rounded w-full mb-3"
          />

          <input
            type="text"
            placeholder="Job Type"
            value={type}
            onChange={(e) => setType(e.target.value)}
            className="border p-2 rounded w-full mb-3"
          />

          <select
            value={jobCategory}
            onChange={(e) => setJobCategory(e.target.value)}
            className="border p-2 rounded w-full mb-3"
          >
            <option value="">Select job sector</option>
            <option value="Private">Private job</option>
            <option value="Government">Government job</option>
          </select>

          <select
            value={mode}
            onChange={(e) => setMode(e.target.value)}
            className="border p-2 rounded w-full mb-3"
          >
            <option value="">Select work mode</option>
            <option value="Onsite">Onsite</option>
            <option value="Remote">Remote</option>
            <option value="Hybrid">Hybrid</option>
            <option value="Visa">Visa Jobs</option>
          </select>

          <input
            type="text"
            placeholder="Company"
            value={company}
            onChange={(e) => setCompany(e.target.value)}
            className="border p-2 rounded w-full mb-3"
          />

          <input
            type="text"
            placeholder="Location"
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            className="border p-2 rounded w-full mb-3"
          />

          <label className="mb-3 block text-sm font-semibold text-gray-700">
            Country where this job is available
            <select value={jobCountry} onChange={(e) => setJobCountry(e.target.value)} className="mt-1 border p-2 rounded w-full">
              {COUNTRIES.map(({ code, name }) => <option key={code} value={code}>{name}</option>)}
            </select>
          </label>

          <label className="mb-3 block text-sm font-semibold text-gray-700">
            Last date to apply
            <input
              type="date"
              value={lastDate}
              onChange={(e) => setLastDate(e.target.value)}
              className="mt-1 border p-2 rounded w-full"
            />
          </label>

          <textarea
  placeholder="Job Description"
  value={description}
  onChange={(e) => setDescription(e.target.value)}
  maxLength={3000}
  rows="6"
  className="border p-2 rounded w-full mb-1"
/>
          <p className="mb-3 text-right text-xs text-gray-500">{description.length}/3000 characters</p>

          <label className="mb-4 flex items-center gap-3 rounded-lg border border-blue-100 bg-blue-50 p-3 text-sm font-semibold text-blue-900">
            <input
              type="checkbox"
              checked={applyEnabled}
              onChange={(e) => setApplyEnabled(e.target.checked)}
              className="h-4 w-4 accent-blue-600"
            />
            Enable Apply button for this job
          </label>

          {!applyEnabled && (
            <input
              type="url"
              placeholder="Company application link (https://...)"
              value={applyLink}
              onChange={(e) => setApplyLink(e.target.value)}
              className="border p-2 rounded w-full mb-3"
            />
          )}

          <h3 className="font-semibold mb-2">Chatbot Questions</h3>

{questions.map((q, index) => (
  <input
    key={index}
    type="text"
    placeholder={`Question ${index + 1}`}
    value={q}
    onChange={(e) => {
      const newQ = [...questions];
      newQ[index] = e.target.value;
      setQuestions(newQ);
    }}
    className="border p-2 rounded w-full mb-2"
  />
))}

<button
  type="button"
  onClick={() => setQuestions([...questions, ""])}
  className="bg-gray-300 px-3 py-1 rounded mb-3"
>
  + Add Question
</button>

          <button
            type="submit"
            className="bg-blue-600 text-white px-6 py-2 rounded-lg hover:bg-blue-700"
          >
            Add Job
          </button>
        </form>
      </div>

      {/* 🔹 APPLICATIONS SECTION */}
      <h1 className="text-2xl font-bold mb-4 mt-10">
  
  📋 Applications ({filteredApplications.length})
  
  
</h1>

<div className="flex flex-wrap gap-3 mb-4">

  {/* STATUS FILTER */}
  <div className="flex gap-2 items-center">
  <span className="text-sm font-semibold">Status:</span>

  <button onClick={() => setFilterStatus("all")}
    className={`px-3 py-1 rounded ${filterStatus==="all"?"bg-blue-600 text-white":"bg-gray-200"}`}>
    All
  </button>

  <button onClick={() => setFilterStatus("Under Review")}
    className={`px-3 py-1 rounded ${filterStatus==="Under Review"?"bg-amber-600 text-white":"bg-gray-200"}`}>
    Under Review
  </button>

  <button onClick={() => setFilterStatus("Not Selected")}
    className={`px-3 py-1 rounded ${filterStatus==="Not Selected"?"bg-red-600 text-white":"bg-gray-200"}`}>
    Not Selected
  </button>

  <button onClick={() => setFilterStatus("Applied")}
    className={`px-3 py-1 rounded ${filterStatus==="Applied"?"bg-blue-600 text-white":"bg-gray-200"}`}>
    Applied
  </button>

  </div>


  {/* SHORTLIST FILTER */}
  <div className="flex gap-2 items-center mt-2">
  <span className="text-sm font-semibold">Type:</span>

  <button onClick={() => setFilterType("shortlisted")}
    className={`px-3 py-1 rounded ${filterType==="shortlisted"?"bg-purple-600 text-white":"bg-gray-200"}`}>
    ⭐ Shortlisted
  </button>

  </div>
  

  <button
  onClick={() => {
    setFilterStatus("all");
    setFilterType("all");
  }}
  className="px-3 py-1 rounded bg-blue-600 text-white"
>
  Reset
</button>

  
</div>

<button
  onClick={() => navigate("/admin/candidates")}
  className="px-4 py-2 rounded-xl font-medium transition-all duration-300
  hover:bg-blue-600 hover:text-white hover:scale-105"
>
  Candidate Directory{candidateCount !== null ? ` (${candidateCount})` : ""}
</button>

<button
  onClick={refreshCandidates}
  disabled={candidateRefreshing}
  className="ml-2 rounded-xl border border-blue-200 bg-white px-4 py-2 font-medium text-blue-700 transition-all duration-300 hover:bg-blue-600 hover:text-white disabled:opacity-60"
>
  {candidateRefreshing ? "Refreshing candidates…" : "↻ Refresh Candidates"}
</button>

<button
  onClick={() => navigate("/profile")}
  className="px-4 py-2 rounded-xl font-medium transition-all duration-300
  hover:bg-blue-600 hover:text-white hover:scale-105"
>
  👤 Profile
</button>

      <button
        onClick={handleLogout}
        className="bg-black text-white px-4 py-2 rounded-lg hover:bg-gray-800 mb-6"
      >
        Logout
      </button>

      <button
  onClick={() => navigate("/")}
  className="bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700 mr-2"
>
  🏠 Home
</button>

      <button
  onClick={deleteAllApplications}
  className="bg-red-700 text-white px-4 py-2 rounded-lg hover:bg-red-800 ml-2"
>
  🗑 Delete All
</button>

      {(applications || []).length === 0 ? (
  <p>No applications yet</p>
) : (
  <>
    {(filteredApplications || []).map(app => {
      const hasAnswers = answersMap?.[app.id] || false;


  return (
    <div
      key={app.id}
      className="bg-white shadow-md rounded-lg p-5 mb-4 border"
    >
            <div className="mb-4 rounded-xl border border-indigo-100 bg-gradient-to-r from-indigo-50 to-blue-50 p-4">
              <p className="text-xs font-black uppercase tracking-[0.16em] text-indigo-600">Applied for</p>
              <h3 className="mt-1 text-lg font-black text-slate-950">{app.title || "Deleted Job"}</h3>
              <p className="mt-1 text-sm font-semibold text-slate-600">
                {app.company || "Unknown Company"} · Job #{app.jobid || app.job_id || app.jobId || "—"}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Application #{app.id}{app.created_at ? ` · Submitted ${new Date(app.created_at).toLocaleString()}` : ""}
              </p>
            </div>
            <p><b>Name:</b> {app.name}</p>
            {(shortlisted || []).find(item => item.id === app.id) && (
  <span className="ml-2 px-2 py-1 bg-green-100 text-green-700 rounded text-sm font-semibold">
  ✔ Shortlisted
</span>
)}
            <p><b>Email:</b> {app.email}</p>
           <p className="mb-2">
  <b>Status:</b>{" "}
  <span
    className={`ml-2 px-2 py-1 rounded text-white text-sm font-semibold ${
      app.status === "Selected"
        ? "bg-green-500"
        : app.status === "Not Selected"
        ? "bg-red-500"
        : "bg-yellow-500"
    }`}
  >
    {app.status || "Applied"}
  </span>
</p>

            <div className="mt-2 flex gap-2">
  <select
    value={app.status || "Applied"}
    onChange={(e) => updateStatus(app.id, e.target.value)}
    className="rounded border border-gray-300 px-3 py-1 text-sm font-semibold"
  >
    {['Applied', 'Under Review', 'Shortlisted', 'Interview Scheduled', 'Interview Completed', 'Selected', 'Not Selected'].map((status) => <option key={status} value={status}>{status}</option>)}
  </select>
  <button
    onClick={() => updateStatus(app.id, "Under Review")}
    className="px-3 py-1 bg-green-500 text-white rounded hover:bg-green-600"
  >
    Mark under review
  </button>

  <button
    onClick={() => updateStatus(app.id, "Not Selected")}
    className="px-3 py-1 bg-yellow-500 text-white rounded hover:bg-yellow-600"
  >
    Not selected
  </button>

  

<button
  title={
    !hasAnswers
      ? "No answers yet"
      : loadingMap[app.id]
      ? "Loading..."
      : "View answers"
  }
  onClick={() => {
    if (activeChatId === app.id) {
      setActiveChatId(null); // close
    } else {
      setActiveChatId(app.id); // open
      fetchChat(app.id); // load data
    }
  }}
  disabled={!hasAnswers || loadingMap?.[app.id]}
  className={`relative flex items-center gap-2 px-4 py-2 rounded-lg transition-all duration-200
    ${
      hasAnswers
        ? "bg-gradient-to-r from-indigo-500 to-purple-600 text-white hover:scale-105 shadow-md"
        : "bg-gray-300 text-gray-500 cursor-not-allowed opacity-60"
    }
  `}
>
  {loadingMap[app.id] ? "⏳ Loading..." : "📊 View Answers"}

  {/* 🔥 COUNT BADGE */}
  {hasAnswers && !loadingMap[app.id] && (
    <span className="absolute -top-2 -right-2 bg-yellow-400 text-black text-xs font-bold px-2 py-0.5 rounded-full shadow">
      {(countMap?.[app.id] || 0) > 0
  ? `${countMap[app.id]} Answers`
  : "No answers"}
    </span>
  )}
</button>
</div>

{activeChatId === app.id && (
  <div className="mt-4 bg-gray-100 p-4 rounded-lg w-full transition-all duration-300 animate-fadeIn">
    {chatData.map((item, i) => (
      <div key={i} className="mb-2">
        <p><b>Q:</b> {item.question}</p>
        <p><b>A:</b> {item.answer}</p>
      </div>
    ))}
  </div>
)}


            <div className="mt-3 flex gap-3 flex-wrap">

{app.resume ? (
  <a
    href={
  app.resume.startsWith("http")
    ? app.resume
    : `https://humorous-fulfillment-production-1f5e.up.railway.app/uploads/${app.resume}`
}
    target="_blank"
    rel="noreferrer"
    className="inline-flex items-center gap-2 mt-2 px-4 py-2 bg-gradient-to-r from-blue-500 to-indigo-500 text-white rounded-lg shadow hover:scale-105 transition"
  >
    📄 View Resume
  </a>
) : (
  <span className="text-gray-400 mt-2 inline-block">
    No Resume ❌
  </span>
)}

            <button
  onClick={() => handleDelete(app.id)}
  className="px-4 py-2 bg-red-500 text-white rounded-lg hover:bg-red-600"
>
  Delete
</button>

<button
  onClick={() => addToShortlist(app)}
  disabled={(shortlisted || []).find(item => item.id === app.id)}
  className={`px-3 py-1 rounded text-white ml-2 ${
    shortlisted.find(item => item.id === app.id)
      ? "bg-gray-400 cursor-not-allowed"
      : "bg-blue-500 hover:bg-blue-600"
  }`}
>
  {shortlisted.find(item => item.id === app.id)
    ? "✔ Shortlisted"
    : "⭐ Shortlist"}
</button>
          </div>
          </div>
        );
    })}
  </>
)}
      

<h1 className="text-2xl font-bold mt-10 mb-4">
  ⭐ Shortlisted ({shortlisted.length})
</h1>

<button
  onClick={() => setShortlisted([])}
  className="mb-4 px-4 py-2 bg-red-600 text-white rounded hover:bg-red-700"
>
  Clear All ❌
</button>

{shortlisted.length === 0 ? (
  <p className="text-gray-500">No shortlisted candidates yet</p>
) : (
  shortlisted.map(app => (
    <div
      key={app.id}
      className="bg-white shadow-md rounded-lg p-4 mb-4 border"
    >
      <p><b>Name:</b> {app.name}</p>
      {(shortlisted || []).find(item => item.id === app.id) && (
  <span className="ml-2 text-green-600 font-bold">
    ✔ Shortlisted
  </span>
)}
      <p><b>Email:</b> {app.email}</p>
      <p><b>Job ID:</b> {app.jobId}</p>

      <button
        onClick={() => removeFromShortlist(app.id)}

        className="mt-2 px-3 py-1 bg-red-500 text-white rounded"
      >
        Remove ❌
      </button>

      
    </div>
    

    
  ))
)}


    </div>

  </div>
  
);
}



export default AdminDashboard;
