const abonnementService = require('../services/abonnement.service');

// @desc    Obtenir les PME disponibles par localité
// @route   GET /api/abonnements/available
// @access  Public ou Private
exports.getAvailablePMEs = async (req, res, next) => {
  try {
    const { commune, quartier } = req.query;
    const pmes = await abonnementService.getAvailablePMEs({ commune, quartier });
    res.status(200).json({
      success: true,
      count: pmes.length,
      data: pmes
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Obtenir l'abonnement actif du citoyen
// @route   GET /api/abonnements/active
// @access  Private (Citoyen)
exports.getActiveAbonnement = async (req, res, next) => {
  try {
    const activeSub = await abonnementService.getActiveAbonnement(req.user.id);
    res.status(200).json({
      success: true,
      data: activeSub || null
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Payer / activer un abonnement auprès d'une PME
// @route   POST /api/abonnements/pay
// @access  Private (Citoyen)
exports.paySubscription = async (req, res, next) => {
  try {
    const { pmeId, amount, paymentMethod } = req.body;
    if (!pmeId) {
      return res.status(400).json({
        success: false,
        message: 'L\'identifiant de la PME (pmeId) est obligatoire'
      });
    }

    const result = await abonnementService.processPayment(req.user.id, {
      pmeId,
      amount,
      paymentMethod
    });

    res.status(201).json({
      success: true,
      message: 'Abonnement activé avec succès',
      data: result
    });
  } catch (error) {
    if (error.message.includes('ALREADY_SUBSCRIBED')) {
      return res.status(400).json({
        success: false,
        code: 'ALREADY_SUBSCRIBED',
        message: error.message
      });
    }
    next(error);
  }
};

// @desc    Historique des abonnements du citoyen
// @route   GET /api/abonnements/my-subscriptions
// @access  Private (Citoyen)
exports.getMySubscriptions = async (req, res, next) => {
  try {
    const list = await abonnementService.getMySubscriptions(req.user.id);
    res.status(200).json({
      success: true,
      count: list.length,
      data: list
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Résilier l'abonnement actif
// @route   POST /api/abonnements/cancel
// @access  Private (Citoyen)
exports.cancelSubscription = async (req, res, next) => {
  try {
    const cancelled = await abonnementService.cancelActiveAbonnement(req.user.id);
    res.status(200).json({
      success: true,
      message: 'Abonnement résilié avec succès',
      data: cancelled
    });
  } catch (error) {
    if (error.message.includes('NO_ACTIVE_SUBSCRIPTION')) {
      return res.status(400).json({
        success: false,
        code: 'NO_ACTIVE_SUBSCRIPTION',
        message: error.message
      });
    }
    next(error);
  }
};

// @desc    Créer une demande de prestation événementielle
// @route   POST /api/abonnements/prestation-request
// @access  Private (Citoyen)
exports.createPrestationRequest = async (req, res, next) => {
  try {
    const prestation = await abonnementService.createPrestationRequest(req.user.id, req.body);
    res.status(201).json({
      success: true,
      message: 'Demande de prestation transmise à la PME avec succès',
      data: prestation
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Obtenir les prestations du citoyen
// @route   GET /api/abonnements/my-prestations
// @access  Private (Citoyen)
exports.getMyPrestations = async (req, res, next) => {
  try {
    const list = await abonnementService.getMyPrestations(req.user.id);
    res.status(200).json({
      success: true,
      count: list.length,
      data: list
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Obtenir les prestations reçues par une PME
// @route   GET /api/pme/prestations
// @access  Private (PME)
exports.getPmePrestations = async (req, res, next) => {
  try {
    const list = await abonnementService.getPmePrestations(req.user.id, req.query.status);
    res.status(200).json({
      success: true,
      count: list.length,
      data: list
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Traiter une prestation reçue (accepter / refuser)
// @route   PUT /api/pme/prestations/:id/status
// @access  Private (PME)
exports.updatePrestationStatus = async (req, res, next) => {
  try {
    const { status, reason } = req.body;
    const updated = await abonnementService.updatePrestationStatus(
      req.user.id,
      req.params.id,
      { status, reason }
    );
    res.status(200).json({
      success: true,
      message: `Prestation ${status === 'accepted' ? 'acceptée' : 'mise à jour'} avec succès`,
      data: updated
    });
  } catch (error) {
    next(error);
  }
};
