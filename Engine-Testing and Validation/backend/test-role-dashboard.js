/**
 * Test Suite for Role-Based Dashboard and Mode Switching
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
import { closeDB } from './config/db.js';

let serverInstance;
let PORT = 5098;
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

async function runRoleTestSuite() {
  console.log('\n======================================================');
  console.log('🧪 Testing Role-Based Dashboard & Active Mode APIs');
  console.log('======================================================\n');

  try {
    if (mongoose.connection.readyState !== 1) {
      await mongoose.connect(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/skillswap');
    }

    serverInstance = app.listen(PORT);
    await new Promise((resolve) => setTimeout(resolve, 500));

    const testEmail = 'role.test@skillswap.edu';
    await User.deleteMany({ email: testEmail });

    // 1. Register student
    const regRes = await request('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Role Test Student',
        age: 20,
        email: testEmail,
        password: 'Password@2026',
        confirmPassword: 'Password@2026',
        collegeName: 'Tech Campus',
        department: 'CS',
        currentSemester: '4',
        agreeToTerms: true,
      },
    });
    assert(regRes.status === 201, 'Student registered successfully');
    const token = regRes.data.token;
    const authHeaders = { Authorization: `Bearer ${token}` };

    // 2. GET /api/auth/me returns activeMode: null initially
    const meRes1 = await request('/api/auth/me', { headers: authHeaders });
    assert(meRes1.status === 200, 'GET /api/auth/me succeeds');
    assert(meRes1.data.user.activeMode === null, 'activeMode is null initially');

    // 3. Before selecting activeMode, dashboard endpoints enforce role selection
    const teacherUnset = await request('/api/dashboard/teacher', { headers: authHeaders });
    assert(teacherUnset.status === 403, 'GET /api/dashboard/teacher without activeMode returns 403');
    assert(teacherUnset.data.requireRoleSelection === true, 'Returns requireRoleSelection flag');

    const learnerUnset = await request('/api/dashboard/learner', { headers: authHeaders });
    assert(learnerUnset.status === 403, 'GET /api/dashboard/learner without activeMode returns 403');
    assert(learnerUnset.data.requireRoleSelection === true, 'Returns requireRoleSelection flag');

    // 4. PATCH /api/users/active-mode with invalid mode returns 400
    const invalidMode = await request('/api/users/active-mode', {
      method: 'PATCH',
      headers: authHeaders,
      body: { activeMode: 'invalid_role' },
    });
    assert(invalidMode.status === 400, 'Invalid activeMode returns 400 Bad Request');

    // 5. PATCH /api/users/active-mode to 'teacher'
    const setTeacher = await request('/api/users/active-mode', {
      method: 'PATCH',
      headers: authHeaders,
      body: { activeMode: 'teacher' },
    });
    assert(setTeacher.status === 200, "Successfully switched activeMode to 'teacher'");
    assert(setTeacher.data.activeMode === 'teacher', "Response returns activeMode 'teacher'");

    // 6. Verify GET /api/auth/me now reflects activeMode: 'teacher'
    const meRes2 = await request('/api/auth/me', { headers: authHeaders });
    assert(meRes2.data.user.activeMode === 'teacher', 'GET /api/auth/me reflects activeMode teacher');

    // 7. GET /api/dashboard/teacher succeeds
    const teacherDash = await request('/api/dashboard/teacher', { headers: authHeaders });
    assert(teacherDash.status === 200, 'GET /api/dashboard/teacher succeeds in teacher mode');
    assert(teacherDash.data.mode === 'teacher', 'Dashboard mode is teacher');
    assert(typeof teacherDash.data.stats.totalSkillsOffered === 'number', 'Contains totalSkillsOffered');
    assert(typeof teacherDash.data.stats.pendingRequestsCount === 'number', 'Contains pendingRequestsCount');
    assert(typeof teacherDash.data.stats.upcomingSessionsCount === 'number', 'Contains upcomingSessionsCount');
    assert(typeof teacherDash.data.stats.completedSessionsCount === 'number', 'Contains completedSessionsCount');
    assert(typeof teacherDash.data.stats.creditsEarned === 'number', 'Contains creditsEarned');
    assert(Array.isArray(teacherDash.data.stats.recentActivities), 'Contains recentActivities array');
    assert(Array.isArray(teacherDash.data.stats.reviews), 'Contains reviews array');

    // 8. GET /api/dashboard/learner is rejected when user is in teacher mode
    const learnerForbidden = await request('/api/dashboard/learner', { headers: authHeaders });
    assert(learnerForbidden.status === 403, 'GET /api/dashboard/learner returns 403 when activeMode is teacher');

    // 9. PATCH /api/users/active-mode to 'learner'
    const setLearner = await request('/api/users/active-mode', {
      method: 'PATCH',
      headers: authHeaders,
      body: { activeMode: 'learner' },
    });
    assert(setLearner.status === 200, "Successfully switched activeMode to 'learner'");
    assert(setLearner.data.activeMode === 'learner', "Response returns activeMode 'learner'");

    // 10. GET /api/dashboard/learner now succeeds
    const learnerDash = await request('/api/dashboard/learner', { headers: authHeaders });
    assert(learnerDash.status === 200, 'GET /api/dashboard/learner succeeds in learner mode');
    assert(learnerDash.data.mode === 'learner', 'Dashboard mode is learner');
    assert(typeof learnerDash.data.stats.availableCredits === 'number', 'Contains availableCredits');
    assert(Array.isArray(learnerDash.data.stats.skillsLearning), 'Contains skillsLearning');
    assert(typeof learnerDash.data.stats.pendingRequestsCount === 'number', 'Contains pendingRequestsCount');
    assert(typeof learnerDash.data.stats.upcomingSessionsCount === 'number', 'Contains upcomingSessionsCount');
    assert(typeof learnerDash.data.stats.completedSessionsCount === 'number', 'Contains completedSessionsCount');
    assert(typeof learnerDash.data.stats.learningProgress === 'object', 'Contains learningProgress object');
    assert(Array.isArray(learnerDash.data.stats.recommendedTeachers), 'Contains recommendedTeachers array');

    // 11. GET /api/dashboard/teacher is rejected when user is in learner mode
    const teacherForbidden = await request('/api/dashboard/teacher', { headers: authHeaders });
    assert(teacherForbidden.status === 403, 'GET /api/dashboard/teacher returns 403 when activeMode is learner');

    // 12. Verify single student account integrity (same ID and wallet balance)
    assert(
      teacherDash.data.stats.creditBalance === learnerDash.data.stats.availableCredits,
      'Same credit balance (50) across both Teacher and Learner modes'
    );
    assert(
      meRes1.data.user._id === setLearner.data.user._id,
      'Same underlying User ID across both modes'
    );

    console.log('\n======================================================');
    console.log('🎉 ALL ROLE-BASED DASHBOARD & MODE API TESTS PASSED!');
    console.log('======================================================\n');
  } finally {
    if (serverInstance) serverInstance.close();
    await closeDB();
    process.exit(0);
  }
}

runRoleTestSuite().catch((err) => {
  console.error('Test suite failed:', err);
  process.exit(1);
});
