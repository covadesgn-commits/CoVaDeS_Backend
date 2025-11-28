// Generate OTP
exports.generateOTP = (length = 6) => {
  const digits = '0123456789';
  let OTP = '';
  for (let i = 0; i < length; i++) {
    OTP += digits[Math.floor(Math.random() * 10)];
  }
  return OTP;
};

// Calculate OTP expiry time
exports.getOTPExpiry = (minutes = 10) => {
  return new Date(Date.now() + minutes * 60 * 1000);
};

// Verify OTP
exports.verifyOTP = (userOTP, storedOTP, expiresAt) => {
  if (!userOTP || !storedOTP) {
    return false;
  }
  
  if (new Date() > new Date(expiresAt)) {
    return false; // OTP expired
  }
  
  return userOTP === storedOTP;
};

