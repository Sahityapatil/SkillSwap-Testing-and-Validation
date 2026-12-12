/**
 * SkillSwap Ledger Atomicity, Race-Condition, Video Cleanup, Security & Real-Time Sync Test Suite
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
import ExchangeRequest from './models/ExchangeRequest.js';
import Session from './models/Session.js';
import VideoRoom from './models/VideoRoom.js';
import CreditTransaction from './models/CreditTransaction.js';
import Notification from './models/Notification.js';
import { connectDB, closeDB } from './config/db.js';

const PORT = 5094;
const BASE_URL = `http://127.0.0.1:${PORT}`;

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
    throw new Error(`ASSERTION FAILED: ${message}`);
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
    const timer = setTimeout(() => reject(new Error('Socket connect timeout')), 5000);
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

function collectEvent(client, eventName, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`Timed out waiting for event: ${eventName}`)),
      timeoutMs
    );
    client.once(eventName, (payload) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });
}

async function runTests() {
  console.log('\n======================================================================');
  console.log('🧪 Running SkillSwap Ledger, Concurrency, Security & Socket.IO Tests');
  console.log('======================================================================\n');

  let aliceSocket = null;
  let bobSocket = null;

  try {
    await connectDB();
    initSocketIO(httpServer, allowedOrigins);

    await new Promise((resolve) => {
      httpServer.listen(PORT, resolve);
    });

    const aliceEmail = 'sec.alice@skillswap.edu';
    const bobEmail = 'sec.bob@skillswap.edu';
    const emails = [aliceEmail, bobEmail];

    const existingUsers = await User.find({ email: { $in: emails } }).select('_id');
    const existingIds = existingUsers.map((u) => u._id);
    if (existingIds.length > 0) {
      await Skill.deleteMany({ user: { $in: existingIds } });
      await ExchangeRequest.deleteMany({ $or: [{ requester: { $in: existingIds } }, { recipient: { $in: existingIds } }] });
      await Session.deleteMany({ $or: [{ teacher: { $in: existingIds } }, { learner: { $in: existingIds } }] });
      await VideoRoom.deleteMany({ $or: [{ host: { $in: existingIds } }, { invitedUser: { $in: existingIds } }] });
      await CreditTransaction.deleteMany({ user: { $in: existingIds } });
      await Notification.deleteMany({ recipient: { $in: existingIds } });
      await User.deleteMany({ _id: { $in: existingIds } });
    }

    // 1. Register two accounts & verify 50 starter credits
    const regAlice = await request('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Alice Security',
        age: 20,
        email: aliceEmail,
        collegeName: 'Test Tech',
        department: 'Computer Science',
        currentSemester: '5th Semester',
        studentId: 'SEC-01',
        password: 'Password123!',
        confirmPassword: 'Password123!',
        agreeToTerms: true,
      },
    });
    assert(regAlice.status === 201 && regAlice.data.user?.skillCredits === 50, `1. Alice registered with exactly 50 starter credits (status=${regAlice.status})`);

    const regBob = await request('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Bob Security',
        age: 21,
        email: bobEmail,
        collegeName: 'Test Tech',
        department: 'Information Technology',
        currentSemester: '4th Semester',
        studentId: 'SEC-02',
        password: 'Password123!',
        confirmPassword: 'Password123!',
        agreeToTerms: true,
      },
    });
    assert(regBob.status === 201 && regBob.data.user?.skillCredits === 50, `2. Bob registered with exactly 50 starter credits (status=${regBob.status})`);

    const aliceToken = regAlice.data.token;
    const bobToken = regBob.data.token;
    const aliceId = regAlice.data.user._id;
    const bobId = regBob.data.user._id;

    // 2. Role switching preserves identity & balance
    const switchTeacher = await request('/api/users/active-mode', {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { activeMode: 'teacher' },
    });
    assert(
      switchTeacher.status === 200 &&
        switchTeacher.data.user._id === aliceId &&
        switchTeacher.data.user.activeMode === 'teacher' &&
        switchTeacher.data.user.skillCredits === 50,
      '3. Role switch to teacher preserved single account ID & 50 credit balance'
    );

    // 3. Profile string currentSemester preservation + RegExp search safety + ObjectId validation
    const profRes = await request('/api/users/profile', {
      method: 'PUT',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { currentSemester: '6th Semester', bio: 'Testing semester preservation' },
    });
    assert(
      profRes.status === 200 && profRes.data.user.currentSemester === '6th Semester',
      '4. PUT /api/users/profile preserved non-numeric currentSemester string'
    );

    const redosRes = await request(`/api/skills?search=${encodeURIComponent('.*([+?$')}`, {
      headers: { Authorization: `Bearer ${bobToken}` },
    });
    assert(redosRes.status === 200 && Array.isArray(redosRes.data.skills), '5. GET /api/skills escaped unsafe RegExp search cleanly');

    const badObjId = await request('/api/skills/not-a-valid-id', {
      headers: { Authorization: `Bearer ${bobToken}` },
    });
    assert(badObjId.status === 400, '6. Malformed ObjectId parameter cleanly returns 400');

    // 4. Create skill & verify dashboard stats + public profile visibility
    const skillRes = await request('/api/skills', {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: {
        name: 'Distributed Systems Audit',
        category: 'Programming',
        proficiency: 'Advanced',
        type: 'teach',
        creditsPerHour: 20,
        description: 'Atomicity and concurrency control',
      },
    });
    assert(skillRes.status === 201, '7. Teacher created 20-credit skill');
    const skillId = skillRes.data.skill._id;

    const dashStats = await request('/api/dashboard/stats', {
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    assert(
      dashStats.status === 200 && dashStats.data.stats.teachingSkills.some((s) => s._id === skillId),
      '8. /api/dashboard/stats counts both teach and teaching skill types'
    );

    const pubProf = await request(`/api/users/${aliceId}`, {
      headers: { Authorization: `Bearer ${bobToken}` },
    });
    assert(
      pubProf.status === 200 && pubProf.data.teachingSkills.some((s) => s._id === skillId),
      '9. /api/users/:id exposes teach skills in teachingSkills'
    );

    // 5. Connect two Socket.IO clients
    aliceSocket = await connectSocket(aliceToken);
    bobSocket = await connectSocket(bobToken);
    assert(aliceSocket.connected && bobSocket.connected, '10. Two independent Socket.IO clients authenticated & connected');

    // 6. Exchange Request -> Accept -> Session + VideoRoom + Socket events
    const notifPromiseAlice = collectEvent(aliceSocket, 'notification:new');
    const reqCreate = await request('/api/requests', {
      method: 'POST',
      headers: { Authorization: `Bearer ${bobToken}` },
      body: {
        recipientId: aliceId,
        skillId,
        message: 'Teach me idempotency',
        suggestedDate: new Date(Date.now() + 86400000).toISOString().split('T')[0],
        suggestedTime: '17:00',
        durationHours: 1,
      },
    });
    assert(reqCreate.status === 201, '11. Learner created 20-credit exchange request');
    await notifPromiseAlice;

    const sessionUpdateBob = collectEvent(bobSocket, 'session:updated');
    const reqAccept = await request(`/api/requests/${reqCreate.data.request._id}/accept`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    assert(reqAccept.status === 200 && reqAccept.data.session?._id, '12. Teacher accepted request and scheduled Session + VideoRoom');
    const sessionId = reqAccept.data.session._id;
    await sessionUpdateBob;

    // 7. Validation checks on reschedule & rate
    const badResched = await request(`/api/sessions/${sessionId}/reschedule`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: { scheduledDate: 'invalid-date', scheduledTime: '19:00' },
    });
    assert(badResched.status === 400, '13. Invalid reschedule date rejected with 400');

    // Join video room via Socket.IO so we also verify video:call-ended delivery on completion
    const roomCreate = await request(`/api/video-rooms/session/${sessionId}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${bobToken}` },
    });
    assert(roomCreate.status === 200 && roomCreate.data.room?.roomId, '13b. Learner opened/fetched linked VideoRoom for session');
    bobSocket.emit('video:join-room', { roomId: roomCreate.data.room.roomId });
    await new Promise((r) => setTimeout(r, 150));

    // 8. Concurrent completeSession race-condition test + VideoRoom closure
    const walletPromiseBob = collectEvent(bobSocket, 'wallet:updated');
    const walletPromiseAlice = collectEvent(aliceSocket, 'wallet:updated');
    const callEndedPromise = collectEvent(bobSocket, 'video:call-ended');

    const [complete1, complete2] = await Promise.all([
      request(`/api/sessions/${sessionId}/complete`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${aliceToken}` },
      }),
      request(`/api/sessions/${sessionId}/complete`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${aliceToken}` },
      }),
    ]);

    const statuses = [complete1.status, complete2.status].sort();
    assert(
      statuses[0] === 200 && statuses[1] === 409,
      `14. Concurrent completeSession prevented double-spend (statuses=${statuses.join(',')})`
    );

    const [wBob, wAlice, endedPayload] = await Promise.all([
      walletPromiseBob,
      walletPromiseAlice,
      callEndedPromise,
    ]);
    assert(
      wAlice.skillCredits === 70 && wBob.skillCredits === 30,
      `15. Socket wallet:updated synced real balances (Alice=${wAlice.skillCredits}, Bob=${wBob.skillCredits})`
    );
    assert(Boolean(endedPayload?.roomId), '16. Completing session terminated linked VideoRoom and emitted video:call-ended');

    const txCount = await CreditTransaction.countDocuments({ relatedSession: sessionId });
    assert(txCount === 2, `17. Exactly 2 CreditTransaction entries exist for session (${txCount})`);

    const linkedRoom = await VideoRoom.findOne({ exchangeSession: sessionId });
    assert(linkedRoom && linkedRoom.status === 'ended', '18. Linked VideoRoom status persisted as ended in MongoDB');

    const joinEnded = await request(`/api/video-rooms/session/${sessionId}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${bobToken}` },
    });
    assert(joinEnded.status === 400, '19. Creating/joining VideoRoom for Completed session blocked with 400');

    // 9. Rating validation & Teacher Dashboard reviews check
    const badRate = await request(`/api/sessions/${sessionId}/rate`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${bobToken}` },
      body: { rating: 7, feedback: 'Out of bounds' },
    });
    assert(badRate.status === 400, '20. Rating outside 1..5 rejected with 400');

    const goodRate = await request(`/api/sessions/${sessionId}/rate`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${bobToken}` },
      body: { rating: 5, feedback: 'Crystal clear atomic guarantees!' },
    });
    assert(goodRate.status === 200, '21. Valid learner rating accepted');

    const tDash = await request('/api/dashboard/teacher', {
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    assert(
      tDash.status === 200 &&
        tDash.data.stats.studentsHelped === 1 &&
        tDash.data.stats.totalReviews === 1 &&
        tDash.data.stats.averageRating === 5 &&
        tDash.data.stats.reviews.length === 1,
      '22. Teacher dashboard reflects real studentsHelped, averageRating, and verified review'
    );

    // 10. Insufficient balance check & atomic rollback (Bob currently has 30 credits)
    const expSkillRes = await request('/api/skills', {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: {
        name: 'High Cost Architecture',
        category: 'Programming',
        proficiency: 'Advanced',
        type: 'teach',
        creditsPerHour: 40,
        description: 'Expensive mentorship session',
      },
    });
    const expSkillId = expSkillRes.data.skill._id;

    const upfrontTooExpensive = await request('/api/requests', {
      method: 'POST',
      headers: { Authorization: `Bearer ${bobToken}` },
      body: {
        recipientId: aliceId,
        skillId: expSkillId,
        message: 'Exceeds current balance',
        suggestedDate: new Date(Date.now() + 86400000).toISOString().split('T')[0],
        suggestedTime: '18:00',
        durationHours: 1,
      },
    });
    assert(upfrontTooExpensive.status === 400, '23a. Upfront request exceeding balance rejected with 400');

    // Now create a 25-credit skill while Bob has 30, accept it, then drop Bob to 10 before completion
    const medSkillRes = await request('/api/skills', {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: {
        name: 'Atomic Rollback Workshop',
        category: 'Programming',
        proficiency: 'Intermediate',
        type: 'teach',
        creditsPerHour: 25,
        description: 'Testing mid-flight insufficient credit rollback',
      },
    });
    const medSkillId = medSkillRes.data.skill._id;

    const expReq = await request('/api/requests', {
      method: 'POST',
      headers: { Authorization: `Bearer ${bobToken}` },
      body: {
        recipientId: aliceId,
        skillId: medSkillId,
        message: 'Testing insufficient balance rollback',
        suggestedDate: new Date(Date.now() + 86400000).toISOString().split('T')[0],
        suggestedTime: '18:00',
        durationHours: 1,
      },
    });
    const expAccept = await request(`/api/requests/${expReq.data.request._id}/accept`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    const expSessionId = expAccept.data.session._id;

    // Simulate Bob spending credits elsewhere leaving 10 credits (< 25 required)
    await User.findByIdAndUpdate(bobId, { $set: { skillCredits: 10 } });

    const failComplete = await request(`/api/sessions/${expSessionId}/complete`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    assert(failComplete.status === 400, '23b. Session completion rejected with 400 when learner balance insufficient at settlement');

    const rolledBackSession = await Session.findById(expSessionId);
    const aliceAfterFail = await User.findById(aliceId);
    const bobAfterFail = await User.findById(bobId);
    const failTxCount = await CreditTransaction.countDocuments({ relatedSession: expSessionId });
    assert(
      rolledBackSession.status === 'Upcoming' &&
        aliceAfterFail.skillCredits === 70 &&
        bobAfterFail.skillCredits === 10 &&
        failTxCount === 0,
      '24. Failed completion rolled back Session to Upcoming with zero partial ledger/balance changes'
    );

    // 11. Session cancellation closes linked VideoRoom cleanly
    const expRoom = await request(`/api/video-rooms/session/${expSessionId}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${bobToken}` },
    });
    bobSocket.emit('video:join-room', { roomId: expRoom.data.room.roomId });
    await new Promise((r) => setTimeout(r, 150));

    const cancelEndedPromise = collectEvent(bobSocket, 'video:call-ended');
    const cancelRes = await request(`/api/sessions/${expSessionId}/cancel`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${bobToken}` },
      body: { reason: 'Testing cancellation video cleanup' },
    });
    assert(cancelRes.status === 200, '25. Learner cancelled upcoming session');
    await cancelEndedPromise;
    const cancelledRoom = await VideoRoom.findOne({ exchangeSession: expSessionId });
    assert(cancelledRoom && cancelledRoom.status === 'ended', '26. Cancelled session terminated linked VideoRoom in DB');

    // Cleanup
    await Skill.deleteMany({ user: { $in: [aliceId, bobId] } });
    await ExchangeRequest.deleteMany({ $or: [{ requester: bobId }, { recipient: aliceId }] });
    await Session.deleteMany({ $or: [{ teacher: aliceId }, { learner: bobId }] });
    await VideoRoom.deleteMany({ $or: [{ host: aliceId }, { invitedUser: bobId }] });
    await CreditTransaction.deleteMany({ user: { $in: [aliceId, bobId] } });
    await Notification.deleteMany({ recipient: { $in: [aliceId, bobId] } });
    await User.deleteMany({ _id: { $in: [aliceId, bobId] } });

    console.log('\n======================================================================');
    console.log('🎉 ALL 26 LEDGER, CONCURRENCY, SECURITY & REAL-TIME SYNC TESTS PASSED!');
    console.log('======================================================================\n');
  } finally {
    if (aliceSocket) aliceSocket.disconnect();
    if (bobSocket) bobSocket.disconnect();
    if (httpServer.listening) {
      await new Promise((resolve) => httpServer.close(resolve));
    }
    await closeDB();
  }
}

runTests().catch((err) => {
  console.error('❌ Test suite fatal error:', err);
  process.exit(1);
});
