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
    enum: ['citizen', 'pme', 'ztt', 'factory', 'mairie', 'marketplace', 'admin'],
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
  // Code à usage unique : seule son empreinte est conservée, avec un nombre d'essais limité
  otp: {
    code: { type: String, select: false },
    expiresAt: Date,
    attempts: { type: Number, default: 0 }
  },
  isPhoneVerified: {
    type: Boolean,
    default: false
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
    // Comptes des agents de terrain : rattachement à la PME, profil et fiche employé (un compte par collecteur)
    site: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    profile: { type: String, enum: ['superviseur', 'chef_equipe', 'chauffeur', 'collecteur'] },
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'PmeEmployee' },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    // Profil de l'entreprise (module PME)
    legalName: String,
    logo: String,
    address: String,
    email: String,
    rccm: String,
    nif: String,
    contacts: [{ name: String, role: String, phone: String }],
    services: [String],
    openingHours: String,
    collectionDays: [String],
    defaultZtt: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    // Paramètres propres à la PME pour chacune des zones que la mairie lui a attribuées
    zoneSettings: [{
      zone: { type: mongoose.Schema.Types.ObjectId, ref: 'Zone' },
      teams: [{ type: mongoose.Schema.Types.ObjectId, ref: 'PmeTeam' }],
      vehicleTypes: [String],
      frequency: String,
      serviceTypes: [String],
      constraints: String,
      authorizationRef: String,
      authorizationEnd: Date
    }]
  },
  // ZTT specific fields
  zttInfo: {
    centerName: String,
    capacity: Number,
    address: String,
    // Agents d'une ZTT : rattachement au compte principal du site et profil
    site: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    profile: {
      type: String,
      enum: ['admin_ztt', 'responsable', 'agent_reception', 'peseur', 'resp_tri', 'agent_tri', 'magasinier', 'agent_expedition', 'lecteur']
    },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    // Profil et paramètres du site (module ZTT)
    siteCode: String,
    commune: String,
    quartier: String,
    phone: String,
    email: String,
    contacts: [{ name: String, role: String, phone: String }],
    openingHours: String,
    accessRules: String,
    acceptedCategories: [String],
    subCategories: [{ category: String, name: String }],
    referenceUnit: { type: String, default: 'kg' },
    gapThresholdPercent: { type: Number, default: 5 },
    reservationDays: { type: Number, default: 7 },
    lowStockKg: { type: Number, default: 50 },
    storageAreas: [{ name: String, type: { type: String }, capacityKg: Number }],
    // Prix indicatifs des matières, en GNF par kg (ex. { plastique: 1500 })
    prices: { type: Map, of: Number, default: undefined },
    partnerPmes: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    partnerFactories: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }]
  },
  // Factory specific fields
  factoryInfo: {
    factoryName: String,
    industryType: String,
    materialsAccepted: [String],
    address: String,
    // Agents d'une usine : rattachement au compte principal et profil
    site: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    profile: {
      type: String,
      enum: ['admin_usine', 'directeur', 'resp_appro', 'resp_reception', 'resp_stock', 'resp_production', 'operateur', 'resp_qualite', 'resp_commercial', 'comptable', 'technicien', 'lecteur']
    },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    // Profil de l'usine (module Usine)
    legalName: String,
    description: String,
    region: String,
    prefecture: String,
    commune: String,
    quartier: String,
    phone: String,
    email: String,
    responsible: String,
    storageCapacityKg: Number,
    productionCapacity: String,
    rccm: String,
    nif: String,
    billingInfo: String,
    lowStockKg: { type: Number, default: 100 },
    // Catalogue des matières recherchées
    wanted: [{
      name: String,
      category: String,
      subCategory: String,
      quantityWanted: Number,
      unit: { type: String, default: 'kg' },
      quality: String,
      cleanliness: String,
      minQty: Number,
      maxQty: Number,
      frequency: String,
      priceProposed: Number,
      requirements: String,
      active: { type: Boolean, default: true }
    }],
    // Critères d'achat et coordonnées de paiement (paramètres de l'usine)
    pickupAddress: String,
    minLotKg: Number,
    maxPricePerKg: Number,
    orangeMoney: String,
    mtnMomo: String
  },
  // Préférences personnelles (notifications…), identiques sur tous les appareils
  preferences: {
    notifications: { type: [String], default: undefined }
  },
  // Mairie specific fields
  mairieInfo: {
    commune: String,
    department: String,
    profile: {
      type: String,
      enum: ['admin_communal', 'maire', 'resp_assainissement', 'agent_technique', 'agent_terrain', 'resp_statistiques', 'resp_financier', 'lecteur']
    },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    // Alertes que l'agent souhaite recevoir (toutes actives par défaut)
    notificationPrefs: {
      newCases: { type: Boolean, default: true },
      urgentCases: { type: Boolean, default: true },
      actorResponses: { type: Boolean, default: true },
      inspections: { type: Boolean, default: true },
      campaigns: { type: Boolean, default: true },
      partnerRequests: { type: Boolean, default: true }
    }
  },
  avatar: {
    type: String,
    default: ''
  },
  isActive: {
    type: Boolean,
    default: true
  },
  // Les comptes partenaires (PME, ZTT, usine) sont validés par l'administration ou la mairie de la commune
  accountStatus: {
    type: String,
    enum: ['active', 'pending', 'rejected'],
    default: 'active'
  },
  validation: {
    decision: String,
    reason: String,
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    byName: String,
    byRole: String,
    at: Date
  },
  // Incrémenté pour invalider toutes les sessions ouvertes (changement de mot de passe, désactivation…)
  tokenVersion: { type: Number, default: 0 },
  lastLogin: Date
}, {
  timestamps: true
});

// Index for geolocation queries
userSchema.index({ 'location.coordinates': '2dsphere' });

// Les secrets ne sortent jamais dans les réponses JSON
userSchema.set('toJSON', {
  transform(doc, ret) {
    delete ret.password;
    delete ret.otp;
    delete ret.tokenVersion;
    return ret;
  }
});

// Hash password before saving
userSchema.pre('save', async function(next) {
  if (!this.isModified('password')) {
    return next();
  }
  const salt = await bcrypt.genSalt(10);
  this.password = await bcrypt.hash(this.password, salt);
  next();
});

// Generate JWT token
userSchema.methods.generateToken = function() {
  return jwt.sign(
    { id: this._id, role: this.role, tv: this.tokenVersion || 0 },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRE || '7d' }
  );
};

// Compare password
userSchema.methods.comparePassword = async function(enteredPassword) {
  return await bcrypt.compare(enteredPassword, this.password);
};

module.exports = mongoose.model('User', userSchema);

