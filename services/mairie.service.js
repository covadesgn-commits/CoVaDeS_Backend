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

function buildCommuneRegex(commune) {
  if (!commune || !String(commune).trim()) return null;
  return new RegExp(`^${escapeRegex(String(commune).trim())}$`, 'i');
}

// Get map data (reports, zones, PMEs, ZTTs) scoped by commune
exports.getMapData = async (commune = null) => {
  const communeRegex = buildCommuneRegex(commune);
  const reportQuery = communeRegex ? { 'location.commune': communeRegex } : {};
  const zoneQuery = { isActive: true, ...(communeRegex ? { commune: communeRegex } : {}) };
  const actorBase = { isActive: true, ...(communeRegex ? { 'location.commune': communeRegex } : {}) };

  const [reports, zones, pmes, ztts] = await Promise.all([
    CitizenReport.find(reportQuery)
      .populate('citizen', 'name phone')
      .populate('assignedPME', 'name pmeInfo')
      .select('location status category priority createdAt'),
    Zone.find(zoneQuery)
      .populate('assignedPME', 'name phone pmeInfo'),
    User.find({ ...actorBase, role: 'pme' })
      .select('name location pmeInfo isActive'),
    User.find({ ...actorBase, role: 'ztt' })
      .select('name location zttInfo isActive')
  ]);

  return {
    reports,
    zones,
    pmes,
    ztts
  };
};

// Get normalized map markers matching Flutter MairieMapMarker schema
exports.getMapMarkers = async (commune = null) => {
  const { reports, pmes, ztts } = await exports.getMapData(commune);
  const markers = [];

  for (const r of reports || []) {
    const coords = r.location?.coordinates || [0, 0];
    markers.push({
      marker_type: 'report',
      id: r._id.toString(),
      category: r.category,
      priority: r.priority || 'moyenne',
      status: r.status,
      location_address: r.location?.address || r.location?.commune || '',
      location_coordinates_lng: coords[0] ?? 0,
      location_coordinates_lat: coords[1] ?? 0
    });
  }

  for (const p of pmes || []) {
    const coords = p.location?.coordinates || [0, 0];
    markers.push({
      marker_type: 'pme',
      id: p._id.toString(),
      name: p.pmeInfo?.businessName || p.name,
      pme_info: { businessname: p.pmeInfo?.businessName || p.name },
      isactive: p.isActive !== false,
      location_address: p.location?.address || p.location?.commune || '',
      location_coordinates_lng: coords[0] ?? 0,
      location_coordinates_lat: coords[1] ?? 0
    });
  }

  for (const z of ztts || []) {
    const coords = z.location?.coordinates || [0, 0];
    markers.push({
      marker_type: 'ztt',
      id: z._id.toString(),
      name: z.zttInfo?.centerName || z.name,
      ztt_info: { centername: z.zttInfo?.centerName || z.name },
      isactive: z.isActive !== false,
      location_address: z.location?.address || z.location?.commune || '',
      location_coordinates_lng: coords[0] ?? 0,
      location_coordinates_lat: coords[1] ?? 0
    });
  }

  return markers;
};

// Get statistics scoped by commune
exports.getStatistics = async (commune = null) => {
  const communeRegex = buildCommuneRegex(commune);
  const reportQuery = communeRegex ? { 'location.commune': communeRegex } : {};
  const zoneQuery = { isActive: true, ...(communeRegex ? { commune: communeRegex } : {}) };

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

  let zttQuery = {};
  let matQuery = { status: 'disponible' };
  if (communeRegex) {
    const communeZtts = await User.find({ role: 'ztt', 'location.commune': communeRegex }).select('_id');
    const zttIds = communeZtts.map(z => z._id);
    zttQuery = { ztt: { $in: zttIds } };
    matQuery = { status: 'disponible', ztt: { $in: zttIds } };
  }

  const totalZTTEntries = await ZTTEntry.countDocuments(zttQuery);
  const totalMaterialsAvailable = await MaterialAvailable.countDocuments(matQuery);

  // Écosystème (clés lues par le dashboard et l'écran Stats mairie)
  const actorQuery = communeRegex ? { 'location.commune': communeRegex } : {};
  const factoriesCount = await User.countDocuments({ ...actorQuery, role: 'factory', isActive: true });
  const zttsCount = await User.countDocuments({ ...actorQuery, role: 'ztt', isActive: true });
  const pendingPmesCount = await User.countDocuments({ ...actorQuery, role: 'pme', validationStatus: 'pending' });
  const pendingZttsCount = await User.countDocuments({ ...actorQuery, role: 'ztt', validationStatus: 'pending' });
  const pendingValidationsCount = pendingPmesCount + pendingZttsCount;

  // Poids total trié par les ZTT (kg -> tonnes), périmètre commune
  const zttWeightAgg = await ZTTEntry.aggregate([
    { $match: zttQuery },
    { $group: { _id: null, totalKg: { $sum: '$receivedWeight' } } }
  ]);
  const totalZttWeightKg = zttWeightAgg[0]?.totalKg || 0;
  const totalZttWeightTons = Math.round((totalZttWeightKg / 1000) * 10) / 10;

  // Poids total recyclé = matières récupérées par les usines (kg -> tonnes)
  const recycledAgg = await MaterialAvailable.aggregate([
    { $match: { ...matQuery, status: 'récupéré' } },
    { $group: { _id: null, totalKg: { $sum: { $cond: [{ $eq: ['$unit', 'tonnes'] }, { $multiply: ['$quantity', 1000] }, '$quantity'] } } } }
  ]);
  const totalRecycledKg = recycledAgg[0]?.totalKg || 0;
  const totalRecycledTons = Math.round((totalRecycledKg / 1000) * 10) / 10;

  // Taux de recyclage global : part des déchets triés effectivement récupérée par les usines
  const recyclingRate = totalZttWeightKg > 0
    ? Math.round((totalRecycledKg / totalZttWeightKg) * 1000) / 10
    : 0;

  const zones = await Zone.countDocuments(zoneQuery);
  const coveredZones = await Zone.countDocuments({
    ...zoneQuery,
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
    factoriesCount,
    zttsCount,
    pendingPmesCount,
    pendingZttsCount,
    pendingValidationsCount,
    totalZttWeightTons,
    totalRecycledTons,
    recyclingRate,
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

// Get uncovered zones (scoped by commune)
exports.getUncoveredZones = async (commune = null) => {
  const communeRegex = buildCommuneRegex(commune);
  const query = {
    isActive: true,
    assignedPME: null,
    ...(communeRegex ? { commune: communeRegex } : {})
  };
  const uncoveredZones = await Zone.find(query).populate('assignedPME');

  return uncoveredZones;
};

// Generate PDF report
exports.generatePDFReport = async (commune = null, res) => {
  const stats = await exports.getStatistics(commune);

  const doc = new PDFDocument();

  // Set response headers
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename=covades-report-${Date.now()}.pdf`);

  doc.pipe(res);

  // Title
  doc.fontSize(20).text('CoVaDeS - Rapport Statistique', { align: 'center' });
  if (commune) {
    doc.fontSize(13).text(`Commune : ${commune}`, { align: 'center' });
  }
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

// Get reports by zone (with territorial check for mairie)
exports.getReportsByZone = async (zoneId, mairieUser = null) => {
  if (mairieUser && mairieUser.role !== 'admin') {
    const zone = await Zone.findById(zoneId);
    if (!zone) {
      const err = new Error('Zone introuvable');
      err.statusCode = 404;
      throw err;
    }
    const mairieCommune = mairieUser.mairieInfo?.commune || mairieUser.location?.commune;
    if (mairieCommune && zone.commune && zone.commune.trim().toLowerCase() !== mairieCommune.trim().toLowerCase()) {
      const err = new Error('Non autorisé à consulter les signalements d\'une autre commune');
      err.statusCode = 403;
      throw err;
    }
  }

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
    .select('-password -fcmTokens')
    .sort({ createdAt: -1 });

  return pmes;
};

// Valider ou rejeter une PME par la Mairie
exports.validatePme = async (pmeId, approved, reason = '', mairieUser) => {
  const pme = await User.findOne({ _id: pmeId, role: 'pme' });
  if (!pme) {
    const err = new Error('PME introuvable');
    err.statusCode = 404;
    throw err;
  }

  // Vérification territoriale : la mairie ne peut valider que les PME de sa localité (sauf admin)
  const mairieCommune = mairieUser.mairieInfo?.commune || mairieUser.location?.commune;
  if (mairieCommune && pme.location?.commune) {
    const isSameCommune = pme.location.commune.trim().toLowerCase() === mairieCommune.trim().toLowerCase();
    if (!isSameCommune && mairieUser.role !== 'admin') {
      const err = new Error(`Non autorisé : cette PME relève de la commune de "${pme.location.commune}"`);
      err.statusCode = 403;
      throw err;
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

// Assigner une zone à une PME (avec vérification territoriale et statut PME)
exports.assignZoneToPme = async (pmeId, zoneId, mairieUser) => {
  const pme = await User.findOne({ _id: pmeId, role: 'pme' });
  if (!pme) {
    const err = new Error('PME introuvable');
    err.statusCode = 404;
    throw err;
  }

  if (!pme.isActive || pme.validationStatus !== 'approved') {
    const err = new Error('La PME doit être validée et active avant de recevoir une zone');
    err.statusCode = 400;
    throw err;
  }

  const zone = await Zone.findById(zoneId);
  if (!zone) {
    const err = new Error('Zone introuvable');
    err.statusCode = 404;
    throw err;
  }

  if (mairieUser && mairieUser.role !== 'admin') {
    const mairieCommune = mairieUser.mairieInfo?.commune || mairieUser.location?.commune;
    if (mairieCommune) {
      const mNorm = mairieCommune.trim().toLowerCase();
      if (pme.location?.commune && pme.location.commune.trim().toLowerCase() !== mNorm) {
        const err = new Error(`Non autorisé : cette PME relève de la commune "${pme.location.commune}"`);
        err.statusCode = 403;
        throw err;
      }
      if (zone.commune && zone.commune.trim().toLowerCase() !== mNorm) {
        const err = new Error(`Non autorisé : cette zone relève de la commune "${zone.commune}"`);
        err.statusCode = 403;
        throw err;
      }
    }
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
    .select('-password -fcmTokens')
    .sort({ createdAt: -1 });

  return ztts;
};

// Valider ou rejeter un centre ZTT par la Mairie
exports.validateZtt = async (zttId, approved, reason = '', mairieUser) => {
  const ztt = await User.findOne({ _id: zttId, role: 'ztt' });
  if (!ztt) {
    const err = new Error('Centre ZTT introuvable');
    err.statusCode = 404;
    throw err;
  }

  const mairieCommune = mairieUser.mairieInfo?.commune || mairieUser.location?.commune;
  if (mairieCommune && ztt.location?.commune) {
    const isSameCommune = ztt.location.commune.trim().toLowerCase() === mairieCommune.trim().toLowerCase();
    if (!isSameCommune && mairieUser.role !== 'admin') {
      const err = new Error(`Non autorisé : ce centre ZTT relève de la commune de "${ztt.location.commune}"`);
      err.statusCode = 403;
      throw err;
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


