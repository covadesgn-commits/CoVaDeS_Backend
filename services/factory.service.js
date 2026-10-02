const MaterialAvailable = require('../models/MaterialAvailable.model');
const FactoryProduct = require('../models/FactoryProduct.model');
const CitizenReport = require('../models/CitizenReport.model');
const Order = require('../models/Order.model');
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

// Request material pickup
exports.requestPickup = async (materialId, factoryId) => {
  const material = await MaterialAvailable.findById(materialId);

  if (!material) {
    throw new Error('Material not found');
  }

  if (material.status !== 'disponible') {
    throw new Error('Material is not available');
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
    `Une usine a demandé la récupération de matières`,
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
    throw new Error('Material not found');
  }

  if (material.reservedBy.factory.toString() !== factoryId.toString()) {
    throw new Error('Not authorized');
  }

  material.status = 'récupéré';
  material.recoveredBy = {
    factory: factoryId,
    recoveredDate: new Date()
  };
  await material.save();

  // Update related report
  const zttEntry = await require('../models/ZTTEntry.model').findById(material.zttEntry);
  if (zttEntry) {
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

  return material;
};

// Create product
exports.createProduct = async (factoryId, productData, images) => {
  const { name, description, price, stock, category, materials, currency, isOnPromo, promoDiscount, promoPrice } = productData;

  // Handle images from JSON payload or Multer files
  const imageUrls = Array.isArray(productData.images) ? [...productData.images] : (productData.image ? [productData.image] : []);
  if (images && images.length > 0) {
    for (const image of images) {
      if (process.env.CLOUDINARY_CLOUD_NAME) {
        try {
          const result = await cloudinary.uploader.upload(image.path, {
            folder: 'ecocollect/products',
            resource_type: 'image'
          });
          imageUrls.push(result.secure_url);
        } catch (error) {
          console.error('Cloudinary upload error:', error);
          imageUrls.push(`/uploads/${image.filename || image.path.split('/').pop()}`);
        }
      } else {
        imageUrls.push(`/uploads/${image.filename || image.path.split('/').pop()}`);
      }
    }
  }

  const calculatedPromoPrice = (isOnPromo && promoDiscount && promoDiscount > 0)
    ? Math.round(price * (1 - promoDiscount / 100))
    : (promoPrice || price);

  const product = await FactoryProduct.create({
    factory: factoryId,
    name,
    description,
    images: imageUrls,
    price,
    currency: currency || 'GNF',
    stock,
    category: category || 'autre',
    materials: materials || [],
    isOnPromo: isOnPromo === true || isOnPromo === 'true',
    promoDiscount: promoDiscount ? parseFloat(promoDiscount) : 0,
    promoPrice: calculatedPromoPrice,
    isPublished: true, // Automatically publish to marketplace
    isAvailable: true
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
    throw new Error('Product not found');
  }

  if (product.factory.toString() !== factoryId.toString()) {
    throw new Error('Not authorized');
  }

  const allowedUpdates = ['name', 'description', 'price', 'stock', 'category', 'materials', 'isAvailable', 'isPublished', 'isOnPromo', 'promoDiscount', 'promoPrice'];
  const updates = {};

  Object.keys(updateData).forEach(key => {
    if (allowedUpdates.includes(key)) {
      updates[key] = updateData[key];
    }
  });

  if (updates.isOnPromo && updates.promoDiscount && updates.promoDiscount > 0) {
    const basePrice = updates.price || product.price;
    updates.promoPrice = Math.round(basePrice * (1 - updates.promoDiscount / 100));
  }

  Object.assign(product, updates);
  await product.save();

  return product;
};

// Delete product
exports.deleteProduct = async (productId, factoryId) => {
  const product = await FactoryProduct.findById(productId);

  if (!product) {
    throw new Error('Product not found');
  }

  if (product.factory.toString() !== factoryId.toString()) {
    throw new Error('Not authorized');
  }

  await product.deleteOne();

  return { message: 'Product deleted successfully' };
};

// Get factory statistics
exports.getFactoryStats = async (factoryId) => {
  const totalProducts = await FactoryProduct.countDocuments({ factory: factoryId });
  const availableProducts = await FactoryProduct.countDocuments({ 
    factory: factoryId, 
    isAvailable: true 
  });

  const orders = await Order.find({ 'items.factory': factoryId });
  let totalRevenue = 0;
  let totalSold = 0;
  let pendingOrders = 0;
  let deliveredOrders = 0;

  for (const ord of orders) {
    const st = (ord.orderStatus || '').toLowerCase();
    if (st === 'confirmed' || st === 'processing' || st === 'en_cours' || st.includes('attente')) {
      pendingOrders++;
    } else if (st === 'delivered' || st === 'completed' || st.includes('livr')) {
      deliveredOrders++;
    }

    for (const it of ord.items) {
      if (it.factory && it.factory.toString() === factoryId.toString()) {
        totalSold += (it.quantity || 1);
        totalRevenue += (it.subtotal || (it.price * (it.quantity || 1)));
      }
    }
  }

  const availableMaterialsCount = await MaterialAvailable.countDocuments({ status: 'disponible' });
  const materialsRequested = await MaterialAvailable.countDocuments({
    'reservedBy.factory': factoryId
  });

  const materialsRecovered = await MaterialAvailable.countDocuments({
    'recoveredBy.factory': factoryId
  });

  return {
    totalProducts,
    availableProducts,
    totalOrders: orders.length,
    pendingOrders,
    deliveredOrders,
    totalSold,
    totalRevenue,
    availableMaterialsCount,
    materialsRequested,
    materialsRecovered
  };
};

