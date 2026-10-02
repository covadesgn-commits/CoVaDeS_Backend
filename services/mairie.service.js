const CitizenReport = require('../models/CitizenReport.model');
const Zone = require('../models/Zone.model');
const User = require('../models/User.model');
const ZTTEntry = require('../models/ZTTEntry.model');
const MaterialAvailable = require('../models/MaterialAvailable.model');
const PDFDocument = require('pdfkit');
const fs = require('fs');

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

  const totalCollected = await CitizenReport.countDocuments({
    ...reportQuery,
    status: { $in: ['collectée', 'livrée_ztt', 'tri_effectué', 'disponible_matière', 'récupéré_usine'] }
  });

  const totalZTTEntries = await ZTTEntry.countDocuments();
  const totalMaterialsAvailable = await MaterialAvailable.countDocuments({ status: 'disponible' });

  // Calcul du tonnage total ZTT et recyclé
  const zttWeightAgg = await ZTTEntry.aggregate([
    { $group: { _id: null, totalKg: { $sum: '$receivedWeight' } } }
  ]);
  const totalZttWeightTons = zttWeightAgg[0] ? Number((zttWeightAgg[0].totalKg / 1000).toFixed(2)) : 0;

  const recycledAgg = await MaterialAvailable.aggregate([
    { $match: { status: { $in: ['réservé', 'récupéré'] } } },
    { $group: { _id: null, totalKg: { $sum: '$quantity' } } }
  ]);
  const totalRecycledTons = recycledAgg[0] ? Number((recycledAgg[0].totalKg / 1000).toFixed(2)) : 0;

  const cleaned = cleanCommuneName(commune);
  const pmesCount = await User.countDocuments(cleaned ? { role: 'pme', 'location.commune': { $regex: new RegExp(cleaned, 'i') }, isActive: true } : { role: 'pme', isActive: true });
  const zttsCount = await User.countDocuments(cleaned ? { role: 'ztt', 'location.commune': { $regex: new RegExp(cleaned, 'i') }, isActive: true } : { role: 'ztt', isActive: true });
  const factoriesCount = await User.countDocuments({ role: { $in: ['factory', 'usine'] }, isActive: true });

  const pendingPmesCount = await User.countDocuments(
    cleaned
      ? { role: 'pme', 'location.commune': { $regex: new RegExp(cleaned, 'i') }, 'pmeInfo.validationStatus': 'pending' }
      : { role: 'pme', 'pmeInfo.validationStatus': 'pending' }
  );
  const pendingZttsCount = await User.countDocuments(
    cleaned
      ? { role: 'ztt', 'location.commune': { $regex: new RegExp(cleaned, 'i') }, 'zttInfo.validationStatus': 'pending' }
      : { role: 'ztt', 'zttInfo.validationStatus': 'pending' }
  );
  const pendingValidationsCount = pendingPmesCount + pendingZttsCount;

  const zones = await Zone.countDocuments({ isActive: true });
  const coveredZones = await Zone.countDocuments({ 
    isActive: true, 
    assignedPME: { $ne: null } 
  });
  const uncoveredZones = zones - coveredZones;

  return {
    totalReports,
    reportsByStatus,
    reportsByCategory,
    totalCollected,
    totalZTTEntries,
    totalMaterialsAvailable,
    totalZttWeightTons,
    totalRecycledTons,
    pmesCount,
    zttsCount,
    factoriesCount,
    pendingPmesCount,
    pendingZttsCount,
    pendingValidationsCount,
    zones: {
      total: zones,
      covered: coveredZones,
      uncovered: uncoveredZones
    }
  };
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

// Helper to clean administrative prefixes
function cleanCommuneName(raw) {
  if (!raw) return '';
  return raw
    .replace(/^mairie\s+(de\s+|d')?/i, '')
    .replace(/^commune\s+(de\s+|d')?/i, '')
    .trim();
}

// Get PMEs in commune
exports.getPmesInCommune = async (commune) => {
  const query = { role: 'pme' };
  const cleaned = cleanCommuneName(commune);
  if (cleaned) {
    query['location.commune'] = { $regex: new RegExp(cleaned, 'i') };
  }

  const pmes = await User.find(query)
    .select('name phone email location isActive pmeInfo avatar createdAt')
    .sort({ createdAt: -1 });
  return pmes;
};

const { createNotification } = require('../utils/notifications');

// Validate or reject PME
exports.validatePme = async (pmeId, approved) => {
  const status = approved ? 'approved' : 'rejected';
  const pme = await User.findOneAndUpdate(
    { _id: pmeId, role: 'pme' },
    { $set: { 'pmeInfo.validationStatus': status, isActive: approved } },
    { new: true }
  );

  if (pme) {
    const pmeName = pme.pmeInfo?.businessName || pme.name;
    const type = approved ? 'pme_validation' : 'pme_rejection';
    const title = approved ? 'Inscription PME Validée !' : 'Inscription PME Refusée';
    const message = approved
      ? `Félicitations ! Votre PME "${pmeName}" a été validée par la Mairie. Vous pouvez désormais vous connecter et accéder à votre tableau de bord.`
      : `Votre demande d'inscription pour la PME "${pmeName}" a été refusée par la Mairie. Veuillez vous rapprocher des services municipaux.`;
    
    await createNotification(pme._id, type, title, message, { type: 'user', id: pme._id }, 'high');
  }

  return pme;
};

// Get ZTTs in commune
exports.getZttsInCommune = async (commune) => {
  const query = { role: 'ztt' };
  const cleaned = cleanCommuneName(commune);
  if (cleaned) {
    query['location.commune'] = { $regex: new RegExp(cleaned, 'i') };
  }

  const ztts = await User.find(query)
    .select('name phone email location isActive zttInfo avatar createdAt')
    .sort({ createdAt: -1 });
  return ztts;
};

// Validate or reject ZTT
exports.validateZtt = async (zttId, approved) => {
  const status = approved ? 'approved' : 'rejected';
  const ztt = await User.findOneAndUpdate(
    { _id: zttId, role: 'ztt' },
    { $set: { 'zttInfo.validationStatus': status, isActive: approved } },
    { new: true }
  );

  if (ztt) {
    const zttName = ztt.zttInfo?.centerName || ztt.name;
    const type = approved ? 'ztt_validation' : 'ztt_rejection';
    const title = approved ? 'Inscription ZTT Validée !' : 'Inscription ZTT Refusée';
    const message = approved
      ? `Félicitations ! Votre centre de tri "${zttName}" a été validé par la Mairie. Vous pouvez désormais vous connecter et gérer vos réceptions et tris de déchets.`
      : `Votre demande d'inscription pour le centre ZTT "${zttName}" a été refusée par la Mairie. Veuillez contacter les services municipaux.`;
    
    await createNotification(ztt._id, type, title, message, { type: 'user', id: ztt._id }, 'high');
  }

  return ztt;
};

// Assign Zone to PME
exports.assignZoneToPme = async (pmeId, zoneId) => {
  // Update PME
  const pme = await User.findOneAndUpdate(
    { _id: pmeId, role: 'pme' },
    { $set: { 'pmeInfo.zone': zoneId } },
    { new: true }
  ).populate('pmeInfo.zone');

  // Update Zone if it exists
  if (zoneId) {
    await Zone.findByIdAndUpdate(zoneId, { assignedPME: pmeId });
  }

  return pme;
};

// Get map markers (reports, pmes, ztts)
exports.getMapMarkers = async (commune) => {
  const reportQuery = {
    status: { $in: ['reçu', 'acceptée', 'en_route', 'collectée'] }
  };
  if (commune) {
    reportQuery['location.commune'] = { $regex: new RegExp(commune, 'i') };
  }

  const reports = await CitizenReport.find(reportQuery)
    .select('id category location status priority');

  const pmeQuery = { role: 'pme' };
  if (commune) {
    pmeQuery['location.commune'] = { $regex: new RegExp(commune, 'i') };
  }
  const pmes = await User.find(pmeQuery).select('id name location isActive pmeInfo');

  const ztts = await User.find({ role: 'ztt' }).select('id name location isActive zttInfo');

  return [
    ...reports.map(r => ({
      id: r._id,
      category: r.category,
      location_address: r.location?.address,
      status: r.status,
      priority: r.priority,
      location_coordinates_lat: r.location?.coordinates?.[1] || 0,
      location_coordinates_lng: r.location?.coordinates?.[0] || 0,
      marker_type: 'report'
    })),
    ...pmes.map(p => ({
      id: p._id,
      name: p.name,
      location_address: p.location?.address,
      location_commune: p.location?.commune,
      location_coordinates_lat: p.location?.coordinates?.[1] || 0,
      location_coordinates_lng: p.location?.coordinates?.[0] || 0,
      isactive: p.isActive,
      pme_info: p.pmeInfo,
      marker_type: 'pme'
    })),
    ...ztts.map(z => ({
      id: z._id,
      name: z.name,
      location_address: z.location?.address,
      location_coordinates_lat: z.location?.coordinates?.[1] || 0,
      location_coordinates_lng: z.location?.coordinates?.[0] || 0,
      isactive: z.isActive,
      ztt_info: z.zttInfo,
      marker_type: 'ztt'
    }))
  ];
};


