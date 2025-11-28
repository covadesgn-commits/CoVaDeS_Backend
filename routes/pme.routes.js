const express = require('express');
const router = express.Router();
const { protect, authorize } = require('../middleware/auth.middleware');
const User = require('../models/User.model');

// All routes are protected and require PME role
router.use(protect);
router.use(authorize('pme'));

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
          completedReports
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

