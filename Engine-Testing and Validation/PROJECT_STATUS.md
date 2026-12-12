# SkillSwap – Project Status & Engineering Audit Log

**Project:** Skill Swap – Student Skill Exchange and Credit Ledger System  
**Theme:** Theme 3 – Ledger and Money Systems  
**Last Audited / Tested:** 2026-12-11  
**Current Stage:** Core full-stack application stabilized and verified across HTTP APIs, MongoDB ledger concurrency/rollback controls, Socket.IO real-time sync, and Vite React production bundle; ready for primary MongoDB service startup and self-hosted Jitsi / JaaS deployment configuration.

---

## 1. Confirmed Technology Stack (Verified from Source)

| Layer | Technology | Status | Evidence |
|---|---|---|---|
| Frontend | React 18, Vite 6, Tailwind CSS 3, Axios, React Router 6, React Hot Toast, Recharts, Lucide React | Implemented & Built (`vite build` exit 0) | `frontend/package.json`, `frontend/src/*` |
| Backend | Node.js (ES Modules), Express 4.21 | Implemented | `backend/package.json`, `backend/server.js` |
| Database | MongoDB + Mongoose 8.9 (`mongodb-memory-server` dev/test fallback) | Implemented (local `mongod` stopped on `127.0.0.1:27017`; dev/tests using embedded memory engine) | `backend/config/db.js`, `backend/models/*` |
| Authentication | Custom JWT (`jsonwebtoken`), `bcryptjs`, HTTP-only cookie + Bearer header, OTP password reset | Implemented & Hardened | `backend/controllers/authController.js`, `backend/middleware/authMiddleware.js`, `backend/server.js` |
| Video Conferencing | Jitsi Meet via `@jitsi/react-sdk` (`meet.jit.si` default) | Partially Working / Restricted on public `meet.jit.si` | `frontend/src/pages/VideoRoom.jsx`, `backend/controllers/videoRoomController.js` |
| Real-Time | Socket.IO 4.8 (`socket.io` + `socket.io-client`) | Implemented & Verified (HTTP+Socket two-client tests) | `backend/utils/socketService.js`, `frontend/src/context/SocketContext.jsx` |
| Email (OTP) | Nodemailer + Resend (with console fallback) | Implemented | `backend/utils/emailService.js` |
| AI Integration | Gemini / Groq | **NOT IMPLEMENTED** | Zero references or SDKs in `backend/` or `frontend/` |

---

## 2. Feature Inventory (Post-Remediation Status)

| Feature / Module | Status | Notes |
|---|---|---|
| Registration, Login, Logout, JWT Auth | COMPLETED | Preserved existing JWT flow; starter credits aligned to **50**; in-memory auth/OTP rate limiter + production error sanitization added |
| OTP Password Reset Flow | COMPLETED | Hashed 6-digit OTP (`getJwtSecret()` secret), 5-min TTL, cooldown & max-attempts enforced |
| Single Account Dual Role (`teacher` / `learner`) | COMPLETED | Single `User._id` across modes; `PATCH /api/users/active-mode`; dashboards isolated per mode |
| Skills Marketplace & CRUD | COMPLETED | Dual-type skill queries (`['teach', 'teaching']`, `['learn', 'learning']`), ReDoS-safe `escapeRegex` search, ObjectId validation, `max="50"` aligned |
| Exchange Requests Lifecycle | COMPLETED | Create, accept (auto-creates `Session` + `VideoRoom`), reject, cancel; modal exposes `durationHours` & `skillOfferedInReturn`; Socket.IO events emitted |
| Credit Ledger System | COMPLETED | 50 starter credits, atomic `Session.findOneAndUpdate` lock + `$gte` learner debit + unique partial compound index `{ relatedSession, user, type }` + compensating rollback on failure |
| Teacher Dashboard | COMPLETED | Real `studentsHelped`, `teachingHours`, `averageRating` (`0` when unrated), verified `reviews` in `TeacherAchievements`, live Socket.IO updates, Cancel/Reschedule UI |
| Learner Dashboard | COMPLETED | Real `progressPercentage` (`0%` fallback), computed `Campus Learning Badges`, Cancel & Reschedule session modal/buttons, rating modal (`1..5` validated), wallet balance sync (`refreshUser()`) |
| Assessments & Certificates | COMPLETED | Sanitized `difficulty` enum validation, numeric `selectedAnswer` coercion, grading, certificate issuance, public `/verify-cert/:id` verification |
| SkillSwap Connect & Study Groups | COMPLETED | Email/name search, complementary matching, canonical connections, join-code groups, fixed notification fields & real-time emits |
| Jitsi Video Meetings | PARTIALLY COMPLETED | Fixed duplicate `leaveRoom` calls, linked `VideoRoom` auto-closure on session complete/cancel, explicit iframe `display-capture` allow attribute, and external tab fallback. Public `meet.jit.si` still enforces OAuth moderator login & `disableIframeAPI: true` server-side (NEEDS TESTING in two real browser WebRTC sessions on a self-hosted Jitsi / JaaS domain) |
| Socket.IO & Notifications | COMPLETED (Backend & Client Wiring) | Real-time emits added for chat, notifications, exchange requests, sessions, wallet updates, and video rooms; Navbar notification bell dropdown wired (`notificationsApi` + `notification:new`) |
| Gemini / Groq AI | NOT IMPLEMENTED | No SDK or endpoint exists in the codebase |

---

## 3. Bug Audit & Remediation Summary

- **BUG-01 (Critical) — FIXED & TESTED:** `completeSession`, `cancelSession`, and `cancelRequest` did not terminate linked `VideoRoom` records or notify active participants. Fixed via `terminateSessionVideoRooms` helper emitting `video:call-ended` and closing active/ringing `VideoRoom` documents. Verified in `test:security` assertions 16, 18, 19, 25, 26.
- **BUG-02 (Critical) — FIXED & TESTED:** `completeSession` had a concurrency race window without rollback or DB-level duplicate protection. Added atomic CAS `Session.findOneAndUpdate` settlement lock, atomic `$gte` learner balance check, compensating rollback of session status and learner balance if ledger write fails, and unique partial compound index `{ relatedSession: 1, user: 1, type: 1 }` on `CreditTransaction`. Verified via concurrent `Promise.all` race test (`200` + `409`) and insufficient-credit rollback test (`test:security` assertions 14, 17, 23b, 24).
- **BUG-03 (High) — FIXED & PARTIALLY BLOCKED BY EXTERNAL HOST:** `VideoRoom.jsx` fired duplicate `leaveRoom` requests on `socket` reconnect and `readyToClose` after `hangup()`, and `videoRoomController.leaveVideoRoom` emitted duplicate `video:participant-left` events. Fixed with `socketRef`, `leavingRef`/`endingRef` guards, idempotent `wasActive` check in `leaveVideoRoom`, blocked `Completed` sessions in `getOrCreateSessionRoom`, added explicit iframe `display-capture` permissions, and added `meet.jit.si` server policy banner + external-tab link. Public `meet.jit.si` still blocks anonymous/unauthenticated embed moderation server-side.
- **BUG-04 (High) — FIXED & TESTED:** `dashboardController.getDashboardStats` and `userController.getUserProfile` queried `Skill` with exact `'teach'`/`'learn'` strings instead of `{ $in: ['teach', 'teaching'] }` / `{ $in: ['learn', 'learning'] }`. Fixed and verified in `test:security` assertions 8 & 9.
- **BUG-05 (High) — FIXED & TESTED:** `TeacherAchievements.jsx` rendered fake fallback reviews and `4.9` rating / `1` student helped when empty; `Dashboard.jsx` used `c.lastMessage?.text` on string `lastMessage`, static learner badges, `60%` fallback progress, stale `user.skillCredits`, and `userController.updateMyProfile` corrupted string `currentSemester` via `Number()`. All fixed; API profile string preservation and real teacher dashboard review/stats verified in `test:security` assertions 4 & 22 and production build.
- **BUG-06 (High) — FIXED (API/Build Verified; Interactive UI Needs Manual Browser Verification):** Added Navbar Notification Bell dropdown wired to `notificationsApi` and `socket.on('notification:new')`, wired Cancel & Reschedule session actions and modal (`sessionsApi`), added `durationHours` and `skillOfferedInReturn` inputs to the Exchange Request modal, added Socket.IO listeners in `Dashboard.jsx` and `wallet:updated` listener in `SocketContext.jsx`.
- **BUG-07 (Medium) — FIXED & TESTED:** Unified starter welcome bonus to **50** credits across `User.js`, `authController.js`, `Login.jsx`, `Navbar.jsx`, `Dashboard.jsx`, `RoleSelection.jsx`, `seed-demo.js`, and all test suites (`test:auth`, `test:http`, `test:audit`, `test:platform`, `test:role`, `test:e2e`, `test:security`).
- **BUG-08 (Medium) — FIXED & TESTED:** Added `escapeRegex` on skill search, bounded pagination, ObjectId checks, `1..5` rating bounds, reschedule date validation, `difficulty` enum & numeric answer coercion in `assessmentController.js`, `/api/wallet/overview` alias, `getJwtSecret()` OTP HMAC fallback removal in `tokenService.js`, security headers + `1mb` JSON limit + `authRateLimiter` in `server.js`, and production 500 error hiding.

---

## 4. Final Verification Test Results (Executed 2026-12-11 after all edits)

| Check / Suite | Command | Result | Notes |
|---|---|---|---|
| Frontend Production Build | `npm run build:frontend` | **PASS** | `vite build` transformed 2632 modules in 5.31s cleanly (`exit 0`) |
| Auth & MongoDB Suite | `npm run test:auth` | **PASS** | 10/10 checks (50 starter credits, bcrypt, JWT, hashed OTP reset) |
| HTTP Auth E2E Suite | `npm run test:http` | **PASS** | 15/15 HTTP auth, cooldown, OTP & token reuse checks |
| Auth & DB Audit Suite | `npm run test:audit` | **PASS** | 9/9 persistence, JWT expiry & prod DB guard checks |
| Demo Mode Isolation Suite | `npm run test:demo` | **PASS** | 4/4 ephemeral isolation checks |
| Full Platform & Ledger Suite | `npm run test:platform` | **PASS** | 18/18 marketplace, request, atomic ledger, messaging & notification checks |
| Role Dashboard API Suite | `npm run test:role` | **PASS** | Single account ID + 50 credits across `teacher`/`learner` isolation |
| Assessment & Certificate Suite | `npm run test:assessment` | **PASS** | Question bank, scoring, certificate issuance & `/verify/:id` |
| Multi-Student E2E Workflow | `npm run test:e2e` | **PASS** | 3-student dual-role ledger flow & single-account verification |
| SkillSwap Connect Suite | `npm run test:connect` | **PASS** | 18/18 discovery, connections & study group code checks |
| Video Room & Socket.IO Suite | `npm run test:video` | **PASS** | Auth Socket.IO, 1-on-1 call, class-code group, dynamic removal & Exchange Session VideoRoom lifecycle |
| Ledger, Concurrency & Security Suite | `npm run test:security` | **PASS** | 26/26 concurrency race lock (`200`/`409`), insufficient-credit rollback, linked `VideoRoom` close on complete/cancel, RegExp escape, rating/date validation & real-time events |
| Two-Browser Jitsi WebRTC / Screen-Share UI Test | Manual / Playwright | **BLOCKED** | Playwright CLI not installed in workspace; public `meet.jit.si` enforces OAuth moderator login & `disableIframeAPI: true` server-side |

---

## 5. Pending Tasks (External Infrastructure & Optional Scope)

1. Start/connect a persistent MongoDB instance (`MONGODB_URI` in `backend/.env`) instead of relying on `USE_MEMORY_DB_FALLBACK=true` in development.
2. Configure `JITSI_DOMAIN` / `VITE_JITSI_DOMAIN` to a self-hosted Jitsi Meet server (or 8x8 JaaS with signed JWTs) and execute a manual two-browser WebRTC audio/video/screen-share walkthrough.
3. Run manual interactive browser QA across notifications bell, session cancel/reschedule modals, and real-time chat between two browser profiles.
4. Decide whether AI features (Gemini/Groq) are required in scope or should be removed from project documentation (currently unimplemented).

---

## 6. Technical Decisions

1. **Preserve existing architecture & auth:** Kept existing JWT (`jsonwebtoken` + `bcryptjs`) and single `User` account with `activeMode` (`teacher` / `learner`).
2. **Starter Credit Alignment:** Standardized welcome credits to **50** across backend models/controllers, frontend UI defaults, seed script, and automated tests.
3. **Ledger Atomicity Strategy:** Since standalone local MongoDB / `mongodb-memory-server` has no replica set for multi-document ACID transactions, enforced safety via atomic `Session.findOneAndUpdate` lock (`status !== 'Completed'`), `$gte` atomic `User.findOneAndUpdate` debit, unique partial compound index `{ relatedSession: 1, user: 1, type: 1 }` on `CreditTransaction`, and explicit compensating rollback.
4. **Jitsi Video Strategy:** Preserved `@jitsi/react-sdk` and room authorization, fixed lifecycle/duplicate-leave bugs, guaranteed `display-capture` iframe permissions, and surfaced `meet.jit.si`'s server-enforced OAuth/prejoin restriction with a direct new-tab launch fallback.
