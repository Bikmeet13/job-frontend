import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const server = readFileSync(new URL("../backend/server.js", import.meta.url), "utf8");

test("candidate provisioning is restricted to authenticated super admins", () => {
  assert.match(server, /app\.post\("\/api\/superadmin\/candidates", verifyToken, isSuperAdmin/);
});

test("super-admin candidate creation bypasses OTP without weakening public signup", () => {
  assert.match(server, /Candidate account created without OTP verification/);
  assert.match(server, /INSERT INTO users \(username,email,password,role,is_approved,bio,skills,education,experience,projects\)/);
  assert.match(server, /crypto\.randomBytes\(12\)/);
  assert.match(server, /superadmin_candidate_provisioning/);
  assert.match(server, /app\.post\("\/api\/verify-email-otp"/);
});
