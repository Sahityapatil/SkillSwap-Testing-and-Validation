import validator from 'validator';

export const validateRegistration = (req, res, next) => {
  const {
    fullName,
    age,
    email,
    collegeName,
    department,
    currentSemester,
    phoneNumber,
    password,
    confirmPassword,
    agreeToTerms,
  } = req.body;

  const errors = {};

  if (!fullName || typeof fullName !== 'string' || fullName.trim().length < 2) {
    errors.fullName = 'Full name is required and must be at least 2 characters.';
  }

  const parsedAge = parseInt(age, 10);
  if (isNaN(parsedAge) || parsedAge < 16 || parsedAge > 100) {
    errors.age = 'Please enter a valid age between 16 and 100.';
  }

  const rawEmail = typeof email === 'string' ? email.trim() : '';
  if (!rawEmail || !validator.isEmail(rawEmail)) {
    errors.email = 'Please provide a valid college or personal email address.';
  } else {
    // Normalize in request body so downstream handlers receive clean email
    req.body.email = rawEmail.toLowerCase();
  }

  if (!collegeName || typeof collegeName !== 'string' || collegeName.trim().length < 2) {
    errors.collegeName = 'College name is required.';
  }

  if (!department || typeof department !== 'string' || department.trim().length < 1) {
    errors.department = 'Department / Branch is required.';
  }

  if (!currentSemester || typeof currentSemester !== 'string' || currentSemester.trim().length < 1) {
    errors.currentSemester = 'Current semester is required.';
  }

  if (phoneNumber && typeof phoneNumber === 'string' && phoneNumber.trim() !== '') {
    const cleanPhone = phoneNumber.replace(/[\s\-()+]/g, '');
    if (!/^\d{7,15}$/.test(cleanPhone)) {
      errors.phoneNumber = 'Please enter a valid phone number or leave it blank.';
    }
  }

  if (!password || typeof password !== 'string') {
    errors.password = 'Password is required.';
  } else {
    if (password.length < 8) {
      errors.password = 'Password must be at least 8 characters long.';
    } else if (!/(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/.test(password)) {
      errors.password = 'Password must contain uppercase letters, lowercase letters, and at least one number.';
    }
  }

  if (!confirmPassword) {
    errors.confirmPassword = 'Confirm password is required.';
  } else if (password !== confirmPassword) {
    errors.confirmPassword = 'Passwords do not match.';
  }

  if (agreeToTerms !== true && agreeToTerms !== 'true') {
    errors.agreeToTerms = 'You must agree to the Terms and Conditions to register.';
  }

  if (Object.keys(errors).length > 0) {
    return res.status(400).json({
      success: false,
      message: 'Validation failed. Please correct the highlighted errors.',
      errors,
    });
  }

  next();
};

export const validateLogin = (req, res, next) => {
  const { email, password } = req.body;
  const errors = {};

  const rawEmail = typeof email === 'string' ? email.trim() : '';
  if (!rawEmail || !validator.isEmail(rawEmail)) {
    errors.email = 'Please provide a valid email address.';
  } else {
    // Normalize in request body
    req.body.email = rawEmail.toLowerCase();
  }

  if (!password || typeof password !== 'string' || password.trim() === '') {
    errors.password = 'Password is required.';
  }

  if (Object.keys(errors).length > 0) {
    return res.status(400).json({
      success: false,
      message: 'Please provide both email and password.',
      errors,
    });
  }

  next();
};

export const validateForgotPassword = (req, res, next) => {
  const { email } = req.body;
  const rawEmail = typeof email === 'string' ? email.trim() : '';
  if (!rawEmail || !validator.isEmail(rawEmail)) {
    return res.status(400).json({
      success: false,
      message: 'Please provide a valid registered email address.',
    });
  }
  req.body.email = rawEmail.toLowerCase();
  next();
};

export const validateVerifyOTP = (req, res, next) => {
  const { email, otp } = req.body;
  const errors = {};

  const rawEmail = typeof email === 'string' ? email.trim() : '';
  if (!rawEmail || !validator.isEmail(rawEmail)) {
    errors.email = 'Valid email is required.';
  } else {
    req.body.email = rawEmail.toLowerCase();
  }

  if (!otp || !/^\d{6}$/.test(otp.toString().trim())) {
    errors.otp = 'Please enter a valid 6-digit numeric OTP.';
  }

  if (Object.keys(errors).length > 0) {
    return res.status(400).json({
      success: false,
      message: 'Invalid OTP verification request.',
      errors,
    });
  }

  next();
};

export const validateResetPassword = (req, res, next) => {
  const { resetToken, newPassword, confirmPassword } = req.body;
  const errors = {};

  if (!resetToken || typeof resetToken !== 'string') {
    errors.resetToken = 'Reset authorization token is missing or invalid.';
  }

  if (!newPassword || typeof newPassword !== 'string') {
    errors.newPassword = 'New password is required.';
  } else {
    if (newPassword.length < 8) {
      errors.newPassword = 'Password must be at least 8 characters long.';
    } else if (!/(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/.test(newPassword)) {
      errors.newPassword = 'Password must include uppercase, lowercase, and a number.';
    }
  }

  if (!confirmPassword) {
    errors.confirmPassword = 'Confirm password is required.';
  } else if (newPassword !== confirmPassword) {
    errors.confirmPassword = 'Passwords do not match.';
  }

  if (Object.keys(errors).length > 0) {
    return res.status(400).json({
      success: false,
      message: 'Validation failed.',
      errors,
    });
  }

  next();
};
