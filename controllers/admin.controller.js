const adminService = require('../services/admin.service');

// User Management
// @desc    Get all users
// @route   GET /api/admin/users
// @access  Private (Admin)
exports.getAllUsers = async (req, res, next) => {
  try {
    const users = await adminService.getAllUsers(req.query);
    res.status(200).json({
      success: true,
      count: users.length,
      data: users
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get user by ID
// @route   GET /api/admin/users/:id
// @access  Private (Admin)
exports.getUser = async (req, res, next) => {
  try {
    const user = await adminService.getUserById(req.params.id);
    res.status(200).json({
      success: true,
      data: user
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Update user
// @route   PUT /api/admin/users/:id
// @access  Private (Admin)
exports.updateUser = async (req, res, next) => {
  try {
    const user = await adminService.updateUser(req.params.id, req.body);
    res.status(200).json({
      success: true,
      data: user
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Delete user
// @route   DELETE /api/admin/users/:id
// @access  Private (Admin)
exports.deleteUser = async (req, res, next) => {
  try {
    const result = await adminService.deleteUser(req.params.id);
    res.status(200).json({
      success: true,
      data: result
    });
  } catch (error) {
    next(error);
  }
};

// Zone Management
// @desc    Get all zones
// @route   GET /api/admin/zones
// @access  Private (Admin)
exports.getAllZones = async (req, res, next) => {
  try {
    const zones = await adminService.getAllZones();
    res.status(200).json({
      success: true,
      count: zones.length,
      data: zones
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Create zone
// @route   POST /api/admin/zones
// @access  Private (Admin)
exports.createZone = async (req, res, next) => {
  try {
    const zone = await adminService.createZone(req.body);
    res.status(201).json({
      success: true,
      data: zone
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Update zone
// @route   PUT /api/admin/zones/:id
// @access  Private (Admin)
exports.updateZone = async (req, res, next) => {
  try {
    const zone = await adminService.updateZone(req.params.id, req.body);
    res.status(200).json({
      success: true,
      data: zone
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Delete zone
// @route   DELETE /api/admin/zones/:id
// @access  Private (Admin)
exports.deleteZone = async (req, res, next) => {
  try {
    const result = await adminService.deleteZone(req.params.id);
    res.status(200).json({
      success: true,
      data: result
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Assign PME to zone
// @route   PUT /api/admin/zones/:id/assign-pme
// @access  Private (Admin)
exports.assignPMEToZone = async (req, res, next) => {
  try {
    const { pmeId } = req.body;
    const zone = await adminService.assignPMEToZone(req.params.id, pmeId);
    res.status(200).json({
      success: true,
      data: zone
    });
  } catch (error) {
    next(error);
  }
};

// Category Management
// @desc    Get all categories
// @route   GET /api/admin/categories
// @access  Private (Admin)
exports.getAllCategories = async (req, res, next) => {
  try {
    const categories = await adminService.getAllCategories();
    res.status(200).json({
      success: true,
      count: categories.length,
      data: categories
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Create category
// @route   POST /api/admin/categories
// @access  Private (Admin)
exports.createCategory = async (req, res, next) => {
  try {
    const category = await adminService.createCategory(req.body);
    res.status(201).json({
      success: true,
      data: category
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Update category
// @route   PUT /api/admin/categories/:id
// @access  Private (Admin)
exports.updateCategory = async (req, res, next) => {
  try {
    const category = await adminService.updateCategory(req.params.id, req.body);
    res.status(200).json({
      success: true,
      data: category
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Delete category
// @route   DELETE /api/admin/categories/:id
// @access  Private (Admin)
exports.deleteCategory = async (req, res, next) => {
  try {
    const result = await adminService.deleteCategory(req.params.id);
    res.status(200).json({
      success: true,
      data: result
    });
  } catch (error) {
    next(error);
  }
};

// System Statistics
// @desc    Get system statistics
// @route   GET /api/admin/stats
// @access  Private (Admin)
exports.getSystemStats = async (req, res, next) => {
  try {
    const stats = await adminService.getSystemStats();
    res.status(200).json({
      success: true,
      data: stats
    });
  } catch (error) {
    next(error);
  }
};

