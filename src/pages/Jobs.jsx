import axios from "axios";
import {
  Search,
  Briefcase,
  MapPin,
  Menu,
  Share2,
  BellRing,
  FileText,
  Sparkles,
  Rocket,
  ArrowUp,
  ArrowDown,
  BadgeCheck,
  Compass,
  Crown,
  Globe2,
  Gift,
  Landmark,
  Scale,
  SlidersHorizontal,
  Timer
} from "lucide-react";
import { Heart } from "lucide-react";
import { motion } from "framer-motion";
import { useLocation, useNavigate } from "react-router-dom";
import React, { useEffect, useState } from "react";
import ApplyForm from "../components/ApplyForm";
import JobNotificationPrompt from "../components/JobNotificationPrompt";
import JobMatchAssistant from "../components/JobMatchAssistant";
import EmploymentNews from "../components/EmploymentNews";
import { fetchJobs } from "../services/api";
import FeaturedJobsSection from "../components/FeaturedJobsSection";
import CompanyLogo from "../components/CompanyLogo";
import PremiumResourceAccess from "../components/PremiumResourceAccess";
import { COUNTRIES, COUNTRY_NAMES } from "../data/countries";
import { VISA_SPONSORSHIP_RESOURCES } from "../data/visaSponsorshipResources";
import toast from "react-hot-toast";
import { isMarketlenceApply, isPostedWithin, jobRelevanceScore, matchesJobSearch } from "../utils/jobSearch";
import { applicationsByJob } from "../utils/applicationState";
import { parseRecentlyViewedJobs, RECENT_JOBS_KEY } from "../utils/recentJobs";
import { savedJobKey } from "../utils/savedJobs";
import { calculateJobMatch } from "../utils/jobMatch";
import { cleanJobResults } from "../utils/jobQuality";
import { jobTrustSignal } from "../utils/jobTrust";
import { COMPARED_JOBS_KEY, comparedJobKey, parseComparedJobs, toggleComparedJob } from "../utils/jobComparison";

const VISA_DESTINATIONS = [
  { code: "us", label: "United States", flag: "🇺🇸", detail: "H-1B, H-2 and employer pathways" },
  { code: "ca", label: "Canada", flag: "🇨🇦", detail: "Foreign candidate and employer routes" },
  { code: "gb", label: "United Kingdom", flag: "🇬🇧", detail: "Skilled Worker and Health & Care" },
  { code: "au", label: "Australia", flag: "🇦🇺", detail: "Skilled and sponsored opportunities" },
  { code: "de", label: "Germany", flag: "🇩🇪", detail: "EU Blue Card and international roles" },
  { code: "nl", label: "Netherlands", flag: "🇳🇱", detail: "Recognised sponsor pathways" },
  { code: "ie", label: "Ireland", flag: "🇮🇪", detail: "Critical Skills employment permits" },
  { code: "ch", label: "Switzerland", flag: "🇨🇭", detail: "International professional roles" },
  { code: "sg", label: "Singapore", flag: "🇸🇬", detail: "Employment Pass opportunities" },
  { code: "nz", label: "New Zealand", flag: "🇳🇿", detail: "Accredited employer roles" },
];

// Visa sources and older approved jobs may store a full country name while
// destination buttons use ISO country codes. Keep both paths compatible.
const normaliseVisaCountry = (value) => {
  const raw = String(value || "global").trim().toLowerCase();
  if (!raw || raw === "all" || raw === "global" || raw === "worldwide") return raw || "global";
  if (/^[a-z]{2}$/.test(raw)) return raw;
  const country = COUNTRIES.find((item) => item.name.toLowerCase() === raw);
  const aliases = { usa: "us", "united states of america": "us", uk: "gb", england: "gb", "south korea": "kr", "viet nam": "vn", turkey: "tr" };
  return country?.code || aliases[raw] || raw;
};

function Jobs() {

const role = localStorage.getItem("role");
  const [savedJobs, setSavedJobs] = useState([]);
  const username = localStorage.getItem("username");
const token = localStorage.getItem("token");
const profilePic = localStorage.getItem("profilePic");
const [externalJobs, setExternalJobs] = useState([]);
const [googleSearch, setGoogleSearch] = useState("");
const [googleLocation, setGoogleLocation] = useState("");
const [userLocation, setUserLocation] = useState("");

  const navigate = useNavigate();
  const location = useLocation();

  const [jobs, setJobs] = useState([]);
  const [search, setSearch] = useState(
  localStorage.getItem("jobSearch") || ""
);
 const [locationFilter, setLocationFilter] = useState(
  localStorage.getItem("jobLocation") || ""
);

const [modeFilter, setModeFilter] = useState(() => {
  // Visa is a one-time discovery filter. Do not leave visitors stuck in the
  // sponsored-only view after they refresh the page.
  const savedMode = localStorage.getItem("jobMode") || "";
  return savedMode === "Visa" ? "" : savedMode;
});

const [experienceFilter, setExperienceFilter] = useState(
  localStorage.getItem("jobExperience") || ""
);

const [salaryFilter, setSalaryFilter] = useState("");
const [jobCategoryFilter, setJobCategoryFilter] = useState(
  localStorage.getItem("jobCategory") || "Private"
);
const [sortFilter, setSortFilter] = useState("relevance");
const [datePostedFilter, setDatePostedFilter] = useState("");
const [applicationTypeFilter, setApplicationTypeFilter] = useState("");
const [resultPage, setResultPage] = useState({ signature: "", limit: 20 });
const [alertBusy, setAlertBusy] = useState(false);
const [alertedSearchSignature, setAlertedSearchSignature] = useState("");
const [hasPremiumResourceAccess, setHasPremiumResourceAccess] = useState(false);
const [showPremiumResourceCheckout, setShowPremiumResourceCheckout] = useState(false);
const [premiumReferralMode, setPremiumReferralMode] = useState(false);
const [visaResourcesOpen, setVisaResourcesOpen] = useState(false);
const [visaViewActive, setVisaViewActive] = useState(false);
const [visaFilterOpen, setVisaFilterOpen] = useState(false);
const [visaJobs, setVisaJobs] = useState([]);
const [visaLoading, setVisaLoading] = useState(false);
const [visaPreviewEndsAt, setVisaPreviewEndsAt] = useState(null);
const [visaPreviewRemaining, setVisaPreviewRemaining] = useState(0);
const [visaCountryFilter, setVisaCountryFilter] = useState("all");
const [visaTitleFilter, setVisaTitleFilter] = useState("");
const [visaCityFilter, setVisaCityFilter] = useState("");
const [candidateProfile, setCandidateProfile] = useState(() => ({
  skills: localStorage.getItem("skills") || "",
  experience: localStorage.getItem("experience") || "",
  location: localStorage.getItem("jobLocation") || "",
}));

  const [selectedJob, setSelectedJob] = useState(null);
  const [showContactDetails, setShowContactDetails] = useState(false);
  const [loading, setLoading] = useState(true);
  const [darkMode, setDarkMode] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [headerSearchOpen, setHeaderSearchOpen] = useState(false);
  const [appliedApplicationMap, setAppliedApplicationMap] = useState({});
  const [locating, setLocating] = useState(false);
const [country, setCountry] = useState("in");
const [recentlyViewedJobs, setRecentlyViewedJobs] = useState(() => parseRecentlyViewedJobs(localStorage.getItem(RECENT_JOBS_KEY)));
const [comparedJobs, setComparedJobs] = useState(() => parseComparedJobs(localStorage.getItem(COMPARED_JOBS_KEY)));
const [comparisonOpen, setComparisonOpen] = useState(false);

  useEffect(() => {
    localStorage.setItem(COMPARED_JOBS_KEY, JSON.stringify(comparedJobs));
  }, [comparedJobs]);

  const toggleComparison = (event, job) => {
    event.stopPropagation();
    const result = toggleComparedJob(comparedJobs, job);
    if (result.limitReached) {
      toast("Compare up to 3 jobs at a time.");
      return;
    }
    setComparedJobs(result.items);
  };

  useEffect(() => {
    const referralParams = new URLSearchParams(location.search);
    if (referralParams.get("subscribe") === "visa" || referralParams.get("ref")) {
      setPremiumReferralMode(false);
      setShowPremiumResourceCheckout(true);
    }
  }, [location.search]);

  useEffect(() => {
    if (!token || role !== "user") return;
    axios.get("https://humorous-fulfillment-production-1f5e.up.railway.app/api/profile", {
      headers: { Authorization: `Bearer ${token}` },
    }).then(({ data }) => {
      const profile = {
        skills: data?.skills || localStorage.getItem("skills") || "",
        experience: data?.experience || localStorage.getItem("experience") || "",
        summary: data?.summary || "",
        title: data?.title || "",
        location: data?.location || localStorage.getItem("jobLocation") || "",
      };
      setCandidateProfile(profile);
      if (profile.skills) localStorage.setItem("skills", profile.skills);
      if (profile.experience) localStorage.setItem("experience", profile.experience);
    }).catch(() => {});
  }, [role, token]);

  const loadVisaJobs = async (isPaidAccess = hasPremiumResourceAccess) => {
    const config = { headers: { Authorization: `Bearer ${token}` } };
    const endpoint = isPaidAccess
      ? "https://humorous-fulfillment-production-1f5e.up.railway.app/api/premium-resources/jobs"
      : "https://humorous-fulfillment-production-1f5e.up.railway.app/api/visa-jobs/preview";
    setVisaLoading(true);
    try {
      const { data } = await axios.get(endpoint, config);
      const jobs = isPaidAccess ? (Array.isArray(data) ? data : []) : (Array.isArray(data.jobs) ? data.jobs : []);
      if (!isPaidAccess && data.previewEndsAt) setVisaPreviewEndsAt(new Date(data.previewEndsAt).getTime());
      setVisaJobs(jobs);
      return jobs;
    } catch (error) {
      if (isPaidAccess && error.response?.status === 403) setHasPremiumResourceAccess(false);
      throw error;
    } finally { setVisaLoading(false); }
  };

  const startVisaJobs = async (isPaidAccess = hasPremiumResourceAccess, destinationCode = "all") => {
    if (isPaidAccess) setVisaPreviewEndsAt(null);
    setVisaCountryFilter(destinationCode);
    setVisaTitleFilter("");
    setVisaCityFilter("");
    setVisaResourcesOpen(true);
    setVisaFilterOpen(false);
    setVisaViewActive(true);
    try {
      const loadedJobs = await loadVisaJobs(isPaidAccess);
      const destination = normaliseVisaCountry(destinationCode);
      if (destination !== "all" && !loadedJobs.some((job) => normaliseVisaCountry(job.country) === destination)) {
        const destinationName = COUNTRIES.find((item) => item.code === destination)?.name || destination.toUpperCase();
        toast(`No ${destinationName}-only roles are live right now. Showing worldwide visa openings instead.`);
      }
      setTimeout(() => document.getElementById("job-results")?.scrollIntoView({ behavior: "smooth", block: "start" }), 0);
    } catch (error) {
      setVisaViewActive(false);
      if (error.response?.status === 403) setShowPremiumResourceCheckout(true);
      toast.error(error.response?.data?.error || "Could not load Visa Jobs.");
    }
  };

  const openVisaJobs = (destinationCode = "all") => {
    if (hasPremiumResourceAccess) return startVisaJobs(true, destinationCode);
    if (!token) {
      toast("Sign in to use your one-time Visa Jobs preview.");
      navigate("/login", { state: { from: "/jobs" } });
      return;
    }
    startVisaJobs(false, destinationCode);
  };

  const openTopVisaJobs = () => {
    // The main Visa Jobs action should always be a clean global discovery view.
    // Destination cards deliberately pass their own country code instead.
    setVisaCountryFilter("all");
    setVisaTitleFilter("");
    setVisaCityFilter("");
    openVisaJobs("all");
  };

  const shareJob = async (event, job) => {
    event.stopPropagation();

    const jobUrl = job.source
      ? (job.applyLink || job.url || window.location.href)
      : `${window.location.origin}/jobs/${job.job_slug || job.id}`;
    const shareData = {
      title: `${job.title} at ${job.company}`,
      text: `Check out this job: ${job.title} at ${job.company}`,
      url: jobUrl,
    };

    try {
      if (navigator.share) {
        await navigator.share(shareData);
      } else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(jobUrl);
        toast.success("Job link copied to clipboard");
      } else {
        window.prompt("Copy this job link:", jobUrl);
      }
    } catch (error) {
      if (error.name !== "AbortError") {
        toast.error("Could not share this job. Please try again.");
      }
    }
  };

  const getUserLocation = async () => {
  if (!navigator.geolocation) {
    toast.error("Geolocation is not supported.");
    return;
  }

  navigator.geolocation.getCurrentPosition(
    async (position) => {
      const { latitude, longitude } = position.coords;

      try {
        const res = await axios.get(
          `https://nominatim.openstreetmap.org/reverse?format=json&lat=${latitude}&lon=${longitude}`
        );

        const city =
          res.data.address.city ||
          res.data.address.town ||
          res.data.address.village ||
          res.data.address.state ||
          "";

        setUserLocation(city);
        setLocationFilter(city);

        toast.success(`Location detected: ${city}`);
      } catch (err) {
        console.error(err);
        toast.error("Failed to detect location");
      }
    },
    (err) => {
      console.error(err);
      toast.error("Location permission denied");
    }
  );
};

const fetchArbeitnowJobs = async () => {
  try {
    const res = await axios.get(
      "https://humorous-fulfillment-production-1f5e.up.railway.app/api/arbeitnow-jobs",
      {
        params: {
          query: search,
        },
      }
    );

    const formattedJobs = res.data.map((job) => ({
      id: `arbeitnow-${job.slug}`,
      title: job.title,
      company: job.company_name,
      location: job.location,
      salary: "Not disclosed",
      description: job.description,
      mode: job.remote ? "Remote" : "Onsite",
      experience: "",
      skills: (job.tags || []).join(", "),
      jobCategory: "Private",
      postedAt: job.created_at || job.created || null,
      applyLink: job.url,
      source: "arbeitnow",
    }));

    setExternalJobs(prev => [...prev, ...formattedJobs]);

  } catch (err) {
    console.log(err);
  }
};

const fetchAllExternalJobs = async () => {
  setExternalJobs([]);

  await Promise.all([
    fetchExternalJobs(),
    fetchArbeitnowJobs(),
  ]);
};

  useEffect(() => {
  // Keep a candidate's chosen onboarding location. The automatic browser
  // lookup remains available through the explicit "Locate me" button.
  if (localStorage.getItem("jobLocation")) return;
  if (!navigator.geolocation) return;

  navigator.geolocation.getCurrentPosition(
    async (position) => {
      const { latitude, longitude } = position.coords;

      try {
        const res = await axios.get(
          `https://nominatim.openstreetmap.org/reverse?format=json&lat=${latitude}&lon=${longitude}`
        );

        const city =
          res.data.address.city ||
          res.data.address.town ||
          res.data.address.state ||
          "";

        setUserLocation(city);
        setLocationFilter(city);

        console.log("Detected Location:", city);
      } catch (err) {
        console.log(err);
      }
    },
    (err) => {
      console.log("Location denied", err);
    }
  );
}, []);
  
   useEffect(() => {
  const role = localStorage.getItem("role");
  const token = localStorage.getItem("token");

  // ✅ Only redirect if user is ACTUALLY logged in
  if (token && (role === "admin" || role === "superadmin")) {
    navigate("/admin");
  }
}, []);

useEffect(() => {
  localStorage.setItem("jobSearch", search);
  localStorage.setItem("jobLocation", locationFilter);
  localStorage.setItem("jobMode", modeFilter);
  localStorage.setItem("jobCategory", jobCategoryFilter);
  localStorage.setItem("jobExperience", experienceFilter);
}, [search, locationFilter, modeFilter, jobCategoryFilter, experienceFilter, country]);

useEffect(() => {
  if (!token) {
    setHasPremiumResourceAccess(false);
    return;
  }
  let active = true;
  axios.get("https://humorous-fulfillment-production-1f5e.up.railway.app/api/premium-resources/access", {
    headers: { Authorization: `Bearer ${token}` },
  })
    .then(({ data }) => { if (active) setHasPremiumResourceAccess(Boolean(data.hasAccess)); })
    .catch(() => { if (active) setHasPremiumResourceAccess(false); });
  return () => { active = false; };
}, [token]);

useEffect(() => {
  if (!visaViewActive || hasPremiumResourceAccess || !visaPreviewEndsAt) return;
  const tick = () => {
    const remaining = Math.max(0, visaPreviewEndsAt - Date.now());
    setVisaPreviewRemaining(remaining);
    if (remaining === 0) {
      setVisaViewActive(false);
      if (token) setShowPremiumResourceCheckout(true);
      else toast("Your 1-minute Visa Jobs preview has ended. Sign in to choose an access plan.");
    }
  };
  tick();
  const interval = window.setInterval(tick, 1000);
  return () => window.clearInterval(interval);
}, [visaViewActive, hasPremiumResourceAccess, visaPreviewEndsAt, token]);

useEffect(() => {
  const savedExternalJobs = localStorage.getItem("externalJobs");

  if (savedExternalJobs) {
    setExternalJobs(JSON.parse(savedExternalJobs));
  }
}, []);

  useEffect(() => {
  // Job lists can become very large. They belong in the database/API, not in
  // the browser's small local-storage quota. Remove the old cache once.
  try {
    localStorage.removeItem("jobs");
  } catch {
    // The page can still load if browser storage is unavailable.
  }

  fetchJobs()
    .then((data) => {
      console.log("JOBS API:", data);

      setJobs(data);

      setLoading(false); // ✅ ADD HERE
    })
    .catch((err) => {
      console.error("API Error:", err);

      setLoading(false); // ✅ ALSO HERE
    });
}, []);

useEffect(() => {
  if (!token || role !== "user") return;
  axios.get("https://humorous-fulfillment-production-1f5e.up.railway.app/api/saved-jobs", { headers: { Authorization: `Bearer ${token}` } })
    .then(({ data }) => setSavedJobs((Array.isArray(data) ? data : []).map(savedJobKey)))
    .catch(() => {});
}, [role, token]);

useEffect(() => {
  const timer = setTimeout(() => {
    fetchAllExternalJobs();
  }, 800);

  return () => clearTimeout(timer);
}, [search, locationFilter, modeFilter, country]);

const fetchExternalJobs = async () => {
  // India uses reviewed official company and public-sector sources. Do not
  // display a third-party Adzuna feed alongside those listings.
  if (country === "in") {
    setExternalJobs([]);
    localStorage.removeItem("externalJobs");
    return;
  }
  try {
    const res = await axios.get(
      "https://humorous-fulfillment-production-1f5e.up.railway.app/api/external-jobs",
      {
        params: {
  query: search,
  location: locationFilter,
  country: country,
  mode: modeFilter,
}
      }
    );

   const formattedJobs = res.data.map((job) => ({
  id: job.id,
  title: job.title,
  company: job.company?.display_name || "Unknown",
  location: job.location?.display_name || "Not specified",
  salary:
    job.salary_min && job.salary_max
      ? `₹${job.salary_min.toLocaleString()} - ₹${job.salary_max.toLocaleString()}`
      : "Not disclosed",
  description: job.description,
  mode: "External",
  experience: "",
  skills: "",
  jobCategory: "Private",
  postedAt: job.created || job.created_at || null,
  applyLink: job.redirect_url,
  source: "adzuna",
  country,
}));

setExternalJobs(formattedJobs);

localStorage.setItem(
  "externalJobs",
  JSON.stringify(formattedJobs)
);

  } catch (err) {
    console.log(err);
  }
};
  const countryNames = COUNTRY_NAMES;

  const internalJobMatchesCountry = (job) => {
    const jobCountry = String(job.country || job.country_code || "").toLowerCase();

    // International and EU-wide resources can be relevant regardless of the
    // visitor's selected country. Individual listings still link to the
    // official source so candidates can confirm eligibility.
    if (jobCountry === "global") return true;

    // Existing internal jobs were created for India before a country field existed.
    if (!jobCountry) return country === "in";

    return jobCountry === country || jobCountry.includes(countryNames[country]);
  };

  const isCountryWideJob = (job) => {
    const jobLocation = String(job.location || "").toLowerCase();
    const countryLocationNames = [
      countryNames[country],
      ...(country === "ae" ? ["united arab emirates"] : []),
      ...(country === "us" ? ["usa", "america"] : []),
    ];

    return countryLocationNames.some(
      (countryName) => countryName && jobLocation.includes(countryName)
    );
  };

  const governmentJobMatchesState = (job) => {
    const isGovernment = String(job.job_category || job.jobCategory || "").toLowerCase() === "government";
    if (!isGovernment) return true;
    const jobState = String(job.government_state || "national").toLowerCase();
    // National government roles remain available nationwide. State recruitment
    // is deliberately hidden until the visitor selects/matches that state.
    if (!jobState || jobState === "national") return true;
    return Boolean(locationFilter) && String(locationFilter).toLowerCase().includes(jobState);
  };

  const matchesSector = (job) => {
    const category = String(job.job_category || job.jobCategory || "Private").toLowerCase();
    if (!jobCategoryFilter) return true; // All sectors deliberately includes government openings.
    if (jobCategoryFilter === "Government") return category === "government";
    // Older jobs without a category are normal private listings unless they
    // were explicitly classified as government recruitment.
    return category !== "government";
  };

  const filteredJobs = Array.isArray(jobs)
  ? jobs
      .filter(internalJobMatchesCountry)
      .filter(governmentJobMatchesState)
      .filter((job) => matchesJobSearch(job, search))
      .filter((job) =>
        locationFilter
          ? String(job.location || "")
              .toLowerCase()
              .includes(locationFilter.toLowerCase()) || isCountryWideJob(job)
          : true
      )
      .filter((job) =>
        modeFilter
          ? job.mode === modeFilter
          : true
      )
      .filter((job) => String(job.mode || "").toLowerCase() !== "visa")
      .filter((job) =>
        experienceFilter
          ? job.experience
              .toLowerCase()
              .includes(experienceFilter.toLowerCase())
          : true
      )
      .filter((job) =>
        salaryFilter
          ? job.salary
              .toLowerCase()
              .includes(salaryFilter.toLowerCase())
          : true
      )
      .filter(matchesSector)
      .filter((job) => isPostedWithin(job, datePostedFilter))
      .filter((job) => !applicationTypeFilter || (applicationTypeFilter === "marketlence" ? isMarketlenceApply(job) : !isMarketlenceApply(job)))
   : [];

  const visibleExternalJobs = externalJobs.filter((job) => {
    const externalCountryMatch = job.source === "adzuna"
      ? job.country === country
      : String(job.location || "").toLowerCase().includes(countryNames[country] || "");
    const categoryMatch = matchesSector(job);
    // External feeds do not provide reliable visa-sponsorship information, so they
    // must not appear when a user specifically asks for sponsored roles.
    const modeMatch = !modeFilter || job.mode === modeFilter;
    const searchMatch = matchesJobSearch(job, search);
    const locationMatch = !locationFilter || String(job.location || "").toLowerCase().includes(locationFilter.toLowerCase());
    const experienceMatch = !experienceFilter || String(job.experience || "").toLowerCase().includes(experienceFilter.toLowerCase());
    const salaryMatch = !salaryFilter || String(job.salary || "").toLowerCase().includes(salaryFilter.toLowerCase());
    const dateMatch = isPostedWithin(job, datePostedFilter);
    const applicationMatch = !applicationTypeFilter || (applicationTypeFilter === "marketlence" ? isMarketlenceApply(job) : !isMarketlenceApply(job));
    return externalCountryMatch && categoryMatch && modeMatch && searchMatch && locationMatch && experienceMatch && salaryMatch && dateMatch && applicationMatch;
  });

  const getPostedTime = (job) => {
    const value = job.posted_at || job.postedAt || job.created_at || job.created;
    const time = value ? new Date(value).getTime() : 0;
    return Number.isNaN(time) ? 0 : time;
  };

  const getDeadlineTime = (job) => {
    const value = job.last_date || job.lastDate;
    const time = value ? new Date(value).getTime() : Number.MAX_SAFE_INTEGER;
    return Number.isNaN(time) ? Number.MAX_SAFE_INTEGER : time;
  };

  const allJobs = cleanJobResults([...filteredJobs, ...visibleExternalJobs]).sort((a, b) => {
    // Premium active jobs and jobs with a selected featured plan always lead
    // the results, regardless of the selected secondary sort order.
    const aPremium = Boolean(a.is_featured || a.feature_requested_plan || a.featureRequestedPlan);
    const bPremium = Boolean(b.is_featured || b.feature_requested_plan || b.featureRequestedPlan);
    if (aPremium !== bPremium) return aPremium ? -1 : 1;
    if (sortFilter === "oldest") return getPostedTime(a) - getPostedTime(b);
    if (sortFilter === "deadline") return getDeadlineTime(a) - getDeadlineTime(b);
    if (sortFilter === "relevance") {
      if (token && role === "user" && candidateProfile.skills) {
        const profileOrder = (calculateJobMatch(b, candidateProfile).score || 0) - (calculateJobMatch(a, candidateProfile).score || 0);
        if (profileOrder) return profileOrder;
      }
      const relevance = jobRelevanceScore(b, search, locationFilter) - jobRelevanceScore(a, search, locationFilter);
      if (relevance) return relevance;
    }
    return getPostedTime(b) - getPostedTime(a);
  });

  const visaCountries = [...new Set([
    ...visaJobs.map((job) => normaliseVisaCountry(job.country)),
    ...(visaCountryFilter !== "all" ? [normaliseVisaCountry(visaCountryFilter)] : []),
  ])].sort();
  const selectedVisaCountry = normaliseVisaCountry(visaCountryFilter);
  const destinationVisaJobs = selectedVisaCountry === "all"
    ? visaJobs
    : visaJobs.filter((job) => normaliseVisaCountry(job.country) === selectedVisaCountry);
  // Some destinations have no destination-tagged opening at a given moment.
  // Global listings are still useful visa opportunities, so never leave the
  // explorer blank simply because one country's scan is temporarily empty.
  const visaJobsForSelectedCountry = selectedVisaCountry === "all" || destinationVisaJobs.length
    ? destinationVisaJobs
    : visaJobs.filter((job) => normaliseVisaCountry(job.country) === "global");
  const visaShowingGlobalFallback = selectedVisaCountry !== "all" && !destinationVisaJobs.length && visaJobsForSelectedCountry.length > 0;
  const visibleVisaJobs = cleanJobResults(visaJobsForSelectedCountry)
    .filter((job) => !visaTitleFilter.trim() || `${job.title || ""} ${job.company || ""}`.toLowerCase().includes(visaTitleFilter.trim().toLowerCase()))
    .filter((job) => !visaCityFilter.trim() || String(job.location || "").toLowerCase().includes(visaCityFilter.trim().toLowerCase()))
    .sort((a, b) => getPostedTime(b) - getPostedTime(a));
  const visibleJobs = visaViewActive ? visibleVisaJobs : allJobs;

  const activeFilterLabels = [
    search && `Search: ${search}`,
    country !== "in" && `Country: ${countryNames[country] || country.toUpperCase()}`,
    locationFilter && `Location: ${locationFilter}`,
    modeFilter && `Mode: ${modeFilter}`,
    jobCategoryFilter !== "Private" && `Sector: ${jobCategoryFilter || "All"}`,
    experienceFilter && `Experience: ${experienceFilter}`,
    salaryFilter && `Salary: ${salaryFilter}`,
    datePostedFilter && `Posted: ${datePostedFilter === "1" ? "24 hours" : `${datePostedFilter} days`}`,
    applicationTypeFilter && `Apply: ${applicationTypeFilter === "marketlence" ? "On MarketLence" : "Company site"}`,
    sortFilter !== "relevance" && `Sort: ${sortFilter === "deadline" ? "Closing soon" : sortFilter === "oldest" ? "Oldest" : "Newest"}`,
  ].filter(Boolean);
  const resultSignature = JSON.stringify([visaViewActive, search, country, locationFilter, modeFilter, jobCategoryFilter, experienceFilter, salaryFilter, sortFilter, datePostedFilter, applicationTypeFilter, visaCountryFilter, visaTitleFilter, visaCityFilter]);
  const visibleResultLimit = resultPage.signature === resultSignature ? resultPage.limit : 20;
  const displayedJobs = visibleJobs.slice(0, visibleResultLimit);
  const currentSearchSignature = JSON.stringify([search, locationFilter, experienceFilter, modeFilter, jobCategoryFilter, salaryFilter]);
  const searchAlertActive = alertedSearchSignature === currentSearchSignature;
  const resetJobFilters = () => {
    setSearch(""); setCountry("in"); setLocationFilter(""); setModeFilter("");
    setJobCategoryFilter("Private"); setExperienceFilter(""); setSalaryFilter(""); setSortFilter("relevance"); setDatePostedFilter(""); setApplicationTypeFilter("");
  };
  const createAlertForSearch = async () => {
    if (!token || role !== "user") {
      toast("Sign in with a candidate account to create this alert.");
      navigate("/signup", { state: { source: "search-alert", from: "/jobs" } });
      return;
    }
    if (![search, locationFilter, experienceFilter, modeFilter, jobCategoryFilter].some((value) => String(value || "").trim())) {
      toast("Add a job title, skill, location, or filter before creating an alert.");
      return;
    }
    setAlertBusy(true);
    try {
      await axios.put("https://humorous-fulfillment-production-1f5e.up.railway.app/api/candidate/job-alerts", {
        emailEnabled: true,
        frequency: "daily",
        preferredLocations: locationFilter,
        preferredCategories: jobCategoryFilter,
        preferredTitles: search,
        minSalary: salaryFilter,
        experience: experienceFilter,
        workModes: modeFilter,
        jobTypes: "",
      }, { headers: { Authorization: `Bearer ${token}` } });
      setAlertedSearchSignature(currentSearchSignature);
      toast.success("Daily alert created for this search.");
    } catch (error) {
      toast.error(error.response?.data?.error || "Could not create this job alert.");
    } finally { setAlertBusy(false); }
  };

useEffect(() => {
  if (!token || role !== "user") return;
  let active = true;
  axios.get("https://humorous-fulfillment-production-1f5e.up.railway.app/api/applications", {
    headers: { Authorization: `Bearer ${token}` },
  }).then(({ data }) => {
    if (active) setAppliedApplicationMap(applicationsByJob(Array.isArray(data) ? data : []));
  }).catch(() => {});
  return () => { active = false; };
}, [role, token]);


if (loading) {
  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-50 via-indigo-50 to-white flex items-center justify-center p-6">
      <div className="max-w-sm w-full rounded-3xl border border-indigo-100 bg-white/85 p-8 text-center shadow-xl shadow-indigo-100/60 backdrop-blur">
        <div className="mx-auto mb-5 h-12 w-12 rounded-2xl border-4 border-indigo-500 border-t-transparent animate-spin" />
        <h1 className="text-xl font-extrabold text-slate-900">Loading Marketlence Jobs</h1>
        <p className="mt-2 text-sm leading-6 text-slate-600">Finding the newest opportunities for you…</p>
      </div>
    </div>
  );
}
  return (
    <div
  className={`relative isolate min-h-screen overflow-x-clip p-3 sm:p-6 md:p-10 transition-all duration-500 ${
    darkMode
      ? "bg-gray-900 text-white"
      : "bg-gradient-to-b from-gray-100 to-gray-200 text-black"
  }`}
>
      <div className="jobs-ambient" aria-hidden="true" />
      <JobNotificationPrompt />
      <JobMatchAssistant />

     

       {/* 🔝 Navbar */}
{visaViewActive && (
  <>
  <section className={`fixed left-1/2 top-[112px] z-[60] hidden w-[calc(100%-1.5rem)] max-w-7xl -translate-x-1/2 overflow-hidden rounded-2xl border shadow-xl backdrop-blur-xl md:block ${darkMode ? "border-violet-500/40 bg-slate-950/95 text-white" : "border-indigo-200 bg-white/95 text-slate-950"}`} aria-label="Visa Jobs filters">
    <div className={`flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3 ${darkMode ? "border-white/10" : "border-indigo-100 bg-gradient-to-r from-indigo-50 via-white to-cyan-50"}`}>
      <div className="flex min-w-0 items-center gap-3"><span className="grid h-10 w-10 place-items-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-lg shadow-indigo-200"><Globe2 size={20}/></span><div><p className="font-black tracking-tight text-indigo-700">Global Visa Jobs</p><p className={`text-xs ${darkMode ? "text-slate-300" : "text-slate-600"}`}>{hasPremiumResourceAccess ? "Premium access active · verified routes and openings" : `Explorer preview · ${Math.max(0, Math.ceil(visaPreviewRemaining / 60000))} min left`}</p></div></div>
      <div className="flex items-center gap-2"><span className="hidden rounded-full bg-emerald-100 px-3 py-1.5 text-xs font-black text-emerald-700 sm:inline-flex"><BadgeCheck size={14} className="mr-1"/> Official pathways</span><button type="button" onClick={() => { setVisaCountryFilter("all"); setVisaTitleFilter(""); setVisaCityFilter(""); }} className="rounded-lg px-3 py-2 text-xs font-black text-indigo-700 hover:bg-indigo-100">Clear filters</button></div>
    </div>
    <div className="flex flex-col gap-3 p-3 lg:flex-row lg:items-center">
      <select value={visaCountryFilter} onChange={(event) => setVisaCountryFilter(event.target.value)} className={`min-w-0 rounded-xl border px-3 py-3 text-sm font-semibold outline-none focus:ring-2 focus:ring-violet-500 ${darkMode ? "border-slate-700 bg-slate-900 text-white" : "border-slate-200 bg-white text-black"}`} aria-label="Filter Visa Jobs by country"><option value="all">All countries</option>{visaCountries.map((code) => <option key={code} value={code}>{COUNTRIES.find((item) => item.code === code)?.name || (code === "global" ? "Global" : code.toUpperCase())}</option>)}</select>
      <input type="search" value={visaTitleFilter} onChange={(event) => setVisaTitleFilter(event.target.value)} placeholder="Filter by job title or company" className={`min-w-0 flex-1 rounded-xl border px-3 py-3 text-sm outline-none focus:ring-2 focus:ring-violet-500 ${darkMode ? "border-slate-700 bg-slate-900 text-white placeholder:text-slate-400" : "border-slate-200 bg-white text-black placeholder:text-slate-500"}`} />
      <input type="search" value={visaCityFilter} onChange={(event) => setVisaCityFilter(event.target.value)} placeholder="Filter by city" className={`min-w-0 rounded-xl border px-3 py-3 text-sm outline-none focus:ring-2 focus:ring-violet-500 ${darkMode ? "border-slate-700 bg-slate-900 text-white placeholder:text-slate-400" : "border-slate-200 bg-white text-black placeholder:text-slate-500"}`} />
      <button type="button" onClick={() => { setVisaViewActive(false); setVisaResourcesOpen(false); }} className="rounded-xl border border-violet-300 px-4 py-3 text-sm font-bold text-violet-700 transition hover:bg-violet-50">Exit Visa Jobs</button>
    </div>
  </section>
  <div className="h-0 md:h-[190px] lg:h-[142px]" aria-hidden="true" />
  <div className="fixed bottom-24 right-4 z-[70] md:hidden">
    {visaFilterOpen && <section className={`absolute bottom-16 right-0 w-[min(21rem,calc(100vw-2rem))] overflow-hidden rounded-2xl border p-3 shadow-2xl backdrop-blur-xl ${darkMode ? "border-violet-500/40 bg-slate-950/95 text-white" : "border-indigo-200 bg-white/95 text-slate-950"}`} aria-label="Visa job filters">
      <div className="mb-3 flex items-center justify-between gap-3"><div><p className="font-black text-indigo-700">Visa filters</p><p className={`text-xs ${darkMode ? "text-slate-300" : "text-slate-500"}`}>{hasPremiumResourceAccess ? "Premium access active" : `${Math.max(0, Math.ceil(visaPreviewRemaining / 60000))} min preview left`}</p></div><button type="button" onClick={() => setVisaFilterOpen(false)} className="rounded-lg px-2 py-1 text-lg font-black text-indigo-700" aria-label="Close Visa filters">×</button></div>
      <div className="space-y-2"><select value={visaCountryFilter} onChange={(event) => setVisaCountryFilter(event.target.value)} className={`w-full rounded-xl border px-3 py-2.5 text-sm font-semibold outline-none focus:ring-2 focus:ring-violet-500 ${darkMode ? "border-slate-700 bg-slate-900 text-white" : "border-slate-200 bg-white text-black"}`} aria-label="Filter Visa Jobs by country"><option value="all">All countries</option>{visaCountries.map((code) => <option key={code} value={code}>{COUNTRIES.find((item) => item.code === code)?.name || (code === "global" ? "Global" : code.toUpperCase())}</option>)}</select><input type="search" value={visaTitleFilter} onChange={(event) => setVisaTitleFilter(event.target.value)} placeholder="Job title or company" className={`w-full rounded-xl border px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-violet-500 ${darkMode ? "border-slate-700 bg-slate-900 text-white placeholder:text-slate-400" : "border-slate-200 bg-white text-black placeholder:text-slate-500"}`}/><input type="search" value={visaCityFilter} onChange={(event) => setVisaCityFilter(event.target.value)} placeholder="City" className={`w-full rounded-xl border px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-violet-500 ${darkMode ? "border-slate-700 bg-slate-900 text-white placeholder:text-slate-400" : "border-slate-200 bg-white text-black placeholder:text-slate-500"}`}/><div className="flex gap-2"><button type="button" onClick={() => { setVisaCountryFilter("all"); setVisaTitleFilter(""); setVisaCityFilter(""); }} className="flex-1 rounded-xl bg-indigo-50 px-3 py-2.5 text-xs font-black text-indigo-700">Clear</button><button type="button" onClick={() => { setVisaViewActive(false); setVisaResourcesOpen(false); setVisaFilterOpen(false); }} className="flex-1 rounded-xl border border-indigo-200 px-3 py-2.5 text-xs font-black text-indigo-700">Exit Visa</button></div></div>
    </section>}
    <button type="button" onClick={() => setVisaFilterOpen((current) => !current)} className="inline-flex items-center gap-2 rounded-full bg-indigo-600 px-4 py-3 text-sm font-black text-white shadow-xl shadow-indigo-300 transition hover:bg-indigo-700"><SlidersHorizontal size={18}/>{visaFilterOpen ? "Close filters" : "Visa filters"}</button>
  </div>
  </>
)}

<div
  className={`fixed inset-x-3 top-3 z-50 flex items-center justify-between rounded-2xl border border-white/10 px-6 py-4 shadow-lg backdrop-blur-xl transition-all duration-300 sm:inset-x-6 sm:top-6 md:inset-x-10 md:top-10 ${
    darkMode
      ? "bg-gray-900/70"
      : "bg-white/70"
  }`}
>

  {/* 🏷️ Logo */}
  <div className="flex items-center gap-2">

    <div className="h-9 w-9 overflow-hidden rounded-lg bg-white md:h-11 md:w-11">
      <img
        src="/marketlence-mj-logo.png"
        alt="MJ - Marketlence Jobs logo"
        className="h-full max-w-none object-cover object-left"
      />
    </div>

    <h2
      className={`text-lg md:text-2xl font-bold ${
        darkMode
          ? "text-white"
          : "text-gray-800"
      }`}
    >
      Marketlence Jobs
    </h2>

  </div>

  <div className="hidden min-w-0 flex-1 items-center gap-2 px-5 xl:flex">
    <div className="relative min-w-0 flex-1" onMouseEnter={() => setHeaderSearchOpen(true)} onMouseLeave={() => setHeaderSearchOpen(false)}>
      <div className={`flex items-center rounded-xl border transition-all duration-300 ${headerSearchOpen ? "border-blue-300 bg-white shadow-lg shadow-blue-100" : darkMode ? "border-white/10 bg-slate-800/70" : "border-white/70 bg-white/75"}`}>
        <Search className="ml-3 shrink-0 text-slate-400" size={16} />
        <input
          type="search"
          aria-label="Search jobs"
          placeholder="Search jobs..."
          value={search}
          onFocus={() => setHeaderSearchOpen(true)}
          onChange={(e) => setSearch(e.target.value)}
          className={`min-w-0 flex-1 bg-transparent py-2.5 pl-2 pr-3 text-sm outline-none focus:ring-0 ${darkMode ? "text-white placeholder:text-slate-400" : "text-slate-900 placeholder:text-slate-400"}`}
        />
      </div>
      {headerSearchOpen && <form role="search" aria-label="Quick job search" onSubmit={(event) => { event.preventDefault(); setHeaderSearchOpen(false); document.getElementById("job-results")?.scrollIntoView({ behavior: "smooth", block: "start" }); }} className={`absolute left-0 top-full z-[70] grid w-[min(46rem,calc(100vw-3rem))] grid-cols-[1.25fr_1fr_.85fr_auto] items-center gap-1 rounded-2xl border p-2 shadow-2xl backdrop-blur-xl ${darkMode ? "border-slate-700 bg-slate-900/95" : "border-slate-200 bg-white/95"}`}>
        <label className={`flex min-w-0 items-center gap-2 border-r px-3 py-2 ${darkMode ? "border-slate-700" : "border-slate-200"}`}><Search size={16} className="shrink-0 text-blue-600"/><input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Skills, designation or company" className={`min-w-0 flex-1 bg-transparent text-sm outline-none ${darkMode ? "text-white placeholder:text-slate-400" : "text-slate-900 placeholder:text-slate-500"}`}/></label>
        <label className={`flex min-w-0 items-center gap-2 border-r px-3 py-2 ${darkMode ? "border-slate-700" : "border-slate-200"}`}><MapPin size={16} className="shrink-0 text-blue-600"/><input type="search" value={locationFilter} onChange={(event) => setLocationFilter(event.target.value)} placeholder="Location" className={`min-w-0 flex-1 bg-transparent text-sm outline-none ${darkMode ? "text-white placeholder:text-slate-400" : "text-slate-900 placeholder:text-slate-500"}`}/></label>
        <label className="min-w-0 px-2 py-2"><select value={experienceFilter} onChange={(event) => setExperienceFilter(event.target.value)} aria-label="Experience" className={`w-full cursor-pointer bg-transparent text-sm outline-none ${darkMode ? "text-white" : "text-slate-700"}`}><option value="">Experience</option><option value="Fresher">Fresher</option><option value="1">1+ years</option><option value="2">2+ years</option><option value="3">3+ years</option><option value="5">5+ years</option><option value="10">10+ years</option></select></label>
        <button type="submit" className="rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-blue-700">Search</button>
      </form>}
    </div>
    <button
      type="button"
      onClick={async () => { setLocating(true); await getUserLocation(); setLocating(false); }}
      disabled={locating}
      className="shrink-0 rounded-xl bg-blue-600 px-3 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-400"
    >
      {locating ? "Finding..." : "📍 Local Jobs"}
    </button>
  </div>

  {/* 💻 Desktop Links */}
  <div className="hidden xl:flex items-center gap-2">

    {token && (
  <div
    onClick={() => navigate(role === "employer" ? "/employer/dashboard" : "/profile")}
    className="flex items-center gap-2 cursor-pointer hover:opacity-80 transition"
  >
    <img
      src={
        profilePic
          ? profilePic
          : "https://cdn-icons-png.flaticon.com/512/3135/3135715.png"
      }
      alt="profile"
      className="w-8 h-8 rounded-full object-cover border"
    />

    {/* ❌ Only hide THIS on mobile */}
    <span className="font-semibold text-blue-600 hidden md:block">
      {role === "employer" ? `${username || "Employer"} · Employer` : username}
    </span>
  </div>
)}

    {/* Dark Mode */}
    <button
      onClick={() => setDarkMode(!darkMode)}
          className="px-4 py-2 rounded-xl font-medium transition-all duration-300 
  hover:bg-blue-600 hover:text-white hover:scale-105 
  hover:shadow-[0_0_15px_rgba(59,130,246,0.6)]"
>
      {darkMode ? "☀️ Light" : "🌙 Dark"}
    </button>

    {/* Links */}
    
    <button onClick={() => navigate("/")} className="px-4 py-2 rounded-xl font-medium transition-all duration-300 
  hover:bg-blue-600 hover:text-white hover:scale-105 
  hover:shadow-[0_0_15px_rgba(59,130,246,0.6)]"
>
  Home
</button>

    <a
      href="#"
      
      className="px-4 py-2 rounded-xl font-medium transition-all duration-300 
  hover:bg-blue-600 hover:text-white hover:scale-105 
  hover:shadow-[0_0_15px_rgba(59,130,246,0.6)]"
>
      Jobs
    </a>
    <button onClick={() => navigate("/employers")} className="px-4 py-2 rounded-xl font-medium transition-all duration-300 hover:bg-blue-600 hover:text-white hover:scale-105 hover:shadow-[0_0_15px_rgba(59,130,246,0.6)]">
      For Employers
    </button>

    {(role === "admin" || role === "superadmin") && (
  <button
    onClick={() => navigate("/admin-applications")}
   
   className="px-4 py-2 rounded-xl font-medium transition-all duration-300 
  hover:bg-blue-600 hover:text-white hover:scale-105 
  hover:shadow-[0_0_15px_rgba(59,130,246,0.6)]"
>
    Applications
  </button>
)}

    {token ? (
  <>
    <button
      onClick={() => navigate(role === "employer" ? "/employer/dashboard" : "/dashboard")}
      className="px-4 py-2 rounded-xl font-medium transition-all duration-300 
  hover:bg-blue-600 hover:text-white hover:scale-105 
  hover:shadow-[0_0_15px_rgba(59,130,246,0.6)]"
>
      Dashboard
    </button>

    <button
      onClick={() => {
        localStorage.removeItem("token");
localStorage.removeItem("role");
localStorage.removeItem("userId");
localStorage.removeItem("username");
localStorage.removeItem("email");
localStorage.removeItem("profilePic");
         toast.success("Logged out 👋");

  window.location.href = "/login";
}}
      className="px-4 py-2 rounded-xl font-medium transition-all duration-300 
  hover:bg-red-600 hover:text-white hover:scale-105 
  hover:shadow-[0_0_15px_rgba(59,130,246,0.6)]"
    >
      Logout
    </button>
  </>
) : (
  <>
    <button
      onClick={() => navigate("/login")}
          className="px-4 py-2 rounded-xl font-medium transition-all duration-300 
  hover:bg-blue-600 hover:text-white hover:scale-105 
  hover:shadow-[0_0_15px_rgba(59,130,246,0.6)]"
>
      Login
    </button>

    <button
      onClick={() => navigate("/signup")}
           className="px-4 py-2 rounded-xl font-medium transition-all duration-300 
  hover:bg-blue-600 hover:text-white hover:scale-105 
  hover:shadow-[0_0_15px_rgba(59,130,246,0.6)]"
>
      Signup
    </button>
  </>
)}
  </div>

  {/* 📱 Mobile Right Side */}
  <div className="flex items-center gap-3 xl:hidden">

    {/* Dark Mode */}
    <button
      onClick={() => setDarkMode(!darkMode)}
          className="px-4 py-2 rounded-xl font-medium transition-all duration-300 
  hover:bg-blue-600 hover:text-white hover:scale-105 
  hover:shadow-[0_0_15px_rgba(59,130,246,0.6)]"
>
      {darkMode ? "☀️" : "🌙"}
    </button>

    {/* Hamburger */}
    <button
      onClick={() => setMenuOpen(!menuOpen)}
      aria-label={menuOpen ? "Close navigation menu" : "Open navigation menu"}
      aria-expanded={menuOpen}
          className="px-4 py-2 rounded-xl font-medium transition-all duration-300 
  hover:bg-blue-600 hover:text-white hover:scale-105 
  hover:shadow-[0_0_15px_rgba(59,130,246,0.6)]"
>
      <Menu size={26} />
    </button>

  </div>

</div>

{/* Keeps page content below the fixed navigation on every screen size. */}
<div className="mb-10 h-[68px] md:h-[76px]" aria-hidden="true" />

{/* 📱 Mobile Dropdown Menu */}
{menuOpen && (

  <div
    className="fixed inset-0 z-40 flex justify-end bg-slate-950/20 pt-24 backdrop-blur-[1px] xl:hidden"
  >
  <aside
    aria-label="Mobile navigation"
    className={`mr-3 h-[calc(100dvh-7rem)] w-[min(22rem,calc(100vw-1.5rem))] overflow-y-auto rounded-2xl p-5 shadow-2xl ${
      darkMode
        ? "bg-gray-800 text-white"
        : "bg-white text-black"
    }`}
  >

    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2 rounded-xl border border-slate-200/70 bg-white/60 p-2 backdrop-blur dark:border-slate-700 dark:bg-slate-900/60">
        <div className="relative min-w-0 flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
          <input
            type="search"
            aria-label="Search jobs"
            placeholder="Search jobs..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className={`w-full rounded-lg border py-2.5 pl-9 pr-2 text-sm outline-none focus:ring-2 focus:ring-blue-500 ${darkMode ? "border-slate-700 bg-slate-800 text-white" : "border-slate-200 bg-white text-slate-900"}`}
          />
        </div>
        <button
          type="button"
          onClick={async () => { setLocating(true); await getUserLocation(); setLocating(false); }}
          disabled={locating}
          className="shrink-0 rounded-lg bg-blue-600 px-3 py-2.5 text-xs font-bold text-white transition hover:bg-blue-700 disabled:bg-slate-400"
        >
          {locating ? "..." : "📍 Local Jobs"}
        </button>
      </div>
      {token && (
  <p className="font-semibold text-blue-600">
    👋 {username}
  </p>
)}

      <button
  onClick={() => navigate(role === "employer" ? "/employer/dashboard" : "/profile")}
  className={`px-4 py-2 rounded-xl font-medium transition-all duration-300
  hover:bg-blue-600 hover:text-white hover:scale-105 
  hover:shadow-[0_0_15px_rgba(59,130,246,0.6)]
  ${darkMode ? "text-gray-200" : "text-gray-700"}`}
>
  {role === "employer" ? "Employer Dashboard" : "Profile"}
</button>

      <button onClick={() => navigate(role === "employer" ? "/employer/dashboard" : "/dashboard")}
         className="px-4 py-2 rounded-xl font-medium transition-all duration-300 
  hover:bg-blue-600 hover:text-white hover:scale-105 
  hover:shadow-[0_0_15px_rgba(59,130,246,0.6)]"
>
        {role === "employer" ? "Post & manage jobs" : "Dashboard"}
      </button>

     {(role === "admin" || role === "superadmin") && (
  <button onClick={() => navigate("/admin-applications")} className="px-4 py-2 rounded-xl font-medium transition-all duration-300 
  hover:bg-blue-600 hover:text-white hover:scale-105 
  hover:shadow-[0_0_15px_rgba(59,130,246,0.6)]"
>
    Applications
  </button>
)}

      <button onClick={() => navigate("/login")} className="px-4 py-2 rounded-xl font-medium transition-all duration-300 
  hover:bg-blue-600 hover:text-white hover:scale-105 
  hover:shadow-[0_0_15px_rgba(59,130,246,0.6)]"
>
        Login
      </button>

      <button onClick={() => navigate("/signup")} className="px-4 py-2 rounded-xl font-medium transition-all duration-300 
  hover:bg-blue-600 hover:text-white hover:scale-105 
  hover:shadow-[0_0_15px_rgba(59,130,246,0.6)]"
>
        Signup
      </button>

    </div>

</aside>
</div>

)}

      
            {/* 🚀 Hero Section */}
<div className="jobs-light-hero mx-auto mb-10 w-full max-w-7xl rounded-2xl border border-indigo-100 bg-gradient-to-r from-sky-50 via-indigo-50 to-violet-50 p-6 text-center text-slate-900 shadow-lg shadow-indigo-100/70 sm:mb-16 sm:rounded-3xl sm:p-10 md:p-20">

  <h1 className="text-3xl font-bold drop-shadow-[0_0_20px_rgba(255,255,255,0.5)] sm:text-4xl md:text-6xl">
    Find Your Dream Job
  </h1>

  <p className="mt-4 text-base text-slate-600 sm:mt-5 sm:text-xl">
    Discover top opportunities from leading companies
  </p>

  <div className="mt-8 flex flex-col justify-center gap-3 sm:mt-10 sm:flex-row sm:gap-4">

    <button
      onClick={() => {
        window.scrollTo({
          top: 700,
          behavior: "smooth"
        });
      }}
      className="w-full rounded-2xl border border-white px-5 py-3 font-semibold transition hover:bg-white hover:text-blue-700 sm:w-auto md:px-8 md:py-4"
>
      Go to Jobs
    </button>

    <button
      onClick={() => {
        const role = localStorage.getItem("role");
        navigate(role === "employer" ? "/employer/post-job" : "/employer/register");
}}
      className="w-full rounded-2xl border border-white px-5 py-3 font-semibold transition hover:bg-white hover:text-blue-700 sm:w-auto md:px-8 md:py-4"
>
      Post Job
    </button>

    <button
      onClick={() => navigate("/resume-builder")}
      className="inline-flex w-full items-center justify-center gap-2 rounded-2xl border border-white px-5 py-3 font-semibold transition hover:bg-white hover:text-blue-700 sm:w-auto md:px-8 md:py-4"
    >
      <FileText size={18} /> Build Resume
    </button>

    <button
      onClick={() => navigate("/document-generator")}
      className="inline-flex w-full items-center justify-center gap-2 rounded-2xl border border-white px-5 py-3 font-semibold transition hover:bg-white hover:text-blue-700 sm:w-auto md:px-8 md:py-4"
    >
      <FileText size={18} /> Docs Converter
    </button>

    <button onClick={() => navigate("/freelance/hire")} className="w-full rounded-2xl bg-cyan-300 px-5 py-3 font-black text-slate-950 shadow-lg shadow-cyan-500/20 transition hover:-translate-y-0.5 hover:bg-cyan-200 sm:w-auto md:px-8 md:py-4">Hire Freelancers</button>
    <button onClick={() => navigate("/freelance/work")} className="w-full rounded-2xl bg-violet-500 px-5 py-3 font-black text-white shadow-lg shadow-violet-500/30 transition hover:-translate-y-0.5 hover:bg-violet-400 sm:w-auto md:px-8 md:py-4">Work as Freelancer</button>

  </div>

</div>

{/* 🧭 Title */}
{!token && (
  <section className="mx-auto mb-10 flex w-full max-w-5xl flex-col items-center justify-between gap-5 rounded-2xl border border-blue-200 bg-white px-5 py-5 text-center shadow-lg shadow-blue-900/10 sm:flex-row sm:px-7 sm:text-left">
    <div className="flex items-center gap-4">
      <div className="rounded-2xl bg-blue-100 p-3 text-blue-700"><BellRing size={27} /></div>
      <div>
        <p className="text-lg font-bold text-slate-900">Get free job alerts made for you</p>
        <p className="mt-1 text-sm leading-6 text-slate-600">Save jobs, build your resume, and receive new opportunities by email.</p>
      </div>
    </div>
    <button onClick={() => navigate("/signup", { state: { source: "job-alerts" } })} className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 px-5 py-3 font-bold text-white shadow-md transition hover:-translate-y-0.5 hover:from-blue-700 hover:to-indigo-700 hover:shadow-blue-500/30">
      <FileText size={18} /> Create free account
    </button>
  </section>
)}

      <section className="jobs-title-showcase mb-6 text-center" aria-label="Job listings">
        <div className="jobs-title-orbit jobs-title-orbit-left" aria-hidden="true"><Sparkles size={16} /></div>
        <div className="jobs-title-orbit jobs-title-orbit-right" aria-hidden="true"><Sparkles size={13} /></div>
        <div className="jobs-title-kicker"><span /><Rocket size={15} /> MARKETLENCE OPPORTUNITIES <span /></div>
        <h1 className={`jobs-title-gradient ${darkMode ? "jobs-title-dark" : ""}`}>Find work that<br className="hidden sm:block" /> moves you forward.</h1>
        <p className={`mx-auto mt-3 max-w-xl text-sm sm:text-base ${darkMode ? "text-slate-300" : "text-slate-500"}`}>Curated opportunities, one smart search away.</p>
      </section>
      <form role="search" aria-label="Search jobs by title, location, and experience" onSubmit={(event) => { event.preventDefault(); document.getElementById("job-results")?.scrollIntoView({ behavior: "smooth", block: "start" }); }} className={`mx-auto mb-8 grid w-full max-w-6xl overflow-hidden rounded-2xl border p-2 shadow-xl md:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)_minmax(0,.8fr)_auto] md:rounded-full ${darkMode ? "border-slate-700 bg-slate-900 shadow-slate-950/30" : "border-slate-200 bg-white shadow-slate-900/10"}`}>
        <label className={`flex min-w-0 items-center gap-3 px-4 py-3 md:border-r ${darkMode ? "border-slate-700" : "border-slate-200"}`}>
          <Search className="shrink-0 text-blue-600" size={21} aria-hidden="true" />
          <span className="sr-only">Job title or keywords</span>
          <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Job title, skills, or company" className={`min-w-0 flex-1 bg-transparent text-sm outline-none sm:text-base ${darkMode ? "text-white placeholder:text-slate-400" : "text-slate-900 placeholder:text-slate-500"}`} />
        </label>
        <label className={`flex min-w-0 items-center gap-3 border-t px-4 py-3 md:border-r md:border-t-0 ${darkMode ? "border-slate-700" : "border-slate-200"}`}>
          <MapPin className="shrink-0 text-blue-600" size={21} aria-hidden="true" />
          <span className="sr-only">Location</span>
          <input type="search" value={locationFilter} onChange={(event) => setLocationFilter(event.target.value)} placeholder="Location" className={`min-w-0 flex-1 bg-transparent text-sm outline-none sm:text-base ${darkMode ? "text-white placeholder:text-slate-400" : "text-slate-900 placeholder:text-slate-500"}`} />
        </label>
        <label className={`flex min-w-0 items-center gap-3 border-t px-4 py-3 md:border-t-0 ${darkMode ? "border-slate-700" : "border-slate-200"}`}>
          <Briefcase className="shrink-0 text-blue-600" size={21} aria-hidden="true" />
          <span className="sr-only">Experience</span>
          <select value={experienceFilter} onChange={(event) => setExperienceFilter(event.target.value)} className={`min-w-0 flex-1 cursor-pointer bg-transparent text-sm outline-none sm:text-base ${darkMode ? "text-white" : "text-slate-700"}`}>
            <option value="">Experience</option>
            <option value="Fresher">Fresher</option>
            <option value="1">1+ years</option>
            <option value="2">2+ years</option>
            <option value="3">3+ years</option>
            <option value="5">5+ years</option>
            <option value="10">10+ years</option>
          </select>
        </label>
        <button type="submit" className="mt-1 inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-7 py-3 font-bold text-white shadow-md transition hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 md:mt-0 md:rounded-full"><Search size={18} aria-hidden="true" /> Search</button>
      </form>
      {recentlyViewedJobs.length > 0 && <section className={`mx-auto mb-8 max-w-6xl rounded-3xl border p-5 shadow-sm ${darkMode ? "border-slate-700 bg-slate-900" : "border-slate-200 bg-white"}`} aria-labelledby="recently-viewed-title"><div className="flex items-center justify-between gap-3"><div><p className="text-xs font-black uppercase tracking-[.16em] text-blue-600">Continue exploring</p><h2 id="recently-viewed-title" className={`mt-1 text-xl font-black ${darkMode ? "text-white" : "text-slate-950"}`}>Recently viewed jobs</h2></div><button type="button" onClick={() => { localStorage.removeItem(RECENT_JOBS_KEY); setRecentlyViewedJobs([]); }} className="rounded-lg px-3 py-2 text-xs font-black text-slate-500 hover:bg-slate-100">Clear history</button></div><div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{recentlyViewedJobs.slice(0, 4).map((recentJob) => <button key={`${recentJob.source || "internal"}-${recentJob.id}`} type="button" onClick={() => navigate(`/jobs/${recentJob.job_slug || recentJob.id}`)} className={`rounded-2xl border p-4 text-left transition hover:-translate-y-0.5 hover:border-blue-400 hover:shadow-md ${darkMode ? "border-slate-700 bg-slate-800" : "border-slate-200 bg-slate-50/70"}`}><div className="flex items-center gap-2 text-xs font-bold text-blue-600"><Timer size={14}/> Viewed recently</div><h3 className={`mt-2 line-clamp-2 font-black ${darkMode ? "text-white" : "text-slate-950"}`}>{recentJob.title}</h3><p className={`mt-1 truncate text-sm font-semibold ${darkMode ? "text-slate-300" : "text-slate-600"}`}>{recentJob.company}</p><p className={`mt-1 truncate text-xs ${darkMode ? "text-slate-400" : "text-slate-500"}`}>{recentJob.location}</p></button>)}</div></section>}
<EmploymentNews darkMode={darkMode} />

<section className={`mx-auto mb-8 max-w-6xl overflow-hidden rounded-[2rem] border shadow-xl shadow-indigo-100/40 ${darkMode ? "border-indigo-900 bg-slate-900" : "border-indigo-100 bg-white"}`} aria-label="Global Visa Jobs">
  <div className={`relative overflow-hidden px-5 py-6 sm:px-8 sm:py-8 ${darkMode ? "bg-slate-950" : "bg-gradient-to-br from-indigo-50 via-white to-cyan-50"}`}>
    <div className="absolute -right-16 -top-20 h-52 w-52 rounded-full bg-indigo-300/30 blur-3xl"/><div className="absolute bottom-0 right-1/3 h-32 w-32 rounded-full bg-cyan-200/45 blur-3xl"/>
    <div className="relative flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between"><div className="max-w-2xl"><p className="flex items-center gap-2 text-xs font-black tracking-[.18em] text-indigo-600"><Compass size={15}/> INTERNATIONAL CAREER DESK</p><h2 className={`mt-3 text-3xl font-black tracking-tight sm:text-4xl ${darkMode ? "text-white" : "text-slate-950"}`}>Find work beyond borders.</h2><p className={`mt-3 max-w-xl text-sm leading-6 ${darkMode ? "text-slate-300" : "text-slate-600"}`}>Discover published visa-support roles for leading global destinations. Use official visa guidance and sponsor research alongside every job search—never as a substitute for an employer's listing.</p></div><div className="flex flex-wrap gap-3"><button type="button" onClick={openTopVisaJobs} className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 font-black text-white shadow-lg shadow-indigo-200 transition hover:-translate-y-0.5 hover:bg-indigo-700"><Globe2 size={18}/>{visaViewActive ? "Top Visa Jobs open" : "Explore Visa Jobs"}</button><button type="button" onClick={() => setVisaResourcesOpen((current) => !current)} className={`inline-flex items-center gap-2 rounded-xl border px-5 py-3 font-black transition ${darkMode ? "border-slate-700 text-white hover:bg-slate-800" : "border-indigo-200 bg-white/80 text-indigo-700 hover:bg-indigo-50"}`}><Landmark size={18}/> Official pathways</button></div></div>
    <div className="relative mt-7 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">{VISA_DESTINATIONS.slice(0, 5).map((destination) => <button key={destination.code} type="button" onClick={() => openVisaJobs(destination.code)} className={`rounded-2xl border p-3 text-left transition hover:-translate-y-0.5 hover:shadow-md ${darkMode ? "border-white/10 bg-white/5 hover:bg-white/10" : "border-white bg-white/80 hover:border-indigo-200"}`}><span className="text-xl">{destination.flag}</span><b className={`mt-2 block text-sm ${darkMode ? "text-white" : "text-slate-900"}`}>{destination.label}</b><span className={`mt-1 block text-xs leading-4 ${darkMode ? "text-slate-400" : "text-slate-500"}`}>{destination.detail}</span></button>)}</div>
  </div>
  <div className={`flex flex-wrap items-center justify-between gap-3 border-t px-5 py-4 sm:px-8 ${darkMode ? "border-white/10 bg-slate-900" : "border-indigo-100 bg-white"}`}><div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs font-bold text-slate-600"><span className="inline-flex items-center gap-1.5 text-emerald-700"><BadgeCheck size={15}/> Published visa-mode roles</span><span className="inline-flex items-center gap-1.5"><Timer size={15} className="text-indigo-600"/>{hasPremiumResourceAccess ? "Premium access active" : "1-minute discovery preview"}</span><span className="inline-flex items-center gap-1.5"><Crown size={15} className="text-amber-500"/> ₹599 / 6 months · ₹125 monthly</span></div><button type="button" onClick={() => { if (!token) { toast("Create or sign in to your candidate account first."); navigate("/signup", { state: { from: "/jobs" } }); return; } setPremiumReferralMode(true); setShowPremiumResourceCheckout(true); }} className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-black text-white shadow-sm transition hover:bg-emerald-700"><Gift size={17}/> Earn per referral</button></div>
  {hasPremiumResourceAccess && visaResourcesOpen && <div className={`border-t px-5 py-5 sm:px-8 ${darkMode ? "border-white/10 bg-slate-900" : "border-indigo-100 bg-indigo-50/40"}`}><div className="mb-4 flex flex-wrap items-center justify-between gap-3"><div><h3 className={`font-black ${darkMode ? "text-white" : "text-slate-900"}`}>Official work-visa and sponsor resources</h3><p className={`mt-1 text-xs ${darkMode ? "text-slate-300" : "text-slate-500"}`}>Use these destination links to check requirements and approved employer pathways.</p></div><span className="rounded-full bg-indigo-100 px-3 py-1 text-xs font-black text-indigo-700">{VISA_SPONSORSHIP_RESOURCES.length} resources</span></div><div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{VISA_SPONSORSHIP_RESOURCES.map((resource) => <a key={resource.url} href={resource.url} target="_blank" rel="noreferrer" className={`rounded-xl border px-3 py-3 text-sm transition hover:-translate-y-0.5 hover:border-indigo-400 ${darkMode ? "border-slate-700 bg-slate-800 text-slate-200" : "border-white bg-white text-slate-700 shadow-sm"}`}><span className="block font-bold text-indigo-700">{resource.country}</span><span className="mt-1 block truncate text-xs opacity-80">{resource.name} ↗</span></a>)}</div></div>}
  {!hasPremiumResourceAccess && <button type="button" onClick={openTopVisaJobs} className={`flex w-full items-center justify-between border-t px-5 py-4 text-left text-sm transition sm:px-8 ${darkMode ? "border-white/10 bg-slate-900 text-slate-100 hover:bg-slate-800" : "border-indigo-100 bg-white text-slate-700 hover:bg-indigo-50"}`}><span><b className="text-indigo-700">Unlock official pathways and unlimited Visa Jobs</b><span className="ml-2 hidden opacity-75 sm:inline">Top worldwide openings appear first.</span></span><span className="font-black text-indigo-700">Explore Visa Jobs →</span></button>}
</section>

{!visaViewActive && (<div
  className={`mb-8 rounded-2xl border p-3 shadow-lg backdrop-blur-xl md:sticky md:top-[196px] md:z-30 ${
    darkMode
      ? "border-gray-700 bg-gray-900/95"
      : "border-white/80 bg-white/95"
  }`}
>
<div className="grid gap-4 md:grid-cols-2 xl:grid-cols-7">
<select
  value={country}
  onChange={(e) => setCountry(e.target.value)}
  className={`w-full p-4 rounded-2xl border shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500 ${
    darkMode
      ? "bg-gray-800 text-white border-gray-700"
      : "bg-white text-black border-gray-300"
  }`}
>
  {COUNTRIES.map(({ code, name }) => (
    <option key={code} value={code}>{name}</option>
  ))}
</select>

<div className="contents">

  <select
    value={modeFilter}
    onChange={(e) => setModeFilter(e.target.value)}
    className={`p-4 rounded-2xl border shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500 ${
  darkMode
    ? "bg-gray-800 text-white border-gray-700 placeholder-gray-400"
    : "bg-white text-black border-gray-300"
}`}
  >
    <option value="">All Modes</option>
    <option value="Remote">Remote</option>
    <option value="Onsite">Onsite</option>
    <option value="Hybrid">Hybrid</option>
  </select>

  <select
    value={jobCategoryFilter}
    onChange={(e) => setJobCategoryFilter(e.target.value)}
    className={`p-4 rounded-2xl border shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500 ${
      darkMode
        ? "bg-gray-800 text-white border-gray-700"
        : "bg-white text-black border-gray-300"
    }`}
  >
    <option value="">All sectors (Private + Government)</option>
    <option value="Private">Private jobs</option>
    <option value="Government">Government jobs</option>
  </select>

  <select
    value={sortFilter}
    onChange={(e) => setSortFilter(e.target.value)}
    className={`p-4 rounded-2xl border shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500 ${
      darkMode
        ? "bg-gray-800 text-white border-gray-700"
        : "bg-white text-black border-gray-300"
    }`}
  >
    <option value="relevance">{token && role === "user" && candidateProfile.skills ? "Best match for me" : "Best match"}</option>
    <option value="newest">Newest posted</option>
    <option value="oldest">Oldest posted</option>
    <option value="deadline">Closing soon</option>
  </select>

  <input
    type="text"
    placeholder="Salary"
    value={salaryFilter}
    onChange={(e) => setSalaryFilter(e.target.value)}
    className={`p-4 rounded-2xl border shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500 ${
  darkMode
    ? "bg-gray-800 text-white border-gray-700 placeholder-gray-400"
    : "bg-white text-black border-gray-300"
}`}
  />

  <select value={datePostedFilter} onChange={(event) => setDatePostedFilter(event.target.value)} className={`p-4 rounded-2xl border shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500 ${darkMode ? "bg-gray-800 text-white border-gray-700" : "bg-white text-black border-gray-300"}`}>
    <option value="">Any date</option>
    <option value="1">Past 24 hours</option>
    <option value="3">Past 3 days</option>
    <option value="7">Past week</option>
    <option value="30">Past month</option>
  </select>

  <select value={applicationTypeFilter} onChange={(event) => setApplicationTypeFilter(event.target.value)} className={`p-4 rounded-2xl border shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500 ${darkMode ? "bg-gray-800 text-white border-gray-700" : "bg-white text-black border-gray-300"}`}>
    <option value="">All application types</option>
    <option value="marketlence">Apply on MarketLence</option>
    <option value="company">Apply on company site</option>
  </select>

  </div>
  </div>

</div>)}

<div className="mt-3 flex flex-wrap items-center justify-between gap-3 px-1">
  <p className={`text-sm font-semibold ${darkMode ? "text-slate-300" : "text-slate-600"}`}>{visibleJobs.length} active, quality-checked {visibleJobs.length === 1 ? "job" : "jobs"}{visaViewActive ? " in Visa Jobs" : ""}{visaShowingGlobalFallback ? " · worldwide opportunities shown while this destination refreshes" : ""}</p>
  {!visaViewActive && <div className="flex flex-wrap items-center justify-end gap-2">{activeFilterLabels.length > 0 && <><span className={`text-xs font-bold ${darkMode ? "text-slate-400" : "text-slate-500"}`}>Active:</span>{activeFilterLabels.map((label) => <span key={label} className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${darkMode ? "border-slate-700 bg-slate-800 text-slate-200" : "border-slate-200 bg-slate-50 text-slate-700"}`}>{label}</span>)}<button type="button" onClick={resetJobFilters} className="rounded-full px-2.5 py-1 text-xs font-black text-blue-700 hover:bg-blue-50">Clear all</button></>}<button type="button" disabled={alertBusy || searchAlertActive} onClick={createAlertForSearch} className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-black transition ${searchAlertActive ? "bg-emerald-100 text-emerald-800" : "bg-blue-600 text-white shadow hover:bg-blue-700"} disabled:cursor-default`}><BellRing size={15}/>{alertBusy ? "Creating alert…" : searchAlertActive ? "Alert created" : "Create alert for this search"}</button></div>}
</div>

      {/* 📋 Job List */}

      <div id="job-results" className="mx-auto mt-10 w-full max-w-7xl scroll-mt-28">

       {!visaViewActive && token && role === "user" && <div className="mb-5 overflow-hidden rounded-2xl border border-violet-200 bg-gradient-to-r from-violet-50 via-white to-blue-50 p-5 shadow-sm"><div className="flex flex-wrap items-center justify-between gap-4"><div className="flex items-start gap-3"><span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-violet-600 text-white shadow-md"><Sparkles size={21}/></span><div><p className="font-black text-slate-950">Instant profile matching</p><p className="mt-1 max-w-2xl text-sm leading-6 text-slate-600">{candidateProfile.skills ? "Jobs are ranked using your saved skills, experience, and preferred location. Open any score to see what matches and what to strengthen." : "Add your skills once and MarketLence will rank every job for you—no repeated résumé uploads."}</p></div></div>{!candidateProfile.skills && <button type="button" onClick={() => navigate("/profile")} className="rounded-xl bg-violet-600 px-4 py-2.5 text-sm font-black text-white shadow hover:bg-violet-700">Complete profile</button>}</div></div>}

       {new URLSearchParams(location.search).get("matched") === "1" && <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-5 py-4 text-emerald-950 shadow-sm"><div><p className="font-black">Your matching jobs are ready</p><p className="mt-1 text-sm text-emerald-800">Results use your chosen role, location, and work-style preferences.</p></div><button onClick={() => navigate("/candidate/job-alerts")} className="rounded-xl bg-white px-4 py-2 text-sm font-black text-emerald-800 shadow-sm">Edit preferences</button></div>}

       {!visaViewActive && <FeaturedJobsSection placement="homepage" limit={8} location={locationFilter} country={country} countryName={countryNames[country]} category={jobCategoryFilter} query={search} />}
       {visaViewActive && visaLoading ? (
          <div className={`mx-auto max-w-xl rounded-3xl border p-8 text-center shadow-sm ${darkMode ? "border-slate-700 bg-slate-800 text-white" : "border-indigo-100 bg-white text-slate-900"}`}><div className="mx-auto mb-4 h-10 w-10 animate-spin rounded-full border-4 border-indigo-500 border-t-transparent"/><h2 className="text-xl font-black">Loading global visa jobs</h2><p className={`mt-2 text-sm ${darkMode ? "text-slate-300" : "text-slate-600"}`}>Finding the latest published international opportunities…</p></div>
       ) : visibleJobs.length === 0 ? (

          <div className={`mx-auto max-w-xl rounded-3xl border p-8 text-center shadow-sm ${darkMode ? "border-slate-700 bg-slate-800 text-white" : "border-slate-200 bg-white text-slate-900"}`}><div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-blue-100 text-xl">🔎</div><h2 className="mt-4 text-xl font-black">No roles match these filters</h2><p className={`mt-2 text-sm leading-6 ${darkMode ? "text-slate-300" : "text-slate-600"}`}>Try a broader role, another location, or reset the filters to view all available opportunities.</p>{activeFilterLabels.length > 0 && <button type="button" onClick={resetJobFilters} className="mt-5 rounded-xl bg-blue-600 px-5 py-3 text-sm font-black text-white shadow-md transition hover:bg-blue-700">Clear filters and show jobs</button>}</div>

        ) : (

          <><div className="grid grid-cols-1 gap-5 md:grid-cols-2 md:gap-8">

           {displayedJobs.map((job) => {
  const profileMatch = calculateJobMatch(job, candidateProfile);
  const trustSignal = jobTrustSignal(job);
  const applicationRecord = appliedApplicationMap[String(job.id)];
  const appId = applicationRecord?.id || localStorage.getItem(`app_${job.id}`);
  const savedKey = savedJobKey(job);
  const isSaved = savedJobs.includes(savedKey);
  const isCompared = comparedJobs.some((item) => comparedJobKey(item) === comparedJobKey(job));

  const completed = localStorage.getItem(`done_${job.id}`);
  const applicationEnabled = job.apply_enabled !== false && job.applyEnabled !== false;
  const lastDateLabel = job.last_date || job.lastDate || "Check job details";
  const postedValue = job.posted_at || job.postedAt || job.created_at || job.created;
  const postedDate = postedValue && !Number.isNaN(new Date(postedValue).getTime())
    ? new Date(postedValue).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })
    : "Recently";
  // A feature selected during posting should be visibly premium while the
  // promotion request is being completed, not look like an ordinary job card.
  const isPremiumJob = Boolean(job.is_featured || job.feature_requested_plan || job.featureRequestedPlan);

  return (
    <motion.div
     onClick={() => {
  if (job.is_featured) axios.post(`https://humorous-fulfillment-production-1f5e.up.railway.app/api/featured-jobs/${job.id}/event`, { type: "click", placement: "search", visitorKey: sessionStorage.getItem("mlFeaturedVisitor") || "search" }).catch(() => {});
  navigate(`/jobs/${job.job_slug || job.id}`, { state: { job } });
}}
     key={`${job.source}-${job.id}`}
      whileHover={{ scale: 1.03 }}
      whileTap={{ scale: 0.98 }}
      initial={{ opacity: 0, y: 30 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
       className={`relative min-w-0 flex min-h-[510px] flex-col justify-between overflow-hidden rounded-3xl border p-5 pt-20 shadow-xl backdrop-blur-xl transition duration-300 hover:-translate-y-1 hover:shadow-2xl sm:p-6 sm:pt-20 ${isPremiumJob ? "border-2 border-amber-300/90 bg-gradient-to-br from-amber-50/95 via-white/95 to-violet-50/90 text-black shadow-amber-200/60" : "border-slate-200 bg-white/95 text-black shadow-slate-300/50"}`}
     >

      <div className="absolute left-5 top-5 -rotate-2 rounded-md bg-amber-100 px-3 py-2 text-center text-[11px] font-bold text-slate-950 shadow-sm ring-1 ring-amber-300">
        <span className="block text-[9px] uppercase tracking-wider text-slate-700">Posted</span>
        {postedDate}
      </div>
      {isPremiumJob && <span className="absolute right-4 top-4 inline-flex items-center gap-1 rounded-full border border-amber-200 bg-gradient-to-r from-amber-500 via-yellow-300 to-amber-600 px-3 py-1.5 text-xs font-black tracking-wide text-slate-950 shadow-lg shadow-amber-300/80">✦ PREMIUM FEATURED</span>}
      {!isPremiumJob && profileMatch.score !== null && <span className={`absolute right-4 top-4 inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-black shadow-sm ${profileMatch.score >= 75 ? "bg-emerald-100 text-emerald-800 ring-1 ring-emerald-200" : profileMatch.score >= 55 ? "bg-blue-100 text-blue-800 ring-1 ring-blue-200" : "bg-slate-100 text-slate-700 ring-1 ring-slate-200"}`}><Sparkles size={13}/>{profileMatch.score}% match</span>}

                {/* 🖼️ Logo + Info */}
                <div className="flex min-w-0 items-start gap-3 sm:gap-4">
                  
                  <CompanyLogo job={job} className="h-12 w-12 shrink-0 rounded-2xl shadow-md ring-1 ring-white/80 sm:h-14 sm:w-14" />

                  <div className="min-w-0 flex-1">
                    <h2
  className="line-clamp-2 break-words text-xl font-black leading-tight text-black"
>
                      {job.title}
                    </h2>

                    <div className="mt-2 flex min-w-0 items-center gap-2 text-sm font-semibold text-zinc-900">
  <Briefcase size={16} />
  <p className="min-w-0 break-words">{job.company}</p>
</div>

<div className="mt-1 flex min-w-0 items-center gap-2 text-sm text-zinc-700">
  <MapPin size={16} />
  <p className="min-w-0 break-words">{job.location}</p>
</div>
<p
  className="mt-4 break-words line-clamp-3 text-sm leading-6 text-neutral-700"
>
  {job.description || "No description available"}
</p>
<div className="mt-4 grid grid-cols-2 gap-2 text-xs">
  <p className="rounded-xl border border-slate-200 bg-slate-50/90 px-2.5 py-2 font-semibold text-slate-700 backdrop-blur"><span className="block text-[10px] uppercase tracking-wide text-slate-500">Salary</span>{job.salary || "Not disclosed"}</p>
  <p className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 font-semibold text-zinc-800 backdrop-blur"><span className="block text-[10px] uppercase tracking-wide text-zinc-500">Experience</span>{job.experience || "Not specified"}</p>
</div>
{job.skills && <p className="mt-3 line-clamp-1 text-xs text-zinc-800"><span className="font-bold text-black">Skills:</span> {job.skills}</p>}
{profileMatch.score !== null && <div className="mt-3 rounded-xl border border-violet-100 bg-violet-50/70 p-3 text-xs"><div className="flex items-center justify-between gap-2"><b className="text-violet-950">Why you match</b><span className="font-black text-violet-700">{profileMatch.score}%</span></div>{profileMatch.matchedSkills.length > 0 && <p className="mt-1.5 line-clamp-2 text-emerald-800"><b>Matched:</b> {profileMatch.matchedSkills.join(", ")}</p>}{profileMatch.missingSkills.length > 0 && <p className="mt-1 line-clamp-2 text-slate-600"><b>Worth learning:</b> {profileMatch.missingSkills.join(", ")}</p>}</div>}
<p className="mt-3 inline-flex w-fit rounded-full bg-amber-50 px-3 py-1 text-xs font-bold text-zinc-800 ring-1 ring-amber-200">Last date: {lastDateLabel}</p>
                  </div>

                </div>

                {/* 🏷️ Tags */}
                <div className="mt-5 flex flex-wrap gap-2">

                  <span className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-black ${trustSignal.level === "verified" || trustSignal.level === "verified-email" ? "bg-emerald-100 text-emerald-800 ring-1 ring-emerald-200" : trustSignal.level === "external" ? "bg-slate-100 text-slate-700" : "bg-blue-50 text-blue-800 ring-1 ring-blue-100"}`} title={trustSignal.detail}><BadgeCheck size={14}/>{trustSignal.label}</span>

                  {applicationRecord && <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-black text-emerald-800 ring-1 ring-emerald-200">✓ {applicationRecord.status || "Applied"}</span>}

                  <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-zinc-900">
                    {job.type || "Full-time"}
                  </span>

                  <span className={`rounded-full px-3 py-1 text-xs font-semibold ${job.mode === "Visa" ? "bg-indigo-50 font-bold text-slate-900" : "bg-slate-100 text-zinc-800"}`}>
                    {job.mode || "Onsite"}
                  </span>

                </div>

                {/* 🔘 Apply Button */}
               
{completed ? (
  <button className="glass-job-action glass-job-complete mt-6 w-full px-4 py-3 font-bold transition-all duration-300"
>
    Application Completed ✅
  </button>
) : appId ? (
  <button
    onClick={(e) => {
      e.stopPropagation();
      navigate(`/chatbot?applicationId=${appId}&jobId=${job.id}`);
    }}
    className="glass-job-action glass-job-primary mt-6 w-full px-4 py-3 font-bold transition-all duration-300"
>
    Continue application
  </button>
) : job.applyLink && job.application_method !== "marketlence_email" ? (
  <button onClick={(event) => { event.stopPropagation(); if (!token || role !== "user") return navigate("/login", { state: { from: `/jobs/${job.job_slug || job.id}` } }); navigate(`/jobs/${job.job_slug || job.id}`, { state: { job } }); }} className="glass-job-action glass-job-official mt-6 flex w-full cursor-pointer items-center justify-center px-4 py-3 font-bold transition-all duration-300">
    Apply on Official Job Page
  </button>
) : applicationEnabled ? (
  <button onClick={(event) => { event.stopPropagation(); if (!token || role !== "user") return navigate("/login", { state: { from: `/jobs/${job.job_slug || job.id}` } }); navigate(`/jobs/${job.job_slug || job.id}`, { state: { job } }); }} className="glass-job-action glass-job-primary mt-6 flex w-full cursor-pointer items-center justify-center px-4 py-3 font-bold transition-all duration-300"
>
    {job.application_method === "marketlence_email" ? "Apply with Marketlence" : "Check Details & Apply"} </button>
) : (
  <span className="mt-6 flex w-full cursor-pointer items-center justify-center rounded-xl bg-slate-200 px-4 py-3 font-bold text-slate-600 transition hover:bg-slate-300">
    View Details — Applications Closed
  </span>
)}

                <div className="mt-3 grid grid-cols-3 gap-2">
                <button
                  onClick={(event) => shareJob(event, job)}
                  className="glass-job-secondary flex w-full items-center justify-center gap-2 py-2.5 text-sm font-semibold transition"
                >
                  <Share2 size={18} />
                  <span className="hidden sm:inline">Share</span>
                </button>

                <button
  className={`w-full rounded-xl py-2.5 text-sm font-semibold transition flex items-center justify-center gap-2
    ${
      isSaved
        ? "glass-job-saved"
        : "glass-job-save"
    }`}
  onClick={async (e) => {
    e.stopPropagation();
    if (!token || role !== "user") {
      toast("Sign in with a candidate account to save jobs.");
      navigate("/login", { state: { from: `/jobs/${job.job_slug || job.id}` } });
      return;
    }
    const payload = job.source ? { external_job_id: job.id, source: job.source, title: job.title, company: job.company, location: job.location } : { job_id: job.id, source: "internal", title: job.title, company: job.company, location: job.location };
    try {
      if (isSaved) {
        await axios.delete("https://humorous-fulfillment-production-1f5e.up.railway.app/api/unsave-job", { data: payload, headers: { Authorization: `Bearer ${token}` } });
        setSavedJobs((items) => items.filter((item) => item !== savedKey));
        toast.success("Removed from saved jobs");
      } else {
        await axios.post("https://humorous-fulfillment-production-1f5e.up.railway.app/api/save-job", payload, { headers: { Authorization: `Bearer ${token}` } });
        setSavedJobs((items) => items.includes(savedKey) ? items : [...items, savedKey]);
        toast.success("Job saved");
      }
    } catch (error) { toast.error(error.response?.data?.error || "Could not update saved jobs."); }
  }}
>
  <Heart size={18} />
  {isSaved ? "Saved" : "Save"}
</button>
                <button type="button" onClick={(event) => toggleComparison(event, job)} className={`flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-semibold transition ${isCompared ? "bg-violet-600 text-white shadow" : "border border-violet-200 bg-violet-50 text-violet-800 hover:bg-violet-100"}`} aria-pressed={isCompared}>
                  <Scale size={18}/><span className="hidden sm:inline">{isCompared ? "Added" : "Compare"}</span>
                </button>
                </div>

{profileMatch.score === null && <button type="button" onClick={(event) => { event.stopPropagation(); navigate(token ? "/profile" : "/signup", { state: { from: "/jobs" } }); }} className="glass-resume-match mt-3 w-full py-3 font-semibold transition">Get my instant match score ✨</button>}

                
              </motion.div>

);
})}

          </div>
          {displayedJobs.length < visibleJobs.length && <div className="mt-8 text-center"><p className={`mb-3 text-sm font-semibold ${darkMode ? "text-slate-300" : "text-slate-600"}`}>Showing {displayedJobs.length} of {visibleJobs.length} jobs</p><button type="button" onClick={() => setResultPage({ signature: resultSignature, limit: visibleResultLimit + 20 })} className="rounded-2xl bg-slate-900 px-7 py-3.5 font-black text-white shadow-lg transition hover:-translate-y-0.5 hover:bg-blue-700">Load 20 more jobs</button></div>}</>

        )}

      </div>

{comparedJobs.length > 0 && <div className="fixed inset-x-3 bottom-4 z-40 mx-auto max-w-4xl rounded-2xl border border-violet-200 bg-white/95 p-3 shadow-2xl backdrop-blur-xl sm:p-4"><div className="flex flex-wrap items-center justify-between gap-3"><div className="min-w-0"><p className="font-black text-slate-950"><Scale className="mr-2 inline" size={18}/>{comparedJobs.length} of 3 jobs selected</p><p className="mt-1 truncate text-xs text-slate-600">{comparedJobs.map((job) => job.title).join(" · ")}</p></div><div className="flex items-center gap-2"><button type="button" onClick={() => setComparedJobs([])} className="rounded-xl px-3 py-2 text-sm font-bold text-slate-600 hover:bg-slate-100">Clear</button><button type="button" disabled={comparedJobs.length < 2} onClick={() => setComparisonOpen(true)} className="rounded-xl bg-violet-600 px-4 py-2 text-sm font-black text-white shadow disabled:cursor-not-allowed disabled:bg-slate-300">Compare now</button></div></div></div>}

{comparisonOpen && <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-3 backdrop-blur-sm" onClick={() => setComparisonOpen(false)}><div className="max-h-[92vh] w-full max-w-6xl overflow-hidden rounded-3xl bg-white shadow-2xl" onClick={(event) => event.stopPropagation()}><div className="flex items-center justify-between border-b border-slate-200 p-5"><div><h2 className="text-2xl font-black text-slate-950">Compare jobs</h2><p className="text-sm text-slate-600">See the important details side by side before you apply.</p></div><button type="button" onClick={() => setComparisonOpen(false)} className="rounded-full bg-slate-100 px-4 py-2 font-black text-slate-700">✕</button></div><div className="max-h-[72vh] overflow-auto p-4"><div className="grid min-w-[760px] gap-3" style={{ gridTemplateColumns: `150px repeat(${comparedJobs.length}, minmax(190px, 1fr))` }}><div/><>{comparedJobs.map((job) => <div key={comparedJobKey(job)} className="rounded-2xl bg-violet-50 p-4"><p className="text-lg font-black text-slate-950">{job.title}</p><p className="mt-1 text-sm font-bold text-violet-800">{job.company}</p><button type="button" onClick={() => setComparedJobs((items) => items.filter((item) => comparedJobKey(item) !== comparedJobKey(job)))} className="mt-3 text-xs font-bold text-rose-600">Remove</button></div>)}</>{[
  ["Location", (job) => job.location],
  ["Salary", (job) => job.salary],
  ["Experience", (job) => job.experience],
  ["Work style", (job) => `${job.mode} · ${job.type}`],
  ["Last date", (job) => job.last_date],
  ["Profile match", (job) => { const match = calculateJobMatch(job, candidateProfile); return match.score === null ? "Complete profile to score" : `${match.score}% match`; }],
  ["Employer trust", (job) => jobTrustSignal(job).label],
].map(([label, value]) => <React.Fragment key={label}><div className="flex items-center rounded-xl bg-slate-100 p-3 text-sm font-black text-slate-700">{label}</div>{comparedJobs.map((job) => <div key={`${label}-${comparedJobKey(job)}`} className="flex items-center rounded-xl border border-slate-200 p-3 text-sm font-semibold text-slate-800">{value(job)}</div>)}</React.Fragment>)}<div/><>{comparedJobs.map((job) => <button type="button" key={`view-${comparedJobKey(job)}`} onClick={() => { setComparisonOpen(false); navigate(`/jobs/${job.job_slug || job.id}`, { state: { job } }); }} className="rounded-xl bg-slate-950 px-4 py-3 text-sm font-black text-white hover:bg-violet-700">View job</button>)}</></div></div></div></div>}

      {/* ✅ GLOBAL MODAL (CORRECT PLACE) */}
{selectedJob && (
  <div
    className="fixed inset-0 bg-black/50 flex justify-center items-center z-50 animate-fadeIn"
    onClick={() => setSelectedJob(null)}
  >
    <div
       className="bg-white p-6 rounded-xl animate-scaleIn"
      onClick={(e) => e.stopPropagation()}
    >
      {/* Close */}
      <button
        className="absolute top-2 right-3 text-xl font-bold"
        onClick={() => setSelectedJob(null)}
      >
        ✖
      </button>

      <h2 className="text-2xl font-bold mb-4 text-center">
        Apply for Job
      </h2>

      <ApplyForm jobId={selectedJob?.id} />
    </div>
  </div>
)}
      
{/* 🌙 Footer */}
<div className="home-scroll-controls" aria-label="Page navigation">
  <button type="button" onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })} title="Go to top" aria-label="Go to top"><ArrowUp size={20} /></button>
  <button type="button" onClick={() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "smooth" })} title="Go to bottom" aria-label="Go to bottom"><ArrowDown size={20} /></button>
</div>
<footer className="bg-gray-900 text-white mt-20 rounded-2xl p-10">

  <div className="grid gap-10 md:grid-cols-4">

    {/* Logo */}
    <div>
      <h2
  className={`text-2xl font-bold ${
    darkMode
      ? "text-white"
      : "text-gray-800"
  }`}
>
        Marketlence Jobs
      </h2>

      <p className="text-gray-400 mt-3">
        Find your dream job with top companies worldwide.
      </p>
    </div>

    {/* Links */}
    <div>
      <h3 className="font-semibold text-lg mb-3">
        Quick Links
      </h3>

      <ul className="space-y-2 text-gray-400">
  <li>
    <button onClick={() => navigate("/")}>
      Home
    </button>
  </li>

  <li>
    <button onClick={() => navigate("/jobs")}>
      Jobs
    </button>
  </li>

  <li>
    <button onClick={() => navigate("/login")}>
      Login
    </button>
  </li>

  <li>
    <button onClick={() => navigate("/signup")}>
      Signup
    </button>
  </li>
  <li>
    <button onClick={() => navigate("/about-us")}>
      About Us
    </button>
  </li>
  <li>
    <button onClick={() => navigate("/services-pricing")}>
      Services & Pricing
    </button>
  </li>
</ul>
    </div>

    <div>
      <h3 className="font-semibold text-lg mb-3">Legal</h3>
      <ul className="space-y-2 text-gray-400">
  <li><button onClick={() => navigate("/privacy-policy")}>Privacy Policy</button></li>
  <li><button onClick={() => navigate("/terms-and-conditions")}>Terms & Conditions</button></li>
  <li><button onClick={() => navigate("/return-refund-policy")}>Return & Refund Policy</button></li>
  <li><button onClick={() => navigate("/cancellation-policy")}>Cancellation Policy</button></li>
  <li><button onClick={() => navigate("/shipping-policy")}>Shipping / Delivery Policy</button></li>
</ul>
    </div>

    {/* Contact */}
    <div>
      <h3 className="font-semibold text-lg mb-3">
        Contact
      </h3>

      <p className="text-gray-400">
        This website is operated by Bikramjeet Singh &amp; Team.
      </p>
      <button onClick={() => setShowContactDetails((visible) => !visible)} className="mt-3 font-semibold text-blue-300 hover:text-white">{showContactDetails ? "Hide details" : "More details"}</button>
      {showContactDetails && <div className="mt-3 space-y-2 border-l border-gray-700 pl-3 text-sm text-gray-400"><p>426 Derapindoria, Kaithal Road, Assandh, Karnal, Haryana 132039, India</p><a href="mailto:care@marketlence.com" className="block hover:text-white">care@marketlence.com</a><a href="tel:+919996810408" className="block hover:text-white">+91 99968 10408</a><button onClick={() => navigate("/contact-us")} className="font-semibold text-blue-300 hover:text-white">Open Contact Us</button></div>}
    </div>
  </div>

  <div className="border-t border-gray-700 mt-10 pt-5 text-center text-gray-500">
    © 2026 Marketlence Jobs. All rights reserved.
  </div>

</footer>

{showPremiumResourceCheckout && (
  <PremiumResourceAccess
    startWithReferral={premiumReferralMode}
    onRequireLogin={() => {
      setShowPremiumResourceCheckout(false);
      navigate("/signup", { state: { from: "/jobs?subscribe=visa" } });
    }}
    onClose={() => { setShowPremiumResourceCheckout(false); setPremiumReferralMode(false); }}
    onUnlocked={() => {
      setHasPremiumResourceAccess(true);
      setShowPremiumResourceCheckout(false);
      startVisaJobs(true);
    }}
  />
)}

    </div>
  );
}

export default Jobs;
