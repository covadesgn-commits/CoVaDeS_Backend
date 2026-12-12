const twilio = require('twilio');
const dotenv = require('dotenv');

dotenv.config();

// Initialize Twilio client (if credentials are provided and valid)
let twilioClient = null;
if (process.env.TWILIO_ACCOUNT_SID && 
    process.env.TWILIO_AUTH_TOKEN &&
    process.env.TWILIO_ACCOUNT_SID.startsWith('AC') &&
    process.env.TWILIO_ACCOUNT_SID !== 'your_twilio_account_sid') {
  try {
    twilioClient = twilio(
      process.env.TWILIO_ACCOUNT_SID,
      process.env.TWILIO_AUTH_TOKEN
    );
  } catch (error) {
    console.warn('⚠️  Twilio initialization failed, SMS will be logged to console:', error.message);
    twilioClient = null;
  }
}

// Send notification SMS
exports.sendNotification = async (phoneNumber, message) => {
  try {
    if (!twilioClient) {
      console.log(`📱 Notification to ${phoneNumber}: ${message}`);
      return { success: true };
    }

    await twilioClient.messages.create({
      body: message,
      from: process.env.TWILIO_PHONE_NUMBER,
      to: phoneNumber
    });

    return { success: true };
  } catch (error) {
    console.error('SMS notification error:', error);
    return { success: false, error: error.message };
  }
};

