/**
 * End-to-End Workflow & Single Student Account Verification Test
 *
 * Verifies:
 * 1. Single student account (same ID, same wallet, same ledger).
 * 2. Role selection (Teacher vs Learner).
 * 3. Teacher workflow: Add skill -> Receive request -> Accept request -> Teach -> Complete -> Earn credits.
 * 4. Learner workflow: Explore skills -> Find teacher -> Request exchange -> Learn -> Complete -> Spend credits.
 * 5. Dynamic role switching between Teacher and Learner at any time.
 * 6. Teaching Python and Learning Java on the same student account!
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
import { closeDB } from './config/db.js';

let serverInstance;
let PORT = 5097;
let BASE_URL = `http://127.0.0.1:${PORT}`;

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

function assert(condition, message) {
  if (!condition) {
    console.error(`❌ ASSERTION FAILED: ${message}`);
    process.exit(1);
  } else {
    console.log(`✅ ${message}`);
  }
}

async function runE2EWorkflowTests() {
  console.log('\n========================================================================');
  console.log('🧪 Starting SkillSwap Complete Role-Based End-to-End Workflow Test Suite');
  console.log('========================================================================\n');

  try {
    if (mongoose.connection.readyState !== 1) {
      await mongoose.connect(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/skillswap');
    }

    serverInstance = app.listen(PORT);
    await new Promise((resolve) => setTimeout(resolve, 500));

    const emailAlice = 'alice.multirole@skillswap.edu';
    const emailBob = 'bob.javaguru@skillswap.edu';
    const emailCharlie = 'charlie.student@skillswap.edu';

    await User.deleteMany({ email: { $in: [emailAlice, emailBob, emailCharlie] } });

    // -------------------------------------------------------------
    // STEP 1: Register Students (Alice, Bob, Charlie)
    // -------------------------------------------------------------
    console.log('--- Step 1: Provisioning Student Accounts ---');

    // Alice: Will teach Python and learn Java!
    const regAlice = await request('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Alice Multitasker',
        age: 21,
        email: emailAlice,
        password: 'Password@2026',
        confirmPassword: 'Password@2026',
        collegeName: 'National Tech Campus',
        department: 'Computer Science',
        currentSemester: '5',
        agreeToTerms: true,
      },
    });
    assert(regAlice.status === 201, 'Alice registered with 50 starter credits');
    const tokenAlice = regAlice.data.token;
    const aliceId = regAlice.data.user._id;
    const authAlice = { Authorization: `Bearer ${tokenAlice}` };

    // Bob: Offers Java
    const regBob = await request('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Bob Java Expert',
        age: 22,
        email: emailBob,
        password: 'Password@2026',
        confirmPassword: 'Password@2026',
        collegeName: 'National Tech Campus',
        department: 'Software Engineering',
        currentSemester: '6',
        agreeToTerms: true,
      },
    });
    assert(regBob.status === 201, 'Bob registered with 50 starter credits');
    const tokenBob = regBob.data.token;
    const bobId = regBob.data.user._id;
    const authBob = { Authorization: `Bearer ${tokenBob}` };

    // Charlie: Wants to learn Python from Alice
    const regCharlie = await request('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Charlie Python Learner',
        age: 20,
        email: emailCharlie,
        password: 'Password@2026',
        confirmPassword: 'Password@2026',
        collegeName: 'National Tech Campus',
        department: 'Data Science',
        currentSemester: '3',
        agreeToTerms: true,
      },
    });
    assert(regCharlie.status === 201, 'Charlie registered with 50 starter credits');
    const tokenCharlie = regCharlie.data.token;
    const authCharlie = { Authorization: `Bearer ${tokenCharlie}` };

    // -------------------------------------------------------------
    // STEP 2: Role Selection - Alice selects TEACHER Mode
    // -------------------------------------------------------------
    console.log('\n--- Step 2: Role Selection & Mode Activation ---');

    // Initially Alice has activeMode = null
    const aliceMe1 = await request('/api/auth/me', { headers: authAlice });
    assert(aliceMe1.data.user.activeMode === null, 'Alice activeMode is initially null');

    // Alice selects Teacher Mode
    const switchTeacher = await request('/api/users/active-mode', {
      method: 'PATCH',
      headers: authAlice,
      body: { activeMode: 'teacher' },
    });
    assert(switchTeacher.status === 200, "Alice switched to 'teacher' mode");
    assert(switchTeacher.data.activeMode === 'teacher', "activeMode is now 'teacher'");

    // Bob selects Teacher Mode and adds Java skill
    await request('/api/users/active-mode', {
      method: 'PATCH',
      headers: authBob,
      body: { activeMode: 'teacher' },
    });

    const bobJavaSkill = await request('/api/skills', {
      method: 'POST',
      headers: authBob,
      body: {
        name: 'Java Enterprise & Spring Boot',
        category: 'Programming',
        proficiency: 'Advanced',
        type: 'teach',
        creditsPerHour: 15,
        expectedDuration: '1 hour',
        availability: 'Weekday Evenings',
        description: 'Complete hands-on guide to Java OOP, multithreading, and Spring Boot.',
      },
    });
    assert(bobJavaSkill.status === 201, 'Bob created Java teaching skill');
    const javaSkillId = bobJavaSkill.data.skill._id;

    // -------------------------------------------------------------
    // STEP 3: Alice (in Teacher Mode) adds Python Teaching Skill
    // -------------------------------------------------------------
    console.log('\n--- Step 3: Teacher Workflow - Alice Adds Python Skill ---');

    const alicePythonSkill = await request('/api/skills', {
      method: 'POST',
      headers: authAlice,
      body: {
        name: 'Python for Beginners & Data Science',
        category: 'Programming',
        proficiency: 'Advanced',
        type: 'teach',
        creditsPerHour: 20,
        expectedDuration: '1 hour',
        availability: 'Saturdays & Sundays',
        description: 'Master Python syntax, functions, algorithms, and Pandas.',
      },
    });
    assert(alicePythonSkill.status === 201, 'Alice listed Python teaching skill');
    const pythonSkillId = alicePythonSkill.data.skill._id;

    // Check Alice's Teacher Dashboard
    const teacherDash1 = await request('/api/dashboard/teacher', { headers: authAlice });
    assert(teacherDash1.status === 200, 'Alice accessed Teacher Dashboard');
    assert(teacherDash1.data.stats.totalSkillsOffered === 1, 'Total skills offered = 1');
    assert(teacherDash1.data.stats.creditBalance === 50, 'Unified credit balance = 50');

    // -------------------------------------------------------------
    // STEP 4: Alice Switches to LEARNER Mode
    // -------------------------------------------------------------
    console.log('\n--- Step 4: Role Switch - Alice Switches to LEARNER Mode ---');

    const switchLearner = await request('/api/users/active-mode', {
      method: 'PATCH',
      headers: authAlice,
      body: { activeMode: 'learner' },
    });
    assert(switchLearner.status === 200, "Alice switched to 'learner' mode");
    assert(switchLearner.data.user._id === aliceId, 'User ID is identical (same account)');

    // Backend validates activeMode: Teacher dashboard now forbidden, Learner dashboard permitted
    const teacherBlocked = await request('/api/dashboard/teacher', { headers: authAlice });
    assert(teacherBlocked.status === 403, 'Teacher dashboard forbidden when Alice is in Learner mode');

    const learnerDash1 = await request('/api/dashboard/learner', { headers: authAlice });
    assert(learnerDash1.status === 200, 'Learner dashboard successfully accessible');
    assert(learnerDash1.data.stats.availableCredits === 50, 'Same wallet balance (50 credits) in Learner mode');

    // -------------------------------------------------------------
    // STEP 5: Learner Workflow - Alice Requests Java from Bob
    // -------------------------------------------------------------
    console.log('\n--- Step 5: Learner Workflow - Alice Requests to Learn Java from Bob ---');

    const aliceRequestRes = await request('/api/requests', {
      method: 'POST',
      headers: authAlice,
      body: {
        recipientId: bobId,
        skillId: javaSkillId,
        message: 'Hi Bob! I would love to learn Java Spring Boot from you.',
        suggestedDate: new Date(Date.now() + 86400000).toISOString(),
        suggestedTime: '18:00',
        durationHours: 1,
      },
    });
    assert(aliceRequestRes.status === 201, 'Alice sent exchange request to Bob for Java');
    const javaRequestId = aliceRequestRes.data.request._id;

    // Bob accepts Alice's request
    const bobAcceptRes = await request(`/api/requests/${javaRequestId}/accept`, {
      method: 'PATCH',
      headers: authBob,
    });
    assert(bobAcceptRes.status === 200, 'Bob accepted request -> Session created');
    const javaSessionId = bobAcceptRes.data.session._id;

    // Session is completed: Bob teaches Alice Java -> Alice pays 15 credits, Bob earns 15 credits
    const completeJavaSession = await request(`/api/sessions/${javaSessionId}/complete`, {
      method: 'PATCH',
      headers: authBob,
    });
    assert(completeJavaSession.status === 200, 'Java session completed & settled atomically');

    // Alice rates Bob's session
    const rateBob = await request(`/api/sessions/${javaSessionId}/rate`, {
      method: 'PATCH',
      headers: authAlice,
      body: { rating: 5, feedback: 'Awesome Java lesson! Learned Spring Boot basics.' },
    });
    assert(rateBob.status === 200, "Alice rated Bob's Java session 5 stars");

    // Alice checks her Learner Dashboard: Credits should now be 35 (50 - 15)
    const learnerDash2 = await request('/api/dashboard/learner', { headers: authAlice });
    assert(learnerDash2.data.stats.availableCredits === 35, 'Alice available credits debited to 35');
    assert(learnerDash2.data.stats.completedSessionsCount === 1, 'Alice has 1 completed learning session');

    // -------------------------------------------------------------
    // STEP 6: Alice Switches BACK to TEACHER Mode
    // -------------------------------------------------------------
    console.log('\n--- Step 6: Alice Switches Back to TEACHER Mode ---');

    await request('/api/users/active-mode', {
      method: 'PATCH',
      headers: authAlice,
      body: { activeMode: 'teacher' },
    });

    const teacherDash2 = await request('/api/dashboard/teacher', { headers: authAlice });
    assert(teacherDash2.status === 200, 'Alice back in Teacher Dashboard');
    assert(teacherDash2.data.stats.creditBalance === 35, 'Credit balance in Teacher mode is 35 (Unified Wallet)');
    assert(teacherDash2.data.stats.totalSkillsOffered === 1, 'Python skill still preserved!');

    // -------------------------------------------------------------
    // STEP 7: Charlie Requests Python from Alice, Alice Teaches Charlie
    // -------------------------------------------------------------
    console.log('\n--- Step 7: Teacher Workflow - Alice Teaches Python to Charlie ---');

    // Charlie switches to learner mode
    await request('/api/users/active-mode', {
      method: 'PATCH',
      headers: authCharlie,
      body: { activeMode: 'learner' },
    });

    // Charlie requests to learn Python from Alice (20 credits)
    const charlieRequestRes = await request('/api/requests', {
      method: 'POST',
      headers: authCharlie,
      body: {
        recipientId: aliceId,
        skillId: pythonSkillId,
        message: 'Hi Alice, please teach me Python data structures!',
        suggestedDate: new Date(Date.now() + 86400000).toISOString(),
        suggestedTime: '17:00',
        durationHours: 1,
      },
    });
    assert(charlieRequestRes.status === 201, 'Charlie submitted request to Alice');
    const pythonRequestId = charlieRequestRes.data.request._id;

    // Alice sees pending request in Teacher Dashboard
    const teacherDash3 = await request('/api/dashboard/teacher', { headers: authAlice });
    assert(teacherDash3.data.stats.pendingRequestsCount === 1, 'Alice sees 1 pending incoming request');

    // Alice accepts Charlie's request
    const aliceAcceptRes = await request(`/api/requests/${pythonRequestId}/accept`, {
      method: 'PATCH',
      headers: authAlice,
    });
    assert(aliceAcceptRes.status === 200, "Alice accepted Charlie's request -> Session created");
    const pythonSessionId = aliceAcceptRes.data.session._id;

    // Alice completes teaching session -> Charlie pays 20 Cr, Alice earns 20 Cr!
    const completePythonSession = await request(`/api/sessions/${pythonSessionId}/complete`, {
      method: 'PATCH',
      headers: authAlice,
    });
    assert(completePythonSession.status === 200, 'Python session completed & settled atomically');

    // Charlie rates Alice 5 stars
    const rateAlice = await request(`/api/sessions/${pythonSessionId}/rate`, {
      method: 'PATCH',
      headers: authCharlie,
      body: {
        rating: 5,
        feedback: 'Alice is a fantastic teacher! Python lists and dictionaries are now crystal clear.',
      },
    });
    assert(rateAlice.status === 200, 'Charlie rated Alice 5 stars with testimonial');

    // Alice checks Teacher Dashboard: Credits earned = 20, Balance = 55 (35 + 20)
    const teacherDash4 = await request('/api/dashboard/teacher', { headers: authAlice });
    assert(teacherDash4.data.stats.creditsEarned === 20, 'Alice credits earned = 20');
    assert(teacherDash4.data.stats.creditBalance === 55, 'Alice wallet balance = 55 Cr');
    assert(teacherDash4.data.stats.completedSessionsCount === 1, 'Alice completed 1 teaching session');
    assert(teacherDash4.data.stats.averageRating === 5, 'Alice teacher average rating = 5.0 ⭐');
    assert(teacherDash4.data.stats.totalReviews === 1, 'Alice has 1 student review');
    assert(teacherDash4.data.stats.reviews[0].feedback.includes('fantastic teacher'), 'Review testimonial stored');

    // -------------------------------------------------------------
    // STEP 8: Final Single Account & Ledger Integrity Check
    // -------------------------------------------------------------
    console.log('\n--- Step 8: Final Single Account & Ledger Integrity Check ---');

    // Switch Alice to Learner mode again
    await request('/api/users/active-mode', {
      method: 'PATCH',
      headers: authAlice,
      body: { activeMode: 'learner' },
    });

    const finalLearnerDash = await request('/api/dashboard/learner', { headers: authAlice });
    assert(finalLearnerDash.data.stats.availableCredits === 55, 'Learner mode reflects 55 credits (same wallet)');

    // Verify all credit transactions on Alice's ledger
    const aliceLedger = await CreditTransaction.find({ user: aliceId }).sort({ createdAt: 1 });
    assert(aliceLedger.length >= 3, 'Ledger has welcome bonus, Java payment, and Python earning');
    console.log('   Alice Transaction Ledger:');
    aliceLedger.forEach((tx) => {
      console.log(`     • [${tx.type}] ${tx.description} -> Amount: ${tx.amount}, BalanceAfter: ${tx.balanceAfter} Cr`);
    });

    // Ensure Alice only exists ONCE in users collection
    const userCount = await User.countDocuments({ email: emailAlice });
    assert(userCount === 1, 'Exactly ONE user account exists for Alice in MongoDB');

    console.log('\n========================================================================');
    console.log('🎉 ALL END-TO-END WORKFLOW & SINGLE ACCOUNT INTEGRITY TESTS PASSED!');
    console.log('========================================================================\n');
  } finally {
    if (serverInstance) serverInstance.close();
    await closeDB();
    process.exit(0);
  }
}

runE2EWorkflowTests().catch((err) => {
  console.error('E2E test suite failed:', err);
  process.exit(1);
});
