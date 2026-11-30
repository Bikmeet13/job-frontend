import React, { useEffect, useState } from "react";
import axios from "axios";
import { useNavigate } from "react-router-dom";
import toast from "react-hot-toast";

function SavedJobs() {
  const navigate = useNavigate();
  const [jobs, setJobs] = useState([]);
  const [loading, setLoading] = useState(true);
  const token = localStorage.getItem("token");

 useEffect(() => {
  if (!token || localStorage.getItem("role") !== "user") { navigate("/login", { replace: true }); return; }
  axios.get("https://humorous-fulfillment-production-1f5e.up.railway.app/api/saved-jobs", { headers: { Authorization: `Bearer ${token}` } })
    .then((res) => setJobs(Array.isArray(res.data) ? res.data : []))
    .catch((error) => toast.error(error.response?.data?.error || "Could not load saved jobs."))
    .finally(() => setLoading(false));
}, [navigate, token]);

  const removeSavedJob = async (event, job) => {
    event.stopPropagation();
    const payload = job.external_job_id ? { external_job_id: job.external_job_id, source: job.source } : { job_id: job.job_id, source: "internal" };
    try {
      await axios.delete("https://humorous-fulfillment-production-1f5e.up.railway.app/api/unsave-job", { data: payload, headers: { Authorization: `Bearer ${token}` } });
      setJobs((items) => items.filter((item) => item.id !== job.id));
      toast.success("Removed from saved jobs");
    } catch (error) { toast.error(error.response?.data?.error || "Could not remove this job."); }
  };

  return (
    <div className="min-h-screen bg-gray-100 p-10">

      <div className="flex flex-col md:flex-row justify-between items-center gap-4 mb-10">
  <h1 className="text-5xl font-bold">
    ❤️ Saved Jobs
  </h1>

  <div className="flex gap-3">
    <button
      onClick={() => navigate("/")}
      className="bg-blue-600 hover:bg-blue-700 text-white px-5 py-2 rounded-xl"
    >
      🏠 Home
    </button>

    <button
      onClick={() => navigate("/dashboard")}
      className="bg-green-600 hover:bg-green-700 text-white px-5 py-2 rounded-xl"
    >
      📊 Dashboard
    </button>
  </div>
</div>

      <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">

        {loading && <p className="col-span-full rounded-2xl bg-white p-8 text-center font-semibold text-slate-500">Loading your saved jobs…</p>}

        {!loading && jobs.length === 0 && <div className="col-span-full rounded-3xl bg-white p-10 text-center shadow-sm"><h2 className="text-2xl font-black text-slate-900">No saved jobs yet</h2><p className="mt-2 text-slate-600">Save suitable roles while browsing and they will appear here on every device.</p><button onClick={() => navigate("/jobs")} className="mt-5 rounded-xl bg-blue-600 px-5 py-3 font-bold text-white">Browse jobs</button></div>}

        {jobs.map((job) => (

          <div
  key={job.id}
  onClick={() =>
    navigate(`/jobs/${job.job_id || job.external_job_id}`, {
      state: { job }
    })
  }
  className="bg-white p-6 rounded-2xl shadow-lg cursor-pointer hover:shadow-2xl transition"
>
            <h2 className="text-2xl font-bold">
              {job.title}
            </h2>

            <p className="text-gray-600 mt-2">
              {job.company}
            </p>

            <p className="text-gray-500 mt-1">
              📍 {job.location}
            </p>
<button
 onClick={(event) => removeSavedJob(event, job)}

  className="mt-5 w-full border border-red-500 text-red-500 py-3 rounded-xl hover:bg-red-50 transition"
>
  ❌ Remove Saved Job
</button>
          </div>

        ))}

      </div>

    </div>
  );
}

export default SavedJobs;
