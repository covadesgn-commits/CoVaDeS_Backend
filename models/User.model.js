const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

const userSchema = new mongoose.Schema({
  name: {
    type: String,
    required: [true, 'Please provide a name'],
    trim: true
  },
  phone: {
    type: String,
    required: [true, 'Please provide a phone number'],
    unique: true,
    trim: true
  },
  email: {
    type: String,
    trim: true,
    lowercase: true,
    sparse: true
  },
  role: {
    type: String,
    enum: ['citizen', 'pme', 'ztt', 'factory', 'mairie', 'marketplace', 'admin', 'collector'],
    required: [true, 'Please provide a role']
  },
  password: {
    type: String,
    minlength: 6,
    select: false
  },
  location: {
    type: {
      type: String,
      enum: ['Point'],
      default: 'Point'
    },
    coordinates: {
      type: [Number],
      default: [0, 0] // [longitude, latitude]
    },
    address: String,
    commune: String,
    quartier: String
  },
  // OTP fields
  otp: {
    code: { type: String, select: false },
    expiresAt: { type: Date, select: false }
  },
  // Password reset fields (code OTP, même modèle que la vérification)
  passwordReset: {
    code: { type: String, select: false },
    expiresAt: { type: Date, select: false }
  },
  isPhoneVerified: {
    type: Boolean,
    default: false
  },
  // Validation & Approval fields (for PME, ZTT, etc.)
  validationStatus: {
    type: String,
    enum: ['pending', 'approved', 'rejected'],
    default: 'approved' // citoyens et admins sont approuvés par défaut; PME et ZTT sont initialisés à 'pending'
  },
  validationDate: Date,
  validatedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  rejectionReason: String,
  assignedMairie: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  anomaly: {
    type: String,
    default: null
  },
  // Push Notification FCM tokens
  fcmTokens: {
    type: [{
      token: {
        type: String,
        required: true
      },
      deviceType: {
        type: String,
        enum: ['android', 'ios', 'web'],
        default: 'android'
      },
      lastUpdated: {
        type: Date,
        default: Date.now
      }
    }],
    select: false
  },
  // PME specific fields
  pmeInfo: {
    zone: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Zone'
    },
    collectors: [{
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User'
    }],
    licenseNumber: String,
    businessName: String,
    ifu: String,
    rccm: String,
    validationStatus: {
      type: String,
      enum: ['pending', 'approved', 'rejected'],
      default: 'pending'
    },
    rejectionReason: String
  },
  // ZTT specific fields
  zttInfo: {
    centerName: String,
    capacity: Number,
    address: String,
    validationStatus: {
      type: String,
      enum: ['pending', 'approved', 'rejected'],
      default: 'pending'
    },
    rejectionReason: String
  },
  // Factory specific fields
  factoryInfo: {
    factoryName: String,
    industryType: String,
    materialsAccepted: [String],
    address: String
  },
  // Mairie specific fields
  mairieInfo: {
    commune: String,
    department: String
  },
  avatar: {
    type: String,
    default: ''
  },
  isActive: {
    type: Boolean,
    default: true
  },
  lastLogin: Date
}, {
  timestamps: true
});

// Index for geolocation queries
userSchema.index({ 'location.coordinates': '2dsphere' });

// Hash password before saving
userSchema.pre('save', async function (next) {
  if (!this.isModified('password')) {
    return next();
  }
  const salt = await bcrypt.genSalt(10);
  this.password = await bcrypt.hash(this.password, salt);
  next();
});

// Generate JWT token
userSchema.methods.generateToken = function () {
  let secret = process.env.JWT_SECRET;
  if (!secret) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('JWT_SECRET must be defined in production');
    }
    throw new Error('JWT_SECRET must be defined in environment variables (.env).');
  }
  return jwt.sign(
    { id: this._id, role: this.role },
    secret,
    { expiresIn: process.env.JWT_EXPIRE || '7d' }
  );
};

// Compare password
userSchema.methods.comparePassword = async function (enteredPassword) {
  return await bcrypt.compare(enteredPassword, this.password);
};

module.exports = mongoose.model('User', userSchema);

