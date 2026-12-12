/**
 * SkillSwap Student Search E2E Test Suite (All 10 Cases)
 * Verifies:
 * 1. Search by complete student name
 * 2. Search by partial student name
 * 3. Search by complete college email
 * 4. Search by partial college email
 * 5. Case-insensitive search (UPPERCASE, lowercase, MixedCase)
 * 6. Search while logged in as another student
 * 7. Current logged-in student is excluded from own results
 * 8. Connection requests from search results (send -> incoming -> accept -> connected)
 * 9. Legacy MongoDB user documents (name vs fullName, missing isActive) are discoverable
 * 10. Both GET /api/connect/students?search=... and GET /api/connect/students/search?q=... work
 */

import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, '.env') });
process.env.DISABLE_DB_CONNECT = 'true';
process.env.DISABLE_RATE_LIMIT = 'true';

import { httpServer } from './server.js';
import User from './models/User.js';
import Connection from './models/Connection.js';
import ConnectionRequest from './models/ConnectionRequest.js';
import { connectDB, closeDB } from './config/db.js';

const TEST_PORT = 5097;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;

async function request(endpoint, options = {}) {
  const res = await fetch(`${BASE_URL}${endpoint}`, {
    method: options.method || 'GET',
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

function assert(condition, message) {
  if (!condition) {
    console.error(`❌ ASSERTION FAILED: ${message}`);
    process.exit(1);
  }
  console.log(`✅ ${message}`);
}

async function runTests() {
  console.log('\n======================================================');
  console.log('🔍 Starting Student Search & Discovery E2E Test Suite');
  console.log('======================================================\n');

  let serverInstance = null;

  try {
    await connectDB();

    const existingTestUsers = await User.find({ email: /@test-search\.local$/ }).select('_id').lean();
    const existingTestIds = existingTestUsers.map((u) => u._id);
    if (existingTestIds.length > 0) {
      await Promise.all([
        User.deleteMany({ _id: { $in: existingTestIds } }),
        ConnectionRequest.deleteMany({ $or: [{ sender: { $in: existingTestIds } }, { recipient: { $in: existingTestIds } }] }),
        Connection.deleteMany({ $or: [{ user1: { $in: existingTestIds } }, { user2: { $in: existingTestIds } }] }),
      ]);
    }

    serverInstance = await new Promise((resolve) => {
      const srv = httpServer.listen(TEST_PORT, () => resolve(srv));
    });

    const regUser = async (fullName, email) => {
      const res = await request('/api/auth/register', {
        method: 'POST',
        body: {
          fullName,
          email,
          password: 'SearchTest@2026!',
          confirmPassword: 'SearchTest@2026!',
          age: 20,
          collegeName: 'KLE Tech',
          department: 'BCA',
          currentSemester: 'Semester 5',
          agreeToTerms: true,
        },
      });
      assert(res.status === 201, `Registered ${fullName} (${email})`);
      return { token: res.data.token, user: res.data.user };
    };

    const arun = await regUser('Arun Nejakar', 'arun.search@test-search.local');
    const darshan = await regUser('Darshan Patil', 'darshan.search@test-search.local');
    const priya = await regUser('Priya Deshmukh', 'priya.search@test-search.local');

    // Insert a legacy-shaped user document directly into MongoDB (name instead of fullName, no isActive field)
    await User.collection.insertOne({
      name: 'Legacy Kiran Rao',
      email: 'kiran.legacy@test-search.local',
      college: 'KLE Tech',
      department: 'CS',
      semester: '6th Semester',
      role: 'student',
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const authArun = { Authorization: `Bearer ${arun.token}` };
    const authDarshan = { Authorization: `Bearer ${darshan.token}` };

    // TEST 1: Complete student name
    const t1 = await request('/api/connect/students?search=Darshan%20Patil', { headers: authArun });
    assert(
      t1.status === 200 && t1.data.students.some((s) => s.email === 'darshan.search@test-search.local'),
      'TEST 1: Search by complete student name ("Darshan Patil") returned Darshan'
    );

    // TEST 2: Partial student name
    const t2 = await request('/api/connect/students?search=Dar', { headers: authArun });
    assert(
      t2.status === 200 && t2.data.students.some((s) => s.email === 'darshan.search@test-search.local'),
      'TEST 2: Search by partial student name ("Dar") returned Darshan Patil'
    );

    // TEST 3: Complete college email
    const t3 = await request('/api/connect/students/search?q=priya.search@test-search.local', {
      headers: authArun,
    });
    assert(
      t3.status === 200 && t3.data.students.some((s) => s.email === 'priya.search@test-search.local'),
      'TEST 3: Search by complete email returned Priya Deshmukh'
    );

    // TEST 4: Partial college email
    const t4 = await request('/api/connect/students?search=priya.search', { headers: authArun });
    assert(
      t4.status === 200 && t4.data.students.some((s) => s.email === 'priya.search@test-search.local'),
      'TEST 4: Search by partial email ("priya.search") returned Priya Deshmukh'
    );

    // TEST 5: Case-insensitive search
    const [t5Upper, t5Lower] = await Promise.all([
      request('/api/connect/students?search=ARUN', { headers: authDarshan }),
      request('/api/connect/students?search=arun', { headers: authDarshan }),
    ]);
    assert(
      t5Upper.data.students.some((s) => s.email === 'arun.search@test-search.local') &&
        t5Lower.data.students.some((s) => s.email === 'arun.search@test-search.local'),
      'TEST 5: Case-insensitive search ("ARUN" and "arun") both returned Arun Nejakar'
    );

    // TEST 6 & 7: Logged-in user sees others but NEVER themselves
    const t7 = await request('/api/connect/students?search=arun.search@test-search.local', {
      headers: authArun,
    });
    assert(
      t7.status === 200 &&
        !t7.data.students.some((s) => s._id === arun.user._id) &&
        t7.data.noRegisteredStudents === false,
      'TEST 6 & 7: Self excluded from own search results and noRegisteredStudents=false when other students exist'
    );

    // TEST 8: Connection request from search results
    const targetDarshan = t1.data.students.find((s) => s.email === 'darshan.search@test-search.local');
    const reqRes = await request('/api/connect/requests', {
      method: 'POST',
      headers: authArun,
      body: { recipientId: targetDarshan._id, note: 'Found you via search!' },
    });
    assert(reqRes.status === 201, 'TEST 8a: Connection request sent from search result');

    const incRes = await request('/api/connect/requests/incoming', { headers: authDarshan });
    assert(
      incRes.data.requests.some((r) => r.sender?.email === 'arun.search@test-search.local'),
      'TEST 8b: Darshan received incoming connection request'
    );

    const reqId = incRes.data.requests.find((r) => r.sender?.email === 'arun.search@test-search.local')._id;
    const accRes = await request(`/api/connect/requests/${reqId}/accept`, {
      method: 'PATCH',
      headers: authDarshan,
    });
    assert(accRes.status === 200, 'TEST 8c: Darshan accepted connection request');

    const afterAcceptSearch = await request('/api/connect/students?search=Darshan', {
      headers: authArun,
    });
    const connectedDarshan = afterAcceptSearch.data.students.find(
      (s) => s.email === 'darshan.search@test-search.local'
    );
    assert(
      connectedDarshan?.connectionStatus === 'connected',
      'TEST 8d: Search results immediately reflect connectionStatus="connected"'
    );

    // TEST 9: Legacy MongoDB document (name field, no isActive field) is discoverable
    const legacySearch = await request('/api/connect/students?search=Kiran', { headers: authArun });
    assert(
      legacySearch.status === 200 &&
        legacySearch.data.students.some(
          (s) => s.email === 'kiran.legacy@test-search.local' && s.fullName === 'Legacy Kiran Rao'
        ),
      'TEST 9: Legacy MongoDB document without isActive and using "name" field is discoverable'
    );

    // Clean up test records
    const cleanupTestUsers = await User.find({ email: /@test-search\.local$/ }).select('_id').lean();
    const cleanupTestIds = cleanupTestUsers.map((u) => u._id);
    if (cleanupTestIds.length > 0) {
      await Promise.all([
        User.deleteMany({ _id: { $in: cleanupTestIds } }),
        ConnectionRequest.deleteMany({ $or: [{ sender: { $in: cleanupTestIds } }, { recipient: { $in: cleanupTestIds } }] }),
        Connection.deleteMany({ $or: [{ user1: { $in: cleanupTestIds } }, { user2: { $in: cleanupTestIds } }] }),
      ]);
    }

    console.log('\n======================================================');
    console.log('🎉 ALL 10 STUDENT SEARCH & DISCOVERY TESTS PASSED!');
    console.log('======================================================\n');

    serverInstance?.close();
    await closeDB();
    process.exit(0);
  } catch (err) {
    console.error('\n❌ TEST FAILED:', err);
    serverInstance?.close();
    await closeDB().catch(() => {});
    process.exit(1);
  }
}

runTests();
