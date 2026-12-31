# HealthLog

HealthLog is a privacy-focused personal health-record platform: a React Native (Expo) app backed by a Node.js/Express API and MongoDB. It helps people organize medical reports, hospitals, visits, test results, and care-circle access in one timeline, with AI-assisted plain-language summaries and expiring share links.

> Status: feature-complete pilot build. Automated checks pass, but see [Production readiness](#production-readiness-and-limitations) before deploying with real health data.

## Features

- Email/password authentication with bcrypt password hashing and 7-day JWTs.
- Profile management, emergency contact, blood type, and profile picture upload.
- Personal health timeline with search/filter support, manual visits, and multi-file report uploads (images and PDF).
- Background OCR/PDF extraction → structured fields → plain-language summary via Groq (requires API key).
- Hospital directory (global and user-created hospitals), visit counts, doctor history, and per-hospital visit lists.
- Health trends with biomarker name normalization, latest value status, and sparkline history.
- Care Circle invites: request, approve/decline, remove; approved members get mutual read-only access to each other's timelines.
- Expiring report sharing with scoped links (`all`, `lastNVisits`, `dateRange`, `singleVisit`) and one-time links.
- Server-rendered share pages (no inline JavaScript) plus a `healthlog://` deep-link target in the app.
- Dark/light theme support and safe-area-aware mobile layouts.

## Architecture

```text
apps/mobile (Expo / React Native)
          │ REST API (axios, JSON)
          ▼
apps/api (Express + TypeScript)
   ├── Auth / Users / Profile
   ├── Hospitals / Visits / Reports
   ├── Trends (MongoDB aggregations)
   ├── Care Circle
   ├── Share Links + HTML share pages
   ├── MongoDB (Mongoose)
   ├── Cloudinary (uploads)
   └── Groq (OCR/summary; optional locally)
```

Repository layout:

```text
apps/api/       Express API, models, controllers, tests
  src/app.ts    Express app setup (importable for tests)
  src/index.ts  Config validation, DB connection, HTTP server
  tests/        Node test runner integration tests
apps/mobile/    Expo app
  src/screens/  Timeline, Add Report, Hospitals, Trends, Care Circle, Profile, Share
docs/           Product, developer, deployment, roadmap, and audit documentation
.github/workflows/ci.yml
start.sh        Convenience script to run API + Expo together
```

## Tech Stack

- API: Node.js 20.19+, TypeScript, Express 4.22, Mongoose 9 (MongoDB driver 7), JWT, Helmet, express-rate-limit, Multer, pdf-parse, Cloudinary, Groq SDK.
- Mobile: Expo SDK 54 / React Native 0.81, React 19, React Navigation 7, Axios 1.23, React Native Web, Expo SecureStore, ImagePicker, DocumentPicker, WebView.
- Database: MongoDB 7+.
- Tests/CI: Node built-in test runner, `tsx` for mobile utility tests, ESLint, GitHub Actions (with `npm audit --omit=dev --audit-level=critical`).

## Quick Start

### Prerequisites

- Node.js 20.19 or newer and npm (required by Mongoose 9; CI uses 20.19.0)
- MongoDB 7 (local or Atlas) reachable from your machine
- Expo Go or an Expo development build for iOS/Android
- Optional: Cloudinary and Groq credentials for uploads, OCR, and AI summaries

### 1. API

```bash
cd apps/api
cp .env.example .env
npm install
```

Edit `apps/api/.env`. Required:

```dotenv
MONGODB_URI=mongodb://127.0.0.1:27017/healthlog
JWT_SECRET=replace-with-a-long-random-string-at-least-32-chars
```

Important optional variables:

```dotenv
PORT=4000
PUBLIC_BASE_URL=http://localhost:4000
CORS_ORIGINS=http://localhost:8081
CLOUDINARY_CLOUD_NAME=...
CLOUDINARY_API_KEY=...
CLOUDINARY_API_SECRET=...
GROQ_API_KEY=...
```

`JWT_SECRET` must be at least 32 characters or the API refuses to start. If Cloudinary/Groq values are missing or still start with `your_`, the API starts with a warning; uploads and AI processing fail until real credentials are supplied.

Seed demo data (optional, **destructive** — it clears users, hospitals, visits, share links, and care-circle requests in the target database first):

```bash
npm run seed
```

Start the API:

```bash
npm run dev
# or: npm run build && npm start
curl http://localhost:4000/health
```

Demo accounts created by `npm run seed` use `@test.com` emails and local-only passwords. Do not reuse those credentials anywhere real.

To repair hospital visit counts/dates after manual database edits:

```bash
npx ts-node src/repair.ts
```

### 2. Mobile App

In a second terminal:

```bash
cd apps/mobile
cp .env.example .env
npm install
npx expo start
```

Set `EXPO_PUBLIC_API_URL` in `apps/mobile/.env` to the API address reachable from the device:

- iOS simulator / web: `http://localhost:4000`
- Android emulator: `http://10.0.2.2:4000`
- Physical device: `http://<your-computer-LAN-IP>:4000`

Restart Metro after changing `.env`. The client falls back to the platform defaults above if the variable is unset.

### Run Both Locally

After installing dependencies and creating both `.env` files:

```bash
./start.sh
```

## Verification

API (from `apps/api`):

```bash
npm run typecheck
npm run lint
npm run build
npm test
```

API integration tests require a running MongoDB. Set `TEST_MONGODB_URI` to override the default `mongodb://127.0.0.1:27017/healthlog_test`. The suite refuses to run against a database whose name does not end in `_test`, and it drops that test database before and after the run.

Mobile (from `apps/mobile`):

```bash
npm run typecheck
npm run lint
npm test
npx expo export --platform web --output-dir /tmp/healthlog-web-build
```

CI runs API typecheck, lint, build, and 14 integration tests (with a MongoDB 7 service container), plus mobile typecheck, lint, 7 utility unit tests, and a critical-only production dependency audit for both apps. See `.github/workflows/ci.yml`.

Dependency status: `npm audit --omit=dev` reports 0 vulnerabilities for the API. The mobile app has 0 critical vulnerabilities; remaining high-severity advisories are transitive build/runtime dependencies pinned by Expo SDK 54 (e.g., `tar`, `postcss`, `image-size`, `react-native-svg`'s CSS parser). Track them via Expo SDK upgrades rather than forcing incompatible overrides.

## API Overview

All routes except health, auth, public share API/HTML, and static assets require `Authorization: Bearer <jwt>`.

| Area | Endpoints |
|---|---|
| Health | `GET /health` |
| Auth | `POST /api/auth/signup`, `POST /api/auth/login`, `POST /api/auth/logout` |
| Profile | `GET/PUT /api/user/profile`, `POST /api/user/profile/picture`, `GET /api/user/export`, `DELETE /api/user/account` |
| Hospitals | `GET/POST /api/hospitals`, `GET/PUT/DELETE /api/hospitals/:id`, `GET /api/hospitals/visited`, `GET /api/hospitals/:id/visits`, `GET /api/hospitals/:id/doctors` |
| Visits | `GET/POST /api/visits`, `GET/PUT/DELETE /api/visits/:id`, attachment upload/delete and batch upload |
| Trends | `GET /api/trends`, `GET /api/trends/summary`, `GET /api/trends/:testName` |
| Care Circle | `GET /api/care-circle`, `POST /api/care-circle/generate-code`, `POST /api/care-circle/join`, pending request list/approve/decline, `DELETE /api/care-circle/:memberId`, `GET /api/care-circle/:memberId/timeline` |
| Share links | `GET/POST /api/share-links`, `POST /api/share-links/visit`, `DELETE /api/share-links/:id`, `GET /api/share-links/public/:token` |
| Share pages | `GET /share/report/:token`, `GET /share/circle/:code` |

## Security Model

- Passwords are hashed with bcrypt (cost 12); responses exclude `passwordHash`.
- JWT secrets are validated at startup; tokens use `HS256` and reject malformed/foreign identities. Logout increments a per-user `tokenVersion`, revoking all previously issued tokens; login issues a new token.
- Account data export (`GET /api/user/export`) and password-confirmed permanent deletion (`DELETE /api/user/account`) are available in the API and Profile screen. Deletion removes owned records and best-effort deletes Cloudinary assets (image vs raw PDF resource types).
- Sensitive actions (auth, profile, visits, uploads, share links, care circle, export, deletion) write non-blocking structured audit records with scalar metadata only — never health content or secrets.
- Report processing runs through an in-process bounded-concurrency queue with retries/backoff, a per-visit `processingVersion` guard against stale writes, and startup recovery for visits left `processing`.
- Helmet sets security headers; CSP on share pages uses `script-src 'self'` and no inline scripts.
- CORS is restricted to `CORS_ORIGINS` plus non-browser clients with no `Origin` header.
- Rate limits: auth 10 requests/15 min/IP, public share links 100/15 min/IP, all `/api` 300/15 min/IP.
- Health API responses send `Cache-Control: no-store`.
- Share links use cryptographically random tokens, are regex-validated, can expire, can be revoked, and one-time links are consumed atomically. Public responses expose only the report fields needed for viewing.
- Server-rendered share HTML escapes all interpolated values and restricts attachment URLs to `http(s)`.
- Uploads enforce MIME allowlists, per-file and batch size/count limits, and hospital/visit ownership checks.
- Care-circle access is explicit, mutual, read-only, and revocable; mutation routes stay owner-only.
- The mobile app stores the auth token in Expo SecureStore, with an AsyncStorage fallback on web/storage errors.

## Production Readiness and Limitations

Before treating HealthLog as production-ready for real patient data:

- Configure real Cloudinary and Groq credentials and verify upload → OCR/AI → summary flows end to end; local verification only used placeholders.
- Serve the API over HTTPS behind a reverse proxy and point `PUBLIC_BASE_URL` and `EXPO_PUBLIC_API_URL` at HTTPS URLs.
- Move rate limiting to a shared store (for example Redis) for multi-instance deployments.
- Add token refresh, email verification, password reset, and 2FA.
- Add malware scanning and private/signed delivery plus lifecycle policies for uploaded documents; Cloudinary URLs remain bearer-accessible until rotated/deleted.
- Add observability, error tracking, backups/restore drills, and audit-log review tooling/admin UI (records are persisted, but there is no viewer or retention policy yet).
- Add mobile component/navigation tests and native-device visual/E2E checks (unit tests currently cover the trend parsing/classification utilities).
- Complete privacy/compliance work (consent, retention policy, vendor agreements, legal review, breach process) appropriate to the deployment jurisdiction.

For a detailed assessment, see `docs/Production-Audit-Report.md`.

## Documentation

- `docs/Production-Audit-Report.md` — current ten-part engineering audit, fixes, residual risks, and readiness score.
- `docs/Security-Audit-Report.md` — historical security review and baseline fixes.
- `docs/HealthLog-Developer-Guide.md` — development architecture and guidance.
- `docs/Deployment-Guide.md` — deployment notes.
- `docs/HealthLog-Complete-Documentation.md` — full product/engineering documentation.
- `docs/HealthLog-Product-Design.md`, `docs/HealthLog-Phase-Roadmap.md`, `docs/HealthLog-Stitch-Design-Prompts.md` — product, roadmap, and design planning material. Planning documents may describe future work that is not yet implemented; the README and current audit report describe the implemented state.

## Medical Disclaimer

HealthLog is a health-record and information-management project, not a medical device, diagnostic system, or substitute for professional medical advice. AI-generated explanations can be wrong. Always consult a qualified healthcare professional for medical decisions.

## Security Reporting and Contributing

Report vulnerabilities privately to the maintainer rather than in a public issue. Contributions are welcome via focused branches and pull requests; run the verification commands above before submitting.

## License

No license has been declared yet.
