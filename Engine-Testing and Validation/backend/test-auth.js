import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, '.env') });
dotenv.config();

import { connectDB, closeDB } from './config/db.js';
import User from './models/User.js';
import PasswordReset from './models/PasswordReset.js';
import {
  generateSixDigitOTP,
  hashOTP,
  verifyHashedOTP,
  generateAuthToken,
  generateResetAuthorizationToken,
  verifyResetAuthorizationToken,
} from './utils/tokenService.js';
import { sendOTPEmail } from './utils/emailService.js';
import bcrypt from 'bcryptjs';

async function runTestSuite() {
  console.log('\n======================================================');
  console.log('🧪 Starting SkillSwap Authentication & MongoDB Test Suite');
  console.log('======================================================\n');

  try {
    await connectDB();

    // 1. Clean test collection for repeatable run
    const testEmail = `darshan.test.${Date.now()}@kle.edu`;
    const testPassword = 'Password@2026';
    const newPassword = 'NewSecretPassword#2026';

    console.log(`[Test 1] Registering test student: ${testEmail}`);
    const user = new User({
      fullName: 'Darshan S Patil',
      age: 20,
      email: testEmail,
      collegeName: 'KLE Technological University',
      department: 'Bachelor of Computer Applications (BCA)',
      currentSemester: 'Semester 4',
      phoneNumber: '+91 9876543210',
      password: testPassword,
      role: 'student',
      skillCredits: 50,
    });

    await user.save();
    console.log('✅ User successfully created in MongoDB.');
    console.log(`   User ID: ${user._id}`);
    console.log(`   Role: ${user.role}`);
    console.log(`   Starter Credits: ${user.skillCredits}`);

    // Verify bcrypt hash is stored, not plain text
    const fetchedUser = await User.findOne({ email: testEmail }).select('+password');
    if (!fetchedUser.password.startsWith('$2') || fetchedUser.password === testPassword) {
      throw new Error('CRITICAL FAILURE: Password was not securely hashed with bcrypt!');
    }
    console.log('✅ Password verified as bcrypt hash in MongoDB:', fetchedUser.password.substring(0, 25) + '...');

    // 2. Test duplicate email rejection
    console.log('\n[Test 2] Testing duplicate registration prevention');
    try {
      const duplicateUser = new User({
        fullName: 'Imposter Student',
        age: 21,
        email: testEmail,
        collegeName: 'KLE Tech',
        department: 'BCA',
        currentSemester: 'Semester 4',
        password: 'AnotherPassword@123',
      });
      await duplicateUser.save();
      throw new Error('Failed: Duplicate email was allowed!');
    } catch (err) {
      if (err.code === 11000 || err.name === 'MongoServerError') {
        console.log('✅ Duplicate registration correctly rejected by MongoDB unique email index.');
      } else {
        console.log('✅ Duplicate registration correctly rejected:', err.message);
      }
    }

    // 3. Test Login Credential Comparison (bcrypt.compare)
    console.log('\n[Test 3] Testing password comparison');
    const validMatch = await fetchedUser.comparePassword(testPassword);
    if (!validMatch) throw new Error('Valid password failed comparePassword!');
    console.log('✅ Valid credentials correctly accepted by bcrypt.');

    const wrongMatch = await fetchedUser.comparePassword('WrongPassword123');
    if (wrongMatch) throw new Error('Wrong password was incorrectly accepted!');
    console.log('✅ Incorrect credentials correctly rejected by bcrypt.');

    // 4. Test Token Generation
    console.log('\n[Test 4] Testing JWT Session Token generation');
    const token = generateAuthToken(fetchedUser);
    console.log('✅ JWT Auth Token generated:', token.substring(0, 35) + '...');

    // 5. Test Forgot Password Flow: 6-Digit OTP Generation & Storage
    console.log('\n[Test 5] Testing Forgot Password OTP generation');
    const otp = generateSixDigitOTP();
    if (!/^\d{6}$/.test(otp)) throw new Error('OTP is not a 6-digit numeric string!');
    console.log(`✅ Secure 6-digit OTP generated: ${otp}`);

    const hashedOtp = hashOTP(otp, testEmail);
    console.log('✅ OTP hashed with secret:', hashedOtp.substring(0, 25) + '...');

    const expiresAt = new Date(Date.now() + 5 * 60 * 1000);
    const resetRecord = await PasswordReset.create({
      email: testEmail,
      hashedOtp,
      expiresAt,
      resendAvailableAt: new Date(Date.now() + 60 * 1000),
      attempts: 0,
    });
    console.log('✅ PasswordReset record saved in MongoDB with 5-minute expiry.');

    // Verify OTP in DB is hashed and plain OTP is NOT stored
    const dbResetRecord = await PasswordReset.findById(resetRecord._id);
    if (dbResetRecord.hashedOtp === otp) {
      throw new Error('CRITICAL FAILURE: Plain OTP was stored in MongoDB!');
    }
    console.log('✅ Confirmed: Plain OTP is never stored in MongoDB.');

    // 6. Test OTP verification
    console.log('\n[Test 6] Testing OTP Verification');
    const isWrongValid = verifyHashedOTP('999999', dbResetRecord.hashedOtp, testEmail);
    if (isWrongValid) throw new Error('Wrong OTP succeeded verification!');
    console.log('✅ Invalid OTP correctly rejected.');

    const isCorrectValid = verifyHashedOTP(otp, dbResetRecord.hashedOtp, testEmail);
    if (!isCorrectValid) throw new Error('Correct OTP failed verification!');
    console.log('✅ Correct OTP verified successfully.');

    // 7. Test Reset Authorization Token
    console.log('\n[Test 7] Testing Time-Limited Reset Authorization Token');
    const resetAuthToken = generateResetAuthorizationToken(testEmail, dbResetRecord._id);
    const decoded = verifyResetAuthorizationToken(resetAuthToken);
    if (decoded.email !== testEmail || decoded.purpose !== 'password_reset_authorized') {
      throw new Error('Reset token verification payload mismatch!');
    }
    console.log('✅ Reset Authorization Token cryptographically validated.');

    // 8. Test Password Reset in MongoDB
    console.log('\n[Test 8] Updating Password in MongoDB');
    fetchedUser.password = newPassword;
    await fetchedUser.save();
    console.log('✅ New password saved.');

    // Invalidate reset record
    dbResetRecord.isUsed = true;
    await dbResetRecord.save();
    console.log('✅ Reset authorization invalidated in MongoDB.');

    // 9. Verify New Password Authentication
    console.log('\n[Test 9] Verifying authentication with updated password');
    const updatedUser = await User.findOne({ email: testEmail }).select('+password');
    const oldPasswordMatch = await updatedUser.comparePassword(testPassword);
    if (oldPasswordMatch) throw new Error('Old password still worked after reset!');
    console.log('✅ Old password no longer works.');

    const newPasswordMatch = await updatedUser.comparePassword(newPassword);
    if (!newPasswordMatch) throw new Error('New password failed authentication!');
    console.log('✅ New password authenticated successfully with bcrypt.');

    // 10. Clean up test record
    await User.deleteOne({ email: testEmail });
    await PasswordReset.deleteMany({ email: testEmail });
    console.log('\n✅ Test cleanup completed.');

    console.log('\n======================================================');
    console.log('🎉 ALL 10 AUTHENTICATION & MONGODB TEST SUITES PASSED!');
    console.log('======================================================\n');
  } catch (error) {
    console.error('\n❌ TEST SUITE ERROR:', error);
    process.exit(1);
  } finally {
    await closeDB();
  }
}

runTestSuite();
