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
    required: true
  },
  price: {
    type: Number,
    required: true,
    min: 0
  },
  quantity: {
    type: Number,
    required: true,
    min: 1,
    default: 1
  },
  subtotal: {
    type: Number,
    required: true,
    min: 0
  },
  image: String
}, { _id: false });

const orderSchema = new mongoose.Schema({
  buyer: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  items: [orderItemSchema],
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
  shippingAddress: {
    address: { type: String, default: '' },
    city: { type: String, default: 'Conakry' },
    commune: { type: String, default: 'Ratoma' },
    phone: { type: String, default: '' }
  },
  paymentStatus: {
    type: String,
    enum: ['pending', 'processing', 'successful', 'failed', 'cancelled'],
    default: 'pending'
  },
  paymentMethod: {
    type: String,
    enum: ['orange_money', 'cash', 'card'],
    default: 'orange_money'
  },
  paymentReference: {
    type: String
  },
  orderStatus: {
    type: String,
    enum: ['pending', 'confirmed', 'in_preparation', 'shipped', 'delivered', 'cancelled'],
    default: 'pending'
  }
}, {
  timestamps: true
});

module.exports = mongoose.model('Order', orderSchema);
