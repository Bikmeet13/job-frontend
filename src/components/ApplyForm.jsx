import { useParams } from "react-router-dom";
import { useNavigate } from "react-router-dom";
import { API } from "../services/api";
import React, { useState, useEffect } from "react";
import axios from "axios";

function ApplyForm({ job }) {
  const jobId = job?.id;
  
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [file, setFile] = useState(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [mobile, setMobile] = useState("");
  const [consent, setConsent] = useState(false);
  const [savedResume, setSavedResume] = useState("");
  const [profileLoading, setProfileLoading] = useState(true);
  
  console.log("JOB ID RECEIVED:", jobId);

 useEffect(() => {
  const storedName = localStorage.getItem("username");
  const storedEmail = localStorage.getItem("email");
  const token = localStorage.getItem("token");
  setName(storedName || "");
  setEmail(storedEmail || "");
  setMobile(localStorage.getItem("candidateMobile") || "");
  if (!token) { setProfileLoading(false); return; }
  axios.get("https://humorous-fulfillment-production-1f5e.up.railway.app/api/profile", {
    headers: { Authorization: `Bearer ${token}` },
  }).then(({ data }) => setSavedResume(data?.resume_url || "")).catch(() => {}).finally(() => setProfileLoading(false));
}, []);

  const handleSubmit = async (e) => {
  e.preventDefault();

  const token = localStorage.getItem("token");
  if (!token || localStorage.getItem("role") !== "user") {
    alert("Please log in with a candidate account to apply and track your application.");
    navigate("/login");
    return;
  }
  
if (!file && !savedResume) {
    alert("Add a PDF resume here or save one to your profile first.");
    return;
  }

if (mobile.replace(/\D/g, "").length < 7) {
    alert("Please enter a valid mobile number.");
    return;
  }

if (!consent) {
  alert("Please confirm that Marketlence may share your application with this employer.");
  return;
}

  setLoading(true);

try {
  const formData = new FormData();
  formData.append("name", name);
  formData.append("email", email);
  formData.append("jobId", jobId);
  formData.append("resume", file);
  formData.append("mobile", mobile);
  formData.append("consent", String(consent));

 const res = await axios.post(
  "https://humorous-fulfillment-production-1f5e.up.railway.app/api/apply",
  formData,
  {
    headers: {
      "Content-Type": "multipart/form-data",
      Authorization: `Bearer ${token}`
    }
  }
);

localStorage.setItem(`app_${jobId}`, res.data.applicationId);
localStorage.setItem("candidateMobile", mobile.trim());

  alert("Application submitted. You can track every update in your dashboard.");
  navigate("/dashboard");

  // ✅ RESET FORM
  setFile(null);

} catch (err) {
  console.log(err);

  console.log("Status:", err.response?.status);
  console.log("Backend Error:", err.response?.data);

  alert(
    err.response?.data?.error ||
    err.response?.data?.message ||
    JSON.stringify(err.response?.data) ||
    "Application failed ❌"
  );
} finally {
      setLoading(false);
}
};

  return (
  <div className="min-h-screen bg-gray-100 flex justify-center items-start p-6">

    <div className="w-full max-w-2xl space-y-6">

      {/* 🧾 JOB CARD */}
      <div className="bg-white p-6 rounded-2xl shadow-md">
        <h2 className="text-2xl font-bold">{job?.title || "Job Role"}</h2>
        <p className="text-gray-600 mt-1">{job?.company}</p>

        <div className="flex gap-4 mt-3 text-sm text-gray-500">
          <span>📍 {job?.location}</span>
          <span>💼 {job?.experience}</span>
          <span className="text-slate-700 font-semibold">
            💰 {job?.salary}
          </span>
        </div>
      </div>

      {/* 📄 APPLY FORM */}
      <div className="bg-white p-6 rounded-2xl shadow-md">

        <h3 className="text-xl font-semibold mb-4">
          Apply for this job
        </h3>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4">

          {/* Name */}
          <div className="flex items-center gap-3 bg-gray-50 p-3 rounded-lg">
  <div className="w-10 h-10 flex items-center justify-center bg-blue-600 text-white rounded-full font-bold">
    {name?.charAt(0).toUpperCase()}
  </div>

  <div>
    <p className="font-semibold">{name}</p>
    <p className="text-sm text-gray-500">{email}</p>
  </div>
</div>

          <input
            type="tel"
            value={mobile}
            onChange={(event) => setMobile(event.target.value)}
            placeholder="Mobile number *"
            required
            className="p-3 border rounded-lg"
          />

          <div className={`rounded-xl border p-4 ${savedResume && !file ? "border-emerald-200 bg-emerald-50" : "border-slate-200 bg-slate-50"}`}>
            <div className="flex items-start justify-between gap-3"><div><p className="font-bold text-slate-900">Resume</p><p className="mt-1 text-sm text-slate-600">{profileLoading ? "Checking your candidate profile…" : file ? `Using ${file.name}` : savedResume ? "Your saved profile resume is ready to send." : "No resume is saved yet."}</p></div>{savedResume && !file && <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-black text-emerald-800">Ready</span>}</div>
            {savedResume && !file && <a href={savedResume} target="_blank" rel="noreferrer" className="mt-3 inline-block text-sm font-bold text-emerald-700 underline">Review saved resume</a>}
          </div>

          <label className="cursor-pointer rounded-xl border border-dashed border-blue-300 p-4 text-center font-semibold text-blue-700 transition hover:bg-blue-50">
            📄 {file ? "Choose a different PDF" : savedResume ? "Use a different resume for this job" : "Upload resume PDF"}

            <input
              type="file"
              accept="application/pdf,.pdf"
              onChange={(e) => setFile(e.target.files[0])}
              className="hidden"
            />
          </label>

          <label className="flex gap-3 rounded-xl border border-blue-100 bg-blue-50 p-4 text-sm text-slate-700">
            <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} required className="mt-1 h-4 w-4" />
            <span>I agree that Marketlence may store this application and share my name, email, mobile number and resume with this employer for this job.</span>
          </label>

          {/* Submit */}
          <button
            type="submit"
            disabled={loading || profileLoading}
            className="bg-blue-600 hover:bg-blue-700 text-white py-3 rounded-xl font-semibold transition"
          >
            {profileLoading ? "Preparing application…" : loading ? "Submitting..." : savedResume && !file ? "Apply with saved profile 🚀" : "Submit Application 🚀"}
          </button>

        </form>
      </div>

    </div>
  </div>
);
}

export default ApplyForm;
