const mongoose = require('mongoose');
const MaterialAvailable = require('../models/MaterialAvailable.model');
const FactoryProduct = require('../models/FactoryProduct.model');
const CitizenReport = require('../models/CitizenReport.model');
const ZTTEntry = require('../models/ZTTEntry.model');
const { createNotification } = require('../utils/notifications');
const { storeMediaFile } = require('../utils/mediaStorage');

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

// Get materials reserved by this factory (vue "Mes reservations" de l'app usine)
// Seuls les lots au statut 'reserve' par cette usine sont retournes.
exports.getReservedMaterials = async (factoryId) => {
  const materials = await MaterialAvailable.find({
    status: 'réservé',
    'reservedBy.factory': factoryId
  })
    .populate('ztt', 'name zttInfo location')
    .populate('zttEntry')
    .sort({ 'reservedBy.reservedDate': -1, createdAt: -1 });

  return materials;
};

// Request material pickup
exports.requestPickup = async (materialId, factoryId) => {
  const material = await MaterialAvailable.findById(materialId);

  if (!material) {
    const err = new Error('Matière introuvable.');
    err.statusCode = 404;
    throw err;
  }

  if (material.status !== 'disponible') {
    const err = new Error('Cette matière est indisponible.');
    err.statusCode = 400;
    throw err;
  }

  material.status = 'réservé';
  material.reservedBy = {
    factory: factoryId,
    reservedDate: new Date(),
    pickupRequestDate: new Date()
  };
  await material.save();

  // Notify ZTT
  await createNotification(
    material.ztt,
    'pickup_request',
    'Demande de récupération',
    'Une usine a demandé la récupération de matières',
    { type: 'material', id: material._id },
    'high',
    `/ztt/materials/${material._id}`
  );

  return material;
};

// Mark material as recovered
exports.markRecovered = async (materialId, factoryId) => {
  const material = await MaterialAvailable.findById(materialId);

  if (!material) {
    const err = new Error('Matière introuvable.');
    err.statusCode = 404;
    throw err;
  }

  if (material.status !== 'réservé' || !material.reservedBy || !material.reservedBy.factory) {
    const err = new Error('Cette matière doit d\'abord être réservée par votre usine');
    err.statusCode = 400;
    throw err;
  }

  if (material.reservedBy.factory.toString() !== factoryId.toString()) {
    const err = new Error('Non autorisé.');
    err.statusCode = 403;
    throw err;
  }

  material.status = 'récupéré';
  material.recoveredBy = {
    factory: factoryId,
    recoveredDate: new Date()
  };
  await material.save();

  // Update related report if linked to a report
  if (material.zttEntry) {
    const zttEntry = await ZTTEntry.findById(material.zttEntry);
    if (zttEntry && zttEntry.report) {
      const report = await CitizenReport.findById(zttEntry.report);
      if (report) {
        report.status = 'récupéré_usine';
        report.factoryRecovery = {
          factory: factoryId,
          material: material._id,
          recoveredDate: new Date()
        };
        await report.save();
      }
    }
  }

  return material;
};

// Create product
exports.createProduct = async (factoryId, productData, images, baseUrl = '') => {
  const {
    name,
    description,
    price,
    stock,
    unit,
    category,
    materials,
    currency,
    isOnPromo,
    promoDiscount,
    promoPrice,
    recycledMaterialPercentage
  } = productData;

  const imageUrls = [];
  if (images && images.length > 0) {
    for (const image of images) {
      const url = await storeMediaFile(image, {
        folder: 'covades/products',
        resourceType: 'image',
        baseUrl
      });
      if (url) imageUrls.push(url);
    }
  }

  const parsedPrice = Number(price) || 0;
  const parsedPromo = isOnPromo === true || isOnPromo === 'true';
  const parsedDiscount = Number(promoDiscount) || 0;
  let parsedPromoPrice = Number(promoPrice) || 0;
  if (parsedPromo && parsedPromoPrice <= 0 && parsedDiscount > 0) {
    parsedPromoPrice = Math.max(0, Math.round(parsedPrice * (1 - parsedDiscount / 100)));
  }

  const parsedStock = parseInt(stock, 10) || 0;

  const product = await FactoryProduct.create({
    factory: factoryId,
    name,
    description,
    images: imageUrls,
    price: parsedPrice,
    currency: currency || 'GNF',
    stock: parsedStock,
    unit: unit || 'unité',
    category: category ? String(category).toLowerCase().trim() : 'autre',
    materials: materials || [],
    isOnPromo: parsedPromo,
    promoDiscount: parsedPromo ? parsedDiscount : 0,
    promoPrice: parsedPromo ? parsedPromoPrice : 0,
    recycledMaterialPercentage: Number(recycledMaterialPercentage) || 0,
    isAvailable: parsedStock > 0,
    isPublished: true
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
    const err = new Error('Produit introuvable.');
    err.statusCode = 404;
    throw err;
  }

  if (product.factory.toString() !== factoryId.toString()) {
    const err = new Error('Non autorisé.');
    err.statusCode = 403;
    throw err;
  }

  const allowedUpdates = [
    'name',
    'description',
    'price',
    'currency',
    'stock',
    'unit',
    'category',
    'materials',
    'isAvailable',
    'isPublished',
    'isOnPromo',
    'promoDiscount',
    'promoPrice',
    'recycledMaterialPercentage'
  ];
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
    const err = new Error('Produit introuvable.');
    err.statusCode = 404;
    throw err;
  }

  if (product.factory.toString() !== factoryId.toString()) {
    const err = new Error('Non autorisé.');
    err.statusCode = 403;
    throw err;
  }

  await product.deleteOne();

  return { message: 'Produit supprimé avec succès.' };
};

// Get factory statistics
exports.getFactoryStats = async (factoryId) => {
  const totalProducts = await FactoryProduct.countDocuments({ factory: factoryId });
  const availableProducts = await FactoryProduct.countDocuments({ 
    factory: factoryId, 
    isAvailable: true 
  });
  const totalSales = await FactoryProduct.aggregate([
    { $match: { factory: new mongoose.Types.ObjectId(factoryId) } },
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

  // Lots de matières ZTT disponibles (même filtre que GET /api/factory/materials)
  const availableMaterialsCount = await MaterialAvailable.countDocuments({
    status: 'disponible'
  });

  return {
    totalProducts,
    availableProducts,
    totalSold: totalSales[0]?.totalSold || 0,
    totalRevenue: totalSales[0]?.totalRevenue || 0,
    materialsRequested,
    materialsRecovered,
    availableMaterialsCount
  };
};

