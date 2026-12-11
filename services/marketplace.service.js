const FactoryProduct = require('../models/FactoryProduct.model');

// Get all published products
exports.getProducts = async (filters = {}) => {
  const query = { 
    isPublished: true, 
    isAvailable: true 
  };

  if (filters.category) {
    query.category = filters.category;
  }

  if (filters.material) {
    query.materials = filters.material;
  }

  if (filters.minPrice) {
    query.price = { ...query.price, $gte: filters.minPrice };
  }

  if (filters.maxPrice) {
    query.price = { ...(query.price || {}), $lte: filters.maxPrice };
  }

  if (filters.search) {
    query.$or = [
      { name: { $regex: filters.search, $options: 'i' } },
      { description: { $regex: filters.search, $options: 'i' } }
    ];
  }

  const products = await FactoryProduct.find(query)
    .populate('factory', 'name factoryInfo')
    .sort({ createdAt: -1 });

  return products;
};

// Get product by ID
exports.getProductById = async (productId) => {
  const product = await FactoryProduct.findById(productId)
    .populate('factory', 'name factoryInfo location');

  if (!product) {
    const err = new Error('Produit introuvable.');
    err.statusCode = 404;
    throw err;
  }

  if (!product.isPublished || !product.isAvailable) {
    const err = new Error('Ce produit est indisponible.');
    err.statusCode = 400;
    throw err;
  }

  return product;
};

// Get product categories
exports.getCategories = async () => {
  const categories = await FactoryProduct.distinct('category', {
    isPublished: true,
    isAvailable: true
  });

  return categories;
};

// Get products by factory
exports.getProductsByFactory = async (factoryId) => {
  const products = await FactoryProduct.find({
    factory: factoryId,
    isPublished: true,
    isAvailable: true
  }).sort({ createdAt: -1 });

  return products;
};

// Search products
exports.searchProducts = async (searchTerm, filters = {}) => {
  const query = {
    isPublished: true,
    isAvailable: true,
    $or: [
      { name: { $regex: searchTerm, $options: 'i' } },
      { description: { $regex: searchTerm, $options: 'i' } }
    ]
  };

  if (filters.category) {
    query.category = filters.category;
  }

  if (filters.minPrice) {
    query.price = { ...query.price, $gte: filters.minPrice };
  }

  if (filters.maxPrice) {
    query.price = { ...(query.price || {}), $lte: filters.maxPrice };
  }

  const products = await FactoryProduct.find(query)
    .populate('factory', 'name factoryInfo')
    .sort({ createdAt: -1 });

  return products;
};

