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
    enum: ['GNF', 'XOF', 'EUR', 'USD'],
    default: 'GNF'
  },
  stock: {
    type: Number,
    required: true,
    min: 0,
    default: 0
  },
  unit: {
    type: String,
    trim: true,
    default: 'unité'
  },
  category: {
    type: String,
    required: true,
    enum: ['meuble', 'meubles', 'décoration', 'vêtement', 'accessoire', 'outil', 'briques', 'autre']
  },
  isOnPromo: {
    type: Boolean,
    default: false
  },
  promoDiscount: {
    type: Number,
    default: 0,
    min: 0,
    max: 100
  },
  promoPrice: {
    type: Number,
    default: 0,
    min: 0
  },
  recycledMaterialPercentage: {
    type: Number,
    default: 0,
    min: 0,
    max: 100
  },
  materials: [{
    type: String,
    enum: ['plastique', 'papier', 'métal', 'verre', 'organique', 'électronique', 'textile', 'autre']
  }],
  isAvailable: {
    type: Boolean,
    default: true
  },
  isPublished: {
    type: Boolean,
    default: true // Automatically published to marketplace
  },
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

