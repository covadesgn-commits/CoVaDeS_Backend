const { httpError } = require('../utils/httpError');
const MaterialAvailable = require('../models/MaterialAvailable.model');
const FactoryProduct = require('../models/FactoryProduct.model');
const CitizenReport = require('../models/CitizenReport.model');
const { createNotification } = require('../utils/notifications');
const cloudinary = require('../config/cloudinary');

// Get available materials
exports.getAvailableMaterials = async (filters = {}) => {
  const query = { status: 'disponible' };

  if (filters.material) {
    query.material = filters.material;
  }

  const materials = await MaterialAvailable.find(query)
    .populate('ztt', 'name zttInfo location')
    .populate('zttEntry')
    .sort({ createdAt: -1 });

  return materials;
};

// Request material pickup : crée une demande d'approvisionnement tracée (module Usine)
exports.requestPickup = async (materialId, factoryId, body = {}) => {
  const module = require('./factoryModule.service');
  const actor = { _id: factoryId, name: 'Usine' };
  const request = await module.createRequest({ factory: { id: factoryId }, user: actor }, materialId, body);
  return MaterialAvailable.findById(request.lot?._id ?? request.lot);
};

// Lots demandés, réservés, prêts ou récupérés par cette usine
exports.getReservations = async (factoryId) => {
  return MaterialAvailable.find({ $or: [{ 'request.factory': factoryId }, { 'reservedBy.factory': factoryId }, { 'recoveredBy.factory': factoryId }] })
    .populate('ztt', 'name zttInfo.centerName zttInfo.address phone')
    .sort({ updatedAt: -1 })
    .lean();
};

// Mark material as recovered : réception simple, acceptée sans réserve, de la quantité expédiée
exports.markRecovered = async (materialId, factoryId) => {
  const module = require('./factoryModule.service');
  const SupplyRequest = require('../models/SupplyRequest.model');
  const material = await MaterialAvailable.findById(materialId);
  if (!material) throw httpError(404, 'Lot introuvable.');
  const request = await SupplyRequest.findOne({ lot: materialId, factory: factoryId, status: 'récupérée' });
  if (!request) throw httpError(400, 'La ZTT doit d’abord valider la sortie de ce lot.');
  await module.receive({ factory: { id: factoryId }, user: { _id: factoryId, name: 'Usine' } }, request._id, { receivedQty: request.reception?.shippedQty || material.quantity, decision: 'acceptée' });
  return MaterialAvailable.findById(materialId);
};

// Create product
exports.createProduct = async (factoryId, productData, images) => {
  const { name, description, price, stock, category, materials, currency } = productData;

  // Upload images to Cloudinary
  const imageUrls = [];
  if (images && images.length > 0) {
    for (const image of images) {
      try {
        const result = await cloudinary.uploader.upload(image.path, {
          folder: 'ecocollect/products',
          resource_type: 'image'
        });
        imageUrls.push(result.secure_url);
      } catch (error) {
        console.error('Cloudinary upload error:', error);
      }
    }
  }

  const product = await FactoryProduct.create({
    factory: factoryId,
    name,
    description,
    images: imageUrls,
    price,
    currency: 'GNF',
    stock: 0, // le stock vient de la production validée par la qualité
    category,
    materials: materials || [],
    isPublished: false
  });

  return product;
};

// Get factory products
exports.getFactoryProducts = async (factoryId, filters = {}) => {
  const query = { factory: factoryId };

  if (filters.isPublished !== undefined) {
    query.isPublished = filters.isPublished;
  }

  if (filters.isAvailable !== undefined) {
    query.isAvailable = filters.isAvailable;
  }

  const products = await FactoryProduct.find(query)
    .sort({ createdAt: -1 });

  return products;
};

// Update product
exports.updateProduct = async (productId, factoryId, updateData) => {
  const product = await FactoryProduct.findById(productId);

  if (!product) {
    throw httpError(404, 'Produit introuvable.');
  }

  if (product.factory.toString() !== factoryId.toString()) {
    throw httpError(403, 'Vous n’avez pas accès à cet élément.');
  }

  const allowedUpdates = ['name', 'description', 'price', 'category', 'materials', 'isAvailable'];
  const updates = {};

  Object.keys(updateData).forEach(key => {
    if (allowedUpdates.includes(key)) {
      updates[key] = updateData[key];
    }
  });

  Object.assign(product, updates);
  await product.save();

  return product;
};

// Delete product
exports.deleteProduct = async (productId, factoryId) => {
  const product = await FactoryProduct.findById(productId);

  if (!product) {
    throw httpError(404, 'Produit introuvable.');
  }

  if (product.factory.toString() !== factoryId.toString()) {
    throw httpError(403, 'Vous n’avez pas accès à cet élément.');
  }

  // Un produit déjà fabriqué ou commandé reste pour la traçabilité : on le retire de la vente au lieu de le supprimer
  const Order = require('../models/Order.model');
  if (product.quantityProduced > 0 || (await Order.exists({ 'items.product': product._id }))) {
    throw httpError(400, 'Ce produit a déjà été fabriqué ou commandé : retirez-le de la vente au lieu de le supprimer.');
  }

  await product.deleteOne();

  return { message: 'Produit supprimé.' };
};

// Get factory statistics
exports.getFactoryStats = async (factoryId) => {
  const totalProducts = await FactoryProduct.countDocuments({ factory: factoryId });
  const availableProducts = await FactoryProduct.countDocuments({ 
    factory: factoryId, 
    isAvailable: true 
  });
  const totalSales = await FactoryProduct.aggregate([
    { $match: { factory: factoryId } },
    { $group: { 
      _id: null, 
      totalSold: { $sum: '$sales.totalSold' },
      totalRevenue: { $sum: '$sales.totalRevenue' }
    }}
  ]);

  const materialsRequested = await MaterialAvailable.countDocuments({
    'reservedBy.factory': factoryId
  });

  const materialsRecovered = await MaterialAvailable.countDocuments({
    'recoveredBy.factory': factoryId
  });

  return {
    totalProducts,
    availableProducts,
    totalSold: totalSales[0]?.totalSold || 0,
    totalRevenue: totalSales[0]?.totalRevenue || 0,
    materialsRequested,
    materialsRecovered
  };
};

