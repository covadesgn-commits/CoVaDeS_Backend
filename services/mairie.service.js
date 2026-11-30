const CitizenReport = require('../models/CitizenReport.model');
const Zone = require('../models/Zone.model');
const User = require('../models/User.model');
const ZTTEntry = require('../models/ZTTEntry.model');
const MaterialAvailable = require('../models/MaterialAvailable.model');
const PDFDocument = require('pdfkit');
const { principal } = require('../utils/orgAccounts');

const { communeMatch, reportFilter, zoneFilter } = require('../utils/commune');

// Get map data (reports, zones, PMEs) for one commune
exports.getMapData = async (commune = null) => {
  const reports = await CitizenReport.find(reportFilter(commune))
    .populate('citizen', 'name phone')
    .populate('assignedPME', 'name pmeInfo')
    .select('location status category priority createdAt updatedAt assignedPME');

  const zones = await Zone.find(zoneFilter(commune)).populate('assignedPME', 'name phone pmeInfo');

  const pmeQuery = principal('pme', { isActive: true });
  if (commune) {
    const zoneIds = zones.map((zone) => zone._id);
    const assignedIds = zones.map((zone) => zone.assignedPME?._id).filter(Boolean);
    pmeQuery.$or = [
      { _id: { $in: assignedIds } },
      { 'pmeInfo.zone': { $in: zoneIds } },
      { 'location.commune': communeMatch(commune) },
    ];
  }
  const pmes = await User.find(pmeQuery).select('name location pmeInfo createdAt');

  return { commune, reports, zones, pmes };
};

// Get statistics for one commune
exports.getStatistics = async (commune = null) => {
  const reportQuery = reportFilter(commune);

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

  const communeReportIds = commune ? await CitizenReport.find(reportQuery).distinct('_id') : null;
  const totalZTTEntries = await ZTTEntry.countDocuments(communeReportIds ? { report: { $in: communeReportIds } } : {});
  const totalMaterialsAvailable = await MaterialAvailable.countDocuments({ status: 'disponible' });

  const zones = await Zone.countDocuments(zoneFilter(commune));
  const coveredZones = await Zone.countDocuments(zoneFilter(commune, { assignedPME: { $ne: null } }));

  return {
    commune,
    totalReports,
    reportsByStatus,
    reportsByCategory,
    totalCollected,
    totalZTTEntries,
    totalMaterialsAvailable,
    zones: {
      total: zones,
      covered: coveredZones,
      uncovered: zones - coveredZones
    }
  };
};

// Get uncovered zones of one commune
exports.getUncoveredZones = async (commune = null) => {
  return Zone.find(zoneFilter(commune, { assignedPME: null }));
};

// Generate PDF report
exports.generatePDFReport = async (commune = null, res) => {
  const stats = await exports.getStatistics(commune);

  const doc = new PDFDocument();
  
  // Set response headers
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename=covades-rapport-${Date.now()}.pdf`);

  doc.pipe(res);

  // Title
  doc.fontSize(20).text(commune ? `CoVaDeS - Rapport de la commune de ${commune}` : 'CoVaDeS - Rapport statistique', { align: 'center' });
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

// Get reports of a zone, only if the zone belongs to the commune
exports.getReportsByZone = async (zoneId, commune = null) => {
  const zone = await Zone.findOne({ _id: zoneId, ...(commune ? { commune: communeMatch(commune) } : {}) });
  if (!zone) return null;

  return CitizenReport.find({ assignedZone: zoneId })
    .populate('citizen', 'name phone')
    .populate('assignedPME', 'name phone')
    .sort({ createdAt: -1 });
};
