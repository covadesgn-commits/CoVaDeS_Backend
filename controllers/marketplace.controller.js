const marketplaceService = require('../services/marketplace.service');

// @desc    Get all products
// @route   GET /api/marketplace/products
// @access  Public
exports.getProducts = async (req, res, next) => {
  try {
    const products = await marketplaceService.getProducts(req.query);
    res.status(200).json({
      success: true,
      count: products.length,
      data: products
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get product by ID
// @route   GET /api/marketplace/products/:id
// @access  Public
exports.getProduct = async (req, res, next) => {
  try {
    const product = await marketplaceService.getProductById(req.params.id);
    res.status(200).json({
      success: true,
      data: product
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get categories
// @route   GET /api/marketplace/categories
// @access  Public
exports.getCategories = async (req, res, next) => {
  try {
    const categories = await marketplaceService.getCategories();
    res.status(200).json({
      success: true,
      data: categories
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Search products
// @route   GET /api/marketplace/search
// @access  Public
exports.searchProducts = async (req, res, next) => {
  try {
    const { q, ...filters } = req.query;
    const products = await marketplaceService.searchProducts(q, filters);
    res.status(200).json({
      success: true,
      count: products.length,
      data: products
    });
  } catch (error) {
    next(error);
  }
};

