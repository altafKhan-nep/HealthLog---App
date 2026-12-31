import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import mongoose from "mongoose";
import jwt from "jsonwebtoken";

const TEST_URI = process.env.TEST_MONGODB_URI || "mongodb://127.0.0.1:27017/healthlog_test";
const testDbName = new URL(TEST_URI).pathname.replace(/^\//, "").split("?")[0];
if (!testDbName.endsWith("_test")) {
  throw new Error("TEST_MONGODB_URI must point to a database whose name ends with _test");
}

process.env.NODE_ENV = "test";
process.env.MONGODB_URI = TEST_URI;
process.env.JWT_SECRET = "integration-test-secret-that-is-at-least-32-chars";
process.env.PUBLIC_BASE_URL = "http://localhost:4000";
process.env.CORS_ORIGINS = "http://localhost:4000,http://allowed.example";

interface TestResponse {
  status: number;
  headers: Headers;
  data: any;
  text: string;
}

interface TestUser {
  token: string;
  id: string;
  email: string;
}

async function request(
  path: string,
  options: { method?: string; token?: string; body?: unknown; rawBody?: string; headers?: Record<string, string> } = {}
): Promise<TestResponse> {
  const headers: Record<string, string> = { ...(options.headers || {}) };
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  let body: string | undefined;
  if (options.rawBody !== undefined) {
    body = options.rawBody;
    headers["Content-Type"] = headers["Content-Type"] || "application/json";
  } else if (options.body !== undefined) {
    body = JSON.stringify(options.body);
    headers["Content-Type"] = "application/json";
  }
  const res = await fetch(`${baseUrl}${path}`, { method: options.method || "GET", headers, body });
  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  return { status: res.status, headers: res.headers, data, text };
}

let server: Server;
let baseUrl = "";
let owner: TestUser;
let member: TestUser;
let stranger: TestUser;
let hospitalId = "";
let emptyHospitalId = "";
let visit1Id = "";
let visit2Id = "";

async function signup(name: string, email: string, password = "Password123!"): Promise<TestUser> {
  const res = await request("/api/auth/signup", { method: "POST", body: { name, email, password } });
  assert.equal(res.status, 201, `signup failed: ${res.text}`);
  assert.equal(typeof res.data.token, "string");
  assert.equal(res.data.user.email, email.trim().toLowerCase());
  return { token: res.data.token, id: String(res.data.user.id), email: res.data.user.email };
}

describe("HealthLog API", () => {
  before(async () => {
    const { default: app } = await import("../src/app");
    await mongoose.connect(TEST_URI, { serverSelectionTimeoutMS: 5000 });
    await mongoose.connection.dropDatabase();
    await new Promise<void>((resolve, reject) => {
      server = app.listen(0, "127.0.0.1", () => resolve());
      server.on("error", reject);
    });
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Test server did not bind to a TCP port");
    baseUrl = `http://127.0.0.1:${address.port}`;

    owner = await signup("  Alice   Owner  ", " Owner@Example.com ");
    member = await signup("Bob Member", "bob@example.com");
    stranger = await signup("Carol Stranger", "carol@example.com");
  });

  after(async () => {
    if (server) {
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    }
    if (mongoose.connection.readyState !== 0) {
      await mongoose.connection.dropDatabase();
      await mongoose.disconnect();
    }
  });

  it("serves health, security headers, CORS allowlist, and JSON errors", async () => {
    const health = await request("/health");
    assert.equal(health.status, 200);
    assert.deepEqual(health.data, { status: "ok" });
    assert.match(health.headers.get("content-security-policy") || "", /default-src 'self'/);
    assert.match(health.headers.get("content-security-policy") || "", /script-src 'self'/);
    assert.equal(health.headers.get("x-content-type-options"), "nosniff");
    assert.equal(health.headers.get("x-powered-by"), null);

    const allowedCors = await request("/health", { headers: { Origin: "http://allowed.example" } });
    assert.equal(allowedCors.headers.get("access-control-allow-origin"), "http://allowed.example");

    const blockedCors = await request("/health", { headers: { Origin: "https://evil.example" } });
    assert.equal(blockedCors.headers.get("access-control-allow-origin"), null);

    const notFound = await request("/api/does-not-exist");
    assert.equal(notFound.status, 404);
    assert.equal(typeof notFound.data.error, "string");

    const malformed = await request("/api/hospitals", {
      method: "POST",
      token: owner.token,
      rawBody: "{",
    });
    assert.equal(malformed.status, 400);
    assert.equal(malformed.data.error, "Invalid JSON body");
  });

  it("validates auth input, normalizes email, hashes passwords, and rejects duplicate accounts", async () => {
    const invalidEmail = await request("/api/auth/signup", {
      method: "POST",
      body: { name: "Bad Email", email: "not-an-email", password: "Password123!" },
    });
    assert.equal(invalidEmail.status, 400);

    const shortPassword = await request("/api/auth/signup", {
      method: "POST",
      body: { name: "Short Pass", email: "short@example.com", password: "short" },
    });
    assert.equal(shortPassword.status, 400);

    const duplicate = await request("/api/auth/signup", {
      method: "POST",
      body: { name: "Other Alice", email: " OWNER@example.com ", password: "Password123!" },
    });
    assert.equal(duplicate.status, 409);

    const wrongPassword = await request("/api/auth/login", {
      method: "POST",
      body: { email: "owner@example.com", password: "WrongPassword1!" },
    });
    assert.equal(wrongPassword.status, 401);

    const login = await request("/api/auth/login", {
      method: "POST",
      body: { email: " OWNER@EXAMPLE.COM ", password: "Password123!" },
    });
    assert.equal(login.status, 200);
    assert.equal(login.data.user.email, "owner@example.com");
    assert.equal(login.data.user.name, "Alice Owner");
    assert.equal(typeof login.data.token, "string");
    assert.equal(login.data.user.passwordHash, undefined);

    const profile = await request("/api/user/profile", { token: owner.token });
    assert.equal(profile.status, 200);
    assert.equal(profile.data.email, "owner@example.com");
    assert.equal(profile.data.passwordHash, undefined);
  });

  it("rejects missing and malformed bearer tokens", async () => {
    const missing = await request("/api/hospitals");
    assert.equal(missing.status, 401);
    const malformed = await request("/api/hospitals", { token: "not-a-jwt" });
    assert.equal(malformed.status, 401);
  });

  it("enforces hospital ownership, validation, duplicate checks, and delete protection", async () => {
    const created = await request("/api/hospitals", {
      method: "POST",
      token: owner.token,
      body: { name: "  City   Clinic ", location: "Kathmandu", type: "clinic" },
    });
    assert.equal(created.status, 201);
    assert.equal(created.data.name, "City Clinic");
    hospitalId = created.data._id;

    const second = await request("/api/hospitals", {
      method: "POST",
      token: owner.token,
      body: { name: "Temporary Hospital", location: "Lalitpur", type: "hospital" },
    });
    assert.equal(second.status, 201);
    emptyHospitalId = second.data._id;

    const duplicate = await request("/api/hospitals", {
      method: "POST",
      token: owner.token,
      body: { name: " city clinic ", type: "hospital" },
    });
    assert.equal(duplicate.status, 409);

    const invalidType = await request("/api/hospitals", {
      method: "POST",
      token: owner.token,
      body: { name: "Bad Type", type: "pharmacy" },
    });
    assert.equal(invalidType.status, 400);

    const longName = await request("/api/hospitals", {
      method: "POST",
      token: owner.token,
      body: { name: "x".repeat(151) },
    });
    assert.equal(longName.status, 400);

    for (const method of ["GET", "PUT", "DELETE"]) {
      const path = method === "GET" ? `/api/hospitals/${hospitalId}` : `/api/hospitals/${hospitalId}`;
      const denied = await request(path, {
        method,
        token: member.token,
        body: method === "PUT" ? { name: "Hijacked" } : undefined,
      });
      assert.equal(denied.status, 404, `${method} should hide another user's hospital`);
    }
    assert.equal((await request(`/api/hospitals/${hospitalId}/visits`, { token: member.token })).status, 404);
    assert.equal((await request(`/api/hospitals/${hospitalId}/doctors`, { token: member.token })).status, 404);

    const deletedEmpty = await request(`/api/hospitals/${emptyHospitalId}`, {
      method: "DELETE",
      token: owner.token,
    });
    assert.equal(deletedEmpty.status, 200);
  });

  it("validates visits, blocks cross-user writes, and recomputes hospital stats", async () => {
    const missingDate = await request("/api/visits", {
      method: "POST",
      token: owner.token,
      body: { hospitalId, doctorName: "Dr. A" },
    });
    assert.equal(missingDate.status, 400);

    const badTag = await request("/api/visits", {
      method: "POST",
      token: owner.token,
      body: { hospitalId, visitDate: "2026-01-15T12:00:00.000Z", tag: "invalid" },
    });
    assert.equal(badTag.status, 400);

    const foreignHospital = await request("/api/visits", {
      method: "POST",
      token: member.token,
      body: { hospitalId, visitDate: "2026-01-15T12:00:00.000Z" },
    });
    assert.equal(foreignHospital.status, 404);

    const first = await request("/api/visits", {
      method: "POST",
      token: owner.token,
      body: {
        hospitalId,
        visitDate: "2026-01-15T12:00:00.000Z",
        doctorName: "Dr. First",
        tag: "lab_test",
        reason: "Annual checkup",
      },
    });
    assert.equal(first.status, 201);
    visit1Id = first.data._id;

    const second = await request("/api/visits", {
      method: "POST",
      token: owner.token,
      body: {
        hospitalId,
        visitDate: "2026-02-15T12:00:00.000Z",
        doctorName: "Dr. Second",
        tag: "consultation",
      },
    });
    assert.equal(second.status, 201);
    visit2Id = second.data._id;

    const hospital = await request(`/api/hospitals/${hospitalId}`, { token: owner.token });
    assert.equal(hospital.data.visitCount, 2);
    assert.ok(new Date(hospital.data.firstVisitDate) <= new Date(hospital.data.lastVisitDate));

    const blockedDelete = await request(`/api/hospitals/${hospitalId}`, {
      method: "DELETE",
      token: owner.token,
    });
    assert.equal(blockedDelete.status, 409);

    assert.equal((await request(`/api/visits/${visit1Id}`, { token: member.token })).status, 404);
    assert.equal(
      (await request(`/api/visits/${visit1Id}`, { method: "PUT", token: member.token, body: { doctorName: "Evil" } }))
        .status,
      404
    );
    assert.equal((await request(`/api/visits/${visit1Id}`, { method: "DELETE", token: member.token })).status, 404);

    const batchDenied = await request(`/api/visits/${visit1Id}/attachments/batch`, {
      method: "POST",
      token: member.token,
      body: { files: [{ imageBase64: "aGVsbG8=", mimeType: "text/plain" }] },
    });
    assert.equal(batchDenied.status, 404);

    const batchBadType = await request(`/api/visits/${visit1Id}/attachments/batch`, {
      method: "POST",
      token: owner.token,
      body: { files: [{ imageBase64: "aGVsbG8=", mimeType: "text/plain" }] },
    });
    assert.equal(batchBadType.status, 400);

    const updated = await request(`/api/visits/${visit1Id}`, {
      method: "PUT",
      token: owner.token,
      body: { doctorName: "Dr. Updated", tag: "lab_test" },
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.data.doctorName, "Dr. Updated");

    const invalidUpdate = await request(`/api/visits/${visit1Id}`, {
      method: "PUT",
      token: owner.token,
      body: { visitDate: "not-a-date" },
    });
    assert.equal(invalidUpdate.status, 400);

    const ownerVisits = await request("/api/visits", { token: owner.token });
    assert.equal(ownerVisits.status, 200);
    assert.equal(ownerVisits.data.length, 2);
    const memberVisits = await request("/api/visits", { token: member.token });
    assert.equal(memberVisits.status, 200);
    assert.equal(memberVisits.data.length, 0);

    const badFilter = await request("/api/visits?from=not-a-date", { token: owner.token });
    assert.equal(badFilter.status, 400);
  });

  it("requires approval for care-circle access, grants mutual read-only access, and revokes both directions", async () => {
    assert.equal((await request(`/api/visits/${visit1Id}`, { token: member.token })).status, 404);

    const generated = await request("/api/care-circle/generate-code", {
      method: "POST",
      token: owner.token,
      body: { expiresInDays: 7 },
    });
    assert.equal(generated.status, 201);
    assert.match(generated.data.code, /^HL-[A-Z2-9]{8}$/);
    assert.equal(generated.data.shareUrl, `http://localhost:4000/share/circle/${generated.data.code}`);

    const badCode = await request("/api/care-circle/join", {
      method: "POST",
      token: member.token,
      body: { code: "INVALID" },
    });
    assert.equal(badCode.status, 400);

    const joined = await request("/api/care-circle/join", {
      method: "POST",
      token: member.token,
      body: { code: generated.data.code.toLowerCase(), role: "Brother" },
    });
    assert.equal(joined.status, 200);

    const pending = await request("/api/care-circle/requests", { token: owner.token });
    assert.equal(pending.status, 200);
    const req = pending.data.find((r: any) => String(r.requesterId?._id || r.requesterId) === member.id);
    assert.ok(req, "join request should appear for the owner");
    const requestId = req._id;

    const strangerApprove = await request(`/api/care-circle/requests/${requestId}/approve`, {
      method: "POST",
      token: stranger.token,
    });
    assert.equal(strangerApprove.status, 403);

    assert.equal((await request(`/api/visits/${visit1Id}`, { token: member.token })).status, 404);

    const approved = await request(`/api/care-circle/requests/${requestId}/approve`, {
      method: "POST",
      token: owner.token,
    });
    assert.equal(approved.status, 200);

    const alreadyHandled = await request(`/api/care-circle/requests/${requestId}/approve`, {
      method: "POST",
      token: owner.token,
    });
    assert.equal(alreadyHandled.status, 400);

    assert.equal((await request(`/api/visits/${visit1Id}`, { token: member.token })).status, 200);
    const memberView = await request(`/api/care-circle/${owner.id}/timeline`, { token: member.token });
    assert.equal(memberView.status, 200);
    assert.equal(memberView.data.length, 2);
    const ownerView = await request(`/api/care-circle/${member.id}/timeline`, { token: owner.token });
    assert.equal(ownerView.status, 200);
    assert.ok(Array.isArray(ownerView.data));
    assert.equal((await request(`/api/care-circle/${owner.id}/timeline`, { token: stranger.token })).status, 403);

    assert.equal(
      (await request(`/api/visits/${visit1Id}`, { method: "PUT", token: member.token, body: { doctorName: "X" } }))
        .status,
      404
    );
    assert.equal((await request(`/api/visits/${visit1Id}`, { method: "DELETE", token: member.token })).status, 404);

    const removed = await request(`/api/care-circle/${member.id}`, { method: "DELETE", token: owner.token });
    assert.equal(removed.status, 200);
    assert.equal((await request(`/api/visits/${visit1Id}`, { token: member.token })).status, 404);
    assert.equal((await request(`/api/care-circle/${owner.id}/timeline`, { token: member.token })).status, 403);
    assert.equal((await request(`/api/care-circle/${member.id}/timeline`, { token: owner.token })).status, 403);
  });

  it("validates share scopes and enforces one-time consumption for visit links", async () => {
    const visitLink = await request("/api/share-links/visit", {
      method: "POST",
      token: owner.token,
      body: { visitId: visit1Id, expiresInMinutes: 60 },
    });
    assert.equal(visitLink.status, 201);
    assert.equal(visitLink.data.shareUrl, `http://localhost:4000/share/report/${visitLink.data.token}`);
    assert.equal(visitLink.data.expiresInMinutes, 60);

    const publicFirst = await request(`/api/share-links/public/${visitLink.data.token}`);
    assert.equal(publicFirst.status, 200);
    assert.equal(publicFirst.data.ownerName, "Alice Owner");
    assert.equal(publicFirst.data.oneTimeUse, true);
    assert.equal(publicFirst.headers.get("cache-control"), "no-store");
    assert.equal(publicFirst.data.visits.length, 1);
    assert.equal(publicFirst.data.visits[0]._id, visit1Id);
    assert.equal(publicFirst.data.visits[0].userId, undefined);
    assert.equal(publicFirst.data.visits[0].entryMethod, undefined);

    const publicSecond = await request(`/api/share-links/public/${visitLink.data.token}`);
    assert.equal(publicSecond.status, 410);

    const htmlLink = await request("/api/share-links/visit", {
      method: "POST",
      token: owner.token,
      body: { visitId: visit1Id, expiresInMinutes: 45 },
    });
    assert.equal(htmlLink.status, 201);
    const htmlFirst = await request(`/share/report/${htmlLink.data.token}`);
    assert.equal(htmlFirst.status, 200);
    assert.match(htmlFirst.headers.get("content-type") || "", /text\/html/);
    assert.match(htmlFirst.text, /City Clinic/);
    assert.match(htmlFirst.text, /Open in HealthLog app/);
    assert.doesNotMatch(htmlFirst.text, /<script/i);
    assert.match(htmlFirst.headers.get("content-security-policy") || "", /script-src 'self'/);
    assert.equal((await request(`/share/report/${htmlLink.data.token}`)).status, 410);
    assert.equal((await request(`/api/share-links/public/${htmlLink.data.token}`)).status, 410);

    const invalidScope = await request("/api/share-links", {
      method: "POST",
      token: owner.token,
      body: { scope: "bogus" },
    });
    assert.equal(invalidScope.status, 400);

    const reversedRange = await request("/api/share-links", {
      method: "POST",
      token: owner.token,
      body: { scope: "dateRange", scopeParams: { from: "2026-03-01", to: "2026-02-01" } },
    });
    assert.equal(reversedRange.status, 400);

    const invalidLastN = await request("/api/share-links", {
      method: "POST",
      token: owner.token,
      body: { scope: "lastNVisits", scopeParams: { lastN: 0 } },
    });
    assert.equal(invalidLastN.status, 400);

    const foreignVisitLink = await request("/api/share-links", {
      method: "POST",
      token: member.token,
      body: { scope: "singleVisit", scopeParams: { visitId: visit1Id } },
    });
    assert.equal(foreignVisitLink.status, 404);

    const otherHospital = await request("/api/hospitals", {
      method: "POST",
      token: owner.token,
      body: { name: "Share Clinic", location: "Pokhara", type: "clinic" },
    });
    assert.equal(otherHospital.status, 201);
    const otherVisit = await request("/api/visits", {
      method: "POST",
      token: owner.token,
      body: { hospitalId: otherHospital.data._id, visitDate: "2026-04-20T12:00:00.000Z", doctorName: "Dr. Other" },
    });
    assert.equal(otherVisit.status, 201);
    const filteredLastN = await request("/api/share-links", {
      method: "POST",
      token: owner.token,
      body: {
        scope: "lastNVisits",
        scopeParams: { lastN: 5, hospitalId: otherHospital.data._id },
        expiresInDays: 1,
      },
    });
    assert.equal(filteredLastN.status, 201);
    const filteredPublic = await request(`/api/share-links/public/${filteredLastN.data.token}`);
    assert.equal(filteredPublic.status, 200);
    assert.equal(filteredPublic.data.visits.length, 1);
    assert.equal(filteredPublic.data.visits[0]._id, otherVisit.data._id);
    const filteredHtml = await request(`/share/report/${filteredLastN.data.token}`);
    assert.equal(filteredHtml.status, 200);
    assert.match(filteredHtml.text, /Share Clinic/);
    assert.doesNotMatch(filteredHtml.text, /City Clinic/);

    const rangeLink = await request("/api/share-links", {
      method: "POST",
      token: owner.token,
      body: {
        scope: "dateRange",
        scopeParams: { from: "2026-02-01", to: "2026-03-01" },
        expiresInDays: 2,
      },
    });
    assert.equal(rangeLink.status, 201);
    const rangePublic = await request(`/api/share-links/public/${rangeLink.data.token}`);
    assert.equal(rangePublic.status, 200);
    assert.equal(rangePublic.data.oneTimeUse, false);
    assert.equal(rangePublic.data.visits.length, 1);
    assert.equal(rangePublic.data.visits[0]._id, visit2Id);
    const rangePublicAgain = await request(`/api/share-links/public/${rangeLink.data.token}`);
    assert.equal(rangePublicAgain.status, 200);
    assert.equal(rangePublicAgain.data.visits.length, 1);

    const foreignRevoke = await request(`/api/share-links/${rangeLink.data._id}`, {
      method: "DELETE",
      token: member.token,
    });
    assert.equal(foreignRevoke.status, 404);
    const revoked = await request(`/api/share-links/${rangeLink.data._id}`, {
      method: "DELETE",
      token: owner.token,
    });
    assert.equal(revoked.status, 200);
    assert.equal((await request(`/api/share-links/public/${rangeLink.data.token}`)).status, 404);
  });

  it("escapes untrusted report fields in server-rendered share HTML", async () => {
    const payload = {
      extractedFields: {
        diagnosis: "<svg onload=alert(1)>",
        medication: "<iframe src=javascript:alert(1)></iframe>",
        plainLanguageSummary: "Summary <script>alert('xss')</script>\n• Bullet <img src=x onerror=alert(1)>",
        testResults: [
          { testName: "<b>Glucose</b>", value: 150, unit: "<i>mg/dL</i>", referenceRange: "70-100" },
        ],
      },
    };
    await mongoose.connection
      .collection("visits")
      .updateOne({ _id: new mongoose.Types.ObjectId(visit1Id) }, { $set: payload });

    const link = await request("/api/share-links", {
      method: "POST",
      token: owner.token,
      body: { scope: "all", expiresInDays: 1 },
    });
    assert.equal(link.status, 201);
    const page = await request(`/share/report/${link.data.token}`);
    assert.equal(page.status, 200);
    assert.doesNotMatch(page.text, /<script/i);
    assert.doesNotMatch(page.text, /<iframe/i);
    assert.doesNotMatch(page.text, /<svg onload/i);
    assert.doesNotMatch(page.text, /<img src=x/i);
    assert.match(page.text, /&lt;script&gt;alert\(&#39;xss&#39;\)&lt;\/script&gt;/);
    assert.match(page.text, /&lt;svg onload=alert\(1\)&gt;/);
    assert.match(page.text, /healthlog:\/\/share\/report\/[a-f0-9]+/);
  });

  it("normalizes and classifies trend data per user", async () => {
    const firstFields = {
      extractedFields: {
        diagnosis: null,
        medication: null,
        plainLanguageSummary: "Legacy summary",
        testResults: [
          { testName: "SGOT / AST", value: 60, unit: "U/L", referenceRange: "10-40" },
          { testName: "Fasting Blood Sugar", value: 126, unit: "mg/dL", referenceRange: "70-100" },
        ],
      },
      status: "ready",
    };
    const secondFields = {
      extractedFields: {
        diagnosis: null,
        medication: null,
        plainLanguageSummary: "Latest summary",
        testResults: [{ testName: "AST", value: 24, unit: "U/L", referenceRange: "10-40" }],
      },
      status: "ready",
    };
    const visits = mongoose.connection.collection("visits");
    await visits.updateOne({ _id: new mongoose.Types.ObjectId(visit1Id) }, { $set: firstFields });
    await visits.updateOne({ _id: new mongoose.Types.ObjectId(visit2Id) }, { $set: secondFields });

    const summary = await request("/api/trends/summary", { token: owner.token });
    assert.equal(summary.status, 200);
    const ast = summary.data.find((s: any) => s.testName === "ast");
    assert.ok(ast, "SGOT / AST and AST should merge into one normalized trend");
    assert.equal(ast.value, 24);
    assert.equal(ast.statusType, "normal");
    assert.equal(ast.readingCount, 2);
    assert.deepEqual(ast.sparklineData, [60, 24]);

    const sugar = summary.data.find((s: any) => s.testName === "fasting blood sugar");
    assert.ok(sugar);
    assert.equal(sugar.value, 126);
    assert.equal(sugar.statusType, "high");

    const series = await request("/api/trends/AST", { token: owner.token });
    assert.equal(series.status, 200);
    assert.equal(series.data.length, 2);
    assert.equal(series.data[0].value, 60);
    assert.equal(series.data[1].value, 24);

    const memberSummary = await request("/api/trends/summary", { token: member.token });
    assert.equal(memberSummary.status, 200);
    assert.deepEqual(memberSummary.data, []);
  });

  it("validates profile updates and profile-picture input before upload", async () => {
    const invalidBlood = await request("/api/user/profile", {
      method: "PUT",
      token: owner.token,
      body: { bloodType: "Z+" },
    });
    assert.equal(invalidBlood.status, 400);

    const futureBirthDate = await request("/api/user/profile", {
      method: "PUT",
      token: owner.token,
      body: { dateOfBirth: "2999-01-01" },
    });
    assert.equal(futureBirthDate.status, 400);

    const badContact = await request("/api/user/profile", {
      method: "PUT",
      token: owner.token,
      body: { emergencyContact: [] },
    });
    assert.equal(badContact.status, 400);

    const updated = await request("/api/user/profile", {
      method: "PUT",
      token: owner.token,
      body: {
        name: "  Alice   Owner ",
        bloodType: "O+",
        gender: "Female",
        dateOfBirth: "1995-06-15",
        emergencyContact: { name: "Bob", phone: "+977-9800000000", relationship: "Brother" },
      },
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.data.name, "Alice Owner");
    assert.equal(updated.data.bloodType, "O+");
    assert.equal(updated.data.emergencyContact.relationship, "Brother");
    assert.equal(updated.data.passwordHash, undefined);

    const missingPicture = await request("/api/user/profile/picture", {
      method: "POST",
      token: owner.token,
      body: {},
    });
    assert.equal(missingPicture.status, 400);

    const unsupportedPicture = await request("/api/user/profile/picture", {
      method: "POST",
      token: owner.token,
      body: { imageBase64: "aGVsbG8=", mimeType: "text/plain" },
    });
    assert.equal(unsupportedPicture.status, 400);
  });

  it("rejects expired or foreign-signed tokens and marks API responses no-store", async () => {
    const expired = jwt.sign({ sub: owner.id }, process.env.JWT_SECRET!, {
      algorithm: "HS256",
      expiresIn: -10,
    });
    const expiredRes = await request("/api/visits", { token: expired });
    assert.equal(expiredRes.status, 401);

    const foreignSecret = "foreign-secret-that-is-at-least-32-characters";
    const foreign = jwt.sign({ sub: owner.id }, foreignSecret, {
      algorithm: "HS256",
      expiresIn: "1h",
    });
    const foreignRes = await request("/api/visits", { token: foreign });
    assert.equal(foreignRes.status, 401);

    const ok = await request("/api/visits", { token: owner.token });
    assert.equal(ok.status, 200);
    assert.equal(ok.headers.get("cache-control"), "no-store");
  });

  it("rate-limits repeated failed login attempts per client IP", async () => {
    const clientIp = "203.0.113.77";
    let lastStatus = 0;
    for (let i = 0; i < 11; i++) {
      const res = await request("/api/auth/login", {
        method: "POST",
        headers: { "X-Forwarded-For": clientIp },
        body: { email: "nobody@example.com", password: "WrongPassword1!" },
      });
      lastStatus = res.status;
      if (i < 10) assert.equal(res.status, 401, `attempt ${i + 1} should be unauthorized`);
    }
    assert.equal(lastStatus, 429);
  });

  it("revokes all existing tokens on logout and lets the user sign in again", async () => {
    const headers = { "X-Forwarded-For": "198.51.100.10" };
    const signupRes = await request("/api/auth/signup", {
      method: "POST",
      headers,
      body: { name: "Session User", email: "session@example.com", password: "Password123!" },
    });
    assert.equal(signupRes.status, 201);
    const firstToken = signupRes.data.token as string;

    assert.equal((await request("/api/visits", { token: firstToken, headers })).status, 200);

    const logout = await request("/api/auth/logout", { method: "POST", token: firstToken, headers });
    assert.equal(logout.status, 200);

    const revoked = await request("/api/visits", { token: firstToken, headers });
    assert.equal(revoked.status, 401);
    assert.match(revoked.data.error, /revoked/i);

    const login = await request("/api/auth/login", {
      method: "POST",
      headers,
      body: { email: "session@example.com", password: "Password123!" },
    });
    assert.equal(login.status, 200);
    assert.equal((await request("/api/visits", { token: login.data.token, headers })).status, 200);
    assert.equal((await request("/api/visits", { token: firstToken, headers })).status, 401);
  });

  it("exports all user data and permanently deletes the account with password confirmation", async () => {
    const headers = { "X-Forwarded-For": "198.51.100.11" };
    const signupRes = await request("/api/auth/signup", {
      method: "POST",
      headers,
      body: { name: "Export User", email: "export@example.com", password: "Password123!" },
    });
    assert.equal(signupRes.status, 201);
    const token = signupRes.data.token as string;
    const userId = String(signupRes.data.user.id);

    const hospital = await request("/api/hospitals", {
      method: "POST",
      token,
      headers,
      body: { name: "Export Clinic", location: "Kathmandu", type: "clinic" },
    });
    assert.equal(hospital.status, 201);
    const visit = await request("/api/visits", {
      method: "POST",
      token,
      headers,
      body: {
        hospitalId: hospital.data._id,
        visitDate: "2026-05-10T12:00:00.000Z",
        doctorName: "Dr. Export",
      },
    });
    assert.equal(visit.status, 201);

    const exported = await request("/api/user/export", { token, headers });
    assert.equal(exported.status, 200);
    assert.match(exported.headers.get("content-disposition") || "", /attachment; filename="healthlog-export-/);
    assert.equal(exported.data.formatVersion, 1);
    assert.equal(exported.data.profile.email, "export@example.com");
    assert.equal(exported.data.profile.passwordHash, undefined);
    assert.equal(exported.data.profile.password, undefined);
    assert.equal(exported.data.visits.length, 1);
    assert.equal(exported.data.hospitals.length, 1);
    assert.ok(Array.isArray(exported.data.activity));
    assert.ok(exported.data.activity.some((entry: any) => entry.action === "auth.signup"));

    const noPassword = await request("/api/user/account", { method: "DELETE", token, headers, body: {} });
    assert.equal(noPassword.status, 400);

    const wrongPassword = await request("/api/user/account", {
      method: "DELETE",
      token,
      headers,
      body: { password: "WrongPassword1!" },
    });
    assert.equal(wrongPassword.status, 401);

    const deleted = await request("/api/user/account", {
      method: "DELETE",
      token,
      headers,
      body: { password: "Password123!" },
    });
    assert.equal(deleted.status, 200);

    assert.equal((await request("/api/user/profile", { token, headers })).status, 401);
    const loginAfterDelete = await request("/api/auth/login", {
      method: "POST",
      headers,
      body: { email: "export@example.com", password: "Password123!" },
    });
    assert.equal(loginAfterDelete.status, 401);

    const userObjectId = new mongoose.Types.ObjectId(userId);
    const counts = await Promise.all([
      mongoose.connection.collection("users").countDocuments({ _id: userObjectId }),
      mongoose.connection.collection("visits").countDocuments({ userId: userObjectId }),
      mongoose.connection.collection("hospitals").countDocuments({ userId: userObjectId }),
      mongoose.connection.collection("auditlogs").countDocuments({ userId: userObjectId }),
    ]);
    assert.deepEqual(counts, [0, 0, 0, 0]);
  });
});
