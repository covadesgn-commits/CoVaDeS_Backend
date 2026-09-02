const CitizenReport = require('../models/CitizenReport.model');
const User = require('../models/User.model');
const Zone = require('../models/Zone.model');
const { reverseGeocode, assignPMEToZone } = require('../utils/map');
const { createNotification } = require('../utils/notifications');
const cloudinary = require('../config/cloudinary');

// Create report
exports.createReport = async (reportData, photos) => {
  const { citizen, category, size, description, location, priority } = reportData;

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

  // Reverse geocode to get address
  const [longitude, latitude] = location.coordinates;
  const geocodeResult = await reverseGeocode(latitude, longitude);

  // Find zone for this location
  const zone = await Zone.findOne({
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

  // Assign PME based on zone
  let assignedPME = null;
  if (zone && zone.assignedPME) {
    assignedPME = await User.findById(zone.assignedPME);
  } else if (zone) {
    assignedPME = await assignPMEToZone(zone._id, User);
  }

  // Create report
  const report = await CitizenReport.create({
    citizen,
    category,
    size,
    description,
    photos: photoUrls,
    location: {
      ...location,
      address: geocodeResult.address,
      commune: extractCommune(geocodeResult.components),
      quartier: extractQuartier(geocodeResult.components)
    },
    assignedZone: zone ? zone._id : null,
    assignedPME: assignedPME ? assignedPME._id : null,
    priority: priority || 'moyenne',
    status: 'reçu'
  });

  // Notify assigned PME
  if (assignedPME) {
    await createNotification(
      assignedPME._id,
      'report_assigned',
      'Nouveau rapport de déchets',
      `Un nouveau rapport de déchets a été assigné à votre zone`,
      { type: 'report', id: report._id },
      'high',
      `/pme/reports/${report._id}`
    );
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

  if (report.assignedPME && report.assignedPME.toString() !== pmeId.toString()) {
    throw new Error('Not authorized to update this report');
  }

  const validStatuses = ['reçu', 'acceptée', 'en_route', 'collectée', 'livrée_ztt', 'rejetée'];
  if (!validStatuses.includes(status)) {
    throw new Error('Invalid status');
  }

  report.status = status;
  
  if (status === 'collectée') {
    report.collectionDate = new Date();
    report.collectionNotes = notes;
  }

  if (status === 'livrée_ztt') {
    report.deliveredToZTTDate = new Date();
  }

  await report.save();

  // Notify citizen
  await createNotification(
    report.citizen,
    'report_status_update',
    'Statut du rapport mis à jour',
    `Votre rapport de déchets est maintenant: ${status}`,
    { type: 'report', id: report._id },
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

// Get reports for PME
exports.getPMEReports = async (pmeId, filters = {}) => {
  const query = { assignedPME: pmeId };
  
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

