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

// Send OTP via SMS
exports.sendOTP = async (phoneNumber, otp) => {
  try {
    if (!twilioClient) {
      // Sans fournisseur SMS : le code n'est affiché qu'en développement, jamais en production
      if (process.env.NODE_ENV !== 'production') console.log(`📱 OTP for ${phoneNumber}: ${otp}`);
      return { success: process.env.NODE_ENV !== 'production', message: 'OTP logged (development mode)' };
    }

    const message = await twilioClient.messages.create({
      body: `CoVaDeS : votre code de vérification est ${otp}. Il est valable 10 minutes.`,
      from: process.env.TWILIO_PHONE_NUMBER,
      to: phoneNumber
    });

    return { success: true, messageId: message.sid };
  } catch (error) {
    console.error('SMS sending error:', error.message);
    if (process.env.NODE_ENV !== 'production') console.log(`📱 OTP for ${phoneNumber}: ${otp}`);
    return { success: false, message: 'SMS non envoyé' };
  }
};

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

