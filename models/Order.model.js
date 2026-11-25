const mongoose = require('mongoose');

const orderItemSchema = new mongoose.Schema({
  product: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'FactoryProduct',
    required: true
  },
  factory: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  name: {
    type: String,
    required: true,
    trim: true
  },
  quantity: {
    type: Number,
    required: true,
    min: 1
  },
  price: {
    type: Number,
    required: true,
    min: 0
  },
  subtotal: {
    type: Number,
    required: true,
    min: 0
  },
  image: {
    type: String,
    default: null
  }
}, { _id: false });

const orderSchema = new mongoose.Schema({
  buyer: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  factories: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  }],
  items: {
    type: [orderItemSchema],
    validate: {
      validator: (arr) => Array.isArray(arr) && arr.length > 0,
      message: 'La commande doit contenir au moins un article'
    }
  },
  shippingAddress: {
    address: { type: String, required: true, trim: true },
    city: { type: String, default: 'Conakry', trim: true },
    commune: { type: String, required: true, trim: true },
    phone: { type: String, required: true, trim: true }
  },
  paymentMethod: {
    type: String,
    enum: ['orange_money', 'mtn_momo', 'momo', 'cash_on_delivery', 'cash', 'simulation'],
    default: 'orange_money'
  },
  paymentReference: {
    type: String,
    trim: true,
    default: ''
  },
  payment: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Payment',
    default: null
  },
  totalAmount: {
    type: Number,
    required: true,
    min: 0
  },
  currency: {
    type: String,
    enum: ['GNF', 'XOF', 'EUR', 'USD'],
    default: 'GNF'
  },
  orderStatus: {
    type: String,
    enum: ['confirmed', 'processing', 'shipped', 'delivered', 'cancelled'],
    default: 'confirmed'
  },
  processingAt: Date,
  shippedAt: Date,
  deliveredAt: Date,
  cancelledAt: Date
}, {
  timestamps: true
});

orderSchema.index({ buyer: 1, createdAt: -1 });
orderSchema.index({ factories: 1, createdAt: -1 });
orderSchema.index({ orderStatus: 1 });

module.exports = mongoose.model('Order', orderSchema);
