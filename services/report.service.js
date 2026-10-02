const CitizenReport = require('../models/CitizenReport.model');
const User = require('../models/User.model');
const Zone = require('../models/Zone.model');
const { reverseGeocode, assignPMEToZone } = require('../utils/map');
const { createNotification } = require('../utils/notifications');
const cloudinary = require('../config/cloudinary');

// Create report
exports.createReport = async (reportData, files) => {
  const { citizen, category, size, description, priority } = reportData;

  // Extract photos and audio from files (supporting both upload.array and upload.fields)
  let photos = [];
  let audioFile = null;

  if (Array.isArray(files)) {
    photos = files.filter(f => f.fieldname === 'photos' || f.mimetype.startsWith('image/'));
    audioFile = files.find(f => f.fieldname === 'audio' || f.mimetype.startsWith('audio/'));
  } else if (files && typeof files === 'object') {
    photos = files.photos || [];
    audioFile = (files.audio && files.audio.length > 0) ? files.audio[0] : null;
  }

  // Build location object if sent as individual fields
  let location = reportData.location;
  if (typeof location === 'string') {
    try { location = JSON.parse(location); } catch (e) {}
  }
  if (!location || !location.coordinates) {
    const lat = parseFloat(reportData.latitude || reportData.lat || 0);
    const lng = parseFloat(reportData.longitude || reportData.lng || 0);
    location = {
      type: 'Point',
      coordinates: [lng, lat],
      address: reportData.address || '',
      commune: reportData.commune || '',
      quartier: reportData.quartier || ''
    };
  }

  // Upload photos to Cloudinary or fallback to local uploads/ path
  const photoUrls = [];
  if (photos && photos.length > 0) {
    for (const photo of photos) {
      if (process.env.CLOUDINARY_CLOUD_NAME) {
        try {
          const result = await cloudinary.uploader.upload(photo.path, {
            folder: 'ecocollect/reports',
            resource_type: 'image'
          });
          photoUrls.push(result.secure_url);
        } catch (error) {
          console.error('Cloudinary upload error, using local fallback:', error);
          photoUrls.push(`/uploads/${photo.filename || photo.path.split('/').pop()}`);
        }
      } else {
        photoUrls.push(`/uploads/${photo.filename || photo.path.split('/').pop()}`);
      }
    }
  }

  // Upload audio voice note
  let voiceNoteUrl = null;
  if (audioFile) {
    if (process.env.CLOUDINARY_CLOUD_NAME) {
      try {
        const result = await cloudinary.uploader.upload(audioFile.path, {
          folder: 'ecocollect/reports/audio',
          resource_type: 'video' // Cloudinary stores audio under 'video' resource_type
        });
        voiceNoteUrl = result.secure_url;
      } catch (err) {
        console.error('Cloudinary audio upload error, using local fallback:', err);
        voiceNoteUrl = `/uploads/${audioFile.filename || audioFile.path.split('/').pop()}`;
      }
    } else {
      voiceNoteUrl = `/uploads/${audioFile.filename || audioFile.path.split('/').pop()}`;
    }
  }
  const voiceNoteDuration = parseFloat(reportData.voiceNoteDuration || reportData.voice_note_duration || 0);

  // Reverse geocode to get address if not provided
  const [longitude, latitude] = location.coordinates;
  const geocodeResult = (latitude && longitude) ? await reverseGeocode(latitude, longitude) : { address: location.address, components: {} };

  // Preserve explicit location components if sent from mobile GPS/form
  const explicitCommune = location.commune || reportData.commune || extractCommune(geocodeResult.components);
  const explicitQuartier = location.quartier || reportData.quartier || extractQuartier(geocodeResult.components);
  const explicitAddress = location.address || reportData.address || geocodeResult.address || `${latitude}, ${longitude}`;

  // Find zone for this location
  let zone = null;
  try {
    zone = await Zone.findOne({
      'center.coordinates': {
        $near: {
          $geometry: {
            type: 'Point',
            coordinates: location.coordinates
          },
          $maxDistance: 5000 // 5km radius
        }
      },
      isActive: true
    });
  } catch (e) {
    // GeoNear fallback if 2dsphere index not yet created
  }

  // Assign PME based on zone or based on commune
  let assignedPME = null;
  if (zone && zone.assignedPME) {
    assignedPME = await User.findById(zone.assignedPME);
  } else if (zone) {
    assignedPME = await assignPMEToZone(zone._id, User);
  }

  // Fallback: If no PME via zone, find an approved PME in the target commune
  if (!assignedPME && explicitCommune) {
    assignedPME = await User.findOne({
      role: 'pme',
      isActive: true,
      'pmeInfo.validationStatus': 'approved',
      'location.commune': { $regex: new RegExp(explicitCommune, 'i') }
    });
  }

  // Fallback: Any active approved PME if still unassigned
  if (!assignedPME) {
    assignedPME = await User.findOne({
      role: 'pme',
      isActive: true,
      'pmeInfo.validationStatus': 'approved'
    });
  }

  // Create report
  const report = await CitizenReport.create({
    citizen,
    category,
    size,
    description,
    photos: photoUrls,
    voiceNoteUrl,
    voiceNoteDuration,
    location: {
      ...location,
      address: explicitAddress,
      commune: explicitCommune,
      quartier: explicitQuartier
    },
    assignedZone: zone ? zone._id : null,
    assignedPME: assignedPME ? assignedPME._id : null,
    priority: priority || 'moyenne',
    status: 'reçu'
  });

  // 1. Notifier la PME assignée si définie
  const notifiedPmeIds = new Set();
  if (assignedPME) {
    notifiedPmeIds.add(assignedPME._id.toString());
    await createNotification(
      assignedPME._id,
      'report_assigned',
      'Nouveau rapport de déchets',
      `Un nouveau rapport de déchet (${category}) a été assigné à votre zone à ${explicitCommune || 'Conakry'}.`,
      { type: 'report', id: report._id },
      'high',
      `/pme/reports/${report._id}`
    );
  }

  // 2. Notifier la Mairie et TOUTES les PME de la commune du signalement
  const targetCommune = explicitCommune || report.location?.commune;
  if (targetCommune) {
    const cleanCommune = targetCommune.replace(/^mairie\s+(de\s+|d')?/i, '').replace(/^commune\s+(de\s+|d')?/i, '').trim();

    // A. Notifier toutes les Mairies de cette commune
    const mairies = await User.find({
      role: 'mairie',
      isActive: true,
      $or: [
        { 'mairieInfo.commune': { $regex: new RegExp(cleanCommune, 'i') } },
        { 'location.commune': { $regex: new RegExp(cleanCommune, 'i') } },
        { name: { $regex: new RegExp(cleanCommune, 'i') } }
      ]
    });
    for (const mairie of mairies) {
      await createNotification(
        mairie._id,
        'new_report',
        'Nouveau signalement citoyen',
        `Nouveau signalement de déchet (${category}) enregistré dans votre commune (${cleanCommune}).`,
        { type: 'report', id: report._id, commune: cleanCommune },
        'high',
        `/mairie/reports/${report._id}`
      );
    }

    // B. Notifier TOUTES les PME de cette commune
    const pmes = await User.find({
      role: 'pme',
      isActive: true,
      $or: [
        { 'location.commune': { $regex: new RegExp(cleanCommune, 'i') } },
        { 'location.address': { $regex: new RegExp(cleanCommune, 'i') } },
        { 'location.city': { $regex: new RegExp(cleanCommune, 'i') } },
        { 'pmeInfo.businessName': { $regex: new RegExp(cleanCommune, 'i') } },
        { name: { $regex: new RegExp(cleanCommune, 'i') } }
      ]
    });

    for (const pme of pmes) {
      if (!notifiedPmeIds.has(pme._id.toString())) {
        await createNotification(
          pme._id,
          'new_report',
          'Nouveau signalement dans votre localité',
          `Un nouveau signalement de déchet (${category}) est disponible dans votre commune (${cleanCommune}).`,
          { type: 'report', id: report._id, commune: cleanCommune },
          'high',
          `/pme/reports/${report._id}`
        );
        notifiedPmeIds.add(pme._id.toString());
      }
    }
  }

  // Notify Citizen who created the report with real creation timestamp
  try {
    const reportDate = report.createdAt || new Date();
    const dateFormatted = new Intl.DateTimeFormat('fr-FR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      timeZone: 'Africa/Conakry'
    }).format(reportDate);

    const timeFormatted = new Intl.DateTimeFormat('fr-FR', {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Africa/Conakry'
    }).format(reportDate);

    await createNotification(
      citizen,
      'report_created',
      'Confirmation de votre signalement',
      `Merci pour votre signalement. Votre signalement sera pris en compte par les autorités. Signalement effectué le ${dateFormatted} à ${timeFormatted}.`,
      { type: 'report', id: report._id },
      'medium',
      '/dashboard-citoyen'
    );
  } catch (err) {
    console.error('Erreur lors de la création de la notification citoyen:', err);
  }

  return report;
};

// Get reports by citizen
exports.getCitizenReports = async (citizenId, filters = {}) => {
  const query = { citizen: citizenId };
  
  if (filters.status) {
    query.status = filters.status;
  }
  
  if (filters.category) {
    query.category = filters.category;
  }

  const reports = await CitizenReport.find(query)
    .populate('assignedPME', 'name phone')
    .populate('assignedCollector', 'name phone')
    .populate('assignedZone', 'name commune')
    .sort({ createdAt: -1 });

  return reports;
};

// Get report by ID
exports.getReportById = async (reportId, userId = null) => {
  const report = await CitizenReport.findById(reportId)
    .populate('citizen', 'name phone')
    .populate('assignedPME', 'name phone pmeInfo')
    .populate('assignedCollector', 'name phone')
    .populate('assignedZone', 'name commune quartier')
    .populate('zttEntry');

  if (!report) {
    throw new Error('Report not found');
  }

  // Check access
  if (userId) {
    const user = await User.findById(userId);
    if (user.role !== 'admin' && 
        user.role !== 'mairie' &&
        report.citizen._id.toString() !== userId.toString() &&
        (!report.assignedPME || report.assignedPME._id.toString() !== userId.toString()) &&
        (!report.assignedCollector || report.assignedCollector._id.toString() !== userId.toString())) {
      throw new Error('Not authorized to access this report');
    }
  }

  return report;
};

// Update report status (PME)
exports.updateReportStatus = async (reportId, pmeId, status, notes = null) => {
  const report = await CitizenReport.findById(reportId);

  if (!report) {
    throw new Error('Report not found');
  }

  // Si le signalement est déjà assigné à une autre PME, vérifier la compatibilité
  if (report.assignedPME && report.assignedPME.toString() !== pmeId.toString()) {
    const pme = await User.findById(pmeId);
    const pmeCommune = pme?.location?.commune || '';
    const cleanPmeCommune = pmeCommune.replace(/^commune\s+(de\s+|d')?/i, '').trim();
    const isSameCommune = cleanPmeCommune && report.location?.commune && 
      report.location.commune.toLowerCase().includes(cleanPmeCommune.toLowerCase());
    if (!isSameCommune) {
      throw new Error('Not authorized to update this report');
    }
  }

  // Si le signalement n'était pas encore assigné, l'assigner à cette PME qui le prend en charge
  if (!report.assignedPME) {
    report.assignedPME = pmeId;
  }

  // Normalisation des statuts acceptés
  let normalizedStatus = status;
  if (status === 'accepté') normalizedStatus = 'acceptée';
  if (status === 'en route' || status === 'enRoute') normalizedStatus = 'en_route';
  if (status === 'collecté') normalizedStatus = 'collectée';
  if (status === 'rejeté') normalizedStatus = 'rejetée';

  const validStatuses = ['reçu', 'accepté', 'acceptée', 'en_route', 'en route', 'collecté', 'collectée', 'livrée_ztt', 'rejeté', 'rejetée'];
  if (!validStatuses.includes(status)) {
    throw new Error('Invalid status: ' + status);
  }

  report.status = normalizedStatus;
  
  if (normalizedStatus === 'collectée') {
    report.collectionDate = new Date();
    report.collectionNotes = notes;
  }

  if (normalizedStatus === 'livrée_ztt') {
    report.deliveredToZTTDate = new Date();
  }

  await report.save();

  // Notify citizen
  await createNotification(
    report.citizen,
    'report_status_update',
    'Statut du signalement mis à jour',
    `Votre signalement de déchet est désormais: ${normalizedStatus}`,
    { type: 'report', id: report._id, status: normalizedStatus },
    'medium',
    `/citizen/reports/${report._id}`
  );

  return report;
};

// Assign collector
exports.assignCollector = async (reportId, pmeId, collectorId) => {
  const report = await CitizenReport.findById(reportId);
  const pme = await User.findById(pmeId);

  if (!report) {
    throw new Error('Report not found');
  }

  if (report.assignedPME && report.assignedPME.toString() !== pmeId.toString()) {
    throw new Error('Not authorized');
  }

  // Verify collector belongs to PME
  if (!pme.pmeInfo.collectors.includes(collectorId)) {
    throw new Error('Collector does not belong to this PME');
  }

  report.assignedCollector = collectorId;
  report.status = 'en_route';
  await report.save();

  // Notify collector
  await createNotification(
    collectorId,
    'report_assigned',
    'Nouvelle collecte assignée',
    `Vous avez été assigné à une nouvelle collecte`,
    { type: 'report', id: report._id },
    'high',
    `/pme/reports/${report._id}`
  );

  return report;
};

// Get reports for PME (visibilité sur les signalements assignés ET les signalements de la commune)
exports.getPMEReports = async (pmeId, filters = {}) => {
  const pme = await User.findById(pmeId);
  const pmeCommune = pme?.location?.commune || '';
  const cleanPmeCommune = pmeCommune.replace(/^commune\s+(de\s+|d')?/i, '').trim();

  const queryConditions = [{ assignedPME: pmeId }];
  if (cleanPmeCommune) {
    queryConditions.push({ 'location.commune': { $regex: new RegExp(cleanPmeCommune, 'i') } });
  }

  const query = { $or: queryConditions };
  
  if (filters.status) {
    query.status = filters.status;
  }

  const reports = await CitizenReport.find(query)
    .populate('citizen', 'name phone location')
    .populate('assignedCollector', 'name phone')
    .populate('assignedZone', 'name commune')
    .sort({ createdAt: -1 });

  return reports;
};

// Helper function to extract commune from address components
function extractCommune(components) {
  if (!components) return '';
  const commune = components.find(c => 
    c.types.includes('administrative_area_level_2') || 
    c.types.includes('locality')
  );
  return commune ? commune.long_name : '';
}

// Helper function to extract quartier from address components
function extractQuartier(components) {
  if (!components) return '';
  const quartier = components.find(c => 
    c.types.includes('sublocality') || 
    c.types.includes('neighborhood')
  );
  return quartier ? quartier.long_name : '';
}

