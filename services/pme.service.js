const User = require('../models/User.model');
const CitizenReport = require('../models/CitizenReport.model');
const Abonnement = require('../models/Abonnement.model');
const Prestation = require('../models/Prestation.model');
const Zone = require('../models/Zone.model');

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
    throw new Error('PME introuvable');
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

  // 1. Abonnements actifs
  const activeAbonnements = await Abonnement.find({
    pme: pmeId,
    status: 'active'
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
  // Somme totale de tous les abonnements passés et présents
  const allAbonnements = await Abonnement.find({ pme: pmeId });
  const totalRevenue = allAbonnements.reduce((sum, sub) => sum + (sub.amount || 0), 0);

  // Revenu mensuel : somme des abonnements actifs ce mois-ci
  const monthlyRevenue = activeAbonnements.reduce((sum, sub) => sum + (sub.amount || 30000), 0);

  // Revenu journalier : abonnements souscrits aujourd'hui
  const dailyAbonnements = allAbonnements.filter(sub => sub.createdAt && new Date(sub.createdAt) >= startOfDay);
  const dailyRevenue = dailyAbonnements.reduce((sum, sub) => sum + (sub.amount || 0), 0);

  // 5. Total des collectes réalisées
  const totalCollections = await CitizenReport.countDocuments({
    assignedPME: pmeId,
    status: { $in: ['collectée', 'livrée_ztt'] }
  });

  // Solde disponible (pour une PME, le cumul des revenus perçus)
  const totalBalance = monthlyRevenue;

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
 * Mise à jour autorisée du profil de la PME
 */
exports.updatePmeProfile = async (pmeId, updateData) => {
  const pme = await User.findById(pmeId);
  if (!pme || pme.role !== 'pme') {
    throw new Error('PME introuvable');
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
