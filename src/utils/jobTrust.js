export const jobTrustSignal = (job = {}) => {
  if (job.employer_id && job.employer_verified) {
    return { level: "verified", label: "Verified employer", detail: "Employer identity reviewed by MarketLence." };
  }
  if (job.application_delivery_verified) {
    return { level: "verified-email", label: "Verified hiring email", detail: "Applications are delivered to a verified hiring inbox." };
  }
  if (job.employer_id) {
    return { level: "approved", label: "Approved employer listing", detail: "Published after MarketLence review." };
  }
  if (!job.source) {
    return { level: "reviewed", label: "MarketLence reviewed", detail: "Listing reviewed before publication." };
  }
  return { level: "external", label: "External company source", detail: "Confirm details on the linked company page before applying." };
};
