import ApplyForm from "../components/ApplyForm";
import React, { useEffect, useMemo, useRef, useState } from "react";
import axios from "axios";
import CompanyLogo from "../components/CompanyLogo";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import FeaturedJobsSection from "../components/FeaturedJobsSection";
import toast from "react-hot-toast";
import { Flag, ShieldCheck, X } from "lucide-react";
import { parseRecentlyViewedJobs, RECENT_JOBS_KEY, rememberRecentlyViewedJob } from "../utils/recentJobs";
import { isExpiredJob, jobDeadlineLabel } from "../utils/jobQuality";
import { jobTrustSignal } from "../utils/jobTrust";

const JOBS_API = "https://humorous-fulfillment-production-1f5e.up.railway.app/api/jobs";

function JobDetails() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const applyFormRef = useRef(null);
  const [job, setJob] = useState(null);
  const [allJobs, setAllJobs] = useState([]);
  const [showForm, setShowForm] = useState(false);
  const [search, setSearch] = useState("");
  const [locationFilter, setLocationFilter] = useState("");
  const [modeFilter, setModeFilter] = useState("");
  const [jobCategory, setJobCategory] = useState("");
  const [showReport, setShowReport] = useState(false);
  const [reportReason, setReportReason] = useState("Scam or suspicious");
  const [reportDetails, setReportDetails] = useState("");
  const [reportBusy, setReportBusy] = useState(false);

  useEffect(() => {
    axios
      .get(JOBS_API)
      .then((res) => {
        const internalJobs = Array.isArray(res.data) ? res.data : [];
        const externalJobs = JSON.parse(localStorage.getItem("externalJobs") || "[]");
        const jobs = [...internalJobs, ...externalJobs];
        setAllJobs(jobs);
        const found = jobs.find((item) => String(item.id) === String(id));
        if (found) return setJob(found);
        axios.get(`${JOBS_API}/slug/${encodeURIComponent(id)}`).then((response) => setJob(response.data)).catch(() => setJob(null));
      })
      .catch((error) => console.log(error));
  }, [id]);

  useEffect(() => {
    if (!job) return;
    document.title = `${job.title} at ${job.company} | MarketLence Jobs`;
    try {
      const recentJobs = rememberRecentlyViewedJob(parseRecentlyViewedJobs(localStorage.getItem(RECENT_JOBS_KEY)), job);
      localStorage.setItem(RECENT_JOBS_KEY, JSON.stringify(recentJobs));
    } catch {}
    if (job.employer_id) {
      const key = localStorage.getItem("mlVisitorKey") || `${Date.now()}-${Math.random()}`;
      localStorage.setItem("mlVisitorKey", key);
      axios.post(`https://humorous-fulfillment-production-1f5e.up.railway.app/api/employer/jobs/${job.id}/track`, { type: "view", visitorKey: key }).catch(() => {});
    }
    const script = document.createElement("script");
    script.type = "application/ld+json";
    script.text = JSON.stringify({ "@context":"https://schema.org", "@type":"JobPosting", title:job.title, description:job.description, datePosted:job.posted_at || new Date().toISOString(), hiringOrganization:{"@type":"Organization",name:job.company}, jobLocation:{"@type":"Place",address:{"@type":"PostalAddress",addressLocality:job.location || "India",addressCountry:"IN"}}, employmentType:job.type || "FULL_TIME", validThrough:job.last_date || undefined });
    document.head.appendChild(script);
    return () => { document.head.removeChild(script); };
  }, [job]);

  useEffect(() => {
    if (showForm && applyFormRef.current) {
      window.scrollTo({ top: applyFormRef.current.offsetTop - 80, behavior: "smooth" });
    }
  }, [showForm]);

  const relatedJobs = useMemo(() => {
    if (!job) return [];
    const currentCategory = String(job.job_category || job.jobCategory || "").toLowerCase();
    const currentLocation = String(job.location || "").toLowerCase();

    return allJobs
      .filter((item) => String(item.id) !== String(job.id))
      .map((item) => ({
        item,
        score:
          (currentCategory && String(item.job_category || item.jobCategory || "").toLowerCase() === currentCategory ? 2 : 0) +
          (currentLocation && String(item.location || "").toLowerCase() === currentLocation ? 1 : 0),
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 4)
      .map(({ item }) => item);
  }, [allJobs, job]);

  const openFilteredJobs = (event) => {
    event.preventDefault();
    localStorage.setItem("jobSearch", search);
    localStorage.setItem("jobLocation", locationFilter);
    localStorage.setItem("jobMode", modeFilter);
    localStorage.setItem("jobCategory", jobCategory);
    navigate("/jobs");
  };

  if (!job) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-gray-100 p-6">
        <p className="text-2xl font-bold text-gray-800">Job not found</p>
        <button onClick={() => navigate("/jobs")} className="rounded-xl bg-blue-600 px-5 py-3 font-semibold text-white hover:bg-blue-700">Back to Jobs</button>
      </div>
    );
  }

  const deadlineExpired = isExpiredJob(job);
  const deadlineLabel = jobDeadlineLabel(job);
  const trustSignal = jobTrustSignal(job);
  const applicationsEnabled = job.apply_enabled !== false && job.applyEnabled !== false && !deadlineExpired;
  const applyLink = job.applyLink || job.apply_link;
  const appliesWithMarketlence = ["email", "marketlence_email"].includes(job.application_method);
  const isPremiumJob = Boolean(job.is_featured || job.feature_requested_plan || job.featureRequestedPlan);
  const requireCandidateLogin = () => {
    if (localStorage.getItem("token") && localStorage.getItem("role") === "user") return true;
    navigate("/login", { state: { from: `${location.pathname}${location.search}` } });
    return false;
  };
  const handleExternalApply = () => {
    if (!requireCandidateLogin()) return;
    if (job.is_featured) axios.post(`https://humorous-fulfillment-production-1f5e.up.railway.app/api/featured-jobs/${job.id}/event`, { type: "apply", placement: "job-details", visitorKey: localStorage.getItem("mlVisitorKey") || "anonymous" }).catch(() => {});
    if (job.employer_id) {
      const key = localStorage.getItem("mlVisitorKey") || "anonymous";
      axios.post(`https://humorous-fulfillment-production-1f5e.up.railway.app/api/employer/jobs/${job.id}/track`, { type: "apply", visitorKey: key }).catch(() => {});
    }
    if (job.application_method === "email") window.location.href = `mailto:${applyLink}`;
    else window.open(applyLink, "_blank", "noopener,noreferrer");
  };
  const submitJobReport = async (event) => {
    event.preventDefault();
    if (!requireCandidateLogin()) return;
    setReportBusy(true);
    try {
      const response = await axios.post(`https://humorous-fulfillment-production-1f5e.up.railway.app/api/jobs/${job.id}/report`, { reason: reportReason, details: reportDetails }, { headers: { Authorization: `Bearer ${localStorage.getItem("token")}` } });
      toast.success(response.data.message);
      setShowReport(false);
      setReportDetails("");
    } catch (error) {
      toast.error(error.response?.data?.error || "Could not report this job.");
    } finally { setReportBusy(false); }
  };

  return (
    <div className="min-h-screen bg-slate-100 p-4 md:p-8">
      <div className="mx-auto max-w-7xl">
        <button onClick={() => navigate("/jobs")} className="mb-5 rounded-xl bg-blue-600 px-5 py-3 font-semibold text-white shadow-sm transition hover:bg-blue-700">
          Back to Jobs
        </button>

        <div className="grid gap-6 xl:grid-cols-[250px_minmax(0,1fr)_280px]">
          <aside className="h-fit rounded-2xl bg-white p-5 shadow-sm xl:sticky xl:top-24">
            <h2 className="mb-4 text-lg font-bold text-gray-800">Find other jobs</h2>
            <form onSubmit={openFilteredJobs} className="space-y-3">
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Job title or keyword" className="w-full rounded-xl border p-3" />
              <input value={locationFilter} onChange={(e) => setLocationFilter(e.target.value)} placeholder="Location" className="w-full rounded-xl border p-3" />
              <select value={modeFilter} onChange={(e) => setModeFilter(e.target.value)} className="w-full rounded-xl border p-3">
                <option value="">All modes</option>
                <option value="Remote">Remote</option>
                <option value="Onsite">Onsite</option>
                <option value="Hybrid">Hybrid</option>
              </select>
              <select value={jobCategory} onChange={(e) => setJobCategory(e.target.value)} className="w-full rounded-xl border p-3">
                <option value="">All sectors</option>
                <option value="Private">Private jobs</option>
                <option value="Government">Government jobs</option>
              </select>
              <button type="submit" className="w-full rounded-xl bg-blue-600 px-4 py-3 font-semibold text-white hover:bg-blue-700">Search Jobs</button>
            </form>
          </aside>

          <main className="rounded-3xl bg-white p-6 shadow-xl md:p-10">
            {isPremiumJob && <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-amber-200 bg-gradient-to-r from-amber-500 via-yellow-300 to-amber-600 px-4 py-2 text-xs font-black tracking-wider text-amber-950 shadow-lg shadow-amber-300/70">✦ PREMIUM FEATURED JOB <span className="rounded-full bg-white/50 px-2 py-0.5 text-[10px]">PRIORITY LISTING</span></div>}
            <div className="flex items-start gap-4"><CompanyLogo job={job} className="mt-1 h-16 w-16 shrink-0 rounded-2xl shadow-lg md:h-20 md:w-20"/><div><h1 className="break-words text-3xl font-bold text-gray-800 md:text-5xl">{job.title}</h1><p className="mt-4 text-xl font-semibold text-slate-700 md:text-2xl">{job.company}</p></div></div>
            <p className="mt-2 text-gray-500">Location: {job.location || "Not specified"}</p>
            <div className={`mt-4 flex items-start gap-3 rounded-2xl border p-4 ${trustSignal.level === "verified" || trustSignal.level === "verified-email" ? "border-emerald-200 bg-emerald-50" : "border-blue-100 bg-blue-50"}`}><span className={`rounded-xl p-2 ${trustSignal.level === "verified" || trustSignal.level === "verified-email" ? "bg-emerald-100 text-emerald-700" : "bg-blue-100 text-blue-700"}`}><ShieldCheck size={21}/></span><div><p className="font-black text-slate-950">{trustSignal.label}</p><p className="mt-1 text-sm text-slate-600">{trustSignal.detail}</p></div></div>
            {deadlineLabel && <div className={`mt-4 inline-flex rounded-full px-4 py-2 text-sm font-black ${deadlineExpired ? "bg-rose-100 text-rose-800" : deadlineLabel.includes("today") || deadlineLabel.includes("tomorrow") ? "bg-amber-100 text-amber-900" : "bg-blue-50 text-blue-800"}`}>{deadlineLabel}</div>}

            <div className="mt-6 grid gap-3 sm:grid-cols-2">
              <p><b>Salary:</b> {job.salary || "Not disclosed"}</p>
              <p><b>Experience:</b> {job.experience || "Not specified"}</p>
              <p><b>Skills:</b> {job.skills || "Not specified"}</p>
              <p><b>Type:</b> {job.type || "Not specified"}</p>
              <p><b>Mode:</b> {job.mode || "Not specified"}</p>
              {(job.job_category || job.jobCategory) && <p><b>Sector:</b> {job.job_category || job.jobCategory}</p>}
            </div>

            <div className="mt-10">
              <h2 className="mb-4 text-2xl font-bold">Job Description</h2>
              <p className="whitespace-pre-line leading-8 text-gray-700">{job.description || "No description available."}</p>
            </div>

            {applicationsEnabled && applyLink && !appliesWithMarketlence ? (
              <button onClick={handleExternalApply} className="mt-8 inline-flex items-center justify-center rounded-xl bg-green-600 px-8 py-3 font-semibold text-white transition hover:bg-green-700">
                Apply on Company Website
              </button>
            ) : applicationsEnabled ? (
              <button onClick={() => { if (!requireCandidateLogin()) return; if (job.is_featured) axios.post(`https://humorous-fulfillment-production-1f5e.up.railway.app/api/featured-jobs/${job.id}/event`, { type: "apply", placement: "job-details", visitorKey: localStorage.getItem("mlVisitorKey") || "anonymous" }).catch(() => {}); setShowForm(true); }} className="mt-8 inline-flex w-full items-center justify-center rounded-2xl bg-gradient-to-r from-blue-600 via-sky-500 to-cyan-500 px-8 py-4 text-base font-bold text-white shadow-lg transition hover:-translate-y-0.5 sm:w-auto">
                {appliesWithMarketlence ? "Apply with Marketlence" : "Apply Now"}
              </button>
            ) : (
              <div className="mt-8 inline-flex rounded-xl border border-amber-200 bg-amber-50 px-5 py-3 font-semibold text-amber-800">{deadlineExpired ? "The advertised application deadline has passed." : "Applications are currently closed for this job."}</div>
            )}

            {applicationsEnabled && showForm && <div ref={applyFormRef} className="mt-10"><ApplyForm job={job} /></div>}
            {!job.source && <div className="mt-10 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-4"><div className="flex items-start gap-3"><span className="rounded-xl bg-emerald-100 p-2 text-emerald-700"><ShieldCheck size={20}/></span><div><p className="font-bold text-slate-900">Help keep MarketLence Jobs trustworthy</p><p className="mt-1 text-xs text-slate-600">Never pay anyone to secure a job or interview.</p></div></div><button type="button" onClick={() => { if (requireCandidateLogin()) setShowReport(true); }} className="inline-flex items-center gap-2 rounded-xl border border-rose-200 bg-white px-4 py-2.5 text-sm font-bold text-rose-700 hover:bg-rose-50"><Flag size={17}/> Report this job</button></div>}
            <div className="mt-10"><FeaturedJobsSection placement="job-details" limit={4} location={job.location} category={job.job_category || job.jobCategory} title="Featured Opportunities" excludeId={job.id} /></div>
          </main>

          <aside className="h-fit rounded-2xl bg-white p-5 shadow-sm xl:sticky xl:top-24">
            <h2 className="mb-4 text-lg font-bold text-gray-800">Similar jobs</h2>
            <div className="space-y-3">
              {relatedJobs.map((relatedJob) => (
                <button key={`${relatedJob.source || "internal"}-${relatedJob.id}`} onClick={() => navigate(`/jobs/${relatedJob.id}`)} className="w-full rounded-xl border p-4 text-left transition hover:border-blue-400 hover:bg-blue-50">
                  <p className="font-bold text-gray-800">{relatedJob.title}</p>
                  <p className="mt-1 text-sm font-medium text-slate-600">{relatedJob.company}</p>
                  <p className="mt-1 text-xs text-gray-500">{relatedJob.location}</p>
                </button>
              ))}
              {relatedJobs.length === 0 && <p className="text-sm text-gray-500">No similar jobs available yet.</p>}
            </div>
          </aside>
        </div>
      </div>
      {showReport && <div className="fixed inset-0 z-[90] grid place-items-center bg-slate-950/60 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="report-job-title"><form onSubmit={submitJobReport} className="w-full max-w-lg rounded-3xl bg-white p-6 shadow-2xl"><div className="flex items-start justify-between gap-4"><div><p className="text-xs font-black uppercase tracking-[.16em] text-rose-600">Trust & safety</p><h2 id="report-job-title" className="mt-1 text-2xl font-black text-slate-950">Report this job</h2><p className="mt-2 text-sm text-slate-600">Your report is private and will be reviewed by MarketLence moderators.</p></div><button type="button" onClick={() => setShowReport(false)} className="rounded-xl p-2 text-slate-500 hover:bg-slate-100" aria-label="Close report form"><X size={21}/></button></div><label className="mt-5 block text-sm font-bold text-slate-700">Reason<select value={reportReason} onChange={(event) => setReportReason(event.target.value)} className="mt-2 w-full rounded-xl border border-slate-300 p-3 font-medium">{["Scam or suspicious","Misleading information","Expired or no longer available","Duplicate listing","Discriminatory or inappropriate","Other"].map((reason) => <option key={reason}>{reason}</option>)}</select></label><label className="mt-4 block text-sm font-bold text-slate-700">Additional details (optional)<textarea value={reportDetails} onChange={(event) => setReportDetails(event.target.value)} maxLength={1000} placeholder="Tell us what looks wrong. Do not include sensitive personal information." className="mt-2 min-h-28 w-full rounded-xl border border-slate-300 p-3 font-medium"/></label><button disabled={reportBusy} className="mt-5 w-full rounded-xl bg-rose-600 px-5 py-3 font-black text-white hover:bg-rose-700 disabled:opacity-60">{reportBusy ? "Submitting report…" : "Submit confidential report"}</button></form></div>}
    </div>
  );
}

export default JobDetails;
