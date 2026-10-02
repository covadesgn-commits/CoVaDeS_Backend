const orderService = require('../services/order.service');

// @desc    Create new order
// @route   POST /api/orders
// @access  Private (Citizen, Buyer)
exports.createOrder = async (req, res, next) => {
  try {
    const order = await orderService.createOrder(req.user.id, req.body);
    res.status(201).json({
      success: true,
      message: 'Commande validée et transmise aux usines de valorisation avec succès.',
      data: order
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get current user orders
// @route   GET /api/orders/my-orders
// @access  Private
exports.getMyOrders = async (req, res, next) => {
  try {
    const orders = await orderService.getBuyerOrders(req.user.id);
    res.status(200).json({
      success: true,
      count: orders.length,
      data: orders
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get factory orders
// @route   GET /api/orders/factory
// @access  Private (Factory/Usine)
exports.getFactoryOrders = async (req, res, next) => {
  try {
    const orders = await orderService.getFactoryOrders(req.user.id);
    res.status(200).json({
      success: true,
      count: orders.length,
      data: orders
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get order by ID
// @route   GET /api/orders/:id
// @access  Private
exports.getOrderById = async (req, res, next) => {
  try {
    const order = await orderService.getOrderById(req.params.id, req.user.id);
    res.status(200).json({
      success: true,
      data: order
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Update order status
// @route   PUT /api/orders/:id/status or PUT /api/factory/orders/:id/status
// @access  Private (Factory)
exports.updateOrderStatus = async (req, res, next) => {
  try {
    const { status } = req.body;
    if (!status) {
      return res.status(400).json({ success: false, message: 'Le statut est obligatoire' });
    }
    const order = await orderService.updateOrderStatus(req.params.id, req.user.id, status);
    res.status(200).json({
      success: true,
      message: 'Statut de la commande mis à jour avec succès',
      data: order
    });
  } catch (error) {
    next(error);
  }
};
