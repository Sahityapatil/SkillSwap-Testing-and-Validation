/**
 * SkillSwap Complete Platform Verification Test Suite
 * Tests all 18 critical functional and financial integrity points.
 */
import mongoose from 'mongoose';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, '.env') });

import app from './server.js';
import User from './models/User.js';
import Skill from './models/Skill.js';
import ExchangeRequest from './models/ExchangeRequest.js';
import Session from './models/Session.js';
import CreditTransaction from './models/CreditTransaction.js';
import Conversation from './models/Conversation.js';
import Message from './models/Message.js';
import Notification from './models/Notification.js';
import PasswordReset from './models/PasswordReset.js';

let serverInstance;
let PORT = 5099;
let BASE_URL = `http://127.0.0.1:${PORT}`;

const colors = {
  green: '\x1b[32m',
  red: '\x1b[31m',
  cyan: '\x1b[36m',
  yellow: '\x1b[33m',
  reset: '\x1b[0m',
  bold: '\x1b[1m',
};

function pass(testName, details = '') {
  console.log(`${colors.green}✓ PASS:${colors.reset} ${colors.bold}${testName}${colors.reset} ${details ? colors.cyan + '(' + details + ')' + colors.reset : ''}`);
}

function fail(testName, error) {
  console.error(`${colors.red}✗ FAIL:${colors.reset} ${colors.bold}${testName}${colors.reset}\n   Error: ${error}`);
  process.exit(1);
}

async function request(endpoint, options = {}) {
  const url = `${BASE_URL}${endpoint}`;
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  const res = await fetch(url, {
    method: options.method || 'GET',
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function runTestSuite() {
  console.log(`\n======================================================`);
  console.log(`🧪 Starting SkillSwap Comprehensive Platform Test Suite`);
  console.log(`======================================================\n`);

  try {
    // 0. Ensure MongoDB is connected
    if (mongoose.connection.readyState !== 1) {
      await mongoose.connect(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/skillswap');
    }

    // Start test server instance
    serverInstance = app.listen(PORT);
    await new Promise((resolve) => setTimeout(resolve, 500));

    // Cleanup previous test users if any
    const testEmailA = 'alice.tester@skillswap.edu';
    const testEmailB = 'bob.mentor@skillswap.edu';
    await User.deleteMany({ email: { $in: [testEmailA, testEmailB] } });

    // -----------------------------------------------------------------
    // TEST 1: Registration with 100 Initial Credits
    // -----------------------------------------------------------------
    const regResA = await request('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Alice Tester',
        email: testEmailA,
        password: 'Password@2026',
        confirmPassword: 'Password@2026',
        collegeName: 'National Institute of Tech',
        department: 'Computer Science & Engineering',
        currentSemester: 'Semester 4',
        studentId: 'NIT2026CS01',
        age: 20,
        agreeToTerms: true,
      },
    });

    if (regResA.status !== 201 || !regResA.data.success || regResA.data.user.skillCredits !== 50) {
      fail('Test 1: Registration with 50 credits', `Expected 201 & 50 credits, got status ${regResA.status}, credits: ${regResA.data.user?.skillCredits}`);
    }
    const tokenA = regResA.data.token;
    const userA = regResA.data.user;
    pass('Test 1: Student Registration with Initial 50 Credits', `Credits = ${userA.skillCredits}`);

    // Verify initial welcome bonus in CreditTransaction
    const bonusTxA = await CreditTransaction.findOne({ user: userA._id, type: 'welcome_bonus' });
    if (!bonusTxA || bonusTxA.amount !== 50) {
      fail('Test 1.1: Initial Welcome Bonus Ledger Entry', 'Missing or incorrect ledger transaction for welcome bonus');
    }
    pass('Test 1.1: Immutable Welcome Bonus Ledger Entry Verified', `Ref = ${bonusTxA.referenceId}`);

    // Register Student B (Teacher / Mentor)
    const regResB = await request('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Bob Mentor',
        email: testEmailB,
        password: 'Password@2026',
        confirmPassword: 'Password@2026',
        collegeName: 'National Institute of Tech',
        department: 'Data Science',
        currentSemester: 'Semester 6',
        studentId: 'NIT2026DS09',
        age: 22,
        agreeToTerms: true,
      },
    });
    if (regResB.status !== 201) fail('Registration Student B', regResB.data.message);
    const tokenB = regResB.data.token;
    const userB = regResB.data.user;

    // -----------------------------------------------------------------
    // TEST 2: Duplicate Registration Rejection
    // -----------------------------------------------------------------
    const dupRes = await request('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Alice Duplicate',
        email: testEmailA,
        password: 'Password@2026',
        confirmPassword: 'Password@2026',
        collegeName: 'NIT',
        department: 'CSE',
        currentSemester: 'Semester 4',
        age: 20,
        agreeToTerms: true,
      },
    });
    if (dupRes.status !== 409) {
      fail('Test 2: Duplicate Registration', `Expected status 409 Conflict, got ${dupRes.status}`);
    }
    pass('Test 2: Duplicate Email Registration Rejection', 'Status 409 Conflict returned');

    // -----------------------------------------------------------------
    // TEST 3: Registration Validation (Missing fields, weak password)
    // -----------------------------------------------------------------
    const invalidReg = await request('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'A',
        email: 'invalid-email',
        password: '123',
      },
    });
    if (invalidReg.status !== 400) {
      fail('Test 3: Registration Validation', `Expected status 400 Bad Request, got ${invalidReg.status}`);
    }
    pass('Test 3: Registration Input & Password Validation', 'Rejected invalid fields with 400');

    // -----------------------------------------------------------------
    // TEST 4: Student Login with Correct Credentials
    // -----------------------------------------------------------------
    const loginRes = await request('/api/auth/login', {
      method: 'POST',
      body: { email: testEmailA, password: 'Password@2026' },
    });
    if (loginRes.status !== 200 || !loginRes.data.token) {
      fail('Test 4: Correct Login', loginRes.data.message);
    }
    pass('Test 4: Student Login & JWT Token Issuance', `Token length: ${loginRes.data.token.length}`);

    // -----------------------------------------------------------------
    // TEST 5: Incorrect Password Rejection
    // -----------------------------------------------------------------
    const wrongPassRes = await request('/api/auth/login', {
      method: 'POST',
      body: { email: testEmailA, password: 'WrongPassword@123' },
    });
    if (wrongPassRes.status !== 401) {
      fail('Test 5: Incorrect Password', `Expected status 401, got ${wrongPassRes.status}`);
    }
    pass('Test 5: Incorrect Password Rejection', 'Status 401 Unauthorized');

    // -----------------------------------------------------------------
    // TEST 6: Unknown Email Rejection
    // -----------------------------------------------------------------
    const unknownRes = await request('/api/auth/login', {
      method: 'POST',
      body: { email: 'nonexistent.user@skillswap.edu', password: 'Password@2026' },
    });
    if (unknownRes.status !== 401 && unknownRes.status !== 404) {
      fail('Test 6: Unknown Email', `Expected 401/404, got ${unknownRes.status}`);
    }
    pass('Test 6: Unknown Student Email Rejection', `Status ${unknownRes.status}`);

    // -----------------------------------------------------------------
    // TEST 7: Forgot Password OTP Generation
    // -----------------------------------------------------------------
    const forgotRes = await request('/api/auth/forgot-password', {
      method: 'POST',
      body: { email: testEmailA },
    });
    if (forgotRes.status !== 200) {
      fail('Test 7: Forgot Password', forgotRes.data.message);
    }
    const otpRecord = await PasswordReset.findOne({ email: testEmailA, isUsed: false }).sort({ createdAt: -1 });
    if (!otpRecord || !otpRecord.hashedOtp) {
      fail('Test 7: OTP Storage', 'No OTP record saved in MongoDB');
    }
    pass('Test 7: Forgot Password OTP Generation & Storage in MongoDB', 'Secure OTP created and hashed');

    // -----------------------------------------------------------------
    // TEST 8: Skill Creation (Bob adds Python & Alice adds Web Dev)
    // -----------------------------------------------------------------
    const skillBobRes = await request('/api/skills', {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenB}` },
      body: {
        name: 'Advanced Python & Data Structures',
        category: 'Programming',
        proficiency: 'Advanced',
        type: 'teach',
        creditsPerHour: 15,
        expectedDuration: '1.5 hours',
        description: 'Comprehensive Python OOP, graph algorithms, and competitive coding.',
        availability: 'Weekday evenings',
      },
    });
    if (skillBobRes.status !== 201) fail('Test 8: Skill Creation', skillBobRes.data.message);
    const pythonSkill = skillBobRes.data.skill;
    pass('Test 8: Skill Management (Create Teaching Skill)', `Skill ID: ${pythonSkill._id}`);

    // Alice adds a learning skill
    const skillAliceRes = await request('/api/skills', {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: {
        name: 'Python',
        category: 'Programming',
        proficiency: 'Beginner',
        type: 'learn',
        description: 'Looking to learn Python fundamentals and algorithms.',
      },
    });
    if (skillAliceRes.status !== 201) fail('Test 8.1: Learning Skill Creation', skillAliceRes.data.message);
    pass('Test 8.1: Create Learning Interest Skill', `Skill: ${skillAliceRes.data.skill.name}`);

    // -----------------------------------------------------------------
    // TEST 9: Explore Skills Marketplace Search & Filter
    // -----------------------------------------------------------------
    const searchRes = await request('/api/skills?search=Python&category=Programming', {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    if (searchRes.status !== 200 || !searchRes.data.skills.some((s) => s.name.includes('Python'))) {
      fail('Test 9: Explore Skills Marketplace Search', 'Failed to find created Python skill in search');
    }
    pass('Test 9: Explore Skills Marketplace Search & Category Filtering', `Found ${searchRes.data.skills.length} matching skills`);

    // -----------------------------------------------------------------
    // TEST 10: Skill Exchange Request Submission (Alice -> Bob)
    // -----------------------------------------------------------------
    const reqRes = await request('/api/requests', {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: {
        recipientId: userB._id,
        skillId: pythonSkill._id,
        skillOfferedInReturn: 'Full-Stack Web Dev',
        message: 'Hi Bob, I would love to learn Python graph traversal algorithms!',
        suggestedDate: new Date(Date.now() + 86400000).toISOString(),
        suggestedTime: '18:00',
        durationHours: 1,
      },
    });
    if (reqRes.status !== 201) fail('Test 10: Create Exchange Request', reqRes.data.message);
    const exchangeReq = reqRes.data.request;
    pass('Test 10: Skill Exchange Request Submission', `Request ID: ${exchangeReq._id}`);

    // -----------------------------------------------------------------
    // TEST 11: Prevent Self-Request and Duplicate Active Request
    // -----------------------------------------------------------------
    const selfReq = await request('/api/requests', {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenB}` },
      body: {
        recipientId: userB._id,
        skillId: pythonSkill._id,
        message: 'Self request test',
        suggestedDate: new Date().toISOString(),
        suggestedTime: '12:00',
      },
    });
    if (selfReq.status !== 400) {
      fail('Test 11: Prevent Self-Request', `Expected 400, got ${selfReq.status}`);
    }

    const dupReq = await request('/api/requests', {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: {
        recipientId: userB._id,
        skillId: pythonSkill._id,
        message: 'Duplicate request test',
        suggestedDate: new Date().toISOString(),
        suggestedTime: '18:00',
      },
    });
    if (dupReq.status !== 409) {
      fail('Test 11.1: Prevent Duplicate Request', `Expected 409 Conflict, got ${dupReq.status}`);
    }
    pass('Test 11: Self-Request & Duplicate Active Request Prevention', 'Enforced with 400 and 409');

    // -----------------------------------------------------------------
    // TEST 12: Accept Request & Automated Learning Session Creation
    // -----------------------------------------------------------------
    const acceptRes = await request(`/api/requests/${exchangeReq._id}/accept`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    if (acceptRes.status !== 200 || !acceptRes.data.session) {
      fail('Test 12: Accept Request', acceptRes.data.message);
    }
    const createdSession = acceptRes.data.session;
    pass('Test 12: Accept Exchange Request & Auto-Create Learning Session', `Session ID: ${createdSession._id}, Status: ${createdSession.status}`);

    // -----------------------------------------------------------------
    // TEST 13: Complete Session & Atomic Credit Ledger Settlement
    // -----------------------------------------------------------------
    const beforeUserA = await User.findById(userA._id);
    const beforeUserB = await User.findById(userB._id);

    const completeRes = await request(`/api/sessions/${createdSession._id}/complete`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    if (completeRes.status !== 200) {
      fail('Test 13: Complete Session', completeRes.data.message);
    }

    const afterUserA = await User.findById(userA._id);
    const afterUserB = await User.findById(userB._id);
    const sessionCredits = createdSession.creditsAmount;

    if (afterUserA.skillCredits !== beforeUserA.skillCredits - sessionCredits) {
      fail('Test 13.1: Learner Debit Check', `Learner expected ${beforeUserA.skillCredits - sessionCredits}, got ${afterUserA.skillCredits}`);
    }
    if (afterUserB.skillCredits !== beforeUserB.skillCredits + sessionCredits) {
      fail('Test 13.2: Teacher Credit Check', `Teacher expected ${beforeUserB.skillCredits + sessionCredits}, got ${afterUserB.skillCredits}`);
    }

    // Check ledger entries for both
    const txA = await CreditTransaction.findOne({ relatedSession: createdSession._id, user: userA._id });
    const txB = await CreditTransaction.findOne({ relatedSession: createdSession._id, user: userB._id });

    if (!txA || txA.amount !== -sessionCredits || !txB || txB.amount !== sessionCredits) {
      fail('Test 13.3: Immutable Ledger Records', 'Missing or incorrect transaction entries');
    }

    pass('Test 13: Complete Session & Atomic Credit Settlement', `Alice debited -${sessionCredits} (${afterUserA.skillCredits} Cr), Bob credited +${sessionCredits} (${afterUserB.skillCredits} Cr)`);
    pass('Test 13.1: Immutable Ledger Records Verified', `Alice Ref: ${txA.referenceId}, Bob Ref: ${txB.referenceId}`);

    // -----------------------------------------------------------------
    // TEST 14: Idempotent Credit Settlement (Prevent Duplicate Rewards)
    // -----------------------------------------------------------------
    const retryCompleteRes = await request(`/api/sessions/${createdSession._id}/complete`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    if (retryCompleteRes.status !== 400 && retryCompleteRes.status !== 409) {
      fail('Test 14: Idempotent Credit Settlement', `Expected 400/409 duplicate prevention, got ${retryCompleteRes.status}`);
    }
    pass('Test 14: Idempotent Credit Settlement & Duplicate Prevention', 'Rejected second settlement attempt cleanly');

    // -----------------------------------------------------------------
    // TEST 15: Student-to-Student Messaging
    // -----------------------------------------------------------------
    const startConvRes = await request('/api/messages/start-direct', {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: {
        recipientId: userB._id,
        initialMessage: 'Hey Bob, thanks for the session on recursion algorithms!',
      },
    });
    if (startConvRes.status !== 200) fail('Test 15: Start Conversation', startConvRes.data.message);
    const convId = startConvRes.data.conversation._id;

    const replyRes = await request(`/api/messages/conversations/${convId}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenB}` },
      body: { text: 'You are welcome, Alice! Happy coding.' },
    });
    if (replyRes.status !== 201) fail('Test 15.1: Send Message', replyRes.data.message);
    pass('Test 15: Student-to-Student Messaging in MongoDB', `Conversation: ${convId}`);

    // -----------------------------------------------------------------
    // TEST 16: Database-backed Notifications System
    // -----------------------------------------------------------------
    const notifRes = await request('/api/notifications', {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    if (notifRes.status !== 200 || notifRes.data.notifications.length === 0) {
      fail('Test 16: Notification Retrieval', 'No notifications found for student');
    }
    pass('Test 16: Database Notifications Generated & Retrieved', `Total notifications: ${notifRes.data.notifications.length}`);

    // -----------------------------------------------------------------
    // TEST 17: Dashboard Overview API with Real Statistics
    // -----------------------------------------------------------------
    const dashRes = await request('/api/dashboard/stats', {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    if (dashRes.status !== 200 || !dashRes.data.stats) {
      fail('Test 17: Dashboard Stats', dashRes.data.message);
    }
    pass('Test 17: Comprehensive Dashboard Statistics API', `Completed exchanges = ${dashRes.data.stats.completedExchanges}, Credit balance = ${dashRes.data.stats.creditBalance}`);

    // -----------------------------------------------------------------
    // TEST 18: Student Profile Update
    // -----------------------------------------------------------------
    const updateProfileRes = await request('/api/users/profile', {
      method: 'PUT',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: {
        bio: 'Competitive programmer and full-stack enthusiast at NIT.',
        availability: 'Evenings after 6 PM',
      },
    });
    if (updateProfileRes.status !== 200 || updateProfileRes.data.user.bio !== 'Competitive programmer and full-stack enthusiast at NIT.') {
      fail('Test 18: Profile Update', updateProfileRes.data.message);
    }
    pass('Test 18: Student Profile Update in MongoDB', 'Bio and availability successfully persisted');

    console.log(`\n${colors.green}${colors.bold}======================================================${colors.reset}`);
    console.log(`${colors.green}${colors.bold}🎉 ALL 18 PLATFORM & FINANCIAL INTEGRITY TESTS PASSED!${colors.reset}`);
    console.log(`${colors.green}${colors.bold}======================================================${colors.reset}\n`);

    // Clean up
    await User.deleteMany({ email: { $in: [testEmailA, testEmailB] } });
    await serverInstance.close();
    await mongoose.connection.close();
    process.exit(0);
  } catch (err) {
    fail('Unexpected Test Suite Crash', err.stack);
  }
}

runTestSuite();
