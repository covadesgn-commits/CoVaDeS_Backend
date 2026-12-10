const mongoose = require('mongoose');
const User = require('../models/User.model');
const CitizenReport = require('../models/CitizenReport.model');
const Abonnement = require('../models/Abonnement.model');
const Prestation = require('../models/Prestation.model');
const Zone = require('../models/Zone.model');
const { buildPhoneQuery } = require('../utils/phone');

function escapeRegex(text) {
  if (!text) return '';
  return text.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, '\\$&');
}

/**
 * Récupère les données complètes du tableau de bord d'une PME
 */
exports.getDashboardData = async (pmeId) => {
  const pme = await User.findById(pmeId)
    .populate('pmeInfo.zone')
    .populate('pmeInfo.collectors', 'name phone email role')
    .populate('assignedMairie', 'name phone location mairieInfo')
    .populate('validatedBy', 'name phone');

  if (!pme || pme.role !== 'pme') {
    const err = new Error('PME introuvable');
    err.statusCode = 404;
    throw err;
  }

  // Requête de signalements liés à la PME ou sa commune
  const pmeCommune = pme.location?.commune;
  const pmeZoneId = pme.pmeInfo?.zone?._id || pme.pmeInfo?.zone;

  const reportOrConditions = [{ assignedPME: pmeId }];
  if (pmeZoneId) {
    reportOrConditions.push({ assignedZone: pmeZoneId });
  }

  const reportsQuery = { $or: reportOrConditions };

  const [
    totalReports,
    pendingReports,
    inProgressReports,
    completedReports,
    totalSubscribers,
    totalPrestations,
    recentReports,
    recentPrestations
  ] = await Promise.all([
    CitizenReport.countDocuments(reportsQuery),
    CitizenReport.countDocuments({ ...reportsQuery, status: 'reçu' }),
    CitizenReport.countDocuments({ ...reportsQuery, status: { $in: ['acceptée', 'en_route'] } }),
    CitizenReport.countDocuments({ ...reportsQuery, status: { $in: ['collectée', 'livrée_ztt'] } }),
    Abonnement.countDocuments({ pme: pmeId, status: 'active' }),
    Prestation.countDocuments({ pme: pmeId }),
    CitizenReport.find(reportsQuery)
      .populate('citizen', 'name phone location')
      .populate('assignedCollector', 'name phone')
      .populate('assignedZone', 'name commune')
      .sort({ createdAt: -1 })
      .limit(10),
    Prestation.find({ pme: pmeId })
      .populate('citizen', 'name phone location')
      .sort({ createdAt: -1 })
      .limit(5)
  ]);

  return {
    pme,
    stats: {
      totalReports,
      pendingReports,
      inProgressReports,
      completedReports,
      totalSubscribers,
      totalPrestations
    },
    recentReports,
    recentPrestations
  };
};

/**
 * Récupère les statistiques détaillées (financières et opérationnelles) de la PME
 */
exports.getStats = async (pmeId) => {
  const now = new Date();
  const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

  if (typeof Abonnement.updateMany === 'function') {
    await Abonnement.updateMany(
      { pme: pmeId, status: 'active', endDate: { $lt: now } },
      { $set: { status: 'expired' } }
    );
  }

  // 1. Abonnements actifs non expirés
  const activeAbonnements = await Abonnement.find({
    pme: pmeId,
    status: 'active',
    endDate: { $gte: now }
  });

  const activeClients = activeAbonnements.length;

  // 2. Nouveaux abonnés ce mois-ci
  const newSubscribersThisMonth = await Abonnement.countDocuments({
    pme: pmeId,
    startDate: { $gte: startOfMonth }
  });

  // 3. Abonnements expirés
  const expiredSubscriptions = await Abonnement.countDocuments({
    pme: pmeId,
    status: 'expired'
  });

  // 4. Revenus
  const allAbonnements = await Abonnement.find({ pme: pmeId });
  const totalRevenue = allAbonnements.reduce((sum, sub) => sum + (sub.amount || 0), 0);

  // Revenu mensuel : abonnements créés/démarrés ce mois-ci (ou actifs ce mois)
  const monthlyRevenue = activeAbonnements.reduce((sum, sub) => sum + (sub.amount || 30000), 0);

  // Revenu journalier : abonnements souscrits aujourd'hui
  const dailyAbonnements = allAbonnements.filter(sub => sub.createdAt && new Date(sub.createdAt) >= startOfDay);
  const dailyRevenue = dailyAbonnements.reduce((sum, sub) => sum + (sub.amount || 0), 0);

  // 5. Total des collectes réalisées
  const totalCollections = await CitizenReport.countDocuments({
    assignedPME: pmeId,
    status: { $in: ['collectée', 'livrée_ztt', 'tri_effectué', 'disponible_matière', 'récupéré_usine'] }
  });

  // Solde cumulé des revenus perçus
  const totalBalance = totalRevenue;

  return {
    activeClients,
    newSubscribersThisMonth,
    expiredSubscriptions,
    dailyRevenue,
    monthlyRevenue,
    totalRevenue,
    totalCollections,
    totalBalance
  };
};

/**
 * Récupère la liste des citoyens abonnés à la PME
 */
exports.getClients = async (pmeId) => {
  const abonnements = await Abonnement.find({ pme: pmeId })
    .populate('citizen', 'name phone email location avatar')
    .sort({ createdAt: -1 });

  const clients = abonnements.map(sub => {
    const citizen = sub.citizen || {};
    const now = new Date();
    const isStillActive = sub.status === 'active' && sub.endDate && new Date(sub.endDate) >= now;

    let paymentStatus = 'A jour';
    if (!isStillActive) {
      paymentStatus = sub.status === 'cancelled' ? 'Non payé' : 'En retard';
    }

    return {
      id: citizen._id || sub._id,
      _id: citizen._id || sub._id,
      subscriptionId: sub._id,
      name: citizen.name || 'Citoyen abonné',
      phone: citizen.phone || '',
      email: citizen.email || '',
      address: citizen.location?.address || `${citizen.location?.quartier || ''}, ${citizen.location?.commune || ''}`.trim(),
      commune: citizen.location?.commune || '',
      quartier: citizen.location?.quartier || '',
      subscriptionStatus: isStillActive ? 'active' : 'inactive',
      paymentStatus,
      monthlyRate: sub.amount || 30000,
      startDate: sub.startDate,
      endDate: sub.endDate,
      subscribedAt: sub.createdAt || sub.startDate || new Date(),
      paymentMethod: sub.paymentMethod || 'orange_money',
      reference: sub.reference || '',
      citizen: citizen
    };
  });

  return clients;
};

/**
 * Récupère l'historique des paiements / abonnements perçus par la PME
 */
exports.getPaymentHistory = async (pmeId) => {
  const abonnements = await Abonnement.find({ pme: pmeId })
    .populate('citizen', 'name phone')
    .sort({ createdAt: -1 });

  return abonnements.map(sub => ({
    id: sub._id,
    _id: sub._id,
    citizen: sub.citizen,
    citoyenName: sub.citizen?.name || 'Citoyen abonné',
    amount: sub.amount || 30000,
    montant: sub.amount || 30000,
    status: sub.status === 'active' ? 'payé' : sub.status,
    statut: sub.status === 'active' ? 'A jour' : 'En retard',
    reference: sub.reference || sub.transactionId || `PAY-${sub._id.toString().slice(-6)}`,
    paymentMethod: sub.paymentMethod || 'orange_money',
    createdAt: sub.createdAt || sub.startDate,
    startDate: sub.startDate,
    endDate: sub.endDate
  }));
};

/**
 * Récupère les abonnements de la PME (citoyen peuplé)
 */
exports.getSubscriptions = async (pmeId) => {
  const abonnements = await Abonnement.find({ pme: pmeId })
    .populate('citizen', 'name phone email location')
    .sort({ createdAt: -1 });

  return abonnements.map(sub => ({
    id: sub._id,
    _id: sub._id,
    citizen: sub.citizen,
    citoyenName: sub.citizen?.name || 'Citoyen abonné',
    citizenPhone: sub.citizen?.phone || '',
    amount: sub.amount || 30000,
    montant: sub.amount || 30000,
    currency: sub.currency || 'GNF',
    status: sub.status,
    startDate: sub.startDate,
    endDate: sub.endDate,
    paymentMethod: sub.paymentMethod || 'orange_money',
    reference: sub.reference || sub.transactionId || `ABO-${sub._id.toString().slice(-6)}`,
    createdAt: sub.createdAt
  }));
};

/**
 * Récupère les factures de la PME.
 * Pas de modèle Facture : une facture est dérivée de chaque abonnement
 * (montant, statut, dates, citoyen, référence).
 */
exports.getInvoices = async (pmeId) => {
  const subscriptions = await exports.getSubscriptions(pmeId);

  return subscriptions.map(sub => ({
    id: sub._id,
    _id: sub._id,
    reference: sub.reference,
    invoiceNumber: sub.reference,
    citizen: sub.citizen,
    citoyenName: sub.citoyenName,
    citizenPhone: sub.citizenPhone,
    amount: sub.amount,
    montant: sub.montant,
    currency: sub.currency,
    status: sub.status === 'active' ? 'payée' : sub.status,
    statut: sub.status === 'active' ? 'Payée' : sub.status,
    issueDate: sub.createdAt || sub.startDate,
    dueDate: sub.endDate,
    startDate: sub.startDate,
    endDate: sub.endDate,
    paymentMethod: sub.paymentMethod,
    createdAt: sub.createdAt
  }));
};

/**
 * Mise à jour autorisée du profil de la PME
 */
exports.updatePmeProfile = async (pmeId, updateData) => {
  const pme = await User.findById(pmeId);
  if (!pme || pme.role !== 'pme') {
    const err = new Error('PME introuvable');
    err.statusCode = 404;
    throw err;
  }

  // Champs de premier niveau autorisés
  if (updateData.name) pme.name = updateData.name.trim();
  if (updateData.email) pme.email = updateData.email.trim().toLowerCase();
  if (updateData.avatar) pme.avatar = updateData.avatar;

  if (updateData.location) {
    if (!pme.location) pme.location = {};
    if (updateData.location.address) pme.location.address = updateData.location.address;
    if (updateData.location.quartier) pme.location.quartier = updateData.location.quartier;
    if (updateData.location.commune) pme.location.commune = updateData.location.commune;
    if (updateData.location.coordinates) pme.location.coordinates = updateData.location.coordinates;
  }

  // Champs pmeInfo autorisés (sans toucher à validationStatus)
  if (!pme.pmeInfo) pme.pmeInfo = {};
  if (updateData.businessName) pme.pmeInfo.businessName = updateData.businessName.trim();
  if (updateData.ifu) pme.pmeInfo.ifu = updateData.ifu.trim();
  if (updateData.rccm) pme.pmeInfo.rccm = updateData.rccm.trim();
  if (updateData.licenseNumber) pme.pmeInfo.licenseNumber = updateData.licenseNumber.trim();

  await pme.save();

  return await User.findById(pmeId)
    .populate('pmeInfo.zone')
    .populate('pmeInfo.collectors')
    .populate('assignedMairie', 'name phone location');
};

/**
 * Ajoute ou crée un collecteur et l'associe à l'équipe de la PME.
 * Accepte soit { collectorId }, soit { name, phone, email }.
 */
exports.addCollector = async (pmeId, payload = {}) => {
  const pme = await User.findById(pmeId);
  if (!pme || pme.role !== 'pme') {
    const err = new Error('PME introuvable');
    err.statusCode = 404;
    throw err;
  }

  let collector = null;
  const { collectorId, name, phone, email } = payload;

  if (collectorId) {
    if (!mongoose.Types.ObjectId.isValid(collectorId)) {
      const err = new Error('Identifiant de collecteur invalide');
      err.statusCode = 400;
      throw err;
    }
    collector = await User.findById(collectorId);
    if (!collector) {
      const err = new Error('Collecteur introuvable');
      err.statusCode = 404;
      throw err;
    }
  } else if (name && phone) {
    const cleanPhone = String(phone).trim();
    const existing = await User.findOne(buildPhoneQuery(cleanPhone));
    if (existing) {
      if (!['collector', 'citizen'].includes(existing.role)) {
        const err = new Error(`Ce numéro est déjà associé à un compte "${existing.role}"`);
        err.statusCode = 400;
        throw err;
      }
      collector = existing;
    } else {
      collector = await User.create({
        name: String(name).trim(),
        phone: cleanPhone,
        email: email ? String(email).trim().toLowerCase() : undefined,
        role: 'collector',
        isActive: true,
        validationStatus: 'approved',
        location: pme.location
      });
    }
  } else {
    const err = new Error('collectorId ou (name et phone) requis');
    err.statusCode = 400;
    throw err;
  }

  if (!pme.pmeInfo) pme.pmeInfo = { collectors: [] };
  if (!Array.isArray(pme.pmeInfo.collectors)) pme.pmeInfo.collectors = [];

  if (!pme.pmeInfo.collectors.some(c => c.toString() === collector._id.toString())) {
    pme.pmeInfo.collectors.push(collector._id);
    await pme.save();
  }

  const updated = await User.findById(pmeId)
    .populate('pmeInfo.collectors', 'name phone email role');
  return updated.pmeInfo.collectors;
};
