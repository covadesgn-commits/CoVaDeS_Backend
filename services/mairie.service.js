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

// Get PMEs in commune
exports.getPmesInCommune = async (commune) => {
  const query = { role: 'pme' };
  if (commune) {
    query['location.commune'] = { $regex: new RegExp(commune, 'i') };
  }

  const pmes = await User.find(query).select('name phone email location isActive pmeInfo avatar');
  return pmes;
};

// Validate or reject PME
exports.validatePme = async (pmeId, approved) => {
  const status = approved ? 'approved' : 'rejected';
  const pme = await User.findOneAndUpdate(
    { _id: pmeId, role: 'pme' },
    { $set: { 'pmeInfo.validationStatus': status, isActive: approved } },
    { new: true }
  );
  return pme;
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


