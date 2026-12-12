ENGINE: TESTING AND VALIDATION ENGINE
Repository name: Testing-and-Validation-Engine
Domain: Software Engineering and Software Testing
Technologies: Plain Node.js test scripts (custom check/assert helpers, run with `node`), mongodb-memory-server, socket.io-client,
jsonwebtoken, validator (input validation).

1. PURPOSE
Verification and validation of SkillSwap: request-input validation at runtime plus the project's executable test scripts and audit log.

2. RESPONSIBILITIES
- Input validation middleware (registration/login/reset payloads).
- Integration/system tests that boot the real Express app (and Socket.IO) against an in-memory MongoDB.
- Security and concurrency tests for the credit ledger.
- Recording of verification evidence (PROJECT_STATUS.md).

3. FILES - PRIMARY (classified to this engine)
  - backend/test-assessment-certificate.js
      Question bank, scoring, certificate issuance and verification.
  - backend/test-auth.js
      Auth + MongoDB suite (starter credits, bcrypt, JWT, hashed OTP reset) - 10 checks per PROJECT_STATUS.md.
  - backend/test-comprehensive-audit.js  [SANITISED]
      Persistence, JWT expiry, production DB guard - 9 checks per PROJECT_STATUS.md. SANITISED: line 269 hard-coded the real JWT secret as an env fallback; replaced by a placeholder (set JWT_SECRET in backend/.env before running).
  - backend/test-connect.js
      Connect module: discovery, connections, study-group join codes - 18 checks per PROJECT_STATUS.md.
  - backend/test-demo-mode.js
      Demo-mode isolation - 4 checks per PROJECT_STATUS.md.
  - backend/test-e2e-workflow.js
      Three-student end-to-end dual-role ledger workflow (system test).
  - backend/test-full-platform.js
      Marketplace, requests, atomic ledger, messaging, notifications - 18 checks per PROJECT_STATUS.md.
  - backend/test-http.js
      HTTP auth end-to-end (cooldown, OTP, token reuse) - 15 checks per PROJECT_STATUS.md.
  - backend/test-ledger-and-security.js
      Ledger concurrency (Promise.all race -> 200 + 409), insufficient-credit rollback, linked VideoRoom closure, regex escaping, rating/date validation, real-time events - 26 checks per PROJECT_STATUS.md.
  - backend/test-role-dashboard.js
      Single-account dual-role dashboard isolation.
  - backend/test-student-search.js
      Student search. NOT part of `npm test` in package.json (run manually with `npm run test:search`).
  - backend/test-video-group-complete.js
      Group video-call completion scenarios. NOT part of `npm test` (run with `npm run test:video-complete`).
  - backend/test-video-rooms.js
      Video rooms + Socket.IO (auth, 1:1 call, class-code group, exchange-session room lifecycle).
  - backend/middleware/validateMiddleware.js
      Request input validation (validator library + regex): registration (name length, age 16-100, email, phone 7-15 digits, password strength, confirm-password, terms), login and password-reset payloads. Returns 400 with per-field error map and normalises the email.
  - PROJECT_STATUS.md
      Project's own audit log: confirmed stack, feature status, 8 documented bugs and fixes, and the self-reported results of each test suite. Used as evidence of verification; the results were NOT re-run during extraction.

4. SHARED / PROJECT-LEVEL FILES NOT INCLUDED
  This ZIP holds only this engine's own files. Project-level files (root and backend package.json,
  package-lock.json, .gitignore, .env.example) are NOT included; they stay with the original project.
  Dependencies are documented in section 3/5 and in the original package.json files. Never commit a real .env.

5. TESTING CONCEPTS ACTUALLY IMPLEMENTED
- Integration testing: scripts import ./server.js and call HTTP endpoints against a real database engine (in-memory MongoDB).
- System / end-to-end testing: test-e2e-workflow.js (three students, full dual-role ledger flow), test-full-platform.js.
- Functional testing: auth, marketplace, requests, assessments, connect, role dashboards.
- Security / reliability testing: test-ledger-and-security.js (concurrent settlement race expecting one 200 and one 409, rollback on
  insufficient credits, regex-escape, bounds validation, production DB guard in test-comprehensive-audit.js).
- Real-time testing: test-video-rooms.js and test-video-group-complete.js with socket.io-client.
- Input validation: validateMiddleware.js.
- Error handling: tests assert 4xx/409 responses and production error sanitisation; the handlers themselves live in server.js (Interface).
Test scripts are run via the root scripts in package.json (`npm test` runs 11 scripts in sequence; test-student-search.js and
test-video-group-complete.js are separate scripts).

6. CONNECTIONS TO THE OTHER ENGINES
- Logic: exercises session/request/wallet/assessment/connect/video controllers.
- Data: imports config/db.js and the models directly; uses mongodb-memory-server.
- Interface: imports server.js (app, httpServer, initSocketIO), utils/socketService.js, utils/tokenService.js, utils/emailService.js;
  validateMiddleware.js is used by backend/routes/authRoutes.js.

7. CONTRIBUTION
Provides the evidence that the ledger, auth and real-time behaviour work as intended.

8. IMPLEMENTATION STATUS
Test scripts exist and PROJECT_STATUS.md reports them passing on 2026-12-11. They were NOT executed during extraction
(no installed dependencies / no network in the extraction environment), so these results are the project's own claims.

9. MISSING COMPONENTS (reported, not invented)
- No test framework (Jest/Vitest/Mocha) - the README mentions Vitest, but no such dependency or config exists in any package.json.
- No true unit tests of isolated functions (e.g. getComplementarySkills, grading) - tests are integration/system level.
- No frontend/component tests, no browser/UI automation (Playwright is mentioned in PROJECT_STATUS.md as not installed).
- No load/performance tests and no coverage measurement.
- No tests directory/convention: tests sit beside source in backend/ and need the full backend to run.
- Two scripts are outside `npm test`.
- Tests load backend/.env via dotenv: create your own backend/.env (with JWT_SECRET) first.
- package.json (which defines the `npm test` scripts) is not included in this ZIP; it stays with the original project.

HOW THE FOUR ENGINES ASSEMBLE INTO THE FULL APPLICATION
  The four repositories were cut from ONE application (SkillSwap - Student Skill Exchange and
  Credit Ledger System, React + Node/Express + MongoDB). Files keep their ORIGINAL relative paths, so
  copying the four folders on top of each other reproduces the original project layout.
  Imports between engines are real and are listed under "Cross-engine dependencies".
  Secrets: the original backend/.env, certs/ (TLS private key), backend/data/db (MongoDB data files),
  node_modules, .git and frontend/dist were NOT copied. To run the full app, use the original project's
  package.json files and create your own backend/.env (never commit it).
