import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, '.env') });
dotenv.config();

import app from './server.js';
import User from './models/User.js';
import PasswordReset from './models/PasswordReset.js';
import { verifyHashedOTP } from './utils/tokenService.js';

let serverInstance;
const PORT = 5055; // Dedicated test port
const BASE_URL = `http://localhost:${PORT}/api/auth`;

async function testHttpEndpoints() {
  console.log('\n======================================================');
  console.log('🌐 SkillSwap End-to-End HTTP API Integration Test Suite');
  console.log('======================================================\n');

  try {
    // Start test server
    serverInstance = app.listen(PORT);
    console.log(`[Test Server] Running on http://localhost:${PORT}`);

    // Wait 2 seconds for MongoDB connection to initialize
    await new Promise((resolve) => setTimeout(resolve, 2000));

    const timestamp = Date.now();
    const testStudent = {
      fullName: 'Darshan S Patil',
      age: 20,
      email: `darshan.${timestamp}@kle.edu`,
      collegeName: 'KLE Technological University',
      department: 'Bachelor of Computer Applications (BCA)',
      currentSemester: 'Semester 4',
      phoneNumber: '+91 9876543210',
      password: 'StrongPassword@2026',
      confirmPassword: 'StrongPassword@2026',
      agreeToTerms: true,
    };

    // 1. Test POST /api/auth/register
    console.log('[HTTP Test 1] POST /api/auth/register');
    const regRes = await fetch(`${BASE_URL}/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(testStudent),
    });
    const regData = await regRes.json();
    if (regRes.status !== 201 || !regData.token) {
      throw new Error(`Register failed with status ${regRes.status}: ${JSON.stringify(regData)}`);
    }
    console.log('✅ Registration returned 201 Created.');
    console.log(`   User: ${regData.user.fullName} (${regData.user.email})`);
    console.log(`   Role: ${regData.user.role}, Skill Credits: ${regData.user.skillCredits}`);
    const studentToken = regData.token;

    // 2. Test Duplicate Email Prevention
    console.log('\n[HTTP Test 2] POST /api/auth/register (Duplicate Email)');
    const dupRes = await fetch(`${BASE_URL}/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(testStudent),
    });
    const dupData = await dupRes.json();
    if (dupRes.status !== 409) {
      throw new Error(`Expected 409 Conflict, got ${dupRes.status}`);
    }
    console.log('✅ Duplicate registration correctly rejected with 409 Conflict:', dupData.message);

    // 3. Test POST /api/auth/login (Success)
    console.log('\n[HTTP Test 3] POST /api/auth/login (Valid credentials)');
    const loginRes = await fetch(`${BASE_URL}/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: testStudent.email,
        password: testStudent.password,
        rememberMe: true,
      }),
    });
    const loginData = await loginRes.json();
    if (loginRes.status !== 200 || !loginData.token) {
      throw new Error(`Login failed with status ${loginRes.status}: ${JSON.stringify(loginData)}`);
    }
    console.log('✅ Login succeeded with 200 OK:', loginData.message);

    // 4. Test POST /api/auth/login (Wrong Password)
    console.log('\n[HTTP Test 4] POST /api/auth/login (Wrong password)');
    const badLoginRes = await fetch(`${BASE_URL}/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: testStudent.email,
        password: 'IncorrectPassword!999',
      }),
    });
    const badLoginData = await badLoginRes.json();
    if (badLoginRes.status !== 401) {
      throw new Error(`Expected 401 Unauthorized, got ${badLoginRes.status}`);
    }
    console.log('✅ Wrong credentials rejected with 401 Unauthorized:', badLoginData.message);

    // 5. Test GET /api/auth/me (Protected Route with Token)
    console.log('\n[HTTP Test 5] GET /api/auth/me (Authenticated profile)');
    const meRes = await fetch(`${BASE_URL}/me`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${studentToken}` },
    });
    const meData = await meRes.json();
    if (meRes.status !== 200 || !meData.user) {
      throw new Error(`GET /me failed with status ${meRes.status}: ${JSON.stringify(meData)}`);
    }
    console.log('✅ Profile fetched successfully:', meData.user.fullName);
    console.log(`   College: ${meData.user.collegeName}`);
    console.log(`   Credits: ${meData.user.skillCredits}`);

    // 6. Test GET /api/auth/me (Unauthorized without Token)
    console.log('\n[HTTP Test 6] GET /api/auth/me (Without token)');
    const unauthRes = await fetch(`${BASE_URL}/me`, { method: 'GET' });
    if (unauthRes.status !== 401) {
      throw new Error(`Expected 401 Unauthorized, got ${unauthRes.status}`);
    }
    console.log('✅ Unauthenticated request correctly rejected with 401 Unauthorized.');

    // 7. Test POST /api/auth/logout
    console.log('\n[HTTP Test 7] POST /api/auth/logout');
    const logoutRes = await fetch(`${BASE_URL}/logout`, { method: 'POST' });
    const logoutData = await logoutRes.json();
    if (logoutRes.status !== 200) {
      throw new Error(`Logout failed with status ${logoutRes.status}`);
    }
    console.log('✅ Logout succeeded with 200 OK:', logoutData.message);

    // 8. Test POST /api/auth/forgot-password
    console.log('\n[HTTP Test 8] POST /api/auth/forgot-password');
    const forgotRes = await fetch(`${BASE_URL}/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: testStudent.email }),
    });
    const forgotData = await forgotRes.json();
    if (forgotRes.status !== 200) {
      throw new Error(`Forgot password failed with status ${forgotRes.status}: ${JSON.stringify(forgotData)}`);
    }
    console.log('✅ Forgot password succeeded with 200 OK:', forgotData.message);

    // 9. Test Rate-limit / Cooldown on resend
    console.log('\n[HTTP Test 9] POST /api/auth/forgot-password (Cooldown enforcement)');
    const cooldownRes = await fetch(`${BASE_URL}/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: testStudent.email }),
    });
    const cooldownData = await cooldownRes.json();
    if (cooldownRes.status !== 429) {
      throw new Error(`Expected 429 Too Many Requests, got ${cooldownRes.status}`);
    }
    console.log('✅ Resend cooldown correctly enforced with 429:', cooldownData.message);

    // Retrieve the reset record from MongoDB to verify OTP hash and find the code for test
    const resetRecord = await PasswordReset.findOne({
      email: testStudent.email,
      isUsed: false,
    }).sort({ createdAt: -1 });

    if (!resetRecord || !resetRecord.hashedOtp) {
      throw new Error('No PasswordReset record found in MongoDB!');
    }
    console.log('✅ Verified PasswordReset record in MongoDB. Hashed OTP:', resetRecord.hashedOtp.substring(0, 20) + '...');

    // Find the matching OTP for verification testing by iterating 6 digits or from record
    // Since we know hashOTP(otp, email) is deterministic HMAC sha256 with JWT_SECRET, find the OTP
    let actualOtp = null;
    for (let candidate = 100000; candidate <= 999999; candidate++) {
      if (verifyHashedOTP(candidate.toString(), resetRecord.hashedOtp, testStudent.email)) {
        actualOtp = candidate.toString();
        break;
      }
    }
    console.log(`✅ Recovered generated OTP for test verification: ${actualOtp}`);

    // 10. Test POST /api/auth/verify-otp (Invalid OTP)
    console.log('\n[HTTP Test 10] POST /api/auth/verify-otp (Invalid OTP)');
    const badOtpRes = await fetch(`${BASE_URL}/verify-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: testStudent.email, otp: '111111' }),
    });
    const badOtpData = await badOtpRes.json();
    if (badOtpRes.status !== 400) {
      throw new Error(`Expected 400, got ${badOtpRes.status}`);
    }
    console.log('✅ Invalid OTP correctly rejected:', badOtpData.message);

    // 11. Test POST /api/auth/verify-otp (Valid OTP)
    console.log('\n[HTTP Test 11] POST /api/auth/verify-otp (Valid OTP)');
    const goodOtpRes = await fetch(`${BASE_URL}/verify-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: testStudent.email, otp: actualOtp }),
    });
    const goodOtpData = await goodOtpRes.json();
    if (goodOtpRes.status !== 200 || !goodOtpData.resetToken) {
      throw new Error(`Verify OTP failed with status ${goodOtpRes.status}: ${JSON.stringify(goodOtpData)}`);
    }
    console.log('✅ OTP verified with 200 OK. Reset authorization token issued.');
    const resetToken = goodOtpData.resetToken;

    // 12. Test POST /api/auth/reset-password
    console.log('\n[HTTP Test 12] POST /api/auth/reset-password');
    const newPassword = 'BrandNewPassword#2026';
    const resetRes = await fetch(`${BASE_URL}/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        resetToken,
        newPassword,
        confirmPassword: newPassword,
      }),
    });
    const resetData = await resetRes.json();
    if (resetRes.status !== 200) {
      throw new Error(`Reset password failed with status ${resetRes.status}: ${JSON.stringify(resetData)}`);
    }
    console.log('✅ Password reset succeeded with 200 OK:', resetData.message);

    // 13. Test Token Single-Use Invalidation
    console.log('\n[HTTP Test 13] POST /api/auth/reset-password (Token Reuse Prevention)');
    const reuseRes = await fetch(`${BASE_URL}/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        resetToken,
        newPassword: 'AnotherPassword#999',
        confirmPassword: 'AnotherPassword#999',
      }),
    });
    if (reuseRes.status !== 401) {
      throw new Error(`Expected 401 for token reuse, got ${reuseRes.status}`);
    }
    console.log('✅ Single-use authorization token correctly invalidated.');

    // 14. Test Login with New Password
    console.log('\n[HTTP Test 14] POST /api/auth/login (With new password)');
    const newLoginRes = await fetch(`${BASE_URL}/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: testStudent.email,
        password: newPassword,
      }),
    });
    if (newLoginRes.status !== 200) {
      throw new Error(`Login with new password failed with status ${newLoginRes.status}`);
    }
    console.log('✅ Login with new password succeeded!');

    // 15. Verify Old Password Fails
    console.log('\n[HTTP Test 15] POST /api/auth/login (With old password)');
    const oldLoginRes = await fetch(`${BASE_URL}/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: testStudent.email,
        password: testStudent.password,
      }),
    });
    if (oldLoginRes.status !== 401) {
      throw new Error(`Expected 401 for old password, got ${oldLoginRes.status}`);
    }
    console.log('✅ Old password correctly rejected.');

    // Cleanup
    await User.deleteOne({ email: testStudent.email });
    await PasswordReset.deleteMany({ email: testStudent.email });
    console.log('\n✅ Test student records cleaned up from MongoDB.');

    console.log('\n======================================================');
    console.log('🎉 ALL 15 END-TO-END HTTP API TESTS PASSED SUCCESSFULLY!');
    console.log('======================================================\n');
  } catch (err) {
    console.error('\n❌ HTTP INTEGRATION TEST ERROR:', err);
    process.exit(1);
  } finally {
    if (serverInstance) {
      serverInstance.close();
    }
    process.exit(0);
  }
}

testHttpEndpoints();
