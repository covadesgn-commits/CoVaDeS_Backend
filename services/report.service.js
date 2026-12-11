const CitizenReport = require('../models/CitizenReport.model');
const Abonnement = require('../models/Abonnement.model');
const User = require('../models/User.model');
const Zone = require('../models/Zone.model');
const { reverseGeocode, assignPMEToZone } = require('../utils/map');
const { createNotification } = require('../utils/notifications');
const { storeMediaFile } = require('../utils/mediaStorage');

const PME_ALLOWED_TRANSITIONS = {
  reçu: ['acceptée', 'rejetée'],
  acceptée: ['en_route', 'collectée', 'rejetée'],
  en_route: ['collectée', 'rejetée'],
  collectée: ['livrée_ztt'],
  livrée_ztt: [],
  tri_effectué: [],
  disponible_matière: [],
  récupéré_usine: [],
  rejetée: [],
  annulée: []
};

function escapeRegex(text) {
  if (!text) return '';
  return text.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, '\\$&');
}

/**
 * Créer un nouveau signalement avec routage géographique fiable
 */
exports.createReport = async (reportData, files) => {
  const { citizen, category, size, description, location, priority, isAmbiguousLocation = false, baseUrl = '' } = reportData;

  // Traitement des photos et audios
  const photoUrls = [];
  let audioUrl = null;

  if (files && files.length > 0) {
    for (const file of files) {
      const isAudio = (file.mimetype && file.mimetype.startsWith('audio/')) ||
        file.fieldname === 'audio';

      if (isAudio) {
        audioUrl = await storeMediaFile(file, {
          folder: 'covades/reports/audio',
          resourceType: 'video',
          baseUrl
        });
      } else {
        const photoUrl = await storeMediaFile(file, {
          folder: 'covades/reports',
          resourceType: 'image',
          baseUrl
        });
        photoUrls.push(photoUrl);
      }
    }
  }

  // Si aucune photo n'a pu être stockée, conserver au minimum un placeholder valide
  if (photoUrls.length === 0) {
    photoUrls.push('https://res.cloudinary.com/demo/image/upload/sample.jpg');
  }

  // Résolution géographique et coordonnées
  const coordinates = location && Array.isArray(location.coordinates) && location.coordinates.length === 2
    ? location.coordinates
    : [-13.6785, 9.5370];

  const [longitude, latitude] = coordinates;

  // Préserver impérativement les informations déclarées par le citoyen
  let finalCommune = (location?.commune || '').trim();
  let finalQuartier = (location?.quartier || '').trim();
  let finalAddress = (location?.address || '').trim();

  // Si la commune n'a pas été déclarée, tenter une géolocalisation inverse
  if (!finalCommune && latitude && longitude) {
    try {
      const geocodeResult = await reverseGeocode(latitude, longitude);
      if (geocodeResult && geocodeResult.components && geocodeResult.components.length > 0) {
        finalCommune = extractCommune(geocodeResult.components);
        if (!finalQuartier) finalQuartier = extractQuartier(geocodeResult.components);
        if (!finalAddress) finalAddress = geocodeResult.address;
      }
    } catch (_) {}
  }

  if (!finalAddress) {
    finalAddress = finalQuartier 
      ? `${finalQuartier}, ${finalCommune}` 
      : (finalCommune || `${latitude}, ${longitude}`);
  }

  // 1. Identification de la Mairie compétente
  let assignedMairie = null;
  if (finalCommune) {
    const communeRegex = new RegExp(`^${escapeRegex(finalCommune)}$`, 'i');
    const mairies = await User.find({
      role: 'mairie',
      isActive: true,
      $or: [
        { 'location.commune': communeRegex },
        { 'mairieInfo.commune': communeRegex }
      ]
    });
    if (mairies.length > 0) {
      assignedMairie = mairies[0]._id;
    }
  }

  // 2. Recherche d'une Zone préconfigurée
  let zone = null;
  try {
    zone = await Zone.findOne({
      'center.coordinates': {
        $near: {
          $geometry: {
            type: 'Point',
            coordinates: [longitude, latitude]
          },
          $maxDistance: 5000 // 5km radius
        }
      },
      isActive: true
    });
  } catch (_) {
    // Si l'index géospatial n'est pas encore prêt ou coordonnées par défaut
    zone = null;
  }

  // 3. Attribution de la PME compétente
  let assignedPME = null;
  let isUnassignedPME = false;

  if (zone && zone.assignedPME) {
    assignedPME = zone.assignedPME;
  } else if (finalCommune) {
    // Recherche des PME approuvées et actives de la commune
    const communeRegex = new RegExp(`^${escapeRegex(finalCommune)}$`, 'i');
    const candidatePmes = await User.find({
      role: 'pme',
      isActive: true,
      $or: [
        { validationStatus: 'approved' },
        { validationStatus: { $exists: false } }
      ],
      'location.commune': communeRegex
    });

    if (candidatePmes.length === 1) {
      assignedPME = candidatePmes[0]._id;
    } else if (candidatePmes.length > 1) {
      // Priorité au quartier si concordance
      const sameQuartier = finalQuartier 
        ? candidatePmes.filter(p => p.location?.quartier && p.location.quartier.toLowerCase() === finalQuartier.toLowerCase())
        : [];
      const pool = sameQuartier.length > 0 ? sameQuartier : candidatePmes;

      // Règle d'attribution transparente : PME avec le plus faible nombre de signalements en cours
      const pmeLoads = await Promise.all(pool.map(async pme => ({
        id: pme._id,
        count: await CitizenReport.countDocuments({
          assignedPME: pme._id,
          status: { $in: ['reçu', 'acceptée', 'en_route'] }
        })
      })));
      pmeLoads.sort((a, b) => a.count - b.count);
      assignedPME = pmeLoads[0].id;
    } else {
      isUnassignedPME = true;
    }
  } else {
    isUnassignedPME = true;
  }

  // 3b. Repli : la PME de l'abonnement actif du citoyen.
  // Sans ce repli, un signalement dont la commune ne correspond à aucune PME
  // (ex. commune par défaut envoyée par le mobile) restait invisible pour
  // toutes les PME (assignedPME null) et la chaîne citoyen -> PME était cassée.
  if (!assignedPME) {
    try {
      const subscription = await Abonnement.findOne({
        citizen,
        status: 'active',
        endDate: { $gte: new Date() }
      }).sort({ createdAt: -1 });
      if (subscription && subscription.pme) {
        assignedPME = subscription.pme;
      }
    } catch (_) {
      // Le repli ne doit jamais faire échouer la création du signalement
    }
  }
  isUnassignedPME = !assignedPME;

  // 4. Détermination du caractère ambigu de la localisation
  const isAmbiguous = isAmbiguousLocation || !finalCommune;

  // 5. Création du signalement en base
  const report = await CitizenReport.create({
    citizen,
    category: category ? category.toLowerCase().trim() : 'autre',
    size: size || 'moyen',
    description: description || '',
    photos: photoUrls,
    audioUrl,
    location: {
      type: 'Point',
      coordinates: [longitude, latitude],
      address: finalAddress,
      commune: finalCommune,
      quartier: finalQuartier
    },
    assignedZone: zone ? zone._id : null,
    assignedMairie,
    assignedPME: assignedPME ? assignedPME : null,
    isUnassignedPME,
    isAmbiguousLocation: isAmbiguous,
    priority: priority || 'moyenne',
    status: 'reçu'
  });

  // 6. Notifications ciblées

  // Notifier la Mairie
  if (assignedMairie) {
    const mairieMsg = isUnassignedPME
      ? `Nouveau signalement à ${finalAddress} (${finalCommune}). Aucune PME active n'est assignée à cette zone.`
      : `Nouveau signalement à ${finalAddress} (${finalCommune}). Transmis à la PME locale.`;

    await createNotification(
      assignedMairie,
      'new_report',
      'Nouveau signalement de déchets dans votre commune',
      mairieMsg,
      { type: 'report', id: report._id, commune: finalCommune },
      'high',
      '/mairie/reports'
    );
  }

  // Notifier la PME
  if (assignedPME) {
    await createNotification(
      assignedPME,
      'report_assigned',
      'Nouveau signalement assigné',
      `Un nouveau dépôt (${category || 'déchets'}) a été signalé à ${finalAddress} (${finalCommune}).`,
      { type: 'report', id: report._id, address: finalAddress },
      'high',
      `/pme/reports/${report._id}`
    );
  }

  return report;
};

// Obtenir les signalements du citoyen
exports.getCitizenReports = async (citizenId, filters = {}) => {
  const query = { citizen: citizenId };
  
  if (filters.status) {
    query.status = filters.status;
  }
  
  if (filters.category) {
    query.category = filters.category;
  }

  const reports = await CitizenReport.find(query)
    .populate('assignedPME', 'name phone location pmeInfo')
    .populate('assignedCollector', 'name phone')
    .populate('assignedZone', 'name commune')
    .sort({ createdAt: -1 });

  return reports;
};

// Obtenir un signalement par identifiant
exports.getReportById = async (reportId, userId = null) => {
  const report = await CitizenReport.findById(reportId)
    .populate('citizen', 'name phone')
    .populate('assignedPME', 'name phone pmeInfo')
    .populate('assignedMairie', 'name phone location mairieInfo')
    .populate('assignedCollector', 'name phone')
    .populate('assignedZone', 'name commune quartier')
    .populate('zttEntry');

  if (!report) {
    const err = new Error('Signalement introuvable.');
    err.statusCode = 404;
    throw err;
  }

  // Contrôle des autorisations d'accès
  if (userId) {
    const user = await User.findById(userId);
    if (user.role !== 'admin') {
      const isCitizenOwner = report.citizen && report.citizen._id.toString() === userId.toString();
      const isAssignedPme = report.assignedPME && report.assignedPME._id.toString() === userId.toString();
      const isAssignedCollector = report.assignedCollector && report.assignedCollector._id.toString() === userId.toString();
      
      const isCompetentMairie = user.role === 'mairie' && (
        (report.assignedMairie && report.assignedMairie.toString() === userId.toString()) ||
        (user.location?.commune && report.location?.commune && user.location.commune.toLowerCase() === report.location.commune.toLowerCase()) ||
        (user.mairieInfo?.commune && report.location?.commune && user.mairieInfo.commune.toLowerCase() === report.location.commune.toLowerCase())
      );

      if (!isCitizenOwner && !isAssignedPme && !isAssignedCollector && !isCompetentMairie) {
        const err = new Error('Non autorisé à consulter ce signalement');
        err.statusCode = 403;
        throw err;
      }
    }
  }

  return report;
};

// Mettre à jour le statut du signalement par la PME
exports.updateReportStatus = async (reportId, pmeId, status, notes = null) => {
  const report = await CitizenReport.findById(reportId);

  if (!report) {
    const err = new Error('Signalement introuvable');
    err.statusCode = 404;
    throw err;
  }

  if (report.assignedPME && report.assignedPME.toString() !== pmeId.toString()) {
    const err = new Error('Non autorisé : ce signalement n\'est pas assigné à votre PME');
    err.statusCode = 403;
    throw err;
  }

  const validStatuses = ['reçu', 'acceptée', 'en_route', 'collectée', 'livrée_ztt', 'rejetée'];
  if (!validStatuses.includes(status)) {
    const err = new Error('Statut invalide');
    err.statusCode = 400;
    throw err;
  }

  // Vérification de la machine à états (hors mise à jour idempotente du même statut)
  if (report.status !== status) {
    const allowedNext = PME_ALLOWED_TRANSITIONS[report.status] || [];
    if (!allowedNext.includes(status)) {
      const err = new Error(`Transition de statut invalide : "${report.status}" -> "${status}"`);
      err.statusCode = 400;
      throw err;
    }
  }

  // Si le signalement était non assigné et que la PME l'accepte ou le prend en charge
  if (!report.assignedPME) {
    report.assignedPME = pmeId;
    report.isUnassignedPME = false;
  }

  report.status = status;

  if (status === 'collectée') {
    report.collectionDate = new Date();
    if (notes) report.collectionNotes = notes;
  }

  if (status === 'livrée_ztt') {
    report.deliveredToZTTDate = new Date();
  }

  await report.save();

  // Notifier le citoyen
  await createNotification(
    report.citizen,
    'report_status_update',
    'Statut du signalement mis à jour',
    `Votre signalement de déchets est désormais : ${status}`,
    { type: 'report', id: report._id },
    'medium',
    `/citizen/reports/${report._id}`
  );

  // Si livré en ZTT, prévenir les centres ZTT actifs de la commune (non bloquant)
  if (status === 'livrée_ztt') {
    try {
      const commune = report.location?.commune ? report.location.commune.trim() : '';
      const zttQuery = {
        role: 'ztt',
        isActive: true,
        $or: [{ validationStatus: 'approved' }, { validationStatus: { $exists: false } }]
      };
      if (commune) {
        zttQuery['location.commune'] = new RegExp(`^${escapeRegex(commune)}$`, 'i');
      }
      const ztts = await User.find(zttQuery).select('_id');
      for (const zttUser of ztts) {
        await createNotification(
          zttUser._id,
          'collection_scheduled',
          'Nouvel arrivage de déchets livré en ZTT',
          `Une PME vient de livrer un lot (${report.category}) à ${report.location?.address || commune || 'votre zone'}.`,
          { type: 'report', id: report._id },
          'high',
          '/dashboard-ztt'
        );
      }
    } catch (zttNotifErr) {
      console.warn('⚠️ [report.service] Notification ZTT ignorée :', zttNotifErr.message);
    }
  }

  return report;
};

// Assigner un collecteur à un signalement
exports.assignCollector = async (reportId, pmeId, collectorId) => {
  const report = await CitizenReport.findById(reportId);
  const pme = await User.findById(pmeId);

  if (!report) {
    const err = new Error('Signalement introuvable');
    err.statusCode = 404;
    throw err;
  }

  if (!pme) {
    const err = new Error('PME introuvable');
    err.statusCode = 404;
    throw err;
  }

  if (report.assignedPME && report.assignedPME.toString() !== pmeId.toString()) {
    const err = new Error('Non autorisé');
    err.statusCode = 403;
    throw err;
  }

  const collectors = pme.pmeInfo?.collectors || [];
  if (!collectors.some(c => c.toString() === collectorId.toString())) {
    const err = new Error('Le collecteur n\'appartient pas à cette PME');
    err.statusCode = 400;
    throw err;
  }

  if (!['reçu', 'acceptée', 'en_route'].includes(report.status)) {
    const err = new Error(`Impossible d'assigner un collecteur pour un signalement au statut "${report.status}"`);
    err.statusCode = 400;
    throw err;
  }

  if (!report.assignedPME) {
    report.assignedPME = pmeId;
    report.isUnassignedPME = false;
  }

  report.assignedCollector = collectorId;
  report.status = 'en_route';
  await report.save();

  await createNotification(
    collectorId,
    'report_assigned',
    'Nouvelle collecte assignée',
    `Vous avez été assigné(e) à une nouvelle collecte`,
    { type: 'report', id: report._id },
    'high',
    `/pme/reports/${report._id}`
  );

  return report;
};

// Obtenir les signalements assignés à une PME (et ceux de sa zone / commune)
exports.getPMEReports = async (pmeId, filters = {}) => {
  const pme = await User.findById(pmeId);
  const orConditions = [{ assignedPME: pmeId }];

  if (pme?.pmeInfo?.zone) {
    orConditions.push({ assignedZone: pme.pmeInfo.zone });
  }

  if (pme?.location?.commune) {
    const escapedCommune = escapeRegex(pme.location.commune.trim());
    orConditions.push({
      assignedPME: null,
      'location.commune': new RegExp(`^${escapedCommune}$`, 'i')
    });
  }

  const query = { $or: orConditions };
  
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

function extractCommune(components) {
  if (!components) return '';
  const commune = components.find(c => 
    c.types.includes('administrative_area_level_2') || 
    c.types.includes('locality')
  );
  return commune ? commune.long_name : '';
}

function extractQuartier(components) {
  if (!components) return '';
  const quartier = components.find(c => 
    c.types.includes('sublocality') || 
    c.types.includes('neighborhood')
  );
  return quartier ? quartier.long_name : '';
}
