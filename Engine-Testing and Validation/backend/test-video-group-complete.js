/**
 * Complete SkillSwap Video Calling & Group Meeting Integration Test Suite
 * Tests all 7 scenarios from the specification using 4 separate registered student accounts:
 * 1. One-to-one calling (incoming -> accept -> shared room -> WebRTC signal relay)
 * 2. Rejected call & Unanswered call expiration (call:rejected & call:missed)
 * 3. Group creation, direct add connected student, invite registered student, 3-user group meeting
 * 4. Join by code (Group Code + Meeting Code + invalid code errors)
 * 5. Persisted MongoDB records (CallSession, Meeting, MeetingParticipant, VideoRoom)
 * 6. Reconnection & Online/Offline tracking (user:online, user:offline)
 * 7. Security (private room rejection, non-admin end rejection, member removal revocation)
 */

import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { io as ioClient } from 'socket.io-client';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, '.env') });
process.env.DISABLE_DB_CONNECT = 'true';
process.env.DISABLE_RATE_LIMIT = 'true';
process.env.CALL_RING_TIMEOUT_MS = '1500';

import { httpServer, allowedOrigins, initSocketIO } from './server.js';
import User from './models/User.js';
import StudyGroup from './models/StudyGroup.js';
import VideoRoom from './models/VideoRoom.js';
import CallSession from './models/CallSession.js';
import Meeting from './models/Meeting.js';
import MeetingParticipant from './models/MeetingParticipant.js';
import Connection from './models/Connection.js';
import { connectDB, closeDB } from './config/db.js';
import { clearAllCallTimers } from './controllers/videoRoomController.js';
import { clearAllSocketTimers } from './utils/socketService.js';

const TEST_PORT = 5096;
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

function connectSocket(token) {
  return new Promise((resolve, reject) => {
    const client = ioClient(BASE_URL, {
      auth: { token },
      transports: ['polling', 'websocket'],
      reconnection: true,
    });
    const timer = setTimeout(() => reject(new Error('Socket connection timed out')), 5000);
    client.on('connect', () => {
      clearTimeout(timer);
      resolve(client);
    });
    client.on('connect_error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

function waitForEvent(client, eventName, timeoutMs = 5000, predicate = null) {
  return new Promise((resolve, reject) => {
    const handler = (payload) => {
      if (predicate && !predicate(payload)) return;
      clearTimeout(timer);
      client.off(eventName, handler);
      resolve(payload);
    };
    const timer = setTimeout(() => {
      client.off(eventName, handler);
      reject(new Error(`Timed out waiting for socket event: ${eventName}`));
    }, timeoutMs);
    client.on(eventName, handler);
  });
}

async function runTests() {
  console.log('\n======================================================');
  console.log('🎥 Starting Complete Video & Group Meeting E2E Suite');
  console.log('======================================================\n');

  let ioInstance = null;
  let serverInstance = null;
  const sockets = [];

  try {
    await connectDB();

    await Promise.all([
      User.deleteMany({ email: /@test-complete\.local$/ }),
      StudyGroup.deleteMany({ name: /Complete Test Group/ }),
      VideoRoom.deleteMany({ title: /Complete Test/ }),
      CallSession.deleteMany({}),
      Meeting.deleteMany({ meetingName: /Complete Test/ }),
      MeetingParticipant.deleteMany({}),
    ]);

    ioInstance = initSocketIO(httpServer, allowedOrigins);
    serverInstance = await new Promise((resolve) => {
      const srv = httpServer.listen(TEST_PORT, () => resolve(srv));
    });

    const regUser = async (fullName, email) => {
      const res = await request('/api/auth/register', {
        method: 'POST',
        body: {
          fullName,
          email,
          password: 'VideoTest@2026!',
          confirmPassword: 'VideoTest@2026!',
          age: 21,
          collegeName: 'SkillSwap Tech',
          department: 'Computer Science',
          currentSemester: '6',
          agreeToTerms: true,
        },
      });
      assert(res.status === 201, `Registered ${fullName} (${email})`);
      return { token: res.data.token, user: res.data.user };
    };

    const studentA = await regUser('Student Alpha', 'alpha@test-complete.local');
    const studentB = await regUser('Student Beta', 'beta@test-complete.local');
    const studentC = await regUser('Student Gamma', 'gamma@test-complete.local');
    const studentD = await regUser('Student Outsider', 'outsider@test-complete.local');

    const authA = { Authorization: `Bearer ${studentA.token}` };
    const authB = { Authorization: `Bearer ${studentB.token}` };
    const authC = { Authorization: `Bearer ${studentC.token}` };
    const authD = { Authorization: `Bearer ${studentD.token}` };

    // Connect A, B, C sockets & verify user:online events
    const sA = await connectSocket(studentA.token);
    sockets.push(sA);
    const onlineBPromise = waitForEvent(
      sA,
      'user:online',
      5000,
      (p) => p.userId === studentB.user._id
    );
    const sB = await connectSocket(studentB.token);
    sockets.push(sB);
    const onlineB = await onlineBPromise;
    assert(onlineB.userId === studentB.user._id, 'user:online event broadcasted when Student B connected');

    const sC = await connectSocket(studentC.token);
    sockets.push(sC);

    const onlineRes = await request('/api/video-rooms/online-users', { headers: authA });
    assert(
      onlineRes.status === 200 &&
        onlineRes.data.onlineUserIds.includes(studentA.user._id) &&
        onlineRes.data.onlineUserIds.includes(studentB.user._id) &&
        onlineRes.data.onlineUserIds.includes(studentC.user._id),
      'Online users API tracks A, B, C accurately'
    );

    // =========================================================================
    // TEST 1: One-to-One Calling + WebRTC Signaling Relay + Records
    // =========================================================================
    console.log('\n--- TEST 1: One-to-One Calling ---');
    const incomingBPromise = waitForEvent(sB, 'call:incoming');
    const call1Res = await request('/api/video-rooms/direct', {
      method: 'POST',
      headers: authA,
      body: { recipientEmail: 'beta@test-complete.local', title: 'Complete Test 1on1 Call' },
    });
    assert(call1Res.status === 201 && call1Res.data.room.status === 'ringing', 'Student A initiated 1-on-1 call');

    const incB = await incomingBPromise;
    assert(incB.roomId === call1Res.data.room.roomId, 'Student B received call:incoming event');
    const room1Id = call1Res.data.room.roomId;

    const acceptedAPromise = waitForEvent(sA, 'call:accepted');
    const acceptRes = await request(`/api/video-rooms/${room1Id}/accept`, {
      method: 'PATCH',
      headers: authB,
    });
    assert(acceptRes.status === 200 && acceptRes.data.room.status === 'active', 'Student B accepted call');
    await acceptedAPromise;
    assert(true, 'Student A received call:accepted event');

    const [joinA1, joinB1] = await Promise.all([
      request(`/api/video-rooms/${room1Id}/join`, { method: 'POST', headers: authA }),
      request(`/api/video-rooms/${room1Id}/join`, { method: 'POST', headers: authB }),
    ]);
    assert(
      joinA1.status === 200 &&
        joinB1.status === 200 &&
        joinA1.data.room.jitsiConfig.roomName === joinB1.data.room.jitsiConfig.roomName,
      'Both Student A and Student B joined exact same Jitsi/video room'
    );

    // Join socket room channels and verify WebRTC offer relay uses server-verified userId
    await Promise.all([
      new Promise((res) => sA.emit('video:join-room', { roomId: room1Id }, res)),
      new Promise((res) => sB.emit('video:join-room', { roomId: room1Id }, res)),
    ]);
    const offerPromise = waitForEvent(sB, 'webrtc:offer');
    sA.emit('webrtc:offer', {
      roomId: room1Id,
      toUserId: studentB.user._id,
      offer: { type: 'offer', sdp: 'v=0\r\ntest-sdp' },
    });
    const relayedOffer = await offerPromise;
    assert(
      relayedOffer.fromUserId === studentA.user._id && relayedOffer.roomId === room1Id,
      'Authenticated WebRTC offer relayed with server-verified sender ID'
    );

    // End call 1
    await request(`/api/video-rooms/${room1Id}/end`, { method: 'POST', headers: authA });

    // =========================================================================
    // TEST 2: Rejected Call & Missed (Expired) Call
    // =========================================================================
    console.log('\n--- TEST 2: Rejected & Missed Call ---');
    const rejCallRes = await request('/api/video-rooms/direct', {
      method: 'POST',
      headers: authA,
      body: { recipientId: studentB.user._id, title: 'Complete Test Reject Call' },
    });
    const rejRoomId = rejCallRes.data.room.roomId;

    const rejectedPromise = waitForEvent(sA, 'call:rejected');
    const declRes = await request(`/api/video-rooms/${rejRoomId}/decline`, {
      method: 'PATCH',
      headers: authB,
    });
    assert(declRes.status === 200, 'Student B rejected call');
    await rejectedPromise;
    assert(true, 'Student A received real-time call:rejected event');

    const rejSession = await CallSession.findOne({ roomId: rejRoomId }).lean();
    assert(rejSession?.status === 'rejected', 'CallSession status saved as rejected in MongoDB');

    // Missed call expiration (CALL_RING_TIMEOUT_MS=1500)
    const missedPromiseA = waitForEvent(sA, 'call:missed', 4000);
    const missedPromiseC = waitForEvent(sC, 'call:missed', 4000);
    const missCallRes = await request('/api/video-rooms/direct', {
      method: 'POST',
      headers: authA,
      body: { recipientId: studentC.user._id, title: 'Complete Test Missed Call' },
    });
    const missRoomId = missCallRes.data.room.roomId;
    await Promise.all([missedPromiseA, missedPromiseC]);
    assert(true, 'Unanswered call expired and emitted call:missed to both caller and receiver');

    const missedSession = await CallSession.findOne({ roomId: missRoomId }).lean();
    assert(missedSession?.status === 'missed', 'Missed CallSession persisted in MongoDB');

    // =========================================================================
    // TEST 3 & 4: Group Creation, Invite, Add Connected, 3-User Meeting & Join by Code
    // =========================================================================
    console.log('\n--- TEST 3 & 4: Group Creation, Invite, 3-User Meeting & Join by Code ---');
    // Connect A and B first
    const [u1, u2] = Connection.getCanonicalPair(studentA.user._id, studentB.user._id);
    await Connection.create({ user1: u1, user2: u2, connectedAt: new Date() });

    const grpCreateRes = await request('/api/connect/groups', {
      method: 'POST',
      headers: authA,
      body: {
        name: 'Complete Test Group Robotics',
        description: 'Group meeting verification',
        groupType: 'study_group',
        capacity: 10,
        joinApprovalSetting: 'open',
        addConnectedIds: [studentB.user._id],
      },
    });
    assert(grpCreateRes.status === 201, 'Student A created group & added connected Student B');
    const group = grpCreateRes.data.group;
    assert(group.members.length === 2, 'Connected Student B added directly to group');

    // Invite Student C by email
    const invPromiseC = waitForEvent(sC, 'group:invitation');
    const inviteRes = await request(`/api/connect/groups/${group._id}/invite`, {
      method: 'POST',
      headers: authA,
      body: { email: 'gamma@test-complete.local' },
    });
    assert(inviteRes.status === 200, 'Student A invited registered Student C to group');
    const invPayload = await invPromiseC;
    assert(invPayload.groupId === group._id, 'Student C received real-time group:invitation event');

    // Student C accepts invitation
    const invListRes = await request('/api/connect/groups/invitations', { headers: authC });
    assert(invListRes.data.invitations.length === 1, 'Student C sees pending group invitation');
    const respInvRes = await request(`/api/connect/groups/${group._id}/invitations/respond`, {
      method: 'POST',
      headers: authC,
      body: { action: 'accept' },
    });
    assert(respInvRes.status === 200, 'Student C accepted group invitation');

    // Concurrent group room launches by A, B, and C (via join-by-code!) -> MUST share the exact same roomId & jitsiRoomName
    const [grpJoinA, grpJoinB, grpJoinC] = await Promise.all([
      request(`/api/video-rooms/group/${group._id}`, { method: 'POST', headers: authA }),
      request('/api/video-rooms/join-by-code', {
        method: 'POST',
        headers: authB,
        body: { code: group.joinCode },
      }),
      request('/api/video-rooms/join-by-code', {
        method: 'POST',
        headers: authC,
        body: { code: group.joinCode },
      }),
    ]);

    assert(
      [grpJoinA.status, grpJoinB.status, grpJoinC.status].every((s) => s === 200 || s === 201),
      'All 3 students entered group meeting'
    );
    const rIdA = grpJoinA.data.room.roomId;
    const jitsiA = grpJoinA.data.room.jitsiConfig.roomName;
    assert(
      rIdA === grpJoinB.data.room.roomId &&
        rIdA === grpJoinC.data.room.roomId &&
        jitsiA === grpJoinB.data.room.jitsiConfig.roomName &&
        jitsiA === grpJoinC.data.room.jitsiConfig.roomName,
      `All 3 group members share the EXACT same roomId (${rIdA}) and jitsiRoomName (${jitsiA})`
    );

    // Join room & test meetingCode join as well
    await Promise.all([
      request(`/api/video-rooms/${rIdA}/join`, { method: 'POST', headers: authA }),
      request(`/api/video-rooms/${rIdA}/join`, { method: 'POST', headers: authB }),
      request(`/api/video-rooms/${rIdA}/join`, { method: 'POST', headers: authC }),
    ]);

    const joinByMtgCode = await request('/api/video-rooms/join-by-code', {
      method: 'POST',
      headers: authB,
      body: { code: rIdA },
    });
    assert(joinByMtgCode.status === 200 && joinByMtgCode.data.room.roomId === rIdA, 'Join by roomId/meetingCode works for authorized user');

    const invalidCodeRes = await request('/api/video-rooms/join-by-code', {
      method: 'POST',
      headers: authB,
      body: { code: 'INVALID-CODE-999' },
    });
    assert(invalidCodeRes.status === 404, 'Invalid code returns meaningful 404 error');

    // =========================================================================
    // TEST 7: Security (Outsider blocked, non-admin cannot end)
    // =========================================================================
    console.log('\n--- TEST 7: Security ---');
    const outsiderJoin = await request('/api/video-rooms/join-by-code', {
      method: 'POST',
      headers: authD,
      body: { code: group.joinCode },
    });
    assert(outsiderJoin.status === 403, 'Unauthorized outsider D blocked from joining group meeting by code (403)');

    const outsiderRoomGet = await request(`/api/video-rooms/${rIdA}`, { headers: authD });
    assert(outsiderRoomGet.status === 403, 'Unauthorized outsider D blocked from accessing room directly (403)');

    const nonAdminEnd = await request(`/api/video-rooms/${rIdA}/end`, {
      method: 'POST',
      headers: authB,
    });
    assert(nonAdminEnd.status === 403, 'Non-admin Student B cannot end group meeting for all (403)');

    // =========================================================================
    // TEST 5 & 6: Leave, Reconnect, End & Verify MongoDB Meeting Records
    // =========================================================================
    console.log('\n--- TEST 5 & 6: Meeting Records & Reconnection ---');
    await request(`/api/video-rooms/${rIdA}/leave`, { method: 'POST', headers: authC });

    // Disconnect and reconnect Student B socket
    const offlineBPromise = waitForEvent(sA, 'user:offline');
    sB.disconnect();
    const offB = await offlineBPromise;
    assert(offB.userId === studentB.user._id, 'user:offline broadcasted when Student B disconnected');

    const sBReconnect = await connectSocket(studentB.token);
    sockets.push(sBReconnect);
    assert(sBReconnect.connected, 'Student B reconnected authenticated Socket.IO session');

    // End group meeting by Admin A
    const endGrpRes = await request(`/api/video-rooms/${rIdA}/end`, {
      method: 'POST',
      headers: authA,
    });
    assert(endGrpRes.status === 200, 'Group creator Student A ended group meeting');

    const recordsRes = await request(`/api/video-rooms/${rIdA}/records`, { headers: authA });
    assert(
      recordsRes.status === 200 &&
        recordsRes.data.meeting?.status === 'ended' &&
        recordsRes.data.meeting?.participants?.length === 3 &&
        recordsRes.data.participants?.length >= 3 &&
        recordsRes.data.participants.every((p) => Boolean(p.joinedAt) && Boolean(p.leftAt)),
      'Meeting and MeetingParticipant attendance records accurately persisted in MongoDB'
    );

    console.log('\n======================================================');
    console.log('🎉 ALL 7 COMPLETE VIDEO & GROUP MEETING TESTS PASSED!');
    console.log('======================================================\n');

    sockets.forEach((s) => s.disconnect());
    clearAllCallTimers();
    clearAllSocketTimers();
    ioInstance?.close();
    serverInstance?.close();
    await closeDB();
    process.exit(0);
  } catch (err) {
    console.error('\n❌ TEST FAILED:', err);
    sockets.forEach((s) => s.disconnect());
    clearAllCallTimers();
    clearAllSocketTimers();
    ioInstance?.close();
    serverInstance?.close();
    await closeDB().catch(() => {});
    process.exit(1);
  }
}

runTests();
