const User = require('../models/User.model');
const CitizenReport = require('../models/CitizenReport.model');
const Subscription = require('../models/Subscription.model');
const Payment = require('../models/Payment.model');

// @desc    Get PME dashboard & stats
// @route   GET /api/pme/dashboard
// @access  Private (PME)
exports.getDashboard = async (req, res, next) => {
  try {
    const pmeId = req.user.id;

    const totalReports = await CitizenReport.countDocuments({ assignedPME: pmeId });
    const pendingReports = await CitizenReport.countDocuments({ assignedPME: pmeId, status: 'reçu' });
    const inProgressReports = await CitizenReport.countDocuments({ assignedPME: pmeId, status: { $in: ['acceptée', 'en_route'] } });
    const completedReports = await CitizenReport.countDocuments({ assignedPME: pmeId, status: { $in: ['collectée', 'livrée_ztt'] } });

    const pme = await User.findById(pmeId)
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
};

// @desc    Get detailed PME stats (revenue, active clients, collections, balance)
// @route   GET /api/pme/stats
// @access  Private (PME)
exports.getPmeStats = async (req, res, next) => {
  try {
    const pmeId = req.user.id;
    const now = new Date();
    const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

    const activeClients = await Subscription.countDocuments({ pme: pmeId, status: 'active' });
    const newSubscribersThisMonth = await Subscription.countDocuments({ pme: pmeId, createdAt: { $gte: startOfMonth } });
    const expiredSubscriptions = await Subscription.countDocuments({ pme: pmeId, status: 'expired' });

    // Revenue calculations from Payment
    const payments = await Payment.find({
      status: 'completed',
      purpose: 'subscription'
    });

    // Subscriptions for this PME
    const pmeSubIds = (await Subscription.find({ pme: pmeId }).select('_id')).map(s => s._id);

    const dailyPayments = await Payment.find({
      status: 'completed',
      createdAt: { $gte: startOfDay },
      'relatedEntity.id': { $in: pmeSubIds }
    });

    const monthlyPayments = await Payment.find({
      status: 'completed',
      createdAt: { $gte: startOfMonth },
      'relatedEntity.id': { $in: pmeSubIds }
    });

    const allPayments = await Payment.find({
      status: 'completed',
      'relatedEntity.id': { $in: pmeSubIds }
    });

    const sum = (list) => list.reduce((acc, p) => acc + (p.amount || 0), 0);

    const dailyRevenue = sum(dailyPayments);
    const monthlyRevenue = sum(monthlyPayments);
    const totalRevenue = sum(allPayments);

    const pmeUser = await User.findById(pmeId);
    const totalBalance = pmeUser?.pmeInfo?.balance ?? totalRevenue;

    const totalCollections = await CitizenReport.countDocuments({ assignedPME: pmeId });

    res.status(200).json({
      success: true,
      data: {
        activeClients,
        newSubscribersThisMonth,
        expiredSubscriptions,
        dailyRevenue,
        monthlyRevenue,
        totalRevenue,
        totalCollections,
        totalBalance
      }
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
    const pmeId = req.user.id;

    const subscriptions = await Subscription.find({ pme: pmeId })
      .populate('citizen', 'name phone email location avatar')
      .sort({ createdAt: -1 });

    const clients = subscriptions.map(sub => {
      const citizen = sub.citizen || {};
      const address = citizen.location?.address || `${citizen.location?.quartier || ''}, ${citizen.location?.commune || ''}`.replace(/^, /, '');
      return {
        id: citizen._id || sub._id,
        name: citizen.name || 'Citoyen Inconnu',
        phone: citizen.phone,
        email: citizen.email,
        address: address.trim() || 'Adresse non renseignée',
        subscriptionStatus: sub.status,
        paymentStatus: sub.status === 'active' ? 'A jour' : 'En retard',
        monthlyRate: sub.amount,
        montant: sub.amount,
        subscribedAt: sub.createdAt,
        createdAt: sub.createdAt,
        citizen: {
          id: citizen._id,
          name: citizen.name,
          phone: citizen.phone,
          email: citizen.email,
          location: citizen.location
        }
      };
    });

    res.status(200).json({
      success: true,
      data: clients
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
    const pme = await User.findById(req.user.id).populate('pmeInfo.collectors');
    res.status(200).json({
      success: true,
      data: pme.pmeInfo?.collectors || []
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Add collector to PME
// @route   POST /api/pme/collectors
// @access  Private (PME)
exports.addCollector = async (req, res, next) => {
  try {
    const { collectorId } = req.body;
    const collector = await User.findById(collectorId);

    if (!collector) {
      return res.status(400).json({
        success: false,
        message: 'Collector not found'
      });
    }

    const pme = await User.findById(req.user.id);
    if (!pme.pmeInfo) pme.pmeInfo = {};
    if (!pme.pmeInfo.collectors) pme.pmeInfo.collectors = [];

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
};
