/**
 * SkillSwap Live Video Rooms & Socket.IO End-to-End Integration Test Suite
 * Verifies:
 * 1. Authenticated Socket.IO connections for two separate accounts + rejection of unauthenticated sockets
 * 2. 1-on-1 Email ID video call: initiate -> real-time Socket.IO invite -> accept -> shared Jitsi room -> leave/rejoin -> end call
 * 3. Class/Team Code group video class: strict membership check -> join by code -> shared Jitsi room -> dynamic member removal revocation -> admin-only end call
 * 4. Accepted ExchangeRequest -> automatic VideoRoom linking on Session + Socket.IO notification
 * 5. Connect ExchangeRequest bugfix (profile-only skill & duplicate check)
 */

import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { io as ioClient } from 'socket.io-client';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, '.env') });

import app, { httpServer, allowedOrigins, initSocketIO } from './server.js';
import User from './models/User.js';
import Skill from './models/Skill.js';
import StudyGroup from './models/StudyGroup.js';
import Session from './models/Session.js';
import ExchangeRequest from './models/ExchangeRequest.js';
import VideoRoom from './models/VideoRoom.js';
import { connectDB, closeDB } from './config/db.js';

const TEST_PORT = 5095;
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
      transports: ['websocket'],
      reconnection: false,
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

function waitForEvent(client, eventName, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timed out waiting for socket event: ${eventName}`)), timeoutMs);
    client.once(eventName, (payload) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });
}

async function runTests() {
  console.log('\n======================================================');
  console.log('🎥 Starting SkillSwap Video Room & Socket.IO Test Suite');
  console.log('======================================================\n');

  let ioInstance = null;
  let serverInstance = null;
  let aliceSocket = null;
  let bobSocket = null;

  try {
    await connectDB();

    await Promise.all([
      User.deleteMany({ email: /@test-video\.local$/ }),
      VideoRoom.deleteMany({}),
      StudyGroup.deleteMany({ name: /Test Video Class/ }),
    ]);

    ioInstance = initSocketIO(httpServer, allowedOrigins);
    serverInstance = await new Promise((resolve) => {
      const srv = httpServer.listen(TEST_PORT, () => resolve(srv));
    });

    // 1. Register three separate accounts: Alice, Bob, Charlie
    const regUser = async (fullName, email, skillsOffered = []) => {
      const res = await request('/api/auth/register', {
        method: 'POST',
        body: {
          fullName,
          email,
          password: 'VideoTest@2026!',
          confirmPassword: 'VideoTest@2026!',
          age: 21,
          collegeName: 'Test Engineering College',
          department: 'Computer Science',
          currentSemester: '6',
          agreeToTerms: true,
        },
      });
      assert(res.status === 201, `Registered ${fullName} (${email})`);
      if (skillsOffered.length > 0) {
        await User.findByIdAndUpdate(res.data.user._id, { skillsOffered });
      }
      return { token: res.data.token, user: res.data.user };
    };

    const alice = await regUser('Alice Mentor', 'alice@test-video.local', ['System Design']);
    const bob = await regUser('Bob Learner', 'bob@test-video.local');
    const charlie = await regUser('Charlie Outsider', 'charlie@test-video.local');

    const authAlice = { Authorization: `Bearer ${alice.token}` };
    const authBob = { Authorization: `Bearer ${bob.token}` };
    const authCharlie = { Authorization: `Bearer ${charlie.token}` };

    // 2. Verify Socket.IO auth & connections
    let unauthRejected = false;
    try {
      await connectSocket('invalid.jwt.token');
    } catch {
      unauthRejected = true;
    }
    assert(unauthRejected, 'Unauthenticated/invalid Socket.IO connection rejected');

    aliceSocket = await connectSocket(alice.token);
    bobSocket = await connectSocket(bob.token);
    assert(aliceSocket.connected && bobSocket.connected, 'Authenticated Socket.IO connections established for Alice & Bob');

    // 3. Scenario 1: Private 1-on-1 Video Call via Email ID
    console.log('\n--- Scenario 1: Direct Email ID Video Call ---');
    const incomingPromise = waitForEvent(bobSocket, 'video:incoming-call');

    const callRes = await request('/api/video-rooms/direct', {
      method: 'POST',
      headers: authAlice,
      body: { recipientEmail: 'bob@test-video.local', title: 'Python Debugging Session' },
    });
    assert(callRes.status === 201 && callRes.data.room.status === 'ringing', 'Alice initiated 1-on-1 video call by email (status: ringing)');
    assert(!callRes.data.room.jitsiConfig, 'jitsiConfig is NOT exposed while call is ringing');

    const incomingPayload = await incomingPromise;
    assert(
      incomingPayload.roomId === callRes.data.room.roomId && incomingPayload.caller.email === 'alice@test-video.local',
      'Bob received real-time Socket.IO video:incoming-call notification'
    );

    const directRoomId = callRes.data.room.roomId;

    // Unauthorized outsider Charlie cannot view or accept
    const charlieGet = await request(`/api/video-rooms/${directRoomId}`, { headers: authCharlie });
    assert(charlieGet.status === 403, 'Unauthorized user Charlie blocked from private video room (HTTP 403)');

    const charlieAccept = await request(`/api/video-rooms/${directRoomId}/accept`, {
      method: 'PATCH',
      headers: authCharlie,
    });
    assert(charlieAccept.status === 403, 'Unauthorized user Charlie cannot accept call (HTTP 403)');

    // Bob accepts -> Alice gets real-time video:call-accepted
    const acceptedPromise = waitForEvent(aliceSocket, 'video:call-accepted');
    const bobAcceptRes = await request(`/api/video-rooms/${directRoomId}/accept`, {
      method: 'PATCH',
      headers: authBob,
    });
    assert(bobAcceptRes.status === 200 && bobAcceptRes.data.room.status === 'active', 'Bob accepted call (status: active)');
    const acceptedPayload = await acceptedPromise;
    assert(acceptedPayload.roomId === directRoomId, 'Alice received real-time Socket.IO video:call-accepted event');

    // Both Alice and Bob join the room and receive identical jitsiRoomName
    const aliceJoin = await request(`/api/video-rooms/${directRoomId}/join`, {
      method: 'POST',
      headers: authAlice,
    });
    const bobJoin = await request(`/api/video-rooms/${directRoomId}/join`, {
      method: 'POST',
      headers: authBob,
    });
    assert(aliceJoin.status === 200 && bobJoin.status === 200, 'Both Alice and Bob joined the active VideoRoom');
    assert(
      aliceJoin.data.room.jitsiConfig?.roomName &&
        aliceJoin.data.room.jitsiConfig.roomName === bobJoin.data.room.jitsiConfig?.roomName,
      `Both participants share the exact same Jitsi roomName (${aliceJoin.data.room.jitsiConfig.roomName})`
    );

    // Leave & rejoin persistence
    const aliceLeave = await request(`/api/video-rooms/${directRoomId}/leave`, {
      method: 'POST',
      headers: authAlice,
    });
    assert(aliceLeave.status === 200, 'Alice left room without ending session');
    const aliceRejoin = await request(`/api/video-rooms/${directRoomId}/join`, {
      method: 'POST',
      headers: authAlice,
    });
    assert(aliceRejoin.status === 200, 'Alice successfully rejoined active room');

    // End call -> real-time notification + subsequent join blocked
    const endedPromise = waitForEvent(aliceSocket, 'video:call-ended');
    const bobEnd = await request(`/api/video-rooms/${directRoomId}/end`, {
      method: 'POST',
      headers: authBob,
    });
    assert(bobEnd.status === 200, 'Bob ended the 1-on-1 call');
    await endedPromise;
    assert(true, 'Alice received real-time Socket.IO video:call-ended notification');

    const postEndJoin = await request(`/api/video-rooms/${directRoomId}/join`, {
      method: 'POST',
      headers: authAlice,
    });
    assert(postEndJoin.status === 400, 'Rejoining an ended video room is blocked (HTTP 400)');

    // 4. Scenario 2: Class / Team Code Group Video Room with Strict Membership
    console.log('\n--- Scenario 2: Class/Team Code Group Video Room ---');
    const groupCreate = await request('/api/connect/groups', {
      method: 'POST',
      headers: authAlice,
      body: {
        name: 'Test Video Class CS101',
        groupType: 'class',
        capacity: 10,
        joinApprovalSetting: 'open',
      },
    });
    assert(groupCreate.status === 201, 'Alice created Class group with join code');
    const group = groupCreate.data.group;

    // Non-member Bob cannot join video room before joining group
    const nonMemberCodeJoin = await request('/api/video-rooms/join-by-code', {
      method: 'POST',
      headers: authBob,
      body: { code: group.joinCode },
    });
    assert(nonMemberCodeJoin.status === 403 && nonMemberCodeJoin.data.requiresGroupJoin === true, 'Non-member blocked from Class Code video room (HTTP 403)');

    // Bob joins the group via Class Code, then enters video room
    const bobJoinGroup = await request('/api/connect/groups/join', {
      method: 'POST',
      headers: authBob,
      body: { code: group.joinCode },
    });
    assert(bobJoinGroup.status === 200, 'Bob joined Class group using code');

    const bobVideoByCode = await request('/api/video-rooms/join-by-code', {
      method: 'POST',
      headers: authBob,
      body: { code: group.joinCode },
    });
    assert(bobVideoByCode.status === 201, 'Authorized group member Bob created/entered Class VideoRoom');

    const aliceVideoGroup = await request(`/api/video-rooms/group/${group._id}`, {
      method: 'POST',
      headers: authAlice,
    });
    assert(
      aliceVideoGroup.status === 200 &&
        aliceVideoGroup.data.room.jitsiConfig.roomName === bobVideoByCode.data.room.jitsiConfig.roomName,
      'Alice entered the exact same Class VideoRoom as Bob'
    );

    const groupRoomId = aliceVideoGroup.data.room.roomId;

    // Outsider Charlie blocked from group room
    const charlieGroupGet = await request(`/api/video-rooms/${groupRoomId}`, { headers: authCharlie });
    assert(charlieGroupGet.status === 403, 'Non-member Charlie blocked from group VideoRoom (HTTP 403)');

    // Non-admin Bob cannot end group class for everyone
    const bobGroupEnd = await request(`/api/video-rooms/${groupRoomId}/end`, {
      method: 'POST',
      headers: authBob,
    });
    assert(bobGroupEnd.status === 403, 'Non-admin group member cannot end group class for all (HTTP 403)');

    // Removing Bob from group immediately revokes his video room access
    const removeBob = await request(`/api/connect/groups/${group._id}/members/${bob.user._id}`, {
      method: 'DELETE',
      headers: authAlice,
    });
    assert(removeBob.status === 200, 'Admin Alice removed Bob from group');
    const bobAfterRemoval = await request(`/api/video-rooms/${groupRoomId}`, { headers: authBob });
    assert(bobAfterRemoval.status === 403, 'Removed member Bob immediately loses access to group VideoRoom (HTTP 403)');

    // Admin Alice ends group class
    const aliceGroupEnd = await request(`/api/video-rooms/${groupRoomId}/end`, {
      method: 'POST',
      headers: authAlice,
    });
    assert(aliceGroupEnd.status === 200, 'Admin Alice ended group class VideoRoom');

    // 5. Scenario 3: ExchangeRequest Accepted -> Linked Session VideoRoom + Connect Bugfix
    console.log('\n--- Scenario 3: ExchangeRequest -> Session VideoRoom & Connect Bugfix ---');
    // Bob requests Alice's profile-only skill 'System Design' (without skillId)
    const exReq = await request('/api/requests', {
      method: 'POST',
      headers: authBob,
      body: {
        recipientId: alice.user._id,
        skillName: 'System Design',
        message: 'Would love a 1-on-1 architecture review!',
        suggestedDate: new Date(Date.now() + 86400000).toISOString(),
        suggestedTime: '17:00',
        durationHours: 1,
      },
    });
    assert(exReq.status === 201, 'Connect profile-only skill exchange request succeeded (Connect 404 bug fixed)');

    // Duplicate check works even without skillId
    const dupExReq = await request('/api/requests', {
      method: 'POST',
      headers: authBob,
      body: {
        recipientId: alice.user._id,
        skillName: 'System Design',
        message: 'Duplicate check',
        suggestedDate: new Date(Date.now() + 86400000).toISOString(),
        suggestedTime: '17:00',
        durationHours: 1,
      },
    });
    assert(dupExReq.status === 409, 'Duplicate exchange request properly blocked with HTTP 409');

    const sessionRoomReadyPromise = waitForEvent(bobSocket, 'video:session-room-ready');
    const acceptEx = await request(`/api/requests/${exReq.data.request._id}/accept`, {
      method: 'PATCH',
      headers: authAlice,
    });
    assert(
      acceptEx.status === 200 &&
        acceptEx.data.session?.meetingLink?.startsWith('/room/') &&
        acceptEx.data.roomId,
      `Accepting ExchangeRequest auto-created linked VideoRoom (${acceptEx.data.roomId})`
    );
    await sessionRoomReadyPromise;
    assert(true, 'Bob received real-time video:session-room-ready notification');

    const aliceExJoin = await request(`/api/video-rooms/${acceptEx.data.roomId}/join`, {
      method: 'POST',
      headers: authAlice,
    });
    const bobExJoin = await request(`/api/video-rooms/${acceptEx.data.roomId}/join`, {
      method: 'POST',
      headers: authBob,
    });
    assert(
      aliceExJoin.status === 200 &&
        bobExJoin.status === 200 &&
        aliceExJoin.data.room.jitsiConfig.roomName === bobExJoin.data.room.jitsiConfig.roomName,
      'Teacher & Learner joined the same Exchange Session VideoRoom'
    );

    // 6. History & secret protection check
    const historyRes = await request('/api/video-rooms/history', { headers: authAlice });
    assert(
      historyRes.status === 200 &&
        historyRes.data.rooms.length >= 3 &&
        historyRes.data.rooms.every((r) => r.jitsiRoomName === undefined),
      'History persisted in MongoDB and never leaks raw jitsiRoomName in list endpoint'
    );

    console.log('\n======================================================');
    console.log('🎉 ALL VIDEO ROOM & SOCKET.IO INTEGRATION TESTS PASSED!');
    console.log('======================================================\n');

    aliceSocket?.disconnect();
    bobSocket?.disconnect();
    ioInstance?.close();
    serverInstance?.close();
    await closeDB();
    process.exit(0);
  } catch (err) {
    console.error('\n❌ TEST FAILED:', err);
    aliceSocket?.disconnect();
    bobSocket?.disconnect();
    ioInstance?.close();
    serverInstance?.close();
    await closeDB().catch(() => {});
    process.exit(1);
  }
}

runTests();
