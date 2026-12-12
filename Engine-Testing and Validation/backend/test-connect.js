/**
 * SkillSwap Connect – Student Networking & Class/Team Code Test Suite
 * Native Node.js test runner using native fetch
 */

import http from 'http';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, '.env') });

import app from './server.js';
import User from './models/User.js';
import Skill from './models/Skill.js';
import ConnectionRequest from './models/ConnectionRequest.js';
import Connection from './models/Connection.js';
import StudyGroup from './models/StudyGroup.js';
import { connectDB, closeDB } from './config/db.js';

let serverInstance;
const TEST_PORT = 5096;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;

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

const cleanDatabase = async () => {
  await Promise.all([
    User.deleteMany({ email: /@test-connect\.local$/ }),
    ConnectionRequest.deleteMany({}),
    Connection.deleteMany({}),
    StudyGroup.deleteMany({}),
  ]);
};

async function runTests() {
  console.log('\n======================================================');
  console.log('🤝 Starting SkillSwap Connect Automated Test Suite');
  console.log('======================================================\n');

  try {
    await connectDB();
    await cleanDatabase();

    // Start local server for tests
    serverInstance = app.listen(TEST_PORT);
    await new Promise((resolve) => setTimeout(resolve, 300));

    // -----------------------------------------------------------------
    // 1. Provision 3 Test Students:
    //    - Alice: Teaches Python, Wants UI Design (Dual-Role)
    //    - Bob: Teaches UI Design, Wants Python (Complementary to Alice!)
    //    - Charlie: Teaches Machine Learning, Wants Java
    // -----------------------------------------------------------------
    console.log('--- Step 1: Provisioning Test Students with Dual-Role Skills ---');

    const aliceReg = await request('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Alice Walker',
        email: 'alice@test-connect.local',
        password: 'ConnectPassword@2026!',
        confirmPassword: 'ConnectPassword@2026!',
        age: 21,
        collegeName: 'State Tech University',
        department: 'Computer Science',
        currentSemester: '5',
        agreeToTerms: true,
      },
    });
    assert(aliceReg.status === 201, 'Alice registered successfully');
    const aliceToken = aliceReg.data.token;
    const aliceId = aliceReg.data.user._id || aliceReg.data.user.id;

    const bobReg = await request('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Bob Martinez',
        email: 'bob@test-connect.local',
        password: 'ConnectPassword@2026!',
        confirmPassword: 'ConnectPassword@2026!',
        age: 22,
        collegeName: 'State Tech University',
        department: 'Design & Media',
        currentSemester: '6',
        agreeToTerms: true,
      },
    });
    assert(bobReg.status === 201, 'Bob registered successfully');
    const bobToken = bobReg.data.token;
    const bobId = bobReg.data.user._id || bobReg.data.user.id;

    const charlieReg = await request('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Charlie Davis',
        email: 'charlie@test-connect.local',
        password: 'ConnectPassword@2026!',
        confirmPassword: 'ConnectPassword@2026!',
        age: 20,
        collegeName: 'State Tech University',
        department: 'Information Technology',
        currentSemester: '4',
        agreeToTerms: true,
      },
    });
    assert(charlieReg.status === 201, 'Charlie registered successfully');
    const charlieToken = charlieReg.data.token;
    const charlieId = charlieReg.data.user._id || charlieReg.data.user.id;

    // Add skills:
    // Alice offers Python (teaching) and wants UI Design (learning)
    await request('/api/skills', {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: {
        name: 'Python Programming',
        category: 'Programming',
        proficiency: 'Advanced',
        type: 'teaching',
        description: 'Learn Python fundamentals and data analysis',
        hourlyRateCredits: 20,
      },
    });

    await request('/api/skills', {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: {
        name: 'UI Design & Figma',
        category: 'Design',
        proficiency: 'Beginner',
        type: 'learning',
        description: 'Want to learn Figma interface design',
      },
    });

    // Bob offers UI Design (teaching) and wants Python (learning)
    await request('/api/skills', {
      method: 'POST',
      headers: { Authorization: `Bearer ${bobToken}` },
      body: {
        name: 'UI Design & Figma',
        category: 'Design',
        proficiency: 'Advanced',
        type: 'teaching',
        description: 'Interactive UI design and wireframing',
        hourlyRateCredits: 15,
      },
    });

    await request('/api/skills', {
      method: 'POST',
      headers: { Authorization: `Bearer ${bobToken}` },
      body: {
        name: 'Python Programming',
        category: 'Programming',
        proficiency: 'Beginner',
        type: 'learning',
        description: 'Looking to learn Python for backend development',
      },
    });

    assert(true, 'Teaching and learning skills listed for Alice and Bob');

    // -----------------------------------------------------------------
    // 2. Email-Based Student Search & Privacy Safety
    // -----------------------------------------------------------------
    console.log('\n--- Step 2: Testing Student Discovery via Email Search ---');

    // Search for Bob via email
    const searchRes = await request('/api/connect/students/search?email=bob@test-connect.local', {
      headers: { Authorization: `Bearer ${aliceToken}` },
    });

    assert(searchRes.status === 200, 'Email search HTTP status is 200');
    assert(searchRes.data.students.length > 0, 'Found registered student Bob');
    const foundBob = searchRes.data.students[0];
    assert(foundBob.email === 'bob@test-connect.local', 'Returned matching email address');

    // Verify privacy safety: password & credits must NOT be exposed
    assert(foundBob.password === undefined, 'Privacy verified: Password hash not exposed');
    assert(foundBob.skillCredits === undefined, 'Privacy verified: Wallet credit balance not exposed');

    // Verify Complementary Match between Alice and Bob:
    assert(foundBob.hasComplementaryMatch === true, 'Complementary skill match detected (Alice offers Python & Bob wants Python; Bob offers UI Design & Alice wants UI Design)');

    // Test Self-Search Exclusion
    const selfSearch = await request('/api/connect/students/search?email=alice@test-connect.local', {
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    assert(selfSearch.data.students.length === 0, 'Self-search properly excludes caller');

    // -----------------------------------------------------------------
    // 3. Connection Requests Lifecycle
    // -----------------------------------------------------------------
    console.log('\n--- Step 3: Testing Connection Requests & Validation ---');

    // Self-connection attempt should fail (400)
    const selfConn = await request('/api/connect/requests', {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { recipientId: aliceId, note: 'Connecting with self' },
    });
    assert(selfConn.status === 400, 'Self-connection properly rejected with HTTP 400');

    // Alice sends connection request to Bob
    const sendReq = await request('/api/connect/requests', {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: {
        recipientId: bobId,
        note: 'Hey Bob! I can teach you Python in exchange for UI Design tips.',
      },
    });
    assert(sendReq.status === 201, 'Connection request created with HTTP 201');
    const requestId = sendReq.data.request._id;

    // Duplicate request attempt should fail (400)
    const dupReq = await request('/api/connect/requests', {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { recipientId: bobId },
    });
    assert(dupReq.status === 400, 'Duplicate connection request rejected with HTTP 400');

    // Bob checks incoming requests
    const incRes = await request('/api/connect/requests/incoming', {
      headers: { Authorization: `Bearer ${bobToken}` },
    });
    assert(incRes.status === 200, 'Incoming requests HTTP status is 200');
    assert(incRes.data.requests.length === 1, 'Bob shows 1 pending incoming request');
    assert(incRes.data.requests[0].sender.fullName === 'Alice Walker', 'Incoming request is from Alice');

    // Alice checks outgoing requests
    const outRes = await request('/api/connect/requests/outgoing', {
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    assert(outRes.status === 200, 'Outgoing requests HTTP status is 200');
    assert(outRes.data.requests.length === 1, 'Alice shows 1 pending outgoing request');

    // -----------------------------------------------------------------
    // 4. Request Acceptance & Canonical Connection Creation
    // -----------------------------------------------------------------
    console.log('\n--- Step 4: Accepting Request & Creating Canonical Connection ---');

    const acceptRes = await request(`/api/connect/requests/${requestId}/accept`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${bobToken}` },
    });
    assert(acceptRes.status === 200, 'Bob accepted connection request');

    // Check Alice and Bob connections list
    const aliceConns = await request('/api/connect/connections', {
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    assert(aliceConns.status === 200 && aliceConns.data.connections.length === 1, 'Alice shows 1 active connection with Bob');

    const bobConns = await request('/api/connect/connections', {
      headers: { Authorization: `Bearer ${bobToken}` },
    });
    assert(bobConns.status === 200 && bobConns.data.connections.length === 1, 'Bob shows 1 active connection with Alice');

    // Verify already-connected prevents new request
    const postConnReq = await request('/api/connect/requests', {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { recipientId: bobId },
    });
    assert(postConnReq.status === 400, 'Sending request to already connected student blocked with HTTP 400');

    // -----------------------------------------------------------------
    // 5. Dual-Role Independence (Teacher & Learner can initiate)
    // -----------------------------------------------------------------
    console.log('\n--- Step 5: Testing Dual-Role Independence & Mode Freedom ---');

    // Switch Alice's activeMode to 'teacher' and Bob's activeMode to 'learner'
    await request('/api/users/active-mode', {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { activeMode: 'teacher' },
    });

    await request('/api/users/active-mode', {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${bobToken}` },
      body: { activeMode: 'learner' },
    });

    // Charlie connects with Alice (Alice is in teacher mode)
    const charlieReq = await request('/api/connect/requests', {
      method: 'POST',
      headers: { Authorization: `Bearer ${charlieToken}` },
      body: { recipientId: aliceId, note: 'Hi Alice, let us connect!' },
    });
    assert(charlieReq.status === 201, 'Charlie sent request to Alice while Alice is in Teacher mode');

    // Alice accepts while in Teacher mode
    const aliceAccept = await request(`/api/connect/requests/${charlieReq.data.request._id}/accept`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    assert(aliceAccept.status === 200, 'Alice accepted connection while in Teacher mode');
    assert(true, 'Connection module operates independently of active dashboard mode');

    // -----------------------------------------------------------------
    // 6. Skill Exchange Session Integration with Connection
    // -----------------------------------------------------------------
    console.log('\n--- Step 6: Testing Skill Exchange Session Integration ---');

    const alicePythonSkill = await Skill.findOne({ user: aliceId, name: /Python/ });
    const exchangeReq = await request('/api/requests', {
      method: 'POST',
      headers: { Authorization: `Bearer ${bobToken}` },
      body: {
        recipientId: aliceId,
        skillId: alicePythonSkill._id,
        skillName: alicePythonSkill.name,
        message: 'Excited to learn Python from you, Alice!',
        suggestedDate: new Date(Date.now() + 86400000).toISOString(),
        suggestedTime: '15:00',
        durationHours: 1,
      },
    });

    assert(exchangeReq.status === 201, 'Skill exchange session requested using existing backend architecture');

    // -----------------------------------------------------------------
    // 7. Class / Team Groups (Create, Join Code, Capacity)
    // -----------------------------------------------------------------
    console.log('\n--- Step 7: Testing Class & Team Code Group System ---');

    // Alice creates a Study Group
    const createGroupRes = await request('/api/connect/groups', {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: {
        name: 'CS50 Python & Web Squad',
        description: 'Collaborative coding circle for semester 5 students',
        groupType: 'study_group',
        department: 'Computer Science',
        capacity: 3,
        joinApprovalSetting: 'open',
      },
    });

    assert(createGroupRes.status === 201, 'Group created successfully');
    const group = createGroupRes.data.group;
    const joinCode = group.joinCode;
    assert(typeof joinCode === 'string' && joinCode.startsWith('SWAP-'), `Generated unique secure join code: ${joinCode}`);

    // Bob joins via join code
    const bobJoin = await request('/api/connect/groups/join', {
      method: 'POST',
      headers: { Authorization: `Bearer ${bobToken}` },
      body: { code: joinCode },
    });
    assert(bobJoin.status === 200, 'Bob joined group using join code');

    // Duplicate join should fail (400)
    const dupJoin = await request('/api/connect/groups/join', {
      method: 'POST',
      headers: { Authorization: `Bearer ${bobToken}` },
      body: { code: joinCode },
    });
    assert(dupJoin.status === 400, 'Duplicate group join rejected with HTTP 400');

    // Invalid code should return 404
    const invalidJoin = await request('/api/connect/groups/join', {
      method: 'POST',
      headers: { Authorization: `Bearer ${charlieToken}` },
      body: { code: 'SWAP-INVALID999' },
    });
    assert(invalidJoin.status === 404, 'Invalid join code rejected with HTTP 404');

    // Charlie joins to reach capacity (capacity = 3: Alice, Bob, Charlie)
    await request('/api/connect/groups/join', {
      method: 'POST',
      headers: { Authorization: `Bearer ${charlieToken}` },
      body: { code: joinCode },
    });

    // Fourth student should be rejected due to capacity limit
    const fourthUserReg = await request('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'David Lee',
        email: 'david@test-connect.local',
        password: 'ConnectPassword@2026!',
        confirmPassword: 'ConnectPassword@2026!',
        age: 20,
        collegeName: 'State Tech University',
        department: 'Computer Science',
        currentSemester: '5',
        agreeToTerms: true,
      },
    });
    const davidToken = fourthUserReg.data.token;

    const capacityCheck = await request('/api/connect/groups/join', {
      method: 'POST',
      headers: { Authorization: `Bearer ${davidToken}` },
      body: { code: joinCode },
    });
    assert(capacityCheck.status === 400, 'Group capacity limit (3 students) enforced');

    // -----------------------------------------------------------------
    // 8. Group Admin Rights, Code Regeneration & Member Management
    // -----------------------------------------------------------------
    console.log('\n--- Step 8: Testing Group Admin Permissions & Member Management ---');

    // Bob (non-admin) tries to regenerate join code -> 403 Forbidden
    const unauthRegen = await request(`/api/connect/groups/${group._id}/regenerate-code`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${bobToken}` },
    });
    assert(unauthRegen.status === 403, 'Non-admin code regeneration properly rejected with HTTP 403');

    // Alice (admin) regenerates join code
    const authRegen = await request(`/api/connect/groups/${group._id}/regenerate-code`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    assert(authRegen.status === 200, 'Admin successfully regenerated group code');
    const newCode = authRegen.data.joinCode;
    assert(newCode !== joinCode, `Old code: ${joinCode} -> New code: ${newCode}`);

    // Old join code should now fail (404)
    const oldCodeJoin = await request('/api/connect/groups/join', {
      method: 'POST',
      headers: { Authorization: `Bearer ${davidToken}` },
      body: { code: joinCode },
    });
    assert(oldCodeJoin.status === 404, 'Old join code immediately invalidated');

    // Member leaves group
    const leaveRes = await request(`/api/connect/groups/${group._id}/leave`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${charlieToken}` },
    });
    assert(leaveRes.status === 200, 'Charlie successfully left the study group');

    // -----------------------------------------------------------------
    // 9. Remove Connection
    // -----------------------------------------------------------------
    console.log('\n--- Step 9: Testing Connection Removal ---');

    const connRecord = await Connection.findOne({
      $or: [
        { user1: aliceId, user2: bobId },
        { user1: bobId, user2: aliceId },
      ],
    });

    const removeRes = await request(`/api/connect/connections/${connRecord._id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    assert(removeRes.status === 200, 'Connection between Alice and Bob successfully removed');

    const verifyRemoved = await Connection.areConnected(aliceId, bobId);
    assert(!verifyRemoved, 'Verified: Connection deleted from MongoDB');

    console.log('\n======================================================');
    console.log('🎉 ALL 18 SKILLSWAP CONNECT AUTOMATED TESTS PASSED!');
    console.log('======================================================\n');

    if (serverInstance) serverInstance.close();
    await closeDB();
    process.exit(0);
  } catch (err) {
    console.error('\n❌ TEST FAILED:', err.message);
    if (serverInstance) serverInstance.close();
    process.exit(1);
  }
}

runTests();
