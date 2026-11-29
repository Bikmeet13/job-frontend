export const applicationsByJob = (applications = []) => applications.reduce((map, application) => {
  const jobId = application.jobid ?? application.job_id ?? application.jobId;
  if (jobId != null && application.status !== "Withdrawn") map[String(jobId)] = application;
  return map;
}, {});
