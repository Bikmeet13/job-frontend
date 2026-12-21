export const APPLICATION_STAGES = ["Applied", "Under Review", "Shortlisted", "Interview Scheduled", "Interview Completed", "Selected"];

const NEXT_ACTIONS = {
  Applied: { title: "Application received", detail: "Keep your profile and resume current while the employer reviews applications." },
  "Under Review": { title: "Employer review in progress", detail: "Watch this tracker for messages or document requests from the hiring team." },
  Shortlisted: { title: "You are shortlisted", detail: "Prepare for an interview and check that your contact details are up to date." },
  "Interview Scheduled": { title: "Interview action required", detail: "Open the workspace to confirm attendance, review the meeting link, and add it to your calendar." },
  "Interview Completed": { title: "Interview completed", detail: "The employer is deciding next steps. Reply promptly if they request more information." },
  Selected: { title: "Selection confirmed", detail: "Open the workspace to review any formal offer, joining details, or requested documents." },
  "Not Selected": { title: "Application closed", detail: "This role did not progress, but your profile can be reused for similar opportunities." },
  Withdrawn: { title: "Application withdrawn", detail: "You ended this application. You can continue exploring other suitable roles." },
};

export const applicationJourney = (status = "Applied") => {
  const normalizedStatus = APPLICATION_STAGES.includes(status) || ["Not Selected", "Withdrawn"].includes(status) ? status : "Applied";
  const closed = ["Not Selected", "Withdrawn"].includes(normalizedStatus);
  const stageIndex = closed ? -1 : APPLICATION_STAGES.indexOf(normalizedStatus);
  return {
    status: normalizedStatus,
    closed,
    stageIndex,
    progress: closed ? 0 : Math.round(((stageIndex + 1) / APPLICATION_STAGES.length) * 100),
    nextAction: NEXT_ACTIONS[normalizedStatus],
  };
};
