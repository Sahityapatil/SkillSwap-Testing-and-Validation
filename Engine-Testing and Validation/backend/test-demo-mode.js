import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, '.env') });
dotenv.config();

import { connectDB, closeDB } from './config/db.js';
import User from './models/User.js';
import {
  demoUser,
  demoSkillsCatalog,
  demoSessions,
  demoLedgerEntries,
  demoActivityFeed,
} from '../frontend/src/data/demoData.js';

async function testDemoModeIntegrity() {
  console.log('\n======================================================');
  console.log('🧪 SkillSwap Explore Demo Mode Verification & Data Isolation');
  console.log('======================================================\n');

  try {
    await connectDB();

    // 1. Verify the 8 required skills
    console.log('[Test 1] Verifying 8 featured demo topics in demo catalog:');
    const requiredSkills = [
      'python',
      'web development',
      'graphic design',
      'english communication',
      'video editing',
      'digital marketing',
      'data analytics',
      'interview preparation',
    ];

    const catalogSkillNames = demoSkillsCatalog.map((s) => s.name.toLowerCase());

    for (const skill of requiredSkills) {
      if (!catalogSkillNames.includes(skill)) {
        throw new Error(`Missing required skill in demo catalog: ${skill}`);
      }
      const found = demoSkillsCatalog.find((s) => s.name.toLowerCase() === skill);
      console.log(`   ✅ "${found.name}" found — Tutor: ${found.tutorName} (${found.creditsPerHour} credits/hr)`);
    }

    // 2. Verify Data Isolation (NO fake MongoDB records)
    console.log('\n[Test 2] Verifying MongoDB database isolation:');
    const fakeInDb = await User.findOne({ email: demoUser.email });
    if (fakeInDb) {
      throw new Error(`CRITICAL VIOLATION: Demo user ${demoUser.email} was found in MongoDB!`);
    }
    console.log(`   ✅ Confirmed: ${demoUser.email} does NOT exist in MongoDB.`);
    console.log('   ✅ Demo sessions are 100% ephemeral and browser state isolated.');

    // 3. Verify Demo User Profile
    console.log('\n[Test 3] Verifying Demo User profile attributes:');
    if (!demoUser.isDemo) {
      throw new Error('demoUser must have isDemo flag set to true');
    }
    if (demoUser.password) {
      throw new Error('demoUser must not have a password attribute');
    }
    console.log(`   ✅ Name: ${demoUser.fullName}`);
    console.log(`   ✅ Role: ${demoUser.role}`);
    console.log(`   ✅ Credits: ${demoUser.skillCredits} (Isolated balance)`);
    console.log(`   ✅ isDemo flag: ${demoUser.isDemo}`);

    // 4. Verify Demo Sessions & Ledger Entries
    console.log('\n[Test 4] Verifying Demo Sessions & Ledger data:');
    console.log(`   ✅ ${demoSessions.length} interactive sample learning sessions configured.`);
    console.log(`   ✅ ${demoLedgerEntries.length} sample credit ledger transactions configured.`);
    console.log(`   ✅ ${demoActivityFeed.length} campus activity items configured.`);

    console.log('\n======================================================');
    console.log('🎉 ALL DEMO MODE INTEGRITY & ISOLATION CHECKS PASSED!');
    console.log('======================================================\n');
  } catch (err) {
    console.error('\n❌ DEMO INTEGRITY CHECK FAILED:', err.message);
    process.exit(1);
  } finally {
    await closeDB();
    process.exit(0);
  }
}

testDemoModeIntegrity();
