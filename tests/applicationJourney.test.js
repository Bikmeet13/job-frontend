import { test } from "node:test";
import assert from "node:assert/strict";
import { APPLICATION_STAGES, applicationJourney } from "../src/utils/applicationJourney.js";

test("application journey advances through interview completion", () => {
  const interview = applicationJourney("Interview Completed");
  assert.equal(interview.stageIndex, 4);
  assert.equal(interview.progress, 83);
  assert.match(interview.nextAction.detail, /deciding next steps/i);
  assert.equal(APPLICATION_STAGES.at(-1), "Selected");
});

test("application journey gives clear terminal guidance", () => {
  assert.equal(applicationJourney("Not Selected").closed, true);
  assert.match(applicationJourney("Withdrawn").nextAction.detail, /other suitable roles/i);
});

test("application journey safely defaults unknown legacy statuses", () => {
  assert.equal(applicationJourney("Pending").status, "Applied");
  assert.equal(applicationJourney().stageIndex, 0);
});
