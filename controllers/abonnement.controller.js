const Subscription = require('../models/Subscription.model');
const User = require('../models/User.model');
const Payment = require('../models/Payment.model');

const { createNotification } = require('../utils/notifications');

// @desc    Get available PMEs matching citizen commune/quartier
// @route   GET /api/abonnements/available
// @access  Private (Citizen)
exports.getAvailablePMEs = async (req, res, next) => {
  try {
    const { commune, quartier } = req.query;

    const filter = {
      role: 'pme',
      isActive: true,
      $or: [
        { 'pmeInfo.validationStatus': 'approved' },
        { 'pmeInfo.validationStatus': 'validated' }
      ]
    };

    if (commune) {
      filter['location.commune'] = { $regex: new RegExp(commune, 'i') };
    }

    const pmes = await User.find(filter)
      .select('name phone email location pmeInfo avatar')
      .populate('pmeInfo.zone');

    res.status(200).json({
      success: true,
      data: pmes
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get current user active subscription
// @route   GET /api/abonnements/active
// @access  Private
exports.getActiveAbonnement = async (req, res, next) => {
  try {
    const activeSub = await Subscription.findOne({
      citizen: req.user.id,
      status: 'active'
    }).populate('pme', 'name phone email location pmeInfo avatar');

    res.status(200).json({
      success: true,
      data: activeSub || null
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Process subscription payment (RPC replacement)
// @route   POST /api/abonnements/pay
// @access  Private (Citizen)
exports.paySubscription = async (req, res, next) => {
  try {
    const { pmeId, amount } = req.body;

    if (!pmeId) {
      return res.status(400).json({
        success: false,
        message: 'PME ID is required'
      });
    }

    // Check if citizen already has an active subscription to this or any PME
    const existingActive = await Subscription.findOne({
      citizen: req.user.id,
      status: 'active'
    });

    if (existingActive) {
      return res.status(400).json({
        success: false,
        code: 'ALREADY_SUBSCRIBED',
        message: 'Vous avez déjà un abonnement actif'
      });
    }

    // Calculate end date (1 month from now)
    const startDate = new Date();
    const endDate = new Date();
    endDate.setMonth(endDate.getMonth() + 1);

    // Create active subscription
    const subscription = await Subscription.create({
      citizen: req.user.id,
      pme: pmeId,
      status: 'active',
      amount: amount || 30000,
      startDate,
      endDate
    });

    // Create payment record
    const payment = await Payment.create({
      user: req.user.id,
      type: 'orange_money',
      amount: amount || 30000,
      currency: 'GNF',
      status: 'completed',
      purpose: 'subscription',
      relatedEntity: {
        type: 'subscription',
        id: subscription._id
      },
      phoneNumber: req.user.phone,
      transactionDate: new Date(),
      completedDate: new Date()
    });

    subscription.paymentHistory = [payment._id];
    await subscription.save();

    // Update PME balance
    await User.findByIdAndUpdate(pmeId, {
      $inc: { 'pmeInfo.balance': amount || 30000 }
    });

    // Notify PME of new subscriber
    await createNotification(
      pmeId,
      'new_subscription',
      'Nouveau citoyen abonné',
      `Le citoyen ${req.user.name || 'Un citoyen'} s'est abonné à vos services de collecte (${amount || 30000} GNF/mois).`,
      { type: 'user', id: req.user.id }
    );

    res.status(201).json({
      success: true,
      data: {
        statut: 'success',
        message: 'Paiement effectué et abonnement activé',
        subscriptionId: subscription._id,
        paymentId: payment._id
      }
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Cancel active subscription (RPC replacement)
// @route   POST /api/abonnements/cancel
// @access  Private (Citizen)
exports.cancelActiveAbonnement = async (req, res, next) => {
  try {
    const activeSub = await Subscription.findOne({
      citizen: req.user.id,
      status: 'active'
    });

    if (!activeSub) {
      return res.status(404).json({
        success: false,
        code: 'NO_ACTIVE_SUBSCRIPTION',
        message: 'Aucun abonnement actif trouvé'
      });
    }

    activeSub.status = 'cancelled';
    await activeSub.save();

    res.status(200).json({
      success: true,
      message: 'Abonnement annulé avec succès'
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get citizen subscriptions list
// @route   GET /api/abonnements/my-subscriptions
// @access  Private (Citizen)
exports.getMySubscriptions = async (req, res, next) => {
  try {
    const subscriptions = await Subscription.find({ citizen: req.user.id })
      .populate('pme', 'name phone email location pmeInfo')
      .sort({ createdAt: -1 });

    res.status(200).json({
      success: true,
      data: subscriptions
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Request a prestation from a PME for an event
// @route   POST /api/abonnements/prestation-request
// @access  Private (Citizen)
exports.requestPrestation = async (req, res, next) => {
  try {
    const { pmeId, eventType, wasteType, peopleCount, location, notes } = req.body;

    if (!pmeId) {
      return res.status(400).json({
        success: false,
        message: 'PME ID is required'
      });
    }

    const pme = await User.findById(pmeId);
    if (!pme) {
      return res.status(404).json({
        success: false,
        message: 'PME non trouvée'
      });
    }

    const citizen = await User.findById(req.user.id);
    const citizenName = citizen?.name || 'Un citoyen';
    const citizenPhone = citizen?.phone || '';

    // Create persistent notification for the PME
    const locStr = location?.commune ? `${location.commune} (${location.city || 'Guinée'})` : 'votre zone';
    const notifMessage = `${citizenName} (Tél: ${citizenPhone}) a envoyé une demande de prestation pour un événement "${eventType || 'Événement'}" (${peopleCount || 'N/A'} pers.) à ${locStr}.`;

    await createNotification(
      pme._id,
      'prestation_request',
      'Nouvelle demande de prestation',
      notifMessage,
      { type: 'user', id: citizen?._id || req.user.id },
      'high'
    );

    res.status(200).json({
      success: true,
      message: 'Demande de prestation transmise à la PME avec succès.',
      data: {
        pmeId: pme._id,
        pmeName: pme.name,
        pmePhone: pme.phone
      }
    });
  } catch (error) {
    next(error);
  }
};
