const CitizenReport = require('../models/CitizenReport.model');
const Zone = require('../models/Zone.model');
const User = require('../models/User.model');
const ZTTEntry = require('../models/ZTTEntry.model');
const MaterialAvailable = require('../models/MaterialAvailable.model');
const PDFDocument = require('pdfkit');
const fs = require('fs');
const { createNotification } = require('../utils/notifications');

function escapeRegex(text) {
  return text.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, '\\$&');
}

// Get map data (reports, zones, PMEs)
exports.getMapData = async (commune = null) => {
  const query = {};
  if (commune) {
    query['location.commune'] = commune;
  }

  const reports = await CitizenReport.find(query)
    .populate('citizen', 'name phone')
    .populate('assignedPME', 'name pmeInfo')
    .select('location status category createdAt');

  const zones = await Zone.find({ isActive: true })
    .populate('assignedPME', 'name phone pmeInfo');

  const pmes = await User.find({ 
    role: 'pme', 
    isActive: true 
  }).select('name location pmeInfo');

  return {
    reports,
    zones,
    pmes
  };
};

// Get statistics
exports.getStatistics = async (commune = null) => {
  const reportQuery = {};
  if (commune) {
    reportQuery['location.commune'] = commune;
  }

  const totalReports = await CitizenReport.countDocuments(reportQuery);
  
  const reportsByStatus = await CitizenReport.aggregate([
    { $match: reportQuery },
    { $group: { _id: '$status', count: { $sum: 1 } } }
  ]);

  const reportsByCategory = await CitizenReport.aggregate([
    { $match: reportQuery },
    { $group: { _id: '$category', count: { $sum: 1 } } }
  ]);

  const pendingReports = await CitizenReport.countDocuments({
    ...reportQuery,
    status: 'reçu'
  });

  const totalCollected = await CitizenReport.countDocuments({
    ...reportQuery,
    status: { $in: ['collectée', 'livrée_ztt', 'tri_effectué', 'disponible_matière', 'récupéré_usine'] }
  });

  const resolvedReports = totalCollected;

  const totalZTTEntries = await ZTTEntry.countDocuments();
  const totalMaterialsAvailable = await MaterialAvailable.countDocuments({ status: 'disponible' });

  const zones = await Zone.countDocuments({ isActive: true });
  const coveredZones = await Zone.countDocuments({ 
    isActive: true, 
    assignedPME: { $ne: null } 
  });
  const uncoveredZones = zones - coveredZones;

  return {
    totalReports,
    pendingReports,
    resolvedReports,
    totalCollected,
    reportsByStatus,
    reportsByCategory,
    totalZTTEntries,
    totalMaterialsAvailable,
    zones: {
      total: zones,
      covered: coveredZones,
      uncovered: uncoveredZones
    }
  };
};

// Récupérer tous les signalements de la commune de la mairie
exports.getReportsInCommune = async (commune = null, mairieId = null) => {
  const query = {};
  if (mairieId && !commune) {
    query.assignedMairie = mairieId;
  } else if (commune) {
    const communeRegex = new RegExp(`^${escapeRegex(commune.trim())}$`, 'i');
    if (mairieId) {
      query.$or = [
        { assignedMairie: mairieId },
        { 'location.commune': communeRegex }
      ];
    } else {
      query['location.commune'] = communeRegex;
    }
  }

  const reports = await CitizenReport.find(query)
    .populate('citizen', 'name phone location')
    .populate('assignedPME', 'name phone location pmeInfo')
    .populate('assignedCollector', 'name phone')
    .populate('assignedZone', 'name commune')
    .sort({ createdAt: -1 });

  return reports;
};

// Get uncovered zones
exports.getUncoveredZones = async () => {
  const uncoveredZones = await Zone.find({
    isActive: true,
    assignedPME: null
  }).populate('assignedPME');

  return uncoveredZones;
};

// Generate PDF report
exports.generatePDFReport = async (commune = null, res) => {
  const stats = await exports.getStatistics(commune);
  const mapData = await exports.getMapData(commune);

  const doc = new PDFDocument();
  
  // Set response headers
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename=ecocollect-report-${Date.now()}.pdf`);

  doc.pipe(res);

  // Title
  doc.fontSize(20).text('EcoCollect - Rapport Statistique', { align: 'center' });
  doc.moveDown();

  // Date
  doc.fontSize(12).text(`Date: ${new Date().toLocaleDateString('fr-FR')}`, { align: 'center' });
  doc.moveDown(2);

  // Statistics
  doc.fontSize(16).text('Statistiques Générales', { underline: true });
  doc.moveDown();
  
  doc.fontSize(12).text(`Total des rapports: ${stats.totalReports}`);
  doc.text(`Total collecté: ${stats.totalCollected}`);
  doc.text(`Zones couvertes: ${stats.zones.covered} / ${stats.zones.total}`);
  doc.text(`Zones non couvertes: ${stats.zones.uncovered}`);
  doc.moveDown();

  // Reports by status
  doc.fontSize(14).text('Rapports par statut:', { underline: true });
  doc.moveDown();
  stats.reportsByStatus.forEach(item => {
    doc.text(`${item._id}: ${item.count}`);
  });
  doc.moveDown();

  // Reports by category
  doc.fontSize(14).text('Rapports par catégorie:', { underline: true });
  doc.moveDown();
  stats.reportsByCategory.forEach(item => {
    doc.text(`${item._id}: ${item.count}`);
  });

  doc.end();
};

// Get reports by zone
exports.getReportsByZone = async (zoneId) => {
  const reports = await CitizenReport.find({ assignedZone: zoneId })
    .populate('citizen', 'name phone')
    .populate('assignedPME', 'name phone')
    .sort({ createdAt: -1 });

  return reports;
};

// ==========================================
// GESTION ET VALIDATION DES PME
// ==========================================

// Récupérer les PME de la commune (avec filtre statut optionnel)
exports.getPmesInCommune = async (commune = null, status = null) => {
  const query = { role: 'pme' };

  if (commune) {
    const regex = new RegExp(`^${escapeRegex(commune.trim())}$`, 'i');
    query['location.commune'] = regex;
  }

  if (status) {
    query.validationStatus = status;
  }

  const pmes = await User.find(query)
    .populate('pmeInfo.zone')
    .populate('validatedBy', 'name phone')
    .select('-password')
    .sort({ createdAt: -1 });

  return pmes;
};

// Valider ou rejeter une PME par la Mairie
exports.validatePme = async (pmeId, approved, reason = '', mairieUser) => {
  const pme = await User.findOne({ _id: pmeId, role: 'pme' });
  if (!pme) {
    throw new Error('PME introuvable');
  }

  // Vérification territoriale : la mairie ne peut valider que les PME de sa localité (sauf admin)
  const mairieCommune = mairieUser.mairieInfo?.commune || mairieUser.location?.commune;
  if (mairieCommune && pme.location?.commune) {
    const isSameCommune = pme.location.commune.trim().toLowerCase() === mairieCommune.trim().toLowerCase();
    if (!isSameCommune && mairieUser.role !== 'admin') {
      throw new Error(`Non autorisé : cette PME relève de la commune de "${pme.location.commune}"`);
    }
  }

  const newStatus = approved ? 'approved' : 'rejected';
  pme.validationStatus = newStatus;
  pme.isActive = approved;
  pme.validationDate = new Date();
  pme.validatedBy = mairieUser._id || mairieUser.id;
  pme.rejectionReason = approved ? undefined : (reason || 'Dossier non conforme aux critères municipaux');

  if (pme.pmeInfo) {
    pme.pmeInfo.validationStatus = newStatus;
    pme.pmeInfo.rejectionReason = pme.rejectionReason;
  }

  await pme.save();

  // Notification in-app + push à la PME
  const notifTitle = approved ? 'Agrément PME validé !' : 'Demande d\'agrément PME refusée';
  const notifMessage = approved
    ? `Félicitations ! Votre demande d'agrément PME a été validée par la Mairie de ${mairieCommune || pme.location?.commune || ''}. Vous pouvez désormais vous connecter et gérer vos collectes.`
    : `Votre demande d'agrément PME a été refusée par la Mairie. Motif : ${pme.rejectionReason}`;

  await createNotification(
    pme._id,
    'pme_validation',
    notifTitle,
    notifMessage,
    { type: 'user', id: pme._id },
    approved ? 'high' : 'medium',
    '/pme',
    {
      validationStatus: newStatus,
      rejectionReason: pme.rejectionReason,
      validatedAt: pme.validationDate
    }
  );

  return pme;
};

// Assigner une zone à une PME
exports.assignZoneToPme = async (pmeId, zoneId, mairieUser) => {
  const pme = await User.findOne({ _id: pmeId, role: 'pme' });
  if (!pme) {
    throw new Error('PME introuvable');
  }

  const zone = await Zone.findById(zoneId);
  if (!zone) {
    throw new Error('Zone introuvable');
  }

  // Assigner
  zone.assignedPME = pme._id;
  await zone.save();

  if (!pme.pmeInfo) pme.pmeInfo = {};
  pme.pmeInfo.zone = zone._id;
  await pme.save();

  await createNotification(
    pme._id,
    'system_alert',
    'Zone de collecte assignée',
    `La zone "${zone.name}" vous a été assignée par la Mairie.`,
    { type: 'user', id: pme._id },
    'medium',
    '/pme'
  );

  return { pme, zone };
};

// ==========================================
// GESTION ET VALIDATION DES ZTT
// ==========================================

// Récupérer les centres ZTT de la commune
exports.getZttsInCommune = async (commune = null, status = null) => {
  const query = { role: 'ztt' };

  if (commune) {
    const regex = new RegExp(`^${escapeRegex(commune.trim())}$`, 'i');
    query['location.commune'] = regex;
  }

  if (status) {
    query.validationStatus = status;
  }

  const ztts = await User.find(query)
    .populate('validatedBy', 'name phone')
    .select('-password')
    .sort({ createdAt: -1 });

  return ztts;
};

// Valider ou rejeter un centre ZTT par la Mairie
exports.validateZtt = async (zttId, approved, reason = '', mairieUser) => {
  const ztt = await User.findOne({ _id: zttId, role: 'ztt' });
  if (!ztt) {
    throw new Error('Centre ZTT introuvable');
  }

  const mairieCommune = mairieUser.mairieInfo?.commune || mairieUser.location?.commune;
  if (mairieCommune && ztt.location?.commune) {
    const isSameCommune = ztt.location.commune.trim().toLowerCase() === mairieCommune.trim().toLowerCase();
    if (!isSameCommune && mairieUser.role !== 'admin') {
      throw new Error(`Non autorisé : ce centre ZTT relève de la commune de "${ztt.location.commune}"`);
    }
  }

  const newStatus = approved ? 'approved' : 'rejected';
  ztt.validationStatus = newStatus;
  ztt.isActive = approved;
  ztt.validationDate = new Date();
  ztt.validatedBy = mairieUser._id || mairieUser.id;
  ztt.rejectionReason = approved ? undefined : (reason || 'Dossier non conforme');

  if (ztt.zttInfo) {
    ztt.zttInfo.validationStatus = newStatus;
    ztt.zttInfo.rejectionReason = ztt.rejectionReason;
  }

  await ztt.save();

  // Notification in-app + push
  const notifTitle = approved ? 'Centre ZTT validé !' : 'Demande d\'agrément ZTT refusée';
  const notifMessage = approved
    ? `Félicitations ! Votre centre de tri ZTT a été validé par la Mairie. Vous pouvez désormais vous connecter et réceptionner des matières recyclables.`
    : `Votre demande d'enregistrement ZTT a été refusée par la Mairie. Motif : ${ztt.rejectionReason}`;

  await createNotification(
    ztt._id,
    'ztt_validation',
    notifTitle,
    notifMessage,
    { type: 'user', id: ztt._id },
    approved ? 'high' : 'medium',
    '/dashboard-ztt',
    {
      validationStatus: newStatus,
      rejectionReason: ztt.rejectionReason,
      validatedAt: ztt.validationDate
    }
  );

  return ztt;
};


