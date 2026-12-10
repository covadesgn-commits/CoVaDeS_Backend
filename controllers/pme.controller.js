const pmeService = require('../services/pme.service');
const User = require('../models/User.model');
const mongoose = require('mongoose');

// @desc    Get PME dashboard data
// @route   GET /api/pme/dashboard
// @access  Private (PME)
exports.getDashboard = async (req, res, next) => {
  try {
    const data = await pmeService.getDashboardData(req.user.id);
    res.status(200).json({
      success: true,
      data
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get PME stats
// @route   GET /api/pme/stats
// @access  Private (PME)
exports.getStats = async (req, res, next) => {
  try {
    const stats = await pmeService.getStats(req.user.id);
    res.status(200).json({
      success: true,
      data: stats
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get PME subscribed clients
// @route   GET /api/pme/clients
// @access  Private (PME)
exports.getClients = async (req, res, next) => {
  try {
    const clients = await pmeService.getClients(req.user.id);
    res.status(200).json({
      success: true,
      count: clients.length,
      data: clients
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get PME payment history
// @route   GET /api/pme/payments
// @access  Private (PME)
exports.getPaymentHistory = async (req, res, next) => {
  try {
    const payments = await pmeService.getPaymentHistory(req.user.id);
    res.status(200).json({
      success: true,
      count: payments.length,
      data: payments
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Update PME profile
// @route   PUT /api/pme/profile
// @access  Private (PME)
exports.updateProfile = async (req, res, next) => {
  try {
    const updated = await pmeService.updatePmeProfile(req.user.id, req.body);
    res.status(200).json({
      success: true,
      message: 'Profil PME mis à jour avec succès',
      data: updated
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get PME collectors
// @route   GET /api/pme/collectors
// @access  Private (PME)
exports.getCollectors = async (req, res, next) => {
  try {
    const pme = await User.findById(req.user.id).populate('pmeInfo.collectors', 'name phone email role');
    res.status(200).json({
      success: true,
      data: pme?.pmeInfo?.collectors || []
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Add collector to PME (by existing collectorId or by { name, phone, email })
// @route   POST /api/pme/collectors
// @access  Private (PME)
exports.addCollector = async (req, res, next) => {
  try {
    const collectors = await pmeService.addCollector(req.user.id, req.body);
    res.status(201).json({
      success: true,
      message: 'Collecteur ajouté avec succès',
      data: collectors
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get PME subscriptions
// @route   GET /api/pme/subscriptions
// @access  Private (PME)
exports.getSubscriptions = async (req, res, next) => {
  try {
    const subscriptions = await pmeService.getSubscriptions(req.user.id);
    res.status(200).json({
      success: true,
      count: subscriptions.length,
      data: subscriptions
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get PME invoices
// @route   GET /api/pme/invoices
// @access  Private (PME)
exports.getInvoices = async (req, res, next) => {
  try {
    const invoices = await pmeService.getInvoices(req.user.id);
    res.status(200).json({
      success: true,
      count: invoices.length,
      data: invoices
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get public PME by ID (accessible by any authenticated user for subscriptions, info)
// @route   GET /api/pme/:id
// @access  Private
exports.getPmeById = async (req, res, next) => {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: 'Identifiant PME invalide'
      });
    }

    const pme = await User.findOne({ _id: id, role: 'pme' })
      .select('name phone email location pmeInfo isActive validationStatus')
      .populate('pmeInfo.zone');

    if (!pme) {
      return res.status(404).json({
        success: false,
        message: 'PME non trouvée'
      });
    }

    res.status(200).json({
      success: true,
      data: {
        id: pme._id,
        _id: pme._id,
        name: pme.pmeInfo?.businessName || pme.name,
        businessName: pme.pmeInfo?.businessName || pme.name,
        phone: pme.phone,
        email: pme.email || '',
        location: pme.location,
        pmeInfo: pme.pmeInfo,
        monthlyPrice: 30000,
        validationStatus: pme.validationStatus,
        isActive: pme.isActive
      }
    });
  } catch (error) {
    next(error);
  }
};
