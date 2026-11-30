const mongoose = require('mongoose');

const productSchema = new mongoose.Schema({
  factory: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  name: {
    type: String,
    required: [true, 'Please provide product name'],
    trim: true
  },
  description: {
    type: String,
    trim: true
  },
  images: [{
    type: String // Cloudinary URLs
  }],
  price: {
    type: Number,
    required: [true, 'Please provide product price'],
    min: 0
  },
  currency: {
    type: String,
    enum: ['GNF'],
    default: 'GNF' // franc guinéen : seule devise de la plateforme
  },
  stock: {
    type: Number,
    required: true,
    min: 0,
    default: 0
  },
  category: {
    type: String,
    required: true,
    enum: ['meuble', 'décoration', 'vêtement', 'accessoire', 'outil', 'matériau', 'emballage', 'papier', 'autre']
  },
  materials: [{
    type: String,
    enum: ['plastique', 'papier', 'métal', 'verre', 'organique', 'électronique', 'textile', 'autre']
  }],
  // Fiche produit fini (module Usine)
  ref: String,
  unit: { type: String, default: 'pièce' },
  dimensions: String,
  weightKg: Number,
  quantityProduced: { type: Number, default: 0 },
  // Quantités produites mais pas encore validées par la qualité : jamais vendables
  pendingQc: { type: Number, default: 0 },
  defective: { type: Number, default: 0 },
  isAvailable: {
    type: Boolean,
    default: true
  },
  // Visible sur la marketplace : uniquement après validation de l'annonce par CoVaDeS (listing.status = publiée)
  isPublished: {
    type: Boolean,
    default: false
  },
  listing: {
    status: { type: String, enum: ['brouillon', 'en_attente', 'publiée', 'refusée', 'suspendue'], default: 'brouillon' },
    reason: String,
    submittedAt: Date,
    decidedAt: Date,
    decidedBy: String
  },
  // Unités retirées du stock vendable pour des commandes confirmées, pas encore remises
  reserved: { type: Number, default: 0, min: 0 },
  publishedDate: {
    type: Date,
    default: Date.now
  },
  rating: {
    average: {
      type: Number,
      default: 0,
      min: 0,
      max: 5
    },
    count: {
      type: Number,
      default: 0
    }
  },
  sales: {
    totalSold: {
      type: Number,
      default: 0
    },
    totalRevenue: {
      type: Number,
      default: 0
    }
  }
}, {
  timestamps: true
});

productSchema.index({ factory: 1 });
productSchema.index({ isPublished: 1, isAvailable: 1 });
productSchema.index({ category: 1 });

module.exports = mongoose.model('FactoryProduct', productSchema);

