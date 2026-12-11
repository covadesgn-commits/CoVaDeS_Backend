const Abonnement = require('../models/Abonnement.model');
const Payment = require('../models/Payment.model');
const Prestation = require('../models/Prestation.model');
const User = require('../models/User.model');
const { createNotification } = require('../utils/notifications');
const { isSimulationEnabled } = require('../utils/payment');
const { cityForCommune, defaultCity, defaultCommune } = require('../utils/guineaGeography');

function escapeRegex(text) {
  if (!text) return '';
  return text.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, '\\$&');
}

/**
 * Passe automatiquement à "expired" les abonnements actifs dont la date de fin est dépassée.
 */
async function expireOverdueAbonnements(filter = {}) {
  if (typeof Abonnement.updateMany !== 'function') return;
  await Abonnement.updateMany(
    { ...filter, status: 'active', endDate: { $lt: new Date() } },
    { $set: { status: 'expired' } }
  );
}

exports.expireOverdueAbonnements = expireOverdueAbonnements;

/**
 * Recherche des PME disponibles et actives pour une commune donnée
 */
exports.getAvailablePMEs = async ({ commune, quartier }) => {
  const query = {
    role: 'pme',
    isActive: true,
    $or: [
      { validationStatus: 'approved' },
      { validationStatus: { $exists: false } } // Rétro-compatibilité
    ]
  };

  if (commune && commune.trim().length > 0) {
    const escapedCommune = escapeRegex(commune.trim());
    query['location.commune'] = new RegExp(`^${escapedCommune}$`, 'i');
  }

  const pmes = await User.find(query)
    .select('name phone email location pmeInfo isActive validationStatus')
    .lean();

  return pmes.map(pme => ({
    id: pme._id,
    _id: pme._id,
    name: pme.pmeInfo?.businessName || pme.name,
    businessName: pme.pmeInfo?.businessName || pme.name,
    phone: pme.phone,
    email: pme.email || '',
    address: pme.location?.address || `${pme.location?.quartier || ''}, ${pme.location?.commune || ''}`,
    commune: pme.location?.commune || commune || 'Kaloum',
    quartier: pme.location?.quartier || '',
    location: pme.location,
    pmeInfo: pme.pmeInfo,
    monthlyPrice: 30000,
    rating: 4.8,
    reviewCount: 12,
    serviceDays: 'Lun, Mer, Ven'
  }));
};

/**
 * Récupère l'abonnement actif d'un citoyen
 */
exports.getActiveAbonnement = async (citizenId) => {
  await expireOverdueAbonnements({ citizen: citizenId });
  const activeSub = await Abonnement.findOne({
    citizen: citizenId,
    status: 'active',
    endDate: { $gte: new Date() }
  })
  .populate('pme', 'name phone email location pmeInfo')
  .sort({ createdAt: -1 });

  return activeSub;
};

/**
 * Enregistre et active un abonnement avec création du paiement associé (GNF)
 */
exports.processPayment = async (citizenId, { pmeId, amount = 30000, paymentMethod = 'orange_money', currency = 'GNF' }) => {
  await expireOverdueAbonnements({ citizen: citizenId });

  const citizen = await User.findById(citizenId);
  if (!citizen) {
    const err = new Error('Citoyen introuvable');
    err.statusCode = 404;
    throw err;
  }

  const pme = await User.findById(pmeId);
  if (!pme || pme.role !== 'pme' || pme.isActive === false) {
    const err = new Error('PME introuvable ou non valide');
    err.statusCode = 404;
    throw err;
  }

  const finalAmount = Number(amount) || 30000;
  if (finalAmount <= 0) {
    const err = new Error('Le montant doit être strictement positif');
    err.statusCode = 400;
    throw err;
  }

  // En production hors mode simulation, exiger une passerelle configurée (sauf espèces)
  const hasOnlinePsp = Boolean(
    (paymentMethod === 'orange_money' && process.env.ORANGE_MONEY_API_URL && process.env.ORANGE_MONEY_MERCHANT_KEY) ||
    ((paymentMethod === 'mtn_momo' || paymentMethod === 'momo') && process.env.MTN_MOMO_API_URL && process.env.MTN_MOMO_SUBSCRIPTION_KEY)
  );
  if (paymentMethod !== 'cash' && !isSimulationEnabled() && !hasOnlinePsp) {
    const err = new Error('Passerelle de paiement mobile non configurée en production');
    err.statusCode = 503;
    throw err;
  }

  // Vérifier si un abonnement est déjà actif
  const existingActive = await Abonnement.findOne({
    citizen: citizenId,
    status: 'active',
    endDate: { $gte: new Date() }
  });

  if (existingActive) {
    const err = new Error('ALREADY_SUBSCRIBED: Vous posséddez déjà un abonnement actif.');
    err.statusCode = 400;
    throw err;
  }

  const transactionId = `TXN-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  const reference = `SUB-${pme.name.substring(0, 3).toUpperCase()}-${Date.now().toString().slice(-6)}`;
  const now = new Date();

  const abonnement = await Abonnement.create({
    citizen: citizenId,
    pme: pmeId,
    amount: finalAmount,
    currency: currency || 'GNF',
    status: 'active',
    startDate: now,
    endDate: new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000), // 30 jours
    transactionId,
    reference,
    paymentMethod
  });

  // Tracer la transaction dans la collection Payment
  let paymentRecord = null;
  if (typeof Payment.create === 'function') {
    paymentRecord = await Payment.create({
      user: citizenId,
      type: paymentMethod === 'momo' ? 'mtn_momo' : paymentMethod,
      amount: finalAmount,
      currency: currency || 'GNF',
      status: 'completed',
      purpose: 'subscription',
      relatedEntity: { type: 'subscription', id: abonnement._id },
      providerTransactionId: transactionId,
      phoneNumber: citizen.phone,
      transactionDate: now,
      completedDate: now,
      metadata: { pmeId: pmeId.toString(), reference, simulated: isSimulationEnabled() }
    });
    if (paymentRecord && typeof abonnement.save === 'function') {
      abonnement.payment = paymentRecord._id;
      await abonnement.save();
    }
  }

  // Notification citoyen
  await createNotification(
    citizenId,
    'new_subscription',
    'Abonnement activé avec succès',
    `Votre abonnement auprès de la PME "${pme.name}" est actif pour 30 jours.`,
    { type: 'subscription', id: abonnement._id },
    'medium',
    '/subscription'
  );

  // Notification PME
  await createNotification(
    pmeId,
    'new_subscription',
    'Nouveau citoyen abonné',
    `${citizen.name} (${citizen.phone}) s'est abonné(e) à vos services dans la commune de ${citizen.location?.commune || 'votre zone'}.`,
    { type: 'subscription', id: abonnement._id, citizenId },
    'high',
    '/pme/finances'
  );

  return {
    abonnementId: abonnement._id,
    paiementId: paymentRecord ? paymentRecord._id : abonnement._id,
    reference,
    transactionId,
    montant: abonnement.amount,
    devise: abonnement.currency || 'GNF',
    statut: abonnement.status,
    pmeOrangeMoney: pme.phone,
    startDate: abonnement.startDate,
    endDate: abonnement.endDate
  };
};

/**
 * Récupère l'historique des abonnements d'un citoyen
 */
exports.getMySubscriptions = async (citizenId) => {
  await expireOverdueAbonnements({ citizen: citizenId });
  return await Abonnement.find({ citizen: citizenId })
    .populate('pme', 'name phone email location pmeInfo')
    .sort({ createdAt: -1 });
};

/**
 * Résilier l'abonnement actif d'un citoyen
 */
exports.cancelActiveAbonnement = async (citizenId) => {
  await expireOverdueAbonnements({ citizen: citizenId });
  const activeSub = await Abonnement.findOne({
    citizen: citizenId,
    status: 'active',
    endDate: { $gte: new Date() }
  });

  if (!activeSub) {
    const err = new Error('NO_ACTIVE_SUBSCRIPTION: Aucun abonnement actif à résilier.');
    err.statusCode = 400;
    throw err;
  }

  activeSub.status = 'cancelled';
  await activeSub.save();

  return activeSub;
};

/**
 * Créer une demande de prestation événementielle
 */
exports.createPrestationRequest = async (citizenId, data) => {
  const { pmeId, eventType, wasteType, peopleCount, location, notes, eventDate } = data;

  const citizen = await User.findById(citizenId);
  if (!citizen) {
    const err = new Error('Citoyen introuvable');
    err.statusCode = 404;
    throw err;
  }

  const pme = await User.findById(pmeId);
  if (!pme || pme.role !== 'pme') {
    const err = new Error('PME introuvable');
    err.statusCode = 404;
    throw err;
  }

  const prestation = await Prestation.create({
    citizen: citizenId,
    pme: pmeId,
    eventType: eventType || 'Événement privé',
    wasteType: wasteType || 'Déchets mixtes',
    peopleCount: peopleCount || '100',
    location: {
      // Correctif V2 blocage 11 (point 19 Labé) : la ville se déduit de la
      // commune via GuineaGeography. Un `city: "Labé"` envoyé hors de
      // `location` (cas du test API V2) était ignoré et le défaut
      // 'Conakry' l'écrasait : une prestation pour Labé était stockée à
      // Conakry. On accepte aussi un `city` au premier niveau du body.
      // Commune inconnue -> ville fournie, sinon ville du pilote (Labé).
      city: cityForCommune(location?.commune || citizen.location?.commune)
        || location?.city || data.city || citizen.location?.city || defaultCity,
      commune: location?.commune || citizen.location?.commune || defaultCommune,
      quartier: location?.quartier || citizen.location?.quartier || '',
      address: location?.address || citizen.location?.address || ''
    },
    eventDate: eventDate ? new Date(eventDate) : new Date(),
    notes: notes || '',
    status: 'pending'
  });

  // Notifier la PME avec les coordonnées complètes du citoyen
  await createNotification(
    pmeId,
    'prestation_request',
    'Nouvelle demande de prestation événementielle',
    `Le citoyen ${citizen.name} (Tél: ${citizen.phone}) sollicite une prestation pour un(e) ${eventType} (${location?.commune || 'votre localité'}).`,
    { type: 'prestation', id: prestation._id },
    'high',
    '/pme/prestations'
  );

  // Notification de confirmation au citoyen
  await createNotification(
    citizenId,
    'prestation',
    'Demande de prestation enregistrée',
    `Votre demande de prestation a été transmise à "${pme.name}". La structure vous contactera au ${citizen.phone}.`,
    { type: 'prestation', id: prestation._id },
    'medium',
    '/prestation'
  );

  return prestation;
};

/**
 * Récupérer les prestations du citoyen connecté
 */
exports.getMyPrestations = async (citizenId) => {
  return await Prestation.find({ citizen: citizenId })
    .populate('pme', 'name phone email location pmeInfo')
    .sort({ createdAt: -1 });
};

/**
 * Récupérer les prestations reçues par une PME
 */
exports.getPmePrestations = async (pmeId, status = null) => {
  const query = { pme: pmeId };
  if (status) query.status = status;

  return await Prestation.find(query)
    .populate('citizen', 'name phone location')
    .sort({ createdAt: -1 });
};

/**
 * Traiter (valider ou refuser) une prestation par la PME
 */
exports.updatePrestationStatus = async (pmeId, prestationId, { status, reason }) => {
  const prestation = await Prestation.findById(prestationId);
  if (!prestation) {
    const err = new Error('Prestation introuvable');
    err.statusCode = 404;
    throw err;
  }

  if (prestation.pme.toString() !== pmeId.toString()) {
    const err = new Error('Non autorisé : cette prestation ne relève pas de votre PME');
    err.statusCode = 403;
    throw err;
  }

  if (!['accepted', 'rejected', 'completed'].includes(status)) {
    const err = new Error('Statut invalide. Utilisez "accepted", "rejected" ou "completed".');
    err.statusCode = 400;
    throw err;
  }

  prestation.status = status;
  if (status === 'accepted') prestation.acceptedAt = new Date();
  if (status === 'completed') prestation.completedAt = new Date();
  if (status === 'rejected') prestation.rejectionReason = reason || 'Non spécifié';

  await prestation.save();

  // Notifier le citoyen
  const pme = await User.findById(pmeId);
  const statusLabel = status === 'accepted' ? 'acceptée' : (status === 'rejected' ? 'rejetée' : 'terminée');
  const message = status === 'rejected'
    ? `Votre demande de prestation auprès de ${pme.name} a été rejetée. Motif : ${reason || 'Non spécifié'}`
    : `Votre demande de prestation auprès de ${pme.name} a été ${statusLabel}.`;

  await createNotification(
    prestation.citizen,
    'prestation',
    `Demande de prestation ${statusLabel}`,
    message,
    { type: 'prestation', id: prestation._id, status },
    'high',
    '/prestation'
  );

  return prestation;
};
