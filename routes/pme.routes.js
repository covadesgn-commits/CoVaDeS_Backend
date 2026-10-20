const express = require('express');
const router = express.Router();
const { protect, authorize } = require('../middleware/auth.middleware');
const User = require('../models/User.model');

const Abonnement = require('../models/Abonnement.model');
const Prestation = require('../models/Prestation.model');
const abonnementController = require('../controllers/abonnement.controller');

// @desc    Obtenir les détails publics d'une PME (accessible à tout utilisateur authentifié)
// @route   GET /api/pme/:id
router.get('/:id', protect, async (req, res, next) => {
  try {
    const pme = await User.findOne({ _id: req.params.id, role: 'pme' })
      .select('name phone email location pmeInfo isActive validationStatus')
      .populate('pmeInfo.zone');
    if (!pme) {
      return res.status(404).json({ success: false, message: 'PME non trouvée' });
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
        monthlyPrice: 30000
      }
    });
  } catch (error) {
    next(error);
  }
});

// Toutes les autres routes requièrent le rôle PME
router.use(authorize('pme'));

// @desc    Prestations reçues par la PME
// @route   GET /api/pme/prestations
router.get('/prestations', abonnementController.getPmePrestations);
router.put('/prestations/:id/status', abonnementController.updatePrestationStatus);

// @desc    Get PME dashboard data
// @route   GET /api/pme/dashboard
router.get('/dashboard', async (req, res, next) => {
  try {
    const CitizenReport = require('../models/CitizenReport.model');
    
    const totalReports = await CitizenReport.countDocuments({ assignedPME: req.user.id });
    const pendingReports = await CitizenReport.countDocuments({ 
      assignedPME: req.user.id, 
      status: 'reçu' 
    });
    const inProgressReports = await CitizenReport.countDocuments({ 
      assignedPME: req.user.id, 
      status: { $in: ['acceptée', 'en_route'] } 
    });
    const completedReports = await CitizenReport.countDocuments({ 
      assignedPME: req.user.id, 
      status: { $in: ['collectée', 'livrée_ztt'] } 
    });
    const totalSubscribers = await Abonnement.countDocuments({
      pme: req.user.id,
      status: 'active'
    });
    const totalPrestations = await Prestation.countDocuments({
      pme: req.user.id
    });

    const pme = await User.findById(req.user.id)
      .populate('pmeInfo.zone')
      .populate('pmeInfo.collectors');

    res.status(200).json({
      success: true,
      data: {
        stats: {
          totalReports,
          pendingReports,
          inProgressReports,
          completedReports,
          totalSubscribers,
          totalPrestations
        },
        pme
      }
    });
  } catch (error) {
    next(error);
  }
});

// @desc    Get PME collectors
// @route   GET /api/pme/collectors
router.get('/collectors', async (req, res, next) => {
  try {
    const pme = await User.findById(req.user.id).populate('pmeInfo.collectors');
    res.status(200).json({
      success: true,
      data: pme.pmeInfo.collectors || []
    });
  } catch (error) {
    next(error);
  }
});

// @desc    Add collector to PME
// @route   POST /api/pme/collectors
router.post('/collectors', async (req, res, next) => {
  try {
    const { collectorId } = req.body;
    const collector = await User.findById(collectorId);

    if (!collector || collector.role !== 'pme') {
      return res.status(400).json({
        success: false,
        message: 'Invalid collector'
      });
    }

    const pme = await User.findById(req.user.id);
    if (!pme.pmeInfo) {
      pme.pmeInfo = { collectors: [] };
    }

    if (!pme.pmeInfo.collectors.includes(collectorId)) {
      pme.pmeInfo.collectors.push(collectorId);
      await pme.save();
    }

    res.status(200).json({
      success: true,
      data: pme.pmeInfo.collectors
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;

