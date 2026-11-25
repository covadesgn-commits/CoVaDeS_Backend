const orderService = require('../services/order.service');

// @desc    Create a marketplace order (Citizen)
// @route   POST /api/orders
// @access  Private (Citizen)
exports.createOrder = async (req, res, next) => {
  try {
    const userId = req.user.id || req.user._id;
    const order = await orderService.createOrder(userId, req.body);
    res.status(201).json({
      success: true,
      message: 'Commande validée avec succès',
      data: order
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get current citizen's orders
// @route   GET /api/orders/my-orders
// @access  Private (Citizen)
exports.getMyOrders = async (req, res, next) => {
  try {
    const userId = req.user.id || req.user._id;
    const orders = await orderService.getMyOrders(userId);
    res.status(200).json({
      success: true,
      count: orders.length,
      data: orders
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get orders received by factory
// @route   GET /api/factory/orders
// @access  Private (Factory)
exports.getFactoryOrders = async (req, res, next) => {
  try {
    const userId = req.user.id || req.user._id;
    const orders = await orderService.getFactoryOrders(userId);
    res.status(200).json({
      success: true,
      count: orders.length,
      data: orders
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Update order status (Factory)
// @route   PUT /api/factory/orders/:id/status
// @access  Private (Factory)
exports.updateOrderStatus = async (req, res, next) => {
  try {
    const userId = req.user.id || req.user._id;
    const { status } = req.body;
    const order = await orderService.updateOrderStatus(req.params.id, userId, status);
    res.status(200).json({
      success: true,
      message: 'Statut de la commande mis à jour',
      data: order
    });
  } catch (error) {
    next(error);
  }
};
