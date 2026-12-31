# HealthLog — Production Audit & Readiness Report

**Date:** 2026-12-31 (final update; original audit 2026-12-27)  
**Repository:** `HealthLog---App`  
**Scope:** `apps/api`, `apps/mobile`, `docs`, `.github/workflows`, local runtime verification  
**Method:** Manual code review, targeted penetration-style checks, integration tests, typecheck/lint/build, bundle export, seed and live API checks.

> This report describes the repository as verified on the date above. It is an engineering assessment, not a legal/HIPAA/GDPR certification. The earlier `Security-Audit-Report.md` remains as a historical baseline; this document is the current readiness reference.

---

## 1. Executive Summary & Readiness Score

**Verdict:** Strong feature-complete pilot / release-candidate codebase with materially improved security, correctness, testability, and CI. **Not yet production-certified for real patient data** because external integrations were verified only with placeholder credentials, infrastructure controls are not configured, and several account-lifecycle, compliance, observability, and native QA gaps remain.

| Area | Weight | Score | Summary |
|---|---:|---:|---|
| Functionality & feature completeness | 15% | 85 | Auth, profiles, hospitals, visits/uploads, trends, care circle, share links/pages implemented. |
| Security & privacy | 20% | 88 | Strong ownership checks, validation, escaping, rate limiting, hashed credentials, no-store API, logout token revocation (`tokenVersion`), persistent audit trail (sensitive actions, metadata only), and password-confirmed data export/deletion. API production dependencies have 0 known advisories. Gaps: distributed limits, malware scanning, private/signed uploads, external AI data handling. |
| Correctness & data integrity | 15% | 84 | Ownership and share/care-circle semantics corrected; hospital stats recomputed; deprecated Mongoose update options migrated; report processing version-guarded against stale writes/deletions with retries, bounded concurrency, startup recovery, and PDF/raw-aware Cloudinary deletion. Batch uploads still converge on last completed file. |
| Architecture & code quality | 10% | 82 | Clear API separation and importable Express app; validation/config/error/audit utilities centralized; report pipeline extracted into a dedicated processing/queue module. Some controller and share-query duplication remains. |
| Performance & scalability | 10% | 68 | Indexed visit queries and bounded share limits; report jobs use a bounded-concurrency queue with backoff. In-memory rate limits/queue, unbounded trend aggregations, base64/50 MB body handling, and single-process jobs still limit horizontal scale. |
| Mobile UI/UX & accessibility | 10% | 80 | Safe-area handling, read-only care-circle view, guarded mutations, accessibility labels/states improved, and Data & Privacy (export + password-confirmed account deletion) UI added. No native visual/E2E verification; some legacy UI patterns remain. |
| Testing & QA | 10% | 80 | 14 API integration tests plus 7 mobile utility unit tests pass and cover critical flows, token revocation, export/deletion, expired/foreign tokens, rate limiting, and trend parsing. Still no React Native component/navigation/E2E tests, limited background/upload coverage, no live external-service tests. |
| CI/CD & delivery | 5% | 88 | API typecheck/lint/build/test with MongoDB 7 service, mobile typecheck/lint/test, Node 20.19.0, `npm ci`, and critical-only production dependency audit gates. No deploy pipeline, mobile build/E2E job, or full SAST/secret scanning. |
| Documentation & operations | 5% | 80 | README, `.env.example` defaults, and this audit updated; audit records persisted. Older planning/design docs are historical; backups, monitoring, audit-log tooling, and runbooks still need operational completion. |
| **Overall readiness** | **100%** | **82/100** | **Pilot-ready with documented constraints; not production-certified.** |

**Automated/verification status at audit time:**

- API: `npm run typecheck`, `npm run lint`, `npm run build`, and `npm test` pass; **14/14** integration tests pass.
- API dependencies: `npm audit --omit=dev` reports **0 vulnerabilities** (full audit also 0 after upgrading ESLint plugins).
- Mobile: `npm run typecheck`, `npm run lint`, and `npm test` pass; **7/7** utility unit tests pass.
- Mobile dependencies: `npm audit --omit=dev` reduced from 45 advisories (2 critical, 23 high) to 16 (0 critical, 5 high, all transitive Expo SDK 54 pins).
- Mobile web export: `npx expo export --platform web --output-dir /tmp/healthlog-web-build` succeeds (React Navigation 7, Axios 1.23).
- Local runtime: `npm run seed` succeeds; live login, care-circle, hospital, and trends checks succeeded against `http://localhost:4000`.
- Not verified end to end: Cloudinary uploads, Groq OCR/summaries, native iOS/Android visual behavior (local credentials are placeholders).

### Final hardening pass (same-day follow-up)

- **API dependencies:** Express `4.19.2 → 4.22.3`, Mongoose `8.4.4 → 9.13.6` (MongoDB driver `7.9.1`), `@typescript-eslint` `7 → 8.77`. Fixed the one Mongoose 9 type error in hospital creation (typed `HospitalType`) and replaced all deprecated `{ new: true }` update options with `returnDocument: "after"`; no Mongoose deprecation warnings remain. API `npm audit` now reports 0 vulnerabilities.
- **Mobile dependencies:** Axios `1.7.9 → 1.23.0`, React Navigation `6 → 7` (`native` 7.5.5, `bottom-tabs` 7.24.0, `native-stack` 7.22.0), `@typescript-eslint` `7 → 8.77`. Web export, typecheck, and lint pass. Remaining mobile audit items are transitive dependencies pinned by Expo SDK 54; `npx expo install --check` reports all Expo-managed packages current.
- **Mobile tests:** Added `apps/mobile/tests/trends.test.ts` (7 tests for `parseReferenceRange`, `classifyValue`, `statusLabelFor`, including inclusive/exclusive bounds and invalid input) with `tsx --test`; added `npm test` and CI step.
- **API tests:** Added 2 tests (12 total) verifying expired tokens, foreign-signed tokens, `Cache-Control: no-store`, and per-IP auth rate limiting (`429` after 10 failed attempts).
- **CI:** Node pinned to `20.19.0` (required by Mongoose 9), `npm install` → `npm ci`, mobile test step added, and `npm audit --omit=dev --audit-level=critical` gate added for both apps.
- **Docs/env:** `.env.example` files no longer contain a developer's LAN IP; defaults are localhost with Android emulator guidance. README updated for Node 20.19+, new dependency majors, test commands, and dependency status.
- **Node requirement:** `apps/api/package.json` declares `engines.node >= 20.19.0`.

### Post-audit product hardening (2026-12-31)

- **Session revocation:** `User.tokenVersion` is embedded in each JWT (`ver`), checked on every authenticated request; `POST /api/auth/logout` increments it, invalidating all earlier tokens. Mobile sign-out calls the endpoint before clearing local storage.
- **Account lifecycle:** `GET /api/user/export` returns profile, care-circle members, owned hospitals, visits, share links, and activity audit log (no secrets). `DELETE /api/user/account` requires the current password, removes owned records and care-circle links, deletes Cloudinary assets (image/raw-aware), and writes an audit record. Profile screen adds Data & Privacy controls with password confirmation modal.
- **Audit trail:** `AuditLog` model plus non-blocking `recordAudit` helper records auth, profile, visit/attachment, share-link, care-circle, export, and account-deletion events with IP/user-agent and scalar-only metadata (never health content or secrets).
- **Report processing reliability:** pipeline extracted to `visits/processing.ts`; in-process queue with bounded concurrency (`REPORT_WORKER_CONCURRENCY`, default 2), 3 attempts with exponential backoff, stale-write protection via per-visit `processingVersion`, startup recovery for visits left `processing`, and PDF-safe Cloudinary deletion (`resource_type: "raw"`).
- **Tests:** added integration coverage for logout revocation/relogin, full export, password-confirmed account deletion, and database cleanup (14 total). API `npm audit` remains 0 vulnerabilities. Real Cloudinary/Groq credentials are present in the local ignored `.env`, but live upload/OCR verification and native device QA are still required before production.

---

## 2. Scope, Method & Baseline

Reviewed files:

- API routes/controllers/models for auth, user, hospitals, visits, trends, care circle, share links, and share HTML pages.
- API middleware/config/bootstrap/tests and seed/repair scripts.
- Mobile navigation, auth/theme contexts, API client, shared components, and all screens (onboarding, timeline, add-report flow, hospital, trends, care circle, visit detail, report viewer, shared report, profile).
- CI workflow, environment examples, README, and existing docs.

Verification performed:

- TypeScript typecheck and ESLint for both apps.
- API production build and integration tests against a dedicated `_test` MongoDB database.
- Mobile web production bundle.
- Seed execution and live API smoke checks.
- Manual review of authorization boundaries, share semantics, upload validation, background processing, and error/loading paths.

Limitations:

- No native simulator/device run was performed in this audit; safe-area behavior was code-reviewed and web-bundled.
- No external penetration-testing tools or dependency vulnerability scanner were run.
- Placeholder Cloudinary/Groq credentials prevented real upload/AI validation.

---

## 3. Architecture & Code Quality

### Strengths

- Clean split between a mobile Expo client and a REST/Express API, with MongoDB as the data layer.
- API startup was split into an importable `src/app.ts` and a validated `src/index.ts`; tests bind the app to an ephemeral port without starting a second listener.
- Centralized configuration (`src/config.ts`), validation helpers (`src/utils/validation.ts`), error handling (`src/middleware/errorHandler.ts`), and rate limiters (`src/middleware/rateLimit.ts`).
- Controller logic consistently uses Mongoose schemas/models and scoped queries (`userId` filters), reducing raw-query injection risk.
- Mobile has a shared API client, theme/token system, and reusable UI components.
- CI builds and tests the API and typechecks/lints the mobile app.

### Remaining maintainability concerns

- Share-access query logic is duplicated between the public JSON API (`shareLinks.controller.ts`) and server-rendered HTML (`sharePages.ts`); a shared helper would prevent scope drift. A missing `lastNVisits` hospital filter was found and fixed in the JSON API during this audit.
- Several controllers are long and combine validation, persistence, external calls, and aggregation. Extracting service functions would simplify unit testing.
- Background report processing uses an in-process bounded queue with retries, version guard, and startup recovery, but it is not a durable distributed queue: jobs live in API memory, there is no job status endpoint, and multi-instance deployments would need a shared queue/worker.
- Older documentation contains historical implementation snippets and planned phases that no longer match code; README now identifies current behavior and labels planning docs as historical.

---

## 4. Functional Audit & Bugs Corrected

### Critical/high-impact correctness fixes

- **Authorization/IDOR hardening:** care-circle timeline and visit access now require an approved relationship; mutations (update/delete/upload/attachment delete) remain owner-only and return `404` to other users. Share-link creation validates visit ownership; share links can be revoked only by their owner.
- **Care-circle lifecycle:** approval gives mutual read-only access; removal revokes both directions. Pending requests are owner-scoped and cannot be approved by unrelated users. Invite codes are generated with a CSPRNG.
- **Share-link correctness/security:** scopes (`all`, `lastNVisits`, `dateRange`, `singleVisit`) are validated server-side; one-time links are consumed with an atomic conditional update for both JSON and HTML paths; expired/used/invalid tokens return appropriate `404/410`; HTML pages escape all interpolated values and include diagnosis/medication.
- **Hospital/visit statistics:** seed and update/delete flows keep hospital visit counts and first/last visit dates consistent (including moving visits between hospitals); duplicate hospital names are rejected per user; hospitals with visits cannot be deleted.
- **Upload validation:** MIME allowlists, base64 validation, per-file 15 MB and batch 20-file caps, and ownership checks prevent arbitrary upload abuse. Profile pictures are validated with a 5 MB image cap.
- **Mobile read-only enforcement:** care-circle viewers see a read-only visit view; edit/share/delete/upload controls are hidden and guarded. Report viewer receives ownership-aware delete behavior.
- **Share scope bug (fixed in final pass):** JSON public share lookup for `lastNVisits` previously ignored the optional `hospitalId` filter while the HTML page honored it. The API now validates and applies the filter, and a regression test covers filtering plus HTML output.
- **Public response minimization & caching (fixed in final pass):** the public JSON share API now returns only fields needed to render shared reports (no internal `userId`, `entryMethod`, `cloudinaryPublicId`, or processing metadata) and sends `Cache-Control: no-store`; all `/api` responses are no-store.
- **Mobile logic fixes:** normalized profile data parsing, guarded save/delete/upload actions against double submits, safe date rendering, fixed stale membership counts, handled pending invite codes through auth with deep-link persistence, and corrected misleading care-circle copy plus unnecessary retry on self-view guard.
- **Bootstrap/testability:** replaced process-exiting DB connection behavior with propagated errors, validated port/JWT secret at startup, added an API test suite with a safe `_test` database guard, and added build/lint configs.

### Known functional/edge-case limitations

- Batch report uploads still process each file against the same visit and overwrite extracted fields; the final summary is whichever finishes last. Stale jobs are now blocked by `processingVersion` after newer uploads or attachment deletion, and failures retry 3 times with backoff before a friendly fallback summary is saved.
- Durable multi-instance job processing still depends on a shared queue/worker; recovery currently rescans `processing` visits at API startup.
- Share creation accepts any syntactically valid `hospitalId` for scoped links; results are still restricted to the owner's visits, so this is an empty-result UX issue rather than data exposure.
- Date-only `dateRange` upper bounds are parsed as midnight, so visits later on the end date can be excluded unless the caller supplies an end-of-day timestamp.
- Account export and password-confirmed deletion are implemented; email verification, password reset, and 2FA are not.

---

## 5. Security & Privacy Audit

### Implemented controls (verified by review/tests)

- bcrypt password hashing (cost 12); password hashes and sensitive fields excluded from API responses.
- JWT `HS256` with required ≥32-character secret; malformed tokens and invalid ObjectIds rejected.
- Helmet security headers; CSP for share pages restricts scripts to `'self'` with no inline JavaScript; HTML escaping and URL scheme allowlisting prevent XSS.
- CORS allowlist via `CORS_ORIGINS`; browser origins not in the list receive no allow header.
- Rate limiting: auth (10/15 min), public share (100/15 min), API (300/15 min).
- Input validation/normalization for auth, hospitals, visits, uploads, profile, share scopes, and care circle.
- Object-level authorization on hospitals, visits, attachments, care-circle timelines, and share links.
- Upload restrictions and owner checks; Cloudinary/Groq helpers fail clearly when unconfigured.
- Share tokens are 192-bit random hex; one-time links are atomically consumed; invalid token formats are rejected before DB lookup.
- Mobile auth token stored in Expo SecureStore (AsyncStorage fallback on web/storage errors).
- API and public share responses use `no-store` caching.

### Residual risks / required production actions

1. **External data processors:** report images/text are sent to Cloudinary and Groq. Production needs vendor risk review, data-processing agreements, user consent/notice, retention controls, and region/compliance assessment.
2. **Attachment privacy:** Cloudinary URLs are bearer-accessible to anyone possessing them; uploads are not malware-scanned. Use private/signed delivery where possible, malware scanning, and lifecycle/retention policies.
3. **Token lifecycle:** Logout revokes all tokens via `tokenVersion`, so compromised tokens are invalidated on logout. JWTs remain valid for 7 days absent logout; there is no refresh/rotation flow or per-device session management.
4. **Rate-limit durability:** limits use in-memory storage and are per process. Multi-instance deployments need a shared store (e.g., Redis) and proxy IP configuration.
5. **Share-link storage:** high-entropy tokens are stored as-is in MongoDB; anyone with DB read access can use active links until expiry/revocation. Consider hashing tokens at rest and adding per-token view limits.
6. **Account security:** no email verification, password reset, 2FA, breach-password checks, or login anomaly detection; signup returns `409` for existing emails (account enumeration trade-off).
7. **Logging hygiene:** controllers log raw error objects; review/redact before centralized logging to avoid health-data leakage into logs. A structured `AuditLog` trail now exists for sensitive actions, but it has no admin viewer, retention policy, or tamper-evidence.
8. **Transport/deployment:** must run behind TLS/reverse proxy; local defaults are HTTP. Ensure `JWT_SECRET` and vendor keys live in a secret manager and rotate if ever exposed.
9. **Compliance:** data export and account deletion endpoints/UI exist, but documented consent, retention, breach-notification, and vendor-agreement workflows are still needed before real patient deployment in most jurisdictions.

---

## 6. Performance & Scalability

### Strengths

- Visit queries have supporting indexes (`userId+visitDate`, `userId+hospitalId+visitDate`, `userId+status`); list endpoints support bounded limits (capped at 500), and share scopes enforce limits (up to 100 visits).
- Hospital stats are recomputed with aggregation rather than unbounded document loads.
- Public share access is rate-limited; responses minimized.

### Concerns

- Trend endpoints unwind `extractedFields.testResults` across all ready visits per user in memory with no pagination/window. Large histories increase latency and memory; consider pre-aggregated trend collections or per-test limit/date filtering.
- Global `express.json({ limit: "50mb" })` is large for an API; uploads are base64 JSON. Prefer multipart streaming/signed direct uploads and lower JSON limits.
- Background report processing runs in-process with bounded concurrency, retries, and version-guarded writes, but without graceful shutdown draining or a distributed queue. Horizontal scaling requires a shared worker/queue design.
- In-memory rate limiting does not coordinate across instances.
- Mobile fetches full visit lists without pagination in several screens; large histories may affect startup/memory.
- No response compression, HTTP caching strategy for static assets (static assets do set max-age), or performance budgets/monitoring.

---

## 7. Database & Data Integrity

### Improvements

- Models define enums, defaults, timestamps, ownership refs, and indexes for visits, share links, and hospitals.
- Care-circle and share-link semantics are modeled explicitly; one-time use relies on a conditional atomic update.
- Seed was fixed for mutual membership, `$min/$max` hospital dates, share/request cleanup, and bcrypt cost 12; repair script has required URI validation and safe disconnect.
- Integration tests use a dedicated `_test` database and verify cross-user isolation, stats recomputation, share scopes/consumption, escaping, and trend normalization.

### Remaining risks

- No multi-document transaction wraps visit changes plus hospital stat updates or share consumption plus audit; a crash between operations can leave stats temporarily stale (repair script exists). MongoDB transactions or an outbox/reconciliation job would help.
- Background processing is version-guarded (`processingVersion`), with startup recovery for stuck `processing` visits.
- No data migration framework/versioning for schema changes.
- Care-circle request records have a TTL index on `expiresAt`; expired share links still accumulate until cleanup.
- Deletion paths remove primary documents and best-effort delete Cloudinary assets with correct image/raw resource types; orphan cleanup and reconciliation are still absent. Account export/deletion workflows are implemented.

---

## 8. Mobile UI/UX & Accessibility

### Improvements

- SafeAreaProvider plus safe-area-aware ScreenHeader, bottom tabs, Profile, Hospital/CareCircle headers, and VisitDetail/ReportViewer scroll padding.
- Care-circle viewer mode is explicit and read-only; self-view errors do not show a pointless retry; owner-only actions are guarded.
- Shared components improved accessibility labels/roles/states and progress/value bounds (Avatar fallback/initials, Button, Input, EmptyState, ProgressBar).
- API base URL configurable per environment (`EXPO_PUBLIC_API_URL`) with platform-aware fallbacks.
- Deep links for shared reports and pending care-circle invites are handled, including deferred invites through authentication.
- Typecheck/lint/build issues resolved; dark/light theme remains supported.

### Gaps / QA actions

- No component/navigation/form tests for mobile screens (only pure trend utility unit tests exist).
- No native iOS/Android simulator/device verification of safe-area, camera/document picker, keyboard, or Share/Clipboard behavior.
- Some custom touch targets/forms still lack full accessibility labeling; a formal accessibility audit (screen reader, dynamic text, contrast) is needed.
- Profile picture and upload flows use base64 payloads and in-memory buffers; very large images and slow networks can cause memory/UX pressure.
- Generic Alert-based errors could be more contextual; offline/retry state is improved but not comprehensive.

---

## 9. Testing, CI & QA

### Current coverage

- API integration suite: **14 tests**, all passing, covering health/security headers/CORS/JSON errors, auth normalization/hash/duplicates, logout token revocation and re-login, bearer rejection, expired and foreign-signed tokens, `no-store` headers, per-IP auth rate limiting, hospital ownership/validation/delete protection, visit validation/cross-user writes/stats, care-circle approval/mutual access/revocation, share scopes/one-time use/revocation/lastN hospital filtering, HTML XSS escaping, trend normalization/classification, profile validation, data export, and password-confirmed account deletion with database cleanup.
- Mobile unit suite: **7 tests** (`apps/mobile/tests/trends.test.ts`) covering reference-range parsing, inclusive/exclusive status classification, invalid inputs, and status labels.
- CI: API typecheck, lint, build, and tests with `mongo:7` service; mobile typecheck, lint, and unit tests; Node 20.19.0; `npm ci`; critical-only production dependency audit gate for both apps.
- Manual runtime checks: seed, live API smoke tests, mobile web export.
- Dependency audits: API `npm audit` 0 vulnerabilities; mobile `npm audit --omit=dev` 16 advisories (0 critical, 5 high, all transitive Expo SDK 54 packages).

### Gaps

- No component/navigation tests for mobile screens and no unit tests for controllers/services, upload/background processing, seed/repair scripts, or additional share HTML cases.
- No React Native component/navigation tests or E2E/device test job.
- No SAST/secret scanning, coverage reporting/thresholds, or load/performance tests.
- External integrations (Cloudinary/Groq) not tested with real credentials or mocks.

Recommended additions: share-query helper unit tests, upload/pipeline tests with mocked Cloudinary/Groq, mobile React Native Testing Library component/navigation tests, Detox/Maestro smoke E2E, SAST/secret scanning (e.g., CodeQL, gitleaks), and automated dependency updates.

---

## 10. Documentation, Operations & Prioritized Roadmap

### Documentation actions taken

- Replaced the outdated README with accurate setup, environment, commands, API overview, security model, testing, limitations, and documentation index.
- Added this current ten-part audit/readiness report; historical security and planning docs remain available with clear context.

### Operational checklist before production

**P0 — must complete before real patient data**

1. Configure real Cloudinary/Groq credentials in a secret manager and execute upload/OCR/summary E2E tests.
2. Deploy behind TLS with HTTPS `PUBLIC_BASE_URL` / `EXPO_PUBLIC_API_URL`; verify secure headers and proxy/rate-limit IP handling.
3. Extend token lifecycle with short-lived access + refresh flow, account recovery/verification, and 2FA (logout revocation is implemented).
4. Add malware scanning and private/signed access for uploaded documents; document retention/deletion.
5. Complete privacy/compliance requirements (consent, retention, vendor agreements, audit-log tooling/retention); export and account deletion are implemented.

**P1 — before scaling / public launch**

6. Move rate limiting and the report queue to a shared store/worker for multi-instance scale (in-process retries, bounded concurrency, stale-job protection, and startup recovery are implemented).
7. Add observability (structured redacted logs, metrics, tracing, alerting, health/readiness checks) and backup/restore drills.
8. Expand mobile automated tests (component/navigation/E2E smoke tests) and native accessibility/device QA; add SAST/secret scanning and automated dependency updates to CI.
9. Optimize trends/upload scalability (pre-aggregation or bounded queries; streaming/multipart uploads).
10. Add TTL cleanup and reconciliation for expired share links/requests and hospital stats.

**P2 — product hardening**

11. Password breach checks, 2FA, session/device management.
12. TTL cleanup, migration/versioning framework, audit log UI/admin tooling.
13. Expand accessibility and offline/error-state polish across all screens.

---

## Audit Evidence Snapshot

| Check | Result |
|---|---|
| API typecheck | Pass |
| API lint | Pass |
| API build | Pass |
| API tests | 14/14 pass (local MongoDB `_test` database) |
| API dependency audit | 0 vulnerabilities (`npm audit`) |
| Mobile typecheck | Pass |
| Mobile lint | Pass |
| Mobile tests | 7/7 pass (`npm test`, `tsx --test`) |
| Mobile dependency audit | 16 advisories: 0 critical, 5 high, 11 moderate (transitive Expo SDK 54 packages) |
| Mobile web export | Pass (React Navigation 7, Axios 1.23) |
| Seed + live API smoke checks | Pass (local MongoDB; placeholder vendor credentials) |
| Real Cloudinary/Groq E2E | Not verified |
| Native iOS/Android device QA | Not performed |
