const factoryService = require('../services/factory.service');

// @desc    Get available materials
// @route   GET /api/factory/materials
// @access  Private (Factory)
exports.getAvailableMaterials = async (req, res, next) => {
  try {
    const materials = await factoryService.getAvailableMaterials(req.query);
    res.status(200).json({
      success: true,
      count: materials.length,
      data: materials
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get materials reserved by this factory
// @route   GET /api/factory/materials/reserved
// @access  Private (Factory)
exports.getReservedMaterials = async (req, res, next) => {
  try {
    const materials = await factoryService.getReservedMaterials(req.user.id);
    res.status(200).json({
      success: true,
      count: materials.length,
      data: materials
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Request material pickup
// @route   POST /api/factory/materials/:id/request-pickup
// @access  Private (Factory)
exports.requestPickup = async (req, res, next) => {
  try {
    const material = await factoryService.requestPickup(
      req.params.id,
      req.user.id
    );
    res.status(200).json({
      success: true,
      data: material
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Mark material as recovered
// @route   PUT /api/factory/materials/:id/recover
// @access  Private (Factory)
exports.markRecovered = async (req, res, next) => {
  try {
    const material = await factoryService.markRecovered(
      req.params.id,
      req.user.id
    );
    res.status(200).json({
      success: true,
      data: material
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Create product
// @route   POST /api/factory/products
// @access  Private (Factory)
exports.createProduct = async (req, res, next) => {
  try {
    const baseUrl = process.env.PUBLIC_BACKEND_URL || (req.get('host') ? `${req.protocol}://${req.get('host')}` : '');
    const product = await factoryService.createProduct(
      req.user.id,
      req.body,
      req.files,
      baseUrl
    );
    res.status(201).json({
      success: true,
      data: product
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get factory products
// @route   GET /api/factory/products
// @access  Private (Factory)
exports.getProducts = async (req, res, next) => {
  try {
    const products = await factoryService.getFactoryProducts(req.user.id, req.query);
    res.status(200).json({
      success: true,
      count: products.length,
      data: products
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Update product
// @route   PUT /api/factory/products/:id
// @access  Private (Factory)
exports.updateProduct = async (req, res, next) => {
  try {
    const product = await factoryService.updateProduct(
      req.params.id,
      req.user.id,
      req.body
    );
    res.status(200).json({
      success: true,
      data: product
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Delete product
// @route   DELETE /api/factory/products/:id
// @access  Private (Factory)
exports.deleteProduct = async (req, res, next) => {
  try {
    const result = await factoryService.deleteProduct(
      req.params.id,
      req.user.id
    );
    res.status(200).json({
      success: true,
      data: result
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get factory statistics
// @route   GET /api/factory/stats
// @access  Private (Factory)
exports.getStats = async (req, res, next) => {
  try {
    const stats = await factoryService.getFactoryStats(req.user.id);
    res.status(200).json({
      success: true,
      data: stats
    });
  } catch (error) {
    next(error);
  }
};

