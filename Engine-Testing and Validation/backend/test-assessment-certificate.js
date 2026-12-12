import { connectDB, closeDB } from './config/db.js';
import User from './models/User.js';
import Certificate from './models/Certificate.js';
import jwt from 'jsonwebtoken';
import app from './server.js';

let serverInstance;
const PORT = 5096;
const BASE_URL = `http://127.0.0.1:${PORT}`;

async function apiRequest(endpoint, options = {}) {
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

async function runAssessmentTests() {
  console.log('======================================================');
  console.log('🎓 Testing Skill Assessment Centre & Certificate Gallery');
  console.log('======================================================');

  await connectDB();
  serverInstance = app.listen(PORT);
  await new Promise((resolve) => setTimeout(resolve, 500));

  // Create a test student
  const testEmail = `student.cert.${Date.now()}@college.edu`;
  const student = await User.create({
    fullName: 'Aditya Rao',
    age: 21,
    email: testEmail,
    password: 'Password123!',
    collegeName: 'BMS College of Engineering',
    department: 'Computer Science',
    currentSemester: 'Semester 6',
    activeMode: 'learner',
    skillCredits: 100,
  });

  const token = jwt.sign({ id: student._id }, process.env.JWT_SECRET || 'skillswap_dev_secret_key_2026', {
    expiresIn: '7d',
  });

  console.log('✅ 1. Test student created and authenticated');

  // Test 1: Fetch Questions
  const qRes = await apiRequest('/api/assessments/questions?skillName=Python&difficulty=Intermediate', {
    headers: { Authorization: `Bearer ${token}` },
  });

  if (qRes.status === 200 && qRes.data.questions && qRes.data.questions.length > 0) {
    console.log(`✅ 2. Questions API working: Retrieved ${qRes.data.questions.length} questions for Python`);
  } else {
    throw new Error(`Failed to retrieve questions: ${JSON.stringify(qRes.data)}`);
  }

  // Test 2: Submit Passing Answers
  // Python answers: Q1: 1 (List), Q2: 0 (O(1)), Q3: 1 (yield), Q4: 1 (tuple), Q5: 1 (re)
  const submitPassRes = await apiRequest('/api/assessments/submit', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: {
      skillName: 'Python Programming',
      difficulty: 'Intermediate',
      answers: [
        { questionId: 1, selectedOption: 1 },
        { questionId: 2, selectedOption: 0 },
        { questionId: 3, selectedOption: 1 },
        { questionId: 4, selectedOption: 1 },
        { questionId: 5, selectedOption: 1 },
      ],
    },
  });

  if (submitPassRes.status === 200 && submitPassRes.data.passed === true && submitPassRes.data.certificate) {
    console.log(`✅ 3. Submit Assessment: Passed with ${submitPassRes.data.score}%! Certificate issued: ${submitPassRes.data.certificate.verificationId}`);
  } else {
    throw new Error(`Submission did not pass or issue certificate: ${JSON.stringify(submitPassRes.data)}`);
  }

  const certVerificationId = submitPassRes.data.certificate.verificationId;

  // Test 3: Get My Certificates
  const certsRes = await apiRequest('/api/assessments/my-certificates', {
    headers: { Authorization: `Bearer ${token}` },
  });

  if (certsRes.status === 200 && certsRes.data.certificates && certsRes.data.certificates.length >= 1) {
    console.log(`✅ 4. Certificate Gallery API: Retrieved ${certsRes.data.certificates.length} earned certificates`);
  } else {
    throw new Error(`Failed to retrieve certificates: ${JSON.stringify(certsRes.data)}`);
  }

  // Test 4: Verify Certificate (Public endpoint)
  const verifyRes = await apiRequest(`/api/assessments/verify/${certVerificationId}`);

  if (verifyRes.status === 200 && verifyRes.data.certificate && verifyRes.data.certificate.isVerified === true) {
    console.log(`✅ 5. Public Certificate Verification API: Successfully authenticated ${certVerificationId}`);
  } else {
    throw new Error(`Verification endpoint failed: ${JSON.stringify(verifyRes.data)}`);
  }

  // Test 5: Submit Failing Answers (<70%)
  const submitFailRes = await apiRequest('/api/assessments/submit', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: {
      skillName: 'JavaScript',
      difficulty: 'Intermediate',
      answers: [
        { questionId: 1, selectedOption: 3 }, // wrong
        { questionId: 2, selectedOption: 3 }, // wrong
        { questionId: 3, selectedOption: 3 }, // wrong
        { questionId: 4, selectedOption: 3 }, // wrong
        { questionId: 5, selectedOption: 3 }, // wrong
      ],
    },
  });

  if (submitFailRes.status === 200 && submitFailRes.data.passed === false && !submitFailRes.data.certificate) {
    console.log(`✅ 6. Failed Assessment Validation: Score ${submitFailRes.data.score}% correctly marked as not passed with no certificate issued.`);
  } else {
    throw new Error(`Failing answers improperly issued certificate: ${JSON.stringify(submitFailRes.data)}`);
  }

  console.log('======================================================');
  console.log('🎉 ALL ASSESSMENT & CERTIFICATE TESTS PASSED!');
  console.log('======================================================');

  if (serverInstance) serverInstance.close();
  await closeDB();
  process.exit(0);
}

runAssessmentTests().catch(async (err) => {
  console.error('❌ Assessment Test Failed:', err);
  if (serverInstance) serverInstance.close();
  try { await closeDB(); } catch(e) {}
  process.exit(1);
});
