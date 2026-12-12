import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, '.env') });
dotenv.config();

import { connectDB, closeDB } from './config/db.js';
import User from './models/User.js';
import app from './server.js';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';

const AUDIT_PORT = 5088;
let serverInstance = null;
const BASE_URL = `http://localhost:${AUDIT_PORT}/api/auth`;

async function runComprehensiveAudit() {
  console.log('\n======================================================');
  console.log('🔬 SkillSwap Comprehensive Authentication & DB Audit');
  console.log('======================================================\n');

  let testsPassed = 0;
  const totalTests = 9;

  try {
    // 0. Ensure MongoDB is connected
    console.log('[Setup] Connecting to MongoDB...');
    await connectDB();

    // Start dedicated HTTP server for real API contract testing
    serverInstance = app.listen(AUDIT_PORT);
    console.log(`[Setup] Dedicated audit HTTP server running on port ${AUDIT_PORT}\n`);
    await new Promise((r) => setTimeout(r, 600));

    const timestamp = Date.now();
    const testEmailRaw = `  Student.${timestamp}@KLE.EDU  `; // Mixed case + leading/trailing whitespace
    const normalizedExpectedEmail = `student.${timestamp}@kle.edu`;
    const testPassword = 'Password@2026!';

    // TEST 1: Registration with email normalization, password hashing, and write await
    console.log('[Test 1] Registration with email normalization and bcrypt hashing');
    const regRes = await fetch(`${BASE_URL}/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Audit Student',
        age: 21,
        email: testEmailRaw,
        collegeName: 'KLE Technological University',
        department: 'Computer Science',
        currentSemester: 'Semester 5',
        phoneNumber: '+91 9988776655',
        password: testPassword,
        confirmPassword: testPassword,
        agreeToTerms: true,
      }),
    });

    const regData = await regRes.json();
    if (regRes.status !== 201 || !regData.token || !regData.user) {
      throw new Error(`Test 1 Failed: Status ${regRes.status}, data: ${JSON.stringify(regData)}`);
    }

    if (regData.user.email !== normalizedExpectedEmail) {
      throw new Error(`Test 1 Failed: Email was not normalized! Got: ${regData.user.email}, expected: ${normalizedExpectedEmail}`);
    }

    // Verify in MongoDB directly
    const dbRecord = await User.findOne({ email: normalizedExpectedEmail }).select('+password');
    if (!dbRecord) {
      throw new Error('Test 1 Failed: User record not found in MongoDB!');
    }
    if (!dbRecord.password.startsWith('$2') || dbRecord.password === testPassword) {
      throw new Error('Test 1 Failed: Password was not securely hashed with bcrypt in MongoDB!');
    }
    console.log(`   ✅ Status 201 Created. Email normalized to "${regData.user.email}".`);
    console.log(`   ✅ Stored bcrypt hash in MongoDB: ${dbRecord.password.substring(0, 25)}...`);
    testsPassed++;

    // TEST 2: Duplicate Registration Rejection (409 Conflict)
    console.log('\n[Test 2] Duplicate registration rejection (Case-insensitive)');
    const dupRes = await fetch(`${BASE_URL}/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Imposter Student',
        age: 22,
        email: normalizedExpectedEmail.toUpperCase(), // Test case-insensitive duplicate check
        collegeName: 'KLE Tech',
        department: 'CS',
        currentSemester: 'Semester 5',
        password: 'AnotherPassword@123',
        confirmPassword: 'AnotherPassword@123',
        agreeToTerms: true,
      }),
    });

    const dupData = await dupRes.json();
    if (dupRes.status !== 409) {
      throw new Error(`Test 2 Failed: Expected status 409 Conflict, got ${dupRes.status}`);
    }
    console.log(`   ✅ Duplicate correctly rejected with status 409: "${dupData.message}"`);
    testsPassed++;

    // TEST 3: Correct Login (Password Comparison & Token Generation)
    console.log('\n[Test 3] Correct Login with valid credentials');
    const loginRes = await fetch(`${BASE_URL}/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: testEmailRaw, // Test normalization on login
        password: testPassword,
        rememberMe: true,
      }),
    });

    const loginData = await loginRes.json();
    if (loginRes.status !== 200 || !loginData.token || !loginData.user) {
      throw new Error(`Test 3 Failed: Status ${loginRes.status}, data: ${JSON.stringify(loginData)}`);
    }

    if (loginData.user.email !== normalizedExpectedEmail || loginData.user.password) {
      throw new Error('Test 3 Failed: User object is invalid or leaked password hash!');
    }
    console.log(`   ✅ Status 200 OK. Successfully authenticated: ${loginData.user.fullName}`);
    console.log(`   ✅ JWT token received: ${loginData.token.substring(0, 30)}...`);
    testsPassed++;

    // TEST 4: Incorrect Login (Wrong Password)
    console.log('\n[Test 4] Incorrect password rejection');
    const wrongPassRes = await fetch(`${BASE_URL}/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: normalizedExpectedEmail,
        password: 'CompletelyWrongPassword@999',
      }),
    });

    const wrongPassData = await wrongPassRes.json();
    if (wrongPassRes.status !== 401) {
      throw new Error(`Test 4 Failed: Expected 401 Unauthorized, got ${wrongPassRes.status}`);
    }
    console.log(`   ✅ Status 401 Unauthorized correctly returned: "${wrongPassData.message}"`);
    testsPassed++;

    // TEST 5: Unknown Email Login Rejection
    console.log('\n[Test 5] Unknown email rejection');
    const unknownRes = await fetch(`${BASE_URL}/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'unregistered.nonexistent@university.edu',
        password: 'SomePassword@123',
      }),
    });

    const unknownData = await unknownRes.json();
    if (unknownRes.status !== 401) {
      throw new Error(`Test 5 Failed: Expected 401 Unauthorized, got ${unknownRes.status}`);
    }
    console.log(`   ✅ Status 401 Unauthorized correctly returned: "${unknownData.message}"`);
    testsPassed++;

    // TEST 6: Demo Seed & Real Login API
    console.log('\n[Test 6] Demo account login (demo@skillswap.local / SkillSwapDemo@2026!)');
    let existingDemo = await User.findOne({ email: 'demo@skillswap.local' });
    if (!existingDemo) {
      existingDemo = new User({
        fullName: 'SkillSwap Demo Student',
        age: 20,
        email: 'demo@skillswap.local',
        collegeName: 'SkillSwap Academic Campus',
        department: 'Computer Science & Engineering',
        currentSemester: 'Semester 4',
        password: 'SkillSwapDemo@2026!',
        role: 'student',
        skillCredits: 50,
        skillsOffered: ['JavaScript', 'React', 'MongoDB'],
        skillsWanted: ['Python', 'Machine Learning', 'UI/UX Design'],
        isActive: true,
      });
      await existingDemo.save();
    }
    const demoLoginRes = await fetch(`${BASE_URL}/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'demo@skillswap.local',
        password: 'SkillSwapDemo@2026!',
      }),
    });

    const demoLoginData = await demoLoginRes.json();
    if (demoLoginRes.status !== 200 || !demoLoginData.token || demoLoginData.user.email !== 'demo@skillswap.local') {
      throw new Error(`Test 6 Failed: Demo login failed (${demoLoginRes.status}): ${JSON.stringify(demoLoginData)}`);
    }
    console.log(`   ✅ Status 200 OK. Authenticated demo user: ${demoLoginData.user.fullName}`);
    console.log(`   ✅ Role: ${demoLoginData.user.role}, Starter Credits: ${demoLoginData.user.skillCredits}`);
    testsPassed++;

    // TEST 7: MongoDB Persistence After Connection Restart
    console.log('\n[Test 7] MongoDB persistence verification after connection restart');
    const persistEmail = `persist.${Date.now()}@kle.edu`;
    const persistUser = new User({
      fullName: 'Persistence Test Student',
      age: 22,
      email: persistEmail,
      collegeName: 'KLE Tech',
      department: 'ECE',
      currentSemester: 'Semester 6',
      password: 'PersistPassword@2026!',
      role: 'student',
      skillCredits: 75,
    });
    await persistUser.save();
    console.log(`   Saved user "${persistEmail}" to MongoDB database "${mongoose.connection.name}".`);

    // Disconnect from MongoDB to simulate server / connection restart
    console.log('   Disconnecting from MongoDB (simulating backend reboot)...');
    await mongoose.disconnect();
    if (mongoose.connection.readyState !== 0) {
      throw new Error('Test 7 Failed: Mongoose failed to disconnect!');
    }
    console.log('   Connection closed. Re-establishing connection...');

    // Reconnect to MongoDB
    await connectDB();
    console.log(`   Reconnected to MongoDB (${mongoose.connection.host}:${mongoose.connection.port}/${mongoose.connection.name}).`);

    // Fetch user back from persistent storage
    const reconnectedUser = await User.findOne({ email: persistEmail }).select('+password');
    if (!reconnectedUser) {
      throw new Error('Test 7 Failed: User was NOT persisted across MongoDB restart!');
    }

    const passMatches = await reconnectedUser.comparePassword('PersistPassword@2026!');
    if (!passMatches) {
      throw new Error('Test 7 Failed: Password verification failed after reconnection!');
    }
    console.log(`   ✅ User found after restart: "${reconnectedUser.fullName}"`);
    console.log(`   ✅ Password verified against stored hash: ${reconnectedUser.password.substring(0, 25)}...`);
    console.log('   ✅ MongoDB persistence confirmed 100% intact.');
    testsPassed++;

    // Clean up persistence test user
    await User.deleteOne({ email: persistEmail });

    // TEST 8: Protected Route & Invalid JWT Handling
    console.log('\n[Test 8] Invalid & Expired JWT verification');
    // 8a. No token
    const noTokenRes = await fetch(`${BASE_URL}/me`);
    if (noTokenRes.status !== 401) {
      throw new Error(`Test 8a Failed: Expected 401 for missing token, got ${noTokenRes.status}`);
    }

    // 8b. Corrupted / Malformed token
    const badTokenRes = await fetch(`${BASE_URL}/me`, {
      headers: { Authorization: 'Bearer definitely.invalid.token.string' },
    });
    if (badTokenRes.status !== 401) {
      throw new Error(`Test 8b Failed: Expected 401 for invalid token, got ${badTokenRes.status}`);
    }

    // 8c. Expired token
    const secret = process.env.JWT_SECRET || '<JWT_SECRET_PLACEHOLDER>';
    const expiredToken = jwt.sign(
      { id: dbRecord._id.toString(), email: dbRecord.email, role: dbRecord.role },
      secret,
      { expiresIn: '-1s' }
    );
    const expiredRes = await fetch(`${BASE_URL}/me`, {
      headers: { Authorization: `Bearer ${expiredToken}` },
    });
    const expiredData = await expiredRes.json();
    if (expiredRes.status !== 401 || !expiredData.message.toLowerCase().includes('expired')) {
      throw new Error(`Test 8c Failed: Expected 401 for expired token, got ${expiredRes.status}: ${JSON.stringify(expiredData)}`);
    }

    // 8d. Valid token success
    const validToken = loginData.token;
    const validMeRes = await fetch(`${BASE_URL}/me`, {
      headers: { Authorization: `Bearer ${validToken}` },
    });
    const validMeData = await validMeRes.json();
    if (validMeRes.status !== 200 || !validMeData.user) {
      throw new Error(`Test 8d Failed: Valid token failed GET /me (${validMeRes.status})`);
    }

    console.log('   ✅ Missing token rejected with 401.');
    console.log('   ✅ Malformed token rejected with 401.');
    console.log('   ✅ Expired token rejected with 401 ("Your session has expired").');
    console.log(`   ✅ Valid token accepted with 200 OK (${validMeData.user.fullName}).`);
    testsPassed++;

    // TEST 9: Production Fallback Protection
    console.log('\n[Test 9] Production mode safety guard (No silent in-memory fallback)');
    const originalEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      // Temporarily disconnect to test fallback rejection
      await mongoose.disconnect();
      // Try connecting to a non-existent port with production mode active
      let rejected = false;
      try {
        await connectDB('mongodb://127.0.0.1:59999/invalid_test_db');
      } catch (err) {
        if (err.message.includes('strictly prohibited in production')) {
          rejected = true;
          console.log(`   ✅ Production guard blocked in-memory fallback: "${err.message.substring(0, 80)}..."`);
        }
      }
      if (!rejected) {
        throw new Error('Test 9 Failed: Production mode did not reject in-memory fallback!');
      }
      testsPassed++;
    } finally {
      process.env.NODE_ENV = originalEnv;
      await connectDB(); // Reconnect to normal dev DB
    }

    // Clean up test registration
    await User.deleteOne({ email: normalizedExpectedEmail });

    console.log('\n======================================================');
    console.log(`🎉 ALL ${testsPassed}/${totalTests} AUDIT TEST SUITES PASSED FLAWLESSLY!`);
    console.log('======================================================\n');
  } catch (err) {
    console.error('\n❌ AUDIT FAILED:', err.message);
    process.exit(1);
  } finally {
    if (serverInstance) {
      serverInstance.close();
    }
    await closeDB();
    process.exit(0);
  }
}

runComprehensiveAudit();
